// In-memory state store, video-quota callback, media persister, and post-prod harness for tests.
import type {
  TrafficPack,
  VisualPlan,
  VlmImageTags,
  WorkflowProgressEvent,
  WorkflowStatus,
} from '@yusan/shared';
import type {
  MediaBufferResult,
  MediaPersister,
  PersistUrlParams,
  PersistedMedia,
} from '../src/media-persister.js';
import type {
  PostProdComposeInput,
  PostProdComposeResult,
  PostProdProcessor,
  QuotaCallback,
  ShotJobUpdate,
  WorkflowCompletionRecord,
  WorkflowFailureRecord,
  WorkflowStateStore,
} from '../src/orchestrator/types.js';
import { ProgressBus, type RedisPublishClient } from '../src/progress-bus.js';

export const TEST_S3_ORIGIN = 'https://s3.yusan.local/yusan-media';

export interface CommitRecord {
  userId: string;
  videoCount: number;
  workflowId: string;
}

export interface RefundRecord {
  userId: string;
  videoCount: number;
  workflowId: string;
  reason: string;
}

export interface MemoryHarness {
  statuses: Array<{ workflowId: string; status: WorkflowStatus; progress: number }>;
  jobs: ShotJobUpdate[];
  vlmTags?: VlmImageTags;
  copyText?: string;
  visualPlan?: VisualPlan;
  trafficPack?: TrafficPack;
  completed?: WorkflowCompletionRecord;
  failed?: WorkflowFailureRecord;
  commits: CommitRecord[];
  refunds: RefundRecord[];
  publishedEvents: Array<{ channel: string; event: WorkflowProgressEvent }>;
  persistedUrls: string[];
  persistedUrlRequests: PersistUrlParams[];
  seededMediaBuffers: Map<string, MediaBufferResult>;
  composeInputs: PostProdComposeInput[];
  stateStore: WorkflowStateStore;
  quota: QuotaCallback;
  progressBus: ProgressBus;
  mediaPersister: MediaPersister;
  postProd: PostProdProcessor;
}

function createFakeMediaPersister(harness: {
  persistedUrls: string[];
  persistedUrlRequests: PersistUrlParams[];
  seededMediaBuffers: Map<string, MediaBufferResult>;
}): MediaPersister {
  let seq = 0;
  return {
    async persistFromUrl(params): Promise<PersistedMedia> {
      seq += 1;
      harness.persistedUrlRequests.push(params);
      const storageKey = `users/${params.userId}/outputs/${params.workflowId}/media-${seq}.${params.fallbackExtension}`;
      const publicUrl = `${TEST_S3_ORIGIN}/${storageKey}`;
      harness.persistedUrls.push(publicUrl);
      return { storageKey, publicUrl, contentType: 'application/octet-stream', sizeBytes: 1024 };
    },
    async persistBuffer({ userId, workflowId, extension, buffer }): Promise<PersistedMedia> {
      seq += 1;
      const storageKey = `users/${userId}/outputs/${workflowId}/buf-${seq}.${extension}`;
      const publicUrl = `${TEST_S3_ORIGIN}/${storageKey}`;
      harness.persistedUrls.push(publicUrl);
      return { storageKey, publicUrl, contentType: 'application/octet-stream', sizeBytes: buffer.byteLength };
    },
    async downloadToFile() {},
    async readBuffer(url: string, _signal?: AbortSignal, expectedUserId?: string): Promise<MediaBufferResult | null> {
      const prefix = '/api/v1/media/files/';
      if (expectedUserId && url.startsWith(prefix)) {
        const key = url.slice(prefix.length).replace(/^\/+/, '');
        if (!key.startsWith(`users/${expectedUserId}/`)) {
          throw new Error('Cross-user storage key access denied');
        }
      }
      return harness.seededMediaBuffers.get(url) ?? null;
    },
  };
}

function createFakePostProd(harness: { composeInputs: PostProdComposeInput[] }): PostProdProcessor {
  return {
    async compose(input): Promise<PostProdComposeResult> {
      harness.composeInputs.push(input);
      const finalVideoKey = `users/${input.userId}/outputs/${input.workflowId}/final.mp4`;
      const coverKey = `users/${input.userId}/outputs/${input.workflowId}/cover.webp`;
      return {
        finalVideoKey,
        coverKey,
        finalVideoUrl: `${TEST_S3_ORIGIN}/${finalVideoKey}`,
        coverUrl: `${TEST_S3_ORIGIN}/${coverKey}`,
      };
    },
  };
}

export function createMemoryHarness(): MemoryHarness {
  const publishedEvents: Array<{ channel: string; event: WorkflowProgressEvent }> = [];
  const persistedUrls: string[] = [];
  const persistedUrlRequests: PersistUrlParams[] = [];
  const seededMediaBuffers = new Map<string, MediaBufferResult>();
  const composeInputs: PostProdComposeInput[] = [];
  const redisSpy: RedisPublishClient = {
    async publish(channel, message) {
      publishedEvents.push({ channel, event: JSON.parse(message) as WorkflowProgressEvent });
      return 1;
    },
  };
  const harness: MemoryHarness = {
    statuses: [],
    jobs: [],
    commits: [],
    refunds: [],
    publishedEvents,
    persistedUrls,
    persistedUrlRequests,
    seededMediaBuffers,
    composeInputs,
    progressBus: new ProgressBus(redisSpy, { redisPrefix: 'yusan:' }),
    stateStore: {
      async markStatus(workflowId, status, progress) {
        harness.statuses.push({ workflowId, status, progress });
      },
      async saveVlmAnalysis(_workflowId, vlmTags) {
        harness.vlmTags = vlmTags;
      },
      async saveVisualPlan(_workflowId, copyText, visualPlan, trafficPack) {
        harness.copyText = copyText;
        harness.visualPlan = visualPlan;
        harness.trafficPack = trafficPack;
      },
      async recordJob(job) {
        harness.jobs.push(job);
      },
      async markCompleted(_workflowId, record) {
        harness.completed = record;
      },
      async markFailed(_workflowId, failure) {
        harness.failed = failure;
      },
    },
    quota: {
      async commit(userId, videoCount, workflowId) {
        harness.commits.push({ userId, videoCount, workflowId });
      },
      async refund(userId, videoCount, workflowId, reason) {
        harness.refunds.push({ userId, videoCount, workflowId, reason });
      },
    },
    mediaPersister: createFakeMediaPersister({ persistedUrls, persistedUrlRequests, seededMediaBuffers }),
    postProd: createFakePostProd({ composeInputs }),
  };
  return harness;
}
