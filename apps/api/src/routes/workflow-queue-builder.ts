// Shared workflow hydration helpers, QueueExecutionContext builder, and refund enqueue guard.
import type { GenerationJob, MediaAsset, VideoTemplate } from '@prisma/client';
import {
  AspectRatioSchema,
  AssetKindSchema,
  VideoStructureModeSchema,
  VisualPlanSchema,
  WorkflowShotSchema,
  type AspectRatio,
  type VideoStructureMode,
  type VisualSegment,
  type WorkflowShot,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { mapVideoTemplateDto } from '../lib/mappers-workflow.js';
import type {
  QueueExecutionContext,
  QueueSourceAssetInput,
  QueueTemplateInput,
  WorkflowQueuePayload,
} from '../services/queue-contracts.js';

const WorkflowShotArraySchema = z.array(WorkflowShotSchema);

export function resolveAspectRatio(raw: string): AspectRatio {
  const parsed = AspectRatioSchema.safeParse(raw);
  return parsed.success ? parsed.data : '9:16';
}

export function resolveStructureMode(raw: string): VideoStructureMode {
  const parsed = VideoStructureModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'SINGLE_CLIP';
}

export function orderAssetsByIds<T extends { id: string }>(
  assets: readonly T[],
  orderedIds: readonly string[],
): T[] {
  if (orderedIds.length === 0 || assets.length <= 1) return [...assets];
  const byId = new Map(assets.map((item) => [item.id, item]));
  const ordered: T[] = [];
  for (const id of orderedIds) {
    const found = byId.get(id);
    if (found) {
      ordered.push(found);
      byId.delete(id);
    }
  }
  for (const rest of byId.values()) ordered.push(rest);
  return ordered;
}

export function buildWorkflowShotsFromSegments(
  segments: readonly VisualSegment[],
): WorkflowShot[] {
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

export function toQueueSourceAssets(assets: readonly MediaAsset[]): QueueSourceAssetInput[] {
  return assets.map((a) => {
    const kind = AssetKindSchema.safeParse(a.kind);
    return {
      id: a.id,
      publicUrl: a.publicUrl,
      storageKey: a.storageKey,
      kind: kind.success ? kind.data : 'IMAGE',
      mimeType: a.mimeType,
      ...(a.roleTag ? { roleTag: a.roleTag } : {}),
    };
  });
}

export function toQueueTemplate(
  row: VideoTemplate | null,
  fallback: { id: string; title: string; suggestedStructureMode?: VideoStructureMode },
): QueueTemplateInput {
  if (row) {
    const dto = mapVideoTemplateDto(row);
    return {
      id: dto.id,
      slug: dto.slug,
      name: dto.name,
      category: dto.category,
      tagline: dto.tagline,
      styleGuideSummary: dto.styleGuideSummary,
      suggestedStructureMode: dto.suggestedStructureMode,
      videoCostCount: dto.videoCostCount,
      shortRule: dto.shortRule,
      fullSkillMd: dto.fullSkillMd,
    };
  }
  return {
    id: fallback.id,
    slug: 'free-creation',
    name: fallback.title.slice(0, 80),
    category: 'FREE_CREATE',
    tagline: '自由创意全能编排',
    styleGuideSummary: '忠实用户文案创意与实拍画面质感',
    suggestedStructureMode: fallback.suggestedStructureMode ?? 'SINGLE_CLIP',
    videoCostCount: 1,
    shortRule: '商业短视频标准实拍规范',
    fullSkillMd: `# ${fallback.title}\n商业短视频标准实拍规范`,
  };
}

export function extractPlanSegments(visualPlan: unknown, shotsFallback?: unknown): VisualSegment[] {
  const parsed = VisualPlanSchema.safeParse(visualPlan);
  if (parsed.success && parsed.data.segments.length > 0) {
    return parsed.data.segments;
  }
  const shots = WorkflowShotArraySchema.safeParse(shotsFallback);
  if (!shots.success) return [];
  return shots.data.map((s) => ({
    segmentIndex: s.segmentIndex,
    title: s.title,
    durationSec: s.durationSec,
    narration: s.narration,
    visualPrompt: s.visualPrompt,
    cameraHint: s.cameraHint,
    imagePrompt: s.imagePrompt,
    boundAssetId: null,
    selectedImageUrl: s.coverUrl,
  }));
}

export function extractExistingSegmentVideos(
  jobs: readonly GenerationJob[],
  shotsRaw?: unknown,
): string[] {
  const bySegment = new Map<number, string>();
  const shots = WorkflowShotArraySchema.safeParse(shotsRaw);
  if (shots.success) {
    for (const shot of shots.data) {
      if (shot.videoUrl) bySegment.set(shot.segmentIndex, shot.videoUrl);
    }
  }
  for (const job of jobs) {
    if (job.segmentIndex !== null && job.kind === 'VIDEO' && job.resultUrl) {
      bySegment.set(job.segmentIndex, job.resultUrl);
    }
  }
  return Array.from(bySegment.entries())
    .sort(([a], [b]) => a - b)
    .map(([, url]) => url);
}

export function buildQueueContext(params: {
  workflowId: string;
  userId: string;
  idempotencyKey: string;
  reservedVideos: number;
}): QueueExecutionContext {
  return {
    workflowId: params.workflowId,
    userId: params.userId,
    idempotencyKey: params.idempotencyKey,
    reservedVideos: params.reservedVideos,
  };
}

export async function enqueueWithRefundGuard(
  services: AppServices,
  payload: WorkflowQueuePayload,
  reservedVideos: number,
): Promise<void> {
  try {
    await services.queue.enqueueWorkflow(payload);
  } catch (err) {
    if (reservedVideos > 0) {
      await services.quota
        .refundVideos({
          userId: payload.userId,
          workflowId: payload.workflowId,
          idempotencyKey: `refund:${payload.idempotencyKey}`,
          count: reservedVideos,
          reason: '入队失败自动退还预扣视频次数',
        })
        .catch(() => undefined);
    }
    await services.prisma.workflow
      .update({
        where: { id: payload.workflowId },
        data: {
          status: 'FAILED',
          errorCode: 'SERVICE_UNAVAILABLE',
          errorMsg: '任务入队失败，预扣视频次数已自动退还。',
          ...(reservedVideos > 0 ? { refundedCount: { increment: reservedVideos } } : {}),
        },
      })
      .catch(() => undefined);
    throw err;
  }
}
