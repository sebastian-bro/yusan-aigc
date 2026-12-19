// Step 4 workflow actions: guarded multi-box segment refine, reroll, cancel, and viral fission registration.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  RefineVideoShotInputSchema,
  RerollShotInputSchema,
  runSerializedDbWrite,
  SubtitleConfigSchema,
  VlmImageTagsSchema,
  type SubtitleConfig,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapMenuItemDto, mapWorkflowDetail } from '../lib/mappers-workflow.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { registerWorkflowCancelRoutes } from './workflow-cancel.routes.js';
import { registerWorkflowFissionRoutes } from './workflow-fission.routes.js';
import { buildShotRefinePayload, buildShotRerollPayload } from './workflow-payloads.js';
import {
  buildQueueContext,
  enqueueWithRefundGuard,
  extractExistingSegmentVideos,
  extractPlanSegments,
  resolveAspectRatio,
} from './workflow-queue-builder.js';

const SegmentParamsSchema = z.object({
  id: z.string().min(1),
  segmentIndex: z.coerce.number().int().min(1).max(12),
});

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
  if (workflow.status !== 'COMPLETED') {
    throw new AppError('WORKFLOW_INVALID_STATE', '仅支持对已完成的成片执行单镜精修或重拍。');
  }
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

interface SegmentOpPersistParams {
  userId: string;
  workflowId: string;
  segmentIndex: number;
  opKey: string;
  promptFinal: string;
  displayPrompt: string;
}

async function persistSegmentOpWithRefund(services: AppServices, params: SegmentOpPersistParams) {
  try {
    return await runSerializedDbWrite(services.prisma, () =>
      services.prisma.$transaction(async (tx) => {
        const transitioned = await tx.workflow.updateMany({
          where: { id: params.workflowId, userId: params.userId, status: 'COMPLETED' },
          data: {
            status: 'PROCESSING',
            progress: 25,
            idempotencyKey: params.opKey,
            videoCostCount: { increment: 1 },
          },
        });
        if (transitioned.count === 0) {
          throw new AppError('WORKFLOW_INVALID_STATE', '当前作品正在处理或状态已变更，请刷新后再试。');
        }
        await tx.generationJob.create({
          data: {
            workflowId: params.workflowId,
            segmentIndex: params.segmentIndex,
            kind: 'VIDEO',
            promptFinal: params.promptFinal,
            displayPrompt: params.displayPrompt,
            status: 'QUEUED',
          },
        });
        const updated = await tx.workflow.findFirst({
          where: { id: params.workflowId, userId: params.userId },
          include: { jobs: true },
        });
        if (!updated) throw new AppError('WORKFLOW_NOT_FOUND');
        return updated;
      }),
    );
  } catch (err) {
    await services.quota
      .refundVideos({
        userId: params.userId, workflowId: params.workflowId,
        idempotencyKey: `refund:${params.opKey}`, count: 1, reason: '片段操作写入失败自动退还预扣视频次数',
      })
      .catch(() => undefined);
    throw err;
  }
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
  const opKey = `refine:${body.idempotencyKey}`;
  await services.quota.reserveVideos({
    userId: user.id, workflowId: segCtx.workflow.id,
    idempotencyKey: opKey, count: 1, reason: `片段 #${segmentIndex} 拉框局部微调`,
  });
  const updated = await persistSegmentOpWithRefund(services, {
    userId: user.id, workflowId: segCtx.workflow.id,
    segmentIndex, opKey, promptFinal: compiled.refinedVisualPrompt, displayPrompt: compiled.editDirective,
  });
  const ctx = buildQueueContext({ workflowId: segCtx.workflow.id, userId: user.id, idempotencyKey: opKey, reservedVideos: 1 });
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
  const opKey = `reroll:${body.idempotencyKey}`;
  await services.quota.reserveVideos({
    userId: user.id, workflowId: segCtx.workflow.id,
    idempotencyKey: opKey, count: 1, reason: `片段 #${segmentIndex} 重拍`,
  });
  const updated = await persistSegmentOpWithRefund(services, {
    userId: user.id, workflowId: segCtx.workflow.id,
    segmentIndex, opKey,
    promptFinal: body.customPrompt ?? segCtx.originalSegment.visualPrompt,
    displayPrompt: body.customPrompt ?? `片段重拍 #${segmentIndex}`,
  });
  const ctx = buildQueueContext({ workflowId: segCtx.workflow.id, userId: user.id, idempotencyKey: opKey, reservedVideos: 1 });
  const payload = buildShotRerollPayload({
    ctx, segmentIndex, segment: segCtx.originalSegment, allSegments: segCtx.allSegments,
    existingSegmentVideos: segCtx.existingSegmentVideos, referenceImageUrl: segCtx.referenceImageUrl,
    customPrompt: body.customPrompt, aspectRatio: resolveAspectRatio(segCtx.workflow.aspectRatio),
    voiceId: segCtx.voiceId, subtitleConfig: segCtx.subtitleConfig,
  });
  await enqueueWithRefundGuard(services, payload, 1);
  return createSuccessResponse(mapWorkflowDetail(updated, segCtx.assets));
}

export function registerWorkflowActionRoutes(app: FastifyInstance, services: AppServices): void {
  registerWorkflowCancelRoutes(app, services);
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/refine', (req) => handleSegmentRefine(services, req));
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/reroll', (req) => handleSegmentReroll(services, req));
  registerWorkflowFissionRoutes(app, services);
}
