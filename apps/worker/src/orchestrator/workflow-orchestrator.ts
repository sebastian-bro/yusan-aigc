// Multi-model DAG workflow orchestrator for SINGLE_CLIP and MULTI_SEGMENT video pipelines.
import {
  AiHubRouter,
  MemoryCircuitBreaker,
  createDefaultDriverRegistry,
  type CircuitBreakerStore,
  type DriverRegistry,
} from '@yusan/ai-hub';
import {
  JobExecutionContextSchema,
  parseWorkerJobPayload,
  type SourceAssetInput,
  type VideoGenerateJobPayload,
  type ViralFissionJobPayload,
  type WorkerJobPayload,
} from '../contracts.js';
import type { MediaPersister } from '../media-persister.js';
import type { ProgressPublisher } from '../progress-bus.js';
import { classifyWorkerError, isAuxiliaryChannelUnavailable } from './error-mapper.js';
import { runMultiVariantFissionFlow } from './fission-flow.js';
import {
  buildFissionNote,
  defaultSleep,
  resolveEffectiveVoiceId,
  settleRefund,
  type OrchestratorRuntime,
} from './orchestrator-helpers.js';
import {
  executeSegmentsAndFinish,
  runShotRefineFlow,
  runShotRerollFlow,
} from './shot-flows.js';
import { runScriptStage } from './stage-script.js';
import { runVlmStage } from './stage-vlm.js';
import type {
  ChannelLoader,
  PostProdProcessor,
  QuotaCallback,
  WorkflowExecutionResult,
  WorkflowStateStore,
} from './types.js';

export interface WorkflowOrchestratorDeps {
  channelLoader: ChannelLoader;
  stateStore: WorkflowStateStore;
  quota: QuotaCallback;
  progressBus: ProgressPublisher;
  mediaPersister: MediaPersister;
  postProd: PostProdProcessor;
  circuitBreaker?: CircuitBreakerStore;
  driverRegistry?: DriverRegistry;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  shotConcurrency?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

function applyRescuedPrimaryAsset(
  sourceAssets: readonly SourceAssetInput[],
  primaryAssetId: string | undefined,
  rescuedUrl: string | undefined,
): SourceAssetInput[] {
  if (!primaryAssetId || !rescuedUrl) return [...sourceAssets];
  return sourceAssets.map((asset) =>
    asset.id === primaryAssetId ? { ...asset, publicUrl: rescuedUrl } : asset,
  );
}

export class WorkflowOrchestrator {
  private readonly channelLoader: ChannelLoader;
  private readonly runtime: OrchestratorRuntime;
  private readonly circuitBreaker: CircuitBreakerStore;
  private readonly driverRegistry: DriverRegistry;
  private readonly shotConcurrency: number;

  constructor(deps: WorkflowOrchestratorDeps) {
    this.channelLoader = deps.channelLoader;
    this.circuitBreaker = deps.circuitBreaker ?? new MemoryCircuitBreaker();
    this.driverRegistry = deps.driverRegistry ?? createDefaultDriverRegistry();
    this.shotConcurrency = deps.shotConcurrency ?? 3;
    this.runtime = {
      stateStore: deps.stateStore,
      quota: deps.quota,
      progressBus: deps.progressBus,
      mediaPersister: deps.mediaPersister,
      postProd: deps.postProd,
      pollIntervalMs: deps.pollIntervalMs ?? 2500,
      pollTimeoutMs: deps.pollTimeoutMs ?? 300_000,
      sleep: deps.sleep ?? defaultSleep,
      now: deps.now ?? (() => Date.now()),
    };
  }

  private createRouter(): AiHubRouter {
    return new AiHubRouter({
      channelProvider: () => this.channelLoader.loadChannels(),
      circuitBreaker: this.circuitBreaker,
      driverRegistry: this.driverRegistry,
      now: this.runtime.now,
    });
  }

  async execute(rawPayload: unknown, signal?: AbortSignal): Promise<WorkflowExecutionResult> {
    let payload: WorkerJobPayload;
    try {
      payload = parseWorkerJobPayload(rawPayload);
    } catch (error) {
      const parsedCtx = JobExecutionContextSchema.safeParse(rawPayload);
      if (parsedCtx.success) {
        return settleRefund(
          this.runtime,
          parsedCtx.data,
          'VALIDATION_ERROR',
          '任务参数校验失败，预扣视频次数已自动退还',
        );
      }
      throw error;
    }
    try {
      return await this.dispatch(payload, signal);
    } catch (error) {
      const classified = classifyWorkerError(error);
      return settleRefund(this.runtime, payload, classified.errorCode, classified.messageZh);
    }
  }

  private dispatch(
    payload: WorkerJobPayload,
    signal?: AbortSignal,
  ): Promise<WorkflowExecutionResult> {
    const router = this.createRouter();
    switch (payload.jobType) {
      case 'video_generate':
        return this.runVideoGeneratePipeline(router, payload, undefined, signal);
      case 'shot_refine':
        return runShotRefineFlow(this.runtime, router, payload, signal);
      case 'shot_reroll':
        return runShotRerollFlow(this.runtime, router, payload, signal);
      case 'viral_fission':
        return this.runViralFissionPipeline(router, payload, signal);
    }
  }

