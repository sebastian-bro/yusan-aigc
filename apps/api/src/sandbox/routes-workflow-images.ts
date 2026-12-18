// Sandbox Step 3 optional keyframe image generation, multi-box refine, and selection routes (0 quota).
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  GenerateImagesInputSchema,
  RefineImageInputSchema,
  type VisualSegment,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { requireSandboxAuth } from './auth-helpers.js';
import type { SandboxStore, SandboxWorkflow } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const ImageSelectParamsSchema = z.object({ id: z.string().min(1), imageId: z.string().min(1) });
const PRE_VIDEO_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY']);

const SEGMENT_ACCENTS = [
  ['#DC2626', '#2A0A0A'],
  ['#EA580C', '#1C1917'],
  ['#0F766E', '#0F172A'],
  ['#4F46E5', '#1E1B4B'],
] as const;

function resolveSegmentsForImages(wf: SandboxWorkflow): VisualSegment[] {
  if (wf.visualPlan && wf.visualPlan.segments.length > 0) {
    return wf.visualPlan.segments;
  }
  const text = wf.copyText?.trim() || wf.title;
  return [
    {
      segmentIndex: 1,
      title: '主画面',
      durationSec: wf.clipDurationSec,
      narration: text,
      visualPrompt: text,
      cameraHint: '平滑稳态运镜',
      imagePrompt: `${wf.title} 高清首帧定妆画面：${text.slice(0, 80)}`,
      boundAssetId: wf.sourceAssetIds[0] ?? null,
      selectedImageUrl: wf.coverUrl,
    },
  ];
}

function updateSegmentSelectedUrl(wf: SandboxWorkflow, segmentIndex: number, imageUrl: string): void {
  if (!wf.visualPlan) return;
  wf.visualPlan = {
    ...wf.visualPlan,
    segments: wf.visualPlan.segments.map((seg) =>
      seg.segmentIndex === segmentIndex ? { ...seg, selectedImageUrl: imageUrl } : seg,
    ),
  };
}

function handleGenerateImages(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(GenerateImagesInputSchema, request.body);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const segments = resolveSegmentsForImages(wf);
  const targetSegments = body.segmentIndexes?.length
    ? segments.filter((s) => body.segmentIndexes?.includes(s.segmentIndex))
    : segments;
  const nowIso = new Date().toISOString();
  for (const seg of targetSegments) {
    for (let k = 0; k < body.countPerSegment; k += 1) {
      const palette = SEGMENT_ACCENTS[(seg.segmentIndex + k) % SEGMENT_ACCENTS.length]!;
      const posterId = store.media.savePoster(
        user.id,
        `段${seg.segmentIndex}·${seg.title}`,
        seg.narration.slice(0, 24) || seg.visualPrompt.slice(0, 24),
        `首帧方案 #${k + 1}`,
        palette[0],
        palette[1],
      );
      const imageUrl = store.media.urlFor(posterId);
      const hasSelected = wf.generatedImages.some((g) => g.segmentIndex === seg.segmentIndex && g.selected);
      const selected = !hasSelected && k === 0;
      wf.generatedImages.push({
        id: `img_${crypto.randomUUID().slice(0, 8)}`,
        segmentIndex: seg.segmentIndex,
        imageUrl,
        prompt: seg.imagePrompt,
        selected,
        createdAt: nowIso,
      });
      if (selected) updateSegmentSelectedUrl(wf, seg.segmentIndex, imageUrl);
    }
  }
  if (PRE_VIDEO_STATUSES.has(wf.status)) wf.status = 'IMAGES_READY';
  wf.coverUrl = wf.generatedImages.find((g) => g.segmentIndex === 1 && g.selected)?.imageUrl ?? wf.coverUrl;
  wf.updatedAt = nowIso;
  return createSuccessResponse(wf);
}

function handleRefineImage(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(RefineImageInputSchema, request.body);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const seg = resolveSegmentsForImages(wf).find((s) => s.segmentIndex === body.segmentIndex);
  if (!seg) throw new AppError('JOB_NOT_FOUND');
  const allItems = store.menuGroups.flatMap((g) => g.items);
  const fixMenuItems = allItems.filter((i) => body.menuItemIds.includes(i.id));
  const compiled = compileAnnotationRefinePrompt({
    boxes: body.boxes, targetKind: 'IMAGE', fixMenuItems,
    instruction: body.instruction, originalSegment: seg, vlmTags: wf.vlmTags,
  });
  const posterId = store.media.savePoster(
    user.id,
    `段${body.segmentIndex}·局部精修图`,
    compiled.editDirective.slice(0, 28),
    '拉框改图完成',
    '#059669',
    '#06281e',
  );
  const nextUrl = store.media.urlFor(posterId);
  for (const img of wf.generatedImages) {
    if (img.segmentIndex === body.segmentIndex) img.selected = false;
  }
  const nowIso = new Date().toISOString();
  wf.generatedImages.push({
    id: `img_${crypto.randomUUID().slice(0, 8)}`,
    segmentIndex: body.segmentIndex,
    imageUrl: nextUrl,
    prompt: compiled.refinedVisualPrompt,
    selected: true,
    createdAt: nowIso,
  });
  updateSegmentSelectedUrl(wf, body.segmentIndex, nextUrl);
  if (body.segmentIndex === 1) wf.coverUrl = nextUrl;
  wf.updatedAt = nowIso;
  return createSuccessResponse(wf);
}

function handleSelectImage(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id, imageId } = parseBody(ImageSelectParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const target = wf.generatedImages.find((g) => g.id === imageId);
  if (!target) throw new AppError('ASSET_NOT_FOUND');
  for (const img of wf.generatedImages) {
    if (img.segmentIndex === target.segmentIndex) img.selected = img.id === imageId;
  }
  updateSegmentSelectedUrl(wf, target.segmentIndex, target.imageUrl);
  if (target.segmentIndex === 1) wf.coverUrl = target.imageUrl;
  wf.updatedAt = new Date().toISOString();
  return createSuccessResponse(wf);
}

export function registerSandboxWorkflowImageRoutes(
  app: FastifyInstance,
  store: SandboxStore,
): void {
  app.post('/api/v1/workflows/:id/images', (req) => handleGenerateImages(store, req));
  app.post('/api/v1/workflows/:id/images/refine', (req) => handleRefineImage(store, req));
  app.patch('/api/v1/workflows/:id/images/:imageId/select', (req) => handleSelectImage(store, req));
}
