// Pure deterministic helpers for copy drafting, dynamic copy segmentation, and multi-box refine.
import type {
  AnnotationActionPreset,
  MenuDimension,
  TemplateCategory,
} from '../enums.js';
import {
  isMenuItemApplicableToTemplate,
  type MenuItem,
} from '../schemas/menu.js';
import type {
  AnnotationBox,
  TrafficPack,
  VlmImageTags,
} from '../schemas/workflow.js';

export type CreationMenuDimension = Exclude<MenuDimension, 'ANNOTATION_FIX'>;

export interface ResolvedBusinessContext {
  name: string;
  categoryLabel: string;
  highlights: string[];
  promoHook: string;
  userIdea: string;
}

export const BASE_NEGATIVE_TOKENS = [
  'blurry',
  'distorted geometry',
  'flickering frames',
  'garbled text',
  'low resolution',
  'unwanted watermark',
] as const;

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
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

export const ACTION_PRESET_DIRECTIVES: Record<AnnotationActionPreset, string> = {
  REMOVE_EXTRA_HAND: '精准修复框选区域多余手指或穿帮肢体，还原自然真实的人体比例与手部姿势',
  NATURAL_EXPRESSION: '优化框选区域人物面部表情与口型自然度，使其放松有亲和力',
  BOOST_STEAM: '加强框选区域热气升腾、油花沸腾与食欲高光层次，提升烟火气实拍质感',
  REMOVE_GARBLED_TEXT: '清除框选区域畸变乱码文字或杂乱标识，还原干净自然的表面纹理',
  REAL_PHONE_LOOK: '增强框选区域手机实拍生活质感与自然光线，消除过度棚拍塑料感',
  CLEAN_BACKGROUND: '自然清理框选区域内的杂物与干扰背景，使用周围环境无缝补全',
  CUSTOM: '严格按照用户勾选修补项与补充指令对框选区域进行定向局部精修',
};

const DEFAULT_CAMERA_HINTS = [
  '平稳推进聚焦核心主体',
  '低角缓慢环绕展示细节质感',
  '微距特写捕捉光影与动态',
  '自然拉远呈现整体氛围收口',
] as const;

