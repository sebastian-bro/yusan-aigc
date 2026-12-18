// Action hook orchestrating Copy-First generation/save, Dynamic VisualPlan, Keyframe Images, Video, and Cancel.
import type { GenerateVideoInput, WorkflowDetail } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { createIdempotencyKey } from '../../lib/api-client';
import { assetApi, authApi, workflowApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import { extractSelectedSegmentImageMap, isReusableWorkflowStatus } from './studio-helpers';
import type { useStudioState } from './useStudioState';

type StudioState = ReturnType<typeof useStudioState>;

function buildVideoPayload(state: StudioState, batchCount: number): GenerateVideoInput {
  const reusable = isReusableWorkflowStatus(state.activeWorkflow?.status);
  const images = reusable ? (state.activeWorkflow?.generatedImages ?? []) : [];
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
    rescueBlurryPhotos: state.rescueEnabled,
    confirmedSegments: state.draftSegments.length > 0 ? state.draftSegments : undefined,
    selectedSegmentImageUrls: images.length > 0 ? extractSelectedSegmentImageMap(images) : undefined,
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

function useAssetActions(state: StudioState) {
  const [uploading, setUploading] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const uploadFiles = async (files: File[]) => {
    setUploading(true);
    try {
      for (const file of files.slice(0, 6)) {
        const asset = await assetApi.upload(file, '招牌产品');
        state.setAssets((p) => [...p, { id: asset.id, fileName: asset.fileName, publicUrl: asset.publicUrl, roleTag: asset.roleTag || '招牌产品' }]);
      }
      notifyToast('success', '素材已安全上传并识别完成');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setUploading(false); }
  };

  const loadDemoPack = async () => {
    setLoadingDemo(true);
    try {
      const items = await assetApi.loadDemoPack(state.template.slug);
      state.setAssets(items.map((a) => ({ id: a.id, fileName: a.fileName, publicUrl: a.publicUrl, roleTag: a.roleTag || '招牌产品' })));
      notifyToast('success', `已填入 ${items.length} 张配套示例素材`);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setLoadingDemo(false); }
  };

  return { uploading, loadingDemo, uploadFiles, loadDemoPack };
}

function useCopyActions(state: StudioState) {
  const [copyBusyMode, setCopyBusyMode] = useState<'GENERATE' | 'POLISH' | 'REWRITE' | 'SAVE' | null>(null);

  const generateCopy = async (mode: 'GENERATE' | 'POLISH' | 'REWRITE') => {
    if (copyBusyMode) return;
    setCopyBusyMode(mode);
    try {
      const wf = await workflowApi.generateCopy({
        workflowId: isReusableWorkflowStatus(state.activeWorkflow?.status) ? state.activeWorkflow?.id : undefined, templateId: state.template.id,
        userIdea: state.copyText.trim() || undefined,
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

async function ensureCopyWorkflowId(state: StudioState, cleanCopy: string): Promise<string> {
  if (!state.activeWorkflow || !isReusableWorkflowStatus(state.activeWorkflow.status)) {
    const created = await workflowApi.generateCopy({
      templateId: state.template.id, userIdea: cleanCopy,
      businessName: state.business.businessName.trim() || undefined,
      productHighlights: state.business.productHighlights.trim() || undefined,
      promoHook: state.business.promoHook.trim() || undefined,
      sourceAssetIds: state.assets.map((a) => a.id), selectedMenuItemIds: state.selectedMenuIds, mode: 'POLISH',
    });
    state.setActiveWorkflow(created);
    state.setDraftTrafficPack(created.trafficPack ?? null);
    return created.id;
  }
  if (state.copyDirty) {
    await workflowApi.saveCopy(state.activeWorkflow.id, {
      copyText: cleanCopy, copyHook: state.copyHook.trim() || undefined,
      trafficPack: state.draftTrafficPack ?? undefined,
    });
    state.setCopyDirty(false);
  }
  return state.activeWorkflow.id;
}

function useVisualPlanActions(state: StudioState) {
  const [visualBusy, setVisualBusy] = useState(false);

  const buildVisualPlan = async (polishExisting: boolean) => {
    const cleanCopy = state.copyText.trim();
    if (!cleanCopy || visualBusy) return;
    setVisualBusy(true);
    try {
      const wfId = await ensureCopyWorkflowId(state, cleanCopy);
      const wf = await workflowApi.buildVisualPlan(wfId, {
        copyText: cleanCopy, structureMode: state.structureMode, aspectRatio: state.aspectRatio,
        clipDurationSec: state.clipDurationSec,
        segmentCount: state.structureMode === 'MULTI_SEGMENT' ? (state.segmentCountHint ?? undefined) : 1,
        polishExistingSegments: polishExisting && state.draftSegments.length > 0 ? state.draftSegments : undefined,
        rescueBlurryPhotos: state.rescueEnabled,
      });
      state.setActiveWorkflow(wf);
      state.setDraftSegments(wf.visualPlan?.segments ?? []);
      state.setActiveStage('visual');
      notifyToast('success', state.structureMode === 'SINGLE_CLIP' ? '单条画面指令已结合文案润色完成（不扣次数）' : `已动态拆分为 ${wf.visualPlan?.segments.length ?? 0} 段画面指令（不扣次数）`);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setVisualBusy(false); }
  };

  return { visualBusy, buildVisualPlan };
}

function useImageActions(state: StudioState) {
  const [imageBusy, setImageBusy] = useState(false);
  const [selectingImageId, setSelectingImageId] = useState<string | null>(null);

  const generateImages = async (segmentIndex?: number) => {
    if (!state.activeWorkflow || imageBusy) return;
    setImageBusy(true);
    try {
      const wf = await workflowApi.generateImages(state.activeWorkflow.id, {
        segmentIndexes: segmentIndex ? [segmentIndex] : undefined,
        countPerSegment: 2, aspectRatio: state.aspectRatio,
      });
      state.setActiveWorkflow(wf); state.setActiveStage('images');
      notifyToast('success', '首帧定妆图已生成（不扣次数），点选满意首帧或拉框改图');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setImageBusy(false); }
  };

  const selectImage = async (imageId: string) => {
    if (!state.activeWorkflow || selectingImageId) return;
    setSelectingImageId(imageId);
    try { state.setActiveWorkflow(await workflowApi.selectImage(state.activeWorkflow.id, imageId)); }
    catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSelectingImageId(null); }
  };

  return { imageBusy, selectingImageId, generateImages, selectImage };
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
  const assetAct = useAssetActions(state);
  const copyAct = useCopyActions(state);
  const visualAct = useVisualPlanActions(state);
  const imageAct = useImageActions(state);
  const videoAct = useVideoDeliveryActions(state);
  return { ...assetAct, ...copyAct, ...visualAct, ...imageAct, ...videoAct };
}
