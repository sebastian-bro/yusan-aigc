// Programmatic oral-edit CODE_VIDEO prompt compiler and defensive JSON output normalizer.
import type { LlmMessage } from '@yusan/ai-hub';
import {
  OralEditScriptSchema,
  OralEditStyleSchema,
  OralLayoutModeSchema,
  OralOverlayKindSchema,
  type OralEditScript,
  type OralEditStyle,
  type OralLayoutMode,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { clampOralEditScript } from '../lib/mappers-oral.js';

export interface OralPromptBuildParams {
  presetName: string;
  presetPrompt: string;
  title: string;
  aspectRatio: string;
  targetDurationSec: number;
  sourceDurationSec: number;
  cutSilence: boolean;
  silenceRemovedSec: number;
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  enableSubtitle: boolean;
  transcriptText: string | null;
  customNote: string | null;
  hasInlineAudio: boolean;
}

const VALID_TONES = new Set(['positive', 'negative', 'neutral']);

const ORAL_JSON_CONTRACT = [
  '严格仅输出合法 JSON 对象，不要包含 Markdown 代码块或任何额外解释文字。',
  'JSON 结构必须严格满足：',
  '{',
  '  "summaryTitle": "精炼中文标题(<=40字)",',
  '  "styleTheme": "TECH_DARK | BUSINESS_GOLD | CLEAN_LIGHT | WHITEBOARD | VIBRANT_POP",',
  '  "overlays": [',
  '    {',
  '      "id": "ov-1", "startSec": 0.5, "endSec": 3.5,',
  '      "kind": "CODE_BLOCK | FLOW_DIAGRAM | COMPARISON | METRIC_CARD | BULLET_LIST | QUOTE_CALLOUT",',
  '      "placement": "TOP_CARD | BOTTOM_CARD | RIGHT_PANEL | FULL_CUTAWAY",',
  '      "title": "卡片标题(<=24字)", "language": "typescript",',
  '      "codeLines": ["精炼代码行(<=12行)"], "highlightLines": [1, 3],',
  '      "nodes": [{"label": "步骤名", "sub": "短说明"}],',
  '      "metrics": [{"label": "指标名", "value": "99%", "delta": "+18%"}],',
  '      "bullets": [{"text": "要点内容", "tone": "positive | negative | neutral"}],',
  '      "quote": "金句正文", "caption": "补充脚标"',
  '    }',
  '  ],',
  '  "subtitles": [{"startSec": 0.0, "endSec": 2.4, "text": "单句简洁字幕"}]',
  '}',
  '要求：所有 startSec / endSec 必须严格落在 [0, 目标时长] 内，且 endSec > startSec，插卡之间尽量避免时间重叠。',
].join('\n');

export function buildOralEditMessages(params: OralPromptBuildParams): LlmMessage[] {
  const systemText = [`【当前预设风格：${params.presetName}】`, params.presetPrompt, '', '【输出契约】', ORAL_JSON_CONTRACT].join('\n');
  const userLines = [
    `视频标题：${params.title}`,
    `画幅比例：${params.aspectRatio}`,
    `原始时长：${params.sourceDurationSec.toFixed(2)} 秒；是否去气口：${params.cutSilence ? '是' : '否'}（已去除停顿 ${params.silenceRemovedSec.toFixed(2)} 秒）`,
    `压缩后目标时间轴总时长：${params.targetDurationSec.toFixed(2)} 秒（所有 overlays 与 subtitles 时间戳必须基于 0 ~ ${params.targetDurationSec.toFixed(2)} 秒编排）`,
    `视觉主题：${params.visualStyle}；默认插卡位置：${params.layoutMode}；开启字幕：${params.enableSubtitle ? '是' : '否'}`,
    params.transcriptText
      ? `用户提供的口播逐字稿：\n${params.transcriptText}`
      : params.hasInlineAudio
        ? '已随请求附带视频音轨与关键帧，请直接听译口播内容生成准确字幕并对齐插卡时间点。'
        : '未提供逐字稿，请结合附带关键帧与标题补充高信息密度的商业图解与字幕。',
    params.customNote ? `用户补充剪辑要求：${params.customNote}` : '',
  ].filter(Boolean);
  return [{ role: 'system', content: systemText }, { role: 'user', content: userLines.join('\n') }];
}

function extractJsonObjectString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  return firstBrace >= 0 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;
}

