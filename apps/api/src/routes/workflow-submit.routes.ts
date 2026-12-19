// Step 4 unified video generation route (from confirmed VisualPlan/images OR 1-click auto, batch 1..4).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  compileCopyDraft,
  compileVisualPlanFromCopy,
  createSuccessResponse,
  GenerateVideoInputSchema,
  VlmImageTagsSchema,
  type GenerateVideoInput,
  type VisualPlan,
  type VisualSegment,
} from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import {
  mapMenuItemDto,
  mapVideoTemplateDto,
  mapWorkflowDetail,
} from '../lib/mappers-workflow.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { buildVideoGeneratePayload } from './workflow-payloads.js';
import {
  buildQueueContext,
  buildWorkflowShotsFromSegments,
  enqueueWithRefundGuard,
} from './workflow-queue-builder.js';

function applySelectedSegmentImages(
  segments: readonly VisualSegment[],
  selectedMap?: Record<string, string>,
): VisualSegment[] {
  if (!selectedMap) return [...segments];
  return segments.map((seg) => {
    const picked = selectedMap[String(seg.segmentIndex)];
    return picked ? { ...seg, selectedImageUrl: picked } : seg;
  });
}

function compileResolvedPlan(
  body: GenerateVideoInput,
  tplDto: ReturnType<typeof mapVideoTemplateDto>,
  menuItems: ReturnType<typeof mapMenuItemDto>[],
  vlmTags: ReturnType<typeof VlmImageTagsSchema.safeParse>['data'],
) {
  const copyDraft = compileCopyDraft({
    template: tplDto, menuItems, userIdea: body.copyText || body.userIdea,
    businessName: body.businessName, productHighlights: body.productHighlights,
    promoHook: body.promoHook, vlmTags: vlmTags ?? null,
  });
  const copyText = body.copyText?.trim() || copyDraft.copyText;
  const compiledPlan = compileVisualPlanFromCopy({
    copyText, structureMode: body.structureMode, aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec, template: tplDto, menuItems,
    businessName: body.businessName, productHighlights: body.productHighlights,
    promoHook: body.promoHook, vlmTags: vlmTags ?? null, sourceAssetIds: body.sourceAssetIds,
  }).visualPlan;
  const rawSegments = body.confirmedSegments?.length ? body.confirmedSegments : compiledPlan.segments;
  const segments = applySelectedSegmentImages(rawSegments, body.selectedSegmentImageUrls);
  const visualPlan: VisualPlan = {
    ...compiledPlan, structureMode: body.structureMode, aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec,
    totalDurationSec: segments.reduce((sum, s) => sum + s.durationSec, 0),
    segments,
  };
  return { copyText, copyHook: copyDraft.copyHook, visualPlan, trafficPack: body.trafficPack ?? copyDraft.trafficPack };
}

async function resolveVideoInputs(services: AppServices, userId: string, body: GenerateVideoInput) {
  const templateRow = await services.prisma.videoTemplate.findUnique({ where: { id: body.templateId } });
  if (!templateRow || !templateRow.enabled) throw new AppError('TEMPLATE_NOT_FOUND');
  const [menuRows, assets, voiceProfile] = await Promise.all([
    body.selectedMenuItemIds.length > 0
      ? services.prisma.menuItem.findMany({ where: { id: { in: body.selectedMenuItemIds }, enabled: true } })
      : Promise.resolve([]),
    body.sourceAssetIds.length > 0
      ? services.prisma.mediaAsset.findMany({ where: { id: { in: body.sourceAssetIds }, userId } })
      : Promise.resolve([]),
    body.voiceProfileId
      ? services.prisma.userVoiceProfile.findFirst({ where: { id: body.voiceProfileId, userId } })
      : Promise.resolve(null),
  ]);
  if (body.voiceProfileId && !voiceProfile) throw new AppError('VOICE_NOT_FOUND');
  const menuItems = menuRows.map(mapMenuItemDto);
  const tplDto = mapVideoTemplateDto(templateRow);
  const vlm = VlmImageTagsSchema.safeParse(assets[0]?.vlmTags);
  const plan = compileResolvedPlan(body, tplDto, menuItems, vlm.success ? vlm.data : undefined);
  const baseTitle = body.businessName ? `${body.businessName} · ${tplDto.name}` : tplDto.name;
  return { templateRow, menuItems, assets, voiceProfile, ...plan, baseTitle };
}

function buildVideoWorkflowData(
  body: GenerateVideoInput,
  resolved: Awaited<ReturnType<typeof resolveVideoInputs>>,
  title: string,
  unitCost: number,
) {
  return {
    templateId: resolved.templateRow.id,
    title,
    status: 'QUEUED',
    structureMode: body.structureMode,
    aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec,
    targetDurationSec: resolved.visualPlan.totalDurationSec,
    progress: 5,
    copyText: resolved.copyText,
    copyHook: resolved.copyHook,
    businessName: body.businessName ?? null,
    productHighlights: body.productHighlights ?? null,
    promoHook: body.promoHook ?? body.endingCardText ?? null,
    sourceAssetIds: toInputJson(body.sourceAssetIds),
    selectedMenuItemIds: toInputJson(body.selectedMenuItemIds),
    voiceProfileId: resolved.voiceProfile?.id ?? null,
    subtitleConfig: toNullableInputJson(body.subtitleConfig ?? null),
    visualPlan: toInputJson(resolved.visualPlan),
    trafficPack: toInputJson(resolved.trafficPack),
    shots: toInputJson(buildWorkflowShotsFromSegments(resolved.visualPlan.segments)),
    videoCostCount: unitCost,
    refundedCount: 0,
    unseen: true,
    coverUrl: body.selectedSegmentImageUrls?.['1'] ?? resolved.assets[0]?.publicUrl ?? null,
  };
}

