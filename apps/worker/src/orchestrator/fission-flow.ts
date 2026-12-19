// Multi-variant viral fission execution and partial-failure video-quota settlement flow.
import type { AiHubRouter } from '@yusan/ai-hub';
import type { SourceAssetInput, VideoGenerateJobPayload, ViralFissionJobPayload } from '../contracts.js';
import { classifyWorkerError, isAuxiliaryChannelUnavailable } from './error-mapper.js';
import {
  buildFissionNote,
  composeWorkflowMedia,
  resolveEffectiveVoiceId,
  settleRefund,
  type OrchestratorRuntime,
} from './orchestrator-helpers.js';
import { runScriptStage } from './stage-script.js';
import { runSegmentsStage } from './stage-shots.js';
import { runVlmStage } from './stage-vlm.js';
import type { FissionVariantOutcome, WorkflowExecutionResult } from './types.js';

function buildVariantPayload(
  payload: ViralFissionJobPayload,
  variantNumber: number,
  variantWorkflowId: string,
): VideoGenerateJobPayload {
  return {
    jobType: 'video_generate',
    workflowId: variantWorkflowId,
    userId: payload.userId,
    idempotencyKey: `${payload.idempotencyKey}-v${variantNumber}`,
    reservedVideos: Math.max(1, Math.floor(payload.reservedVideos / Math.max(1, payload.variantCount))),
    structureMode: payload.structureMode,
    aspectRatio: payload.aspectRatio,
    clipDurationSec: payload.clipDurationSec,
    segmentCount: payload.segmentCount,
    sourceAssets: payload.sourceAssets,
    template: payload.template,
    menuItems: payload.menuItems,
    copyText: payload.copyText,
    businessName: payload.businessName,
    productHighlights: payload.productHighlights,
    promoHook: payload.promoHook,
    rescueBlurryPhotos: payload.rescueBlurryPhotos,
    selectedSegmentImageUrls: {},
    enableAudio: payload.enableAudio,
    enableSubtitle: payload.enableSubtitle,
    subtitleConfig: payload.subtitleConfig,
    voiceId: payload.voiceId,
    generateKeyframes: false,
    bgmUrl: payload.bgmUrl,
    endingCardText: payload.endingCardText,
    variationSeed: variantNumber,
  };
}

function applyRescuedAsset(
  assets: readonly SourceAssetInput[],
  primaryAssetId: string | undefined,
  rescuedUrl: string | undefined,
): SourceAssetInput[] {
  if (!primaryAssetId || !rescuedUrl) return [...assets];
  return assets.map((a) => (a.id === primaryAssetId ? { ...a, publicUrl: rescuedUrl } : a));
}

async function runOptionalVariantVlm(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  variantPayload: VideoGenerateJobPayload,
  signal?: AbortSignal,
) {
  if (variantPayload.sourceAssets.length === 0) {
    return { primaryReferenceUrl: undefined, vlmTags: null, effectiveAssets: variantPayload.sourceAssets };
  }
  const firstImage = variantPayload.sourceAssets.find((a) => a.kind === 'IMAGE') ?? variantPayload.sourceAssets[0];
  try {
    const vlm = await runVlmStage({
      context: variantPayload,
      sourceAssets: variantPayload.sourceAssets,
      aspectRatio: variantPayload.aspectRatio,
      rescueBlurryPhotos: variantPayload.rescueBlurryPhotos,
      businessName: variantPayload.businessName,
      router,
      mediaPersister: rt.mediaPersister,
      stateStore: rt.stateStore,
      signal,
    });
    const effectiveAssets = applyRescuedAsset(
      variantPayload.sourceAssets,
      vlm.primaryAssetId,
      vlm.rescuedAssetUrls[0],
    );
    return { primaryReferenceUrl: vlm.primaryReferenceUrl, vlmTags: vlm.vlmTags, effectiveAssets };
  } catch (error) {
    if (isAuxiliaryChannelUnavailable(error)) {
      return { primaryReferenceUrl: firstImage?.publicUrl, vlmTags: null, effectiveAssets: variantPayload.sourceAssets };
    }
    throw error;
  }
}

async function prepareVariantVlmAndPlan(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  variantPayload: VideoGenerateJobPayload,
  instruction: string,
  signal?: AbortSignal,
) {
  const { primaryReferenceUrl, vlmTags, effectiveAssets } = await runOptionalVariantVlm(
    rt, router, variantPayload, signal,
  );
  const planStage = await runScriptStage({
    context: variantPayload,
    template: variantPayload.template,
    menuItems: variantPayload.menuItems,
    structureMode: variantPayload.structureMode,
    aspectRatio: variantPayload.aspectRatio,
    clipDurationSec: variantPayload.clipDurationSec,
    segmentCount: variantPayload.segmentCount,
    copyText: variantPayload.copyText,
    businessName: variantPayload.businessName,
    productHighlights: variantPayload.productHighlights,
    promoHook: variantPayload.promoHook,
    instruction,
    sourceAssetIds: effectiveAssets.map((a) => a.id),
    vlmTags,
    variationSeed: variantPayload.variationSeed,
    router,
    stateStore: rt.stateStore,
    signal,
  });
  return { primaryReferenceUrl, effectiveAssets, planStage };
}

function buildFailedVariant(
  variantNumber: number,
  workflowId: string,
  errorCode: FissionVariantOutcome['errorCode'],
  errorMessage: string,
): FissionVariantOutcome {
  return { variantIndex: variantNumber, workflowId, status: 'FAILED', errorCode, errorMessage };
}

