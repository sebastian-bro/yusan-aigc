// Dynamic segment execution helper and single-segment refine / reroll orchestration flows.
import type { AiHubRouter } from '@yusan/ai-hub';
import {
  compileAnnotationRefinePrompt,
  type AspectRatio,
  type MediaUrl,
  type SubtitleConfig,
  type TrafficPack,
  type VisualPlan,
  type VisualSegment,
} from '@yusan/shared';
import type {
  JobExecutionContext,
  SelectedSegmentImageMap,
  ShotRefineJobPayload,
  ShotRerollJobPayload,
  SourceAssetInput,
} from '../contracts.js';
import {
  finalizePostProdAndCommit,
  settleRefund,
  type OrchestratorRuntime,
} from './orchestrator-helpers.js';
import { runSegmentsStage, runSingleSegment } from './stage-shots.js';
import type { PersistedSegmentMedia, WorkflowExecutionResult } from './types.js';

export interface ExecuteSegmentsParams {
  segments: readonly VisualSegment[];
  aspectRatio: AspectRatio;
  referenceImageUrl?: string;
  sourceAssets?: readonly SourceAssetInput[];
  selectedSegmentImageUrls?: SelectedSegmentImageMap;
  generateKeyframes: boolean;
  enableAudio: boolean;
  enableSubtitle: boolean;
  subtitleConfig?: SubtitleConfig | null;
  voiceId?: string;
  bgmUrl?: string;
  endingCardText?: string;
  copyText?: string;
  visualPlan?: VisualPlan;
  trafficPack?: TrafficPack;
  concurrency: number;
  signal?: AbortSignal;
}

export async function executeSegmentsAndFinish(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  ctx: JobExecutionContext,
  params: ExecuteSegmentsParams,
): Promise<WorkflowExecutionResult> {
  await rt.progressBus.publishStage(ctx.workflowId, 'SHOT_GENERATION', 35);
  const stageRes = await runSegmentsStage({
    context: ctx,
    segments: params.segments,
    aspectRatio: params.aspectRatio,
    referenceImageUrl: params.referenceImageUrl,
    sourceAssets: params.sourceAssets,
    selectedSegmentImageUrls: params.selectedSegmentImageUrls,
    generateKeyframes: params.generateKeyframes,
    enableAudio: params.enableAudio,
    voiceId: params.voiceId,
    concurrency: params.concurrency,
    router,
    ...rt,
    signal: params.signal,
  });
  if (stageRes.failed.length > 0) {
    const firstErr = stageRes.failed[0]?.error;
    const errorCode = firstErr?.errorCode ?? 'UPSTREAM_PROVIDER_ERROR';
    const messageZh = firstErr?.messageZh ?? '视频片段生成失败，已自动退还预扣视频次数。';
    return settleRefund(rt, ctx, errorCode, messageZh);
  }
  return finalizePostProdAndCommit(rt, ctx, {
    aspectRatio: params.aspectRatio,
    segments: stageRes.succeeded,
    enableSubtitle: params.enableSubtitle,
    subtitleConfig: params.subtitleConfig,
    bgmUrl: params.bgmUrl,
    endingCardText: params.endingCardText,
    copyText: params.copyText,
    visualPlan: params.visualPlan,
    trafficPack: params.trafficPack,
    signal: params.signal,
  });
}

export function mergeSplicedSegments(
  allSegments: readonly VisualSegment[],
  existingVideos: readonly MediaUrl[],
  replacedSegment: PersistedSegmentMedia,
): PersistedSegmentMedia[] {
  const result: PersistedSegmentMedia[] = [];
  allSegments.forEach((seg, idx) => {
    if (seg.segmentIndex === replacedSegment.segmentIndex) {
      result.push(replacedSegment);
      return;
    }
    const existingUrl = existingVideos[seg.segmentIndex - 1] ?? existingVideos[idx];
    if (existingUrl) {
      result.push({
        segmentIndex: seg.segmentIndex,
        videoUrl: existingUrl,
        durationSec: seg.durationSec,
        subtitleText: seg.narration,
      });
    }
  });
  if (result.length === 0) {
    result.push(replacedSegment);
  }
  return result.sort((a, b) => a.segmentIndex - b.segmentIndex);
}

