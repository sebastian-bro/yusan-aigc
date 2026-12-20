// Serialized SQLite transaction helpers for oral-edit project CRUD, render queuing, and crash recovery.
import type { OralEditPreset as PrismaOralPreset, Prisma, PrismaClient } from '@prisma/client';
import {
  runSerializedDbWrite,
  type OralEditProject,
  type OralEditScript,
  type OralEditStyle,
  type OralLayoutMode,
  type OralSilenceMode,
  type SubtitleConfig,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { mapOralProjectDto } from '../lib/mappers-oral.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';
import type { AnalyzedUploadResult } from './oral-edit-helpers.js';
import type { QuotaService } from './quota.service.js';

export async function persistUploadedOralProject(params: {
  prisma: PrismaClient;
  userId: string;
  projectId: string;
  title: string;
  silenceMode: OralSilenceMode;
  cutSilence: boolean | undefined;
  preset: PrismaOralPreset | null;
  analyzed: AnalyzedUploadResult;
}): Promise<OralEditProject> {
  const { prisma, userId, projectId, title, silenceMode, cutSilence, preset, analyzed } = params;
  const created = await runSerializedDbWrite(prisma, () =>
    prisma.$transaction(async (tx) => {
      const asset = await tx.mediaAsset.create({
        data: {
          userId, kind: 'VIDEO', fileName: analyzed.safeFileName, storageKey: analyzed.storageKey,
          publicUrl: analyzed.publicUrl, mimeType: analyzed.mimeType, sizeBytes: analyzed.sizeBytes,
          roleTag: 'ORAL_SOURCE', width: analyzed.width, height: analyzed.height, durationSec: analyzed.durationSec,
        },
      });
      return tx.oralEditProject.create({
        data: {
          id: projectId, userId, presetId: preset?.id ?? null, sourceAssetId: asset.id,
          sourceVideoUrl: analyzed.publicUrl, title: title.slice(0, 120), status: 'ANALYZED',
          sourceDurationSec: analyzed.durationSec, trimmedDurationSec: analyzed.trimmedDurationSec,
          width: analyzed.width, height: analyzed.height, aspectRatio: analyzed.aspectRatio,
          cutSilence: cutSilence ?? preset?.defaultCutSilence ?? true, silenceAggressiveness: silenceMode,
          keepSegments: toInputJson(analyzed.keepSegments), silenceRemovedSec: analyzed.silenceRemovedSec,
          silenceCount: analyzed.silenceCount, keyframeUrls: toInputJson(analyzed.keyframeUrls),
          visualStyle: preset?.visualStyle ?? 'TECH_DARK', layoutMode: preset?.layoutMode ?? 'BOTTOM_CARD',
          enableSubtitle: preset?.defaultEnableSubtitle ?? true, idempotencyKey: `oral-upload:${projectId}`,
        },
      });
    }),
  );
  return mapOralProjectDto(created);
}

export async function updateNonRenderingOralProject(
  prisma: PrismaClient,
  userId: string,
  projectId: string,
  data: Prisma.OralEditProjectUncheckedUpdateManyInput,
): Promise<OralEditProject> {
  const row = await runSerializedDbWrite(prisma, () =>
    prisma.$transaction(async (tx) => {
      const moved = await tx.oralEditProject.updateMany({
        where: { id: projectId, userId, status: { notIn: ['QUEUED', 'PROCESSING'] } },
        data,
      });
      if (moved.count === 0) {
        throw new AppError('CONFLICT', '当前口播项目正在渲染中，请等待完成或先取消渲染后再修改。');
      }
      return tx.oralEditProject.findUniqueOrThrow({ where: { id: projectId } });
    }),
  );
  return mapOralProjectDto(row);
}

export async function queueOralRenderWithRefund(params: {
  prisma: PrismaClient;
  quota: QuotaService;
  userId: string;
  projectId: string;
  presetId: string | null;
  opKey: string;
  costCount: number;
  shouldRefundOnFailure: boolean;
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  cutSilence: boolean;
  silenceAggressiveness: OralSilenceMode;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig | null;
  editScript: OralEditScript;
}): Promise<OralEditProject> {
  try {
    const row = await runSerializedDbWrite(params.prisma, () =>
      params.prisma.$transaction(async (tx) => {
        const moved = await tx.oralEditProject.updateMany({
          where: { id: params.projectId, userId: params.userId, status: { notIn: ['QUEUED', 'PROCESSING'] } },
          data: {
            presetId: params.presetId, status: 'QUEUED', progress: 5, visualStyle: params.visualStyle,
            layoutMode: params.layoutMode, cutSilence: params.cutSilence,
            silenceAggressiveness: params.silenceAggressiveness, enableSubtitle: params.enableSubtitle,
            subtitleConfig: toNullableInputJson(params.subtitleConfig),
            editScript: toInputJson(params.editScript), costCount: params.costCount, refundedCount: 0,
            errorCode: null, errorMsg: null, idempotencyKey: params.opKey,
          },
        });
        if (moved.count === 0) throw new AppError('CONFLICT', '当前口播项目已在渲染队列中。');
        return tx.oralEditProject.findUniqueOrThrow({ where: { id: params.projectId } });
      }),
    );
    return mapOralProjectDto(row);
  } catch (err) {
    if (params.costCount > 0 && params.shouldRefundOnFailure) {
      await params.quota
        .refundVideos({
          userId: params.userId, quotaKind: 'ORAL_EDIT', oralProjectId: params.projectId,
          idempotencyKey: `oral-refund:${params.opKey}`, count: params.costCount,
          reason: '口播渲染入队失败自动退还次数',
        })
        .catch(() => undefined);
    }
    throw err;
  }
}

export async function recoverStaleOralProjectsInDb(
  prisma: PrismaClient,
  quota: QuotaService,
): Promise<number> {
  const stale = await prisma.oralEditProject.findMany({
    where: { status: { in: ['QUEUED', 'PROCESSING'] } },
    select: { id: true, userId: true, costCount: true, refundedCount: true, idempotencyKey: true },
  });
  let recovered = 0;
  for (const row of stale) {
    const claimed = await runSerializedDbWrite(prisma, async () => {
      const res = await prisma.oralEditProject.updateMany({
        where: { id: row.id, userId: row.userId, status: { in: ['QUEUED', 'PROCESSING'] } },
        data: {
          status: 'FAILED',
          errorCode: 'INTERNAL_ERROR',
          errorMsg: '服务重启中断，已退还冻结的口播次数',
          refundedCount: row.costCount,
        },
      });
      return res.count > 0;
    });
    if (!claimed) continue;
    recovered += 1;
    const toRefund = Math.max(0, row.costCount - row.refundedCount);
    if (toRefund > 0) {
      await quota
        .refundVideos({
          userId: row.userId, quotaKind: 'ORAL_EDIT', oralProjectId: row.id,
          idempotencyKey: `oral-refund:${row.idempotencyKey}`, count: toRefund,
          reason: '服务重启中断自动退还冻结口播次数',
        })
        .catch(() => undefined);
    }
  }
  return recovered;
}
