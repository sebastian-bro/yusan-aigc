// Step 4 workflow actions: cancel with auto-refund, multi-box segment refine, reroll, and viral fission.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  RefineVideoShotInputSchema,
  RerollShotInputSchema,
  SubtitleConfigSchema,
  ViralFissionInputSchema,
  VlmImageTagsSchema,
  type SubtitleConfig,
  type ViralFissionInput,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import {
  mapMenuItemDto,
  mapWorkflowDetail,
  mapWorkflowSummary,
} from '../lib/mappers-workflow.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import {
  buildShotRefinePayload,
  buildShotRerollPayload,
  buildViralFissionPayload,
} from './workflow-payloads.js';
import {
  buildQueueContext,
  enqueueWithRefundGuard,
  extractExistingSegmentVideos,
  extractPlanSegments,
  resolveAspectRatio,
  resolveStructureMode,
} from './workflow-queue-builder.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const SegmentParamsSchema = z.object({
  id: z.string().min(1),
  segmentIndex: z.coerce.number().int().min(1).max(12),
});
const CANCELLABLE_STATUSES = new Set([
  'DRAFT',
  'COPY_READY',
  'VISUAL_READY',
  'IMAGES_READY',
  'QUEUED',
  'PROCESSING',
]);

async function resolveVoiceAndSubtitle(
  services: AppServices,
  userId: string,
  workflow: { voiceProfileId: string | null; subtitleConfig: unknown },
): Promise<{ voiceId?: string; subtitleConfig: SubtitleConfig | null }> {
  const voice = workflow.voiceProfileId
    ? await services.prisma.userVoiceProfile.findFirst({
        where: { id: workflow.voiceProfileId, userId },
        select: { providerVoiceId: true },
      })
    : null;
  const parsedSub = SubtitleConfigSchema.safeParse(workflow.subtitleConfig);
  return {
    voiceId: voice?.providerVoiceId,
    subtitleConfig: parsedSub.success ? parsedSub.data : null,
  };
}

async function loadWorkflowSegmentContext(
  services: AppServices,
  userId: string,
  id: string,
  segmentIndex: number,
) {
  const workflow = await services.prisma.workflow.findFirst({
    where: { id, userId },
    include: { jobs: true },
  });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const allSegments = extractPlanSegments(workflow.visualPlan, workflow.shots);
  const originalSegment = allSegments.find((s) => s.segmentIndex === segmentIndex);
  if (!originalSegment) throw new AppError('JOB_NOT_FOUND', '未找到需要操作的视频片段信息。');
  const assetIds = z.array(z.string()).safeParse(workflow.sourceAssetIds);
  const [assets, voiceSub] = await Promise.all([
    assetIds.success && assetIds.data.length > 0
      ? services.prisma.mediaAsset.findMany({ where: { id: { in: assetIds.data }, userId } })
      : Promise.resolve([]),
    resolveVoiceAndSubtitle(services, userId, workflow),
  ]);
  const referenceImageUrl =
    originalSegment.selectedImageUrl ?? assets.find((a) => a.kind === 'IMAGE')?.publicUrl;
  const existingSegmentVideos = extractExistingSegmentVideos(workflow.jobs, workflow.shots);
  return {
    workflow, assets, allSegments, originalSegment, referenceImageUrl, existingSegmentVideos,
    voiceId: voiceSub.voiceId, subtitleConfig: voiceSub.subtitleConfig,
  };
}

