// Atomic workflow cancellation route with serialized SQLite quota refund and SSE cancellation push.
import type { Prisma } from '@prisma/client';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createSuccessResponse, runSerializedDbWrite } from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapWorkflowDetail } from '../lib/mappers-workflow.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const CANCELLABLE_STATUSES = new Set([
  'DRAFT',
  'COPY_READY',
  'VISUAL_READY',
  'IMAGES_READY',
  'QUEUED',
  'PROCESSING',
]);

interface LockedWorkflowRow {
  id: string;
  status: string;
  idempotencyKey: string;
  videoCostCount: number;
  refundedCount: number;
  title: string;
}

function computeCancelRefundable(wf: LockedWorkflowRow): number {
  if (wf.status !== 'QUEUED' && wf.status !== 'PROCESSING') return 0;
  if (wf.idempotencyKey.startsWith('refine:') || wf.idempotencyKey.startsWith('reroll:')) {
    return 1;
  }
  return Math.max(0, wf.videoCostCount - wf.refundedCount);
}

async function refundLockedWorkflowInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  wf: LockedWorkflowRow,
): Promise<number> {
  const refundable = computeCancelRefundable(wf);
  if (refundable <= 0) return 0;
  const opKey = wf.idempotencyKey;
  const settled = await tx.quotaLedger.findFirst({
    where: { idempotencyKey: { in: [`settle:${opKey}`, `refund:${opKey}`, `cancel:${opKey}`] } },
    select: { id: true },
  });
  if (settled) return 0;
  const dbUser = await tx.user.findUnique({ where: { id: userId } });
  if (!dbUser) return 0;
  const actualRefunded = Math.min(dbUser.videoQuotaFrozen, refundable);
  const nextRemaining = dbUser.videoQuotaUnlimited
    ? dbUser.videoQuotaRemaining
    : dbUser.videoQuotaRemaining + actualRefunded;
  await tx.user.update({
    where: { id: userId },
    data: {
      videoQuotaFrozen: dbUser.videoQuotaFrozen - actualRefunded,
      videoQuotaRemaining: nextRemaining,
    },
  });
  await tx.quotaLedger.create({
    data: {
      userId,
      workflowId: wf.id,
      idempotencyKey: `cancel:${opKey}`,
      action: 'REFUND',
      deltaVideos: dbUser.videoQuotaUnlimited ? 0 : actualRefunded,
      balanceAfter: nextRemaining,
      reason: `主动取消任务退还视频次数：${wf.title}`,
    },
  });
  return actualRefunded;
}

async function handleCancelWorkflow(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const updated = await runSerializedDbWrite(services.prisma, () =>
    services.prisma.$transaction(async (tx) => {
      const wf = await tx.workflow.findFirst({
        where: { id, userId: user.id },
        select: {
          id: true,
          status: true,
          idempotencyKey: true,
          videoCostCount: true,
          refundedCount: true,
          title: true,
        },
      });
      if (!wf) throw new AppError('WORKFLOW_NOT_FOUND');
      if (!CANCELLABLE_STATUSES.has(wf.status)) throw new AppError('WORKFLOW_INVALID_STATE');
      const actualRefunded = await refundLockedWorkflowInTx(tx, user.id, wf);
      return tx.workflow.update({
        where: { id: wf.id },
        data: { status: 'CANCELLED', refundedCount: wf.refundedCount + actualRefunded },
        include: { jobs: true },
      });
    }),
  );
  await services.redis
    .publish(
      `wf:${updated.id}`,
      JSON.stringify({
        workflowId: updated.id,
        status: 'CANCELLED',
        stage: 'CANCELLED',
        progress: updated.progress,
        messageZh: '任务已取消，预扣视频次数已自动退还',
        timestamp: new Date().toISOString(),
      }),
    )
    .catch(() => 0);
  const parsedIds = z.array(z.string()).safeParse(updated.sourceAssetIds);
  const assets =
    parsedIds.success && parsedIds.data.length > 0
      ? await services.prisma.mediaAsset.findMany({ where: { id: { in: parsedIds.data }, userId: user.id } })
      : [];
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

export function registerWorkflowCancelRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/workflows/:id/cancel', (req) => handleCancelWorkflow(services, req));
}
