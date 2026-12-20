// Standalone talking-head smart-edit presets, programmatic overlay scripts, project DTOs, and inputs.
import { z } from 'zod';
import {
  OralEditStyleSchema,
  OralLayoutModeSchema,
  OralOverlayKindSchema,
  OralPresetCategorySchema,
  OralProjectStatusSchema,
  OralSilenceModeSchema,
} from '../enums.js';
import { ErrorCodeSchema } from '../errors.js';
import { MediaUrlSchema } from './media-url.js';
import { SubtitleConfigSchema } from './voice-subtitle.js';

export const OralKeepSegmentSchema = z
  .object({
    startSec: z.number().min(0),
    endSec: z.number().min(0),
    durationSec: z.number().min(0),
  })
  .refine((seg) => seg.endSec >= seg.startSec, {
    message: '片段结束时间不能小于开始时间',
  });
export type OralKeepSegment = z.infer<typeof OralKeepSegmentSchema>;

export const OralTranscriptSegmentSchema = z
  .object({
    startSec: z.number().min(0),
    endSec: z.number().min(0),
    text: z.string().trim().min(1).max(300),
  })
  .refine((seg) => seg.endSec >= seg.startSec, {
    message: '字幕结束时间不能小于开始时间',
  });
export type OralTranscriptSegment = z.infer<typeof OralTranscriptSegmentSchema>;

export const OralOverlayNodeSchema = z.object({
  label: z.string().trim().min(1).max(40),
  sub: z.string().trim().max(60).optional(),
});
export type OralOverlayNode = z.infer<typeof OralOverlayNodeSchema>;

export const OralOverlayMetricSchema = z.object({
  label: z.string().trim().min(1).max(40),
  value: z.string().trim().min(1).max(40),
  delta: z.string().trim().max(30).optional(),
});
export type OralOverlayMetric = z.infer<typeof OralOverlayMetricSchema>;

export const OralOverlayBulletSchema = z.object({
  text: z.string().trim().min(1).max(80),
  tone: z.enum(['positive', 'negative', 'neutral']).optional(),
});
export type OralOverlayBullet = z.infer<typeof OralOverlayBulletSchema>;

export const OralEditOverlaySchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    startSec: z.number().min(0),
    endSec: z.number().min(0),
    kind: OralOverlayKindSchema,
    placement: OralLayoutModeSchema.default('BOTTOM_CARD'),
    title: z.string().trim().min(1).max(60),
    language: z.string().trim().max(32).optional(),
    codeLines: z.array(z.string().max(120)).max(16).optional(),
    highlightLines: z.array(z.number().int().min(1).max(16)).max(16).optional(),
    nodes: z.array(OralOverlayNodeSchema).max(8).optional(),
    metrics: z.array(OralOverlayMetricSchema).max(6).optional(),
    bullets: z.array(OralOverlayBulletSchema).max(8).optional(),
    quote: z.string().trim().max(200).optional(),
    caption: z.string().trim().max(120).optional(),
  })
  .refine((overlay) => overlay.endSec > overlay.startSec, {
    message: '插卡结束时间必须大于开始时间',
  });
export type OralEditOverlay = z.infer<typeof OralEditOverlaySchema>;

export const OralEditScriptSchema = z.object({
  summaryTitle: z.string().trim().min(1).max(120),
  styleTheme: OralEditStyleSchema.default('TECH_DARK'),
  overlays: z.array(OralEditOverlaySchema).max(24).default([]),
  subtitles: z.array(OralTranscriptSegmentSchema).max(200).default([]),
});
export type OralEditScript = z.infer<typeof OralEditScriptSchema>;

