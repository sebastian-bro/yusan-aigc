// SQLite-safe Prisma adapters with serialized write mutex, atomic CANCELLED guards, and extraHeaders.
import type { Prisma } from '@prisma/client';
import { decryptApiKey, type ChannelConfig } from '@yusan/ai-hub';
import {
  ChannelCapabilitySchema,
  ChannelDriverSchema,
  WorkflowShotSchema,
  runSerializedDbWrite,
  type VisualPlan,
  type WorkflowShot,
} from '@yusan/shared';
import { z } from 'zod';
import type { ChannelLoader, PersistedSegmentMedia, QuotaCallback, WorkflowStateStore } from './orchestrator/types.js';
import type { PrismaAiChannelRow, WorkerPrismaLike, WorkerPrismaTxLike } from './prisma-types.js';

export type {
  GenerationJobCreatePayload,
  PrismaAiChannelRow,
  PrismaUserQuotaRow,
  WorkerPrismaLike,
  WorkerPrismaTxLike,
  WorkflowUpdatePayload,
} from './prisma-types.js';

const WorkflowShotArraySchema = z.array(WorkflowShotSchema);
const USER_QUOTA_SELECT = {
  id: true, videoQuotaRemaining: true, videoQuotaFrozen: true, videoQuotaUsed: true, videoQuotaUnlimited: true,
} as const;

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractStringHeaders(raw: unknown): Record<string, string> {
  if (!isPlainRecord(raw)) return {};
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && k.trim().length > 0 && v.trim().length > 0) {
      headers[k.trim()] = v.trim();
    }
  }
  return headers;
}

function buildExtraConfig(meta: unknown, rawHeaders: unknown): Record<string, unknown> | undefined {
  const base = isPlainRecord(meta) ? { ...meta } : {};
  const mergedHeaders = { ...extractStringHeaders(base.headers), ...extractStringHeaders(rawHeaders) };
  if (Object.keys(mergedHeaders).length > 0) {
    base.headers = mergedHeaders;
  }
  return Object.keys(base).length > 0 ? base : undefined;
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code?: unknown }).code === code;
}

export function createMockChannelPool(): ChannelConfig[] {
  const capabilities = ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO'] as const;
  return capabilities.map((capability) => ({
    id: `mock-global-${capability.toLowerCase()}`, name: `Mock ${capability}`, capability, driver: 'mock',
    baseUrl: 'https://mock.yusan.local', apiKey: 'mock-placeholder-key', model: `mock-${capability.toLowerCase()}-v1`,
    enabled: true, weight: 100, featureTags: ['9:16', '16:9', '1:1', 'i2v'],
  }));
}

function toHubChannelConfig(row: PrismaAiChannelRow, masterKey: string): ChannelConfig {
  const cap = ChannelCapabilitySchema.safeParse(row.capability);
  const drv = ChannelDriverSchema.safeParse(row.driver);
  const extraConfig = buildExtraConfig(row.capabilitiesMeta, row.extraHeaders);
  return {
    id: row.id, name: row.name, capability: cap.success ? cap.data : 'LLM',
    driver: drv.success ? drv.data : 'openai-compat', baseUrl: row.baseUrl,
    apiKey: decryptApiKey(row.apiKeyEncrypted, masterKey), model: row.modelId, enabled: row.enabled,
    weight: row.weight, maxConcurrency: row.maxConcurrency, featureTags: [], timeoutMs: 60000,
    ...(extraConfig ? { extraConfig } : {}),
  };
}

export function createPrismaChannelLoader(
  prisma: WorkerPrismaLike,
  masterKey: string,
  mockMode: boolean,
): ChannelLoader {
  return {
    async loadChannels(): Promise<readonly ChannelConfig[]> {
      const rows = await prisma.aiChannel.findMany({ where: { enabled: true }, orderBy: { weight: 'desc' } });
      if (rows.length === 0 && mockMode) return createMockChannelPool();
      const loaded: ChannelConfig[] = [];
      for (const row of rows) {
        try {
          loaded.push(toHubChannelConfig(row, masterKey));
        } catch {
          process.stderr.write(`[yusan-worker] skipping channel ${row.id}: key decryption failed\n`);
        }
      }
      return loaded;
    },
  };
}

