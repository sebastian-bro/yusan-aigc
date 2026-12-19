// Pure Studio request payload builders and segment frame-binding helpers for useStudioActions.
import {
  estimateVisualSegmentCount,
  type GenerateVideoInput,
  type VisualSegment,
} from '@yusan/shared';
import { createIdempotencyKey } from '../../lib/api-client';
import {
  buildMultiImageSegments,
  createNewSegment,
  extractSelectedSegmentImageMap,
  isReusableWorkflowStatus,
} from './studio-helpers';
import type { useStudioState } from './useStudioState';

export type StudioState = ReturnType<typeof useStudioState>;

export function buildFallbackSegments(state: StudioState): VisualSegment[] {
  if (state.draftSegments.length > 0) return [...state.draftSegments];
  if (state.assets.length > 0) {
    const picked = state.structureMode === 'SINGLE_CLIP' ? state.assets.slice(0, 1) : state.assets;
    return buildMultiImageSegments(picked, state.clipDurationSec, state.copyText, state.template.name);
  }
  const seg = createNewSegment(1, state.clipDurationSec);
  const hint = state.copyText.trim() || state.business.productHighlights.trim() || state.template.name;
  return [{ ...seg, title: state.template.name, narration: state.copyText.trim(), imagePrompt: `${hint}，高清商业摄影首帧画面，主体清晰自然光影` }];
}

export function patchSegmentFrame(
  segments: readonly VisualSegment[],
  segmentIndex: number,
  imageUrl: string | null,
  role: 'FIRST_FRAME' | 'LAST_FRAME',
  boundAssetId?: string | null,
): VisualSegment[] {
  return segments.map((seg) =>
    seg.segmentIndex !== segmentIndex
      ? seg
      : role === 'LAST_FRAME'
        ? { ...seg, endImageUrl: imageUrl }
        : { ...seg, selectedImageUrl: imageUrl, ...(boundAssetId !== undefined ? { boundAssetId } : {}) },
  );
}

export function buildVideoPayload(state: StudioState, batchCount: number): GenerateVideoInput {
  const reusable = isReusableWorkflowStatus(state.activeWorkflow?.status);
  const images = reusable ? (state.activeWorkflow?.generatedImages ?? []) : [];
  const confirmedSegments =
    state.draftSegments.length > 0
      ? state.structureMode === 'SINGLE_CLIP'
        ? state.draftSegments.slice(0, 1).map((s) => ({ ...s, segmentIndex: 1 }))
        : state.draftSegments
      : undefined;
  const selectedMap = confirmedSegments ? {} : extractSelectedSegmentImageMap(images);
  const segmentCount =
    state.structureMode === 'MULTI_SEGMENT'
      ? confirmedSegments
        ? confirmedSegments.length
        : (state.segmentCountHint ?? estimateVisualSegmentCount(state.copyText, 'MULTI_SEGMENT', undefined, state.assets.length))
      : 1;
  return {
    workflowId: reusable ? state.activeWorkflow?.id : undefined,
    templateId: state.template.id,
    copyText: state.copyText.trim() || undefined,
    userIdea: state.copyText.trim() || undefined,
    businessName: state.business.businessName.trim() || undefined,
    productHighlights: state.business.productHighlights.trim() || undefined,
    promoHook: state.business.promoHook.trim() || undefined,
    sourceAssetIds: state.assets.map((a) => a.id),
    selectedMenuItemIds: state.selectedMenuIds,
    structureMode: state.structureMode,
    aspectRatio: state.aspectRatio,
    clipDurationSec: state.clipDurationSec,
    segmentCount,
    generateKeyframes: state.generateKeyframes,
    rescueBlurryPhotos: state.rescueEnabled,
    confirmedSegments,
    selectedSegmentImageUrls: Object.keys(selectedMap).length > 0 ? selectedMap : undefined,
    trafficPack: state.draftTrafficPack ?? undefined,
    batchCount,
    enableAudio: state.enableAudio,
    enableSubtitle: state.enableSubtitle,
    voiceProfileId: state.enableAudio ? state.voiceProfileId : null,
    subtitleConfig: state.enableSubtitle
      ? { ...state.subtitleConfig, enabled: true }
      : { ...state.subtitleConfig, enabled: false },
    bgmUrl: state.bgmUrl || null,
    endingCardText: state.enableEndingCard && state.endingCardText.trim() ? state.endingCardText.trim() : null,
    idempotencyKey: createIdempotencyKey('video'),
  };
}
