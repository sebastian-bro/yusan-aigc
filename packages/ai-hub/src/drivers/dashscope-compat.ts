// Alibaba Cloud DashScope Wanx async IMAGE and VIDEO generation driver.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  ImageAsset,
  ImageGenerateRequest,
  ImageGenerateResult,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
} from '../types.js';
import { probeEndpoint, requestJson, resolveTemplatePath } from './http.js';
import { fetchModelsEndpoint } from './model-list.js';
import {
  collectUniqueImageUrls,
  detectImageMime,
  isRecord,
  mapAspectRatioToSize,
  normalizeVideoStatus,
  readExtraNumber,
  readExtraString,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const ASYNC_HEADERS: Record<string, string> = { 'X-DashScope-Async': 'enable' };
const DEFAULT_VIDEO_PATH = '/api/v1/services/aigc/video-generation/video-synthesis';
const DEFAULT_IMAGE_PATH = '/api/v1/services/aigc/text2image/image-synthesis';
const DEFAULT_POLL_PATH = '/api/v1/tasks/{id}';
const DEFAULT_IMAGE_POLL_ATTEMPTS = 15;
const DEFAULT_IMAGE_POLL_INTERVAL_MS = 1500;
const VIDEO_SIZE_BY_RATIO: Readonly<Record<string, string>> = {
  '9:16': '720*1280',
  '16:9': '1280*720',
  '1:1': '960*960',
  '4:3': '1088*832',
  '3:4': '832*1088',
};

function sleepAbortable(ms: number, channelId: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new AiHubError('UPSTREAM_TIMEOUT', '任务已取消或超时', { retryable: false, channelId }));
  }
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new AiHubError('UPSTREAM_TIMEOUT', '任务已取消或超时', { retryable: false, channelId }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function extractDashScopeResults(output: Record<string, unknown>): ImageAsset[] {
  const results = Array.isArray(output.results) ? output.results : [];
  const images: ImageAsset[] = [];
  for (const item of results) {
    if (!isRecord(item)) continue;
    const url = readString(item, 'url');
    if (url !== undefined) images.push({ url, mimeType: detectImageMime(undefined, undefined, url) });
  }
  return images;
}

async function pollDashScopeImageTask(
  channel: ChannelConfig,
  taskId: string,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  const maxAttempts = readExtraNumber(channel, 'imageMaxPollAttempts') ?? DEFAULT_IMAGE_POLL_ATTEMPTS;
  const intervalMs = readExtraNumber(channel, 'imagePollIntervalMs') ?? DEFAULT_IMAGE_POLL_INTERVAL_MS;
  const pollTemplate = readExtraString(channel, 'pollPath') ?? DEFAULT_POLL_PATH;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const payload = await requestJson({
      channel,
      path: resolveTemplatePath(pollTemplate, taskId),
      method: 'GET',
      options,
    });
    const output = isRecord(payload.output) ? payload.output : payload;
    const status = normalizeVideoStatus(readString(output, 'task_status'));
    const images = extractDashScopeResults(output);
    if (images.length > 0) return { images, taskId };
    if (status === 'SUCCEEDED') {
      throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '通义万相生图成功但未返回有效图片链接', {
        channelId: channel.id,
      });
    }
    if (status === 'FAILED') {
      throw new AiHubError('UPSTREAM_SERVER_ERROR', readString(output, 'message') ?? '通义万相生图失败', {
        retryable: true,
        channelId: channel.id,
      });
    }
    await sleepAbortable(intervalMs, channel.id, options?.signal);
  }
  throw new AiHubError('UPSTREAM_TIMEOUT', '通义万相生图任务轮询超时', { retryable: true, channelId: channel.id });
}

