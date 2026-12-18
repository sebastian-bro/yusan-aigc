// BullMQ worker runtime wiring ioredis, RedisCircuitBreaker, FFmpeg, S3, and graceful shutdown.
import {
  RedisCircuitBreaker,
  type ChannelConfig,
  type RedisLikeClient,
} from '@yusan/ai-hub';
import { Worker, type ConnectionOptions, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { parseWorkerConfig, type WorkerConfig } from './config.js';
import { WORKFLOW_QUEUE_NAME } from './contracts.js';
import { SpawnFfmpegRunner } from './ffmpeg/runner.js';
import { S3MediaPersister, type MediaPersister } from './media-persister.js';
import { FfmpegPostProdProcessor } from './orchestrator/post-prod.js';
import type {
  ChannelLoader,
  PostProdProcessor,
  QuotaCallback,
  WorkflowExecutionResult,
  WorkflowStateStore,
} from './orchestrator/types.js';
import { WorkflowOrchestrator } from './orchestrator/workflow-orchestrator.js';
import { ProgressBus } from './progress-bus.js';

export interface WorkerRuntimeOverrides {
  config?: WorkerConfig;
  channelLoader?: ChannelLoader;
  stateStore?: WorkflowStateStore;
  quota?: QuotaCallback;
  mediaPersister?: MediaPersister;
  postProd?: PostProdProcessor;
}

export interface RunningWorkerHandle {
  worker: Worker<unknown, WorkflowExecutionResult>;
  redis: Redis;
  config: WorkerConfig;
  close: () => Promise<void>;
}

export function parseBullConnection(redisUrl: string): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const port = parsed.port ? Number(parsed.port) : 6379;
  const dbToken = parsed.pathname.replace(/^\/+/, '');
  const db = dbToken.length > 0 && Number.isInteger(Number(dbToken)) ? Number(dbToken) : 0;
  return {
    host: parsed.hostname || '127.0.0.1',
    port: Number.isFinite(port) ? port : 6379,
    db,
    maxRetriesPerRequest: null,
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}

function createCircuitBreakerRedisAdapter(redis: Redis): RedisLikeClient {
  return {
    get: (key) => redis.get(key),
    async set(key, value, ttlMs) {
      if (ttlMs !== undefined && ttlMs > 0) {
        await redis.set(key, value, 'PX', ttlMs);
        return;
      }
      await redis.set(key, value);
    },
    async del(key) {
      await redis.del(key);
    },
  };
}

export function createMockChannelPool(): ChannelConfig[] {
  const capabilities = ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO'] as const;
  return capabilities.map((capability) => ({
    id: `mock-global-${capability.toLowerCase()}`,
    name: `Mock ${capability}`,
    capability,
    driver: 'mock',
    baseUrl: 'https://mock.yusan.local',
    apiKey: 'mock-placeholder-key',
    model: `mock-${capability.toLowerCase()}-v1`,
    enabled: true,
    weight: 100,
    featureTags: ['9:16', '16:9', '1:1', 'i2v'],
  }));
}

function createDefaultStateStore(): WorkflowStateStore {
  return {
    async markStatus() {},
    async saveVlmAnalysis() {},
    async saveVisualPlan() {},
    async recordJob() {},
    async markCompleted() {},
    async markFailed() {},
  };
}

function createDefaultQuotaCallback(): QuotaCallback {
  return {
    async commit() {},
    async refund() {},
  };
}

function buildOrchestrator(
  config: WorkerConfig,
  redis: Redis,
  overrides: WorkerRuntimeOverrides,
): WorkflowOrchestrator {
  const progressBus = new ProgressBus(redis, { redisPrefix: config.redisPrefix });
  const mediaPersister =
    overrides.mediaPersister ??
    new S3MediaPersister({
      s3: config.s3,
      maxBytes: config.mediaDownloadMaxBytes,
      timeoutMs: config.mediaDownloadTimeoutMs,
    });
  const ffmpeg = new SpawnFfmpegRunner({
    ffmpegPath: config.ffmpegPath,
    defaultTimeoutMs: config.ffmpegTimeoutMs,
  });
  const postProd = overrides.postProd ?? new FfmpegPostProdProcessor(ffmpeg, mediaPersister);
  const circuitBreaker = new RedisCircuitBreaker(createCircuitBreakerRedisAdapter(redis), {
    keyPrefix: `${config.redisPrefix}cb:`,
  });
  const defaultChannels = config.aiHubMockMode ? createMockChannelPool() : [];
  const channelLoader: ChannelLoader = overrides.channelLoader ?? {
    async loadChannels() {
      return defaultChannels;
    },
  };
  return new WorkflowOrchestrator({
    channelLoader,
    stateStore: overrides.stateStore ?? createDefaultStateStore(),
    quota: overrides.quota ?? createDefaultQuotaCallback(),
    progressBus,
    mediaPersister,
    postProd,
    circuitBreaker,
    pollIntervalMs: config.pollIntervalMs,
    pollTimeoutMs: config.pollTimeoutMs,
  });
}

export function startWorkflowWorker(overrides: WorkerRuntimeOverrides = {}): RunningWorkerHandle {
  const config = overrides.config ?? parseWorkerConfig();
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
  const orchestrator = buildOrchestrator(config, redis, overrides);
  const worker = new Worker<unknown, WorkflowExecutionResult>(
    WORKFLOW_QUEUE_NAME,
    async (job: Job<unknown, WorkflowExecutionResult>) => orchestrator.execute(job.data),
    {
      connection: parseBullConnection(config.redisUrl),
      prefix: config.bullPrefix,
      concurrency: config.workerConcurrency,
    },
  );
  worker.on('failed', (job: Job<unknown, WorkflowExecutionResult> | undefined, err: Error) => {
    const id = job?.id ?? 'unknown';
    process.stderr.write(`[yusan-worker] job ${id} failed: ${err.message}\n`);
  });
  let closing = false;
  const close = async (): Promise<void> => {
    if (closing) {
      return;
    }
    closing = true;
    await worker.close();
    await redis.quit();
  };
  return { worker, redis, config, close };
}

export function registerGracefulShutdown(handle: RunningWorkerHandle): () => void {
  const onSignal = (signal: NodeJS.Signals): void => {
    process.stdout.write(`[yusan-worker] received ${signal}, shutting down gracefully...\n`);
    void handle.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  return () => {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  };
}
