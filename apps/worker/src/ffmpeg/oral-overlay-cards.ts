// Procedural libass vector card renderers for all 6 talking-head overlay kinds.
import type { OralEditOverlay, OralOverlayBullet, OralOverlayMetric } from '@yusan/shared';
import {
  buildCirclePath,
  buildRoundedRectPath,
  highlightCodeLineAss,
  type OralAssTheme,
} from './oral-syntax.js';
import { escapeAssText, type VideoDimensions } from './subtitles.js';

export interface OverlayCardRect {
  x: number;
  y: number;
  w: number;
  h: number;
  pad: number;
  scale: number;
}

export interface OverlayRenderContext {
  startTs: string;
  endTs: string;
  rect: OverlayCardRect;
  theme: OralAssTheme;
  overlay: OralEditOverlay;
  dims: VideoDimensions;
}

interface InnerBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface VecSpec {
  layer: number;
  x: number;
  y: number;
  fill: string;
  alpha: string;
  border: string;
  borderSize: number;
  path: string;
}

interface TextSpec {
  layer: number;
  align: number;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  bold: boolean;
  text: string;
  style?: 'OverlayUi' | 'OverlayCode';
}

function emitVec(ctx: OverlayRenderContext, s: VecSpec): string {
  return `Dialogue: ${s.layer},${ctx.startTs},${ctx.endTs},OverlayVec,,0,0,0,,{\\an7\\pos(${Math.round(s.x)},${Math.round(s.y)})\\fad(220,220)\\1c${s.fill}\\1a${s.alpha}\\3c${s.border}\\bord${s.borderSize}\\shad0\\p1}${s.path}{\\p0}`;
}

function emitTxt(ctx: OverlayRenderContext, s: TextSpec): string {
  const fs = Math.max(12, Math.round(s.fontSize));
  const style = s.style ?? 'OverlayUi';
  return `Dialogue: ${s.layer},${ctx.startTs},${ctx.endTs},${style},,0,0,0,,{\\an${s.align}\\pos(${Math.round(s.x)},${Math.round(s.y)})\\fad(220,220)\\fs${fs}\\c${s.color}\\b${s.bold ? 1 : 0}\\bord0\\shad0}${s.text}`;
}

export function wrapEscapedAssLines(raw: string, maxUnits: number, maxLines: number): string {
  const clean = raw.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length === 0) return '';
  const limit = Math.max(6, maxUnits);
  const lines: string[] = [];
  let cur = '';
  let units = 0;
  for (const ch of Array.from(clean)) {
    const w = ch.charCodeAt(0) <= 0x7f ? 0.56 : 1;
    if (units > 0 && units + w > limit) {
      lines.push(cur.trim());
      if (lines.length >= maxLines) break;
      cur = ch;
      units = w;
    } else {
      cur += ch;
      units += w;
    }
  }
  if (cur.trim().length > 0 && lines.length < maxLines) lines.push(cur.trim());
  return lines.map((line) => escapeAssText(line)).join('\\N');
}

