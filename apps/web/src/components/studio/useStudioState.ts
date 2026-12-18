// Stateful hook managing Copy-First text, dynamic specs, voice/subtitle/BGM extras, draft persistence, and SSE.
import {
  DEFAULT_SUBTITLE_CONFIG,
  type AspectRatio,
  type MenuGroup,
  type SubtitleConfig,
  type TrafficPack,
  type VideoModelCapabilitiesSummary,
  type VideoStructureMode,
  type VideoTemplate,
  type VisualSegment,
  type WorkflowDetail,
  type WorkflowProgressEvent,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { authApi, publicApi, workflowApi } from '../../lib/api-endpoints';
import type { StudioPrefillDraft, UploadedAssetView } from '../../lib/api-types';
import { DEFAULT_MENU_GROUPS, DEFAULT_TEMPLATES, DEFAULT_VIDEO_CAPABILITIES } from '../../lib/default-catalog';
import { subscribeWorkflowProgress } from '../../lib/sse-client';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import type { BusinessInputForm } from './AssetAndBusinessPanel';
import { clearStudioDraft, loadStudioDraft, saveStudioDraft, type StudioSavedDraft } from './studio-draft-storage';
import {
  buildDefaultSelectedChipIds,
  createNewSegment,
  reindexSegments,
  resolveSafeVideoSpecs,
  toggleChipSelection,
  type StudioStageId,
} from './studio-helpers';

const INITIAL_BUSINESS: BusinessInputForm = { businessName: '', productHighlights: '', promoHook: '' };

function useWorkflowLiveSync(
  activeWorkflow: WorkflowDetail | null,
  onSync: (wf: WorkflowDetail) => void,
  onEvent: (evt: WorkflowProgressEvent | null) => void,
) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const runningId = activeWorkflow && (activeWorkflow.status === 'QUEUED' || activeWorkflow.status === 'PROCESSING') ? activeWorkflow.id : null;

  useEffect(() => {
    if (!runningId) { onEvent(null); return; }
    return subscribeWorkflowProgress({
      workflowId: runningId,
      onEvent: (evt) => {
        onEvent(evt);
        if (evt.status === 'COMPLETED' || evt.status === 'FAILED' || evt.status === 'CANCELLED') {
          void workflowApi.get(runningId).then(onSync).catch(() => undefined);
          void queryClient.invalidateQueries({ queryKey: ['workflows'] });
          void queryClient.invalidateQueries({ queryKey: ['quota'] });
          void authApi.me().then(setUser).catch(() => undefined);
          if (evt.status === 'COMPLETED') notifyToast('success', '视频成片已合成完成！');
          if (evt.status === 'FAILED') notifyToast('error', evt.messageZh || '生成失败，次数已自动退还');
        }
      },
    });
  }, [runningId]);
}

function useRunningWorkflowRecovery(
  activeWorkflow: WorkflowDetail | null,
  onRecover: (wf: WorkflowDetail) => void,
) {
  const checkedRef = useRef(false);
  useEffect(() => {
    if (checkedRef.current || activeWorkflow) return;
    checkedRef.current = true;
    void workflowApi.list()
      .then((list) => {
        const running = list.find((w) => w.status === 'QUEUED' || w.status === 'PROCESSING');
        return running ? workflowApi.get(running.id) : null;
      })
      .then((detail) => {
        if (detail && (detail.status === 'QUEUED' || detail.status === 'PROCESSING')) {
          onRecover(detail);
          notifyToast('info', '已自动恢复正在渲染中的视频进度');
        }
      })
      .catch(() => undefined);
  }, []);
}

