// Native Anthropic Messages API driver supporting Claude VLM image analysis and LLM completion.
import { AiHubError } from '../errors.js';
import type {
  ChannelConfig,
  LlmCompleteRequest,
  LlmCompleteResult,
  TokenUsage,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
} from '../types.js';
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

const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';
const VLM_JSON_SYSTEM_PROMPT =
  '你是短视频视觉分析助手。请仅输出严格 JSON 对象，包含字段：category(string), subjects(string[]), colors(string[]), scene(string), mood(string), sellingPoints(string[]), composition(string), summary(string)。';

function buildAnthropicHeaders(channel: ChannelConfig): Record<string, string> {
  return { 'anthropic-version': readExtraString(channel, 'anthropicVersion') ?? DEFAULT_ANTHROPIC_VERSION };
}

function extractAnthropicText(payload: Record<string, unknown>): string {
  const blocks = payload.content;
  if (!Array.isArray(blocks)) return readString(payload, 'text') ?? '';
  return blocks
    .filter((block): block is Record<string, unknown> => isRecord(block) && block.type === 'text')
    .map((block) => readString(block, 'text') ?? '')
    .join('');
}

function extractAnthropicUsage(payload: Record<string, unknown>): TokenUsage | undefined {
  if (!isRecord(payload.usage)) return undefined;
  const promptTokens = readNumber(payload.usage, 'input_tokens');
  const completionTokens = readNumber(payload.usage, 'output_tokens');
  const totalTokens =
    promptTokens !== undefined && completionTokens !== undefined
      ? promptTokens + completionTokens
      : undefined;
  return { promptTokens, completionTokens, totalTokens };
}

function buildAnthropicImageBlock(request: VlmAnalyzeRequest): Record<string, unknown> {
  const rawBase64 = request.imageBase64?.trim() ?? '';
  const rawUrl = request.imageUrl?.trim() ?? '';
  const dataUriSource = rawBase64.startsWith('data:') ? rawBase64 : rawUrl.startsWith('data:') ? rawUrl : '';
  if (dataUriSource.length > 0) {
    const match = /^data:([^;]+);base64,([\s\S]+)$/i.exec(dataUriSource);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      return {
        type: 'image',
        source: { type: 'base64', media_type: match[1].trim(), data: match[2].replace(/\s+/g, '') },
      };
    }
  }
  if (rawBase64.length > 0) {
    return {
      type: 'image',
      source: {
        type: 'base64',
        media_type: request.imageMimeType ?? 'image/jpeg',
        data: rawBase64.replace(/\s+/g, ''),
      },
    };
  }
  if (rawUrl.length > 0) {
    return { type: 'image', source: { type: 'url', url: rawUrl } };
  }
  throw new AiHubError('INVALID_CONFIG', '视觉分析请求必须提供 imageUrl 或 imageBase64');
}

function stripBase64Data(raw: string): string {
  const match = /^data:[^;]+;base64,([\s\S]+)$/i.exec(raw.trim());
  return (match?.[1] ?? raw).replace(/\s+/g, '');
}

function buildAnthropicMessages(
  request: LlmCompleteRequest,
  systemParts: readonly string[],
): Array<{ role: 'user' | 'assistant'; content: unknown }> {
  const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
  for (const msg of request.messages) {
    if (msg.role !== 'system') messages.push({ role: msg.role, content: msg.content });
  }
  if (messages.length === 0) {
    messages.push({ role: 'user', content: systemParts.join('\n\n') || '请输出响应' });
  }
  const images = request.inlineImages;
  if (images === undefined || images.length === 0) return messages;
  const imageBlocks = images.map((img) => ({
    type: 'image',
    source: { type: 'base64', media_type: img.mimeType, data: stripBase64Data(img.base64) },
  }));
  let targetIdx = -1;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx >= 0) {
    const text = String(messages[targetIdx]?.content ?? '');
    messages[targetIdx] = { role: 'user', content: [{ type: 'text', text }, ...imageBlocks] };
  } else {
    messages.push({ role: 'user', content: imageBlocks });
  }
  return messages;
}

async function runAnthropicLlm(
  channel: ChannelConfig,
  request: LlmCompleteRequest,
  options?: DriverExecutionOptions,
): Promise<LlmCompleteResult> {
  const systemParts = request.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const messages = buildAnthropicMessages(request, systemParts);
  const body: Record<string, unknown> = {
    model: channel.model,
    max_tokens: request.maxTokens ?? 2048,
    temperature: request.temperature ?? 0.7,
    messages,
  };
  if (systemParts.length > 0) body.system = systemParts.join('\n\n');
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'chatPath') ?? '/v1/messages',
    method: 'POST',
    body,
    options,
    extraHeaders: buildAnthropicHeaders(channel),
    defaultAuthMode: 'x-api-key',
  });
  const content = extractAnthropicText(payload);
  return {
    content,
    parsedJson: request.responseFormat === 'json' ? extractJsonObject(content) : undefined,
    usage: extractAnthropicUsage(payload),
  };
}

async function runAnthropicVlm(
  channel: ChannelConfig,
  request: VlmAnalyzeRequest,
  options?: DriverExecutionOptions,
): Promise<VlmAnalyzeResult> {
  const body = {
    model: channel.model,
    max_tokens: request.maxTokens ?? 1024,
    temperature: request.temperature ?? 0.2,
    system: request.systemPrompt ?? VLM_JSON_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: [buildAnthropicImageBlock(request), { type: 'text', text: request.prompt }],
      },
    ],
  };
  const payload = await requestJson({
    channel,
    path: readExtraString(channel, 'chatPath') ?? '/v1/messages',
    method: 'POST',
    body,
    options,
    extraHeaders: buildAnthropicHeaders(channel),
    defaultAuthMode: 'x-api-key',
  });
  const rawContent = extractAnthropicText(payload);
  const { tags, summary } = parseVlmTags(rawContent);
  return { tags, summary, rawContent, usage: extractAnthropicUsage(payload) };
}

export const anthropicCompatDriver: ChannelDriverAdapter = {
  id: 'anthropic-compat',
  supportedCapabilities: ['VLM', 'LLM', 'CODE_VIDEO'],
  vlm: { analyzeImage: runAnthropicVlm },
  llm: { complete: runAnthropicLlm },
  checkConnectivity(channel, options) {
    const healthPath = readExtraString(channel, 'healthPath') ?? '/v1/models';
    return probeEndpoint(channel, healthPath, options, buildAnthropicHeaders(channel), 'x-api-key');
  },
  listModels(channel, options) {
    return fetchModelsEndpoint({
      channel,
      path: readExtraString(channel, 'healthPath') ?? '/v1/models',
      options,
      extraHeaders: buildAnthropicHeaders(channel),
      defaultAuthMode: 'x-api-key',
    });
  },
};
