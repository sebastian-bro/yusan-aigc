// Pure deterministic compilers for Copy-First drafting, dynamic VisualPlan splitting, and multi-box refine.
import type {
  AnnotationActionPreset,
  AspectRatio,
  VideoStructureMode,
} from '../enums.js';
import type { MenuItem } from '../schemas/menu.js';
import type {
  AnnotationBox,
  VisualPlan,
  VisualSegment,
  VlmImageTags,
} from '../schemas/workflow.js';
import {
  ACTION_PRESET_DIRECTIVES,
  BASE_NEGATIVE_TOKENS,
  buildBusinessContextText,
  buildVisualAnchor,
  dedupeStrings,
  describeNormalizedRegion,
  extractCreationMenuTokens,
  groupCreationMenuByDimension,
  pickCameraHint,
  resolveBusinessContext,
  resolveSegmentTitle,
  splitCopyIntoBuckets,
  type CreationMenuDimension,
} from './compiler-helpers.js';
import type { CompilableTemplate } from './copy-compiler.js';

export { TEMPLATE_CATEGORY_LABELS, type CreationMenuDimension } from './compiler-helpers.js';
export {
  compileCopyDraft,
  type CompilableTemplate,
  type CompileCopyDraftInput,
  type CompiledCopyDraft,
} from './copy-compiler.js';

export interface CompileVisualPlanInput {
  copyText: string;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  segmentCount?: number;
  template: CompilableTemplate;
  menuItems: readonly MenuItem[];
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  vlmTags?: VlmImageTags | null;
  sourceAssetIds?: readonly string[];
  instruction?: string;
  variationSeed?: number;
}

export interface CompiledVisualPlanBundle {
  systemPrompt: string;
  directorPrompt: string;
  negativePrompt: string;
  appliedDimensions: Record<CreationMenuDimension, string[]>;
  visualPlan: VisualPlan;
}

export interface CompileAnnotationRefineInput {
  boxes: readonly AnnotationBox[];
  targetKind?: 'IMAGE' | 'VIDEO';
  actionPreset?: AnnotationActionPreset;
  fixMenuItems?: readonly MenuItem[];
  instruction?: string;
  originalSegment: Pick<
    VisualSegment,
    'segmentIndex' | 'title' | 'visualPrompt' | 'cameraHint' | 'imagePrompt'
  >;
  vlmTags?: Pick<VlmImageTags, 'subject' | 'colors' | 'lighting'> | null;
}

export interface CompiledRefinePrompt {
  targetKind: 'IMAGE' | 'VIDEO';
  regionDescriptions: string[];
  regionSummary: string;
  normalizedBoxes: AnnotationBox[];
  editDirective: string;
  refinedVisualPrompt: string;
  refinedMotionPrompt: string;
  negativePrompt: string;
  preservationConstraint: string;
}

const IMAGE_PRESERVATION =
  '严格保持框选区域以外的全部画面构图、主体形态、光影色调与细节不变，仅对框选目标执行无缝局部重绘。';

const VIDEO_PRESERVATION =
  '严格锁定框选区域以外的全部画面构图、主体形态、人物/商品身份与时间连贯性，不得发生偏移或闪烁。';

function resolveSegmentCount(
  copyText: string,
  structureMode: VideoStructureMode,
  requested?: number,
): number {
  if (structureMode === 'SINGLE_CLIP') {
    return 1;
  }
  if (requested !== undefined) {
    return Math.max(1, Math.min(8, requested));
  }
  const len = copyText.trim().length;
  if (len <= 45) {
    return 2;
  }
  return len <= 115 ? 3 : 4;
}

function buildVisualSegmentItem(
  narration: string,
  idx: number,
  total: number,
  input: CompileVisualPlanInput,
  styleText: string,
  cameraFragments: readonly string[],
  visualAnchor: string,
): VisualSegment {
  const title = resolveSegmentTitle(idx, total);
  const cameraHint = pickCameraHint(cameraFragments, idx, input.variationSeed);
  const visualPrompt = [
    `${title}：围绕「${narration}」展开实拍画面`,
    styleText || input.template.styleGuideSummary,
    visualAnchor,
    `运镜：${cameraHint}`,
    input.instruction ? `画面补充：${input.instruction}` : '',
  ]
    .filter(Boolean)
    .join('。');
  const imagePrompt = [
    `${input.aspectRatio} 高清首帧定妆画面，${title}`,
    `主体围绕：${narration.slice(0, 60)}`,
    styleText || input.template.styleGuideSummary,
    visualAnchor,
  ]
    .filter(Boolean)
    .join('；');
  const assetIds = input.sourceAssetIds ?? [];
  return {
    segmentIndex: idx + 1,
    title,
    durationSec: input.clipDurationSec,
    narration,
    visualPrompt,
    cameraHint,
    imagePrompt,
    boundAssetId: assetIds.length > 0 ? (assetIds[idx % assetIds.length] ?? null) : null,
    selectedImageUrl: null,
  };
}

