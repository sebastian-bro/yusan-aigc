// Dependency-injection contracts and global routing helpers for the workflow orchestrator.
import {
  decryptApiKey,
  type CapabilityRoutingContext,
  type ChannelConfig,
} from '@yusan/ai-hub';
import type {
  AspectRatio,
  ErrorCode,
  JobStatus,
  ShotJobType,
  SubtitleConfig,
  TrafficPack,
  VisualPlan,
  VisualSegment,
  VlmImageTags,
  WorkflowStatus,
} from '@yusan/shared';

export interface EncryptedChannelRecord extends Omit<ChannelConfig, 'apiKey'> {
  apiKeyEncrypted: string;
}

export interface ChannelLoader {
  loadChannels(): Promise<readonly ChannelConfig[]>;
}

export function createDecryptingChannelLoader(
  loadEncrypted: () => Promise<readonly EncryptedChannelRecord[]>,
  masterKey: string,
): ChannelLoader {
  return {
    async loadChannels(): Promise<readonly ChannelConfig[]> {
      const records = await loadEncrypted();
      return records.map(({ apiKeyEncrypted, ...rest }) => ({
        ...rest,
        apiKey: decryptApiKey(apiKeyEncrypted, masterKey),
      }));
    },
  };
}

export interface ShotJobUpdate {
  workflowId: string;
  segmentIndex: number | null;
  kind: ShotJobType;
  status: JobStatus;
  progress: number;
  channelId?: string | null;
  modelUsed?: string | null;
  promptFinal?: string | null;
  upstreamTaskId?: string | null;
  resultUrl?: string | null;
  errorCode?: ErrorCode | null;
  errorMsg?: string | null;
  durationMs: number;
}

export interface PersistedSegmentMedia {
  segmentIndex: number;
  videoUrl: string;
  durationSec: number;
  audioUrl?: string;
  keyframeUrl?: string;
  subtitleText: string;
}

export interface FissionVariantOutcome {
  variantIndex: number;
  workflowId: string;
  status: 'COMPLETED' | 'FAILED';
  finalVideoUrl?: string;
  coverUrl?: string;
  errorCode?: ErrorCode;
  errorMessage?: string;
}

export interface WorkflowCompletionRecord {
  finalVideoUrl: string;
  coverUrl: string;
  segmentVideos: readonly PersistedSegmentMedia[];
  trafficPack?: TrafficPack;
  variants?: readonly FissionVariantOutcome[];
}

export interface WorkflowFailureRecord {
  errorCode: ErrorCode;
  errorMessage: string;
  refundedVideos: number;
}

export interface WorkflowStateStore {
  markStatus(workflowId: string, status: WorkflowStatus, progress: number): Promise<void>;
  saveVlmAnalysis(
    workflowId: string,
    vlmTags: VlmImageTags,
    rescuedAssetUrls: readonly string[],
  ): Promise<void>;
  saveVisualPlan(
    workflowId: string,
    copyText: string,
    visualPlan: VisualPlan,
    trafficPack: TrafficPack,
  ): Promise<void>;
  recordJob(job: ShotJobUpdate): Promise<void>;
  markCompleted(workflowId: string, record: WorkflowCompletionRecord): Promise<void>;
  markFailed(workflowId: string, failure: WorkflowFailureRecord): Promise<void>;
}

export interface QuotaCallback {
  commit(userId: string, videoCount: number, workflowId: string, idempotencyKey?: string): Promise<void>;
  refund(
    userId: string,
    videoCount: number,
    workflowId: string,
    reason: string,
    idempotencyKey?: string,
  ): Promise<void>;
}

export interface PostProdComposeInput {
  userId: string;
  workflowId: string;
  aspectRatio: AspectRatio;
  segments: readonly PersistedSegmentMedia[];
  enableSubtitle: boolean;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
  signal?: AbortSignal;
}

export interface PostProdComposeResult {
  finalVideoUrl: string;
  coverUrl: string;
  finalVideoKey: string;
  coverKey: string;
}

export interface PostProdProcessor {
  compose(input: PostProdComposeInput): Promise<PostProdComposeResult>;
}

export interface WorkflowExecutionResult {
  workflowId: string;
  status: WorkflowStatus;
  finalVideoUrl?: string;
  coverUrl?: string;
  copyText?: string;
  visualPlan?: VisualPlan;
  trafficPack?: TrafficPack;
  refinedSegment?: VisualSegment;
  variants?: readonly FissionVariantOutcome[];
  committedVideos: number;
  refundedVideos: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
}

export function buildRoutingContext(
  options: {
    requiredFeatureTags?: string[];
    preferredChannelIds?: string[];
    signal?: AbortSignal;
  } = {},
): CapabilityRoutingContext {
  return {
    requiredFeatureTags: options.requiredFeatureTags,
    preferredChannelIds: options.preferredChannelIds,
    signal: options.signal,
  };
}
