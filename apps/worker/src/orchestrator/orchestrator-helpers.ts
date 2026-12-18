// Video-count quota settlement, sleep helper, fission prompt builder, and post-prod finalization.
import type {
  AspectRatio,
  ErrorCode,
  MenuItem,
  SubtitleConfig,
  TrafficPack,
  VisualPlan,
  VisualSegment,
} from '@yusan/shared';
import type { JobExecutionContext, ViralFissionJobPayload } from '../contracts.js';
import type { MediaPersister } from '../media-persister.js';
import type { ProgressPublisher } from '../progress-bus.js';
import type {
  PersistedSegmentMedia,
  PostProdProcessor,
  QuotaCallback,
  WorkflowExecutionResult,
  WorkflowStateStore,
} from './types.js';

export interface OrchestratorRuntime {
  stateStore: WorkflowStateStore;
  quota: QuotaCallback;
  progressBus: ProgressPublisher;
  mediaPersister: MediaPersister;
  postProd: PostProdProcessor;
  pollIntervalMs: number;
  pollTimeoutMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
}

export interface FinalizeSuccessInput {
  aspectRatio: AspectRatio;
  segments: readonly PersistedSegmentMedia[];
  enableSubtitle: boolean;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
  copyText?: string;
  visualPlan?: VisualPlan;
  trafficPack?: TrafficPack;
  refinedSegment?: VisualSegment;
  signal?: AbortSignal;
}

export function resolveEffectiveVoiceId(
  explicitVoiceId?: string,
  menuItems?: readonly MenuItem[],
): string | undefined {
  const trimmed = explicitVoiceId?.trim();
  if (trimmed && trimmed.length > 0) {
    return trimmed;
  }
  const voiceChip = menuItems?.find((item) => item.dimension === 'VOICE_PACK');
  const paramVoice = voiceChip?.recommendedParams.voiceId;
  if (typeof paramVoice === 'string' && paramVoice.trim().length > 0) {
    return paramVoice.trim();
  }
  return undefined;
}

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error('Operation aborted'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function buildFissionNote(payload: ViralFissionJobPayload, variantNumber: number): string {
  const directives: string[] = [`裂变变体 #${variantNumber}`];
  if (payload.varyHook) {
    directives.push('改写前3秒黄金钩子话术以测试更高完播率');
  }
  if (payload.varyCamera) {
    directives.push('切换运镜节奏与景别组合');
  }
  if (payload.varyStyle) {
    directives.push('微调画面色调质感层次');
  }
  if (payload.varyVoiceover) {
    directives.push('重构口播句式与转化引导表达');
  }
  return directives.join('；');
}

export async function settleRefund(
  rt: OrchestratorRuntime,
  ctx: JobExecutionContext,
  errorCode: ErrorCode,
  messageZh: string,
): Promise<WorkflowExecutionResult> {
  const refundCount = Math.max(0, ctx.reservedVideos);
  await rt.stateStore.markFailed(ctx.workflowId, {
    errorCode,
    errorMessage: messageZh,
    refundedVideos: refundCount,
  });
  if (refundCount > 0) {
    await rt.quota.refund(ctx.userId, refundCount, ctx.workflowId, messageZh, ctx.idempotencyKey);
  }
  await rt.progressBus.publishFailed(ctx.workflowId, errorCode, messageZh);
  return {
    workflowId: ctx.workflowId,
    status: 'FAILED',
    committedVideos: 0,
    refundedVideos: refundCount,
    errorCode,
    errorMessage: messageZh,
  };
}

export async function composeWorkflowMedia(
  rt: OrchestratorRuntime,
  ctx: JobExecutionContext,
  params: FinalizeSuccessInput,
) {
  const startedAt = rt.now();
  await rt.stateStore.markStatus(ctx.workflowId, 'PROCESSING', 82);
  await rt.progressBus.publishStage(ctx.workflowId, 'POST_PRODUCTION', 82);
  const composed = await rt.postProd.compose({
    userId: ctx.userId,
    workflowId: ctx.workflowId,
    aspectRatio: params.aspectRatio,
    segments: params.segments,
    enableSubtitle: params.enableSubtitle,
    subtitleConfig: params.subtitleConfig,
    bgmUrl: params.bgmUrl,
    endingCardText: params.endingCardText,
    signal: params.signal,
  });
  await rt.stateStore.recordJob({
    workflowId: ctx.workflowId,
    segmentIndex: null,
    kind: 'COMPOSE',
    status: 'COMPLETED',
    progress: 100,
    resultUrl: composed.finalVideoUrl,
    durationMs: Math.max(0, rt.now() - startedAt),
  });
  return composed;
}

export async function finalizePostProdAndCommit(
  rt: OrchestratorRuntime,
  ctx: JobExecutionContext,
  params: FinalizeSuccessInput,
): Promise<WorkflowExecutionResult> {
  const composed = await composeWorkflowMedia(rt, ctx, params);
  await rt.stateStore.markCompleted(ctx.workflowId, {
    finalVideoUrl: composed.finalVideoUrl,
    coverUrl: composed.coverUrl,
    segmentVideos: params.segments,
    trafficPack: params.trafficPack,
  });
  const commitCount = Math.max(0, ctx.reservedVideos);
  if (commitCount > 0) {
    await rt.quota.commit(ctx.userId, commitCount, ctx.workflowId, ctx.idempotencyKey);
  }
  await rt.progressBus.publishCompleted(ctx.workflowId, composed.finalVideoUrl, composed.coverUrl);
  return {
    workflowId: ctx.workflowId,
    status: 'COMPLETED',
    finalVideoUrl: composed.finalVideoUrl,
    coverUrl: composed.coverUrl,
    copyText: params.copyText,
    visualPlan: params.visualPlan,
    trafficPack: params.trafficPack,
    refinedSegment: params.refinedSegment,
    committedVideos: commitCount,
    refundedVideos: 0,
  };
}
