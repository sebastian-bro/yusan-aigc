// Sandbox Step 1 (Copy-First generate/polish/save) and Step 2 (Dynamic VisualPlan) routes (0 quota).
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
  type CompilableTemplate,
  type VisualSegment,
  type WorkflowShot,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { polishExistingVisualSegments } from '../services/creative.service.js';
import { requireSandboxAuth } from './auth-helpers.js';
import type { SandboxStore, SandboxWorkflow } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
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

export function shotsFromSegments(segments: readonly VisualSegment[]): WorkflowShot[] {
  return segments.map((seg) => ({
    segmentIndex: seg.segmentIndex,
    title: seg.title,
    durationSec: seg.durationSec,
    narration: seg.narration,
    visualPrompt: seg.visualPrompt,
    cameraHint: seg.cameraHint,
    imagePrompt: seg.imagePrompt,
    status: 'QUEUED',
    videoUrl: null,
    coverUrl: seg.selectedImageUrl ?? null,
    audioUrl: null,
  }));
}

function updateExistingCopyWorkflow(
  existing: SandboxWorkflow,
  tplId: string,
  title: string,
  body: z.infer<typeof GenerateCopyInputSchema>,
  draft: ReturnType<typeof compileCopyDraft>,
  sourceAssets: SandboxWorkflow['sourceAssets'],
  nowIso: string,
): SandboxWorkflow {
  existing.templateId = tplId;
  existing.title = title;
  if (DRAFT_STATUSES.has(existing.status)) existing.status = 'COPY_READY';
  existing.progress = Math.max(existing.progress, 15);
  existing.copyText = draft.copyText;
  existing.copyHook = draft.copyHook;
  existing.businessName = body.businessName ?? null;
  existing.productHighlights = body.productHighlights ?? null;
  existing.promoHook = body.promoHook ?? null;
  existing.selectedMenuItemIds = body.selectedMenuItemIds;
  existing.sourceAssetIds = body.sourceAssetIds;
  existing.sourceAssets = sourceAssets;
  existing.vlmTags = sourceAssets[0]?.vlmTags ?? existing.vlmTags;
  existing.trafficPack = draft.trafficPack;
  existing.coverUrl = existing.coverUrl ?? sourceAssets[0]?.publicUrl ?? null;
  existing.updatedAt = nowIso;
  return existing;
}

function handleGenerateCopy(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const body = parseBody(GenerateCopyInputSchema, request.body);
  const tpl = store.templates.find((t) => t.id === body.templateId && t.enabled);
  if (!tpl) throw new AppError('TEMPLATE_NOT_FOUND');
  const menuItems = store.menuGroups.flatMap((g) => g.items).filter((i) => body.selectedMenuItemIds.includes(i.id));
  const sourceAssets = body.sourceAssetIds
    .map((id) => store.assets.get(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a && a.userId === user.id));
  const draft = compileCopyDraft({
    template: tpl, menuItems, userIdea: body.userIdea,
    businessName: body.businessName, productHighlights: body.productHighlights,
    promoHook: body.promoHook, vlmTags: sourceAssets[0]?.vlmTags ?? null, mode: body.mode,
  });
  const title = body.businessName ? `${body.businessName} · ${tpl.name}` : tpl.name;
  const nowIso = new Date().toISOString();
  const existing = body.workflowId ? store.workflows.get(body.workflowId) : undefined;
  if (existing && existing.userId === user.id) {
    return reply.status(200).send(createSuccessResponse(
      updateExistingCopyWorkflow(existing, tpl.id, title, body, draft, sourceAssets, nowIso),
    ));
  }
  const caps = summarizeVideoModelCapabilities(Array.from(store.channels.values()));
  const wf: SandboxWorkflow = {
    id: `wf_${crypto.randomUUID().slice(0, 8)}`, userId: user.id, title, status: 'COPY_READY',
    structureMode: tpl.suggestedStructureMode, aspectRatio: caps.defaultAspectRatio,
    clipDurationSec: caps.defaultDurationSec, targetDurationSec: caps.defaultDurationSec,
    progress: 15, coverUrl: sourceAssets[0]?.publicUrl ?? null, finalVideoUrl: null,
    videoCostCount: 0, refundedCount: 0, parentWorkflowId: null, unseen: true, starred: false,
    templateId: tpl.id, copyText: draft.copyText, copyHook: draft.copyHook,
    businessName: body.businessName ?? null, productHighlights: body.productHighlights ?? null,
    promoHook: body.promoHook ?? null, selectedMenuItemIds: body.selectedMenuItemIds,
    sourceAssetIds: body.sourceAssetIds, sourceAssets, voiceProfileId: null, subtitleConfig: null,
    vlmTags: sourceAssets[0]?.vlmTags ?? null,
    visualPlan: null, generatedImages: [], trafficPack: draft.trafficPack, shots: [], jobs: [],
    errorCode: null, errorMsg: null, idempotencyKey: `copy:${crypto.randomUUID()}`,
    createdAt: nowIso, updatedAt: nowIso,
  };
  store.workflows.set(wf.id, wf);
  return reply.status(201).send(createSuccessResponse(wf));
}

