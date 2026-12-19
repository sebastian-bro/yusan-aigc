// Copy-first drafting and dynamic SINGLE_CLIP / MULTI_SEGMENT VisualPlan compilation stage.
import type { AiHubRouter } from '@yusan/ai-hub';
import {
  TrafficPackSchema,
  VisualPlanSchema,
  compileCopyDraft,
  compileVisualPlanFromCopy,
  type AspectRatio,
  type MenuItem,
  type TrafficPack,
  type VideoStructureMode,
  type VisualPlan,
  type VisualSegment,
  type VlmImageTags,
} from '@yusan/shared';
import type { CompilableTemplateInput, JobExecutionContext } from '../contracts.js';
import { isAuxiliaryChannelUnavailable } from './error-mapper.js';
import { buildRoutingContext, type WorkflowStateStore } from './types.js';

export interface ScriptStageInput {
  context: JobExecutionContext;
  template: CompilableTemplateInput;
  menuItems: readonly MenuItem[];
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  segmentCount?: number;
  copyText?: string;
  userIdea?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  instruction?: string;
  sourceAssetIds?: readonly string[];
  vlmTags?: VlmImageTags | null;
  variationSeed?: number;
  confirmedSegments?: readonly VisualSegment[];
  existingTrafficPack?: TrafficPack;
  router: AiHubRouter;
  stateStore: WorkflowStateStore;
  signal?: AbortSignal;
}

