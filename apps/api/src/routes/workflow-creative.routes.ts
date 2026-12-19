// Step 1 (Copy-First generate/polish/save) and Step 2 (Dynamic VisualPlan compile/polish) routes (0 quota).
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  BuildVisualPlanInputSchema,
  compileCopyDraft,
  compileVisualPlanFromCopy,
  createSuccessResponse,
  GenerateCopyInputSchema,
  SaveCopyInputSchema,
  summarizeVideoModelCapabilities,
  VlmImageTagsSchema,
  type CompilableTemplate,
  type GenerateCopyInput,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapChannelDto } from '../lib/mappers-user.js';
import {
  mapMenuItemDto,
  mapVideoTemplateDto,
  mapWorkflowDetail,
} from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { polishExistingVisualSegments } from '../services/creative.service.js';
import { validateSegmentsMediaAndAssets } from './workflow-images-helpers.js';
import {
  buildWorkflowShotsFromSegments,
  orderAssetsByIds,
} from './workflow-queue-builder.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const StringArraySchema = z.array(z.string());
const DRAFT_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY', 'IMAGES_READY']);

const FALLBACK_TEMPLATE: CompilableTemplate = {
  id: 'tpl_free_fallback',
  slug: 'free-creation',
  name: '自由创意全能编排',
  category: 'FREE_CREATE',
  tagline: '不限行业题材自由创作',
  styleGuideSummary: '忠实用户文案创意与实拍画面质感',
  suggestedStructureMode: 'SINGLE_CLIP',
  shortRule: '紧扣用户文案输出高质量商业短视频画面。',
  fullSkillMd: '# 自由创意全能编排规范\n严格贴合用户文案与素材自由生成。',
};

async function loadAssets(services: AppServices, userId: string, rawIds: unknown) {
  const parsed = StringArraySchema.safeParse(rawIds);
  if (!parsed.success || parsed.data.length === 0) return [];
  const rows = await services.prisma.mediaAsset.findMany({ where: { id: { in: parsed.data }, userId } });
  return orderAssetsByIds(rows, parsed.data);
}

async function resolveDefaultVideoSpec(services: AppServices) {
  const rows = await services.prisma.aiChannel.findMany({
    where: { capability: 'VIDEO', enabled: true },
    orderBy: { weight: 'desc' },
  });
  return summarizeVideoModelCapabilities(rows.map(mapChannelDto));
}

async function prepareCopyDraft(services: AppServices, userId: string, body: GenerateCopyInput) {
  const templateRow = await services.prisma.videoTemplate.findUnique({ where: { id: body.templateId } });
  if (!templateRow || !templateRow.enabled) throw new AppError('TEMPLATE_NOT_FOUND');
  const [menuRows, assets] = await Promise.all([
    body.selectedMenuItemIds.length > 0
      ? services.prisma.menuItem.findMany({ where: { id: { in: body.selectedMenuItemIds }, enabled: true } })
      : Promise.resolve([]),
    body.sourceAssetIds.length > 0
      ? services.prisma.mediaAsset.findMany({ where: { id: { in: body.sourceAssetIds }, userId } })
      : Promise.resolve([]),
  ]);
  const orderedAssets = orderAssetsByIds(assets, body.sourceAssetIds);
  const tplDto = mapVideoTemplateDto(templateRow);
  const vlm = VlmImageTagsSchema.safeParse(orderedAssets[0]?.vlmTags);
  const compilerMode = body.mode === 'SAVE_DRAFT' ? 'GENERATE' : body.mode;
  const draft = compileCopyDraft({
    template: tplDto,
    menuItems: menuRows.map(mapMenuItemDto),
    userIdea: body.userIdea,
    businessName: body.businessName,
    productHighlights: body.productHighlights,
    promoHook: body.promoHook,
    vlmTags: vlm.success ? vlm.data : null,
    mode: compilerMode,
  });
  const enhanced =
    body.mode === 'SAVE_DRAFT'
      ? {
          copyText: body.userIdea?.trim() || draft.copyText,
          copyHook: draft.copyHook,
          trafficPack: draft.trafficPack,
        }
      : await services.creative.enhanceCopyDraft(draft, body.mode);
  const title = body.businessName ? `${body.businessName} · ${tplDto.name}` : tplDto.name;
  return { tplDto, assets: orderedAssets, enhanced, title, vlmTags: vlm.success ? vlm.data : null };
}

