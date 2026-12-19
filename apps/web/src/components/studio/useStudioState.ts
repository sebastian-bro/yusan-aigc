// Stateful hook managing Copy-First text, dynamic specs, voice/subtitle/BGM extras, catalog sync, and drafts.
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
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { publicApi } from '../../lib/api-endpoints';
import type { StudioPrefillDraft, UploadedAssetView } from '../../lib/api-types';
import { DEFAULT_MENU_GROUPS, DEFAULT_TEMPLATES, DEFAULT_VIDEO_CAPABILITIES } from '../../lib/default-catalog';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import type { BusinessInputForm } from './AssetAndBusinessPanel';
import { clearStudioDraft, loadStudioDraft, saveStudioDraft, type StudioSavedDraft } from './studio-draft-storage';
import {
  buildDefaultSelectedChipIds,
  createNewSegment,
  reconcileLiveMenuIds,
  reindexSegments,
  resolveSafeVideoSpecs,
  toggleChipSelection,
  type StudioStepId,
} from './studio-helpers';
import { useRunningWorkflowRecovery, useWorkflowLiveSync } from './useWorkflowTracking';

const INITIAL_BUSINESS: BusinessInputForm = { businessName: '', productHighlights: '', promoHook: '' };

function useStudioDraftState(
  caps: VideoModelCapabilitiesSummary,
  saved: StudioSavedDraft | null,
  hasPrefill: boolean,
  onSelectStep?: (step: StudioStepId) => void,
) {
  const [copyText, setCopyText] = useState(saved?.copyText ?? '');
  const [copyHook, setCopyHook] = useState(saved?.copyHook ?? '');
  const [copyDirty, setCopyDirty] = useState(false);
  const [structureMode, setStructureMode] = useState<VideoStructureMode>(saved?.structureMode ?? 'SINGLE_CLIP');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(saved?.aspectRatio ?? caps.defaultAspectRatio);
  const [clipDurationSec, setClipDurationSec] = useState<number>(saved?.clipDurationSec ?? caps.defaultDurationSec);
  const [segmentCountHint, setSegmentCountHint] = useState<number | null>(null);
  const [draftSegments, setDraftSegments] = useState<VisualSegment[]>([]);
  const [draftTrafficPack, setDraftTrafficPack] = useState<TrafficPack | null>(null);
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowDetail | null>(null);
  const [liveEvent, setLiveEvent] = useState<WorkflowProgressEvent | null>(null);
  const [voiceProfileId, setVoiceProfileId] = useState<string | null>(saved?.voiceProfileId ?? null);
  const [subtitleConfig, setSubtitleConfig] = useState<SubtitleConfig>(saved?.subtitleConfig ?? DEFAULT_SUBTITLE_CONFIG);

  useWorkflowLiveSync(activeWorkflow, setActiveWorkflow, setLiveEvent);
  useRunningWorkflowRecovery(activeWorkflow, hasPrefill, (wf) => {
    setActiveWorkflow(wf);
    onSelectStep?.('render');
  });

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
    draftTrafficPack, setDraftTrafficPack,
    activeWorkflow, setActiveWorkflow, liveEvent, setLiveEvent,
    voiceProfileId, setVoiceProfileId, subtitleConfig, setSubtitleConfig, resetOutputs,
    navigateStep: (step: StudioStepId) => onSelectStep?.(step),
    updateSegment: (idx: number, patch: Partial<VisualSegment>) => setDraftSegments((p) => p.map((s) => (s.segmentIndex === idx ? { ...s, ...patch } : s))),
    addSegment: () => setDraftSegments((p) => (p.length >= 8 ? p : [...p, createNewSegment(p.length + 1, clipDurationSec)])),
    removeSegment: (idx: number) => setDraftSegments((p) => (p.length <= 1 ? p : reindexSegments(p.filter((s) => s.segmentIndex !== idx)))),
  };
}

