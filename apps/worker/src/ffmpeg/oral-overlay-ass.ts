// Deterministic ASS overlay script builder and timestamped oral-edit subtitle generator.
import {
  DEFAULT_SUBTITLE_CONFIG,
  SUBTITLE_PRESET_MARGIN_PCT,
  type OralEditScript,
  type OralLayoutMode,
  type OralTranscriptSegment,
  type SubtitleConfig,
  type SubtitleFontSize,
  type SubtitleStylePreset,
} from '@yusan/shared';
import {
  renderOverlayCardEvents,
  type OverlayCardRect,
} from './oral-overlay-cards.js';
import { ORAL_ASS_THEMES } from './oral-syntax.js';
import { escapeAssText, splitSubtitleLines, type VideoDimensions } from './subtitles.js';

interface TimedStyleSpec {
  primary: string;
  outlineColor: string;
  backColor: string;
  borderStyle: number;
  outline: number;
  shadow: number;
}

const TIMED_STYLE_PRESETS: Readonly<Record<SubtitleStylePreset, TimedStyleSpec>> = {
  CLASSIC_OUTLINE: { primary: '&H00FFFFFF', outlineColor: '&H00101010', backColor: '&H80000000', borderStyle: 1, outline: 4, shadow: 1.5 },
  GOLD_HIGHLIGHT: { primary: '&H0038D4FF', outlineColor: '&H00120B08', backColor: '&H80000000', borderStyle: 1, outline: 4.5, shadow: 2 },
  DARK_PILL: { primary: '&H00FFFFFF', outlineColor: '&H700A0D14', backColor: '&H700A0D14', borderStyle: 3, outline: 10, shadow: 0 },
};

