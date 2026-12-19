// Action hook orchestrating Copy-First draft sync, Dynamic VisualPlan, Unlocked Keyframes, Binding, and Video.
import type { VisualSegment, WorkflowDetail } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createIdempotencyKey } from '../../lib/api-client';
import { authApi, workflowApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import { buildMultiImageSegments, isReusableWorkflowStatus } from './studio-helpers';
import {
  buildFallbackSegments,
  buildVideoPayload,
  patchSegmentFrame,
  type StudioState,
} from './studio-payload-builders';
import { useStudioAssetActions } from './useStudioAssetActions';

async function ensureDraftWorkflowId(state: StudioState): Promise<string> {
  const cleanCopy = state.copyText.trim();
  const reusable = isReusableWorkflowStatus(state.activeWorkflow?.status);
  const wf = await workflowApi.generateCopy({
    workflowId: reusable ? state.activeWorkflow?.id : undefined,
    templateId: state.template.id,
    userIdea: cleanCopy || undefined,
    businessName: state.business.businessName.trim() || undefined,
    productHighlights: state.business.productHighlights.trim() || undefined,
    promoHook: state.business.promoHook.trim() || undefined,
    sourceAssetIds: state.assets.map((a) => a.id),
    selectedMenuItemIds: state.selectedMenuIds,
    mode: 'SAVE_DRAFT',
  });
  state.setActiveWorkflow(wf);
  if (!state.draftTrafficPack && wf.trafficPack) state.setDraftTrafficPack(wf.trafficPack);
  state.setCopyDirty(false);
  return wf.id;
}

function useCopyActions(state: StudioState) {
  const [copyBusyMode, setCopyBusyMode] = useState<'GENERATE' | 'POLISH' | 'REWRITE' | 'SAVE' | null>(null);

  const generateCopy = async (mode: 'GENERATE' | 'POLISH' | 'REWRITE') => {
    if (copyBusyMode) return;
    setCopyBusyMode(mode);
    try {
      const wf = await workflowApi.generateCopy({
        workflowId: isReusableWorkflowStatus(state.activeWorkflow?.status) ? state.activeWorkflow?.id : undefined,
        templateId: state.template.id, userIdea: state.copyText.trim() || undefined,
        businessName: state.business.businessName.trim() || undefined,
        productHighlights: state.business.productHighlights.trim() || undefined,
        promoHook: state.business.promoHook.trim() || undefined,
        sourceAssetIds: state.assets.map((a) => a.id), selectedMenuItemIds: state.selectedMenuIds, mode,
      });
      state.setActiveWorkflow(wf); state.setCopyText(wf.copyText ?? '');
      state.setCopyHook(wf.copyHook ?? ''); state.setDraftTrafficPack(wf.trafficPack ?? null);
      state.setCopyDirty(false); state.setActiveStage('copy');
      notifyToast('success', mode === 'GENERATE' ? '完整文案与流量包已生成（不扣次数）' : mode === 'POLISH' ? '已完成 AI 文案润色' : '已换一版全新改写');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setCopyBusyMode(null); }
  };

  const saveCopy = async () => {
    if (!state.activeWorkflow || !state.copyText.trim() || copyBusyMode) return;
    setCopyBusyMode('SAVE');
    try {
      const wf = await workflowApi.saveCopy(state.activeWorkflow.id, {
        copyText: state.copyText.trim(), copyHook: state.copyHook.trim() || undefined,
        trafficPack: state.draftTrafficPack ?? undefined,
      });
      state.setActiveWorkflow(wf); state.setCopyDirty(false);
      notifyToast('success', '手改文案已保存');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setCopyBusyMode(null); }
  };

  return { copyBusyMode, generateCopy, saveCopy };
}

function useVisualPlanActions(state: StudioState) {
  const [visualBusy, setVisualBusy] = useState(false);

  const buildVisualPlan = async (polishExisting: boolean) => {
    const cleanCopy = state.copyText.trim();
    if (!cleanCopy || visualBusy) return;
    setVisualBusy(true);
    try {
      const wfId = await ensureDraftWorkflowId(state);
      const wf = await workflowApi.buildVisualPlan(wfId, {
        copyText: cleanCopy, structureMode: state.structureMode, aspectRatio: state.aspectRatio,
        clipDurationSec: state.clipDurationSec,
        segmentCount: state.structureMode === 'MULTI_SEGMENT' ? (state.segmentCountHint ?? undefined) : 1,
        sourceAssetIds: state.assets.map((a) => a.id),
        polishExistingSegments: polishExisting && state.draftSegments.length > 0 ? state.draftSegments : undefined,
        rescueBlurryPhotos: state.rescueEnabled,
      });
      state.setActiveWorkflow(wf);
      state.setDraftSegments(wf.visualPlan?.segments ?? []);
      state.setActiveStage('visual');
      notifyToast('success', state.structureMode === 'SINGLE_CLIP' ? '单条画面指令已结合文案润色完成（不扣次数）' : `已动态拆分为 ${wf.visualPlan?.segments.length ?? 0} 段画面指令（不扣次数）`);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setVisualBusy(false); }
  };

  const applyMultiImagePlan = () => {
    if (state.assets.length < 2) return;
    const segments = buildMultiImageSegments(state.assets, state.clipDurationSec, state.copyText, state.template.name);
    state.setStructureMode('MULTI_SEGMENT');
    state.setSegmentCountHint(segments.length);
    state.setDraftSegments(segments);
    state.setActiveStage('visual');
    notifyToast('success', `已按 ${segments.length} 张参考图顺序生成串联分镜（每段独立绑定参考图）`);
  };

  return { visualBusy, buildVisualPlan, applyMultiImagePlan };
}

async function resolveSegmentsForImageGen(state: StudioState, wfId: string): Promise<VisualSegment[]> {
  if (state.draftSegments.length > 0) return state.draftSegments;
  if (state.copyText.trim()) {
    const planned = await workflowApi.buildVisualPlan(wfId, {
      copyText: state.copyText.trim(), structureMode: state.structureMode, aspectRatio: state.aspectRatio,
      clipDurationSec: state.clipDurationSec,
      segmentCount: state.structureMode === 'MULTI_SEGMENT' ? (state.segmentCountHint ?? undefined) : 1,
      sourceAssetIds: state.assets.map((a) => a.id), rescueBlurryPhotos: state.rescueEnabled,
    });
    if (planned.visualPlan?.segments.length) return planned.visualPlan.segments;
  }
  return buildFallbackSegments(state);
}

function useImageActions(state: StudioState) {
  const [imageBusy, setImageBusy] = useState(false);
  const [selectingImageId, setSelectingImageId] = useState<string | null>(null);

  const generateImages = async (segmentIndex?: number) => {
    if (imageBusy) return;
    setImageBusy(true);
    try {
      const wfId = await ensureDraftWorkflowId(state);
      const targetSegments = await resolveSegmentsForImageGen(state, wfId);
      const wf = await workflowApi.generateImages(wfId, {
        segmentIndexes: segmentIndex ? [segmentIndex] : undefined,
        sourceAssetIds: state.assets.map((a) => a.id), segments: targetSegments,
        countPerSegment: 2, aspectRatio: state.aspectRatio,
      });
      state.setActiveWorkflow(wf);
      state.setDraftSegments(wf.visualPlan?.segments.length ? wf.visualPlan.segments : targetSegments);
      state.setActiveStage('images');
      notifyToast('success', '首帧定妆图已生成（不扣次数），可直接选首尾帧或拉框改图');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setImageBusy(false); }
  };

  const selectImage = async (imageId: string) => {
    if (!state.activeWorkflow || selectingImageId) return;
    setSelectingImageId(imageId);
    try {
      const wf = await workflowApi.selectImage(state.activeWorkflow.id, imageId);
      state.setActiveWorkflow(wf);
      if (wf.visualPlan?.segments.length) state.setDraftSegments(wf.visualPlan.segments);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSelectingImageId(null); }
  };

  const bindSegmentImage = async (
    segmentIndex: number, imageUrl: string | null, role: 'FIRST_FRAME' | 'LAST_FRAME', boundAssetId?: string | null,
  ) => {
    const baseSegs = state.draftSegments.length > 0 ? state.draftSegments : buildFallbackSegments(state);
    const nextSegments = patchSegmentFrame(baseSegs, segmentIndex, imageUrl, role, boundAssetId);
    state.setDraftSegments(nextSegments);
    if (!state.activeWorkflow || !isReusableWorkflowStatus(state.activeWorkflow.status)) return;
    try {
      state.setActiveWorkflow(await workflowApi.bindSegmentImage(state.activeWorkflow.id, { segmentIndex, imageUrl, role, boundAssetId, segments: nextSegments }));
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); }
  };

  return { imageBusy, selectingImageId, generateImages, selectImage, bindSegmentImage };
}

