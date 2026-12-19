// Dynamic SINGLE_CLIP and MULTI_SEGMENT BullMQ job payload contracts aligned 1:1 with @yusan/worker.
import type {
  AnnotationActionPreset,
  AnnotationBox,
  AspectRatio,
  AssetKind,
  MenuItem,
  SubtitleConfig,
  TemplateCategory,
  TrafficPack,
  VideoStructureMode,
  VisualSegment,
} from '@yusan/shared';

export type WorkerJobType =
  | 'video_generate'
  | 'shot_refine'
  | 'shot_reroll'
  | 'viral_fission';

export interface QueueSourceAssetInput {
  id: string;
  publicUrl: string;
  storageKey: string;
  kind: AssetKind;
  mimeType: string;
  roleTag?: string;
}

export interface QueueTemplateInput {
  id: string;
  slug: string;
  name: string;
  category: TemplateCategory;
  tagline: string;
  styleGuideSummary: string;
  suggestedStructureMode: VideoStructureMode;
  videoCostCount: number;
  shortRule: string;
  fullSkillMd: string;
}

export interface QueueExecutionContext {
  workflowId: string;
  userId: string;
  idempotencyKey: string;
  reservedVideos: number;
}

export interface VideoGenerateQueuePayload extends QueueExecutionContext {
  jobType: 'video_generate';
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  sourceAssets: QueueSourceAssetInput[];
  template: QueueTemplateInput;
  menuItems: MenuItem[];
  copyText?: string;
  userIdea?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  rescueBlurryPhotos: boolean;
  confirmedSegments?: VisualSegment[];
  selectedSegmentImageUrls: Record<string, string>;
  trafficPack?: TrafficPack;
  enableAudio: boolean;
  enableSubtitle: boolean;
  generateKeyframes: boolean;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
  variationSeed?: number;
}

export interface ShotRefineQueuePayload extends QueueExecutionContext {
  jobType: 'shot_refine';
  segmentIndex: number;
  frameTimestampSec?: number;
  boxes: AnnotationBox[];
  actionPreset: AnnotationActionPreset;
  fixMenuItems: MenuItem[];
  instruction?: string;
  originalSegment: VisualSegment;
  allSegments: VisualSegment[];
  existingSegmentVideos: string[];
  referenceImageUrl?: string;
  aspectRatio: AspectRatio;
  generateKeyframe: boolean;
  enableAudio: boolean;
  enableSubtitle: boolean;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
}

export interface ShotRerollQueuePayload extends QueueExecutionContext {
  jobType: 'shot_reroll';
  segmentIndex: number;
  segment: VisualSegment;
  allSegments: VisualSegment[];
  existingSegmentVideos: string[];
  referenceImageUrl?: string;
  customPrompt?: string;
  aspectRatio: AspectRatio;
  seed?: number;
  enableAudio: boolean;
  enableSubtitle: boolean;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
}

export interface ViralFissionQueuePayload extends QueueExecutionContext {
  jobType: 'viral_fission';
  sourceWorkflowId: string;
  variantIndex: number;
  variantCount: number;
  variantWorkflowIds: string[];
  varyHook: boolean;
  varyCamera: boolean;
  varyStyle: boolean;
  varyVoiceover: boolean;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  segmentCount?: number;
  sourceAssets: QueueSourceAssetInput[];
  template: QueueTemplateInput;
  menuItems: MenuItem[];
  copyText?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  enableAudio: boolean;
  enableSubtitle: boolean;
  rescueBlurryPhotos: boolean;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
}

export type WorkflowQueuePayload =
  | VideoGenerateQueuePayload
  | ShotRefineQueuePayload
  | ShotRerollQueuePayload
  | ViralFissionQueuePayload;
