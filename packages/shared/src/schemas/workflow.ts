// User-owned assets, keyframe image options, workflow detail DTOs, and SSE progress schemas.
import { z } from 'zod';
import {
  AspectRatioSchema,
  AssetKindSchema,
  JobStatusSchema,
  ShotJobTypeSchema,
  VideoStructureModeSchema,
  WorkflowStatusSchema,
} from '../enums.js';
import { ErrorCodeSchema } from '../errors.js';
import { MediaUrlSchema } from './media-url.js';
import { SubtitleConfigSchema } from './voice-subtitle.js';
import { TrafficPackSchema, VisualPlanSchema } from './workflow-inputs.js';

export * from './workflow-inputs.js';

export const VlmImageTagsSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  category: z.string().trim().min(1).max(80),
  colors: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  lighting: z.string().trim().max(120).default('自然柔光'),
  composition: z.string().trim().max(120).default('主体居中特写'),
  textures: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  mood: z.string().trim().max(80).default('真实有吸引力'),
  suggestedSellingPoints: z.array(z.string().trim().min(1).max(80)).max(8).default([]),
  qualityScore: z.number().min(0).max(100).default(85),
  rawSummary: z.string().trim().max(600).default(''),
});
export type VlmImageTags = z.infer<typeof VlmImageTagsSchema>;

export const AssetSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  kind: AssetKindSchema,
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  sizeBytes: z.number().int().min(1),
  storageKey: z.string().min(1),
  publicUrl: MediaUrlSchema,
  roleTag: z.string().trim().max(40).nullable().default(null),
  vlmTags: VlmImageTagsSchema.nullable().default(null),
  width: z.number().int().min(1).nullable().default(null),
  height: z.number().int().min(1).nullable().default(null),
  durationSec: z.number().min(0).nullable().default(null),
  createdAt: z.string().datetime(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const GeneratedImageOptionSchema = z.object({
  id: z.string().min(1),
  segmentIndex: z.number().int().min(1).max(12),
  imageUrl: MediaUrlSchema,
  prompt: z.string(),
  selected: z.boolean().default(false),
  createdAt: z.string().datetime(),
});
export type GeneratedImageOption = z.infer<typeof GeneratedImageOptionSchema>;

export const JobRecordSchema = z.object({
  id: z.string().min(1),
  workflowId: z.string().min(1),
  type: ShotJobTypeSchema,
  segmentIndex: z.number().int().min(1).max(12).nullable(),
  status: JobStatusSchema,
  progress: z.number().int().min(0).max(100),
  channelId: z.string().nullable(),
  modelUsed: z.string().nullable(),
  promptFinal: z.string().nullable(),
  displayPrompt: z.string().nullable(),
  resultUrl: MediaUrlSchema.nullable(),
  errorMsg: z.string().nullable(),
  durationMs: z.number().int().min(0).nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type JobRecord = z.infer<typeof JobRecordSchema>;

export const WorkflowShotSchema = z.object({
  segmentIndex: z.number().int().min(1).max(12),
  title: z.string().min(1),
  durationSec: z.number().int().min(2).max(60),
  narration: z.string(),
  visualPrompt: z.string(),
  cameraHint: z.string(),
  imagePrompt: z.string(),
  status: JobStatusSchema,
  videoUrl: MediaUrlSchema.nullable(),
  coverUrl: MediaUrlSchema.nullable(),
  audioUrl: MediaUrlSchema.nullable(),
});
export type WorkflowShot = z.infer<typeof WorkflowShotSchema>;

export const WorkflowSummarySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  title: z.string().min(1),
  status: WorkflowStatusSchema,
  structureMode: VideoStructureModeSchema,
  aspectRatio: AspectRatioSchema,
  clipDurationSec: z.number().int().min(2).max(60),
  targetDurationSec: z.number().int().min(2).max(480),
  progress: z.number().int().min(0).max(100),
  coverUrl: MediaUrlSchema.nullable(),
  finalVideoUrl: MediaUrlSchema.nullable(),
  videoCostCount: z.number().int().min(0),
  refundedCount: z.number().int().min(0),
  parentWorkflowId: z.string().nullable(),
  unseen: z.boolean(),
  starred: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type WorkflowSummary = z.infer<typeof WorkflowSummarySchema>;

export const WorkflowDetailSchema = WorkflowSummarySchema.extend({
  templateId: z.string().nullable(),
  copyText: z.string().nullable().default(null),
  copyHook: z.string().nullable().default(null),
  businessName: z.string().nullable().default(null),
  productHighlights: z.string().nullable().default(null),
  promoHook: z.string().nullable().default(null),
  selectedMenuItemIds: z.array(z.string().min(1)).default([]),
  sourceAssetIds: z.array(z.string().min(1)).default([]),
  voiceProfileId: z.string().nullable().optional().default(null),
  subtitleConfig: SubtitleConfigSchema.nullable().optional().default(null),
  sourceAssets: z.array(AssetSchema),
  vlmTags: VlmImageTagsSchema.nullable(),
  visualPlan: VisualPlanSchema.nullable().default(null),
  generatedImages: z.array(GeneratedImageOptionSchema).default([]),
  trafficPack: TrafficPackSchema.nullable(),
  shots: z.array(WorkflowShotSchema),
  jobs: z.array(JobRecordSchema),
  errorCode: ErrorCodeSchema.nullable(),
  errorMsg: z.string().nullable(),
});
export type WorkflowDetail = z.infer<typeof WorkflowDetailSchema>;

export const WorkflowProgressEventSchema = z.object({
  workflowId: z.string().min(1),
  jobId: z.string().min(1).optional(),
  status: WorkflowStatusSchema,
  jobStatus: JobStatusSchema.optional(),
  stage: z.string().min(1).max(60),
  progress: z.number().int().min(0).max(100),
  messageZh: z.string().min(1).max(240),
  segmentIndex: z.number().int().min(1).max(12).optional(),
  outputUrl: MediaUrlSchema.optional(),
  coverUrl: MediaUrlSchema.optional(),
  errorCode: ErrorCodeSchema.optional(),
  timestamp: z.string().datetime(),
});
export type WorkflowProgressEvent = z.infer<typeof WorkflowProgressEventSchema>;