function useStudioExtrasState(saved: StudioSavedDraft | null, promoHook: string) {
  const initialTouched =
    saved?.endingCardTouched !== undefined
      ? saved.endingCardTouched
      : Boolean(saved?.endingCardText && saved.endingCardText !== promoHook);
  const [bgmUrl, setBgmUrl] = useState<string | null>(saved?.bgmUrl ?? null);
  const [bgmFileName, setBgmFileName] = useState<string | null>(saved?.bgmFileName ?? null);
  const [enableEndingCard, setEnableEndingCard] = useState<boolean>(saved?.enableEndingCard ?? false);
  const [endingCardText, setEndingCardText] = useState<string>(saved?.endingCardText ?? promoHook);
  const [endingCardTouched, setEndingCardTouched] = useState<boolean>(initialTouched);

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
    endingCardTouched,
    updateEndingCardText: (text: string) => { setEndingCardTouched(true); setEndingCardText(text); },
    resetExtras: (nextPromoHook = '') => {
      setBgmUrl(null); setBgmFileName(null); setEnableEndingCard(false);
      setEndingCardText(nextPromoHook); setEndingCardTouched(false);
    },
  };
}

function useCatalogAndBasicState(saved: StudioSavedDraft | null) {
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: publicApi.getCatalog, retry: 1 });
  const liveTemplates = catalogQuery.data?.templates ?? [];
  const liveGroups = catalogQuery.data?.groups ?? [];
  const templates = liveTemplates.length ? liveTemplates : DEFAULT_TEMPLATES;
  const groups = liveGroups.length ? liveGroups : DEFAULT_MENU_GROUPS;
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
  const [generateKeyframes, setGenerateKeyframes] = useState(saved?.generateKeyframes ?? false);

  useEffect(() => {
    if (!liveTemplates.length || !liveGroups.length) return;
    const matched = liveTemplates.find((t) => t.id === selectedTemplateId) ?? liveTemplates[0]!;
    if (matched.id !== selectedTemplateId) setSelectedTemplateId(matched.id);
    setSelectedMenuIds((prev) => {
      const reconciled = reconcileLiveMenuIds(prev, liveGroups, matched.slug);
      return reconciled.join(',') === prev.join(',') ? prev : reconciled;
    });
  }, [liveTemplates, liveGroups, selectedTemplateId]);

  return {
    catalogReady: catalogQuery.isFetched, templates, groups, videoCapabilities, selectedTemplateId, setSelectedTemplateId,
    template, selectedMenuIds, setSelectedMenuIds, assets, setAssets, rescueEnabled, setRescueEnabled,
    business, setBusiness, batchCount, setBatchCount, enableAudio, setEnableAudio, enableSubtitle, setEnableSubtitle,
    generateKeyframes, setGenerateKeyframes,
  };
}

function useDraftAutoSave(userId: string | undefined, payload: StudioSavedDraft) {
  useEffect(() => {
    const timer = window.setTimeout(() => saveStudioDraft(userId, payload), 250);
    return () => window.clearTimeout(timer);
  }, [userId, JSON.stringify(payload)]);
}

function usePrefillApply(params: {
  prefill: StudioPrefillDraft | null; catalogReady: boolean; templates: readonly VideoTemplate[]; groups: readonly MenuGroup[];
  onApply: (draft: StudioPrefillDraft, tpl?: VideoTemplate, menuIds?: string[]) => void; onConsume: () => void;
}) {
  useEffect(() => {
    if (!params.prefill || !params.catalogReady) return;
    const found = params.prefill.templateId ? params.templates.find((t) => t.id === params.prefill!.templateId) : undefined;
    const targetSlug = (found ?? params.templates[0])?.slug ?? '';
    const menuIds = targetSlug
      ? reconcileLiveMenuIds(params.prefill.selectedMenuItemIds ?? [], params.groups, targetSlug)
      : undefined;
    params.onApply(params.prefill, found, menuIds);
    params.onConsume();
  }, [params.prefill, params.catalogReady]);
}