export function compileVisualPlanFromCopy(
  input: CompileVisualPlanInput,
): CompiledVisualPlanBundle {
  const grouped = groupCreationMenuByDimension(input.menuItems, input.template.slug);
  const biz = resolveBusinessContext(input.template.category, input);
  const tokens = extractCreationMenuTokens(grouped, input.instruction);
  const visualAnchor = buildVisualAnchor(input.vlmTags);
  const styleText = grouped.VISUAL_STYLE.map((item) => item.promptFragment).join('，');
  const cameraFragments = grouped.CAMERA_ACTION.map((item) => item.promptFragment);
  const count = resolveSegmentCount(input.copyText, input.structureMode, input.segmentCount);
  const buckets = splitCopyIntoBuckets(input.copyText, count);
  const segments = buckets.map((narration, idx) =>
    buildVisualSegmentItem(
      narration, idx, count, input, styleText, cameraFragments, visualAnchor,
    ),
  );
  const totalDurationSec = segments.length * input.clipDurationSec;
  const modeLabel =
    input.structureMode === 'SINGLE_CLIP' ? '单镜一气呵成' : `智能分 ${segments.length} 段`;
  const directorPrompt = [
    `模板规范：${input.template.shortRule}`,
    `规格模式：${modeLabel}，画幅 ${input.aspectRatio}，单段 ${input.clipDurationSec}s（总计 ${totalDurationSec}s）`,
    `业务信息：${buildBusinessContextText(biz)}`,
    `点单风味：${tokens.fragments.join('；') || '真实商业实拍'}`,
    `视觉锚点：${visualAnchor}`,
  ].join('\n');
  const systemPrompt = [
    input.template.fullSkillMd.trim(),
    `核心约束：${input.template.shortRule}`,
  ].join('\n\n');
  return {
    systemPrompt,
    directorPrompt,
    negativePrompt: tokens.negativePrompt,
    appliedDimensions: tokens.appliedDimensions,
    visualPlan: {
      structureMode: input.structureMode,
      aspectRatio: input.aspectRatio,
      clipDurationSec: input.clipDurationSec,
      totalDurationSec,
      summary: `${input.template.name} · ${modeLabel}（${input.aspectRatio} / ${totalDurationSec}s）`,
      segments,
    },
  };
}

export function compileAnnotationRefinePrompt(
  input: CompileAnnotationRefineInput,
): CompiledRefinePrompt {
  const targetKind = input.targetKind ?? 'VIDEO';
  const preset = input.actionPreset ?? 'CUSTOM';
  const regionDescriptions = input.boxes.map((box, idx) => describeNormalizedRegion(box, idx));
  const regionSummary = regionDescriptions.join('；');
  const activeFixChips = (input.fixMenuItems ?? []).filter((item) => item.enabled);
  const editDirective = dedupeStrings([
    ACTION_PRESET_DIRECTIVES[preset],
    ...activeFixChips.map((item) => item.promptFragment),
    input.instruction ? `补充要求：${input.instruction}` : '',
  ]).join('；');
  const preservationConstraint =
    targetKind === 'IMAGE' ? IMAGE_PRESERVATION : VIDEO_PRESERVATION;
  const targetLabel = targetKind === 'IMAGE' ? '首帧定妆图局部精修' : '视频片段局部重修';
  const baseVisual =
    targetKind === 'IMAGE' ? input.originalSegment.imagePrompt : input.originalSegment.visualPrompt;
  const lines = [
    `基于「${input.originalSegment.title}」执行${targetLabel}：${baseVisual}`,
    `目标修补区域（共 ${input.boxes.length} 处）：${regionSummary}`,
    `修补动作：${editDirective}`,
    input.vlmTags ? `锚定主体：${input.vlmTags.subject}（光线：${input.vlmTags.lighting}）。` : '',
    preservationConstraint,
  ].filter(Boolean);
  const negativePrompt = dedupeStrings([
    ...BASE_NEGATIVE_TOKENS,
    ...activeFixChips.map((item) => item.negativeFragment),
    'global style drift',
    'inconsistent subject outside mask',
  ]).join(', ');
  return {
    targetKind,
    regionDescriptions,
    regionSummary,
    normalizedBoxes: [...input.boxes],
    editDirective,
    refinedVisualPrompt: lines.join('\n'),
    refinedMotionPrompt:
      targetKind === 'IMAGE'
        ? input.originalSegment.cameraHint
        : `${input.originalSegment.cameraHint}，局部修补区域与周边运动轨迹保持自然一致`,
    negativePrompt,
    preservationConstraint,
  };
}
