// Async in-process FFmpeg render runner with atomic completion settlement, abort reasons, and clean shutdown.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import {
  runSerializedDbWrite,
  type OralEditScript,
  type OralKeepSegment,
  type SubtitleConfig,
} from '@yusan/shared';
import { probeVideoMetadata, renderOralEditVideo } from '@yusan/worker';
import { extractOwnStorageKey } from '../lib/storage-url.js';
import type { ApiEnv } from './env.js';
import type { QuotaService } from './quota.service.js';
import type { StoragePort } from './storage.service.js';

export interface OralRenderTaskParams {
  projectId: string;
  userId: string;
  opKey: string;
  sourceVideoUrl: string;
  sourceDurationSec: number;
  width: number;
  height: number;
  cutSilence: boolean;
  keepSegments: OralKeepSegment[];
  editScript: OralEditScript;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig | null;
  costCount: number;
}

type RenderAbortReason = 'USER_CANCEL' | 'SHUTDOWN' | null;

interface ActiveRenderEntry {
  userId: string;
  controller: AbortController;
  abortReason: RenderAbortReason;
  done: Promise<void>;
}

export function resolveFfprobePath(ffmpegPath: string): string {
  const trimmed = ffmpegPath.trim();
  if (!trimmed || trimmed === 'ffmpeg') return 'ffprobe';
  if (/ffmpeg(\.exe)?$/i.test(trimmed)) {
    return trimmed.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1');
  }
  return 'ffprobe';
}

export class OralEditRenderRunner {
  private readonly prisma: PrismaClient;
  private readonly storage: StoragePort;
  private readonly quota: QuotaService;
  private readonly env: ApiEnv;
  private readonly active = new Map<string, ActiveRenderEntry>();

  constructor(prisma: PrismaClient, storage: StoragePort, quota: QuotaService, env: ApiEnv) {
    this.prisma = prisma;
    this.storage = storage;
    this.quota = quota;
    this.env = env;
  }

  isActive = (projectId: string): boolean => this.active.has(projectId);

  cancelRender(projectId: string, reason: Exclude<RenderAbortReason, null> = 'USER_CANCEL'): boolean {
    const entry = this.active.get(projectId);
    if (!entry) return false;
    entry.abortReason = reason;
    entry.controller.abort();
    return true;
  }

  cancelUserRenders(userId: string): number {
    let count = 0;
    for (const entry of this.active.values()) {
      if (entry.userId === userId) {
        entry.abortReason = 'USER_CANCEL';
        entry.controller.abort();
        count += 1;
      }
    }
    return count;
  }

  cancelAllRenders(reason: Exclude<RenderAbortReason, null> = 'USER_CANCEL'): number {
    let count = 0;
    for (const entry of this.active.values()) {
      entry.abortReason = reason;
      entry.controller.abort();
      count += 1;
    }
    return count;
  }

  async close(): Promise<void> {
    this.cancelAllRenders('SHUTDOWN');
    await Promise.allSettled(Array.from(this.active.values(), (entry) => entry.done));
  }

  launchRender(params: OralRenderTaskParams): void {
    const controller = new AbortController();
    const entry: ActiveRenderEntry = {
      userId: params.userId,
      controller,
      abortReason: null,
      done: Promise.resolve(),
    };
    this.active.set(params.projectId, entry);
    entry.done = this.executeRender(params, entry).finally(() => {
      this.active.delete(params.projectId);
    });
  }

  private async updateProgress(projectId: string, progress: number): Promise<void> {
    await runSerializedDbWrite(this.prisma, () =>
      this.prisma.oralEditProject.updateMany({
        where: { id: projectId, status: { in: ['QUEUED', 'PROCESSING'] } },
        data: { status: 'PROCESSING', progress: Math.max(5, Math.min(95, Math.round(progress))) },
      }),
    ).catch(() => undefined);
  }

