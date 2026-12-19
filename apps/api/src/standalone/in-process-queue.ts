// In-process serialized QueuePort executing the real @yusan/worker WorkflowOrchestrator without Redis/BullMQ.
import type { PrismaClient } from '@prisma/client';
import {
  createPrismaChannelLoader,
  createPrismaQuotaCallback,
  createPrismaWorkflowStateStore,
  FfmpegPostProdProcessor,
  ProgressBus,
  S3MediaPersister,
  SpawnFfmpegRunner,
  WorkflowOrchestrator,
  type MediaPersister,
  type WorkerPrismaLike,
} from '@yusan/worker';
import type { RedisStore } from '../lib/redis.js';
import type { ApiEnv } from '../services/env.js';
import type { WorkflowQueuePayload } from '../services/queue-contracts.js';
import type { QueuePort } from '../services/queue.service.js';
import type { StoragePort } from '../services/storage.service.js';
import { LocalDiskMediaPersister } from './local-media-persister.js';
import { LocalDiskStorageService } from './local-storage.js';

interface QueuedItem {
  id: string;
  payload: WorkflowQueuePayload;
  priority: number;
}

interface ActiveJobHandle {
  userId: string;
  controller: AbortController;
  done: Promise<void>;
}

export interface WorkflowExecutorLike {
  execute(rawPayload: unknown, signal?: AbortSignal): Promise<unknown>;
}

export interface InProcessQueueDeps {
  prisma: PrismaClient;
  redis: RedisStore;
  storage: StoragePort;
  env: ApiEnv;
  orchestrator?: WorkflowExecutorLike;
}

function createMediaPersisterForEnv(storage: StoragePort, env: ApiEnv): MediaPersister {
  if (storage instanceof LocalDiskStorageService) {
    return new LocalDiskMediaPersister(storage);
  }
  return new S3MediaPersister({
    s3: {
      endpoint: env.S3_ENDPOINT ?? 'http://127.0.0.1:19000',
      publicUrl: env.S3_PUBLIC_URL,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKey: env.S3_ACCESS_KEY,
      secretKey: env.S3_SECRET_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    },
  });
}

function buildDefaultOrchestrator(deps: InProcessQueueDeps): WorkflowOrchestrator {
  const workerPrisma = deps.prisma as unknown as WorkerPrismaLike;
  const mediaPersister = createMediaPersisterForEnv(deps.storage, deps.env);
  const progressBus = new ProgressBus(
    { publish: (channel, msg) => deps.redis.publish(channel, msg) },
    { redisPrefix: deps.env.REDIS_PREFIX },
  );
  const postProd = new FfmpegPostProdProcessor(
    new SpawnFfmpegRunner({ ffmpegPath: deps.env.FFMPEG_PATH }),
    mediaPersister,
  );
  return new WorkflowOrchestrator({
    channelLoader: createPrismaChannelLoader(
      workerPrisma,
      deps.env.ENCRYPTION_MASTER_KEY,
      deps.env.AI_HUB_MOCK_MODE,
    ),
    stateStore: createPrismaWorkflowStateStore(workerPrisma),
    quota: createPrismaQuotaCallback(workerPrisma),
    mediaPersister,
    postProd,
    progressBus,
  });
}

export class InProcessQueueService implements QueuePort {
  private readonly orchestrator: WorkflowExecutorLike;
  private readonly pending: QueuedItem[] = [];
  private activeItem: ActiveJobHandle | null = null;
  private drainPromise: Promise<void> | null = null;
  private closed = false;

  constructor(deps: InProcessQueueDeps) {
    this.orchestrator = deps.orchestrator ?? buildDefaultOrchestrator(deps);
  }

  async enqueueWorkflow(payload: WorkflowQueuePayload, priority = 50): Promise<string> {
    if (this.closed) {
      throw new Error('In-process worker queue is closed');
    }
    const id = payload.idempotencyKey;
    if (!this.pending.some((item) => item.id === id)) {
      this.pending.push({ id, payload, priority });
      this.pending.sort((a, b) => a.priority - b.priority);
    }
    this.scheduleDrain();
    return id;
  }

  async removeUserJobs(userId: string): Promise<number> {
    const before = this.pending.length;
    for (let i = this.pending.length - 1; i >= 0; i -= 1) {
      if (this.pending[i]!.payload.userId === userId) {
        this.pending.splice(i, 1);
      }
    }
    let removed = before - this.pending.length;
    const active = this.activeItem;
    if (active && active.userId === userId) {
      active.controller.abort();
      removed += 1;
      await active.done.catch(() => undefined);
    }
    return removed;
  }

  async drainAndObliterate(): Promise<number> {
    const active = this.activeItem;
    const count = this.pending.length + (active ? 1 : 0);
    this.pending.length = 0;
    if (active) {
      active.controller.abort();
      await active.done.catch(() => undefined);
    }
    return count;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.pending.length = 0;
    const active = this.activeItem;
    if (active) {
      active.controller.abort();
    }
    if (this.drainPromise) {
      await this.drainPromise.catch(() => undefined);
    }
  }

  private scheduleDrain(): void {
    if (this.drainPromise || this.closed) return;
    this.drainPromise = new Promise<void>((resolve) => {
      setImmediate(() => {
        this.runDrainLoop()
          .catch(() => undefined)
          .finally(() => {
            this.drainPromise = null;
            resolve();
            if (!this.closed && this.pending.length > 0) {
              this.scheduleDrain();
            }
          });
      });
    });
  }

  private async executeQueuedItem(item: QueuedItem): Promise<void> {
    const controller = new AbortController();
    let markDone!: () => void;
    const done = new Promise<void>((resolve) => {
      markDone = resolve;
    });
    this.activeItem = { userId: item.payload.userId, controller, done };
    try {
      await this.orchestrator.execute(item.payload, controller.signal);
    } catch (err) {
      if (!this.closed && !controller.signal.aborted) {
        console.error('[yusan-api] In-process workflow execution error:', err);
      }
    } finally {
      this.activeItem = null;
      markDone();
    }
  }

  private async runDrainLoop(): Promise<void> {
    while (!this.closed && this.pending.length > 0) {
      const next = this.pending.shift();
      if (!next) break;
      await this.executeQueuedItem(next);
    }
  }
}
