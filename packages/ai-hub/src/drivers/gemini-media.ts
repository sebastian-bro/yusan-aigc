// Google Gemini native IMAGE (Nano Banana / Imagen) and VIDEO (Veo) media driver helpers.
import { AiHubError } from '../errors.js';
import { safeFetch } from '../http-guard.js';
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
import {
  buildAuthHeaders,
  buildGuardOptions,
  createTimeoutController,
  requestJson,
  resolveTemplatePath,
} from './http.js';
import {
  collectUniqueImageUrls,
  detectImageMime,
  isRecord,
  readExtraString,
  readString,
} from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

const MAX_INLINE_IMAGE_BYTES = 15 * 1024 * 1024;
const INLINE_FETCH_TIMEOUT_MS = 30_000;
const DATA_URI_PATTERN = /^data:([^;]+);base64,([\s\S]+)$/i;
const GOOGLE_FILES_URI_PATTERN = /^https:\/\/generativelanguage\.googleapis\.com\/[^?#]*\/files\//i;

async function fetchRemoteImageInline(
  url: string,
  options?: DriverExecutionOptions,
  fallbackMime = 'image/jpeg',
): Promise<{ base64: string; mimeType: string }> {
  const timeoutMs = options?.timeoutMs ?? INLINE_FETCH_TIMEOUT_MS;
  const { signal, cleanup } = createTimeoutController(timeoutMs, options?.signal);
  try {
    const response = await safeFetch(url, {
      method: 'GET',
      ...buildGuardOptions(signal, options),
      maxResponseBytes: MAX_INLINE_IMAGE_BYTES,
    });
    if (!response.ok) {
      throw new AiHubError('UPSTREAM_BAD_REQUEST', `拉取参考图片失败(${response.status})`, {
        retryable: false,
        statusCode: response.status,
      });
    }
    const base64 = Buffer.from(response.bodyBytes).toString('base64');
    const rawHeader = response.headers.get('content-type')?.split(';')[0]?.trim();
    const mimeType = detectImageMime(rawHeader, base64, url) ?? fallbackMime;
    return { base64, mimeType };
  } finally {
    cleanup();
  }
}

export async function toGeminiImagePart(
  rawSource: string,
  options?: DriverExecutionOptions,
  fallbackMime = 'image/jpeg',
): Promise<Record<string, unknown>> {
  const trimmed = rawSource.trim();
  const dataUri = DATA_URI_PATTERN.exec(trimmed);
  if (dataUri?.[1] !== undefined && dataUri[2] !== undefined) {
    return { inline_data: { mime_type: dataUri[1].trim(), data: dataUri[2].replace(/\s+/g, '') } };
  }
  if (/^gs:\/\//i.test(trimmed) || GOOGLE_FILES_URI_PATTERN.test(trimmed)) {
    return { file_data: { file_uri: trimmed, mime_type: detectImageMime(undefined, undefined, trimmed) ?? fallbackMime } };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const fetched = await fetchRemoteImageInline(trimmed, options, fallbackMime);
    return { inline_data: { mime_type: fetched.mimeType, data: fetched.base64 } };
  }
  const cleaned = trimmed.replace(/\s+/g, '');
  return { inline_data: { mime_type: detectImageMime(undefined, cleaned) ?? fallbackMime, data: cleaned } };
}

async function toVeoImagePayload(
  rawSource: string,
  options?: DriverExecutionOptions,
): Promise<Record<string, unknown>> {
  const trimmed = rawSource.trim();
  const dataUri = DATA_URI_PATTERN.exec(trimmed);
  if (dataUri?.[1] !== undefined && dataUri[2] !== undefined) {
    return { bytesBase64Encoded: dataUri[2].replace(/\s+/g, ''), mimeType: dataUri[1].trim() };
  }
  if (/^gs:\/\//i.test(trimmed)) {
    return { gcsUri: trimmed };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const fetched = await fetchRemoteImageInline(trimmed, options, 'image/jpeg');
    return { bytesBase64Encoded: fetched.base64, mimeType: fetched.mimeType };
  }
  const cleaned = trimmed.replace(/\s+/g, '');
  return { bytesBase64Encoded: cleaned, mimeType: detectImageMime(undefined, cleaned) ?? 'image/jpeg' };
}

function extractGeminiInlineImages(payload: Record<string, unknown>): ImageAsset[] {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const images: ImageAsset[] = [];
  for (const cand of candidates) {
    if (!isRecord(cand) || !isRecord(cand.content) || !Array.isArray(cand.content.parts)) continue;
    for (const part of cand.content.parts) {
      if (!isRecord(part)) continue;
      const inlineObj = isRecord(part.inlineData) ? part.inlineData : isRecord(part.inline_data) ? part.inline_data : undefined;
      if (inlineObj === undefined) continue;
      const base64 = readString(inlineObj, 'data');
      if (base64 !== undefined) {
        const mime = readString(inlineObj, 'mimeType') ?? readString(inlineObj, 'mime_type');
        images.push({ base64, mimeType: detectImageMime(mime, base64) });
      }
    }
  }
  return images;
}

function extractImagenPredictions(payload: Record<string, unknown>): ImageAsset[] {
  const predictions = Array.isArray(payload.predictions) ? payload.predictions : [];
  const images: ImageAsset[] = [];
  for (const pred of predictions) {
    if (!isRecord(pred)) continue;
    const base64 = readString(pred, 'bytesBase64Encoded');
    if (base64 !== undefined) {
      images.push({ base64, mimeType: detectImageMime(readString(pred, 'mimeType'), base64) });
    }
  }
  return images;
}

export async function runGeminiImage(
  channel: ChannelConfig,
  request: ImageGenerateRequest,
  options?: DriverExecutionOptions,
): Promise<ImageGenerateResult> {
  const encodedModel = encodeURIComponent(channel.model);
  if (channel.model.toLowerCase().startsWith('imagen')) {
    const parameters: Record<string, unknown> = { sampleCount: request.count ?? 1 };
    if (request.aspectRatio !== undefined) parameters.aspectRatio = request.aspectRatio;
    const payload = await requestJson({
      channel,
      path: readExtraString(channel, 'imagePath') ?? `/v1beta/models/${encodedModel}:predict`,
      method: 'POST',
      body: { instances: [{ prompt: request.prompt }], parameters },
      options,
      defaultAuthMode: 'x-goog-api-key',
    });
    const images = extractImagenPredictions(payload);
    if (images.length === 0) {
      throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Imagen 接口未返回有效图片', { channelId: channel.id });
    }
    return { images };
  }
  const refs = collectUniqueImageUrls(request.referenceImageUrl, request.referenceImageUrls);
  const refParts = await Promise.all(refs.map((u) => toGeminiImagePart(u, options)));
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'imagePath') ?? `/v1beta/models/${encodedModel}:generateContent`,
    method: 'POST',
    body: {
      contents: [{ role: 'user', parts: [{ text: request.prompt }, ...refParts] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    },
    options,
    defaultAuthMode: 'x-goog-api-key',
  });
  const images = extractGeminiInlineImages(payload);
  if (images.length === 0) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Gemini 生图接口未返回内联图片数据', { channelId: channel.id });
  }
  return { images };
}

