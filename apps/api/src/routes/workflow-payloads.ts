// Pure BullMQ job payload builders mapping workflow records to @yusan/worker 4-job union contracts.
import type { MediaAsset, VideoTemplate } from '@prisma/client';
import type {
  AnnotationActionPreset,
  AnnotationBox,
  AspectRatio,
  MenuItem,
  SubtitleConfig,
  TrafficPack,
  VideoStructureMode,
  VisualSegment,
} from '@yusan/shared';
import type {
  QueueExecutionContext,
  ShotRefineQueuePayload,
  ShotRerollQueuePayload,
  VideoGenerateQueuePayload,
  ViralFissionQueuePayload,
} from '../services/queue-contracts.js';
import { toQueueSourceAssets, toQueueTemplate } from './workflow-queue-builder.js';

export interface VideoGeneratePayloadInput {
  ctx: QueueExecutionContext;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  assets: readonly MediaAsset[];
  templateRow: VideoTemplate | null;
  fallbackTemplate: { id: string; title: string; suggestedStructureMode?: VideoStructureMode };
  menuItems: MenuItem[];
  copyText?: string;
  userIdea?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  rescueBlurryPhotos: boolean;
  confirmedSegments?: VisualSegment[];
  selectedSegmentImageUrls?: Record<string, string>;
  trafficPack?: TrafficPack;
  enableAudio: boolean;
  enableSubtitle: boolean;
  generateKeyframes?: boolean;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
  bgmUrl?: string;
  endingCardText?: string;
  variationSeed?: number;
}

export function buildVideoGeneratePayload(input: VideoGeneratePayloadInput): VideoGenerateQueuePayload {
  return {
    ...input.ctx,
    jobType: 'video_generate',
    structureMode: input.structureMode,
    aspectRatio: input.aspectRatio,
    clipDurationSec: input.clipDurationSec,
    sourceAssets: toQueueSourceAssets(input.assets),
    template: toQueueTemplate(input.templateRow, input.fallbackTemplate),
    menuItems: input.menuItems,
    ...(input.copyText ? { copyText: input.copyText } : {}),
    ...(input.userIdea ? { userIdea: input.userIdea } : {}),
    ...(input.businessName ? { businessName: input.businessName } : {}),
    ...(input.productHighlights ? { productHighlights: input.productHighlights } : {}),
    ...(input.promoHook ? { promoHook: input.promoHook } : {}),
    rescueBlurryPhotos: input.rescueBlurryPhotos,
    ...(input.confirmedSegments ? { confirmedSegments: input.confirmedSegments } : {}),
    selectedSegmentImageUrls: input.selectedSegmentImageUrls ?? {},
    ...(input.trafficPack ? { trafficPack: input.trafficPack } : {}),
    enableAudio: input.enableAudio,
    enableSubtitle: input.enableSubtitle,
    generateKeyframes: input.generateKeyframes ?? false,
    ...(input.voiceId ? { voiceId: input.voiceId } : {}),
    ...(input.subtitleConfig !== undefined ? { subtitleConfig: input.subtitleConfig } : {}),
    ...(input.bgmUrl ? { bgmUrl: input.bgmUrl } : {}),
    ...(input.endingCardText ? { endingCardText: input.endingCardText } : {}),
    ...(input.variationSeed !== undefined ? { variationSeed: input.variationSeed } : {}),
  };
}

export function buildShotRefinePayload(input: {
  ctx: QueueExecutionContext;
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
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
}): ShotRefineQueuePayload {
  return {
    ...input.ctx,
    jobType: 'shot_refine',
    segmentIndex: input.segmentIndex,
    ...(input.frameTimestampSec !== undefined ? { frameTimestampSec: input.frameTimestampSec } : {}),
    boxes: input.boxes,
    actionPreset: input.actionPreset,
    fixMenuItems: input.fixMenuItems,
    ...(input.instruction ? { instruction: input.instruction } : {}),
    originalSegment: input.originalSegment,
    allSegments: input.allSegments,
    existingSegmentVideos: input.existingSegmentVideos,
    ...(input.referenceImageUrl ? { referenceImageUrl: input.referenceImageUrl } : {}),
    aspectRatio: input.aspectRatio,
    generateKeyframe: true,
    enableAudio: false,
    enableSubtitle: true,
    ...(input.voiceId ? { voiceId: input.voiceId } : {}),
    ...(input.subtitleConfig !== undefined ? { subtitleConfig: input.subtitleConfig } : {}),
  };
}

export function buildShotRerollPayload(input: {
  ctx: QueueExecutionContext;
  segmentIndex: number;
  segment: VisualSegment;
  allSegments: VisualSegment[];
  existingSegmentVideos: string[];
  referenceImageUrl?: string;
  customPrompt?: string;
  aspectRatio: AspectRatio;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
}): ShotRerollQueuePayload {
  return {
    ...input.ctx,
    jobType: 'shot_reroll',
    segmentIndex: input.segmentIndex,
    segment: input.segment,
    allSegments: input.allSegments,
    existingSegmentVideos: input.existingSegmentVideos,
    ...(input.referenceImageUrl ? { referenceImageUrl: input.referenceImageUrl } : {}),
    ...(input.customPrompt ? { customPrompt: input.customPrompt } : {}),
    aspectRatio: input.aspectRatio,
    enableAudio: false,
    enableSubtitle: true,
    ...(input.voiceId ? { voiceId: input.voiceId } : {}),
    ...(input.subtitleConfig !== undefined ? { subtitleConfig: input.subtitleConfig } : {}),
  };
}

export interface ViralFissionPayloadInput {
  ctx: QueueExecutionContext;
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
  assets: readonly MediaAsset[];
  templateRow: VideoTemplate | null;
  fallbackTemplate: { id: string; title: string; suggestedStructureMode?: VideoStructureMode };
  menuItems: MenuItem[];
  copyText?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  voiceId?: string;
  subtitleConfig?: SubtitleConfig | null;
}

export function buildViralFissionPayload(input: ViralFissionPayloadInput): ViralFissionQueuePayload {
  return {
    ...input.ctx,
    jobType: 'viral_fission',
    sourceWorkflowId: input.sourceWorkflowId,
    variantIndex: input.variantIndex,
    variantCount: input.variantCount,
    variantWorkflowIds: input.variantWorkflowIds,
    varyHook: input.varyHook,
    varyCamera: input.varyCamera,
    varyStyle: input.varyStyle,
    varyVoiceover: input.varyVoiceover,
    structureMode: input.structureMode,
    aspectRatio: input.aspectRatio,
    clipDurationSec: input.clipDurationSec,
    ...(input.segmentCount !== undefined ? { segmentCount: input.segmentCount } : {}),
    sourceAssets: toQueueSourceAssets(input.assets),
    template: toQueueTemplate(input.templateRow, input.fallbackTemplate),
    menuItems: input.menuItems,
    ...(input.copyText ? { copyText: input.copyText } : {}),
    ...(input.businessName ? { businessName: input.businessName } : {}),
    ...(input.productHighlights ? { productHighlights: input.productHighlights } : {}),
    ...(input.promoHook ? { promoHook: input.promoHook } : {}),
    enableAudio: true,
    enableSubtitle: true,
    rescueBlurryPhotos: false,
    ...(input.voiceId ? { voiceId: input.voiceId } : {}),
    ...(input.subtitleConfig !== undefined ? { subtitleConfig: input.subtitleConfig } : {}),
  };
}
