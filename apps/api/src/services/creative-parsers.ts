// Pure VLM-to-VlmImageTags mapper and resilient LLM JSON VisualPlan response parser with safe fallback.
import type { VlmAnalyzeResult } from '@yusan/ai-hub';
import {
  VlmImageTagsSchema,
  type VisualPlan,
  type VisualSegment,
  type VlmImageTags,
} from '@yusan/shared';
import { z } from 'zod';

const optionalTrimmedString = (maxLen: number) =>
  z.preprocess(
    (val) => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed.slice(0, maxLen) : undefined;
    },
    z.string().max(maxLen).optional(),
  );

const LlmSegmentPatchSchema = z.object({
  segmentIndex: z.coerce.number().int().min(0).max(12).optional(),
  title: optionalTrimmedString(80),
  narration: optionalTrimmedString(800),
  visualPrompt: optionalTrimmedString(1500),
  cameraHint: optionalTrimmedString(240),
  imagePrompt: optionalTrimmedString(1500),
});

const LlmVisualPlanResponseSchema = z.union([
  z.object({
    summary: optionalTrimmedString(1200),
    segments: z.array(LlmSegmentPatchSchema).min(1).max(12),
  }),
  z.array(LlmSegmentPatchSchema).min(1).max(12),
]);

function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const objStart = trimmed.indexOf('{');
  const arrStart = trimmed.indexOf('[');
  const start =
    objStart >= 0 && arrStart >= 0 ? Math.min(objStart, arrStart) : Math.max(objStart, arrStart);
  if (start < 0) return trimmed;
  const closer = trimmed[start] === '[' ? ']' : '}';
  const end = trimmed.lastIndexOf(closer);
  return end > start ? trimmed.slice(start, end + 1) : trimmed;
}

export function parseEnhancedVisualPlanResponse(
  rawContent: string,
  basePlan: VisualPlan,
): VisualPlan {
  if (!rawContent.trim()) return basePlan;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripMarkdownFences(rawContent));
  } catch {
    return basePlan;
  }
  const validated = LlmVisualPlanResponseSchema.safeParse(parsedJson);
  if (!validated.success) return basePlan;
  const rawPatches = Array.isArray(validated.data) ? validated.data : validated.data.segments;
  const zeroIndexed = rawPatches.some((p) => p.segmentIndex === 0);
  const patches = rawPatches.map((p) => ({
    ...p,
    segmentIndex: p.segmentIndex !== undefined ? (zeroIndexed ? p.segmentIndex + 1 : p.segmentIndex) : undefined,
  }));
  const nextSummary = Array.isArray(validated.data) ? undefined : validated.data.summary;
  const byIndex = new Map(
    patches
      .filter((p): p is typeof p & { segmentIndex: number } => p.segmentIndex !== undefined)
      .map((p) => [p.segmentIndex, p]),
  );
  const mergedSegments: VisualSegment[] = basePlan.segments.map((seg, idx) => {
    const patch = byIndex.get(seg.segmentIndex) ?? patches[idx];
    if (!patch) return seg;
    return {
      ...seg,
      title: patch.title ?? seg.title,
      narration: patch.narration ?? seg.narration,
      visualPrompt: patch.visualPrompt ?? seg.visualPrompt,
      cameraHint: patch.cameraHint ?? seg.cameraHint,
      imagePrompt: patch.imagePrompt ?? seg.imagePrompt,
    };
  });
  return {
    ...basePlan,
    summary: nextSummary ?? basePlan.summary,
    segments: mergedSegments,
  };
}

export function mapVlmResultToImageTags(
  result: VlmAnalyzeResult,
  roleTag?: string,
): VlmImageTags | null {
  const subject = result.tags.subjects.join('、').trim() || roleTag?.trim() || '实拍主体';
  const candidate = {
    subject: subject.slice(0, 160),
    category: (result.tags.category || '实拍素材').slice(0, 80),
    colors: result.tags.colors.filter((c) => c.trim().length > 0).slice(0, 12),
    lighting: (result.tags.scene || '自然柔光').slice(0, 120),
    composition: (result.tags.composition || '主体居中特写').slice(0, 120),
    textures: result.tags.subjects.filter((s) => s.trim().length > 0).slice(0, 12),
    mood: (result.tags.mood || '真实有吸引力').slice(0, 80),
    suggestedSellingPoints: result.tags.sellingPoints
      .filter((p) => p.trim().length > 0)
      .slice(0, 8),
    qualityScore: 90,
    rawSummary: (result.summary || result.rawContent || '').slice(0, 600),
  };
  const parsed = VlmImageTagsSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