function buildRefinedSegment(payload: ShotRefineJobPayload): {
  segment: VisualSegment;
  negativePrompt: string;
} {
  const compiled = compileAnnotationRefinePrompt({
    boxes: payload.boxes,
    targetKind: 'VIDEO',
    actionPreset: payload.actionPreset,
    fixMenuItems: payload.fixMenuItems,
    instruction: payload.instruction,
    originalSegment: payload.originalSegment,
  });
  return {
    segment: {
      ...payload.originalSegment,
      visualPrompt: compiled.refinedVisualPrompt,
      cameraHint: compiled.refinedMotionPrompt,
      imagePrompt: compiled.refinedVisualPrompt,
    },
    negativePrompt: compiled.negativePrompt,
  };
}

export async function runShotRefineFlow(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  payload: ShotRefineJobPayload,
  signal?: AbortSignal,
): Promise<WorkflowExecutionResult> {
  await rt.stateStore.markStatus(payload.workflowId, 'PROCESSING', 25);
  await rt.progressBus.publishStage(payload.workflowId, 'SHOT_GENERATION', 30);
  const { segment: refinedSegment, negativePrompt } = buildRefinedSegment(payload);
  const outcome = await runSingleSegment({
    context: payload,
    segment: refinedSegment,
    aspectRatio: payload.aspectRatio,
    referenceImageUrl: payload.referenceImageUrl,
    endImageUrl: payload.originalSegment.endImageUrl ?? undefined,
    referenceImageUrls: payload.originalSegment.referenceImageUrls,
    negativePrompt,
    generateKeyframe: payload.generateKeyframe,
    enableAudio: payload.enableAudio,
    voiceId: payload.voiceId,
    router,
    ...rt,
    signal,
  });
  if (!outcome.ok) {
    return settleRefund(rt, payload, outcome.failure.error.errorCode, outcome.failure.error.messageZh);
  }
  const spliced = mergeSplicedSegments(payload.allSegments, payload.existingSegmentVideos, outcome.media);
  return finalizePostProdAndCommit(rt, payload, {
    aspectRatio: payload.aspectRatio,
    segments: spliced,
    enableSubtitle: payload.enableSubtitle,
    subtitleConfig: payload.subtitleConfig,
    bgmUrl: payload.bgmUrl,
    endingCardText: payload.endingCardText,
    refinedSegment,
    signal,
  });
}

export async function runShotRerollFlow(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  payload: ShotRerollJobPayload,
  signal?: AbortSignal,
): Promise<WorkflowExecutionResult> {
  await rt.stateStore.markStatus(payload.workflowId, 'PROCESSING', 25);
  await rt.progressBus.publishStage(payload.workflowId, 'SHOT_GENERATION', 35);
  const segmentToRun: VisualSegment = payload.customPrompt
    ? { ...payload.segment, visualPrompt: `${payload.segment.visualPrompt}。${payload.customPrompt}`.slice(0, 1480) }
    : payload.segment;
  const outcome = await runSingleSegment({
    context: payload,
    segment: segmentToRun,
    aspectRatio: payload.aspectRatio,
    referenceImageUrl: payload.referenceImageUrl,
    endImageUrl: payload.segment.endImageUrl ?? undefined,
    referenceImageUrls: payload.segment.referenceImageUrls,
    generateKeyframe: false,
    enableAudio: payload.enableAudio,
    voiceId: payload.voiceId,
    seed: payload.seed,
    router,
    ...rt,
    signal,
  });
  if (!outcome.ok) {
    return settleRefund(rt, payload, outcome.failure.error.errorCode, outcome.failure.error.messageZh);
  }
  const spliced = mergeSplicedSegments(payload.allSegments, payload.existingSegmentVideos, outcome.media);
  return finalizePostProdAndCommit(rt, payload, {
    aspectRatio: payload.aspectRatio,
    segments: spliced,
    enableSubtitle: payload.enableSubtitle,
    subtitleConfig: payload.subtitleConfig,
    bgmUrl: payload.bgmUrl,
    endingCardText: payload.endingCardText,
    signal,
  });
}
