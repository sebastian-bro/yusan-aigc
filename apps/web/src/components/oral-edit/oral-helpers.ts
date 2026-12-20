// Pure helpers, Chinese label maps, playback sync, and Remotion TSX exporter for Oral-Edit studio.
import type {
  OralEditOverlay,
  OralEditProject,
  OralEditScript,
  OralEditStyle,
  OralKeepSegment,
  OralLayoutMode,
  OralOverlayKind,
  OralPresetCategory,
  OralSilenceMode,
  OralTranscriptSegment,
} from '@yusan/shared';

export type OralWizardStep = 1 | 2 | 3 | 4;

export const ORAL_MAX_VIDEO_MB = 200;
export const ORAL_MAX_VIDEO_BYTES = ORAL_MAX_VIDEO_MB * 1024 * 1024;

export function isOralProjectRendering(project: Pick<OralEditProject, 'status'> | null | undefined): boolean {
  return project?.status === 'QUEUED' || project?.status === 'PROCESSING';
}

export interface OralStepMeta {
  step: OralWizardStep;
  shortTitle: string;
  fullTitle: string;
  subtitle: string;
  badge: string;
}

export const ORAL_WIZARD_STEPS: readonly OralStepMeta[] = [
  { step: 1, shortTitle: '上传与气口检测', fullTitle: '第 1 步：上传口播视频并检测气口', subtitle: '支持 MP4 / MOV / WebM，自动检测停顿静音并实时计算可省时长', badge: '免费' },
  { step: 2, shortTitle: '选预设与字幕', fullTitle: '第 2 步：选择口播预设提示词、风格与字幕', subtitle: '选好专用预设、视觉主题与展示位置，支持粘贴修正口播稿', badge: '免费' },
  { step: 3, shortTitle: 'AI 代码图解', fullTitle: '第 3 步：AI 生成代码/图解并实时预览微调', subtitle: '调用「AI 剪辑/代码」专用模型生成可视化卡片与 Remotion 代码', badge: '不扣次数' },
  { step: 4, shortTitle: '渲染与导出', fullTitle: '第 4 步：一键程序化渲染高清 MP4 成片', subtitle: '自动剪除气口、烧录矢量代码图解与同步字幕，按所选预设计次', badge: '独立计费' },
];

export const ORAL_STYLE_LABELS: Record<OralEditStyle, string> = {
  TECH_DARK: '极客深空代码',
  BUSINESS_GOLD: '商务黑金洞察',
  CLEAN_LIGHT: '极简清爽浅色',
  WHITEBOARD: '白板手绘讲解',
  VIBRANT_POP: '高饱和吸睛潮酷',
};

export const ORAL_LAYOUT_LABELS: Record<OralLayoutMode, string> = {
  TOP_CARD: '顶部悬浮卡片',
  BOTTOM_CARD: '底部悬浮卡片',
  RIGHT_PANEL: '右侧分栏画板',
  FULL_CUTAWAY: '全屏代码/图解切镜',
};

export const ORAL_OVERLAY_KIND_LABELS: Record<OralOverlayKind, string> = {
  CODE_BLOCK: '高亮代码块',
  FLOW_DIAGRAM: '步骤流程图',
  METRIC_CARD: '核心数据卡',
  COMPARISON: '正反对比表',
  BULLET_LIST: '核心要点清单',
  QUOTE_CALLOUT: '金句强调卡',
};

export const ORAL_SILENCE_LABELS: Record<OralSilenceMode, { label: string; hint: string }> = {
  GENTLE: { label: '温和去停顿', hint: '保留自然呼吸感' },
  BALANCED: { label: '标准剪气口（推荐）', hint: '干净流畅不卡顿' },
  TIGHT: { label: '紧凑快节奏', hint: '强去空白适合信息流' },
};

export const ORAL_CATEGORY_LABELS: Record<OralPresetCategory, string> = {
  TECH_CODE: '科技代码讲解',
  BUSINESS_FLOW: '商业流程拆解',
  DATA_CHART: '数据洞察分析',
  KNOWLEDGE: '知识科普干货',
  FOUNDER_IP: '老板人设口播',
  ECOMMERCE: '电商卖点拆解',
  NEWS_COMMENT: '热点资讯点评',
  CLEAN_CUT: '纯剪气口精简',
};

