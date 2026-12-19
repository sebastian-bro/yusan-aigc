// Pure domain helpers for Studio: 10 categories, billing, URL import parsing, capabilities, and segments.
import {
  calculateWorkflowVideoCost,
  estimateVisualSegmentCount,
  filterMenuGroupsForTemplate,
  type AspectRatio,
  type GeneratedImageOption,
  type MenuGroup,
  type TemplateCategory,
  type VideoModelCapabilitiesSummary,
  type VideoStructureMode,
  type VideoTemplate,
  type VisualSegment,
  type WorkflowDetail,
  type WorkflowVideoCostResult,
} from '@yusan/shared';
import type { UploadedAssetView } from '../../lib/api-types';
import { STUDIO_STEP_META, type StudioStepId, type StudioStepMeta } from '../layout/nav-types';

export type { StudioStepId };
export type TemplateFilterKey = 'ALL' | TemplateCategory;

export interface TemplateCategoryTab {
  id: TemplateFilterKey;
  label: string;
}

export const TEMPLATE_CATEGORY_ZH: Record<TemplateCategory, string> = {
  COMEDY_DRAMA: '搞笑剧情',
  RESTAURANT: '餐饮美食',
  ECOMMERCE: '商品带货',
  FACTORY: '源头工厂',
  LOCAL_STORE: '同城门店',
  PERSONAL_IP: '老板人设',
  KNOWLEDGE_EDU: '干货科普',
  BRAND_TVC: '品牌大片',
  LIFESTYLE_CREATIVE: '萌宠创意',
  FREE_CREATE: '自由创作',
};

export const TEMPLATE_CATEGORY_TABS: readonly TemplateCategoryTab[] = [
  { id: 'ALL', label: '全部模板' },
  { id: 'COMEDY_DRAMA', label: TEMPLATE_CATEGORY_ZH.COMEDY_DRAMA },
  { id: 'RESTAURANT', label: TEMPLATE_CATEGORY_ZH.RESTAURANT },
  { id: 'ECOMMERCE', label: TEMPLATE_CATEGORY_ZH.ECOMMERCE },
  { id: 'FACTORY', label: TEMPLATE_CATEGORY_ZH.FACTORY },
  { id: 'LOCAL_STORE', label: TEMPLATE_CATEGORY_ZH.LOCAL_STORE },
  { id: 'PERSONAL_IP', label: TEMPLATE_CATEGORY_ZH.PERSONAL_IP },
  { id: 'KNOWLEDGE_EDU', label: TEMPLATE_CATEGORY_ZH.KNOWLEDGE_EDU },
  { id: 'BRAND_TVC', label: TEMPLATE_CATEGORY_ZH.BRAND_TVC },
  { id: 'LIFESTYLE_CREATIVE', label: TEMPLATE_CATEGORY_ZH.LIFESTYLE_CREATIVE },
  { id: 'FREE_CREATE', label: TEMPLATE_CATEGORY_ZH.FREE_CREATE },
];

export function matchesTemplateCategory(tpl: VideoTemplate, filter: TemplateFilterKey): boolean {
  return filter === 'ALL' || tpl.category === filter;
}

export function buildDefaultSelectedChipIds(groups: readonly MenuGroup[], templateSlug: string): string[] {
  return filterMenuGroupsForTemplate(groups, templateSlug)
    .map((group) => group.items[0]?.id)
    .filter((id): id is string => Boolean(id));
}

export function toggleChipSelection(group: MenuGroup, itemId: string, currentIds: readonly string[]): string[] {
  const exists = currentIds.includes(itemId);
  if (!group.multiSelect) {
    const others = currentIds.filter((id) => !group.items.some((it) => it.id === id));
    return exists ? others : [...others, itemId];
  }
  if (exists) return currentIds.filter((id) => id !== itemId);
  const groupItemIds = new Set(group.items.map((it) => it.id));
  const selectedInGroup = currentIds.filter((id) => groupItemIds.has(id));
  if (selectedInGroup.length >= group.maxSelections) {
    return [...currentIds.filter((id) => id !== selectedInGroup[0]), itemId];
  }
  return [...currentIds, itemId];
}

export function resolveSafeVideoSpecs(
  caps: VideoModelCapabilitiesSummary,
  currentRatio: AspectRatio,
  currentDuration: number,
): { aspectRatio: AspectRatio; clipDurationSec: number } {
  const aspectRatio = caps.aspectRatios.includes(currentRatio)
    ? currentRatio
    : caps.defaultAspectRatio;
  const clipDurationSec = caps.durations.includes(currentDuration)
    ? currentDuration
    : caps.defaultDurationSec;
  return { aspectRatio, clipDurationSec };
}

export function extractSelectedSegmentImageMap(
  images: readonly GeneratedImageOption[],
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const img of images) {
    if (img.selected) map[String(img.segmentIndex)] = img.imageUrl;
  }
  return map;
}

export function createNewSegment(segmentIndex: number, durationSec: number): VisualSegment {
  return {
    segmentIndex,
    title: `新增第 ${segmentIndex} 段`,
    durationSec,
    narration: '',
    visualPrompt: '自然手持实拍画面，主体清晰突出，光影真实柔和',
    cameraHint: '平稳缓推运镜',
    imagePrompt: '高清写实首帧定妆画面，主体居中细节清晰',
    endImageUrl: null,
  };
}

export function parseImageUrlList(raw: string): { valid: string[]; invalid: string[] } {
  const tokens = raw.split(/[\r\n,，]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const token of tokens) {
    if (seen.has(token)) continue;
    seen.add(token);
    try {
      const parsed = new URL(token);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        valid.push(token);
      } else {
        invalid.push(token);
      }
    } catch {
      invalid.push(token);
    }
  }
  return { valid: valid.slice(0, 8), invalid };
}