function handleSaveCopy(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const body = parseBody(SaveCopyInputSchema, request.body);
  wf.copyText = body.copyText;
  if (body.copyHook !== undefined) wf.copyHook = body.copyHook;
  if (body.trafficPack !== undefined) wf.trafficPack = body.trafficPack;
  if (wf.status === 'DRAFT') {
    wf.status = 'COPY_READY';
    wf.progress = 15;
  }
  wf.updatedAt = new Date().toISOString();
  return createSuccessResponse(wf);
}

function handleBuildVisualPlan(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const body = parseBody(BuildVisualPlanInputSchema, request.body);
  const tpl: CompilableTemplate =
    store.templates.find((t) => t.id === wf.templateId) ?? FALLBACK_TEMPLATE;
  const menuItems = store.menuGroups
    .flatMap((g) => g.items)
    .filter((i) => wf.selectedMenuItemIds.includes(i.id));
  const visualPlan = body.polishExistingSegments?.length
    ? polishExistingVisualSegments({
        segments: body.polishExistingSegments,
        structureMode: body.structureMode,
        aspectRatio: body.aspectRatio,
        clipDurationSec: body.clipDurationSec,
        templateName: tpl.name,
        instruction: body.instruction,
      })
    : compileVisualPlanFromCopy({
        copyText: body.copyText,
        structureMode: body.structureMode,
        aspectRatio: body.aspectRatio,
        clipDurationSec: body.clipDurationSec,
        segmentCount: body.segmentCount,
        template: tpl,
        menuItems,
        businessName: wf.businessName ?? undefined,
        productHighlights: wf.productHighlights ?? undefined,
        promoHook: wf.promoHook ?? undefined,
        vlmTags: wf.vlmTags,
        sourceAssetIds: wf.sourceAssetIds,
        instruction: body.instruction,
      }).visualPlan;
  wf.copyText = body.copyText;
  wf.structureMode = visualPlan.structureMode;
  wf.aspectRatio = visualPlan.aspectRatio;
  wf.clipDurationSec = visualPlan.clipDurationSec;
  wf.targetDurationSec = visualPlan.totalDurationSec;
  wf.visualPlan = visualPlan;
  wf.shots = shotsFromSegments(visualPlan.segments);
  if (DRAFT_STATUSES.has(wf.status)) wf.status = 'VISUAL_READY';
  wf.progress = Math.max(wf.progress, 30);
  wf.updatedAt = new Date().toISOString();
  return createSuccessResponse(wf);
}

export function registerSandboxWorkflowCreativeRoutes(
  app: FastifyInstance,
  store: SandboxStore,
): void {
  app.post('/api/v1/workflows/copy', (req, rep) => handleGenerateCopy(store, req, rep));
  app.patch('/api/v1/workflows/:id/copy', (req) => handleSaveCopy(store, req));
  app.post('/api/v1/workflows/:id/visual-plan', (req) => handleBuildVisualPlan(store, req));
}