  private async runOptionalVlmStage(
    router: AiHubRouter,
    payload: VideoGenerateJobPayload,
    signal?: AbortSignal,
  ) {
    if (payload.sourceAssets.length === 0) {
      return { primaryReferenceUrl: undefined, vlmTags: null, effectiveAssets: payload.sourceAssets };
    }
    const firstImage = payload.sourceAssets.find((a) => a.kind === 'IMAGE') ?? payload.sourceAssets[0];
    await this.runtime.progressBus.publishStage(payload.workflowId, 'VLM_TAGGING', 10);
    try {
      const vlm = await runVlmStage({
        context: payload,
        sourceAssets: payload.sourceAssets,
        aspectRatio: payload.aspectRatio,
        rescueBlurryPhotos: payload.rescueBlurryPhotos,
        businessName: payload.businessName,
        router,
        mediaPersister: this.runtime.mediaPersister,
        stateStore: this.runtime.stateStore,
        signal,
      });
      const effectiveAssets = applyRescuedPrimaryAsset(
        payload.sourceAssets,
        vlm.primaryAssetId,
        vlm.rescuedAssetUrls[0],
      );
      return { primaryReferenceUrl: vlm.primaryReferenceUrl, vlmTags: vlm.vlmTags, effectiveAssets };
    } catch (error) {
      if (isAuxiliaryChannelUnavailable(error)) {
        return { primaryReferenceUrl: firstImage?.publicUrl, vlmTags: null, effectiveAssets: payload.sourceAssets };
      }
      throw error;
    }
  }

  private async runVideoPreStages(
    router: AiHubRouter,
    payload: VideoGenerateJobPayload,
    instruction?: string,
    signal?: AbortSignal,
  ) {
    await this.runtime.stateStore.markStatus(payload.workflowId, 'PROCESSING', 10);
    const { primaryReferenceUrl, vlmTags, effectiveAssets } = await this.runOptionalVlmStage(
      router,
      payload,
      signal,
    );
    await this.runtime.progressBus.publishStage(payload.workflowId, 'SCRIPT_WRITING', 25);
    const planStage = await runScriptStage({
      context: payload,
      template: payload.template,
      menuItems: payload.menuItems,
      structureMode: payload.structureMode,
      aspectRatio: payload.aspectRatio,
      clipDurationSec: payload.clipDurationSec,
      segmentCount: payload.segmentCount,
      copyText: payload.copyText,
      userIdea: payload.userIdea,
      businessName: payload.businessName,
      productHighlights: payload.productHighlights,
      promoHook: payload.promoHook,
      instruction,
      sourceAssetIds: effectiveAssets.map((a) => a.id),
      vlmTags,
      variationSeed: payload.variationSeed,
      confirmedSegments: payload.confirmedSegments,
      existingTrafficPack: payload.trafficPack,
      router,
      stateStore: this.runtime.stateStore,
      signal,
    });
    return { primaryReferenceUrl, effectiveAssets, planStage };
  }

  private async runVideoGeneratePipeline(
    router: AiHubRouter,
    payload: VideoGenerateJobPayload,
    instruction?: string,
    signal?: AbortSignal,
  ): Promise<WorkflowExecutionResult> {
    const { primaryReferenceUrl, effectiveAssets, planStage } = await this.runVideoPreStages(
      router,
      payload,
      instruction,
      signal,
    );
    return executeSegmentsAndFinish(this.runtime, router, payload, {
      segments: planStage.visualPlan.segments,
      aspectRatio: payload.aspectRatio,
      referenceImageUrl: primaryReferenceUrl,
      sourceAssets: effectiveAssets,
      selectedSegmentImageUrls: payload.selectedSegmentImageUrls,
      generateKeyframes: payload.generateKeyframes,
      enableAudio: payload.enableAudio,
      enableSubtitle: payload.enableSubtitle,
      subtitleConfig: payload.subtitleConfig,
      voiceId: resolveEffectiveVoiceId(payload.voiceId, payload.menuItems),
      bgmUrl: payload.bgmUrl,
      endingCardText: payload.endingCardText,
      copyText: planStage.copyText,
      visualPlan: planStage.visualPlan,
      trafficPack: planStage.trafficPack,
      concurrency: this.shotConcurrency,
      signal,
    });
  }

  private runViralFissionPipeline(
    router: AiHubRouter,
    payload: ViralFissionJobPayload,
    signal?: AbortSignal,
  ): Promise<WorkflowExecutionResult> {
    if (payload.variantCount <= 1) {
      const single: VideoGenerateJobPayload = {
        jobType: 'video_generate', workflowId: payload.workflowId, userId: payload.userId,
        idempotencyKey: payload.idempotencyKey, reservedVideos: payload.reservedVideos,
        structureMode: payload.structureMode, aspectRatio: payload.aspectRatio,
        clipDurationSec: payload.clipDurationSec, segmentCount: payload.segmentCount,
        sourceAssets: payload.sourceAssets, template: payload.template, menuItems: payload.menuItems,
        copyText: payload.copyText, businessName: payload.businessName,
        productHighlights: payload.productHighlights, promoHook: payload.promoHook,
        rescueBlurryPhotos: payload.rescueBlurryPhotos, selectedSegmentImageUrls: {},
        enableAudio: payload.enableAudio, enableSubtitle: payload.enableSubtitle,
        subtitleConfig: payload.subtitleConfig, voiceId: payload.voiceId,
        generateKeyframes: false, bgmUrl: payload.bgmUrl, endingCardText: payload.endingCardText,
        variationSeed: payload.variantIndex,
      };
      return this.runVideoGeneratePipeline(router, single, buildFissionNote(payload, payload.variantIndex), signal);
    }
    return runMultiVariantFissionFlow(this.runtime, router, payload, this.shotConcurrency, signal);
  }
}
