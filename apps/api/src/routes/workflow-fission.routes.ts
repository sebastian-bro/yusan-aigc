// Viral fission workflow route preserving source menu items, voice profile, and subtitle config.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  calculateFissionVideoCost,
  createSuccessResponse,
  SubtitleConfigSchema,
  ViralFissionInputSchema,
  type MenuItem,
  type SubtitleConfig,
  type ViralFissionInput,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapMenuItemDto, mapWorkflowSummary } from '../lib/mappers-workflow.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { buildViralFissionPayload } from './workflow-payloads.js';
import {
  buildQueueContext,
  enqueueWithRefundGuard,
  extractPlanSegments,
  orderAssetsByIds,
  resolveAspectRatio,
  resolveStructureMode,
} from './workflow-queue-builder.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const StringArraySchema = z.array(z.string());

interface FissionDependencies {
  assetIds: string[];
  menuIds: string[];
  menuItems: MenuItem[];
  assets: Awaited<ReturnType<AppServices['prisma']['mediaAsset']['findMany']>>;
  templateRow: Awaited<ReturnType<AppServices['prisma']['videoTemplate']['findUnique']>>;
  voiceId?: string;
  subtitleConfig: SubtitleConfig | null;
}

async function loadFissionDependencies(
  services: AppServices,
  userId: string,
  source: NonNullable<Awaited<ReturnType<AppServices['prisma']['workflow']['findFirst']>>>,
): Promise<FissionDependencies> {
  const parsedAssets = StringArraySchema.safeParse(source.sourceAssetIds);
  const parsedMenus = StringArraySchema.safeParse(source.selectedMenuItemIds);
  const assetIds = parsedAssets.success ? parsedAssets.data : [];
  const menuIds = parsedMenus.success ? parsedMenus.data : [];
  const [assets, menuRows, templateRow, voice] = await Promise.all([
    assetIds.length > 0
      ? services.prisma.mediaAsset.findMany({ where: { id: { in: assetIds }, userId } })
      : Promise.resolve([]),
    menuIds.length > 0
      ? services.prisma.menuItem.findMany({ where: { id: { in: menuIds }, enabled: true } })
      : Promise.resolve([]),
    source.templateId
      ? services.prisma.videoTemplate.findUnique({ where: { id: source.templateId } })
      : Promise.resolve(null),
    source.voiceProfileId
      ? services.prisma.userVoiceProfile.findFirst({
          where: { id: source.voiceProfileId, userId },
          select: { providerVoiceId: true },
        })
      : Promise.resolve(null),
  ]);
  const parsedSub = SubtitleConfigSchema.safeParse(source.subtitleConfig);
  return {
    assetIds,
    menuIds,
    menuItems: menuRows.map(mapMenuItemDto),
    assets: orderAssetsByIds(assets, assetIds),
    templateRow,
    voiceId: voice?.providerVoiceId,
    subtitleConfig: parsedSub.success ? parsedSub.data : null,
  };
}

function buildFissionChildData(
  userId: string,
  source: NonNullable<Awaited<ReturnType<AppServices['prisma']['workflow']['findFirst']>>>,
  deps: FissionDependencies,
  variantIndex: number,
  childKey: string,
  perVariantCost: number,
) {
  return {
    userId,
    title: `${source.title} · 裂变版 #${variantIndex}`,
    status: 'QUEUED',
    templateId: source.templateId,
    parentWorkflowId: source.id,
    structureMode: source.structureMode,
    aspectRatio: source.aspectRatio,
    clipDurationSec: source.clipDurationSec,
    targetDurationSec: source.targetDurationSec,
    copyText: source.copyText,
    copyHook: source.copyHook,
    voiceProfileId: source.voiceProfileId,
    subtitleConfig: toNullableInputJson(deps.subtitleConfig),
    videoCostCount: perVariantCost,
    businessName: source.businessName,
    productHighlights: source.productHighlights,
    promoHook: source.promoHook,
    sourceAssetIds: toInputJson(deps.assetIds),
    selectedMenuItemIds: toInputJson(deps.menuIds),
    idempotencyKey: childKey,
  };
}

interface FissionVariantSpec {
  variantIndex: number;
  perVariantCost: number;
  segmentCount: number;
  onCreated: () => void;
}

