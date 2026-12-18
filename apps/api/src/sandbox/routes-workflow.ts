// Sandbox workflow CRUD, SSE stream, and unified Step 4 video generation (batch 1..4) routes.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  compileCopyDraft,
  compileVisualPlanFromCopy,
  createSuccessResponse,
  GenerateVideoInputSchema,
  type GenerateVideoInput,
  type VisualPlan,
  type VisualSegment,
  type WorkflowProgressEvent,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { buildAttachmentDisposition, inferExtensionFromMime } from '../lib/http-media.js';
import { parseBody } from '../plugins/auth-guard.js';
import {
  requireSandboxAuth,
  reserveSandboxVideos,
  toSandboxWorkflowSummary,
} from './auth-helpers.js';
import { registerSandboxWorkflowActionRoutes } from './routes-workflow-actions.js';
import {
  registerSandboxWorkflowCreativeRoutes,
  shotsFromSegments,
} from './routes-workflow-creative.js';
import { registerSandboxWorkflowImageRoutes } from './routes-workflow-images.js';
import { scheduleWorkflowSimulation } from './simulator.js';
import type { SandboxStore, SandboxUser, SandboxWorkflow } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const ListQuerySchema = z.object({
  status: z.string().optional(),
  starred: z.coerce.boolean().optional(),
  unseen: z.coerce.boolean().optional(),
});
const PatchWfSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  unseen: z.boolean().optional(),
  starred: z.boolean().optional(),
});
const DownloadQuerySchema = z.object({
  type: z.enum(['video', 'cover']).default('video'),
});
const DRAFT_REUSABLE_STATUSES = new Set(['DRAFT', 'COPY_READY', 'VISUAL_READY', 'IMAGES_READY']);

function extractSandboxMediaId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /\/api\/v1\/sandbox-media\/([a-zA-Z0-9_-]+)/.exec(url);
  return match?.[1] ?? null;
}

function cleanupSandboxWorkflowMedia(store: SandboxStore, wf: SandboxWorkflow): void {
  const candidates = new Set<string>();
  const addUrl = (url: string | null | undefined) => {
    const mediaId = extractSandboxMediaId(url);
    if (mediaId) candidates.add(mediaId);
  };
  addUrl(wf.finalVideoUrl);
  addUrl(wf.coverUrl);
  for (const img of wf.generatedImages) addUrl(img.imageUrl);
  for (const shot of wf.shots) {
    addUrl(shot.videoUrl);
    addUrl(shot.coverUrl);
    addUrl(shot.audioUrl);
  }
  const retained = new Set<string>();
  for (const asset of store.assets.values()) {
    const id = extractSandboxMediaId(asset.publicUrl);
    if (id) retained.add(id);
  }
  for (const other of store.workflows.values()) {
    const vId = extractSandboxMediaId(other.finalVideoUrl);
    const cId = extractSandboxMediaId(other.coverUrl);
    if (vId) retained.add(vId);
    if (cId) retained.add(cId);
  }
  for (const mediaId of candidates) {
    if (!retained.has(mediaId)) store.media.delete(mediaId);
  }
}

function handleSandboxDownload(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const { type } = parseBody(DownloadQuerySchema, request.query ?? {});
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const isCover = type === 'cover';
  const mediaId = extractSandboxMediaId(isCover ? wf.coverUrl : wf.finalVideoUrl);
  const entry = mediaId ? store.media.get(mediaId) : null;
  if (!entry) {
    throw new AppError(
      'ASSET_NOT_FOUND',
      isCover ? '该作品暂无可下载的封面图。' : '该作品尚未生成可下载的成片视频。',
    );
  }
  const ext = inferExtensionFromMime(entry.mimeType, isCover ? 'svg' : 'mp4');
  return reply
    .header('Content-Type', entry.mimeType)
    .header('Content-Disposition', buildAttachmentDisposition(wf.title, ext))
    .header('Content-Length', String(entry.buffer.length))
    .header('Cache-Control', 'private, no-store')
    .send(entry.buffer);
}

function handleListWorkflows(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const query = parseBody(ListQuerySchema, request.query ?? {});
  const rows = Array.from(store.workflows.values())
    .filter((w) => w.userId === user.id)
    .filter((w) => !query.status || w.status === query.status)
    .filter((w) => query.starred === undefined || w.starred === query.starred)
    .filter((w) => query.unseen === undefined || w.unseen === query.unseen)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toSandboxWorkflowSummary);
  return createSuccessResponse(rows);
}

