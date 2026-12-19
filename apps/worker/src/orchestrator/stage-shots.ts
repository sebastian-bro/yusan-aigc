// Dynamic segment execution stage supporting SINGLE_CLIP and MULTI_SEGMENT with selected keyframes.
import type { AiHubRouter, CapabilityRoutingContext } from '@yusan/ai-hub';
import type { AspectRatio, VisualSegment } from '@yusan/shared';
import type {
  JobExecutionContext,
  SelectedSegmentImageMap,
  SourceAssetInput,
} from '../contracts.js';
import {
  resolveExternalImageUrl,
  resolveExternalImageUrlList,
  type MediaPersister,
} from '../media-persister.js';
import type { ProgressPublisher } from '../progress-bus.js';
import {
  classifyWorkerError,
  isAuxiliaryChannelUnavailable,
  type ClassifiedWorkerError,
} from './error-mapper.js';
import {
  generateSegmentKeyframe,
  pollUntilVideoReady,
  synthesizeSegmentAudio,
} from './shot-media-tasks.js';
import {
  buildRoutingContext,
  type PersistedSegmentMedia,
  type WorkflowStateStore,
} from './types.js';

export interface SingleSegmentRunInput {
  context: JobExecutionContext;
  segment: VisualSegment;
  aspectRatio: AspectRatio;
  referenceImageUrl?: string;
  endImageUrl?: string;
  referenceImageUrls?: readonly string[];
  selectedKeyframeUrl?: string;
  negativePrompt?: string;
  generateKeyframe: boolean;
  enableAudio: boolean;
  voiceId?: string;
  seed?: number;
  router: AiHubRouter;
  mediaPersister: MediaPersister;
  stateStore: WorkflowStateStore;
  progressBus: ProgressPublisher;
  pollIntervalMs: number;
  pollTimeoutMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  signal?: AbortSignal;
}

export interface SegmentExecutionFailure {
  segmentIndex: number;
  error: ClassifiedWorkerError;
}

export type SingleSegmentOutcome =
  | { ok: true; media: PersistedSegmentMedia }
  | { ok: false; failure: SegmentExecutionFailure };

export interface SegmentsStageInput {
  context: JobExecutionContext;
  segments: readonly VisualSegment[];
  aspectRatio: AspectRatio;
  referenceImageUrl?: string;
  sourceAssets?: readonly SourceAssetInput[];
  selectedSegmentImageUrls?: SelectedSegmentImageMap;
  generateKeyframes: boolean;
  enableAudio: boolean;
  voiceId?: string;
  concurrency: number;
  router: AiHubRouter;
  mediaPersister: MediaPersister;
  stateStore: WorkflowStateStore;
  progressBus: ProgressPublisher;
  pollIntervalMs: number;
  pollTimeoutMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  signal?: AbortSignal;
}

export interface SegmentsStageResult {
  succeeded: PersistedSegmentMedia[];
  failed: SegmentExecutionFailure[];
}

async function generateAndPersistSegmentVideo(
  input: SingleSegmentRunInput,
  routingCtx: CapabilityRoutingContext,
  imageUrl: string | undefined,
): Promise<string> {
  const startedAt = input.now();
  const videoPrompt = `${input.segment.visualPrompt}。运镜：${input.segment.cameraHint}`;
  const uid = input.context.userId;
  const resolvedImageUrl = await resolveExternalImageUrl(imageUrl, input.mediaPersister, input.signal, uid);
  const resolvedEndImageUrl = await resolveExternalImageUrl(input.endImageUrl, input.mediaPersister, input.signal, uid);
  const resolvedRefUrls = await resolveExternalImageUrlList(input.referenceImageUrls, input.mediaPersister, input.signal, uid);
  const submitted = await input.router.submitVideo(routingCtx, {
    prompt: videoPrompt, negativePrompt: input.negativePrompt || undefined,
    imageUrl: resolvedImageUrl, endImageUrl: resolvedEndImageUrl, referenceImageUrls: resolvedRefUrls,
    aspectRatio: input.aspectRatio, durationSeconds: input.segment.durationSec, seed: input.seed,
  });
  const readyVideo =
    submitted.data.status === 'SUCCEEDED' && submitted.data.videoUrl
      ? { videoUrl: submitted.data.videoUrl, downloadHeaders: submitted.data.downloadHeaders }
      : await pollUntilVideoReady(input, submitted.channelId, submitted.data.taskId);
  const persistedVideo = await input.mediaPersister.persistFromUrl({
    sourceUrl: readyVideo.videoUrl,
    userId: uid,
    workflowId: input.context.workflowId,
    fallbackExtension: 'mp4',
    ...(readyVideo.downloadHeaders ? { headers: readyVideo.downloadHeaders } : {}),
    signal: input.signal,
  });
  await input.stateStore.recordJob({
    workflowId: input.context.workflowId, segmentIndex: input.segment.segmentIndex, kind: 'VIDEO',
    status: 'COMPLETED', progress: 100, channelId: submitted.channelId, modelUsed: submitted.model,
    promptFinal: videoPrompt, upstreamTaskId: submitted.data.taskId, resultUrl: persistedVideo.publicUrl,
    durationMs: Math.max(0, input.now() - startedAt),
  });
  return persistedVideo.publicUrl;
}