async function executeVariantStages(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  variantPayload: VideoGenerateJobPayload,
  variantNumber: number,
  instruction: string,
  concurrency: number,
  signal?: AbortSignal,
): Promise<FissionVariantOutcome> {
  const { primaryReferenceUrl, effectiveAssets, planStage } = await prepareVariantVlmAndPlan(
    rt, router, variantPayload, instruction, signal,
  );
  const stageRes = await runSegmentsStage({
    context: variantPayload,
    segments: planStage.visualPlan.segments,
    aspectRatio: variantPayload.aspectRatio,
    referenceImageUrl: primaryReferenceUrl,
    sourceAssets: effectiveAssets,
    generateKeyframes: variantPayload.generateKeyframes,
    enableAudio: variantPayload.enableAudio,
    voiceId: resolveEffectiveVoiceId(variantPayload.voiceId, variantPayload.menuItems),
    concurrency, router, ...rt, signal,
  });
  if (stageRes.failed.length > 0) {
    const err = stageRes.failed[0]?.error;
    return buildFailedVariant(
      variantNumber, variantPayload.workflowId,
      err?.errorCode ?? 'UPSTREAM_PROVIDER_ERROR', err?.messageZh ?? '裂变变体生成失败',
    );
  }
  const composed = await composeWorkflowMedia(rt, variantPayload, {
    aspectRatio: variantPayload.aspectRatio,
    segments: stageRes.succeeded,
    enableSubtitle: variantPayload.enableSubtitle,
    subtitleConfig: variantPayload.subtitleConfig,
    bgmUrl: variantPayload.bgmUrl,
    endingCardText: variantPayload.endingCardText,
    trafficPack: planStage.trafficPack,
    signal,
  });
  return {
    variantIndex: variantNumber, workflowId: variantPayload.workflowId,
    status: 'COMPLETED', finalVideoUrl: composed.finalVideoUrl, coverUrl: composed.coverUrl,
  };
}

async function runSingleVariantCore(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  variantPayload: VideoGenerateJobPayload,
  variantNumber: number,
  instruction: string,
  concurrency: number,
  signal?: AbortSignal,
): Promise<FissionVariantOutcome> {
  try {
    return await executeVariantStages(
      rt, router, variantPayload, variantNumber, instruction, concurrency, signal,
    );
  } catch (error) {
    const classified = classifyWorkerError(error);
    return buildFailedVariant(variantNumber, variantPayload.workflowId, classified.errorCode, classified.messageZh);
  }
}

async function settleFissionBatchOutcome(
  rt: OrchestratorRuntime,
  payload: ViralFissionJobPayload,
  variants: readonly FissionVariantOutcome[],
): Promise<WorkflowExecutionResult> {
  const succeeded = variants.filter((v) => v.status === 'COMPLETED');
  const failed = variants.filter((v) => v.status === 'FAILED');
  if (succeeded.length === 0) {
    const err = failed[0];
    const refunded = await settleRefund(
      rt, payload, err?.errorCode ?? 'UPSTREAM_PROVIDER_ERROR',
      err?.errorMessage ?? '全部裂变变体生成失败，已自动退还预扣视频次数。',
    );
    return { ...refunded, variants };
  }
  const perVariantCost = Math.max(1, Math.floor(payload.reservedVideos / payload.variantCount));
  const committedVideos = Math.min(payload.reservedVideos, succeeded.length * perVariantCost);
  const refundedVideos = Math.max(0, payload.reservedVideos - committedVideos);
  if (committedVideos > 0) {
    await rt.quota.commit(payload.userId, committedVideos, payload.workflowId, payload.idempotencyKey);
  }
  if (refundedVideos > 0) {
    const refundKey = committedVideos > 0 ? `${payload.idempotencyKey}:partial-refund` : payload.idempotencyKey;
    const reason = `同款裂变部分变体失败（成功 ${succeeded.length}/${payload.variantCount}），已退还 ${refundedVideos} 次`;
    await rt.quota.refund(payload.userId, refundedVideos, payload.workflowId, reason, refundKey);
  }
  const primary = succeeded[0]!;
  await rt.stateStore.markCompleted(payload.workflowId, {
    finalVideoUrl: primary.finalVideoUrl ?? '', coverUrl: primary.coverUrl ?? '', segmentVideos: [], variants,
  });
  await rt.progressBus.publishCompleted(payload.workflowId, primary.finalVideoUrl ?? '', primary.coverUrl);
  return {
    workflowId: payload.workflowId, status: 'COMPLETED', finalVideoUrl: primary.finalVideoUrl,
    coverUrl: primary.coverUrl, variants, committedVideos, refundedVideos,
  };
}

export async function runMultiVariantFissionFlow(
  rt: OrchestratorRuntime,
  router: AiHubRouter,
  payload: ViralFissionJobPayload,
  concurrency: number,
  signal?: AbortSignal,
): Promise<WorkflowExecutionResult> {
  const variants: FissionVariantOutcome[] = [];
  for (let i = 0; i < payload.variantCount; i += 1) {
    const variantNum = i + 1;
    const variantWfId = payload.variantWorkflowIds[i] ?? `${payload.workflowId}-v${variantNum}`;
    const variantPayload = buildVariantPayload(payload, variantNum, variantWfId);
    const instruction = buildFissionNote(payload, variantNum);
    variants.push(
      await runSingleVariantCore(rt, router, variantPayload, variantNum, instruction, concurrency, signal),
    );
  }
  return settleFissionBatchOutcome(rt, payload, variants);
}