async function handleGenerateCopy(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  const { user } = await requireAuthenticatedUser(services, request);
  const body = parseBody(GenerateCopyInputSchema, request.body);
  const { tplDto, assets, enhanced, title, vlmTags } = await prepareCopyDraft(services, user.id, body);
  const existing = body.workflowId
    ? await services.prisma.workflow.findFirst({ where: { id: body.workflowId, userId: user.id } })
    : null;
  if (existing) {
    const updated = await services.prisma.workflow.update({
      where: { id: existing.id },
      data: {
        templateId: tplDto.id, title,
        status: DRAFT_STATUSES.has(existing.status) ? 'COPY_READY' : existing.status,
        progress: Math.max(existing.progress, 15),
        copyText: enhanced.copyText, copyHook: enhanced.copyHook,
        businessName: body.businessName ?? null, productHighlights: body.productHighlights ?? null,
        promoHook: body.promoHook ?? null,
        sourceAssetIds: toInputJson(body.sourceAssetIds),
        selectedMenuItemIds: toInputJson(body.selectedMenuItemIds),
        trafficPack: toInputJson(enhanced.trafficPack),
        ...(vlmTags ? { vlmTags: toInputJson(vlmTags) } : {}),
        coverUrl: existing.coverUrl ?? assets[0]?.publicUrl ?? null,
      },
      include: { jobs: true },
    });
    return reply.status(200).send(createSuccessResponse(mapWorkflowDetail(updated, assets)));
  }
  const caps = await resolveDefaultVideoSpec(services);
  const created = await services.prisma.workflow.create({
    data: {
      userId: user.id, templateId: tplDto.id, title, status: 'COPY_READY',
      structureMode: tplDto.suggestedStructureMode, aspectRatio: caps.defaultAspectRatio,
      clipDurationSec: caps.defaultDurationSec, targetDurationSec: caps.defaultDurationSec,
      progress: 15, copyText: enhanced.copyText, copyHook: enhanced.copyHook,
      businessName: body.businessName ?? null, productHighlights: body.productHighlights ?? null,
      promoHook: body.promoHook ?? null,
      sourceAssetIds: toInputJson(body.sourceAssetIds),
      selectedMenuItemIds: toInputJson(body.selectedMenuItemIds),
      ...(vlmTags ? { vlmTags: toInputJson(vlmTags) } : {}),
      trafficPack: toInputJson(enhanced.trafficPack),
      coverUrl: assets[0]?.publicUrl ?? null,
      idempotencyKey: `copy:${crypto.randomUUID()}`,
    },
    include: { jobs: true },
  });
  return reply.status(201).send(createSuccessResponse(mapWorkflowDetail(created, assets)));
}

async function handleSaveCopy(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(SaveCopyInputSchema, request.body);
  const existing = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!existing) throw new AppError('WORKFLOW_NOT_FOUND');
  const updated = await services.prisma.workflow.update({
    where: { id: existing.id },
    data: {
      copyText: body.copyText,
      ...(body.copyHook !== undefined ? { copyHook: body.copyHook } : {}),
      ...(body.trafficPack !== undefined ? { trafficPack: toInputJson(body.trafficPack) } : {}),
      ...(existing.status === 'DRAFT' ? { status: 'COPY_READY', progress: 15 } : {}),
    },
    include: { jobs: true },
  });
  const assets = await loadAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