export function useStudioState(prefill: StudioPrefillDraft | null, onConsumePrefill: () => void, onSelectStep?: (step: StudioStepId) => void) {
  const userId = useAuthStore((s) => s.user?.id);
  const [saved] = useState<StudioSavedDraft | null>(() => loadStudioDraft(userId));
  const base = useCatalogAndBasicState(saved);
  const draft = useStudioDraftState(base.videoCapabilities, saved, Boolean(prefill), onSelectStep);
  const extras = useStudioExtrasState(saved, base.business.promoHook);

  useDraftAutoSave(userId, {
    templateId: base.selectedTemplateId, selectedMenuIds: base.selectedMenuIds, business: base.business,
    copyText: draft.copyText, copyHook: draft.copyHook, structureMode: draft.structureMode,
    aspectRatio: draft.aspectRatio, clipDurationSec: draft.clipDurationSec, enableAudio: base.enableAudio,
    enableSubtitle: base.enableSubtitle, generateKeyframes: base.generateKeyframes, voiceProfileId: draft.voiceProfileId, subtitleConfig: draft.subtitleConfig,
    bgmUrl: extras.bgmUrl, bgmFileName: extras.bgmFileName, enableEndingCard: extras.enableEndingCard,
    endingCardText: extras.endingCardText, endingCardTouched: extras.endingCardTouched,
  });

  usePrefillApply({
    prefill, catalogReady: base.catalogReady, templates: base.templates, groups: base.groups, onConsume: onConsumePrefill,
    onApply: (d, found, menuIds) => {
      if (found) base.setSelectedTemplateId(found.id);
      if (menuIds) base.setSelectedMenuIds(menuIds);
      draft.setCopyText(d.copyText ?? ''); draft.setCopyHook('');
      if (d.structureMode) draft.setStructureMode(d.structureMode);
      draft.setVoiceProfileId(d.voiceProfileId ?? null); draft.setSubtitleConfig(d.subtitleConfig ?? DEFAULT_SUBTITLE_CONFIG);
      const safe = resolveSafeVideoSpecs(base.videoCapabilities, d.aspectRatio ?? draft.aspectRatio, d.clipDurationSec ?? draft.clipDurationSec);
      draft.setAspectRatio(safe.aspectRatio); draft.setClipDurationSec(safe.clipDurationSec);
      const nextPromo = d.promoHook ?? '';
      base.setBusiness({ businessName: d.businessName ?? '', productHighlights: d.productHighlights ?? '', promoHook: nextPromo });
      extras.resetExtras(nextPromo); draft.resetOutputs(); onSelectStep?.('materials');
    },
  });

  const resetDraft = () => {
    clearStudioDraft(userId);
    base.setBusiness(INITIAL_BUSINESS); base.setAssets([]); base.setBatchCount(1); base.setEnableAudio(true); base.setEnableSubtitle(true); base.setGenerateKeyframes(false);
    draft.setCopyText(''); draft.setCopyHook(''); draft.setVoiceProfileId(null); draft.setSubtitleConfig(DEFAULT_SUBTITLE_CONFIG); draft.setSegmentCountHint(null);
    extras.resetExtras(''); draft.resetOutputs(); onSelectStep?.('template');
    notifyToast('info', '已清空当前创作草稿');
  };

  return {
    ...base, ...draft, ...extras, resetDraft,
    selectTemplate: (next: VideoTemplate) => { if (next.id === base.selectedTemplateId) return; base.setSelectedTemplateId(next.id); base.setSelectedMenuIds(buildDefaultSelectedChipIds(base.groups, next.slug)); draft.setStructureMode(next.suggestedStructureMode); draft.resetOutputs(); },
    toggleMenuChip: (group: MenuGroup, itemId: string) => base.setSelectedMenuIds((p) => toggleChipSelection(group, itemId, p)),
  };
}
