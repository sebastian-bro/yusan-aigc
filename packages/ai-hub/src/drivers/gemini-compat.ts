// Native Google Gemini API driver supporting VLM, LLM, IMAGE (Nano Banana / Imagen), and VIDEO (Veo).
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  LlmCompleteRequest,
  LlmCompleteResult,
  TokenUsage,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
} from '../types.js';
import { runGeminiImage, pollGeminiVideo, submitGeminiVideo, toGeminiImagePart } from './gemini-media.js';
import { probeEndpoint, requestJson } from './http.js';
import { fetchModelsEndpoint } from './model-list.js';
import {
  extractJsonObject,
  isRecord,
  parseVlmTags,
  readExtraString,
  readNumber,
  readString,
} from './parsers.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './types.js';

const VLM_JSON_SYSTEM_PROMPT =
  '你是短视频视觉分析助手。请仅输出严格 JSON 对象，包含字段：category(string), subjects(string[]), colors(string[]), scene(string), mood(string), sellingPoints(string[]), composition(string), summary(string)。';

function extractGeminiText(payload: Record<string, unknown>): string {
  const candidates = payload.candidates;
  if (!Array.isArray(candidates) || !isRecord(candidates[0])) return '';
  const content = candidates[0].content;
  if (!isRecord(content) || !Array.isArray(content.parts)) return '';
  return content.parts
    .filter((part): part is Record<string, unknown> => isRecord(part))
    .map((part) => readString(part, 'text') ?? '')
    .join('');
}

function extractGeminiUsage(payload: Record<string, unknown>): TokenUsage | undefined {
  if (!isRecord(payload.usageMetadata)) return undefined;
  return {
    promptTokens: readNumber(payload.usageMetadata, 'promptTokenCount'),
    completionTokens: readNumber(payload.usageMetadata, 'candidatesTokenCount'),
    totalTokens: readNumber(payload.usageMetadata, 'totalTokenCount'),
  };
}

function cleanInlineBase64(raw: string): string {
  const match = /^data:[^;]+;base64,([\s\S]+)$/i.exec(raw.trim());
  return (match?.[1] ?? raw).replace(/\s+/g, '');
}

function buildGeminiLlmContents(
  request: LlmCompleteRequest,
): Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
  for (const msg of request.messages) {
    if (msg.role !== 'system') {
      contents.push({ role: msg.role === 'assistant' ? 'model' : 'user', parts: [{ text: msg.content }] });
    }
  }
  const mediaParts: Array<Record<string, unknown>> = [];
  for (const img of request.inlineImages ?? []) {
    mediaParts.push({ inline_data: { mime_type: img.mimeType, data: cleanInlineBase64(img.base64) } });
  }
  if (request.inlineAudio !== undefined) {
    mediaParts.push({
      inline_data: { mime_type: request.inlineAudio.mimeType, data: cleanInlineBase64(request.inlineAudio.base64) },
    });
  }
  if (mediaParts.length === 0) return contents;
  let targetIdx = -1;
  for (let i = contents.length - 1; i >= 0; i -= 1) {
    if (contents[i]?.role === 'user') {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx >= 0) {
    contents[targetIdx]?.parts.push(...mediaParts);
  } else {
    contents.push({ role: 'user', parts: mediaParts });
  }
  return contents;
}

async function runGeminiLlm(
  channel: ChannelConfig,
  request: LlmCompleteRequest,
  options?: DriverExecutionOptions,
): Promise<LlmCompleteResult> {
  const systemParts = request.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const contents = buildGeminiLlmContents(request);
  const generationConfig: Record<string, unknown> = {
    temperature: request.temperature ?? 0.7,
    maxOutputTokens: request.maxTokens ?? 2048,
  };
  if (request.responseFormat === 'json') generationConfig.responseMimeType = 'application/json';
  const body: Record<string, unknown> = { contents, generationConfig };
  if (systemParts.length > 0) body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
  const path =
    readExtraString(channel, 'chatPath') ??
    `/v1beta/models/${encodeURIComponent(channel.model)}:generateContent`;
  const payload = await requestJson({
    channel,
    path,
    method: 'POST',
    body,
    options,
    defaultAuthMode: 'x-goog-api-key',
  });
  const content = extractGeminiText(payload);
  return {
    content,
    parsedJson: request.responseFormat === 'json' ? extractJsonObject(content) : undefined,
    usage: extractGeminiUsage(payload),
  };
}

async function runGeminiVlm(
  channel: ChannelConfig,
  request: VlmAnalyzeRequest,
  options?: DriverExecutionOptions,
): Promise<VlmAnalyzeResult> {
  const rawInput =
    request.imageBase64 !== undefined && request.imageBase64.trim().length > 0
      ? request.imageBase64
      : request.imageUrl;
  if (rawInput === undefined || rawInput.trim().length === 0) {
    throw new AiHubError('INVALID_CONFIG', '视觉分析请求必须提供 imageUrl 或 imageBase64');
  }
  const imagePart = await toGeminiImagePart(rawInput, options, request.imageMimeType ?? 'image/jpeg');
  const body = {
    systemInstruction: { parts: [{ text: request.systemPrompt ?? VLM_JSON_SYSTEM_PROMPT }] },
    contents: [
      {
        role: 'user',
        parts: [imagePart, { text: request.prompt }],
      },
    ],
    generationConfig: {
      temperature: request.temperature ?? 0.2,
      maxOutputTokens: request.maxTokens ?? 1024,
      responseMimeType: 'application/json',
    },
  };
  const path =
    readExtraString(channel, 'chatPath') ??
    `/v1beta/models/${encodeURIComponent(channel.model)}:generateContent`;
  const payload = await requestJson({
    channel,
    path,
    method: 'POST',
    body,
    options,
    defaultAuthMode: 'x-goog-api-key',
  });
  const rawContent = extractGeminiText(payload);
  const { tags, summary } = parseVlmTags(rawContent);
  return { tags, summary, rawContent, usage: extractGeminiUsage(payload) };
}

export const geminiCompatDriver: ChannelDriverAdapter = {
  id: 'gemini-compat',
  supportedCapabilities: ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'CODE_VIDEO'],
  vlm: { analyzeImage: runGeminiVlm },
  llm: { complete: runGeminiLlm },
  image: { generateImage: runGeminiImage },
  video: { submitVideo: submitGeminiVideo, pollVideo: pollGeminiVideo },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/v1beta/models';
    return probeEndpoint(channel, healthPath, options, undefined, 'x-goog-api-key');
  },
  listModels(channel, options) {
    return fetchModelsEndpoint({
      channel,
      path: readExtraString(channel, 'healthPath') ?? '/v1beta/models?pageSize=200',
      options,
      defaultAuthMode: 'x-goog-api-key',
    });
  },
};