const TIMED_FONT_RATIOS: Readonly<Record<SubtitleFontSize, number>> = {
  SM: 0.036,
  MD: 0.046,
  LG: 0.056,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatOralAssTimestamp(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(totalCs / 360_000);
  const minutes = Math.floor((totalCs % 360_000) / 6_000);
  const secs = Math.floor((totalCs % 6_000) / 100);
  const cs = totalCs % 100;
  return `${hours}:${pad2(minutes)}:${pad2(secs)}.${pad2(cs)}`;
}

export function computeOverlayCardRect(
  placement: OralLayoutMode,
  dims: VideoDimensions,
): OverlayCardRect {
  const w = Math.max(240, Math.round(dims.width));
  const h = Math.max(240, Math.round(dims.height));
  const landscape = w > h;
  const scale = Math.max(0.45, Math.min(1.6, Math.min(w, h) / 1080));
  const pad = Math.round(24 * scale);
  if (placement === 'TOP_CARD') {
    return { x: Math.round(w * 0.05), y: Math.round(h * 0.05), w: Math.round(w * 0.9), h: Math.round(h * (landscape ? 0.4 : 0.34)), pad, scale };
  }
  if (placement === 'BOTTOM_CARD') {
    return { x: Math.round(w * 0.05), y: Math.round(h * (landscape ? 0.48 : 0.47)), w: Math.round(w * 0.9), h: Math.round(h * (landscape ? 0.38 : 0.34)), pad, scale };
  }
  if (placement === 'RIGHT_PANEL') {
    return landscape
      ? { x: Math.round(w * 0.46), y: Math.round(h * 0.1), w: Math.round(w * 0.49), h: Math.round(h * 0.72), pad, scale }
      : { x: Math.round(w * 0.24), y: Math.round(h * 0.12), w: Math.round(w * 0.71), h: Math.round(h * 0.56), pad, scale };
  }
  return { x: Math.round(w * 0.05), y: Math.round(h * 0.09), w: Math.round(w * 0.9), h: Math.round(h * 0.74), pad, scale };
}

function buildOverlayAssHeader(dims: VideoDimensions): string[] {
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    `PlayResX: ${Math.max(240, Math.round(dims.width))}`,
    `PlayResY: ${Math.max(240, Math.round(dims.height))}`,
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: OverlayVec,Noto Sans CJK SC,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
    'Style: OverlayUi,Noto Sans CJK SC,26,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
    'Style: OverlayCode,DejaVu Sans Mono,22,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}

export function buildOralOverlaysAss(
  script: OralEditScript,
  dims: VideoDimensions,
): string {
  if (script.overlays.length === 0) return '';
  const theme = ORAL_ASS_THEMES[script.styleTheme];
  const events: string[] = [];
  for (const overlay of script.overlays) {
    if (overlay.endSec <= overlay.startSec) continue;
    const rect = computeOverlayCardRect(overlay.placement, dims);
    events.push(
      ...renderOverlayCardEvents({
        startTs: formatOralAssTimestamp(overlay.startSec),
        endTs: formatOralAssTimestamp(overlay.endSec),
        rect,
        theme,
        overlay,
        dims,
      }),
    );
  }
  if (events.length === 0) return '';
  return [...buildOverlayAssHeader(dims), ...events].join('\n');
}

function defaultMaxCharsForDimensions(dims: VideoDimensions): number {
  const ratio = dims.width / Math.max(1, dims.height);
  if (ratio < 0.85) return 12;
  return ratio < 1.2 ? 16 : 20;
}

function resolveTimedMarginPct(config: SubtitleConfig): number {
  const clamped = Math.max(8, Math.min(82, Math.round(config.marginBottomPct)));
  if (config.positionPreset !== 'CUSTOM' && clamped === DEFAULT_SUBTITLE_CONFIG.marginBottomPct) {
    return SUBTITLE_PRESET_MARGIN_PCT[config.positionPreset];
  }
  return clamped;
}

function buildTimedSubtitleStyleLine(dims: VideoDimensions, config: SubtitleConfig): string {
  const spec = TIMED_STYLE_PRESETS[config.stylePreset];
  const fontSize = Math.round(Math.min(dims.width, dims.height) * TIMED_FONT_RATIOS[config.fontSize]);
  const marginH = Math.round(dims.width * 0.06);
  const marginV = Math.round((dims.height * resolveTimedMarginPct(config)) / 100);
  return [
    'Style: Default', 'Noto Sans CJK SC', fontSize,
    spec.primary, spec.primary, spec.outlineColor, spec.backColor,
    -1, 0, 0, 0, 100, 100, 0, 0,
    spec.borderStyle, spec.outline, spec.shadow, 2,
    marginH, marginH, marginV, 1,
  ].join(',');
}

export function buildTimedAssSubtitles(
  subtitles: readonly OralTranscriptSegment[],
  dims: VideoDimensions,
  config?: SubtitleConfig | null,
): string {
  const resolved: SubtitleConfig = config ?? DEFAULT_SUBTITLE_CONFIG;
  if (!resolved.enabled || subtitles.length === 0) return '';
  const maxChars = resolved.maxCharsPerLine ?? defaultMaxCharsForDimensions(dims);
  const events: string[] = [];
  for (const seg of subtitles) {
    const segDur = seg.endSec - seg.startSec;
    if (segDur < 0.05) continue;
    const lines = splitSubtitleLines(seg.text, maxChars);
    if (lines.length === 0) continue;
    const weights = lines.map((line) => Math.max(1, Array.from(line).length));
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let cursor = seg.startSec;
    lines.forEach((line, idx) => {
      const start = cursor;
      const end = idx === lines.length - 1 ? seg.endSec : cursor + (segDur * (weights[idx] ?? 1)) / totalWeight;
      cursor = end;
      if (end - start < 0.04) return;
      events.push(
        `Dialogue: 0,${formatOralAssTimestamp(start)},${formatOralAssTimestamp(end)},Default,,0,0,0,,${escapeAssText(line)}`,
      );
    });
  }
  if (events.length === 0) return '';
  return [
    '[Script Info]', 'ScriptType: v4.00+', 'WrapStyle: 2', 'ScaledBorderAndShadow: yes',
    `PlayResX: ${Math.max(240, Math.round(dims.width))}`, `PlayResY: ${Math.max(240, Math.round(dims.height))}`, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    buildTimedSubtitleStyleLine(dims, resolved), '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
  ].join('\n');
}
