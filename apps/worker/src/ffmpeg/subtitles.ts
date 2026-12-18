// Smart-split ASS/SRT subtitle builders with word-safe wrapping, ASS escaping, and ending-card clamp.
import {
  DEFAULT_SUBTITLE_CONFIG,
  SUBTITLE_PRESET_MARGIN_PCT,
  type AspectRatio,
  type SubtitleConfig,
  type SubtitleFontSize,
  type SubtitleStylePreset,
} from '@yusan/shared';

export interface VideoDimensions {
  width: number;
  height: number;
}

export const ASPECT_RATIO_DIMENSIONS: Readonly<Record<AspectRatio, VideoDimensions>> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '3:4': { width: 1080, height: 1440 },
  '4:3': { width: 1440, height: 1080 },
};

export interface SubtitleSegment {
  durationSec: number;
  text: string;
}

export interface BuildAssOptions {
  maxEndSec?: number;
}

interface AssStyleSpec {
  primary: string;
  outlineColor: string;
  backColor: string;
  borderStyle: number;
  outline: number;
  shadow: number;
}

const ASS_STYLE_PRESETS: Readonly<Record<SubtitleStylePreset, AssStyleSpec>> = {
  CLASSIC_OUTLINE: { primary: '&H00FFFFFF', outlineColor: '&H00101010', backColor: '&H80000000', borderStyle: 1, outline: 4, shadow: 1.5 },
  GOLD_HIGHLIGHT: { primary: '&H0038D4FF', outlineColor: '&H00120B08', backColor: '&H80000000', borderStyle: 1, outline: 4.5, shadow: 2 },
  DARK_PILL: { primary: '&H00FFFFFF', outlineColor: '&H700A0D14', backColor: '&H700A0D14', borderStyle: 3, outline: 10, shadow: 0 },
};

const FONT_SIZE_RATIOS: Readonly<Record<SubtitleFontSize, number>> = {
  SM: 0.036,
  MD: 0.046,
  LG: 0.056,
};