async function executeSegmentBody(input: SingleSegmentRunInput): Promise<PersistedSegmentMedia> {
  const routingCtx = buildRoutingContext({ signal: input.signal });
  let imageUrl = input.selectedKeyframeUrl ?? input.referenceImageUrl;
  let keyframeUrl = input.selectedKeyframeUrl;
  if (!keyframeUrl && input.generateKeyframe) {
    try {
      keyframeUrl = await generateSegmentKeyframe(input, routingCtx);
      imageUrl = keyframeUrl;
    } catch (error) {
      if (!isAuxiliaryChannelUnavailable(error)) {
        throw error;
      }
      keyframeUrl = undefined;
    }
  }
  const videoUrl = await generateAndPersistSegmentVideo(input, routingCtx, imageUrl);
  const audioUrl = (await synthesizeSegmentAudio(input, routingCtx)) ?? undefined;
  return {
    segmentIndex: input.segment.segmentIndex,
    videoUrl,
    durationSec: input.segment.durationSec,
    audioUrl,
    keyframeUrl,
    subtitleText: input.segment.narration,
  };
}

export async function runSingleSegment(input: SingleSegmentRunInput): Promise<SingleSegmentOutcome> {
  const startedAt = input.now();
  try {
    const media = await executeSegmentBody(input);
    return { ok: true, media };
  } catch (error) {
    const classified = classifyWorkerError(error);
    await input.stateStore.recordJob({
      workflowId: input.context.workflowId,
      segmentIndex: input.segment.segmentIndex,
      kind: 'VIDEO',
      status: 'FAILED',
      progress: 0,
      errorCode: classified.errorCode,
      errorMsg: classified.messageZh,
      durationMs: Math.max(0, input.now() - startedAt),
    });
    return {
      ok: false,
      failure: { segmentIndex: input.segment.segmentIndex, error: classified },
    };
  }
}

async function collectBatchOutcomes(
  outcomes: readonly SingleSegmentOutcome[],
  input: SegmentsStageInput,
  acc: { succeeded: PersistedSegmentMedia[]; failed: SegmentExecutionFailure[]; completed: number },
): Promise<void> {
  for (const outcome of outcomes) {
    acc.completed += 1;
    if (outcome.ok) {
      acc.succeeded.push(outcome.media);
    } else {
      acc.failed.push(outcome.failure);
    }
    const progress = 35 + Math.round((acc.completed / input.segments.length) * 40);
    await input.progressBus.publish({
      workflowId: input.context.workflowId,
      status: 'PROCESSING',
      stage: 'SHOT_GENERATION',
      progress,
      segmentIndex: outcome.ok ? outcome.media.segmentIndex : outcome.failure.segmentIndex,
    });
  }
}

function resolveSegmentBinding(
  segment: VisualSegment,
  imageAssets: readonly SourceAssetInput[],
  input: SegmentsStageInput,
) {
  const selectedKeyframeUrl =
    input.selectedSegmentImageUrls?.[String(segment.segmentIndex)] ??
    segment.selectedImageUrl ??
    undefined;
  const boundAssetUrl = segment.boundAssetId
    ? imageAssets.find((a) => a.id === segment.boundAssetId)?.publicUrl
    : undefined;
  const roundRobinUrl =
    imageAssets.length > 0
      ? imageAssets[(segment.segmentIndex - 1) % imageAssets.length]?.publicUrl
      : undefined;
  const segmentRefUrl = boundAssetUrl ?? roundRobinUrl ?? input.referenceImageUrl;
  const endImageUrl = segment.endImageUrl ?? undefined;
  const referenceImageUrls = segment.referenceImageUrls?.length
    ? segment.referenceImageUrls
    : input.segments.length === 1 && imageAssets.length > 1
      ? imageAssets.slice(0, 4).map((a) => a.publicUrl)
      : segmentRefUrl
        ? [segmentRefUrl]
        : undefined;
  return { selectedKeyframeUrl, segmentRefUrl, endImageUrl, referenceImageUrls };
}

export async function runSegmentsStage(input: SegmentsStageInput): Promise<SegmentsStageResult> {
  const acc = {
    succeeded: [] as PersistedSegmentMedia[],
    failed: [] as SegmentExecutionFailure[],
    completed: 0,
  };
  const imageAssets = (input.sourceAssets ?? []).filter((a) => a.kind === 'IMAGE');
  const batchSize = Math.max(1, input.concurrency);
  for (let start = 0; start < input.segments.length; start += batchSize) {
    const batch = input.segments.slice(start, start + batchSize);
    const outcomes = await Promise.all(
      batch.map((segment) => {
        const binding = resolveSegmentBinding(segment, imageAssets, input);
        return runSingleSegment({
          ...input,
          segment,
          referenceImageUrl: binding.segmentRefUrl,
          endImageUrl: binding.endImageUrl,
          referenceImageUrls: binding.referenceImageUrls,
          selectedKeyframeUrl: binding.selectedKeyframeUrl,
          generateKeyframe: binding.selectedKeyframeUrl ? false : input.generateKeyframes,
        });
      }),
    );
    await collectBatchOutcomes(outcomes, input, acc);
  }
  acc.succeeded.sort((a, b) => a.segmentIndex - b.segmentIndex);
  return { succeeded: acc.succeeded, failed: acc.failed };
}