export async function submitGeminiVideo(
  channel: ChannelConfig,
  request: VideoSubmitRequest,
  options?: DriverExecutionOptions,
): Promise<VideoSubmitResult> {
  const encodedModel = encodeURIComponent(channel.model);
  const instance: Record<string, unknown> = { prompt: request.prompt };
  const first = request.imageUrl?.trim() ?? '';
  const last = request.endImageUrl?.trim() ?? '';
  const extraRefs = collectUniqueImageUrls(undefined, request.referenceImageUrls).filter(
    (u) => u !== first && u !== last,
  );
  if (first.length > 0) instance.image = await toVeoImagePayload(first, options);
  if (last.length > 0) instance.lastFrame = await toVeoImagePayload(last, options);
  if (first.length === 0 && last.length === 0 && extraRefs.length > 0) {
    const payloads = await Promise.all(extraRefs.map((u) => toVeoImagePayload(u, options)));
    instance.referenceImages = payloads.map((image) => ({ image, referenceType: 'asset' }));
  }
  const parameters: Record<string, unknown> = {};
  if (request.aspectRatio !== undefined) parameters.aspectRatio = request.aspectRatio;
  if (request.durationSeconds !== undefined) parameters.durationSeconds = request.durationSeconds;
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'submitPath') ?? `/v1beta/models/${encodedModel}:predictLongRunning`,
    method: 'POST',
    body: { instances: [instance], parameters },
    options,
    defaultAuthMode: 'x-goog-api-key',
  });
  const taskId = readString(payload, 'name');
  if (taskId === undefined) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', 'Google Veo 提交响应缺少 operation name', {
      channelId: channel.id,
    });
  }
  return { taskId, status: 'QUEUED', rawStatus: 'running' };
}

function extractVeoVideoUri(response: Record<string, unknown>): string | undefined {
  const genResp = response.generateVideoResponse;
  if (isRecord(genResp) && Array.isArray(genResp.generatedSamples) && isRecord(genResp.generatedSamples[0])) {
    const vid = genResp.generatedSamples[0].video;
    if (isRecord(vid)) return readString(vid, 'uri');
  }
  if (Array.isArray(response.videos) && isRecord(response.videos[0])) {
    return readString(response.videos[0], 'uri') ?? readString(response.videos[0], 'gcsUri');
  }
  return undefined;
}

function isSameOrigin(targetUrl: string, baseUrl: string): boolean {
  try {
    return new URL(targetUrl).origin.toLowerCase() === new URL(baseUrl).origin.toLowerCase();
  } catch {
    return false;
  }
}

export async function pollGeminiVideo(
  channel: ChannelConfig,
  request: VideoPollRequest,
  options?: DriverExecutionOptions,
): Promise<VideoPollResult> {
  const customPoll = readExtraString(channel, 'pollPath');
  const normalizedOp = request.taskId.replace(/^\/+/, '').replace(/^v1beta\//i, '');
  const path =
    customPoll !== undefined ? resolveTemplatePath(customPoll, normalizedOp, true) : `/v1beta/${normalizedOp}`;
  const payload = await requestJson({
    channel,
    path,
    method: 'GET',
    options,
    defaultAuthMode: 'x-goog-api-key',
  });
  if (isRecord(payload.error)) {
    return {
      taskId: request.taskId,
      status: 'FAILED',
      errorMessage: readString(payload.error, 'message') ?? 'Veo 视频生成失败',
      rawStatus: 'failed',
    };
  }
  if (payload.done === true) {
    const videoUrl = isRecord(payload.response) ? extractVeoVideoUri(payload.response) : undefined;
    const downloadHeaders =
      videoUrl !== undefined && isSameOrigin(videoUrl, channel.baseUrl)
        ? buildAuthHeaders(channel, { Accept: '*/*' }, 'x-goog-api-key')
        : undefined;
    return {
      taskId: request.taskId,
      status: videoUrl !== undefined ? 'SUCCEEDED' : 'FAILED',
      progress: 100,
      videoUrl,
      downloadHeaders,
      errorMessage: videoUrl === undefined ? 'Veo 响应未包含视频链接' : undefined,
      rawStatus: 'done',
    };
  }
  return { taskId: request.taskId, status: 'PROCESSING', progress: 50, rawStatus: 'running' };
}