function useStudioDraftState(caps: VideoModelCapabilitiesSummary, saved: StudioSavedDraft | null) {
  const [copyText, setCopyText] = useState(saved?.copyText ?? '');
  const [copyHook, setCopyHook] = useState(saved?.copyHook ?? '');
  const [copyDirty, setCopyDirty] = useState(false);
  const [structureMode, setStructureMode] = useState<VideoStructureMode>(saved?.structureMode ?? 'SINGLE_CLIP');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(saved?.aspectRatio ?? caps.defaultAspectRatio);
  const [clipDurationSec, setClipDurationSec] = useState<number>(saved?.clipDurationSec ?? caps.defaultDurationSec);
  const [segmentCountHint, setSegmentCountHint] = useState<number | null>(null);
  const [draftSegments, setDraftSegments] = useState<VisualSegment[]>([]);
  const [draftTrafficPack, setDraftTrafficPack] = useState<TrafficPack | null>(null);
  const [activeStage, setActiveStage] = useState<StudioStageId>('copy');
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowDetail | null>(null);
  const [liveEvent, setLiveEvent] = useState<WorkflowProgressEvent | null>(null);
  const [voiceProfileId, setVoiceProfileId] = useState<string | null>(saved?.voiceProfileId ?? null);
  const [subtitleConfig, setSubtitleConfig] = useState<SubtitleConfig>(saved?.subtitleConfig ?? DEFAULT_SUBTITLE_CONFIG);

  useWorkflowLiveSync(activeWorkflow, setActiveWorkflow, setLiveEvent);
  useRunningWorkflowRecovery(activeWorkflow, (wf) => { setActiveWorkflow(wf); setActiveStage('video'); });

  useEffect(() => {
    const safe = resolveSafeVideoSpecs(caps, aspectRatio, clipDurationSec);
    if (safe.aspectRatio !== aspectRatio) setAspectRatio(safe.aspectRatio);
    if (safe.clipDurationSec !== clipDurationSec) setClipDurationSec(safe.clipDurationSec);
  }, [caps.aspectRatios.join(','), caps.durations.join(',')]);

  const resetOutputs = () => {
    setActiveWorkflow(null); setDraftSegments([]); setDraftTrafficPack(null); setLiveEvent(null); setCopyDirty(false);
  };

  return {
    copyText, setCopyText, copyHook, setCopyHook, copyDirty, setCopyDirty,
    structureMode, setStructureMode, aspectRatio, setAspectRatio, clipDurationSec, setClipDurationSec,
    segmentCountHint, setSegmentCountHint, draftSegments, setDraftSegments,
    draftTrafficPack, setDraftTrafficPack, activeStage, setActiveStage,
    activeWorkflow, setActiveWorkflow, liveEvent, setLiveEvent,
    voiceProfileId, setVoiceProfileId, subtitleConfig, setSubtitleConfig, resetOutputs,
    updateSegment: (idx: number, patch: Partial<VisualSegment>) => setDraftSegments((p) => p.map((s) => (s.segmentIndex === idx ? { ...s, ...patch } : s))),
    addSegment: () => setDraftSegments((p) => (p.length >= 8 ? p : [...p, createNewSegment(p.length + 1, clipDurationSec)])),
    removeSegment: (idx: number) => setDraftSegments((p) => (p.length <= 1 ? p : reindexSegments(p.filter((s) => s.segmentIndex !== idx)))),
  };
}

function useStudioExtrasState(saved: StudioSavedDraft | null, promoHook: string) {
  const [bgmUrl, setBgmUrl] = useState<string | null>(saved?.bgmUrl ?? null);
  const [bgmFileName, setBgmFileName] = useState<string | null>(saved?.bgmFileName ?? null);
  const [enableEndingCard, setEnableEndingCard] = useState<boolean>(saved?.enableEndingCard ?? false);
  const [endingCardText, setEndingCardText] = useState<string>(saved?.endingCardText ?? promoHook);
  const [endingCardTouched, setEndingCardTouched] = useState<boolean>(Boolean(saved?.endingCardText));

  useEffect(() => {
    if (!endingCardTouched) setEndingCardText(promoHook);
  }, [promoHook, endingCardTouched]);

  return {
    bgmUrl,
    bgmFileName,
    setBgm: (url: string | null, fileName: string | null) => { setBgmUrl(url); setBgmFileName(fileName); },
    enableEndingCard,
    setEnableEndingCard,
    endingCardText,
    updateEndingCardText: (text: string) => { setEndingCardTouched(true); setEndingCardText(text); },
    resetExtras: () => {
      setBgmUrl(null); setBgmFileName(null); setEnableEndingCard(false); setEndingCardText(''); setEndingCardTouched(false);
    },
  };
}

function useDraftAutoSave(userId: string | undefined, payload: StudioSavedDraft) {
  useEffect(() => {
    const timer = window.setTimeout(() => saveStudioDraft(userId, payload), 250);
    return () => window.clearTimeout(timer);
  }, [userId, JSON.stringify(payload)]);
}

function usePrefillApply(params: {
  prefill: StudioPrefillDraft | null; templates: readonly VideoTemplate[]; groups: readonly MenuGroup[];
  onApply: (draft: StudioPrefillDraft, tpl?: VideoTemplate, menuIds?: string[]) => void; onConsume: () => void;
}) {
  useEffect(() => {
    if (!params.prefill) return;
    const found = params.prefill.templateId ? params.templates.find((t) => t.id === params.prefill!.templateId) : undefined;
    const menuIds = found
      ? (params.prefill.selectedMenuItemIds?.length ? params.prefill.selectedMenuItemIds : buildDefaultSelectedChipIds(params.groups, found.slug))
      : undefined;
    params.onApply(params.prefill, found, menuIds);
    params.onConsume();
  }, [params.prefill]);
}

