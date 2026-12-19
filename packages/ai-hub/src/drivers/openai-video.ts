// OpenAI-compatible async video generation submit and poll helpers for relay and Sora gateways.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
} from '../types.js';
import { requestJson, resolveTemplatePath } from './http.js';
import {
  collectUniqueImageUrls,
  isRecord,
  normalizeVideoStatus,
  readExtraString,
  readNumber,
  readString,
} from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

function extractOpenAiVideoUrl(payload: Record<string, unknown>): string | undefined {
  const direct = readString(payload, 'video_url') ?? readString(payload, 'url');
  if (direct !== undefined) return direct;
  const output = payload.output;
  if (isRecord(output)) {
    const nested = readString(output, 'video_url') ?? readString(output, 'url');
    if (nested !== undefined) return nested;
  }
  const data = payload.data;
  if (Array.isArray(data) && isRecord(data[0])) {
    return readString(data[0], 'url') ?? readString(data[0], 'video_url');
  }
  if (isRecord(data)) {
    return readString(data, 'video_url') ?? readString(data, 'url');
  }
  return undefined;
}

function extractOpenAiVideoError(payload: Record<string, unknown>): string | undefined {
  const err = payload.error;
  if (typeof err === 'string' && err.length > 0) return err;
  if (isRecord(err)) return readString(err, 'message') ?? readString(err, 'code');
  return readString(payload, 'error_message') ?? readString(payload, 'message');
}

function buildOpenAiVideoBody(channel: ChannelConfig, request: VideoSubmitRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { model: channel.model, prompt: request.prompt };
  if (request.imageUrl !== undefined && request.imageUrl.trim().length > 0) {
    body.image_url = request.imageUrl.trim();
  }
  if (request.endImageUrl !== undefined && request.endImageUrl.trim().length > 0) {
    body.end_image_url = request.endImageUrl.trim();
  }
  const refs = collectUniqueImageUrls(undefined, request.referenceImageUrls);
  if (refs.length > 0) body.reference_image_urls = refs;
  if (request.aspectRatio !== undefined) body.aspect_ratio = request.aspectRatio;
  if (request.durationSeconds !== undefined) {
    body.duration = request.durationSeconds;
    body.seconds = String(request.durationSeconds);
  }
  if (request.negativePrompt !== undefined) body.negative_prompt = request.negativePrompt;
  if (request.seed !== undefined) body.seed = request.seed;
  return body;
}

export async function submitOpenAiVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const submitPath = readExtraString(channel, 'submitPath') ?? '/videos';
  const payload = await requestJson({
    channel,
    path: submitPath,
    method: 'POST',
    body: buildOpenAiVideoBody(channel, request),
    options,
  });
  const data = isRecord(payload.data) ? payload.data : payload;
  const taskId = readString(data, 'id') ?? readString(data, 'task_id') ?? readString(payload, 'id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'OpenAI 兼容视频接口响应缺少任务编号', {
      channelId: channel.id,
    });
  }
  const rawStatus = readString(data, 'status') ?? readString(payload, 'status') ?? 'queued';
  return {
    taskId,
    status: normalizeVideoStatus(rawStatus),
    videoUrl: extractOpenAiVideoUrl(payload),
    coverUrl: readString(data, 'cover_url') ?? readString(payload, 'cover_url'),
    rawStatus,
  };
}

export async function pollOpenAiVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const submitPath = readExtraString(channel, 'submitPath') ?? '/videos';
  const pollTemplate = readExtraString(channel, 'pollPath') ?? `${submitPath.replace(/\/+$/, '')}/{id}`;
  const payload = await requestJson({
    channel,
    path: resolveTemplatePath(pollTemplate, request.taskId),
    method: 'GET',
    options,
  });
  const data = isRecord(payload.data) ? payload.data : payload;
  const rawStatus = readString(data, 'status') ?? readString(payload, 'status') ?? 'processing';
  return {
    taskId: request.taskId,
    status: normalizeVideoStatus(rawStatus),
    progress: readNumber(data, 'progress') ?? readNumber(payload, 'progress'),
    videoUrl: extractOpenAiVideoUrl(payload),
    coverUrl: readString(data, 'cover_url') ?? readString(payload, 'cover_url'),
    durationSeconds: readNumber(data, 'duration') ?? readNumber(payload, 'duration'),
    errorMessage: extractOpenAiVideoError(payload),
    rawStatus,
  };
}
