// Sandbox Step 4 workflow actions: cancel with refund, multi-box segment refine, reroll, and viral fission.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  compileAnnotationRefinePrompt,
  createSuccessResponse,
  RefineVideoShotInputSchema,
  RerollShotInputSchema,
  ViralFissionInputSchema,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import {
  refundSandboxVideos,
  requireSandboxAuth,
  reserveSandboxVideos,
  toSandboxWorkflowSummary,
} from './auth-helpers.js';
import { scheduleShotSimulation, scheduleWorkflowSimulation } from './simulator.js';
import type { SandboxStore, SandboxWorkflow } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const SegmentParamsSchema = z.object({
  id: z.string().min(1),
  segmentIndex: z.coerce.number().int().min(1).max(12),
});
const CANCELLABLE = new Set([
  'DRAFT',
  'COPY_READY',
  'VISUAL_READY',
  'IMAGES_READY',
  'QUEUED',
  'PROCESSING',
]);

function handleCancel(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  if (!CANCELLABLE.has(wf.status)) throw new AppError('WORKFLOW_INVALID_STATE');
  const isRefineOrReroll =
    wf.idempotencyKey.startsWith('refine:') || wf.idempotencyKey.startsWith('reroll:');
  const refundable =
    wf.status === 'QUEUED' || wf.status === 'PROCESSING'
      ? isRefineOrReroll
        ? 1
        : Math.max(0, wf.videoCostCount - wf.refundedCount)
      : 0;
  if (refundable > 0) {
    refundSandboxVideos(store, user, refundable, `主动取消退还视频次数：${wf.title}`, wf.id);
  }
  wf.status = 'CANCELLED';
  wf.refundedCount += refundable;
  wf.updatedAt = new Date().toISOString();
  store.events.emit(`wf:${wf.id}`, {
    workflowId: wf.id,
    status: 'CANCELLED',
    stage: 'CANCELLED',
    progress: wf.progress,
    messageZh: '任务已取消，预扣视频次数已自动退还',
    timestamp: wf.updatedAt,
  });
  return createSuccessResponse(wf);
}

function handleRefine(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id, segmentIndex } = parseBody(SegmentParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  if (wf.status !== 'COMPLETED') {
    throw new AppError('WORKFLOW_INVALID_STATE', '仅支持对已完成的成片执行单镜精修或重拍。');
  }
  const rawBody = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Record<string, unknown>;
  const body = parseBody(RefineVideoShotInputSchema, { ...rawBody, segmentIndex });
  const seg = wf.visualPlan?.segments.find((s) => s.segmentIndex === segmentIndex);
  if (!seg) throw new AppError('JOB_NOT_FOUND');
  const allItems = store.menuGroups.flatMap((g) => g.items);
  const fixMenuItems = allItems.filter((i) => body.menuItemIds.includes(i.id));
  const compiled = compileAnnotationRefinePrompt({
    boxes: body.boxes, targetKind: 'VIDEO', actionPreset: body.actionPreset,
    fixMenuItems, instruction: body.instruction, originalSegment: seg, vlmTags: wf.vlmTags,
  });
  reserveSandboxVideos(store, user, 1, `片段 #${segmentIndex} 拉框微调`, wf.id);
  const nowIso = new Date().toISOString();
  const jobId = `job_${crypto.randomUUID().slice(0, 8)}`;
  wf.jobs.push({
    id: jobId, workflowId: wf.id, type: 'VIDEO', segmentIndex, status: 'PROCESSING', progress: 30,
    channelId: 'ch_global_video', modelUsed: 'cinema-video-v3',
    promptFinal: compiled.refinedVisualPrompt, displayPrompt: compiled.editDirective,
    resultUrl: null, errorMsg: null, durationMs: null, createdAt: nowIso, updatedAt: nowIso,
  });
  wf.idempotencyKey = `refine:${body.idempotencyKey}`;
  wf.videoCostCount += 1;
  wf.status = 'PROCESSING';
  wf.progress = 30;
  wf.updatedAt = nowIso;
  scheduleShotSimulation(store, wf.id, segmentIndex, jobId, '拉框局部微调');
  return createSuccessResponse(wf);
}

function handleReroll(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id, segmentIndex } = parseBody(SegmentParamsSchema, request.params);
  const wf = store.workflows.get(id);
  if (!wf || wf.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  if (wf.status !== 'COMPLETED') {
    throw new AppError('WORKFLOW_INVALID_STATE', '仅支持对已完成的成片执行单镜精修或重拍。');
  }
  const rawBody = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Record<string, unknown>;
  const body = parseBody(RerollShotInputSchema, { ...rawBody, segmentIndex });
  reserveSandboxVideos(store, user, 1, `片段 #${segmentIndex} 重拍`, wf.id);
  const nowIso = new Date().toISOString();
  const jobId = `job_${crypto.randomUUID().slice(0, 8)}`;
  wf.jobs.push({
    id: jobId, workflowId: wf.id, type: 'VIDEO', segmentIndex, status: 'PROCESSING', progress: 25,
    channelId: 'ch_global_video', modelUsed: 'cinema-video-v3',
    promptFinal: body.customPrompt ?? `片段重拍 #${segmentIndex}`,
    displayPrompt: body.customPrompt ?? `片段重拍 #${segmentIndex}`,
    resultUrl: null, errorMsg: null, durationMs: null, createdAt: nowIso, updatedAt: nowIso,
  });
  wf.idempotencyKey = `reroll:${body.idempotencyKey}`;
  wf.videoCostCount += 1;
  wf.status = 'PROCESSING';
  wf.progress = 25;
  wf.updatedAt = nowIso;
  scheduleShotSimulation(store, wf.id, segmentIndex, jobId, '片段重拍');
  return createSuccessResponse(wf);
}

function handleFission(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const source = store.workflows.get(id);
  if (!source || source.userId !== user.id) throw new AppError('WORKFLOW_NOT_FOUND');
  const body = parseBody(ViralFissionInputSchema, request.body);
  reserveSandboxVideos(store, user, body.count, `同款裂变 ×${body.count}：${source.title}`, source.id);
  const variants = [];
  for (let i = 1; i <= body.count; i += 1) {
    const nowIso = new Date().toISOString();
    const child: SandboxWorkflow = {
      ...source,
      id: `wf_${crypto.randomUUID().slice(0, 8)}`,
      title: `${source.title} · 裂变版 #${i}`,
      status: 'QUEUED',
      progress: 5,
      finalVideoUrl: null,
      videoCostCount: 1,
      refundedCount: 0,
      parentWorkflowId: source.id,
      unseen: true,
      starred: false,
      jobs: [],
      shots: source.shots.map((s) => ({ ...s, status: 'QUEUED', videoUrl: null })),
      idempotencyKey: `${body.idempotencyKey}:v${i}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.workflows.set(child.id, child);
    scheduleWorkflowSimulation(store, child.id);
    variants.push(toSandboxWorkflowSummary(child));
  }
  return reply.status(201).send(createSuccessResponse(variants));
}

export function registerSandboxWorkflowActionRoutes(
  app: FastifyInstance,
  store: SandboxStore,
): void {
  app.post('/api/v1/workflows/:id/cancel', (req) => handleCancel(store, req));
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/refine', (req) => handleRefine(store, req));
  app.post('/api/v1/workflows/:id/shots/:segmentIndex/reroll', (req) => handleReroll(store, req));
  app.post('/api/v1/workflows/:id/fission', (req, rep) => handleFission(store, req, rep));
}