function useCatalogAndBasicState(saved: StudioSavedDraft | null) {
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: publicApi.getCatalog, retry: 1 });
  const templates = catalogQuery.data?.templates.length ? catalogQuery.data.templates : DEFAULT_TEMPLATES;
  const groups = catalogQuery.data?.groups.length ? catalogQuery.data.groups : DEFAULT_MENU_GROUPS;
  const videoCapabilities = catalogQuery.data?.videoCapabilities ?? DEFAULT_VIDEO_CAPABILITIES;

  const [selectedTemplateId, setSelectedTemplateId] = useState(saved?.templateId ?? templates[0]?.id ?? DEFAULT_TEMPLATES[0]!.id);
  const template = templates.find((t) => t.id === selectedTemplateId) ?? templates[0] ?? DEFAULT_TEMPLATES[0]!;
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>(() => saved?.selectedMenuIds?.length ? saved.selectedMenuIds : buildDefaultSelectedChipIds(groups, template.slug));
  const [assets, setAssets] = useState<UploadedAssetView[]>([]);
  const [rescueEnabled, setRescueEnabled] = useState(true);
  const [business, setBusiness] = useState<BusinessInputForm>(saved?.business ?? INITIAL_BUSINESS);
  const [batchCount, setBatchCount] = useState(1);
  const [enableAudio, setEnableAudio] = useState(saved?.enableAudio ?? true);
  const [enableSubtitle, setEnableSubtitle] = useState(saved?.enableSubtitle ?? true);

  return {
    templates, groups, videoCapabilities, selectedTemplateId, setSelectedTemplateId, template,
    selectedMenuIds, setSelectedMenuIds, assets, setAssets, rescueEnabled, setRescueEnabled,
    business, setBusiness, batchCount, setBatchCount, enableAudio, setEnableAudio, enableSubtitle, setEnableSubtitle,
  };
}

export function useStudioState(prefill: StudioPrefillDraft | null, onConsumePrefill: () => void) {
  const userId = useAuthStore((s) => s.user?.id);
  const [saved] = useState<StudioSavedDraft | null>(() => loadStudioDraft(userId));
  const base = useCatalogAndBasicState(saved);
  const draft = useStudioDraftState(base.videoCapabilities, saved);
  const extras = useStudioExtrasState(saved, base.business.promoHook);

  useDraftAutoSave(userId, {
    templateId: base.selectedTemplateId, selectedMenuIds: base.selectedMenuIds, business: base.business,
    copyText: draft.copyText, copyHook: draft.copyHook, structureMode: draft.structureMode,
    aspectRatio: draft.aspectRatio, clipDurationSec: draft.clipDurationSec, enableAudio: base.enableAudio,
    enableSubtitle: base.enableSubtitle, voiceProfileId: draft.voiceProfileId, subtitleConfig: draft.subtitleConfig,
    bgmUrl: extras.bgmUrl, bgmFileName: extras.bgmFileName, enableEndingCard: extras.enableEndingCard, endingCardText: extras.endingCardText,
  });

  usePrefillApply({
    prefill, templates: base.templates, groups: base.groups, onConsume: onConsumePrefill,
    onApply: (d, found, menuIds) => {
      if (found) base.setSelectedTemplateId(found.id);
      if (menuIds) base.setSelectedMenuIds(menuIds);
      if (d.copyText !== undefined) draft.setCopyText(d.copyText);
      if (d.structureMode) draft.setStructureMode(d.structureMode);
      if (d.voiceProfileId !== undefined) draft.setVoiceProfileId(d.voiceProfileId);
      if (d.subtitleConfig) draft.setSubtitleConfig(d.subtitleConfig);
      const safe = resolveSafeVideoSpecs(base.videoCapabilities, d.aspectRatio ?? draft.aspectRatio, d.clipDurationSec ?? draft.clipDurationSec);
      draft.setAspectRatio(safe.aspectRatio); draft.setClipDurationSec(safe.clipDurationSec);
      base.setBusiness((p) => ({ businessName: d.businessName ?? p.businessName, productHighlights: d.productHighlights ?? p.productHighlights, promoHook: d.promoHook ?? p.promoHook }));
      draft.resetOutputs();
    },
  });

  const resetDraft = () => {
    clearStudioDraft(userId);
    base.setBusiness(INITIAL_BUSINESS); base.setAssets([]); base.setBatchCount(1); base.setEnableAudio(true); base.setEnableSubtitle(true);
    draft.setCopyText(''); draft.setCopyHook(''); draft.setVoiceProfileId(null); draft.setSubtitleConfig(DEFAULT_SUBTITLE_CONFIG);
    extras.resetExtras(); draft.resetOutputs();
    notifyToast('info', '已清空当前创作草稿');
  };

  return {
    ...base, ...draft, ...extras, resetDraft,
    selectTemplate: (next: VideoTemplate) => { base.setSelectedTemplateId(next.id); base.setSelectedMenuIds(buildDefaultSelectedChipIds(base.groups, next.slug)); draft.setStructureMode(next.suggestedStructureMode); draft.resetOutputs(); },
    toggleMenuChip: (group: MenuGroup, itemId: string) => base.setSelectedMenuIds((p) => toggleChipSelection(group, itemId, p)),
  };
}