async function handleCancelWorkflow(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  if (!CANCELLABLE_STATUSES.has(workflow.status)) throw new AppError('WORKFLOW_INVALID_STATE');
  const refundable = Math.max(0, workflow.videoCostCount - workflow.refundedCount);
  if (refundable > 0 && (workflow.status === 'QUEUED' || workflow.status === 'PROCESSING')) {
    await services.quota.refundVideos({
      userId: user.id,
      workflowId: workflow.id,
      idempotencyKey: `cancel:${workflow.id}`,
      count: refundable,
      reason: `主动取消任务退还视频次数：${workflow.title}`,
    });
  }
  const updated = await services.prisma.workflow.update({
    where: { id: workflow.id },
    data: { status: 'CANCELLED', refundedCount: workflow.videoCostCount },
    include: { jobs: true },
  });
  const parsedIds = z.array(z.string()).safeParse(updated.sourceAssetIds);
  const assets =
    parsedIds.success && parsedIds.data.length > 0
      ? await services.prisma.mediaAsset.findMany({ where: { id: { in: parsedIds.data }, userId: user.id } })
      : [];
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function handleSegmentRefine(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id, segmentIndex } = parseBody(SegmentParamsSchema, request.params);
  const rawBody = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Record<string, unknown>;
  const body = parseBody(RefineVideoShotInputSchema, { ...rawBody, segmentIndex });
  const segCtx = await loadWorkflowSegmentContext(services, user.id, id, segmentIndex);
  const fixRows = body.menuItemIds.length > 0
    ? await services.prisma.menuItem.findMany({ where: { id: { in: body.menuItemIds }, enabled: true } })
    : [];
  const fixMenuItems = fixRows.map(mapMenuItemDto);
  const vlmParsed = VlmImageTagsSchema.safeParse(segCtx.workflow.vlmTags);
  const compiled = compileAnnotationRefinePrompt({
    boxes: body.boxes, targetKind: 'VIDEO', actionPreset: body.actionPreset,
    fixMenuItems, instruction: body.instruction, originalSegment: segCtx.originalSegment,
    vlmTags: vlmParsed.success ? vlmParsed.data : null,
  });
  await services.quota.reserveVideos({
    userId: user.id, workflowId: segCtx.workflow.id,
    idempotencyKey: `refine:${body.idempotencyKey}`, count: 1,
    reason: `片段 #${segmentIndex} 拉框局部微调`,
  });
  await services.prisma.generationJob.create({
    data: { workflowId: segCtx.workflow.id, segmentIndex, kind: 'VIDEO', promptFinal: compiled.refinedVisualPrompt, displayPrompt: compiled.editDirective, status: 'QUEUED' },
  });
  const updated = await services.prisma.workflow.update({
    where: { id: segCtx.workflow.id },
    data: { status: 'PROCESSING', progress: 25 },
    include: { jobs: true },
  });
  const ctx = buildQueueContext({ workflowId: segCtx.workflow.id, userId: user.id, idempotencyKey: body.idempotencyKey, reservedVideos: 1 });
  const payload = buildShotRefinePayload({
    ctx, segmentIndex, frameTimestampSec: body.frameTimestampSec, boxes: body.boxes,
    actionPreset: body.actionPreset, fixMenuItems, instruction: body.instruction,
    originalSegment: segCtx.originalSegment, allSegments: segCtx.allSegments,
    existingSegmentVideos: segCtx.existingSegmentVideos, referenceImageUrl: segCtx.referenceImageUrl,
    aspectRatio: resolveAspectRatio(segCtx.workflow.aspectRatio),
    voiceId: segCtx.voiceId, subtitleConfig: segCtx.subtitleConfig,
  });
  await enqueueWithRefundGuard(services, payload, 1);
  return createSuccessResponse(mapWorkflowDetail(updated, segCtx.assets));
}

async function handleSegmentReroll(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id, segmentIndex } = parseBody(SegmentParamsSchema, request.params);
  const rawBody = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Record<string, unknown>;
  const body = parseBody(RerollShotInputSchema, { ...rawBody, segmentIndex });
  const segCtx = await loadWorkflowSegmentContext(services, user.id, id, segmentIndex);
  await services.quota.reserveVideos({
    userId: user.id, workflowId: segCtx.workflow.id,
    idempotencyKey: `reroll:${body.idempotencyKey}`, count: 1,
    reason: `片段 #${segmentIndex} 重拍`,
  });
  await services.prisma.generationJob.create({
    data: {
      workflowId: segCtx.workflow.id, segmentIndex, kind: 'VIDEO',
      promptFinal: body.customPrompt ?? segCtx.originalSegment.visualPrompt,
      displayPrompt: body.customPrompt ?? `片段重拍 #${segmentIndex}`, status: 'QUEUED',
    },
  });
  const updated = await services.prisma.workflow.update({
    where: { id: segCtx.workflow.id },
    data: { status: 'PROCESSING', progress: 25 },
    include: { jobs: true },
  });
  const ctx = buildQueueContext({ workflowId: segCtx.workflow.id, userId: user.id, idempotencyKey: body.idempotencyKey, reservedVideos: 1 });
  const payload = buildShotRerollPayload({
    ctx, segmentIndex, segment: segCtx.originalSegment, allSegments: segCtx.allSegments,
    existingSegmentVideos: segCtx.existingSegmentVideos, referenceImageUrl: segCtx.referenceImageUrl,
    customPrompt: body.customPrompt, aspectRatio: resolveAspectRatio(segCtx.workflow.aspectRatio),
    voiceId: segCtx.voiceId, subtitleConfig: segCtx.subtitleConfig,
  });
  await enqueueWithRefundGuard(services, payload, 1);
  return createSuccessResponse(mapWorkflowDetail(updated, segCtx.assets));
}

