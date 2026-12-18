// Pure deterministic Copy-First draft compiler producing Chinese copy, hook, and trafficPack.
import type { MenuItem, VideoTemplate } from '../schemas/menu.js';
import type { TrafficPack, VlmImageTags } from '../schemas/workflow.js';
import {
  buildBusinessContextText,
  buildTrafficPack,
  buildVisualAnchor,
  extractCreationMenuTokens,
  groupCreationMenuByDimension,
  resolveBusinessContext,
  type CreationMenuDimension,
} from './compiler-helpers.js';

export type CompilableTemplate = Pick<
  VideoTemplate,
  | 'id'
  | 'slug'
  | 'name'
  | 'category'
  | 'tagline'
  | 'styleGuideSummary'
  | 'suggestedStructureMode'
  | 'shortRule'
  | 'fullSkillMd'
>;

export interface CompileCopyDraftInput {
  template: CompilableTemplate;
  menuItems: readonly MenuItem[];
  userIdea?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  vlmTags?: VlmImageTags | null;
  mode?: 'GENERATE' | 'POLISH' | 'REWRITE';
  variationSeed?: number;
}

export interface CompiledCopyDraft {
  systemPrompt: string;
  userPrompt: string;
  copyText: string;
  copyHook: string;
  trafficPack: TrafficPack;
  appliedDimensions: Record<CreationMenuDimension, string[]>;
}

function composeCopyParagraph(
  mode: 'GENERATE' | 'POLISH' | 'REWRITE',
  bizName: string,
  highlights: readonly string[],
  hookLine: string,
  promoHook: string,
  userIdea: string,
  styleGuide: string,
  vlmSubject?: string,
): string {
  const subject = bizName || vlmSubject || '招牌好物';
  const detail = highlights.length > 0 ? highlights.join('、') : styleGuide;
  const cta = promoHook || '想了解细节的直接看评论区置顶，现在安排更划算！';
  if (mode === 'POLISH' && userIdea) {
    const endPunct = /[。！？!?]$/.test(userIdea) ? '' : '。';
    return `${hookLine}！${userIdea}${endPunct}${cta}`;
  }
  if (mode === 'REWRITE') {
    const core = userIdea || `${subject}靠真材实料说话，${detail}一眼看得见`;
    return `别再踩坑了！${core}。今天实拍给你看真实细节，${cta}`;
  }
  const middle = userIdea
    ? `${userIdea}。实拍呈现${detail}`
    : `走进${subject}实拍现场，主打${detail}，细节和品质肉眼可见`;
  return `${hookLine}！${middle}。${cta}`;
}

export function compileCopyDraft(input: CompileCopyDraftInput): CompiledCopyDraft {
  const mode = input.mode ?? 'GENERATE';
  const grouped = groupCreationMenuByDimension(input.menuItems, input.template.slug);
  const biz = resolveBusinessContext(input.template.category, input);
  const tokens = extractCreationMenuTokens(grouped, biz.userIdea);
  const copyHook =
    biz.promoHook ||
    grouped.CONVERSION_HOOK[0]?.label ||
    grouped.STORY_HOOK[0]?.label ||
    input.vlmTags?.suggestedSellingPoints[0] ||
    input.template.tagline ||
    input.template.name;
  const copyText = composeCopyParagraph(
    mode,
    biz.name,
    biz.highlights,
    copyHook,
    biz.promoHook,
    biz.userIdea,
    input.template.styleGuideSummary,
    input.vlmTags?.subject,
  );
  const trafficPack = buildTrafficPack(biz, input.template.name, copyHook);
  const systemPrompt = [
    input.template.fullSkillMd.trim(),
    `核心规范：${input.template.shortRule}`,
    `创意方向：${input.template.styleGuideSummary}`,
  ].join('\n\n');
  const userPrompt = [
    `文案模式：${mode}`,
    `业务信息：${buildBusinessContextText(biz)}`,
    `点单风味：${tokens.fragments.join('；') || '自然口语高转化'}`,
    biz.userIdea ? `用户原始想法：${biz.userIdea}` : '',
    `视觉参考：${buildVisualAnchor(input.vlmTags)}`,
  ]
    .filter(Boolean)
    .join('\n');
  return {
    systemPrompt,
    userPrompt,
    copyText,
    copyHook,
    trafficPack,
    appliedDimensions: tokens.appliedDimensions,
  };
}
