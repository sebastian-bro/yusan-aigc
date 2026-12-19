// Dynamic SINGLE_CLIP and MULTI_SEGMENT Zod job payload contracts for yusan-workflows.
import { z } from 'zod';
import {
  AnnotationActionPresetSchema,
  AnnotationBoxSchema,
  AspectRatioSchema,
  AssetKindSchema,
  MediaUrlSchema,
  MenuItemSchema,
  SubtitleConfigSchema,
  TemplateCategorySchema,
  TrafficPackSchema,
  VideoStructureModeSchema,
  VisualSegmentSchema,
  type TrafficPack,
} from '@yusan/shared';

export { TrafficPackSchema, type TrafficPack };

export const WORKFLOW_QUEUE_NAME = 'yusan-workflows';
export const DEFAULT_BULL_PREFIX = 'yusan:bull';

export const WORKER_JOB_TYPES = [
  'video_generate',
  'shot_refine',
  'shot_reroll',
  'viral_fission',
] as const;
export const WorkerJobTypeSchema = z.enum(WORKER_JOB_TYPES);
export type WorkerJobType = z.infer<typeof WorkerJobTypeSchema>;

export const SourceAssetInputSchema = z.object({
  id: z.string().min(1),
  publicUrl: MediaUrlSchema,
  storageKey: z.string().min(1),
  kind: AssetKindSchema.default('IMAGE'),
  mimeType: z.string().min(1).default('image/jpeg'),
  roleTag: z.string().trim().max(60).optional(),
});
export type SourceAssetInput = z.infer<typeof SourceAssetInputSchema>;

export const CompilableTemplateSchema = z.object({
  id: z.string().min(1),
  slug: z.string().trim().min(2).max(60),
  name: z.string().trim().min(1).max(80),
  category: TemplateCategorySchema,
  tagline: z.string().trim().max(160).default(''),
  styleGuideSummary: z.string().trim().min(1).max(300),
  suggestedStructureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  videoCostCount: z.number().int().min(1).max(10).default(1),
  shortRule: z.string().trim().min(1).max(600),
  fullSkillMd: z.string().trim().min(1).max(12000),
});
export type CompilableTemplateInput = z.infer<typeof CompilableTemplateSchema>;

export const SelectedSegmentImageMapSchema = z
  .record(z.string().regex(/^[1-9][0-9]?$/), MediaUrlSchema)
  .default({});
export type SelectedSegmentImageMap = z.infer<typeof SelectedSegmentImageMapSchema>;

export const JobExecutionContextSchema = z.object({
  workflowId: z.string().min(1),
  userId: z.string().min(1),
  idempotencyKey: z.string().trim().min(8).max(120),
  reservedVideos: z.number().int().min(0).default(1),
});
export type JobExecutionContext = z.infer<typeof JobExecutionContextSchema>;

export const VideoGenerateJobPayloadSchema = JobExecutionContextSchema.extend({
  jobType: z.literal('video_generate'),
  structureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  segmentCount: z.number().int().min(1).max(12).optional(),
  sourceAssets: z.array(SourceAssetInputSchema).max(8).default([]),
  template: CompilableTemplateSchema,
  menuItems: z.array(MenuItemSchema).default([]),
  copyText: z.string().trim().max(4000).optional(),
  userIdea: z.string().trim().max(3000).optional(),
  businessName: z.string().trim().max(80).optional(),
  productHighlights: z.string().trim().max(300).optional(),
  promoHook: z.string().trim().max(160).optional(),
  rescueBlurryPhotos: z.boolean().default(true),
  confirmedSegments: z.array(VisualSegmentSchema).min(1).max(12).optional(),
  selectedSegmentImageUrls: SelectedSegmentImageMapSchema,
  trafficPack: TrafficPackSchema.optional(),
  enableAudio: z.boolean().default(true),
  enableSubtitle: z.boolean().default(true),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  generateKeyframes: z.boolean().default(false),
  voiceId: z.string().trim().max(120).optional(),
  bgmUrl: MediaUrlSchema.optional(),
  endingCardText: z.string().trim().max(160).optional(),
  variationSeed: z.number().int().min(0).max(999999).optional(),
});
export type VideoGenerateJobPayload = z.infer<typeof VideoGenerateJobPayloadSchema>;