const DRAFT_REUSABLE_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY', 'IMAGES_READY']);

async function persistSubmittedWorkflow(
  services: AppServices,
  userId: string,
  body: GenerateVideoInput,
  resolved: Awaited<ReturnType<typeof resolveVideoInputs>>,
  title: string,
  unitCost: number,
  opKey: string,
  index: number,
) {
  try {
    const existing =
      index === 1 && body.workflowId
        ? await services.prisma.workflow.findFirst({ where: { id: body.workflowId, userId } })
        : null;
    const canReuse = existing !== null && DRAFT_REUSABLE_STATUSES.has(existing.status);
    const data = buildVideoWorkflowData(body, resolved, title, unitCost);
    return canReuse
      ? await services.prisma.workflow.update({
          where: { id: existing.id },
          data: { ...data, idempotencyKey: opKey },
          include: { jobs: true },
        })
      : await services.prisma.workflow.create({
          data: { userId, idempotencyKey: opKey, ...data },
          include: { jobs: true },
        });
  } catch (err) {
    await services.quota
      .refundVideos({
        userId,
        workflowId: null,
        idempotencyKey: `refund:${opKey}`,
        count: unitCost,
        reason: '提交写入失败自动退还预扣视频次数',
      })
      .catch(() => undefined);
    throw err;
  }
}

async function createAndEnqueueBatchItem(
  services: AppServices,
  userId: string,
  body: GenerateVideoInput,
  resolved: Awaited<ReturnType<typeof resolveVideoInputs>>,
  index: number,
) {
  const opKey = body.batchCount > 1 ? `${body.idempotencyKey}:b${index}` : body.idempotencyKey;
  const title = body.batchCount > 1 ? `${resolved.baseTitle} #${index}` : resolved.baseTitle;
  const unitCost = Math.max(1, resolved.templateRow.videoCostCount);
  await services.quota.reserveVideos({
    userId, workflowId: index === 1 ? body.workflowId ?? null : null,
    idempotencyKey: `video:${opKey}`, count: unitCost, reason: `提交视频生成：${title}`,
  });
  const workflow = await persistSubmittedWorkflow(services, userId, body, resolved, title, unitCost, opKey, index);
  const ctx = buildQueueContext({ workflowId: workflow.id, userId, idempotencyKey: opKey, reservedVideos: unitCost });
  const payload = buildVideoGeneratePayload({
    ctx, structureMode: body.structureMode, aspectRatio: body.aspectRatio, clipDurationSec: body.clipDurationSec,
    assets: resolved.assets, templateRow: resolved.templateRow,
    fallbackTemplate: { id: resolved.templateRow.id, title, suggestedStructureMode: body.structureMode },
    menuItems: resolved.menuItems, copyText: resolved.copyText, userIdea: body.userIdea,
    businessName: body.businessName, productHighlights: body.productHighlights, promoHook: body.promoHook,
    rescueBlurryPhotos: body.rescueBlurryPhotos, confirmedSegments: resolved.visualPlan.segments,
    selectedSegmentImageUrls: body.selectedSegmentImageUrls, trafficPack: resolved.trafficPack,
    enableAudio: body.enableAudio, enableSubtitle: body.enableSubtitle,
    voiceId: resolved.voiceProfile?.providerVoiceId, subtitleConfig: body.subtitleConfig ?? null,
    bgmUrl: body.bgmUrl ?? undefined, endingCardText: body.endingCardText ?? undefined,
    variationSeed: index > 1 ? index : undefined,
  });
  await enqueueWithRefundGuard(services, payload, unitCost);
  return mapWorkflowDetail(workflow, resolved.assets);
}

async function handleGenerateVideo(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const body = parseBody(GenerateVideoInputSchema, request.body);
  if (!services.env.AI_HUB_MOCK_MODE) {
    const enabledVideoChannels = await services.prisma.aiChannel.count({
      where: { capability: 'VIDEO', enabled: true },
    });
    if (enabledVideoChannels === 0) {
      throw new AppError(
        'CHANNEL_UNAVAILABLE',
        '当前尚未配置可用的 AI 视频生成渠道，请先在「管理后台 → API 模型配置」接入视频模型后重试。',
      );
    }
  }
  const resolved = await resolveVideoInputs(services, user.id, body);
  const items = [];
  for (let i = 1; i <= body.batchCount; i += 1) {
    items.push(await createAndEnqueueBatchItem(services, user.id, body, resolved, i));
  }
  return reply.status(201).send(createSuccessResponse(items));
}

export function registerWorkflowSubmitRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/video', (req, rep) => handleGenerateVideo(services, req, rep));
}