async function computeVisualPlanForWorkflow(
  services: AppServices,
  wf: {
    templateId: string | null;
    selectedMenuItemIds: unknown;
    sourceAssetIds: unknown;
    vlmTags: unknown;
    businessName: string | null;
    productHighlights: string | null;
    promoHook: string | null;
  },
  body: z.infer<typeof BuildVisualPlanInputSchema>,
) {
  const menuIds = StringArraySchema.safeParse(wf.selectedMenuItemIds);
  const assetIds = StringArraySchema.safeParse(wf.sourceAssetIds);
  const [tplRow, menuRows] = await Promise.all([
    wf.templateId ? services.prisma.videoTemplate.findUnique({ where: { id: wf.templateId } }) : Promise.resolve(null),
    menuIds.success && menuIds.data.length > 0
      ? services.prisma.menuItem.findMany({ where: { id: { in: menuIds.data }, enabled: true } })
      : Promise.resolve([]),
  ]);
  const template: CompilableTemplate = tplRow ? mapVideoTemplateDto(tplRow) : FALLBACK_TEMPLATE;
  if (body.polishExistingSegments?.length) {
    return polishExistingVisualSegments({
      segments: body.polishExistingSegments, structureMode: body.structureMode,
      aspectRatio: body.aspectRatio, clipDurationSec: body.clipDurationSec,
      templateName: template.name, instruction: body.instruction,
    });
  }
  const vlm = VlmImageTagsSchema.safeParse(wf.vlmTags);
  return services.creative.enhanceVisualPlan(
    compileVisualPlanFromCopy({
      copyText: body.copyText, structureMode: body.structureMode,
      aspectRatio: body.aspectRatio, clipDurationSec: body.clipDurationSec,
      segmentCount: body.segmentCount, template, menuItems: menuRows.map(mapMenuItemDto),
      businessName: wf.businessName ?? undefined, productHighlights: wf.productHighlights ?? undefined,
      promoHook: wf.promoHook ?? undefined, vlmTags: vlm.success ? vlm.data : null,
      sourceAssetIds: assetIds.success ? assetIds.data : [], instruction: body.instruction,
    }),
  );
}

async function handleBuildVisualPlan(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(BuildVisualPlanInputSchema, request.body);
  const wf = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!wf) throw new AppError('WORKFLOW_NOT_FOUND');
  if (!DRAFT_STATUSES.has(wf.status)) {
    throw new AppError('WORKFLOW_INVALID_STATE', '仅支持对未提交生成的草稿作品调整画面规划。');
  }
  if (body.polishExistingSegments?.length) {
    await validateSegmentsMediaAndAssets(services, user.id, body.polishExistingSegments);
  }
  const assets = await loadAssets(services, user.id, body.sourceAssetIds ?? wf.sourceAssetIds);
  const ownedAssetIds = assets.map((a) => a.id);
  const wfWithAssets = { ...wf, sourceAssetIds: ownedAssetIds };
  const visualPlan = await computeVisualPlanForWorkflow(services, wfWithAssets, body);
  const updated = await services.prisma.workflow.update({
    where: { id: wf.id },
    data: {
      copyText: body.copyText,
      ...(body.sourceAssetIds !== undefined ? { sourceAssetIds: toInputJson(ownedAssetIds) } : {}),
      coverUrl: wf.coverUrl ?? assets[0]?.publicUrl ?? null,
      structureMode: visualPlan.structureMode,
      aspectRatio: visualPlan.aspectRatio,
      clipDurationSec: visualPlan.clipDurationSec,
      targetDurationSec: visualPlan.totalDurationSec,
      visualPlan: toInputJson(visualPlan),
      shots: toInputJson(buildWorkflowShotsFromSegments(visualPlan.segments)),
      status: 'VISUAL_READY',
      progress: Math.max(wf.progress, 30),
    },
    include: { jobs: true },
  });
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

export function registerWorkflowCreativeRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/copy', (req, rep) => handleGenerateCopy(services, req, rep));
  app.patch('/api/v1/workflows/:id/copy', (req) => handleSaveCopy(services, req));
  app.post('/api/v1/workflows/:id/visual-plan', (req) => handleBuildVisualPlan(services, req));
}
