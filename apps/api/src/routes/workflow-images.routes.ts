// Step 3 optional keyframe image generation, multi-box image refine, and selection routes (0 quota).
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  GeneratedImageOptionSchema,
  GenerateImagesInputSchema,
  RefineImageInputSchema,
  VisualPlanSchema,
  VlmImageTagsSchema,
  type GeneratedImageOption,
  type VisualPlan,
  type VisualSegment,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapMenuItemDto, mapWorkflowDetail } from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { resolveExternalReferenceImageUrl } from '../lib/storage-url.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { extractPlanSegments, resolveAspectRatio } from './workflow-queue-builder.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const ImageSelectParamsSchema = z.object({ id: z.string().min(1), imageId: z.string().min(1) });
const GeneratedImageArraySchema = z.array(GeneratedImageOptionSchema);
const PRE_VIDEO_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY']);

async function loadAssets(services: AppServices, userId: string, rawIds: unknown) {
  const parsed = z.array(z.string()).safeParse(rawIds);
  if (!parsed.success || parsed.data.length === 0) return [];
  return services.prisma.mediaAsset.findMany({ where: { id: { in: parsed.data }, userId } });
}

function syncVisualPlanSelection(rawPlan: unknown, segmentIndex: number, imageUrl: string): VisualPlan | null {
  const parsed = VisualPlanSchema.safeParse(rawPlan);
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    segments: parsed.data.segments.map((seg) =>
      seg.segmentIndex === segmentIndex ? { ...seg, selectedImageUrl: imageUrl } : seg,
    ),
  };
}

function buildFallbackSegment(workflow: { title: string; copyText: string | null; clipDurationSec: number }): VisualSegment {
  const text = workflow.copyText?.trim() || workflow.title;
  return {
    segmentIndex: 1,
    title: '主画面',
    durationSec: workflow.clipDurationSec,
    narration: text,
    visualPrompt: text,
    cameraHint: '平滑稳态运镜',
    imagePrompt: `${workflow.title} 高清首帧定妆画面：${text.slice(0, 80)}`,
    boundAssetId: null,
    selectedImageUrl: null,
  };
}

async function handleGenerateImages(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(GenerateImagesInputSchema, request.body);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const planSegments = extractPlanSegments(workflow.visualPlan, workflow.shots);
  const segments = planSegments.length > 0 ? planSegments : [buildFallbackSegment(workflow)];
  const targetSegments = body.segmentIndexes?.length
    ? segments.filter((s) => body.segmentIndexes?.includes(s.segmentIndex))
    : segments;
  const existingParsed = GeneratedImageArraySchema.safeParse(workflow.generatedImages);
  const existingImgs: GeneratedImageOption[] = existingParsed.success ? [...existingParsed.data] : [];
  const assets = await loadAssets(services, user.id, workflow.sourceAssetIds);
  const refUrl = await resolveExternalReferenceImageUrl(
    services.storage,
    assets.find((a) => a.kind === 'IMAGE')?.publicUrl,
    services.env,
  );
  const nowIso = new Date().toISOString();
  const parsedPlan = VisualPlanSchema.safeParse(workflow.visualPlan);
  let nextPlan: VisualPlan | null = parsedPlan.success ? parsedPlan.data : null;
  for (const seg of targetSegments) {
    for (let k = 0; k < body.countPerSegment; k += 1) {
      const imageUrl = await services.creative.generateKeyframeImage(user.id, seg.imagePrompt, body.aspectRatio, refUrl);
      const selected = !existingImgs.some((img) => img.segmentIndex === seg.segmentIndex && img.selected) && k === 0;
      existingImgs.push({
        id: `img_${crypto.randomUUID().slice(0, 8)}`, segmentIndex: seg.segmentIndex,
        imageUrl, prompt: seg.imagePrompt, selected, createdAt: nowIso,
      });
      if (selected && nextPlan) nextPlan = syncVisualPlanSelection(nextPlan, seg.segmentIndex, imageUrl);
    }
  }
  const coverUrl = existingImgs.find((g) => g.segmentIndex === 1 && g.selected)?.imageUrl ?? workflow.coverUrl;
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: {
      status: PRE_VIDEO_STATUSES.has(workflow.status) ? 'IMAGES_READY' : workflow.status,
      generatedImages: toInputJson(existingImgs),
      ...(nextPlan ? { visualPlan: toInputJson(nextPlan) } : {}),
      coverUrl,
    },
    include: { jobs: true },
  });
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

function appendSelectedSegmentImage(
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

async function handleRefineImage(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(RefineImageInputSchema, request.body);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const seg =
    extractPlanSegments(workflow.visualPlan, workflow.shots).find((s) => s.segmentIndex === body.segmentIndex) ??
    (body.segmentIndex === 1 ? buildFallbackSegment(workflow) : undefined);
  if (!seg) throw new AppError('JOB_NOT_FOUND');
  const fixRows = body.menuItemIds.length > 0
    ? await services.prisma.menuItem.findMany({ where: { id: { in: body.menuItemIds }, enabled: true } })
    : [];
  const vlm = VlmImageTagsSchema.safeParse(workflow.vlmTags);
  const compiled = compileAnnotationRefinePrompt({
    boxes: body.boxes, targetKind: 'IMAGE', fixMenuItems: fixRows.map(mapMenuItemDto),
    instruction: body.instruction, originalSegment: seg, vlmTags: vlm.success ? vlm.data : null,
  });
  const resolvedSourceUrl = await resolveExternalReferenceImageUrl(
    services.storage,
    body.sourceImageUrl,
    services.env,
  );
  const imageUrl = await services.creative.generateKeyframeImage(
    user.id, compiled.refinedVisualPrompt, resolveAspectRatio(workflow.aspectRatio), resolvedSourceUrl,
  );
  const nextImgs = appendSelectedSegmentImage(workflow.generatedImages, body.segmentIndex, imageUrl, compiled.refinedVisualPrompt);
  const nextPlan = syncVisualPlanSelection(workflow.visualPlan, body.segmentIndex, imageUrl);
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: {
      generatedImages: toInputJson(nextImgs),
      ...(nextPlan ? { visualPlan: toInputJson(nextPlan) } : {}),
      ...(body.segmentIndex === 1 ? { coverUrl: imageUrl } : {}),
    },
    include: { jobs: true },
  });
  const assets = await loadAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function handleSelectImage(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id, imageId } = parseBody(ImageSelectParamsSchema, request.params);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const parsed = GeneratedImageArraySchema.safeParse(workflow.generatedImages);
  const list = parsed.success ? parsed.data : [];
  const target = list.find((img) => img.id === imageId);
  if (!target) throw new AppError('ASSET_NOT_FOUND');
  const nextImgs = list.map((img) =>
    img.segmentIndex === target.segmentIndex ? { ...img, selected: img.id === imageId } : img,
  );
  const nextPlan = syncVisualPlanSelection(workflow.visualPlan, target.segmentIndex, target.imageUrl);
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: {
      generatedImages: toInputJson(nextImgs),
      ...(nextPlan ? { visualPlan: toInputJson(nextPlan) } : {}),
      ...(target.segmentIndex === 1 ? { coverUrl: target.imageUrl } : {}),
    },
    include: { jobs: true },
  });
  const assets = await loadAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

export function registerWorkflowImageRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/:id/images', (req) => handleGenerateImages(services, req));
  app.post('/api/v1/workflows/:id/images/refine', (req) => handleRefineImage(services, req));
  app.patch('/api/v1/workflows/:id/images/:imageId/select', (req) => handleSelectImage(services, req));
}