async function generateDashScopeImage(
  channel: ChannelConfig,
  request: ImageGenerateRequest,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  const input: Record<string, unknown> = { prompt: request.prompt };
  if (request.negativePrompt !== undefined) input.negative_prompt = request.negativePrompt;
  const refs = collectUniqueImageUrls(request.referenceImageUrl, request.referenceImageUrls);
  if (refs[0] !== undefined) input.ref_img = refs[0];
  const size = (request.size ?? mapAspectRatioToSize(request.aspectRatio)).replace('x', '*');
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'imagePath') ?? DEFAULT_IMAGE_PATH,
    method: 'POST',
    body: { model: channel.model, input, parameters: { n: request.count ?? 1, size } },
    options,
    extraHeaders: ASYNC_HEADERS,
  });
  const output = isRecord(payload.output) ? payload.output : payload;
  const immediate = extractDashScopeResults(output);
  const taskId = readString(output, 'task_id');
  if (immediate.length > 0) return { images: immediate, taskId };
  if (taskId !== undefined) return pollDashScopeImageTask(channel, taskId, options);
  throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '阿里云百炼生图响应缺少 task_id', { channelId: channel.id });
}

async function submitDashScopeVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const input: Record<string, unknown> = { prompt: request.prompt };
  const first = request.imageUrl?.trim() ?? '';
  const last = request.endImageUrl?.trim() ?? '';
  const extraRefs = collectUniqueImageUrls(undefined, request.referenceImageUrls).filter(
    (u) => u !== first && u !== last,
  );
  if (first.length > 0) input.img_url = first;
  if (last.length > 0) input.last_frame_url = last;
  if (first.length === 0 && last.length === 0 && extraRefs.length > 0) input.ref_images_url = extraRefs;
  const parameters: Record<string, unknown> = { prompt_extend: true };
  if (request.durationSeconds !== undefined) parameters.duration = request.durationSeconds;
  const mappedSize = request.aspectRatio !== undefined ? VIDEO_SIZE_BY_RATIO[request.aspectRatio] : undefined;
  if (mappedSize !== undefined) parameters.size = mappedSize;
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'submitPath') ?? DEFAULT_VIDEO_PATH,
    method: 'POST',
    body: { model: channel.model, input, parameters },
    options,
    extraHeaders: ASYNC_HEADERS,
  });
  const output = isRecord(payload.output) ? payload.output : payload;
  const taskId = readString(output, 'task_id');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '阿里云百炼视频提交缺少 task_id', { channelId: channel.id });
  }
  const rawStatus = readString(output, 'task_status') ?? 'PENDING';
  return { taskId, status: normalizeVideoStatus(rawStatus), rawStatus };
}

async function pollDashScopeVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const pollTemplate = readExtraString(channel, 'pollPath') ?? DEFAULT_POLL_PATH;
  const payload = await requestJson({
    channel,
    path: resolveTemplatePath(pollTemplate, request.taskId),
    method: 'GET',
    options,
  });
  const output = isRecord(payload.output) ? payload.output : payload;
  const rawStatus = readString(output, 'task_status') ?? 'RUNNING';
  const status = normalizeVideoStatus(rawStatus);
  return {
    taskId: request.taskId,
    status,
    progress: status === 'SUCCEEDED' ? 100 : status === 'PROCESSING' ? 50 : 10,
    videoUrl: readString(output, 'video_url'),
    errorMessage: readString(output, 'message'),
    rawStatus,
  };
}

export const dashScopeCompatDriver: ChannelDriverAdapter = {
  id: 'dashscope-compat',
  supportedCapabilities: ['IMAGE', 'VIDEO'],
  image: { generateImage: generateDashScopeImage },
  video: { submitVideo: submitDashScopeVideo, pollVideo: pollDashScopeVideo },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/compatible-mode/v1/models';
    return probeEndpoint(channel, healthPath, options);
  },
  listModels(channel, options) {
    const path = readExtraString(channel, 'healthPath') ?? '/compatible-mode/v1/models';
    return fetchModelsEndpoint({ channel, path, options });
  },
};
