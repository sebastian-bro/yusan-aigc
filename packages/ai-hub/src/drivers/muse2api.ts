// Generic Muse2API-compatible protocol driver for VLM, LLM, IMAGE, VIDEO, and /healthz checks.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  ImageGenerateRequest,
  ImageGenerateResult,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
} from '../types.js';
import { probeEndpoint, requestJson, resolveTemplatePath } from './http.js';
import { fetchModelsEndpoint } from './model-list.js';
import { parseImageAssets, runOpenAiLlm, runOpenAiVlm } from './openai-compat.js';
import {
  collectUniqueImageUrls,
  isRecord,
  mapAspectRatioToSize,
  normalizeVideoStatus,
  readExtraNumber,
  readExtraString,
  readNumber,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const DEFAULT_IMAGE_POLL_ATTEMPTS = 15;
const DEFAULT_IMAGE_POLL_INTERVAL_MS = 1500;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractVideoUrl(payload: Record<string, unknown>): string | undefined {
  const direct = readString(payload, 'video_url') ?? readString(payload, 'url');
  if (direct !== undefined) {
    return direct;
  }
  const output = payload.output;
  if (isRecord(output)) {
    return readString(output, 'video_url') ?? readString(output, 'url');
  }
  const data = payload.data;
  if (isRecord(data)) {
    return readString(data, 'video_url') ?? readString(data, 'url');
  }
  return undefined;
}

function extractCoverUrl(payload: Record<string, unknown>): string | undefined {
  const direct = readString(payload, 'cover_url') ?? readString(payload, 'thumbnail_url');
  if (direct !== undefined) {
    return direct;
  }
  const output = payload.output;
  return isRecord(output) ? readString(output, 'cover_url') : undefined;
}

function extractErrorMessage(payload: Record<string, unknown>): string | undefined {
  const direct = readString(payload, 'error_message') ?? readString(payload, 'message');
  if (direct !== undefined) {
    return direct;
  }
  const err = payload.error;
  if (typeof err === 'string' && err.length > 0) {
    return err;
  }
  return isRecord(err) ? readString(err, 'message') : undefined;
}

async function pollImageTask(
  channel: ChannelConfig,
  taskId: string,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  const maxAttempts = readExtraNumber(channel, 'imageMaxPollAttempts') ?? DEFAULT_IMAGE_POLL_ATTEMPTS;
  const intervalMs = readExtraNumber(channel, 'imagePollIntervalMs') ?? DEFAULT_IMAGE_POLL_INTERVAL_MS;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const payload = await requestJson({
      channel,
      path: `/images/tasks/${encodeURIComponent(taskId)}`,
      method: 'GET',
      options,
    });
    const status = normalizeVideoStatus(readString(payload, 'status'));
    const images = parseImageAssets(payload);
    if (status === 'SUCCEEDED' || images.length > 0) {
      return { images, taskId };
    }
    if (status === 'FAILED') {
      throw new AiHubError('UPSTREAM_SERVER_ERROR', extractErrorMessage(payload) ?? '生图任务失败', {
        retryable: true,
        channelId: channel.id,
      });
    }
    await sleep(intervalMs);
  }
  throw new AiHubError('UPSTREAM_TIMEOUT', '异步生图任务轮询超时', {
    retryable: true,
    channelId: channel.id,
  });
}

async function generateMuseImage(
  channel: ChannelConfig,
  request: ImageGenerateRequest,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  const body: Record<string, unknown> = {
    model: channel.model,
    prompt: request.prompt,
    n: request.count ?? 1,
    size: request.size ?? mapAspectRatioToSize(request.aspectRatio),
  };
  const refs = collectUniqueImageUrls(request.referenceImageUrl, request.referenceImageUrls);
  if (request.negativePrompt !== undefined) body.negative_prompt = request.negativePrompt;
  if (refs[0] !== undefined) body.image_url = refs[0];
  if (refs.length > 1) body.reference_image_urls = refs;
  if (request.maskImageUrl !== undefined) body.mask_url = request.maskImageUrl;
  if (request.editStrength !== undefined) body.strength = request.editStrength;
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'imagePath') ?? '/images/generations',
    method: 'POST',
    body,
    options,
  });
  const immediateImages = parseImageAssets(payload);
  const taskId = readString(payload, 'task_id') ?? readString(payload, 'id');
  if (immediateImages.length > 0) {
    return { images: immediateImages, taskId };
  }
  if (taskId !== undefined) {
    return pollImageTask(channel, taskId, options);
  }
  throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '生图接口未返回图片结果或任务编号', {
    channelId: channel.id,
  });
}

function buildMuseVideoBody(channel: ChannelConfig, request: VideoSubmitRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: channel.model,
    prompt: request.prompt,
  };
  if (request.negativePrompt !== undefined) body.negative_prompt = request.negativePrompt;
  if (request.imageUrl !== undefined) body.image_url = request.imageUrl;
  if (request.endImageUrl !== undefined) body.end_image_url = request.endImageUrl;
  const refs = collectUniqueImageUrls(undefined, request.referenceImageUrls);
  if (refs.length > 0) body.reference_image_urls = refs;
  if (request.aspectRatio !== undefined) body.aspect_ratio = request.aspectRatio;
  if (request.durationSeconds !== undefined) body.duration = request.durationSeconds;
  if (request.resolution !== undefined) body.resolution = request.resolution;
  if (request.seed !== undefined) body.seed = request.seed;
  return body;
}

async function submitMuseVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'submitPath') ?? '/videos',
    method: 'POST',
    body: buildMuseVideoBody(channel, request),
    options,
  });
  const taskId = readString(payload, 'id') ?? readString(payload, 'task_id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '视频提交响应缺少任务编号', {
      channelId: channel.id,
    });
  }
  const rawStatus = readString(payload, 'status') ?? 'queued';
  return {
    taskId,
    status: normalizeVideoStatus(rawStatus),
    videoUrl: extractVideoUrl(payload),
    coverUrl: extractCoverUrl(payload),
    rawStatus,
  };
}

async function pollMuseVideo(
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
  const rawStatus = readString(payload, 'status') ?? 'processing';
  return {
    taskId: request.taskId,
    status: normalizeVideoStatus(rawStatus),
    progress: readNumber(payload, 'progress'),
    videoUrl: extractVideoUrl(payload),
    coverUrl: extractCoverUrl(payload),
    durationSeconds: readNumber(payload, 'duration'),
    errorMessage: extractErrorMessage(payload),
    rawStatus,
  };
}

export const muse2ApiDriver: ChannelDriverAdapter = {
  id: 'muse2api',
  supportedCapabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO'],
  vlm: {
    analyzeImage: runOpenAiVlm,
  },
  llm: {
    complete: runOpenAiLlm,
  },
  image: {
    generateImage: generateMuseImage,
  },
  video: {
    submitVideo: submitMuseVideo,
    pollVideo: pollMuseVideo,
  },
  checkConnectivity(channel, options) {
    return probeEndpoint(channel, readExtraString(channel, 'healthPath') ?? '/healthz', options);
  },
  listModels(channel, options) {
    return fetchModelsEndpoint({
      channel,
      path: readExtraString(channel, 'healthPath') ?? '/v1/models',
      options,
      unsupportedOn404Message: '当前网关未开放模型列表接口，请手动填写模型 ID。',
    });
  },
};