async function createFissionVariant(
  services: AppServices,
  userId: string,
  source: NonNullable<Awaited<ReturnType<AppServices['prisma']['workflow']['findFirst']>>>,
  body: ViralFissionInput,
  deps: FissionDependencies,
  spec: FissionVariantSpec,
) {
  const childKey = `${body.idempotencyKey}:v${spec.variantIndex}`;
  const ratio = resolveAspectRatio(source.aspectRatio);
  const structureMode = resolveStructureMode(source.structureMode);
  const child = await services.prisma.workflow.create({
    data: buildFissionChildData(
      userId,
      source,
      deps,
      spec.variantIndex,
      childKey,
      spec.perVariantCost,
    ),
  });
  spec.onCreated();
  const ctx = buildQueueContext({
    workflowId: child.id,
    userId,
    idempotencyKey: childKey,
    reservedVideos: spec.perVariantCost,
  });
  const payload = buildViralFissionPayload({
    ctx, sourceWorkflowId: source.id, variantIndex: spec.variantIndex, variantCount: 1,
    variantWorkflowIds: [child.id],
    varyHook: body.varyHook, varyCamera: body.varyCamera, varyStyle: body.varyStyle, varyVoiceover: body.varyVoiceover,
    structureMode, aspectRatio: ratio, clipDurationSec: source.clipDurationSec,
    segmentCount: spec.segmentCount,
    assets: deps.assets, templateRow: deps.templateRow,
    fallbackTemplate: { id: source.templateId ?? source.id, title: source.title, suggestedStructureMode: structureMode },
    menuItems: deps.menuItems, copyText: source.copyText ?? undefined,
    businessName: source.businessName ?? undefined, productHighlights: source.productHighlights ?? undefined,
    promoHook: source.promoHook ?? undefined, voiceId: deps.voiceId, subtitleConfig: deps.subtitleConfig,
  });
  await enqueueWithRefundGuard(services, payload, spec.perVariantCost);
  return mapWorkflowSummary(child);
}

async function refundUncreatedFissionQuota(
  services: AppServices,
  userId: string,
  workflowId: string,
  idempotencyKey: string,
  uncreatedVideos: number,
): Promise<void> {
  if (uncreatedVideos <= 0) return;
  await services.quota
    .refundVideos({
      userId,
      workflowId,
      idempotencyKey: `refund:fission:${idempotencyKey}:uncreated`,
      count: uncreatedVideos,
      reason: '裂变任务创建失败自动退还剩余预扣视频次数',
    })
    .catch(() => undefined);
}

async function ensureVideoChannelEnabled(services: AppServices): Promise<void> {
  if (services.env?.AI_HUB_MOCK_MODE) return;
  if (!services.prisma.aiChannel?.count) return;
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

async function executeFissionVariants(
  services: AppServices,
  userId: string,
  source: NonNullable<Awaited<ReturnType<AppServices['prisma']['workflow']['findFirst']>>>,
  body: ViralFissionInput,
  deps: FissionDependencies,
  perVariantCost: number,
  sourceSegmentCount: number,
) {
  let createdCount = 0;
  try {
    const children = [];
    for (let i = 1; i <= body.count; i += 1) {
      const child = await createFissionVariant(services, userId, source, body, deps, {
        variantIndex: i,
        perVariantCost,
        segmentCount: sourceSegmentCount,
        onCreated: () => { createdCount += 1; },
      });
      children.push(child);
    }
    return children;
  } catch (err) {
    await refundUncreatedFissionQuota(
      services,
      userId,
      source.id,
      body.idempotencyKey,
      (body.count - createdCount) * perVariantCost,
    );
    throw err;
  }
}

async function handleViralFission(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(ViralFissionInputSchema, request.body);
  await ensureVideoChannelEnabled(services);
  const source = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!source) throw new AppError('WORKFLOW_NOT_FOUND');
  const deps = await loadFissionDependencies(services, user.id, source);
  const structureMode = resolveStructureMode(source.structureMode);
  const sourceSegmentCount = Math.max(1, extractPlanSegments(source.visualPlan, source.shots).length);
  const { perVariantCost, totalCost } = calculateFissionVideoCost({
    structureMode,
    segmentCount: sourceSegmentCount,
    variantCount: body.count,
    templateBaseCost: deps.templateRow?.videoCostCount,
  });
  await services.quota.reserveVideos({
    userId: user.id,
    workflowId: source.id,
    idempotencyKey: `fission:${body.idempotencyKey}`,
    count: totalCost,
    reason: `同款裂变 ×${body.count}（共 ${totalCost} 次）：${source.title}`,
  });
  const children = await executeFissionVariants(
    services,
    user.id,
    source,
    body,
    deps,
    perVariantCost,
    sourceSegmentCount,
  );
  return reply.status(201).send(createSuccessResponse(children));
}

export function registerWorkflowFissionRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/:id/fission', (req, rep) => handleViralFission(services, req, rep));
}