async function createFissionVariant(
  services: AppServices,
  userId: string,
  source: NonNullable<Awaited<ReturnType<AppServices['prisma']['workflow']['findFirst']>>>,
  body: ViralFissionInput,
  deps: {
    assetIds: string[];
    assets: Awaited<ReturnType<AppServices['prisma']['mediaAsset']['findMany']>>;
    templateRow: Awaited<ReturnType<AppServices['prisma']['videoTemplate']['findUnique']>>;
    voiceId?: string;
    subtitleConfig: SubtitleConfig | null;
  },
  variantIndex: number,
) {
  const childKey = `${body.idempotencyKey}:v${variantIndex}`;
  const ratio = resolveAspectRatio(source.aspectRatio);
  const structureMode = resolveStructureMode(source.structureMode);
  const child = await services.prisma.workflow.create({
    data: {
      userId, title: `${source.title} · 裂变版 #${variantIndex}`, status: 'QUEUED',
      templateId: source.templateId, parentWorkflowId: source.id,
      structureMode: source.structureMode, aspectRatio: source.aspectRatio,
      clipDurationSec: source.clipDurationSec, targetDurationSec: source.targetDurationSec,
      copyText: source.copyText, copyHook: source.copyHook,
      voiceProfileId: source.voiceProfileId,
      subtitleConfig: toNullableInputJson(deps.subtitleConfig),
      videoCostCount: 1, businessName: source.businessName,
      productHighlights: source.productHighlights, promoHook: source.promoHook,
      sourceAssetIds: toInputJson(deps.assetIds), idempotencyKey: childKey,
    },
  });
  const ctx = buildQueueContext({ workflowId: child.id, userId, idempotencyKey: childKey, reservedVideos: 1 });
  const payload = buildViralFissionPayload({
    ctx, sourceWorkflowId: source.id, variantIndex, variantCount: 1, variantWorkflowIds: [child.id],
    varyHook: body.varyHook, varyCamera: body.varyCamera, varyStyle: body.varyStyle, varyVoiceover: body.varyVoiceover,
    structureMode, aspectRatio: ratio, clipDurationSec: source.clipDurationSec,
    assets: deps.assets, templateRow: deps.templateRow,
    fallbackTemplate: { id: source.templateId ?? source.id, title: source.title, suggestedStructureMode: structureMode },
    menuItems: [], copyText: source.copyText ?? undefined, businessName: source.businessName ?? undefined,
    productHighlights: source.productHighlights ?? undefined, promoHook: source.promoHook ?? undefined,
    voiceId: deps.voiceId, subtitleConfig: deps.subtitleConfig,
  });
  await enqueueWithRefundGuard(services, payload, 1);
  return mapWorkflowSummary(child);
}

async function handleViralFission(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(ViralFissionInputSchema, request.body);
  const source = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!source) throw new AppError('WORKFLOW_NOT_FOUND');
  await services.quota.reserveVideos({
    userId: user.id, workflowId: source.id,
    idempotencyKey: `fission:${body.idempotencyKey}`, count: body.count,
    reason: `同款裂变 ×${body.count}：${source.title}`,
  });
  const sourceIds = z.array(z.string()).safeParse(source.sourceAssetIds);
  const assetIds = sourceIds.success ? sourceIds.data : [];
  const [assets, templateRow, voiceSub] = await Promise.all([
    assetIds.length > 0 ? services.prisma.mediaAsset.findMany({ where: { id: { in: assetIds }, userId: user.id } }) : Promise.resolve([]),
    source.templateId ? services.prisma.videoTemplate.findUnique({ where: { id: source.templateId } }) : Promise.resolve(null),
    resolveVoiceAndSubtitle(services, user.id, source),
  ]);
  const children = [];
  for (let i = 1; i <= body.count; i += 1) {
    children.push(
      await createFissionVariant(
        services, user.id, source, body,
        { assetIds, assets, templateRow, voiceId: voiceSub.voiceId, subtitleConfig: voiceSub.subtitleConfig },
        i,
      ),
    );
  }
  return reply.status(201).send(createSuccessResponse(children));
}

export function registerWorkflowActionRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/:id/cancel', (req) => handleCancelWorkflow(services, req));
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/refine', (req) => handleSegmentRefine(services, req));
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/reroll', (req) => handleSegmentReroll(services, req));
  app.post('/api/v1/workflows/:id/fission', (req, rep) => handleViralFission(services, req, rep));
}
