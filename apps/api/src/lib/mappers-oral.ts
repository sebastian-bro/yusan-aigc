// Pure DTO mappers and timeline-clamping helpers for OralEditPreset and OralEditProject records.
import type {
  OralEditPreset as PrismaOralEditPreset,
  OralEditProject as PrismaOralEditProject,
} from '@prisma/client';
import {
  ErrorCodeSchema,
  OralEditScriptSchema,
  OralEditStyleSchema,
  OralKeepSegmentSchema,
  OralLayoutModeSchema,
  OralPresetCategorySchema,
  OralProjectStatusSchema,
  OralSilenceModeSchema,
  OralTranscriptSegmentSchema,
  SubtitleConfigSchema,
  type OralEditOverlay,
  type OralEditPreset,
  type OralEditProject,
  type OralEditScript,
  type OralEditStyle,
  type OralTranscriptSegment,
} from '@yusan/shared';
import { z } from 'zod';

const StringArraySchema = z.array(z.string());
const KeepSegmentsSchema = z.array(OralKeepSegmentSchema);
const TranscriptSegmentsSchema = z.array(OralTranscriptSegmentSchema);

const round2 = (value: number): number => Math.round(value * 100) / 100;

export function mapOralPresetDto(row: PrismaOralEditPreset): OralEditPreset {
  const category = OralPresetCategorySchema.safeParse(row.category);
  const visualStyle = OralEditStyleSchema.safeParse(row.visualStyle);
  const layoutMode = OralLayoutModeSchema.safeParse(row.layoutMode);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: category.success ? category.data : 'TECH_CODE',
    tagline: row.tagline,
    visualStyle: visualStyle.success ? visualStyle.data : 'TECH_DARK',
    layoutMode: layoutMode.success ? layoutMode.data : 'BOTTOM_CARD',
    systemPrompt: row.systemPrompt,
    costCount: row.costCount,
    defaultCutSilence: row.defaultCutSilence,
    defaultEnableSubtitle: row.defaultEnableSubtitle,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapOralProjectDto(row: PrismaOralEditProject): OralEditProject {
  const status = OralProjectStatusSchema.safeParse(row.status);
  const silenceMode = OralSilenceModeSchema.safeParse(row.silenceAggressiveness);
  const style = OralEditStyleSchema.safeParse(row.visualStyle);
  const layout = OralLayoutModeSchema.safeParse(row.layoutMode);
  const keepSegments = KeepSegmentsSchema.safeParse(row.keepSegments);
  const keyframeUrls = StringArraySchema.safeParse(row.keyframeUrls);
  const transcriptSegments = TranscriptSegmentsSchema.safeParse(row.transcriptSegments);
  const subtitleConfig = SubtitleConfigSchema.safeParse(row.subtitleConfig);
  const editScript = OralEditScriptSchema.safeParse(row.editScript);
  const errorCode = ErrorCodeSchema.safeParse(row.errorCode);
  return {
    id: row.id,
    userId: row.userId,
    presetId: row.presetId,
    sourceAssetId: row.sourceAssetId,
    sourceVideoUrl: row.sourceVideoUrl,
    title: row.title,
    status: status.success ? status.data : 'ANALYZED',
    progress: row.progress,
    sourceDurationSec: row.sourceDurationSec,
    trimmedDurationSec: row.trimmedDurationSec,
    width: row.width,
    height: row.height,
    aspectRatio: row.aspectRatio,
    cutSilence: row.cutSilence,
    silenceAggressiveness: silenceMode.success ? silenceMode.data : 'BALANCED',
    keepSegments: keepSegments.success ? keepSegments.data : [],
    silenceRemovedSec: row.silenceRemovedSec,
    silenceCount: row.silenceCount,
    keyframeUrls: keyframeUrls.success ? keyframeUrls.data : [],
    transcriptText: row.transcriptText,
    transcriptSegments: transcriptSegments.success ? transcriptSegments.data : [],
    visualStyle: style.success ? style.data : 'TECH_DARK',
    layoutMode: layout.success ? layout.data : 'BOTTOM_CARD',
    enableSubtitle: row.enableSubtitle,
    subtitleConfig: subtitleConfig.success ? subtitleConfig.data : null,
    customNote: row.customNote,
    editScript: editScript.success ? editScript.data : null,
    finalVideoUrl: row.finalVideoUrl,
    coverUrl: row.coverUrl,
    costCount: row.costCount,
    refundedCount: row.refundedCount,
    errorCode: errorCode.success ? errorCode.data : null,
    errorMsg: row.errorMsg,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function clampOralEditScript(
  script: OralEditScript,
  maxDurationSec: number,
  fallbackStyle: OralEditStyle,
): OralEditScript {
  const limit = Math.max(0.5, Number.isFinite(maxDurationSec) ? maxDurationSec : 60);
  const overlays: OralEditOverlay[] = [];
  for (const item of script.overlays) {
    const startSec = round2(Math.max(0, Math.min(limit - 0.1, item.startSec)));
    const endSec = round2(Math.max(0, Math.min(limit, item.endSec)));
    if (endSec > startSec + 0.05) {
      overlays.push({ ...item, startSec, endSec });
    }
  }
  const subtitles: OralTranscriptSegment[] = [];
  for (const sub of script.subtitles) {
    const startSec = round2(Math.max(0, Math.min(limit, sub.startSec)));
    const endSec = round2(Math.max(startSec, Math.min(limit, sub.endSec)));
    if (endSec > startSec && sub.text.trim().length > 0) {
      subtitles.push({ startSec, endSec, text: sub.text.trim().slice(0, 300) });
    }
  }
  return {
    summaryTitle: script.summaryTitle.trim().slice(0, 120) || '口播智能剪辑方案',
    styleTheme: script.styleTheme ?? fallbackStyle,
    overlays: overlays.slice(0, 24),
    subtitles: subtitles.slice(0, 200),
  };
}