function applySelectedImages(
  segments: readonly VisualSegment[],
  selectedMap?: Record<string, string>,
): VisualSegment[] {
  if (!selectedMap) return [...segments];
  return segments.map((seg) => {
    const picked = selectedMap[String(seg.segmentIndex)];
    return picked ? { ...seg, selectedImageUrl: picked } : seg;
  });
}

function compileSandboxVideoPlan(
  store: SandboxStore,
  user: SandboxUser,
  body: GenerateVideoInput,
  reuse: SandboxWorkflow | undefined,
) {
  const tpl = store.templates.find((t) => t.id === body.templateId && t.enabled);
  if (!tpl) throw new AppError('TEMPLATE_NOT_FOUND');
  const menuItems = store.menuGroups.flatMap((g) => g.items).filter((i) => body.selectedMenuItemIds.includes(i.id));
  const sourceAssets = body.sourceAssetIds
    .map((id) => store.assets.get(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a && a.userId === user.id));
  const copyDraft = compileCopyDraft({
    template: tpl, menuItems, userIdea: body.copyText || body.userIdea,
    businessName: body.businessName, productHighlights: body.productHighlights,
    promoHook: body.promoHook, vlmTags: sourceAssets[0]?.vlmTags ?? null,
  });
  const copyText = body.copyText?.trim() || reuse?.copyText || copyDraft.copyText;
  const compiledPlan = compileVisualPlanFromCopy({
    copyText, structureMode: body.structureMode, aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec, template: tpl, menuItems,
    businessName: body.businessName, productHighlights: body.productHighlights,
    promoHook: body.promoHook, vlmTags: sourceAssets[0]?.vlmTags ?? null, sourceAssetIds: body.sourceAssetIds,
  }).visualPlan;
  const segments = applySelectedImages(
    body.confirmedSegments?.length ? body.confirmedSegments : compiledPlan.segments,
    body.selectedSegmentImageUrls,
  );
  const visualPlan: VisualPlan = {
    ...compiledPlan, structureMode: body.structureMode, aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec,
    totalDurationSec: segments.reduce((sum, s) => sum + s.durationSec, 0),
    segments,
  };
  return { tpl, sourceAssets, copyText, copyHook: reuse?.copyHook ?? copyDraft.copyHook, visualPlan, trafficPack: body.trafficPack ?? reuse?.trafficPack ?? copyDraft.trafficPack };
}

function createSandboxVideoItem(
  store: SandboxStore,
  user: SandboxUser,
  body: GenerateVideoInput,
  index: number,
): SandboxWorkflow {
  if (body.voiceProfileId) {
    const voice = store.voices.get(body.voiceProfileId);
    if (!voice || voice.userId !== user.id) throw new AppError('VOICE_NOT_FOUND');
  }
  const candidate = index === 1 && body.workflowId ? store.workflows.get(body.workflowId) : undefined;
  const reuse =
    candidate && candidate.userId === user.id && DRAFT_REUSABLE_STATUSES.has(candidate.status)
      ? candidate
      : undefined;
  const plan = compileSandboxVideoPlan(store, user, body, reuse);
  const baseTitle = body.businessName ? `${body.businessName} · ${plan.tpl.name}` : plan.tpl.name;
  const title = body.batchCount > 1 ? `${baseTitle} #${index}` : baseTitle;
  const wfId = reuse ? reuse.id : `wf_${crypto.randomUUID().slice(0, 8)}`;
  const unitCost = Math.max(1, plan.tpl.videoCostCount);
  reserveSandboxVideos(store, user, unitCost, `生成视频：${title}`, wfId);
  const nowIso = new Date().toISOString();
  const wf: SandboxWorkflow = {
    id: wfId, userId: user.id, title, status: 'QUEUED',
    structureMode: body.structureMode, aspectRatio: body.aspectRatio,
    clipDurationSec: body.clipDurationSec, targetDurationSec: plan.visualPlan.totalDurationSec,
    progress: 5,
    coverUrl: body.selectedSegmentImageUrls?.['1'] ?? reuse?.coverUrl ?? plan.sourceAssets[0]?.publicUrl ?? null,
    finalVideoUrl: null, videoCostCount: unitCost, refundedCount: 0, parentWorkflowId: null,
    unseen: true, starred: false, templateId: plan.tpl.id,
    copyText: plan.copyText, copyHook: plan.copyHook,
    businessName: body.businessName ?? null, productHighlights: body.productHighlights ?? null,
    promoHook: body.promoHook ?? body.endingCardText ?? null, selectedMenuItemIds: body.selectedMenuItemIds,
    sourceAssetIds: body.sourceAssetIds, sourceAssets: plan.sourceAssets,
    voiceProfileId: body.voiceProfileId ?? null, subtitleConfig: body.subtitleConfig ?? null,
    vlmTags: plan.sourceAssets[0]?.vlmTags ?? null, visualPlan: plan.visualPlan,
    generatedImages: reuse?.generatedImages ?? [], trafficPack: plan.trafficPack,
    shots: shotsFromSegments(plan.visualPlan.segments), jobs: [], errorCode: null, errorMsg: null,
    idempotencyKey: body.batchCount > 1 ? `${body.idempotencyKey}:b${index}` : body.idempotencyKey,
    createdAt: reuse?.createdAt ?? nowIso, updatedAt: nowIso,
  };
  store.workflows.set(wf.id, wf);
  scheduleWorkflowSimulation(store, wf.id);
  return wf;
}