export function formatSecLabel(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return mins > 0 ? `${mins}:${rem.toFixed(1).padStart(4, '0')}` : `${rem.toFixed(1)}s`;
}

export function findActiveOverlayAtTime(
  overlays: readonly OralEditOverlay[],
  timeSec: number,
): OralEditOverlay | null {
  return overlays.find((item) => timeSec >= item.startSec && timeSec <= item.endSec) ?? null;
}

export function findActiveSubtitleAtTime(
  subtitles: readonly OralTranscriptSegment[],
  timeSec: number,
): OralTranscriptSegment | null {
  return subtitles.find((item) => timeSec >= item.startSec && timeSec <= item.endSec) ?? null;
}

export function findNextPlayableTime(
  keepSegments: readonly OralKeepSegment[],
  currentSec: number,
): number | null {
  if (keepSegments.length === 0) return null;
  for (const seg of keepSegments) {
    if (currentSec >= seg.startSec - 0.04 && currentSec <= seg.endSec + 0.04) {
      return null;
    }
    if (seg.startSec > currentSec + 0.04) {
      return seg.startSec;
    }
  }
  return null;
}

export function sourceTimeToTrimmedTime(
  sourceSec: number,
  keepSegments: readonly OralKeepSegment[],
): number {
  const safeSec = Math.max(0, sourceSec);
  if (keepSegments.length === 0) return Number(safeSec.toFixed(3));
  let acc = 0;
  for (const seg of keepSegments) {
    const segDur = Math.max(0, seg.endSec - seg.startSec);
    if (safeSec <= seg.startSec) return Number(acc.toFixed(3));
    if (safeSec < seg.endSec) return Number((acc + (safeSec - seg.startSec)).toFixed(3));
    acc += segDur;
  }
  return Number(acc.toFixed(3));
}

export function trimmedTimeToSourceTime(
  trimmedSec: number,
  keepSegments: readonly OralKeepSegment[],
): number {
  const target = Math.max(0, trimmedSec);
  if (keepSegments.length === 0) return Number(target.toFixed(3));
  let acc = 0;
  for (let i = 0; i < keepSegments.length; i += 1) {
    const seg = keepSegments[i]!;
    const segDur = Math.max(0, seg.endSec - seg.startSec);
    const isLast = i === keepSegments.length - 1;
    if (target < acc + segDur || isLast) {
      const offset = Math.min(segDur, Math.max(0, target - acc));
      return Number((seg.startSec + offset).toFixed(3));
    }
    acc += segDur;
  }
  return Number((keepSegments[keepSegments.length - 1]?.endSec ?? 0).toFixed(3));
}

export function parseOralBulletLines(raw: string): NonNullable<OralEditOverlay['bullets']> {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== '-' && line !== '+')
    .map((line) => {
      if (line.startsWith('- ')) return { text: line.slice(2).trim(), tone: 'negative' as const };
      if (line.startsWith('+ ')) return { text: line.slice(2).trim(), tone: 'positive' as const };
      return { text: line, tone: 'neutral' as const };
    })
    .filter((item) => item.text.length > 0)
    .slice(0, 8);
}

