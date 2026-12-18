// Type-safe JSON record readers and response normalization helpers for vendor drivers.
import type {
  ChannelConfig,
  TokenUsage,
  VideoTaskStatus,
  VlmAnalysisTags,
} from '../types.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function readNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function readStringArray(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function readExtraString(channel: ChannelConfig, key: string): string | undefined {
  if (channel.extraConfig === undefined) {
    return undefined;
  }
  return readString(channel.extraConfig, key);
}

export function readExtraNumber(channel: ChannelConfig, key: string): number | undefined {
  if (channel.extraConfig === undefined) {
    return undefined;
  }
  return readNumber(channel.extraConfig, key);
}

export function extractJsonObject(raw: string): Record<string, unknown> | undefined {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced?.[1]?.trim() ?? raw.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function parseVlmTags(rawContent: string): { tags: VlmAnalysisTags; summary: string } {
  const parsed = extractJsonObject(rawContent);
  if (parsed === undefined) {
    return {
      tags: {
        category: '通用商品',
        subjects: [],
        colors: [],
        scene: '常规场景',
        mood: '自然明亮',
        sellingPoints: [],
        composition: '居中主体',
      },
      summary: rawContent.trim().slice(0, 200),
    };
  }
  return {
    tags: {
      category: readString(parsed, 'category') ?? '通用商品',
      subjects: readStringArray(parsed, 'subjects'),
      colors: readStringArray(parsed, 'colors'),
      scene: readString(parsed, 'scene') ?? '门店实拍',
      mood: readString(parsed, 'mood') ?? '明快吸睛',
      sellingPoints: readStringArray(parsed, 'sellingPoints'),
      composition: readString(parsed, 'composition') ?? '主体突出',
    },
    summary: readString(parsed, 'summary') ?? rawContent.trim().slice(0, 200),
  };
}

export function parseTokenUsage(payload: Record<string, unknown>): TokenUsage | undefined {
  const usage = payload.usage;
  if (!isRecord(usage)) {
    return undefined;
  }
  return {
    promptTokens: readNumber(usage, 'prompt_tokens'),
    completionTokens: readNumber(usage, 'completion_tokens'),
    totalTokens: readNumber(usage, 'total_tokens'),
  };
}

export function extractChatContent(payload: Record<string, unknown>): string {
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return readString(payload, 'content') ?? readString(payload, 'output_text') ?? '';
  }
  const first = choices[0];
  if (!isRecord(first)) {
    return '';
  }
  const message = first.message;
  if (isRecord(message)) {
    const content = message.content;
    if (typeof content === 'string') {
      return content;
    }
    if (Array.isArray(content)) {
      return content
        .filter((part): part is Record<string, unknown> => isRecord(part))
        .map((part) => readString(part, 'text') ?? '')
        .join('');
    }
  }
  return readString(first, 'text') ?? '';
}

export function normalizeVideoStatus(rawStatus: string | undefined): VideoTaskStatus {
  const normalized = (rawStatus ?? '').toLowerCase();
  if (['succeeded', 'succeed', 'completed', 'complete', 'success', 'done', 'finished'].includes(normalized)) {
    return 'SUCCEEDED';
  }
  if (['failed', 'fail', 'error', 'cancelled', 'canceled', 'timeout'].includes(normalized)) {
    return 'FAILED';
  }
  if (['processing', 'running', 'in_progress', 'generating', 'submitted'].includes(normalized)) {
    return 'PROCESSING';
  }
  return 'QUEUED';
}

export function mapAspectRatioToSize(aspectRatio: string | undefined): string {
  if (aspectRatio === '9:16') {
    return '1024x1792';
  }
  if (aspectRatio === '16:9') {
    return '1792x1024';
  }
  return '1024x1024';
}