export function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function resolveBusinessContext(
  category: TemplateCategory,
  input: {
    businessName?: string;
    productHighlights?: string;
    promoHook?: string;
    userIdea?: string;
  },
): ResolvedBusinessContext {
  const highlights = (input.productHighlights ?? '')
    .split(/[、，,\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return {
    name: input.businessName?.trim() ?? '',
    categoryLabel: TEMPLATE_CATEGORY_LABELS[category],
    highlights: dedupeStrings(highlights),
    promoHook: input.promoHook?.trim() ?? '',
    userIdea: input.userIdea?.trim() ?? '',
  };
}

export function groupCreationMenuByDimension(
  items: readonly MenuItem[],
  templateSlug: string,
): Record<CreationMenuDimension, MenuItem[]> {
  const sorted = [...items].sort((a, b) =>
    a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.code.localeCompare(b.code),
  );
  const grouped: Record<CreationMenuDimension, MenuItem[]> = {
    STORY_HOOK: [],
    VISUAL_STYLE: [],
    CAMERA_ACTION: [],
    CONVERSION_HOOK: [],
    VOICE_PACK: [],
  };
  for (const item of sorted) {
    if (
      item.dimension !== 'ANNOTATION_FIX' &&
      isMenuItemApplicableToTemplate(item, templateSlug)
    ) {
      grouped[item.dimension].push(item);
    }
  }
  return grouped;
}

export function extractCreationMenuTokens(
  grouped: Record<CreationMenuDimension, MenuItem[]>,
  extraNote?: string,
) {
  const activeItems = [
    ...grouped.STORY_HOOK,
    ...grouped.VISUAL_STYLE,
    ...grouped.CAMERA_ACTION,
    ...grouped.CONVERSION_HOOK,
    ...grouped.VOICE_PACK,
  ];
  const fragments = dedupeStrings([
    ...activeItems.map((item) => item.promptFragment),
    extraNote ?? '',
  ]);
  const negativePrompt = dedupeStrings([
    ...BASE_NEGATIVE_TOKENS,
    ...activeItems.map((item) => item.negativeFragment),
  ]).join(', ');
  const appliedDimensions: Record<CreationMenuDimension, string[]> = {
    STORY_HOOK: grouped.STORY_HOOK.map((item) => item.label),
    VISUAL_STYLE: grouped.VISUAL_STYLE.map((item) => item.label),
    CAMERA_ACTION: grouped.CAMERA_ACTION.map((item) => item.label),
    CONVERSION_HOOK: grouped.CONVERSION_HOOK.map((item) => item.label),
    VOICE_PACK: grouped.VOICE_PACK.map((item) => item.label),
  };
  return { fragments, negativePrompt, appliedDimensions };
}

export function buildBusinessContextText(biz: ResolvedBusinessContext): string {
  return [
    biz.name ? `商家/主体：${biz.name}（${biz.categoryLabel}）` : `内容赛道：${biz.categoryLabel}`,
    biz.highlights.length > 0 ? `核心卖点：${biz.highlights.join('、')}` : '',
    biz.promoHook ? `引流钩子：${biz.promoHook}` : '',
  ]
    .filter(Boolean)
    .join('；');
}

export function buildVisualAnchor(vlmTags?: VlmImageTags | null): string {
  if (!vlmTags) {
    return '严格保持上传实拍图主体外观、色彩质感与现场氛围真实自然。';
  }
  return [
    `画面主体：${vlmTags.subject}（品类：${vlmTags.category}）`,
    vlmTags.colors.length > 0 ? `主色调：${vlmTags.colors.join('、')}` : '',
    vlmTags.lighting ? `光线氛围：${vlmTags.lighting}` : '',
    vlmTags.textures.length > 0 ? `材质细节：${vlmTags.textures.join('、')}` : '',
    vlmTags.mood ? `情绪基调：${vlmTags.mood}` : '',
  ]
    .filter(Boolean)
    .join('；');
}

export function buildTrafficPack(
  biz: ResolvedBusinessContext,
  templateName: string,
  hookLine: string,
): TrafficPack {
  const brandPrefix = biz.name ? `${biz.name}：` : '';
  const highlight = biz.highlights[0] ?? biz.categoryLabel;
  const viralTitles = dedupeStrings([
    `${brandPrefix}${hookLine}`,
    `实拍揭秘！${biz.name || biz.categoryLabel}为什么回头客这么多？看${highlight}就懂了`,
    `刷到别划走！${biz.name || templateName}这波${biz.promoHook || '福利'}真不虚`,
  ]).slice(0, 3);
  const cityHashtags = dedupeStrings([
    `#${biz.categoryLabel}`,
    biz.name ? `#${biz.name}` : '',
    `#${highlight}`,
    '#同城推荐',
    '#实拍好物',
  ]).slice(0, 6);
  const pinnedCommentHook = biz.promoHook
    ? `想体验的宝子直接看置顶：${biz.promoHook}，评论区扣「1」安排！`
    : `想了解${biz.name || highlight}详情的评论区扣「1」，看到马上回复！`;
  return { viralTitles, cityHashtags, pinnedCommentHook };
}

export function splitCopyIntoBuckets(copyText: string, targetCount: number): string[] {
  const normalized = copyText.trim();
  if (targetCount <= 1) {
    return [normalized];
  }
  const primaryParts = normalized
    .split(/(?<=[。！？!?\n])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const units =
    primaryParts.length >= targetCount
      ? primaryParts
      : normalized
          .split(/(?<=[，,、；;。！？!?\n])/)
          .map((s) => s.trim())
          .filter(Boolean);
  if (units.length < targetCount) {
    const chunkLen = Math.max(1, Math.ceil(normalized.length / targetCount));
    const chunks: string[] = [];
    for (let i = 0; i < targetCount; i += 1) {
      const slice = normalized.slice(i * chunkLen, (i + 1) * chunkLen).trim();
      chunks.push(slice || normalized);
    }
    return chunks;
  }
  const buckets: string[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor((i * units.length) / targetCount);
    const end = Math.floor(((i + 1) * units.length) / targetCount);
    buckets.push(units.slice(start, Math.max(start + 1, end)).join(''));
  }
  return buckets;
}

export function resolveSegmentTitle(index: number, total: number): string {
  if (total <= 1) {
    return '完整一镜成片';
  }
  if (index === 0) {
    return '开场吸睛抓停留';
  }
  if (index === total - 1) {
    return '信任收口与行动引导';
  }
  if (total === 3) {
    return '核心卖点与细节展示';
  }
  return `亮点展开 · 第 ${index + 1} 段`;
}

export function pickCameraHint(
  cameraFragments: readonly string[],
  index: number,
  variationSeed?: number,
): string {
  if (cameraFragments.length > 0) {
    const offset =
      variationSeed !== undefined
        ? (index + variationSeed) % cameraFragments.length
        : index % cameraFragments.length;
    return cameraFragments[offset] ?? DEFAULT_CAMERA_HINTS[0];
  }
  const fallbackIdx =
    variationSeed !== undefined
      ? (index + variationSeed) % DEFAULT_CAMERA_HINTS.length
      : index % DEFAULT_CAMERA_HINTS.length;
  return DEFAULT_CAMERA_HINTS[fallbackIdx] ?? DEFAULT_CAMERA_HINTS[0];
}

export function describeNormalizedRegion(box: AnnotationBox, index: number): string {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const horizontal = centerX < 0.34 ? '左侧' : centerX > 0.66 ? '右侧' : '水平居中';
  const vertical = centerY < 0.34 ? '顶部' : centerY > 0.66 ? '底部' : '垂直居中';
  const areaPercent = Math.max(1, Math.round(box.width * box.height * 100));
  const coords = `x=${box.x.toFixed(2)}, y=${box.y.toFixed(2)}, w=${box.width.toFixed(2)}, h=${box.height.toFixed(2)}`;
  const tag = box.label ? `（标注：${box.label}）` : '';
  return `框#${index + 1}：画面${vertical}${horizontal}区域${tag}，占比约 ${areaPercent}% [${coords}]`;
}