function cleanOptionalText(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeOverlayLists(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const codeLines = Array.isArray(rec.codeLines)
    ? rec.codeLines.filter((l): l is string => typeof l === 'string').map((l) => l.slice(0, 120)).slice(0, 16)
    : [];
  if (codeLines.length > 0) {
    out.codeLines = codeLines;
    if (Array.isArray(rec.highlightLines)) {
      const seen = new Set<number>();
      const hl = rec.highlightLines
        .map((n) => Math.trunc(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= codeLines.length && !seen.has(n) && Boolean(seen.add(n)))
        .slice(0, 16);
      if (hl.length > 0) out.highlightLines = hl;
    }
  }
  if (Array.isArray(rec.nodes)) {
    const nodes = rec.nodes
      .filter((n): n is Record<string, unknown> => typeof n === 'object' && n !== null && !Array.isArray(n))
      .map((n) => ({ label: cleanOptionalText(n.label, 40) ?? '', sub: cleanOptionalText(n.sub, 60) }))
      .filter((n) => n.label.length > 0)
      .slice(0, 8);
    if (nodes.length > 0) out.nodes = nodes;
  }
  if (Array.isArray(rec.metrics)) {
    const metrics = rec.metrics
      .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null && !Array.isArray(m))
      .map((m) => ({ label: cleanOptionalText(m.label, 40) ?? '', value: cleanOptionalText(m.value, 40) ?? '', delta: cleanOptionalText(m.delta, 30) }))
      .filter((m) => m.label.length > 0 && m.value.length > 0)
      .slice(0, 6);
    if (metrics.length > 0) out.metrics = metrics;
  }
  if (Array.isArray(rec.bullets)) {
    const bullets = rec.bullets
      .filter((b): b is Record<string, unknown> => typeof b === 'object' && b !== null && !Array.isArray(b))
      .map((b) => ({ text: cleanOptionalText(b.text, 80) ?? '', tone: typeof b.tone === 'string' && VALID_TONES.has(b.tone) ? b.tone : undefined }))
      .filter((b) => b.text.length > 0)
      .slice(0, 8);
    if (bullets.length > 0) out.bullets = bullets;
  }
  return out;
}

function normalizeRawOverlay(raw: unknown, idx: number, defaultLayout: OralLayoutMode): Record<string, unknown> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const startSec = Number(rec.startSec);
  const endSec = Number(rec.endSec);
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) return null;
  const kind = OralOverlayKindSchema.safeParse(rec.kind);
  const placement = OralLayoutModeSchema.safeParse(rec.placement);
  const language = cleanOptionalText(rec.language, 32);
  const quote = cleanOptionalText(rec.quote, 200);
  const caption = cleanOptionalText(rec.caption, 120);
  return {
    id: cleanOptionalText(rec.id, 64) ?? `ov-${idx + 1}`,
    startSec: Math.max(0, startSec),
    endSec: Math.max(0.1, endSec),
    kind: kind.success ? kind.data : 'BULLET_LIST',
    placement: placement.success ? placement.data : defaultLayout,
    title: cleanOptionalText(rec.title, 60) ?? `核心要点 ${idx + 1}`,
    ...(language ? { language } : {}),
    ...(quote ? { quote } : {}),
    ...(caption ? { caption } : {}),
    ...sanitizeOverlayLists(rec),
  };
}

export function parseOralEditScriptOutput(
  rawText: string,
  fallbackStyle: OralEditStyle,
  fallbackLayout: OralLayoutMode,
  maxDurationSec: number,
  fallbackTitle: string,
): OralEditScript {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(extractJsonObjectString(rawText));
  } catch {
    throw new AppError('UPSTREAM_PROVIDER_ERROR', 'AI 返回的口播剪辑代码格式无法解析，请稍后重试。');
  }
  if (typeof parsedJson !== 'object' || parsedJson === null || Array.isArray(parsedJson)) {
    throw new AppError('UPSTREAM_PROVIDER_ERROR', 'AI 返回的口播剪辑方案结构异常，请重试。');
  }
  const obj = parsedJson as Record<string, unknown>;
  const style = OralEditStyleSchema.safeParse(obj.styleTheme);
  const normalizedOverlays = (Array.isArray(obj.overlays) ? obj.overlays : [])
    .map((item, idx) => normalizeRawOverlay(item, idx, fallbackLayout))
    .filter((item): item is Record<string, unknown> => item !== null);
  const normalizedSubs = (Array.isArray(obj.subtitles) ? obj.subtitles : [])
    .filter((s): s is Record<string, unknown> => typeof s === 'object' && s !== null && !Array.isArray(s))
    .map((s) => ({
      startSec: Math.max(0, Number(s.startSec) || 0),
      endSec: Math.max(0, Number(s.endSec) || 0),
      text: typeof s.text === 'string' ? s.text.trim().slice(0, 300) : '',
    }))
    .filter((s) => s.text.length > 0 && s.endSec > s.startSec);
  const validated = OralEditScriptSchema.safeParse({
    summaryTitle: cleanOptionalText(obj.summaryTitle, 120) ?? fallbackTitle.slice(0, 120),
    styleTheme: style.success ? style.data : fallbackStyle,
    overlays: normalizedOverlays,
    subtitles: normalizedSubs,
  });
  if (!validated.success) {
    throw new AppError('UPSTREAM_PROVIDER_ERROR', 'AI 返回的剪辑方案未通过格式校验，请重新生成。');
  }
  return clampOralEditScript(validated.data, maxDurationSec, fallbackStyle);
}
