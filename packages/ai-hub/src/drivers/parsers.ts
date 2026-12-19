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

export function collectUniqueImageUrls(
  primary?: string,
  list?: readonly string[],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushIfValid = (raw: string | undefined): void => {
    const trimmed = raw?.trim() ?? '';
    if (trimmed.length === 0 || seen.has(trimmed)) return;
    seen.add(trimmed);
    result.push(trimmed);
  };
  pushIfValid(primary);
  if (list !== undefined) {
    for (const item of list) pushIfValid(item);
  }
  return result;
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

function extractUrlExtension(rawUrl: string | undefined): string | undefined {
  if (rawUrl === undefined || rawUrl.trim().length === 0) return undefined;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('data:')) return undefined;
  try {
    const pathname = new URL(trimmed).pathname.toLowerCase();
    const dotIdx = pathname.lastIndexOf('.');
    return dotIdx >= 0 ? pathname.slice(dotIdx + 1) : undefined;
  } catch {
    return undefined;
  }
}

function extractDataUriMime(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(value.trim());
  return match?.[1]?.toLowerCase();
}

function detectImageMimeFromBytes(base64: string): string | undefined {
  const cleaned = base64.replace(/^data:[^;]+;base64,/i, '').trim();
  const header = Buffer.from(cleaned.slice(0, 32), 'base64');
  if (header.length >= 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
    return 'image/png';
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }
  if (header.length >= 12 && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (header.length >= 4 && header.toString('ascii', 0, 4) === 'GIF8') {
    return 'image/gif';
  }
  return undefined;
}

const IMAGE_MIME_BY_EXT: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

export function detectImageMime(
  explicitMime?: string,
  base64?: string,
  url?: string,
): string | undefined {
  if (explicitMime !== undefined && explicitMime.trim().length > 0) return explicitMime.trim();
  const uriMime = extractDataUriMime(base64) ?? extractDataUriMime(url);
  if (uriMime !== undefined) return uriMime;
  if (base64 !== undefined && base64.trim().length > 0) {
    const byBytes = detectImageMimeFromBytes(base64);
    if (byBytes !== undefined) return byBytes;
  }
  const ext = extractUrlExtension(url);
  return ext !== undefined ? IMAGE_MIME_BY_EXT[ext] : undefined;
}

function detectAudioMimeFromBytes(base64: string): string | undefined {
  const cleaned = base64.replace(/^data:[^;]+;base64,/i, '').trim();
  const header = Buffer.from(cleaned.slice(0, 32), 'base64');
  if (header.length >= 12 && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WAVE') {
    return 'audio/wav';
  }
  if (header.length >= 3 && header.toString('ascii', 0, 3) === 'ID3') {
    return 'audio/mpeg';
  }
  if (header.length >= 2 && header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0) {
    return 'audio/mpeg';
  }
  if (header.length >= 4 && header.toString('ascii', 0, 4) === 'OggS') {
    return 'audio/ogg';
  }
  if (header.length >= 4 && header.toString('ascii', 0, 4) === 'fLaC') {
    return 'audio/flac';
  }
  return undefined;
}

const AUDIO_MIME_BY_EXT: Readonly<Record<string, string>> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  m4a: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
};

export function detectAudioMime(
  explicitMime?: string,
  base64?: string,
  url?: string,
): string | undefined {
  if (explicitMime !== undefined && explicitMime.trim().length > 0) return explicitMime.trim();
  const uriMime = extractDataUriMime(base64) ?? extractDataUriMime(url);
  if (uriMime !== undefined) return uriMime;
  if (base64 !== undefined && base64.trim().length > 0) {
    const byBytes = detectAudioMimeFromBytes(base64);
    if (byBytes !== undefined) return byBytes;
  }
  const ext = extractUrlExtension(url);
  return ext !== undefined ? AUDIO_MIME_BY_EXT[ext] : undefined;
}
