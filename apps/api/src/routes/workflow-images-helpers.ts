// Helper functions for Step 3 keyframe plan hydration, per-segment image reference resolution, and binding.
import crypto from 'node:crypto';
import type { MediaAsset } from '@prisma/client';
import {
  GeneratedImageOptionSchema,
  VisualPlanSchema,
  type AspectRatio,
  type BindSegmentImageInput,
  type GeneratedImageOption,
  type VideoStructureMode,
  type VisualPlan,
  type VisualSegment,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { assertOwnedMediaUrl, resolveExternalReferenceImageUrl } from '../lib/storage-url.js';
import {
  extractPlanSegments,
  orderAssetsByIds,
  resolveAspectRatio,
  resolveStructureMode,
} from './workflow-queue-builder.js';

const GeneratedImageArraySchema = z.array(GeneratedImageOptionSchema);
const StringArraySchema = z.array(z.string());

export interface WorkflowPlanSnapshot {
  title: string;
  copyText: string | null;
  structureMode: string;
  aspectRatio: string;
  clipDurationSec: number;
  visualPlan: unknown;
  shots: unknown;
}

export async function loadOrderedWorkflowAssets(
  services: AppServices,
  userId: string,
  rawIds: unknown,
): Promise<MediaAsset[]> {
  const parsed = StringArraySchema.safeParse(rawIds);
  if (!parsed.success || parsed.data.length === 0) return [];
  const rows = await services.prisma.mediaAsset.findMany({
    where: { id: { in: parsed.data }, userId },
  });
  return orderAssetsByIds(rows, parsed.data);
}

export function buildFallbackSegment(
  workflow: { title: string; copyText: string | null; clipDurationSec: number },
  boundAssetId: string | null = null,
): VisualSegment {
  const text = workflow.copyText?.trim() || workflow.title;
  return {
    segmentIndex: 1,
    title: '主画面',
    durationSec: workflow.clipDurationSec,
    narration: text,
    visualPrompt: text,
    cameraHint: '平滑稳态运镜',
    imagePrompt: `${workflow.title} 高清首帧定妆画面：${text.slice(0, 80)}`,
    boundAssetId,
    selectedImageUrl: null,
    endImageUrl: null,
  };
}

export function ensureVisualPlan(
  workflow: WorkflowPlanSnapshot,
  overrideSegments?: readonly VisualSegment[],
  fallbackBoundAssetId: string | null = null,
  overrideAspectRatio?: AspectRatio,
): VisualPlan {
  const parsed = VisualPlanSchema.safeParse(workflow.visualPlan);
  const existingSegments = extractPlanSegments(workflow.visualPlan, workflow.shots);
  const segments: VisualSegment[] = overrideSegments?.length
    ? [...overrideSegments]
    : existingSegments.length > 0
      ? existingSegments
      : [buildFallbackSegment(workflow, fallbackBoundAssetId)];
  const structureMode: VideoStructureMode =
    segments.length > 1 ? 'MULTI_SEGMENT' : resolveStructureMode(workflow.structureMode);
  const aspectRatio = overrideAspectRatio ?? resolveAspectRatio(workflow.aspectRatio);
  const clipDurationSec = parsed.success ? parsed.data.clipDurationSec : workflow.clipDurationSec;
  const totalDurationSec = segments.reduce((sum, seg) => sum + seg.durationSec, 0);
  return {
    structureMode,
    aspectRatio,
    clipDurationSec,
    totalDurationSec,
    summary: parsed.success
      ? parsed.data.summary
      : `${workflow.title} · ${segments.length} 段（${aspectRatio} / ${totalDurationSec}s）`,
    segments,
  };
}

export function syncVisualPlanSelection(
  rawPlan: unknown,
  segmentIndex: number,
  imageUrl: string,
): VisualPlan | null {
  const parsed = VisualPlanSchema.safeParse(rawPlan);
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    segments: parsed.data.segments.map((seg) =>
      seg.segmentIndex === segmentIndex ? { ...seg, selectedImageUrl: imageUrl } : seg,
    ),
  };
}

export function applySegmentImageBinding(
  plan: VisualPlan,
  body: BindSegmentImageInput,
): VisualPlan | null {
  const exists = plan.segments.some((seg) => seg.segmentIndex === body.segmentIndex);
  if (!exists) return null;
  return {
    ...plan,
    segments: plan.segments.map((seg) => {
      if (seg.segmentIndex !== body.segmentIndex) return seg;
      if (body.role === 'LAST_FRAME') {
        return { ...seg, endImageUrl: body.imageUrl };
      }
      return {
        ...seg,
        selectedImageUrl: body.imageUrl,
        ...(body.boundAssetId !== undefined ? { boundAssetId: body.boundAssetId } : {}),
      };
    }),
  };
}