function renderCardShell(ctx: OverlayRenderContext): { events: string[]; body: InnerBox } {
  const { rect, theme, overlay, dims } = ctx;
  const events: string[] = [];
  const radius = Math.round(20 * rect.scale);
  const headerH = Math.round(56 * rect.scale);
  if (overlay.placement === 'FULL_CUTAWAY') {
    events.push(emitVec(ctx, { layer: 0, x: 0, y: 0, fill: theme.scrimBg, alpha: '&H18&', border: theme.scrimBg, borderSize: 0, path: buildRoundedRectPath(dims.width, dims.height, 0) }));
  }
  events.push(
    emitVec(ctx, { layer: 1, x: rect.x, y: rect.y, fill: theme.cardBg, alpha: theme.cardBgAlpha, border: theme.cardBorder, borderSize: Math.max(2, Math.round(2.5 * rect.scale)), path: buildRoundedRectPath(rect.w, rect.h, radius) }),
    emitVec(ctx, { layer: 2, x: rect.x, y: rect.y, fill: theme.headerBg, alpha: '&H08&', border: theme.cardBorder, borderSize: 0, path: buildRoundedRectPath(rect.w, headerH, Math.min(radius, Math.round(headerH / 2))) }),
  );
  let titleLeft = rect.x + rect.pad;
  if (overlay.kind === 'CODE_BLOCK') {
    const dotD = Math.round(13 * rect.scale);
    const dotY = rect.y + Math.round((headerH - dotD) / 2);
    const dotPath = buildCirclePath(dotD);
    ['&H565FF5&', '&H2EBDFA&', '&H42C927&'].forEach((col, i) => {
      events.push(emitVec(ctx, { layer: 3, x: titleLeft + i * Math.round(dotD * 1.6), y: dotY, fill: col, alpha: '&H00&', border: col, borderSize: 0, path: dotPath }));
    });
    titleLeft += Math.round(dotD * 5.4);
  }
  events.push(emitTxt(ctx, { layer: 4, align: 4, x: titleLeft, y: rect.y + headerH / 2, fontSize: 24 * rect.scale, color: theme.textPrimary, bold: true, text: wrapEscapedAssLines(overlay.title, 26, 1) }));
  if (overlay.language) {
    events.push(emitTxt(ctx, { layer: 4, align: 6, x: rect.x + rect.w - rect.pad, y: rect.y + headerH / 2, fontSize: 18 * rect.scale, color: theme.accent, bold: true, text: escapeAssText(overlay.language.toUpperCase()), style: 'OverlayCode' }));
  }
  let captionReserve = 0;
  if (overlay.caption) {
    captionReserve = Math.round(36 * rect.scale);
    events.push(emitTxt(ctx, { layer: 4, align: 1, x: rect.x + rect.pad, y: rect.y + rect.h - rect.pad * 0.55, fontSize: 18 * rect.scale, color: theme.textMuted, bold: false, text: wrapEscapedAssLines(overlay.caption, 36, 1) }));
  }
  return {
    events,
    body: {
      x: rect.x + rect.pad,
      y: rect.y + headerH + Math.round(rect.pad * 0.65),
      w: Math.max(80, rect.w - rect.pad * 2),
      h: Math.max(60, rect.h - headerH - Math.round(rect.pad * 1.3) - captionReserve),
    },
  };
}

function renderCodeBlockBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const { rect, theme, overlay } = ctx;
  const lines = overlay.codeLines?.length ? overlay.codeLines : ['// 代码示例'];
  const maxVisible = Math.min(lines.length, Math.max(3, Math.floor(body.h / Math.round(26 * rect.scale))));
  const lineH = Math.min(Math.round(42 * rect.scale), Math.floor(body.h / Math.max(1, maxVisible)));
  const fontSize = Math.max(14, Math.round(lineH * 0.64));
  const highlightSet = new Set(overlay.highlightLines ?? []);
  const gutterW = Math.round(fontSize * 2.2);
  const events: string[] = [];
  lines.slice(0, maxVisible).forEach((rawLine, idx) => {
    const rowY = body.y + idx * lineH;
    const lineNum = idx + 1;
    if (highlightSet.has(lineNum)) {
      const padX = Math.round(8 * rect.scale);
      events.push(
        emitVec(ctx, { layer: 2, x: body.x - padX, y: rowY, fill: theme.highlightRowBg, alpha: '&H18&', border: theme.accent, borderSize: 0, path: buildRoundedRectPath(body.w + padX * 2, lineH - 2, Math.round(6 * rect.scale)) }),
        emitVec(ctx, { layer: 3, x: body.x - padX, y: rowY + 2, fill: theme.accent, alpha: '&H00&', border: theme.accent, borderSize: 0, path: buildRoundedRectPath(Math.round(5 * rect.scale), Math.max(6, lineH - 6), 2) }),
      );
    }
    events.push(
      emitTxt(ctx, { layer: 4, align: 6, x: body.x + gutterW - fontSize * 0.5, y: rowY + lineH / 2, fontSize: fontSize * 0.85, color: theme.textMuted, bold: false, text: String(lineNum), style: 'OverlayCode' }),
      emitTxt(ctx, { layer: 4, align: 4, x: body.x + gutterW, y: rowY + lineH / 2, fontSize, color: theme.codePlain, bold: false, text: highlightCodeLineAss(rawLine, theme), style: 'OverlayCode' }),
    );
  });
  return events;
}

function renderFlowDiagramBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const { rect, theme, overlay } = ctx;
  const nodes = overlay.nodes?.length ? overlay.nodes.slice(0, 6) : [{ label: overlay.title }];
  const horizontal = body.w >= body.h * 1.15 && nodes.length <= 4;
  const gap = Math.round((horizontal ? 38 : 26) * rect.scale);
  const count = nodes.length;
  const boxW = horizontal ? Math.floor((body.w - gap * (count - 1)) / count) : body.w;
  const boxH = horizontal ? Math.min(Math.round(160 * rect.scale), body.h) : Math.floor((body.h - gap * (count - 1)) / count);
  const startY = horizontal ? body.y + Math.round((body.h - boxH) / 2) : body.y;
  const events: string[] = [];
  nodes.forEach((node, idx) => {
    const nx = horizontal ? body.x + idx * (boxW + gap) : body.x;
    const ny = horizontal ? startY : body.y + idx * (boxH + gap);
    const border = idx === 0 || idx === count - 1 ? theme.accent : theme.cardBorder;
    events.push(emitVec(ctx, { layer: 2, x: nx, y: ny, fill: theme.surfaceBg, alpha: '&H0A&', border, borderSize: Math.max(2, Math.round(2 * rect.scale)), path: buildRoundedRectPath(boxW, boxH, Math.round(14 * rect.scale)) }));
    const labelFs = Math.round((horizontal ? 22 : 21) * rect.scale);
    const maxChars = Math.max(6, Math.floor(boxW / Math.max(12, labelFs)));
    events.push(emitTxt(ctx, { layer: 4, align: 5, x: nx + boxW / 2, y: node.sub ? ny + boxH * 0.36 : ny + boxH * 0.5, fontSize: labelFs, color: theme.textPrimary, bold: true, text: wrapEscapedAssLines(node.label, maxChars, 2) }));
    if (node.sub) {
      events.push(emitTxt(ctx, { layer: 4, align: 5, x: nx + boxW / 2, y: ny + boxH * 0.72, fontSize: 16 * rect.scale, color: theme.textMuted, bold: false, text: wrapEscapedAssLines(node.sub, maxChars + 4, 1) }));
    }
    if (idx < count - 1) {
      events.push(emitTxt(ctx, { layer: 3, align: 5, x: horizontal ? nx + boxW + gap / 2 : nx + boxW / 2, y: horizontal ? ny + boxH / 2 : ny + boxH + gap / 2, fontSize: 24 * rect.scale, color: theme.accent, bold: true, text: horizontal ? '→' : '↓' }));
    }
  });
  return events;
}

function estimateMetricProgress(metric: OralOverlayMetric, idx: number): number {
  const pct = /(\d+(?:\.\d+)?)%/.exec(metric.value);
  return pct?.[1] ? Math.max(0.12, Math.min(1, Number(pct[1]) / 100)) : Math.max(0.35, Math.min(0.92, 0.85 - idx * 0.12));
}

function renderMetricCardBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const { rect, theme, overlay } = ctx;
  const metrics = overlay.metrics?.length ? overlay.metrics.slice(0, 6) : [{ label: overlay.title, value: '100%' }];
  const cols = metrics.length <= 2 ? metrics.length : metrics.length === 4 ? 2 : 3;
  const rows = Math.ceil(metrics.length / cols);
  const gap = Math.round(14 * rect.scale);
  const tileW = Math.floor((body.w - gap * (cols - 1)) / cols);
  const tileH = Math.floor((body.h - gap * (rows - 1)) / rows);
  const barH = Math.max(6, Math.round(10 * rect.scale));
  const innerPad = Math.round(14 * rect.scale);
  const events: string[] = [];
  metrics.forEach((metric, idx) => {
    const tx = body.x + (idx % cols) * (tileW + gap);
    const ty = body.y + Math.floor(idx / cols) * (tileH + gap);
    const trackW = Math.max(24, tileW - innerPad * 2);
    const barY = ty + tileH - innerPad - barH;
    const fillW = Math.max(barH, Math.round(trackW * estimateMetricProgress(metric, idx)));
    events.push(
      emitVec(ctx, { layer: 2, x: tx, y: ty, fill: theme.surfaceBg, alpha: '&H0A&', border: theme.cardBorder, borderSize: 1, path: buildRoundedRectPath(tileW, tileH, Math.round(12 * rect.scale)) }),
      emitTxt(ctx, { layer: 4, align: 7, x: tx + innerPad, y: ty + innerPad, fontSize: 18 * rect.scale, color: theme.textMuted, bold: false, text: wrapEscapedAssLines(metric.label, 14, 1) }),
      emitTxt(ctx, { layer: 4, align: 4, x: tx + innerPad, y: ty + tileH * 0.5, fontSize: 34 * rect.scale, color: theme.accent, bold: true, text: escapeAssText(metric.value) }),
      emitVec(ctx, { layer: 2, x: tx + innerPad, y: barY, fill: theme.cardBg, alpha: '&H20&', border: theme.cardBg, borderSize: 0, path: buildRoundedRectPath(trackW, barH, Math.round(barH / 2)) }),
      emitVec(ctx, { layer: 3, x: tx + innerPad, y: barY, fill: theme.accent, alpha: '&H00&', border: theme.accent, borderSize: 0, path: buildRoundedRectPath(fillW, barH, Math.round(barH / 2)) }),
    );
    if (metric.delta) {
      const color = metric.delta.trim().startsWith('-') ? theme.negative : theme.positive;
      events.push(emitTxt(ctx, { layer: 4, align: 9, x: tx + tileW - innerPad, y: ty + innerPad, fontSize: 18 * rect.scale, color, bold: true, text: escapeAssText(metric.delta) }));
    }
  });
  return events;
}

function renderComparisonColumn(ctx: OverlayRenderContext, box: InnerBox, items: readonly OralOverlayBullet[], isPos: boolean): string[] {
  const { rect, theme } = ctx;
  const col = isPos ? theme.positive : theme.negative;
  const mark = isPos ? '✓' : '✗';
  const events: string[] = [
    emitVec(ctx, { layer: 2, x: box.x, y: box.y, fill: theme.surfaceBg, alpha: '&H0A&', border: col, borderSize: 2, path: buildRoundedRectPath(box.w, box.h, Math.round(12 * rect.scale)) }),
    emitVec(ctx, { layer: 3, x: box.x, y: box.y, fill: col, alpha: '&H00&', border: col, borderSize: 0, path: buildRoundedRectPath(box.w, Math.round(7 * rect.scale), 3) }),
  ];
  const innerPad = Math.round(14 * rect.scale);
  const rowH = Math.min(Math.round(52 * rect.scale), Math.floor((box.h - innerPad * 2) / Math.max(1, items.length)));
  const fs = Math.round(20 * rect.scale);
  const maxUnits = Math.max(8, Math.floor((box.w - innerPad * 2) / Math.max(12, fs)));
  items.slice(0, 4).forEach((item, idx) => {
    const line = `{\\c${col}\\b1}${mark} {\\c${theme.textPrimary}\\b0}${wrapEscapedAssLines(item.text, maxUnits, 2)}`;
    events.push(emitTxt(ctx, { layer: 4, align: 7, x: box.x + innerPad, y: box.y + innerPad + 8 * rect.scale + idx * rowH, fontSize: fs, color: theme.textPrimary, bold: false, text: line }));
  });
  return events;
}

function renderComparisonBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const all = ctx.overlay.bullets?.length ? ctx.overlay.bullets : [{ text: ctx.overlay.title, tone: 'positive' as const }];
  let positives = all.filter((b) => b.tone === 'positive');
  let negatives = all.filter((b) => b.tone === 'negative');
  if (positives.length === 0 || negatives.length === 0) {
    const mid = Math.ceil(all.length / 2);
    positives = all.slice(0, mid);
    negatives = all.slice(mid);
  }
  const gap = Math.round(14 * ctx.rect.scale);
  const colW = Math.floor((body.w - gap) / 2);
  return [
    ...renderComparisonColumn(ctx, { x: body.x, y: body.y, w: colW, h: body.h }, positives, true),
    ...renderComparisonColumn(ctx, { x: body.x + colW + gap, y: body.y, w: colW, h: body.h }, negatives, false),
  ];
}

function renderBulletListBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const { rect, theme, overlay } = ctx;
  const bullets = overlay.bullets?.length ? overlay.bullets.slice(0, 6) : [{ text: overlay.title, tone: 'neutral' as const }];
  const rowH = Math.min(Math.round(58 * rect.scale), Math.floor(body.h / Math.max(1, bullets.length)));
  const fs = Math.round(22 * rect.scale);
  const maxUnits = Math.max(10, Math.floor((body.w - Math.round(42 * rect.scale)) / Math.max(12, fs)));
  return bullets.map((item, idx) => {
    const toneColor = item.tone === 'positive' ? theme.positive : item.tone === 'negative' ? theme.negative : theme.accent;
    const icon = item.tone === 'positive' ? '✓' : item.tone === 'negative' ? '✗' : '●';
    const text = `{\\c${toneColor}\\b1}${icon}  {\\c${theme.textPrimary}\\b0}${wrapEscapedAssLines(item.text, maxUnits, 2)}`;
    return emitTxt(ctx, { layer: 4, align: 4, x: body.x, y: body.y + idx * rowH + rowH / 2, fontSize: fs, color: theme.textPrimary, bold: false, text });
  });
}

function renderQuoteCalloutBody(ctx: OverlayRenderContext, body: InnerBox): string[] {
  const { rect, theme, overlay } = ctx;
  const barW = Math.max(6, Math.round(9 * rect.scale));
  const fs = Math.round(30 * rect.scale);
  const maxUnits = Math.max(8, Math.floor((body.w - barW - Math.round(26 * rect.scale)) / Math.max(16, fs)));
  return [
    emitVec(ctx, { layer: 2, x: body.x, y: body.y, fill: theme.surfaceBg, alpha: '&H12&', border: theme.cardBorder, borderSize: 0, path: buildRoundedRectPath(body.w, body.h, Math.round(14 * rect.scale)) }),
    emitVec(ctx, { layer: 3, x: body.x, y: body.y, fill: theme.accent, alpha: '&H00&', border: theme.accent, borderSize: 0, path: buildRoundedRectPath(barW, body.h, Math.round(barW / 2)) }),
    emitTxt(ctx, { layer: 4, align: 4, x: body.x + barW + 20 * rect.scale, y: body.y + body.h / 2, fontSize: fs, color: theme.textPrimary, bold: true, text: wrapEscapedAssLines(overlay.quote || overlay.title, maxUnits, 4) }),
  ];
}

export function renderOverlayCardEvents(ctx: OverlayRenderContext): string[] {
  const { events, body } = renderCardShell(ctx);
  switch (ctx.overlay.kind) {
    case 'CODE_BLOCK': return [...events, ...renderCodeBlockBody(ctx, body)];
    case 'FLOW_DIAGRAM': return [...events, ...renderFlowDiagramBody(ctx, body)];
    case 'METRIC_CARD': return [...events, ...renderMetricCardBody(ctx, body)];
    case 'COMPARISON': return [...events, ...renderComparisonBody(ctx, body)];
    case 'BULLET_LIST': return [...events, ...renderBulletListBody(ctx, body)];
    case 'QUOTE_CALLOUT': return [...events, ...renderQuoteCalloutBody(ctx, body)];
  }
}