export function buildMultiImageSegments(
  assets: readonly UploadedAssetView[],
  clipDurationSec: number,
  copyText: string,
  templateName: string,
): VisualSegment[] {
  const picked = assets.slice(0, 8);
  const clauses = copyText.split(/[。！？\r\n]+/).map((s) => s.trim()).filter(Boolean);
  return picked.map((asset, idx) => {
    const label = asset.roleTag || templateName || `画面 ${idx + 1}`;
    return {
      segmentIndex: idx + 1,
      title: `图${idx + 1} · ${label}`,
      durationSec: clipDurationSec,
      narration: clauses[idx] ?? '',
      visualPrompt: `围绕参考图 #${idx + 1}（${label}）自然展开动态实拍画面，光线真实质感清晰`,
      cameraHint: idx % 2 === 0 ? '平稳缓推聚焦主体' : '轻柔横移展现细节',
      imagePrompt: `参考图 #${idx + 1}（${label}）高清首帧构图，主体突出，真实摄影光影`,
      boundAssetId: asset.id,
      selectedImageUrl: asset.publicUrl,
      endImageUrl: null,
      referenceImageUrls: [asset.publicUrl],
    };
  });
}

export function computeStudioBilling(params: {
  structureMode: VideoStructureMode;
  copyText: string;
  segmentCountHint: number | null;
  draftSegmentsCount: number;
  assetsCount: number;
  templateBaseCost: number;
  batchCount: number;
}): WorkflowVideoCostResult {
  const effectiveSegments =
    params.draftSegmentsCount > 0
      ? params.structureMode === 'SINGLE_CLIP'
        ? 1
        : params.draftSegmentsCount
      : estimateVisualSegmentCount(
          params.copyText,
          params.structureMode,
          params.segmentCountHint ?? undefined,
          params.assetsCount,
        );
  return calculateWorkflowVideoCost({
    structureMode: params.structureMode,
    segmentCount: effectiveSegments,
    templateBaseCost: params.templateBaseCost,
    batchCount: params.batchCount,
  });
}

export function reindexSegments(segments: readonly VisualSegment[]): VisualSegment[] {
  return segments.map((seg, idx) => ({ ...seg, segmentIndex: idx + 1 }));
}

export interface CopyDurationEstimate {
  charCount: number;
  estimatedSec: number;
  overTarget: boolean;
  labelZh: string;
  hintZh: string;
}

export function estimateCopyDuration(
  copyText: string,
  targetDurationSec: number,
  structureMode: 'SINGLE_CLIP' | 'MULTI_SEGMENT',
): CopyDurationEstimate {
  const charCount = copyText.replace(/\s+/g, '').length;
  const estimatedSec = charCount === 0 ? 0 : Math.max(1, Math.round(charCount / 4.5));
  const safeLimit = Math.max(targetDurationSec + 2, Math.round(targetDurationSec * 1.25));
  const overTarget = charCount > 0 && estimatedSec > safeLimit;
  const labelZh = `当前 ${charCount} 字 · 预计口播约 ${estimatedSec} 秒`;
  const hintZh = overTarget
    ? structureMode === 'SINGLE_CLIP'
      ? `略长于当前 ${targetDurationSec}s，建议精简文案或切多段拆镜`
      : `略长于当前 ${targetDurationSec}s，建议精简文案或增加分段`
    : '节奏匹配';
  return { charCount, estimatedSec, overTarget, labelZh, hintZh };
}

const REUSABLE_DRAFT_STATUSES: ReadonlySet<string> = new Set([
  'DRAFT',
  'COPY_READY',
  'VISUAL_READY',
  'IMAGES_READY',
]);

export function isReusableWorkflowStatus(status: string | undefined | null): boolean {
  return Boolean(status && REUSABLE_DRAFT_STATUSES.has(status));
}

export function reconcileLiveMenuIds(
  currentIds: readonly string[],
  liveGroups: readonly MenuGroup[],
  templateSlug: string,
): string[] {
  const validIds = new Set(
    filterMenuGroupsForTemplate(liveGroups, templateSlug).flatMap((g) => g.items.map((it) => it.id)),
  );
  const kept = currentIds.filter((id) => validIds.has(id));
  if (kept.length > 0 && kept.length === currentIds.length) {
    return [...currentIds];
  }
  return kept.length > 0 ? kept : buildDefaultSelectedChipIds(liveGroups, templateSlug);
}

export function inferCompletedStages(params: {
  assetsCount: number;
  businessName: string;
  productHighlights: string;
  copyText: string;
  segments: readonly VisualSegment[];
  workflow: WorkflowDetail | null;
}): Record<StudioStepId, boolean> {
  return {
    template: true,
    materials:
      params.assetsCount > 0 ||
      params.businessName.trim().length > 0 ||
      params.productHighlights.trim().length > 0,
    copy: params.copyText.trim().length > 0,
    visual: params.segments.length > 0 || Boolean(params.workflow?.generatedImages.length),
    render: params.workflow?.status === 'COMPLETED' && Boolean(params.workflow.finalVideoUrl),
  };
}

export function getAdjacentStudioSteps(step: StudioStepId): {
  current: StudioStepMeta;
  prev: StudioStepMeta | null;
  next: StudioStepMeta | null;
  index: number;
  total: number;
} {
  const rawIdx = STUDIO_STEP_META.findIndex((s) => s.id === step);
  const index = rawIdx >= 0 ? rawIdx : 0;
  return {
    current: STUDIO_STEP_META[index]!,
    prev: index > 0 ? STUDIO_STEP_META[index - 1]! : null,
    next: index < STUDIO_STEP_META.length - 1 ? STUDIO_STEP_META[index + 1]! : null,
    index,
    total: STUDIO_STEP_META.length,
  };
}