export interface ScriptStageResult {
  copyText: string;
  visualPlan: VisualPlan;
  trafficPack: TrafficPack;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function parseJsonObject(content: string, parsed?: Record<string, unknown>): Record<string, unknown> {
  if (parsed && typeof parsed === 'object') {
    return parsed;
  }
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return {};
  }
  try {
    const raw: unknown = JSON.parse(content.slice(start, end + 1));
    return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function mergeSegmentWithLlm(base: VisualSegment, rawSeg: unknown): VisualSegment {
  if (typeof rawSeg !== 'object' || rawSeg === null) {
    return base;
  }
  const rec = rawSeg as Record<string, unknown>;
  const visual = asString(rec.visualPrompt) ?? asString(rec.visual);
  const camera = asString(rec.cameraHint) ?? asString(rec.camera);
  const narration = asString(rec.narration) ?? asString(rec.voiceover);
  const image = asString(rec.imagePrompt);
  return {
    ...base,
    title: asString(rec.title) ?? base.title,
    narration: (narration ?? base.narration).slice(0, 780),
    visualPrompt: visual ? `${visual}。${base.visualPrompt}`.slice(0, 1480) : base.visualPrompt,
    cameraHint: (camera ?? base.cameraHint).slice(0, 220),
    imagePrompt: (image ?? base.imagePrompt).slice(0, 1480),
  };
}

function mergeTrafficPack(json: Record<string, unknown>, fallback: TrafficPack): TrafficPack {
  const rawPack =
    typeof json.trafficPack === 'object' && json.trafficPack !== null
      ? (json.trafficPack as Record<string, unknown>)
      : json;
  const titles = asStringList(rawPack.viralTitles);
  const mergedTitles = [...titles, ...fallback.viralTitles].slice(0, 3);
  const tags = asStringList(rawPack.cityHashtags);
  const cityHashtags = tags.length > 0 ? tags.slice(0, 10) : fallback.cityHashtags;
  const pinnedCommentHook = asString(rawPack.pinnedCommentHook) ?? fallback.pinnedCommentHook;
  return TrafficPackSchema.parse({ viralTitles: mergedTitles, cityHashtags, pinnedCommentHook });
}

function mergeVisualPlan(basePlan: VisualPlan, json: Record<string, unknown>): VisualPlan {
  const rawList = Array.isArray(json.segments)
    ? json.segments
    : Array.isArray(json.shots)
      ? json.shots
      : [];
  const mergedSegments = basePlan.segments.map((seg, idx) => mergeSegmentWithLlm(seg, rawList[idx]));
  const totalDurationSec = mergedSegments.reduce((sum, seg) => sum + seg.durationSec, 0);
  return VisualPlanSchema.parse({
    ...basePlan,
    totalDurationSec,
    summary: asString(json.summary) ?? basePlan.summary,
    segments: mergedSegments,
  });
}

function buildPlanUserPrompt(directorPrompt: string, plan: VisualPlan): string {
  const modeHint =
    plan.structureMode === 'SINGLE_CLIP'
      ? `单条一镜直出（1 段，${plan.clipDurationSec}s）`
      : `动态多段拼接（共 ${plan.segments.length} 段，每段 ${plan.clipDurationSec}s）`;
  return [
    directorPrompt,
    `请基于以上规范输出 JSON：模式为「${modeHint}」，包含 summary、segments（每项含 title/narration/visualPrompt/cameraHint/imagePrompt）及 trafficPack（3 条 viralTitles、cityHashtags、pinnedCommentHook）。`,
  ].join('\n\n');
}

function compileBaseDraftAndPlan(input: ScriptStageInput) {
  const draft = compileCopyDraft({
    template: input.template,
    menuItems: input.menuItems,
    userIdea: input.userIdea,
    businessName: input.businessName,
    productHighlights: input.productHighlights,
    promoHook: input.promoHook,
    vlmTags: input.vlmTags,
    variationSeed: input.variationSeed,
  });
  const resolvedCopy = input.copyText?.trim() || draft.copyText;
  const bundle = compileVisualPlanFromCopy({
    copyText: resolvedCopy,
    structureMode: input.structureMode,
    aspectRatio: input.aspectRatio,
    clipDurationSec: input.clipDurationSec,
    segmentCount: input.segmentCount,
    template: input.template,
    menuItems: input.menuItems,
    businessName: input.businessName,
    productHighlights: input.productHighlights,
    promoHook: input.promoHook,
    vlmTags: input.vlmTags,
    sourceAssetIds: input.sourceAssetIds,
    instruction: input.instruction,
    variationSeed: input.variationSeed,
  });
  return { draft, resolvedCopy, bundle };
}

async function refinePlanWithLlm(
  input: ScriptStageInput,
  resolvedCopy: string,
  draftTraffic: TrafficPack,
  bundle: ReturnType<typeof compileVisualPlanFromCopy>,
): Promise<ScriptStageResult> {
  const userPrompt = buildPlanUserPrompt(bundle.directorPrompt, bundle.visualPlan);
  try {
    const completed = await input.router.completeText(buildRoutingContext({ signal: input.signal }), {
      messages: [
        { role: 'system', content: bundle.systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      responseFormat: 'json',
      temperature: 0.7,
    });
    const json = parseJsonObject(completed.data.content, completed.data.parsedJson);
    const visualPlan = mergeVisualPlan(bundle.visualPlan, json);
    const trafficPack = input.existingTrafficPack ?? mergeTrafficPack(json, draftTraffic);
    await input.stateStore.recordJob({
      workflowId: input.context.workflowId,
      segmentIndex: null,
      kind: 'LLM',
      status: 'COMPLETED',
      progress: 100,
      channelId: completed.channelId,
      modelUsed: completed.model,
      promptFinal: userPrompt,
      durationMs: completed.latencyMs,
    });
    await input.stateStore.saveVisualPlan(input.context.workflowId, resolvedCopy, visualPlan, trafficPack);
    return { copyText: resolvedCopy, visualPlan, trafficPack };
  } catch (error) {
    if (!isAuxiliaryChannelUnavailable(error)) {
      throw error;
    }
    const trafficPack = input.existingTrafficPack ?? draftTraffic;
    await input.stateStore.saveVisualPlan(input.context.workflowId, resolvedCopy, bundle.visualPlan, trafficPack);
    return { copyText: resolvedCopy, visualPlan: bundle.visualPlan, trafficPack };
  }
}

export async function runScriptStage(input: ScriptStageInput): Promise<ScriptStageResult> {
  const { draft, resolvedCopy, bundle } = compileBaseDraftAndPlan(input);
  if (input.confirmedSegments && input.confirmedSegments.length > 0) {
    const normalizedSegments =
      input.structureMode === 'SINGLE_CLIP'
        ? [{ ...input.confirmedSegments[0]!, segmentIndex: 1 }]
        : [...input.confirmedSegments];
    const totalDurationSec = normalizedSegments.reduce((sum, seg) => sum + seg.durationSec, 0);
    const visualPlan = VisualPlanSchema.parse({
      ...bundle.visualPlan,
      totalDurationSec,
      segments: normalizedSegments,
    });
    const trafficPack = input.existingTrafficPack ?? draft.trafficPack;
    await input.stateStore.saveVisualPlan(input.context.workflowId, resolvedCopy, visualPlan, trafficPack);
    return { copyText: resolvedCopy, visualPlan, trafficPack };
  }
  return refinePlanWithLlm(input, resolvedCopy, draft.trafficPack, bundle);
}