const PUNCTUATION_SPLIT_RE = /[。！？；，、\r\n]+/;
const ATOMIC_TOKEN_RE = /[A-Za-z]+(?:['’-][A-Za-z]+)*|\d+(?:[.,]\d+)?[%元折块秒分时个件套]?|\s+|./gu;

export function defaultMaxCharsForAspectRatio(aspectRatio: AspectRatio): number {
  if (aspectRatio === '9:16' || aspectRatio === '3:4') return 12;
  return aspectRatio === '1:1' ? 16 : 20;
}

function charDisplayUnits(ch: string): number {
  return ch.charCodeAt(0) <= 0x7f ? 0.55 : 1;
}

function tokenUnits(token: string): number {
  return Array.from(token).reduce((sum, ch) => sum + charDisplayUnits(ch), 0);
}

export function wrapEndingCardText(raw: string, maxWidthUnits = 18): string {
  const normalized = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) return '';
  const limit = Math.max(6, maxWidthUnits);
  const tokens = normalized.match(ATOMIC_TOKEN_RE) ?? Array.from(normalized);
  const lines: string[] = [];
  let current = '';
  let currentUnits = 0;
  for (const token of tokens) {
    const piece = currentUnits === 0 ? token.trimStart() : token;
    if (piece.length === 0) continue;
    const units = tokenUnits(piece);
    if (currentUnits > 0 && currentUnits + units > limit) {
      lines.push(current.trim());
      current = token.trimStart();
      currentUnits = tokenUnits(current);
    } else {
      current += piece;
      currentUnits += units;
    }
  }
  if (current.trim().length > 0) lines.push(current.trim());
  return lines.join('\n');
}

function chunkLongClause(clause: string, limit: number): string[] {
  const totalLen = Array.from(clause).length;
  if (totalLen <= limit) return [clause];
  const tokens = clause.match(ATOMIC_TOKEN_RE) ?? Array.from(clause);
  const lines: string[] = [];
  let remaining = totalLen;
  let current = '';
  let currentLen = 0;
  for (const token of tokens) {
    const chars = Array.from(token);
    if (chars.length > limit) {
      if (current.trim().length > 0) {
        lines.push(current.trim());
        remaining -= currentLen;
        current = '';
        currentLen = 0;
      }
      for (let i = 0; i < chars.length; i += limit) lines.push(chars.slice(i, i + limit).join(''));
      remaining -= chars.length;
      continue;
    }
    const target = Math.min(limit, Math.ceil(remaining / Math.max(1, Math.ceil(remaining / limit))));
    if (currentLen > 0 && (currentLen + chars.length > limit || currentLen >= target)) {
      lines.push(current.trim());
      remaining -= currentLen;
      current = token.trimStart();
      currentLen = Array.from(current).length;
    } else {
      const piece = currentLen === 0 ? token.trimStart() : token;
      current += piece;
      currentLen += Array.from(piece).length;
    }
  }
  if (current.trim().length > 0) lines.push(current.trim());
  return lines.filter((line) => line.length > 0);
}

export function splitSubtitleLines(text: string, maxCharsPerLine: number): string[] {
  const normalized = text.replace(/\r?\n/g, '\n').trim();
  if (normalized.length === 0) return [];
  const limit = Math.max(4, Math.floor(maxCharsPerLine));
  return normalized
    .split(PUNCTUATION_SPLIT_RE)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
    .flatMap((clause) => chunkLongClause(clause, limit));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = String(totalMs % 1000).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${ms}`;
}

function formatAssTimestamp(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(totalCs / 360_000);
  const minutes = Math.floor((totalCs % 360_000) / 6_000);
  const secs = Math.floor((totalCs % 6_000) / 100);
  const cs = totalCs % 100;
  return `${hours}:${pad2(minutes)}:${pad2(secs)}.${pad2(cs)}`;
}

export function escapeAssText(line: string): string {
  return line.replace(/\\/g, '\\\u2060').replace(/\{/g, '\\{').replace(/\}/g, '\\}');
}

function resolveMarginBottomPct(config: SubtitleConfig): number {
  const clamped = Math.max(8, Math.min(82, Math.round(config.marginBottomPct)));
  if (config.positionPreset !== 'CUSTOM' && clamped === DEFAULT_SUBTITLE_CONFIG.marginBottomPct) {
    return SUBTITLE_PRESET_MARGIN_PCT[config.positionPreset];
  }
  return clamped;
}

function buildAssStyleLine(dims: VideoDimensions, config: SubtitleConfig): string {
  const spec = ASS_STYLE_PRESETS[config.stylePreset];
  const fontSize = Math.round(Math.min(dims.width, dims.height) * FONT_SIZE_RATIOS[config.fontSize]);
  const marginH = Math.round(dims.width * 0.06);
  const marginV = Math.round((dims.height * resolveMarginBottomPct(config)) / 100);
  return [
    'Style: Default', 'Noto Sans CJK SC', fontSize,
    spec.primary, spec.primary, spec.outlineColor, spec.backColor,
    -1, 0, 0, 0, 100, 100, 0, 0,
    spec.borderStyle, spec.outline, spec.shadow, 2,
    marginH, marginH, marginV, 1,
  ].join(',');
}

function buildSegmentAssEvents(
  segments: readonly SubtitleSegment[],
  maxChars: number,
  maxEndSec?: number,
): string[] {
  const events: string[] = [];
  let cursor = 0;
  for (const segment of segments) {
    const segStart = cursor;
    const segDur = Math.max(0.5, segment.durationSec);
    const segEnd = segStart + segDur;
    cursor = segEnd;
    const lines = splitSubtitleLines(segment.text, maxChars);
    if (lines.length === 0) continue;
    const weights = lines.map((line) => Math.max(1, Array.from(line).length));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let lineCursor = segStart;
    lines.forEach((line, idx) => {
      const start = lineCursor;
      const rawEnd = idx === lines.length - 1 ? segEnd : lineCursor + (segDur * (weights[idx] ?? 1)) / totalWeight;
      lineCursor = rawEnd;
      const end = maxEndSec !== undefined ? Math.min(rawEnd, maxEndSec) : rawEnd;
      if (maxEndSec !== undefined && (start >= maxEndSec || end - start < 0.05)) return;
      events.push(
        `Dialogue: 0,${formatAssTimestamp(start)},${formatAssTimestamp(end)},Default,,0,0,0,,${escapeAssText(line)}`,
      );
    });
  }
  return events;
}

export function buildAssSubtitles(
  segments: readonly SubtitleSegment[],
  aspectRatio: AspectRatio,
  config?: SubtitleConfig | null,
  options?: BuildAssOptions,
): string {
  const resolved: SubtitleConfig = config ?? DEFAULT_SUBTITLE_CONFIG;
  if (!resolved.enabled) return '';
  const maxChars = resolved.maxCharsPerLine ?? defaultMaxCharsForAspectRatio(aspectRatio);
  const events = buildSegmentAssEvents(segments, maxChars, options?.maxEndSec);
  if (events.length === 0) return '';
  const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  return [
    '[Script Info]', 'ScriptType: v4.00+', 'WrapStyle: 2', 'ScaledBorderAndShadow: yes',
    `PlayResX: ${dims.width}`, `PlayResY: ${dims.height}`, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    buildAssStyleLine(dims, resolved), '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
  ].join('\n');
}

export function buildSrtSubtitles(segments: readonly SubtitleSegment[]): string {
  const blocks: string[] = [];
  let cursor = 0;
  let cueIndex = 1;
  for (const segment of segments) {
    const start = cursor;
    const end = cursor + Math.max(0.5, segment.durationSec);
    cursor = end;
    const text = segment.text.replace(/\r?\n/g, ' ').trim();
    if (text.length === 0) continue;
    blocks.push(`${cueIndex}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}`);
    cueIndex += 1;
  }
  return blocks.join('\n\n');
}
