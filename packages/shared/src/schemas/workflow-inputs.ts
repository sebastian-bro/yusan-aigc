// Copy-first, dynamic visual planning, optional keyframe imaging, and video generation input schemas.
import { z } from 'zod';
import {
  AnnotationActionPresetSchema,
  AspectRatioSchema,
  VideoStructureModeSchema,
} from '../enums.js';
import { MediaUrlSchema } from './media-url.js';
import { SubtitleConfigSchema } from './voice-subtitle.js';

const HttpImageUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: '仅支持 http:// 或 https:// 图片链接' },
  );

export const ImportImageUrlsInputSchema = z.object({
  urls: z.array(HttpImageUrlSchema).min(1).max(8),
  roleTag: z.string().trim().min(1).max(40).optional(),
});
export type ImportImageUrlsInput = z.infer<typeof ImportImageUrlsInputSchema>;

export const UpdateAssetInputSchema = z.object({
  roleTag: z.string().trim().min(1).max(40),
});
export type UpdateAssetInput = z.infer<typeof UpdateAssetInputSchema>;

export const VisualSegmentSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  title: z.string().trim().min(1).max(80),
  durationSec: z.number().int().min(2).max(60),
  narration: z.string().trim().max(800).default(''),
  visualPrompt: z.string().trim().min(1).max(1500),
  cameraHint: z.string().trim().max(240).default('平滑稳态运镜'),
  imagePrompt: z.string().trim().min(1).max(1500),
  boundAssetId: z.string().min(1).nullable().optional(),
  selectedImageUrl: MediaUrlSchema.nullable().optional(),
  endImageUrl: MediaUrlSchema.nullable().optional(),
  referenceImageUrls: z.array(MediaUrlSchema).max(6).optional(),
});
export type VisualSegment = z.infer<typeof VisualSegmentSchema>;

export const BindSegmentImageInputSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  imageUrl: MediaUrlSchema.nullable(),
  role: z.enum(['FIRST_FRAME', 'LAST_FRAME']).default('FIRST_FRAME'),
  boundAssetId: z.string().min(1).nullable().optional(),
  segments: z.array(VisualSegmentSchema).min(1).max(12).optional(),
});
export type BindSegmentImageInput = z.infer<typeof BindSegmentImageInputSchema>;

export const VisualPlanSchema = z.object({
  structureMode: VideoStructureModeSchema,
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  totalDurationSec: z.number().int().min(2).max(480),
  summary: z.string().trim().max(1200),
  segments: z.array(VisualSegmentSchema).min(1).max(12),
});
export type VisualPlan = z.infer<typeof VisualPlanSchema>;

export const TrafficPackSchema = z.object({
  viralTitles: z.array(z.string().trim().min(1).max(120)).min(1).max(6),
  cityHashtags: z.array(z.string().trim().min(1).max(40)).max(15),
  pinnedCommentHook: z.string().trim().max(240),
});
export type TrafficPack = z.infer<typeof TrafficPackSchema>;

export const AnnotationBoxSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.01).max(1),
    height: z.number().min(0.01).max(1),
    label: z.string().trim().max(60).optional(),
  })
  .refine((box) => box.x + box.width <= 1.0001 && box.y + box.height <= 1.0001, {
    message: 'Annotation box exceeds normalized image bounds',
  });
export type AnnotationBox = z.infer<typeof AnnotationBoxSchema>;

export const GenerateCopyInputSchema = z.object({
  workflowId: z.string().min(1).optional(),
  templateId: z.string().min(1),
  userIdea: z.string().trim().max(3000).optional(),
  businessName: z.string().trim().max(80).optional(),
  productHighlights: z.string().trim().max(300).optional(),
  promoHook: z.string().trim().max(160).optional(),
  sourceAssetIds: z.array(z.string().min(1)).max(8).default([]),
  selectedMenuItemIds: z.array(z.string().min(1)).max(20).default([]),
  mode: z.enum(['GENERATE', 'POLISH', 'REWRITE', 'SAVE_DRAFT']).default('GENERATE'),
});
export type GenerateCopyInput = z.infer<typeof GenerateCopyInputSchema>;