function useVideoDeliveryActions(state: StudioState) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const [videoBusy, setVideoBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [fissionBusy, setFissionBusy] = useState(false);

  const syncAll = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['workflows'] }), queryClient.invalidateQueries({ queryKey: ['quota'] })]);
    void authApi.me().then(setUser).catch(() => undefined);
  };

  const generateVideo = async (overrideBatchCount?: number) => {
    if (videoBusy) return;
    setVideoBusy(true);
    try {
      const list = await workflowApi.generateVideo(buildVideoPayload(state, overrideBatchCount ?? state.batchCount));
      const first: WorkflowDetail | undefined = list[0];
      if (first) { state.setActiveWorkflow(first); state.setActiveStage('video'); }
      await syncAll();
      notifyToast('success', `已提交 ${list.length} 条视频合成任务，右侧实时展示进度`);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setVideoBusy(false); }
  };

  const cancelVideo = async () => {
    if (!state.activeWorkflow || cancelling) return;
    setCancelling(true);
    try {
      state.setActiveWorkflow(await workflowApi.cancel(state.activeWorkflow.id));
      state.setLiveEvent(null); await syncAll();
      notifyToast('info', '已取消生成，冻结的视频次数已原路退还');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setCancelling(false); }
  };

  const runFission = async () => {
    if (!state.activeWorkflow || fissionBusy) return;
    setFissionBusy(true);
    try {
      const spawned = await workflowApi.fission(state.activeWorkflow.id, { count: 2, varyHook: true, varyCamera: true, varyStyle: false, varyVoiceover: true, idempotencyKey: createIdempotencyKey('fission') });
      await syncAll();
      notifyToast('success', `已提交 ${spawned.length} 条同款裂变任务，可在「我的作品」查看`);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setFissionBusy(false); }
  };

  return { videoBusy, cancelling, fissionBusy, generateVideo, cancelVideo, runFission };
}

export function useStudioActions(state: StudioState) {
  const assetAct = useStudioAssetActions(state);
  const copyAct = useCopyActions(state);
  const visualAct = useVisualPlanActions(state);
  const imageAct = useImageActions(state);
  const videoAct = useVideoDeliveryActions(state);
  return { ...assetAct, ...copyAct, ...visualAct, ...imageAct, ...videoAct };
}