export function createDefaultOverlay(
  kind: OralOverlayKind,
  startSec: number,
  maxDurationSec: number,
  placement: OralLayoutMode,
): OralEditOverlay {
  const safeStart = Number(Math.max(0, Math.min(startSec, Math.max(0, maxDurationSec - 1))).toFixed(1));
  const safeEnd = Number(Math.min(Math.max(safeStart + 1, maxDurationSec || safeStart + 4), safeStart + 4).toFixed(1));
  const base = { id: `ov-${Date.now().toString(36)}`, startSec: safeStart, endSec: safeEnd, kind, placement };
  if (kind === 'CODE_BLOCK') {
    return { ...base, title: '核心代码演示', language: 'typescript', codeLines: ['async function runPipeline(input: string) {', '  const result = await compile(input);', '  return result.output;', '}'], highlightLines: [2] };
  }
  if (kind === 'FLOW_DIAGRAM') {
    return { ...base, title: '核心执行链路', nodes: [{ label: '原始口播', sub: '去气口静音' }, { label: 'AI 拆解', sub: '生成图解' }, { label: '成片输出', sub: '高清烧录' }] };
  }
  if (kind === 'METRIC_CARD') {
    return { ...base, title: '效率对比数据', metrics: [{ label: '剪辑耗时', value: '3 分钟', delta: '-85%' }, { label: '完播提升', value: '2.1x', delta: '+110%' }] };
  }
  if (kind === 'COMPARISON') {
    return { ...base, title: '方案优劣对比', bullets: [{ text: 'AI 自动识别停顿并配图解', tone: 'positive' }, { text: '手动逐帧拉轨耗时费力', tone: 'negative' }] };
  }
  if (kind === 'BULLET_LIST') {
    return { ...base, title: '3 个核心要点', bullets: [{ text: '开场 3 秒直接抛出核心结论', tone: 'positive' }, { text: '关键概念同步弹出流程图解', tone: 'neutral' }] };
  }
  return { ...base, title: '核心金句', quote: '真正拉开差距的不是工具，而是把复杂逻辑讲清楚的能力。', caption: '重点记忆' };
}

export function generateRemotionTsxCode(
  project: Pick<OralEditProject, 'title' | 'width' | 'height' | 'trimmedDurationSec' | 'sourceDurationSec'>,
  script: OralEditScript,
): string {
  const fps = 30;
  const totalSec = Math.max(1, project.trimmedDurationSec || project.sourceDurationSec || 10);
  const durationInFrames = Math.max(fps, Math.round(totalSec * fps));
  const serialized = JSON.stringify(script, null, 2);
  return [
    `import React from 'react';`,
    `import { AbsoluteFill, Composition, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';`,
    ``,
    `const ORAL_EDIT_SCRIPT = ${serialized} as const;`,
    ``,
    `export const OralEditComposition: React.FC = () => {`,
    `  const frame = useCurrentFrame();`,
    `  const { fps } = useVideoConfig();`,
    `  const currentSec = frame / fps;`,
    `  const activeSub = ORAL_EDIT_SCRIPT.subtitles.find((s) => currentSec >= s.startSec && currentSec <= s.endSec);`,
    `  return (`,
    `    <AbsoluteFill style={{ backgroundColor: 'rgb(11, 15, 25)', color: 'rgb(248, 250, 252)', fontFamily: 'sans-serif' }}>`,
    `      {ORAL_EDIT_SCRIPT.overlays.map((ov) => (`,
    `        <Sequence key={ov.id} from={Math.round(ov.startSec * fps)} durationInFrames={Math.max(1, Math.round((ov.endSec - ov.startSec) * fps))}>`,
    `          <div style={{ margin: 'auto', width: '86%', padding: 28, borderRadius: 20, background: 'rgba(15,23,42,0.92)', border: '1px solid rgba(148,163,184,0.28)' }}>`,
    `            <div style={{ fontSize: 28, fontWeight: 700, marginBottom: 14 }}>{ov.title}</div>`,
    `            {ov.codeLines && <pre style={{ fontSize: 20, lineHeight: 1.5, margin: 0 }}>{ov.codeLines.join('\\n')}</pre>}`,
    `            {ov.quote && <blockquote style={{ fontSize: 24, margin: 0 }}>{ov.quote}</blockquote>}`,
    `          </div>`,
    `        </Sequence>`,
    `      ))}`,
    `      {activeSub && <div style={{ position: 'absolute', left: 0, right: 0, bottom: '18%', textAlign: 'center', fontSize: 32, fontWeight: 700 }}>{activeSub.text}</div>}`,
    `    </AbsoluteFill>`,
    `  );`,
    `};`,
    ``,
    `export const RemotionRoot: React.FC = () => (`,
    `  <Composition id="OralEditVideo" component={OralEditComposition} durationInFrames={${durationInFrames}} fps={${fps}} width={${project.width}} height={${project.height}} />`,
    `);`,
  ].join('\n');
}
