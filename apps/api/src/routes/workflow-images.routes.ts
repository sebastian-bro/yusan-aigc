// Step 3 keyframe image generation, per-segment reference binding, multi-box refine, and selection routes (0 quota).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  BindSegmentImageInputSchema,
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  GeneratedImageOptionSchema,
  GenerateImagesInputSchema,
  RefineImageInputSchema,
  VlmImageTagsSchema,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapMenuItemDto, mapWorkflowDetail } from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { assertOwnedMediaUrl, resolveExternalReferenceImageUrl } from '../lib/storage-url.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import {
  appendSelectedSegmentImage,
  applySegmentImageBinding,
  buildFallbackSegment,
  ensureVisualPlan,
  generateSegmentCandidateImages,
  loadOrderedWorkflowAssets,
  syncGeneratedSelectionFlags,
  syncVisualPlanSelection,
  validateSegmentsMediaAndAssets,
} from './workflow-images-helpers.js';
import {
  buildWorkflowShotsFromSegments,
  extractPlanSegments,
  resolveAspectRatio,
} from './workflow-queue-builder.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const ImageSelectParamsSchema = z.object({ id: z.string().min(1), imageId: z.string().min(1) });
const GeneratedImageArraySchema = z.array(GeneratedImageOptionSchema);
const DRAFT_IMAGE_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY', 'IMAGES_READY']);
const PRE_VIDEO_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY']);

function assertDraftImageEditable(status: string): void {
  if (!DRAFT_IMAGE_STATUSES.has(status)) {
    throw new AppError('WORKFLOW_INVALID_STATE', '仅支持对未提交生成的草稿作品调整首帧图。');
  }
}

async function handleGenerateImages(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(GenerateImagesInputSchema, request.body);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  assertDraftImageEditable(workflow.status);
  if (body.segments?.length) {
    await validateSegmentsMediaAndAssets(services, user.id, body.segments);
  }
  const assets = await loadOrderedWorkflowAssets(services, user.id, body.sourceAssetIds ?? workflow.sourceAssetIds);
  const imageAssets = assets.filter((a) => a.kind === 'IMAGE');
  const initialPlan = ensureVisualPlan(workflow, body.segments, imageAssets[0]?.id ?? null, body.aspectRatio);
  const targetSegments = body.segmentIndexes?.length
    ? initialPlan.segments.filter((s) => body.segmentIndexes?.includes(s.segmentIndex))
    : initialPlan.segments;
  const existingParsed = GeneratedImageArraySchema.safeParse(workflow.generatedImages);
  const { nextPlan, nextImages } = await generateSegmentCandidateImages({
    services,
    userId: user.id,
    aspectRatio: body.aspectRatio,
    countPerSegment: body.countPerSegment,
    targetSegments,
    imageAssets,
    initialPlan,
    existingImages: existingParsed.success ? existingParsed.data : [],
  });
  const coverUrl =
    nextImages.find((g) => g.segmentIndex === 1 && g.selected)?.imageUrl ??
    nextPlan.segments[0]?.selectedImageUrl ??
    workflow.coverUrl ??
    imageAssets[0]?.publicUrl ??
    null;
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: {
      status: PRE_VIDEO_STATUSES.has(workflow.status) ? 'IMAGES_READY' : workflow.status,
      ...(body.sourceAssetIds !== undefined ? { sourceAssetIds: toInputJson(body.sourceAssetIds) } : {}),
      structureMode: nextPlan.structureMode,
      aspectRatio: nextPlan.aspectRatio,
      targetDurationSec: nextPlan.totalDurationSec,
      generatedImages: toInputJson(nextImages),
      visualPlan: toInputJson(nextPlan),
      shots: toInputJson(buildWorkflowShotsFromSegments(nextPlan.segments)),
      coverUrl,
    },
    include: { jobs: true },
  });
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function handleBindSegmentImage(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(BindSegmentImageInputSchema, request.body);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  assertDraftImageEditable(workflow.status);
  if (body.imageUrl !== null) assertOwnedMediaUrl(body.imageUrl, user.id, services.env);
  if (body.boundAssetId) {
    const owned = await services.prisma.mediaAsset.findFirst({
      where: { id: body.boundAssetId, userId: user.id },
      select: { id: true },
    });
    if (!owned) throw new AppError('FORBIDDEN', '引用素材不存在或不属于当前账号。');
  }
  if (body.segments?.length) {
    await validateSegmentsMediaAndAssets(services, user.id, body.segments);
  }
  const assets = await loadOrderedWorkflowAssets(services, user.id, workflow.sourceAssetIds);
  const basePlan = ensureVisualPlan(workflow, body.segments, assets.find((a) => a.kind === 'IMAGE')?.id ?? null);
  const nextPlan = applySegmentImageBinding(basePlan, body);
  if (!nextPlan) throw new AppError('JOB_NOT_FOUND', '未找到需要绑定参考图的分镜片段。');
  const nextImgs =
    body.role === 'FIRST_FRAME'
      ? syncGeneratedSelectionFlags(workflow.generatedImages, body.segmentIndex, body.imageUrl)
      : undefined;
  const coverUrl =
    body.role === 'FIRST_FRAME' && body.segmentIndex === 1
      ? (body.imageUrl ?? workflow.coverUrl)
      : workflow.coverUrl;
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: {
      structureMode: nextPlan.structureMode,
      aspectRatio: nextPlan.aspectRatio,
      targetDurationSec: nextPlan.totalDurationSec,
      visualPlan: toInputJson(nextPlan),
      shots: toInputJson(buildWorkflowShotsFromSegments(nextPlan.segments)),
      ...(nextImgs ? { generatedImages: toInputJson(nextImgs) } : {}),
      coverUrl,
      status: PRE_VIDEO_STATUSES.has(workflow.status) && body.imageUrl ? 'IMAGES_READY' : workflow.status,
    },
    include: { jobs: true },
  });
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function handleRefineImage(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(RefineImageInputSchema, request.body);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  assertDraftImageEditable(workflow.status);
  assertOwnedMediaUrl(body.sourceImageUrl, user.id, services.env);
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
    user.id,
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
  const assets = await loadOrderedWorkflowAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function handleSelectImage(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id, imageId } = parseBody(ImageSelectParamsSchema, request.params);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  assertDraftImageEditable(workflow.status);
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
  const assets = await loadOrderedWorkflowAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

export function registerWorkflowImageRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/:id/images', (req) => handleGenerateImages(services, req));
  app.patch('/api/v1/workflows/:id/images/bind', (req) => handleBindSegmentImage(services, req));
  app.post('/api/v1/workflows/:id/images/refine', (req) => handleRefineImage(services, req));
  app.patch('/api/v1/workflows/:id/images/:imageId/select', (req) => handleSelectImage(services, req));
}