function buildPlannedShots(visualPlan: VisualPlan): Prisma.InputJsonValue {
  const shots: WorkflowShot[] = visualPlan.segments.map((seg) => ({
    segmentIndex: seg.segmentIndex, title: seg.title, durationSec: seg.durationSec,
    narration: seg.narration, visualPrompt: seg.visualPrompt, cameraHint: seg.cameraHint,
    imagePrompt: seg.imagePrompt, status: 'QUEUED', videoUrl: null,
    coverUrl: seg.selectedImageUrl ?? null, audioUrl: null,
  }));
  return toJsonValue(shots);
}

function mergeCompletedShots(
  existingRaw: unknown,
  segmentVideos: readonly PersistedSegmentMedia[],
): Prisma.InputJsonValue {
  const parsed = WorkflowShotArraySchema.safeParse(existingRaw);
  const byIdx = new Map<number, WorkflowShot>((parsed.success ? parsed.data : []).map((s) => [s.segmentIndex, s]));
  const merged: WorkflowShot[] = segmentVideos.map((seg) => {
    const prev = byIdx.get(seg.segmentIndex);
    return {
      segmentIndex: seg.segmentIndex, title: prev?.title ?? `片段 #${seg.segmentIndex}`,
      durationSec: seg.durationSec, narration: seg.subtitleText,
      visualPrompt: prev?.visualPrompt ?? '', cameraHint: prev?.cameraHint ?? '',
      imagePrompt: prev?.imagePrompt ?? '', status: 'COMPLETED', videoUrl: seg.videoUrl,
      coverUrl: seg.keyframeUrl ?? prev?.coverUrl ?? null, audioUrl: seg.audioUrl ?? null,
    };
  });
  return toJsonValue(merged);
}

async function recordJobSafely(
  prisma: WorkerPrismaLike,
  job: Parameters<WorkflowStateStore['recordJob']>[0],
): Promise<void> {
  const channelId = job.channelId && !job.channelId.startsWith('mock-') ? job.channelId : null;
  try {
    await prisma.generationJob.create({
      data: {
        workflowId: job.workflowId, segmentIndex: job.segmentIndex, kind: job.kind, status: job.status,
        progress: job.progress, channelId, modelUsed: job.modelUsed ?? null, promptFinal: job.promptFinal ?? null,
        upstreamTaskId: job.upstreamTaskId ?? null, resultUrl: job.resultUrl ?? null,
        errorMsg: job.errorMsg ?? null, durationMs: Math.max(0, Math.round(job.durationMs)),
      },
    });
  } catch (error) {
    if (!isPrismaErrorCode(error, 'P2003')) throw error;
  }
}

export function createPrismaWorkflowStateStore(prisma: WorkerPrismaLike): WorkflowStateStore {
  const notCancelled = (id: string) => ({ id, status: { not: 'CANCELLED' } });
  const write = <T>(fn: () => Promise<T>): Promise<T> => runSerializedDbWrite(prisma, fn);
  return {
    markStatus: (workflowId, status, progress) =>
      write(async () => {
        await prisma.workflow.updateMany({ where: notCancelled(workflowId), data: { status, progress } });
      }),
    saveVlmAnalysis: (workflowId, vlmTags) =>
      write(async () => {
        await prisma.workflow.updateMany({ where: notCancelled(workflowId), data: { vlmTags: toJsonValue(vlmTags) } });
      }),
    saveVisualPlan: (workflowId, copyText, visualPlan, trafficPack) =>
      write(async () => {
        await prisma.workflow.updateMany({
          where: notCancelled(workflowId),
          data: { copyText, visualPlan: toJsonValue(visualPlan), trafficPack: toJsonValue(trafficPack), shots: buildPlannedShots(visualPlan) },
        });
      }),
    recordJob: (job) => write(() => recordJobSafely(prisma, job)),
    markCompleted: (workflowId, record) =>
      write(async () => {
        const existing =
          record.segmentVideos.length > 0
            ? await prisma.workflow.findUnique({ where: { id: workflowId }, select: { status: true, shots: true } })
            : null;
        await prisma.workflow.updateMany({
          where: notCancelled(workflowId),
          data: {
            status: 'COMPLETED', progress: 100, finalVideoUrl: record.finalVideoUrl, coverUrl: record.coverUrl,
            unseen: true, errorCode: null, errorMsg: null,
            ...(record.trafficPack ? { trafficPack: toJsonValue(record.trafficPack) } : {}),
            ...(record.segmentVideos.length > 0 ? { shots: mergeCompletedShots(existing?.shots, record.segmentVideos) } : {}),
          },
        });
      }),
    markFailed: (workflowId, failure) =>
      write(async () => {
        await prisma.workflow.updateMany({
          where: notCancelled(workflowId),
          data: { status: 'FAILED', errorCode: failure.errorCode, errorMsg: failure.errorMessage, refundedCount: failure.refundedVideos },
        });
      }),
  };
}