function handleGenerateVideo(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const body = parseBody(GenerateVideoInputSchema, request.body);
  const items: SandboxWorkflow[] = [];
  for (let i = 1; i <= body.batchCount; i += 1) {
    items.push(createSandboxVideoItem(store, user, body, i));
  }
  return reply.status(201).send(createSuccessResponse(items));
}

function handleSseEvents(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  });
  raw.write(
    `data: ${JSON.stringify({
      workflowId: wf.id, status: wf.status, stage: 'CONNECTED', progress: wf.progress,
      messageZh: '已连接实时进度频道', outputUrl: wf.finalVideoUrl ?? undefined,
      coverUrl: wf.coverUrl ?? undefined, timestamp: new Date().toISOString(),
    })}\n\n`,
  );
  const onEvent = (evt: WorkflowProgressEvent) => raw.write(`data: ${JSON.stringify(evt)}\n\n`);
  store.events.on(`wf:${wf.id}`, onEvent);
  const hb = setInterval(() => raw.write(': heartbeat\n\n'), 15000);
  hb.unref();
  request.raw.on('close', () => {
    clearInterval(hb);
    store.events.off(`wf:${wf.id}`, onEvent);
  });
}

export function registerSandboxWorkflowRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/workflows', (req) => handleListWorkflows(store, req));
  app.get('/api/v1/workflows/:id', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const wf = store.workflows.get(id);
    if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
    return createSuccessResponse(wf);
  });
  app.patch('/api/v1/workflows/:id', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const wf = store.workflows.get(id);
    if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
    const body = parseBody(PatchWfSchema, req.body);
    if (body.title !== undefined) wf.title = body.title;
    if (body.unseen !== undefined) wf.unseen = body.unseen;
    if (body.starred !== undefined) wf.starred = body.starred;
    wf.updatedAt = new Date().toISOString();
    return createSuccessResponse(wf);
  });
  app.delete('/api/v1/workflows/:id', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const wf = store.workflows.get(id);
    if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
    if (wf.status === 'QUEUED' || wf.status === 'PROCESSING') {
      throw new AppError('WORKFLOW_INVALID_STATE', '任务正在生成中，请先取消任务后再删除。');
    }
    store.workflows.delete(id);
    cleanupSandboxWorkflowMedia(store, wf);
    return createSuccessResponse({ deleted: true });
  });
  app.get('/api/v1/workflows/:id/download', (req, rep) => handleSandboxDownload(store, req, rep));
  app.get('/api/v1/workflows/:id/events', (req, rep) => handleSseEvents(store, req, rep));
  app.post('/api/v1/workflows/video', (req, rep) => handleGenerateVideo(store, req, rep));
  registerSandboxWorkflowCreativeRoutes(app, store);
  registerSandboxWorkflowImageRoutes(app, store);
  registerSandboxWorkflowActionRoutes(app, store);
}