  async finalizeSuccess(
    params: OralRenderTaskParams,
    finalKey: string,
    coverKey: string,
    finalVideoUrl: string,
    coverUrl: string,
    trimmedDurationSec: number,
  ): Promise<boolean> {
    const claimed = await runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction(async (tx) => {
        const res = await tx.oralEditProject.updateMany({
          where: { id: params.projectId, userId: params.userId, status: { in: ['QUEUED', 'PROCESSING'] } },
          data: {
            status: 'COMPLETED', progress: 100, finalVideoUrl, coverUrl,
            trimmedDurationSec, errorCode: null, errorMsg: null,
          },
        });
        if (res.count === 0) return false;
        if (params.costCount > 0) {
          const commitKey = `oral-commit:${params.opKey}`;
          const existing = await tx.quotaLedger.findUnique({ where: { idempotencyKey: commitKey } });
          const user = await tx.user.findUnique({ where: { id: params.userId } });
          if (!existing && user) {
            const settled = Math.min(user.oralEditQuotaFrozen, params.costCount);
            await tx.user.update({
              where: { id: user.id },
              data: { oralEditQuotaFrozen: user.oralEditQuotaFrozen - settled, oralEditQuotaUsed: user.oralEditQuotaUsed + settled },
            });
            await tx.quotaLedger.create({
              data: {
                userId: params.userId, quotaKind: 'ORAL_EDIT', workflowId: null, oralProjectId: params.projectId,
                idempotencyKey: commitKey, action: 'SETTLE', deltaVideos: 0,
                balanceAfter: user.oralEditQuotaRemaining, reason: '口播剪辑成片渲染完成结算',
              },
            });
          }
        }
        return true;
      }),
    );
    if (!claimed) {
      await Promise.all([this.storage.deleteKey(finalKey).catch(() => undefined), this.storage.deleteKey(coverKey).catch(() => undefined)]);
    }
    return claimed;
  }

  private async finalizeFailure(params: OralRenderTaskParams, error: unknown): Promise<void> {
    const detail = error instanceof Error ? error.message : '口播成片渲染失败';
    const messageZh = detail.slice(0, 220);
    const markedFailed = await runSerializedDbWrite(this.prisma, async () => {
      const res = await this.prisma.oralEditProject.updateMany({
        where: { id: params.projectId, userId: params.userId, status: { in: ['QUEUED', 'PROCESSING'] } },
        data: { status: 'FAILED', errorCode: 'INTERNAL_ERROR', errorMsg: messageZh, refundedCount: params.costCount },
      });
      return res.count > 0;
    });
    if (markedFailed && params.costCount > 0) {
      await this.quota
        .refundVideos({
          userId: params.userId, quotaKind: 'ORAL_EDIT', oralProjectId: params.projectId,
          idempotencyKey: `oral-refund:${params.opKey}`, count: params.costCount,
          reason: '口播剪辑渲染失败自动退还次数',
        })
        .catch(() => undefined);
    }
  }

  private async runFfmpegAndPersist(
    params: OralRenderTaskParams,
    workDir: string,
    sourcePath: string,
    signal: AbortSignal,
  ): Promise<void> {
    const meta = await probeVideoMetadata(sourcePath, resolveFfprobePath(this.env.FFMPEG_PATH));
    let lastReported = 15;
    let progressChain: Promise<void> = Promise.resolve();
    const rendered = await renderOralEditVideo({
      sourcePath, outputPath: path.join(workDir, 'final.mp4'), coverPath: path.join(workDir, 'cover.jpg'),
      tempDir: workDir, width: params.width || meta.width, height: params.height || meta.height,
      hasAudio: meta.hasAudio, cutSilence: params.cutSilence, keepSegments: params.keepSegments,
      sourceDurationSec: params.sourceDurationSec || meta.durationSec, editScript: params.editScript,
      enableSubtitle: params.enableSubtitle, subtitleConfig: params.subtitleConfig,
      ffmpegPath: this.env.FFMPEG_PATH, signal,
      onProgress: (pct) => {
        const mapped = Math.min(85, Math.max(20, Math.round(15 + pct * 0.7)));
        if (mapped >= lastReported + 8) {
          lastReported = mapped;
          progressChain = progressChain.then(() => this.updateProgress(params.projectId, mapped));
        }
      },
    });
    await progressChain;
    if (signal.aborted) return;
    await this.updateProgress(params.projectId, 90);
    const [mp4Buf, coverBuf] = await Promise.all([readFile(rendered.outputPath), readFile(rendered.coverPath)]);
    const outBase = `users/${params.userId}/outputs/oral-${params.projectId}`;
    const finalKey = `${outBase}/final.mp4`;
    const coverKey = `${outBase}/cover.jpg`;
    const [finalVideoUrl, coverUrl] = await Promise.all([
      this.storage.putRawObject(finalKey, mp4Buf, 'video/mp4'),
      this.storage.putRawObject(coverKey, coverBuf, 'image/jpeg'),
    ]);
    await this.finalizeSuccess(params, finalKey, coverKey, finalVideoUrl, coverUrl, rendered.trimmedDurationSec);
  }

  private async executeRender(params: OralRenderTaskParams, entry: ActiveRenderEntry): Promise<void> {
    const workDir = await mkdtemp(path.join(tmpdir(), 'yusan-oral-render-'));
    try {
      await this.updateProgress(params.projectId, 15);
      const sourceKey = extractOwnStorageKey(params.sourceVideoUrl, this.env);
      if (!sourceKey || !sourceKey.startsWith(`users/${params.userId}/`)) {
        throw new Error('源口播视频存储路径无效');
      }
      const sourcePath = path.join(workDir, `source${path.extname(sourceKey) || '.mp4'}`);
      await writeFile(sourcePath, await this.storage.getObjectBuffer(sourceKey));
      await this.runFfmpegAndPersist(params, workDir, sourcePath, entry.controller.signal);
      if (entry.controller.signal.aborted && entry.abortReason === 'SHUTDOWN') {
        await this.finalizeFailure(params, new Error('服务重启中断，已退还冻结的口播次数'));
      }
    } catch (error) {
      if (entry.abortReason === 'SHUTDOWN') {
        await this.finalizeFailure(params, new Error('服务重启中断，已退还冻结的口播次数'));
      } else if (entry.abortReason !== 'USER_CANCEL') {
        await this.finalizeFailure(params, error);
      }
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