async function hasAnySettlementLedger(tx: WorkerPrismaTxLike, key: string): Promise<boolean> {
  const [settledRow, refundRow, cancelRow] = await Promise.all([
    tx.quotaLedger.findUnique({ where: { idempotencyKey: `settle:${key}` }, select: { id: true } }),
    tx.quotaLedger.findUnique({ where: { idempotencyKey: `refund:${key}` }, select: { id: true } }),
    tx.quotaLedger.findUnique({ where: { idempotencyKey: `cancel:${key}` }, select: { id: true } }),
  ]);
  return Boolean(settledRow || refundRow || cancelRow);
}

async function commitInTransaction(
  tx: WorkerPrismaTxLike,
  userId: string,
  count: number,
  workflowId: string,
  key: string,
): Promise<void> {
  const wf = await tx.workflow.findUnique({ where: { id: workflowId }, select: { status: true } });
  if (!wf || wf.status === 'CANCELLED' || (await hasAnySettlementLedger(tx, key))) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: USER_QUOTA_SELECT });
  if (!user) return;
  const settled = Math.min(user.videoQuotaFrozen, count);
  await tx.user.update({
    where: { id: userId },
    data: { videoQuotaFrozen: Math.max(0, user.videoQuotaFrozen - settled), videoQuotaUsed: user.videoQuotaUsed + settled },
  });
  await tx.quotaLedger.create({
    data: {
      userId, workflowId, idempotencyKey: `settle:${key}`, action: 'SETTLE',
      deltaVideos: 0, balanceAfter: user.videoQuotaRemaining, reason: `成片完成结算 ${settled} 次`,
    },
  });
}

async function refundInTransaction(
  tx: WorkerPrismaTxLike,
  userId: string,
  count: number,
  workflowId: string,
  reason: string,
  key: string,
): Promise<void> {
  if (await hasAnySettlementLedger(tx, key)) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: USER_QUOTA_SELECT });
  if (!user) return;
  const refunded = Math.min(user.videoQuotaFrozen, count);
  const nextRemaining = user.videoQuotaUnlimited ? user.videoQuotaRemaining : user.videoQuotaRemaining + refunded;
  await tx.user.update({
    where: { id: userId },
    data: { videoQuotaRemaining: nextRemaining, videoQuotaFrozen: Math.max(0, user.videoQuotaFrozen - refunded) },
  });
  await tx.quotaLedger.create({
    data: {
      userId, workflowId, idempotencyKey: `refund:${key}`, action: 'REFUND',
      deltaVideos: user.videoQuotaUnlimited ? 0 : refunded, balanceAfter: nextRemaining, reason,
    },
  });
}

export function createPrismaQuotaCallback(prisma: WorkerPrismaLike): QuotaCallback {
  return {
    async commit(userId, videoCount, workflowId, idempotencyKey) {
      const count = Math.max(0, Math.trunc(videoCount));
      if (count === 0) return;
      const key = idempotencyKey?.trim() || workflowId;
      await runSerializedDbWrite(prisma, () =>
        prisma.$transaction((tx) => commitInTransaction(tx, userId, count, workflowId, key)),
      );
    },
    async refund(userId, videoCount, workflowId, reason, idempotencyKey) {
      const count = Math.max(0, Math.trunc(videoCount));
      if (count === 0) return;
      const key = idempotencyKey?.trim() || workflowId;
      await runSerializedDbWrite(prisma, () =>
        prisma.$transaction((tx) => refundInTransaction(tx, userId, count, workflowId, reason, key)),
      );
    },
  };
}
