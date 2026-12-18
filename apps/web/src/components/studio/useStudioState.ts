// Stateful hook managing Copy-First text, dynamic video model specs, visual segments, workflow, and SSE.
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
import { useEffect, useState } from 'react';
import { authApi, publicApi, workflowApi } from '../../lib/api-endpoints';
import type { StudioPrefillDraft, UploadedAssetView } from '../../lib/api-types';
import {
  DEFAULT_MENU_GROUPS,
  DEFAULT_TEMPLATES,
  DEFAULT_VIDEO_CAPABILITIES,
} from '../../lib/default-catalog';
import { subscribeWorkflowProgress } from '../../lib/sse-client';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import type { BusinessInputForm } from './AssetAndBusinessPanel';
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

function useStudioDraftState(caps: VideoModelCapabilitiesSummary) {
  const [copyText, setCopyText] = useState('');
  const [copyHook, setCopyHook] = useState('');
  const [copyDirty, setCopyDirty] = useState(false);
  const [structureMode, setStructureMode] = useState<VideoStructureMode>('SINGLE_CLIP');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(caps.defaultAspectRatio);
  const [clipDurationSec, setClipDurationSec] = useState<number>(caps.defaultDurationSec);
  const [segmentCountHint, setSegmentCountHint] = useState<number | null>(null);
  const [draftSegments, setDraftSegments] = useState<VisualSegment[]>([]);
  const [draftTrafficPack, setDraftTrafficPack] = useState<TrafficPack | null>(null);
  const [activeStage, setActiveStage] = useState<StudioStageId>('copy');
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowDetail | null>(null);
  const [liveEvent, setLiveEvent] = useState<WorkflowProgressEvent | null>(null);
  const [voiceProfileId, setVoiceProfileId] = useState<string | null>(null);
  const [subtitleConfig, setSubtitleConfig] = useState<SubtitleConfig>(DEFAULT_SUBTITLE_CONFIG);

  useWorkflowLiveSync(activeWorkflow, setActiveWorkflow, setLiveEvent);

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
    structureMode, setStructureMode, aspectRatio, setAspectRatio,
    clipDurationSec, setClipDurationSec, segmentCountHint, setSegmentCountHint,
    draftSegments, setDraftSegments, draftTrafficPack, setDraftTrafficPack,
    activeStage, setActiveStage, activeWorkflow, setActiveWorkflow,
    liveEvent, setLiveEvent, voiceProfileId, setVoiceProfileId,
    subtitleConfig, setSubtitleConfig, resetOutputs,
    updateSegment: (idx: number, patch: Partial<VisualSegment>) =>
      setDraftSegments((p) => p.map((s) => (s.segmentIndex === idx ? { ...s, ...patch } : s))),
    addSegment: () =>
      setDraftSegments((p) => (p.length >= 8 ? p : [...p, createNewSegment(p.length + 1, clipDurationSec)])),
    removeSegment: (idx: number) =>
      setDraftSegments((p) => (p.length <= 1 ? p : reindexSegments(p.filter((s) => s.segmentIndex !== idx)))),
  };
}

function usePrefillApply(params: {
  prefill: StudioPrefillDraft | null; templates: readonly VideoTemplate[]; groups: readonly MenuGroup[];
  caps: VideoModelCapabilitiesSummary;
  onApply: (draft: StudioPrefillDraft, tpl?: VideoTemplate, menuIds?: string[]) => void;
  onConsume: () => void;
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

export function useStudioState(prefill: StudioPrefillDraft | null, onConsumePrefill: () => void) {
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: publicApi.getCatalog, retry: 1 });
  const templates = catalogQuery.data?.templates.length ? catalogQuery.data.templates : DEFAULT_TEMPLATES;
  const groups = catalogQuery.data?.groups.length ? catalogQuery.data.groups : DEFAULT_MENU_GROUPS;
  const videoCapabilities = catalogQuery.data?.videoCapabilities ?? DEFAULT_VIDEO_CAPABILITIES;

  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0]?.id ?? DEFAULT_TEMPLATES[0]!.id);
  const template = templates.find((t) => t.id === selectedTemplateId) ?? templates[0] ?? DEFAULT_TEMPLATES[0]!;
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>(() => buildDefaultSelectedChipIds(groups, template.slug));
  const [assets, setAssets] = useState<UploadedAssetView[]>([]);
  const [rescueEnabled, setRescueEnabled] = useState(true);
  const [business, setBusiness] = useState<BusinessInputForm>(INITIAL_BUSINESS);
  const [batchCount, setBatchCount] = useState(1);
  const [enableAudio, setEnableAudio] = useState(true);
  const [enableSubtitle, setEnableSubtitle] = useState(true);
  const draft = useStudioDraftState(videoCapabilities);

  usePrefillApply({
    prefill, templates, groups, caps: videoCapabilities, onConsume: onConsumePrefill,
    onApply: (d, found, menuIds) => {
      if (found) setSelectedTemplateId(found.id);
      if (menuIds) setSelectedMenuIds(menuIds);
      if (d.copyText !== undefined) draft.setCopyText(d.copyText);
      if (d.structureMode) draft.setStructureMode(d.structureMode);
      if (d.voiceProfileId !== undefined) draft.setVoiceProfileId(d.voiceProfileId);
      if (d.subtitleConfig) draft.setSubtitleConfig(d.subtitleConfig);
      const safe = resolveSafeVideoSpecs(videoCapabilities, d.aspectRatio ?? draft.aspectRatio, d.clipDurationSec ?? draft.clipDurationSec);
      draft.setAspectRatio(safe.aspectRatio); draft.setClipDurationSec(safe.clipDurationSec);
      setBusiness((prev) => ({ businessName: d.businessName ?? prev.businessName, productHighlights: d.productHighlights ?? prev.productHighlights, promoHook: d.promoHook ?? prev.promoHook }));
      draft.resetOutputs();
    },
  });

  const selectTemplate = (next: VideoTemplate) => {
    setSelectedTemplateId(next.id);
    setSelectedMenuIds(buildDefaultSelectedChipIds(groups, next.slug));
    draft.setStructureMode(next.suggestedStructureMode);
    draft.resetOutputs();
  };

  return {
    templates, groups, videoCapabilities, template, selectedMenuIds, assets, setAssets,
    rescueEnabled, setRescueEnabled, business, setBusiness,
    batchCount, setBatchCount, enableAudio, setEnableAudio, enableSubtitle, setEnableSubtitle,
    ...draft, selectTemplate,
    toggleMenuChip: (group: MenuGroup, itemId: string) => setSelectedMenuIds((p) => toggleChipSelection(group, itemId, p)),
  };
}
