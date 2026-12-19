// Segment-level IMAGE keyframe, async VIDEO polling, and AUDIO synthesis helpers.
import { AiHubError, type AiHubRouter, type CapabilityRoutingContext } from '@yusan/ai-hub';
import type { AspectRatio, VisualSegment } from '@yusan/shared';
import type { JobExecutionContext } from '../contracts.js';
import { detectMediaFormat } from '../media-magic.js';
import {
  resolveExternalImageUrl,
  resolveExternalImageUrlList,
  type MediaPersister,
} from '../media-persister.js';
import { isAuxiliaryChannelUnavailable } from './error-mapper.js';
import type { WorkflowStateStore } from './types.js';

export interface SegmentMediaTaskContext {
  context: JobExecutionContext;
  segment: VisualSegment;
  aspectRatio: AspectRatio;
  referenceImageUrl?: string;
  endImageUrl?: string;
  referenceImageUrls?: readonly string[];
  enableAudio: boolean;
  voiceId?: string;
  router: AiHubRouter;
  mediaPersister: MediaPersister;
  stateStore: WorkflowStateStore;
  pollIntervalMs: number;
  pollTimeoutMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => number;
  signal?: AbortSignal;
}

async function persistKeyframeBuffer(
  input: SegmentMediaTaskContext,
  base64: string,
  hintMime?: string,
) {
  const buffer = Buffer.from(base64, 'base64');
  const detected = detectMediaFormat(buffer);
  const fallbackExt = hintMime === 'image/jpeg' ? 'jpg' : hintMime === 'image/webp' ? 'webp' : 'png';
  return input.mediaPersister.persistBuffer({
    buffer,
    userId: input.context.userId,
    workflowId: input.context.workflowId,
    extension: detected?.kind === 'IMAGE' ? detected.extension : fallbackExt,
  });
}

export async function generateSegmentKeyframe(
  input: SegmentMediaTaskContext,
  routingCtx: CapabilityRoutingContext,
): Promise<string> {
  const prompt = input.segment.imagePrompt || input.segment.visualPrompt;
  const uid = input.context.userId;
  const resolvedRefUrl = await resolveExternalImageUrl(input.referenceImageUrl, input.mediaPersister, input.signal, uid);
  const rawList = resolvedRefUrl ? [resolvedRefUrl, ...(input.referenceImageUrls ?? [])] : input.referenceImageUrls;
  const resolvedRefList = await resolveExternalImageUrlList(rawList, input.mediaPersister, input.signal, uid);
  const res = await input.router.generateImage(routingCtx, {
    prompt, aspectRatio: input.aspectRatio,
    referenceImageUrl: resolvedRefUrl ?? resolvedRefList?.[0], referenceImageUrls: resolvedRefList, count: 1,
  });
  const first = res.data.images[0];
  if (!first) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '生图渠道未返回关键帧图片', { channelId: res.channelId });
  }
  const persisted = first.base64
    ? await persistKeyframeBuffer(input, first.base64, first.mimeType)
    : await input.mediaPersister.persistFromUrl({
        sourceUrl: first.url ?? '', userId: uid, workflowId: input.context.workflowId,
        fallbackExtension: 'png', signal: input.signal,
      });
  await input.stateStore.recordJob({
    workflowId: input.context.workflowId, segmentIndex: input.segment.segmentIndex, kind: 'IMAGE',
    status: 'COMPLETED', progress: 100, channelId: res.channelId, modelUsed: res.model,
    promptFinal: prompt, resultUrl: persisted.publicUrl, durationMs: res.latencyMs,
  });
  return persisted.publicUrl;
}

export interface ReadyVideoMedia {
  videoUrl: string;
  downloadHeaders?: Record<string, string>;
}

export async function pollUntilVideoReady(
  input: SegmentMediaTaskContext,
  channelId: string,
  taskId: string,
): Promise<ReadyVideoMedia> {
  const startedAt = input.now();
  while (true) {
    const polled = await input.router.pollVideoByChannelId(
      channelId,
      { taskId },
      { signal: input.signal },
    );
    if (polled.status === 'SUCCEEDED' && polled.videoUrl) {
      return { videoUrl: polled.videoUrl, downloadHeaders: polled.downloadHeaders };
    }
    if (polled.status === 'FAILED') {
      throw new AiHubError(
        'UPSTREAM_SERVER_ERROR',
        polled.errorMessage ?? '上游视频生成任务失败',
        { channelId },
      );
    }
    if (input.now() - startedAt >= input.pollTimeoutMs) {
      throw new AiHubError('UPSTREAM_TIMEOUT', '视频生成轮询超时', {
        retryable: true,
        channelId,
      });
    }
    await input.sleep(input.pollIntervalMs, input.signal);
  }
}

export async function synthesizeSegmentAudio(
  input: SegmentMediaTaskContext,
  routingCtx: CapabilityRoutingContext,
): Promise<string | null> {
  const text = input.segment.narration.trim();
  if (!input.enableAudio || text.length === 0) return null;
  let audioRes;
  try {
    audioRes = await input.router.synthesizeAudio(routingCtx, {
      text, voice: input.voiceId, format: 'mp3', language: 'zh-CN',
    });
  } catch (error) {
    if (isAuxiliaryChannelUnavailable(error)) return null;
    throw error;
  }
  const persisted = audioRes.data.audioBase64
    ? await input.mediaPersister.persistBuffer({
        buffer: Buffer.from(audioRes.data.audioBase64, 'base64'),
        userId: input.context.userId,
        workflowId: input.context.workflowId,
        extension: audioRes.data.format,
        contentType: audioRes.data.mimeType,
      })
    : await input.mediaPersister.persistFromUrl({
        sourceUrl: audioRes.data.audioUrl ?? '',
        userId: input.context.userId,
        workflowId: input.context.workflowId,
        fallbackExtension: audioRes.data.format,
        signal: input.signal,
      });
  await input.stateStore.recordJob({
    workflowId: input.context.workflowId, segmentIndex: input.segment.segmentIndex, kind: 'AUDIO',
    status: 'COMPLETED', progress: 100, channelId: audioRes.channelId, modelUsed: audioRes.model,
    promptFinal: text, resultUrl: persisted.publicUrl, durationMs: audioRes.latencyMs,
  });
  return persisted.publicUrl;
}