export const OralEditPresetSchema = z.object({
  id: z.string().min(1),
  slug: z.string().trim().min(2).max(64).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(1).max(60),
  category: OralPresetCategorySchema,
  tagline: z.string().trim().max(160).default(''),
  visualStyle: OralEditStyleSchema.default('TECH_DARK'),
  layoutMode: OralLayoutModeSchema.default('BOTTOM_CARD'),
  systemPrompt: z.string().trim().min(10).max(8000),
  costCount: z.number().int().min(0).max(50).default(1),
  defaultCutSilence: z.boolean().default(true),
  defaultEnableSubtitle: z.boolean().default(true),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OralEditPreset = z.infer<typeof OralEditPresetSchema>;

export const CreateOralEditPresetInputSchema = OralEditPresetSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type CreateOralEditPresetInput = z.infer<typeof CreateOralEditPresetInputSchema>;

export const UpdateOralEditPresetInputSchema = CreateOralEditPresetInputSchema.omit({
  slug: true,
}).partial();
export type UpdateOralEditPresetInput = z.infer<typeof UpdateOralEditPresetInputSchema>;

export const OralEditProjectSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  presetId: z.string().min(1).nullable(),
  sourceAssetId: z.string().min(1),
  sourceVideoUrl: MediaUrlSchema,
  title: z.string().trim().min(1).max(120),
  status: OralProjectStatusSchema,
  progress: z.number().int().min(0).max(100),
  sourceDurationSec: z.number().min(0),
  trimmedDurationSec: z.number().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
  aspectRatio: z.string().trim().min(1).max(16),
  cutSilence: z.boolean(),
  silenceAggressiveness: OralSilenceModeSchema,
  keepSegments: z.array(OralKeepSegmentSchema).default([]),
  silenceRemovedSec: z.number().min(0).default(0),
  silenceCount: z.number().int().min(0).default(0),
  keyframeUrls: z.array(MediaUrlSchema).default([]),
  transcriptText: z.string().nullable().default(null),
  transcriptSegments: z.array(OralTranscriptSegmentSchema).default([]),
  visualStyle: OralEditStyleSchema,
  layoutMode: OralLayoutModeSchema,
  enableSubtitle: z.boolean(),
  subtitleConfig: SubtitleConfigSchema.nullable().default(null),
  customNote: z.string().nullable().default(null),
  editScript: OralEditScriptSchema.nullable().default(null),
  finalVideoUrl: MediaUrlSchema.nullable().default(null),
  coverUrl: MediaUrlSchema.nullable().default(null),
  costCount: z.number().int().min(0),
  refundedCount: z.number().int().min(0),
  errorCode: ErrorCodeSchema.nullable().default(null),
  errorMsg: z.string().nullable().default(null),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type OralEditProject = z.infer<typeof OralEditProjectSchema>;

export const ReanalyzeOralSilenceInputSchema = z.object({
  cutSilence: z.boolean().default(true),
  silenceAggressiveness: OralSilenceModeSchema.default('BALANCED'),
});
export type ReanalyzeOralSilenceInput = z.infer<typeof ReanalyzeOralSilenceInputSchema>;

export const GenerateOralEditScriptInputSchema = z.object({
  presetId: z.string().min(1),
  visualStyle: OralEditStyleSchema.optional(),
  layoutMode: OralLayoutModeSchema.optional(),
  transcriptText: z.string().trim().max(12000).optional(),
  customNote: z.string().trim().max(1000).optional(),
  cutSilence: z.boolean().optional(),
  silenceAggressiveness: OralSilenceModeSchema.optional(),
  enableSubtitle: z.boolean().optional(),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
});
export type GenerateOralEditScriptInput = z.infer<typeof GenerateOralEditScriptInputSchema>;

export const UpdateOralEditScriptInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  visualStyle: OralEditStyleSchema.optional(),
  layoutMode: OralLayoutModeSchema.optional(),
  enableSubtitle: z.boolean().optional(),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  transcriptText: z.string().trim().max(12000).optional(),
  customNote: z.string().trim().max(1000).nullable().optional(),
  editScript: OralEditScriptSchema,
});
export type UpdateOralEditScriptInput = z.infer<typeof UpdateOralEditScriptInputSchema>;

export const RenderOralEditInputSchema = z.object({
  presetId: z.string().min(1).optional(),
  visualStyle: OralEditStyleSchema.optional(),
  layoutMode: OralLayoutModeSchema.optional(),
  cutSilence: z.boolean().optional(),
  silenceAggressiveness: OralSilenceModeSchema.optional(),
  enableSubtitle: z.boolean().optional(),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  editScript: OralEditScriptSchema.optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type RenderOralEditInput = z.infer<typeof RenderOralEditInputSchema>;