export const SaveCopyInputSchema = z.object({
  copyText: z.string().trim().min(1).max(4000),
  copyHook: z.string().trim().max(300).optional(),
  trafficPack: TrafficPackSchema.optional(),
});
export type SaveCopyInput = z.infer<typeof SaveCopyInputSchema>;

export const BuildVisualPlanInputSchema = z.object({
  copyText: z.string().trim().min(1).max(4000),
  structureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  segmentCount: z.number().int().min(1).max(12).optional(),
  sourceAssetIds: z.array(z.string().min(1)).max(8).optional(),
  polishExistingSegments: z.array(VisualSegmentSchema).min(1).max(8).optional(),
  instruction: z.string().trim().max(600).optional(),
  rescueBlurryPhotos: z.boolean().default(true),
});
export type BuildVisualPlanInput = z.infer<typeof BuildVisualPlanInputSchema>;

export const GenerateImagesInputSchema = z.object({
  segmentIndexes: z.array(z.number().int().min(1).max(12)).max(12).optional(),
  sourceAssetIds: z.array(z.string().min(1)).max(8).optional(),
  segments: z.array(VisualSegmentSchema).min(1).max(12).optional(),
  countPerSegment: z.number().int().min(1).max(4).default(2),
  aspectRatio: AspectRatioSchema,
});
export type GenerateImagesInput = z.infer<typeof GenerateImagesInputSchema>;

export const RefineImageInputSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  sourceImageUrl: MediaUrlSchema,
  boxes: z.array(AnnotationBoxSchema).min(1).max(8),
  menuItemIds: z.array(z.string().min(1)).max(8).default([]),
  instruction: z.string().trim().max(300).optional(),
});
export type RefineImageInput = z.infer<typeof RefineImageInputSchema>;

export const GenerateVideoInputSchema = z.object({
  workflowId: z.string().min(1).optional(),
  templateId: z.string().min(1),
  copyText: z.string().trim().max(4000).optional(),
  userIdea: z.string().trim().max(3000).optional(),
  businessName: z.string().trim().max(80).optional(),
  productHighlights: z.string().trim().max(300).optional(),
  promoHook: z.string().trim().max(160).optional(),
  sourceAssetIds: z.array(z.string().min(1)).max(8).default([]),
  selectedMenuItemIds: z.array(z.string().min(1)).max(20).default([]),
  structureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  segmentCount: z.number().int().min(1).max(12).optional(),
  generateKeyframes: z.boolean().default(false),
  rescueBlurryPhotos: z.boolean().default(true),
  confirmedSegments: z.array(VisualSegmentSchema).min(1).max(12).optional(),
  selectedSegmentImageUrls: z
    .record(z.string().regex(/^[1-9][0-9]?$/), MediaUrlSchema)
    .optional(),
  trafficPack: TrafficPackSchema.optional(),
  batchCount: z.number().int().min(1).max(4).default(1),
  enableAudio: z.boolean().default(true),
  enableSubtitle: z.boolean().default(true),
  voiceProfileId: z.string().nullable().optional().default(null),
  subtitleConfig: SubtitleConfigSchema.nullable().optional().default(null),
  bgmUrl: MediaUrlSchema.nullable().optional(),
  endingCardText: z.string().trim().max(80).nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type GenerateVideoInput = z.infer<typeof GenerateVideoInputSchema>;

export const RefineVideoShotInputSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  frameTimestampSec: z.number().min(0).max(480).optional(),
  boxes: z.array(AnnotationBoxSchema).min(1).max(8),
  actionPreset: AnnotationActionPresetSchema.default('CUSTOM'),
  menuItemIds: z.array(z.string().min(1)).max(8).default([]),
  instruction: z.string().trim().max(300).optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type RefineVideoShotInput = z.infer<typeof RefineVideoShotInputSchema>;

export const RerollShotInputSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  customPrompt: z.string().trim().max(1200).optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type RerollShotInput = z.infer<typeof RerollShotInputSchema>;

export const ViralFissionInputSchema = z.object({
  count: z.number().int().min(1).max(4),
  varyHook: z.boolean().default(true),
  varyCamera: z.boolean().default(true),
  varyStyle: z.boolean().default(false),
  varyVoiceover: z.boolean().default(true),
  idempotencyKey: z.string().trim().min(8).max(120),
});
export type ViralFissionInput = z.infer<typeof ViralFissionInputSchema>;