export function appendSelectedSegmentImage(
  rawImages: unknown,
  segmentIndex: number,
  imageUrl: string,
  prompt: string,
): GeneratedImageOption[] {
  const existingParsed = GeneratedImageArraySchema.safeParse(rawImages);
  const nextImgs: GeneratedImageOption[] = (existingParsed.success ? existingParsed.data : []).map((img) =>
    img.segmentIndex === segmentIndex ? { ...img, selected: false } : img,
  );
  nextImgs.push({
    id: `img_${crypto.randomUUID().slice(0, 8)}`,
    segmentIndex,
    imageUrl,
    prompt,
    selected: true,
    createdAt: new Date().toISOString(),
  });
  return nextImgs;
}

export function syncGeneratedSelectionFlags(
  rawImages: unknown,
  segmentIndex: number,
  imageUrl: string | null,
): GeneratedImageOption[] {
  const parsed = GeneratedImageArraySchema.safeParse(rawImages);
  if (!parsed.success) return [];
  return parsed.data.map((img) =>
    img.segmentIndex === segmentIndex ? { ...img, selected: imageUrl !== null && img.imageUrl === imageUrl } : img,
  );
}

export async function resolveSegmentReferenceImages(
  services: AppServices,
  userId: string,
  seg: VisualSegment,
  totalSegments: number,
  imageAssets: readonly MediaAsset[],
): Promise<string[]> {
  const primaryAsset =
    (seg.boundAssetId ? imageAssets.find((a) => a.id === seg.boundAssetId) : undefined) ??
    (imageAssets.length > 0 ? imageAssets[(seg.segmentIndex - 1) % imageAssets.length] : undefined);
  const rawList = [
    primaryAsset?.publicUrl,
    ...(totalSegments === 1 ? imageAssets.slice(0, 4).map((a) => a.publicUrl) : []),
    ...(seg.referenceImageUrls ?? []),
  ];
  const uniqueRaw: string[] = [];
  for (const item of rawList) {
    const trimmed = item?.trim();
    if (trimmed && !uniqueRaw.includes(trimmed)) uniqueRaw.push(trimmed);
  }
  const resolved: string[] = [];
  for (const url of uniqueRaw) {
    const out = await resolveExternalReferenceImageUrl(services.storage, url, services.env, userId);
    if (out && !resolved.includes(out)) resolved.push(out);
  }
  return resolved;
}

export async function validateSegmentsMediaAndAssets(
  services: AppServices,
  userId: string,
  segments: readonly VisualSegment[],
): Promise<void> {
  const assetIds = new Set<string>();
  for (const seg of segments) {
    if (seg.selectedImageUrl) assertOwnedMediaUrl(seg.selectedImageUrl, userId, services.env);
    if (seg.endImageUrl) assertOwnedMediaUrl(seg.endImageUrl, userId, services.env);
    for (const refUrl of seg.referenceImageUrls ?? []) {
      assertOwnedMediaUrl(refUrl, userId, services.env);
    }
    if (seg.boundAssetId) assetIds.add(seg.boundAssetId);
  }
  if (assetIds.size > 0) {
    const ids = Array.from(assetIds);
    const owned = await services.prisma.mediaAsset.findMany({
      where: { id: { in: ids }, userId },
      select: { id: true },
    });
    if (owned.length !== ids.length) {
      throw new AppError('FORBIDDEN', '引用素材不存在或不属于当前账号。');
    }
  }
}

export async function generateSegmentCandidateImages(params: {
  services: AppServices;
  userId: string;
  aspectRatio: AspectRatio;
  countPerSegment: number;
  targetSegments: readonly VisualSegment[];
  imageAssets: readonly MediaAsset[];
  initialPlan: VisualPlan;
  existingImages: readonly GeneratedImageOption[];
}): Promise<{ nextPlan: VisualPlan; nextImages: GeneratedImageOption[] }> {
  const nextImages = [...params.existingImages];
  let nextPlan = params.initialPlan;
  const nowIso = new Date().toISOString();
  for (const seg of params.targetSegments) {
    const resolvedRefs = await resolveSegmentReferenceImages(
      params.services,
      params.userId,
      seg,
      nextPlan.segments.length,
      params.imageAssets,
    );
    for (let k = 0; k < params.countPerSegment; k += 1) {
      const imageUrl = await params.services.creative.generateKeyframeImage(
        params.userId,
        seg.imagePrompt,
        params.aspectRatio,
        resolvedRefs[0],
        resolvedRefs,
      );
      const selected =
        !nextImages.some((img) => img.segmentIndex === seg.segmentIndex && img.selected) && k === 0;
      nextImages.push({
        id: `img_${crypto.randomUUID().slice(0, 8)}`,
        segmentIndex: seg.segmentIndex,
        imageUrl,
        prompt: seg.imagePrompt,
        selected,
        createdAt: nowIso,
      });
      if (selected) {
        nextPlan = syncVisualPlanSelection(nextPlan, seg.segmentIndex, imageUrl) ?? nextPlan;
      }
    }
  }
  return { nextPlan, nextImages };
}