export const ShotRefineJobPayloadSchema = JobExecutionContextSchema.extend({
  jobType: z.literal('shot_refine'),
  segmentIndex: z.number().int().min(1).max(12),
  frameTimestampSec: z.number().min(0).max(480).optional(),
  boxes: z.array(AnnotationBoxSchema).min(1).max(8),
  actionPreset: AnnotationActionPresetSchema.default('CUSTOM'),
  fixMenuItems: z.array(MenuItemSchema).max(8).default([]),
  instruction: z.string().trim().max(300).optional(),
  originalSegment: VisualSegmentSchema,
  allSegments: z.array(VisualSegmentSchema).min(1).max(12),
  existingSegmentVideos: z.array(MediaUrlSchema).max(12).default([]),
  referenceImageUrl: MediaUrlSchema.optional(),
  aspectRatio: AspectRatioSchema,
  generateKeyframe: z.boolean().default(true),
  enableAudio: z.boolean().default(false),
  enableSubtitle: z.boolean().default(true),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  voiceId: z.string().trim().max(120).optional(),
  bgmUrl: MediaUrlSchema.optional(),
  endingCardText: z.string().trim().max(160).optional(),
});
export type ShotRefineJobPayload = z.infer<typeof ShotRefineJobPayloadSchema>;

export const ShotRerollJobPayloadSchema = JobExecutionContextSchema.extend({
  jobType: z.literal('shot_reroll'),
  segmentIndex: z.number().int().min(1).max(12),
  segment: VisualSegmentSchema,
  allSegments: z.array(VisualSegmentSchema).min(1).max(12),
  existingSegmentVideos: z.array(MediaUrlSchema).max(12).default([]),
  referenceImageUrl: MediaUrlSchema.optional(),
  customPrompt: z.string().trim().max(1200).optional(),
  aspectRatio: AspectRatioSchema,
  seed: z.number().int().min(0).max(2147483647).optional(),
  enableAudio: z.boolean().default(false),
  enableSubtitle: z.boolean().default(true),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  voiceId: z.string().trim().max(120).optional(),
  bgmUrl: MediaUrlSchema.optional(),
  endingCardText: z.string().trim().max(160).optional(),
});
export type ShotRerollJobPayload = z.infer<typeof ShotRerollJobPayloadSchema>;

export const ViralFissionJobPayloadSchema = JobExecutionContextSchema.extend({
  jobType: z.literal('viral_fission'),
  sourceWorkflowId: z.string().min(1),
  variantIndex: z.number().int().min(1).max(4).default(1),
  variantCount: z.number().int().min(1).max(4).default(1),
  variantWorkflowIds: z.array(z.string().min(1)).max(4).default([]),
  varyHook: z.boolean().default(true),
  varyCamera: z.boolean().default(true),
  varyStyle: z.boolean().default(false),
  varyVoiceover: z.boolean().default(true),
  structureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  segmentCount: z.number().int().min(1).max(12).optional(),
  sourceAssets: z.array(SourceAssetInputSchema).max(8).default([]),
  template: CompilableTemplateSchema,
  menuItems: z.array(MenuItemSchema).default([]),
  copyText: z.string().trim().max(4000).optional(),
  businessName: z.string().trim().max(80).optional(),
  productHighlights: z.string().trim().max(300).optional(),
  promoHook: z.string().trim().max(160).optional(),
  enableAudio: z.boolean().default(true),
  enableSubtitle: z.boolean().default(true),
  subtitleConfig: SubtitleConfigSchema.nullable().optional(),
  voiceId: z.string().trim().max(120).optional(),
  rescueBlurryPhotos: z.boolean().default(false),
  bgmUrl: MediaUrlSchema.optional(),
  endingCardText: z.string().trim().max(160).optional(),
});
export type ViralFissionJobPayload = z.infer<typeof ViralFissionJobPayloadSchema>;

export const WorkerJobPayloadSchema = z.discriminatedUnion('jobType', [
  VideoGenerateJobPayloadSchema,
  ShotRefineJobPayloadSchema,
  ShotRerollJobPayloadSchema,
  ViralFissionJobPayloadSchema,
]);
export type WorkerJobPayload = z.infer<typeof WorkerJobPayloadSchema>;

export function parseWorkerJobPayload(raw: unknown): WorkerJobPayload {
  return WorkerJobPayloadSchema.parse(raw);
}
