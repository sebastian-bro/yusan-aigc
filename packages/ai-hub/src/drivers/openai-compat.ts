// OpenAI-compatible driver supporting VLM image analysis, LLM completion, and image generation.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  ImageAsset,
  ImageGenerateRequest,
  ImageGenerateResult,
  LlmCompleteRequest,
  LlmCompleteResult,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
} from '../types.js';
import { probeEndpoint, requestJson } from './http.js';
import { fetchModelsEndpoint } from './model-list.js';
import { pollOpenAiVideo, submitOpenAiVideo } from './openai-video.js';
import {
  collectUniqueImageUrls,
  detectImageMime,
  extractChatContent,
  extractJsonObject,
  isRecord,
  mapAspectRatioToSize,
  parseTokenUsage,
  parseVlmTags,
  readExtraString,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const VLM_JSON_SYSTEM_PROMPT =
  '你是短视频视觉分析助手。请仅输出严格 JSON 对象，包含字段：category(string), subjects(string[]), colors(string[]), scene(string), mood(string), sellingPoints(string[]), composition(string), summary(string)。';

function resolveImageInputUrl(request: VlmAnalyzeRequest): string {
  if (request.imageUrl !== undefined && request.imageUrl.trim().length > 0) {
    return request.imageUrl.trim();
  }
  if (request.imageBase64 !== undefined && request.imageBase64.trim().length > 0) {
    const trimmed = request.imageBase64.trim();
    if (trimmed.startsWith('data:')) {
      return trimmed;
    }
    const mime = request.imageMimeType ?? 'image/jpeg';
    return `data:${mime};base64,${trimmed}`;
  }
  throw new AiHubError('INVALID_CONFIG', '视觉分析请求必须提供 imageUrl 或 imageBase64');
}

export async function runOpenAiVlm(
  channel: ChannelConfig,
  request: VlmAnalyzeRequest,
  options?: DriverExecutionOptions,
): Promise<VlmAnalyzeResult> {
  const imageUrl = resolveImageInputUrl(request);
  const body = {
    model: channel.model,
    temperature: request.temperature ?? 0.2,
    max_tokens: request.maxTokens ?? 1024,
    messages: [
      { role: 'system', content: request.systemPrompt ?? VLM_JSON_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: request.prompt },
          { type: 'image_url', image_url: { url: imageUrl } },
        ],
      },
    ],
  };
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'chatPath') ?? '/chat/completions',
    method: 'POST',
    body,
    options,
  });
  const rawContent = extractChatContent(payload);
  const { tags, summary } = parseVlmTags(rawContent);
  return {
    tags,
    summary,
    rawContent,
    usage: parseTokenUsage(payload),
  };
}

function toInlineImageUrl(base64: string, mimeType: string): string {
  const trimmed = base64.trim();
  if (trimmed.startsWith('data:')) return trimmed;
  return `data:${mimeType};base64,${trimmed.replace(/\s+/g, '')}`;
}

function buildOpenAiMessages(request: LlmCompleteRequest): Array<Record<string, unknown>> {
  const images = request.inlineImages;
  if (images === undefined || images.length === 0) {
    return request.messages.map((m) => ({ role: m.role, content: m.content }));
  }
  const result: Array<Record<string, unknown>> = request.messages.map((m) => ({ role: m.role, content: m.content }));
  const imageParts = images.map((img) => ({
    type: 'image_url',
    image_url: { url: toInlineImageUrl(img.base64, img.mimeType) },
  }));
  let targetIdx = -1;
  for (let i = result.length - 1; i >= 0; i -= 1) {
    if (result[i]?.role === 'user') {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx >= 0) {
    const existingText = String(result[targetIdx]?.content ?? '');
    result[targetIdx] = { role: 'user', content: [{ type: 'text', text: existingText }, ...imageParts] };
  } else {
    result.push({ role: 'user', content: imageParts });
  }
  return result;
}

export async function runOpenAiLlm(
  channel: ChannelConfig,
  request: LlmCompleteRequest,
  options?: DriverExecutionOptions,
): Promise<LlmCompleteResult> {
  const body: Record<string, unknown> = {
    model: channel.model,
    messages: buildOpenAiMessages(request),
    temperature: request.temperature ?? 0.7,
    max_tokens: request.maxTokens ?? 2048,
  };
  if (request.responseFormat === 'json') {
    body.response_format = { type: 'json_object' };
  }
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'chatPath') ?? '/chat/completions',
    method: 'POST',
    body,
    options,
  });
  const content = extractChatContent(payload);
  return {
    content,
    parsedJson: request.responseFormat === 'json' ? extractJsonObject(content) : undefined,
    usage: parseTokenUsage(payload),
  };
}

export function parseImageAssets(payload: Record<string, unknown>): ImageAsset[] {
  const rawList = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.images)
      ? payload.images
      : [];
  const assets: ImageAsset[] = [];
  for (const item of rawList) {
    if (!isRecord(item)) {
      continue;
    }
    const url = readString(item, 'url');
    const base64 = readString(item, 'b64_json') ?? readString(item, 'base64');
    if (url !== undefined || base64 !== undefined) {
      assets.push({
        url,
        base64,
        mimeType: detectImageMime(readString(item, 'mime_type'), base64, url),
        revisedPrompt: readString(item, 'revised_prompt'),
      });
    }
  }
  return assets;
}

async function runOpenAiImage(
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
  if (refs.length > 1) body.image_urls = refs;
  if (request.maskImageUrl !== undefined) body.mask_url = request.maskImageUrl;
  if (request.editStrength !== undefined) body.strength = request.editStrength;
  if (request.style !== undefined) body.style = request.style;
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'imagePath') ?? '/images/generations',
    method: 'POST',
    body,
    options,
  });
  const images = parseImageAssets(payload);
  if (images.length === 0) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '生图接口未返回有效图片资产', {
      channelId: channel.id,
    });
  }
  return { images };
}

export const openAiCompatDriver: ChannelDriverAdapter = {
  id: 'openai-compat',
  supportedCapabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'CODE_VIDEO'],
  vlm: {
    analyzeImage: runOpenAiVlm,
  },
  llm: {
    complete: runOpenAiLlm,
  },
  image: {
    generateImage: runOpenAiImage,
  },
  video: {
    submitVideo: submitOpenAiVideo,
    pollVideo: pollOpenAiVideo,
  },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/models';
    return probeEndpoint(channel, healthPath, options);
  },
  listModels(channel, options) {
    const path = readExtraString(channel, 'healthPath') ?? '/models';
    return fetchModelsEndpoint({ channel, path, options });
  },
};
