// Stateful orchestration hook for 4-step Oral-Edit upload, silence analysis, AI code script, and render polling.
import {
  DEFAULT_SUBTITLE_CONFIG,
  type OralEditPreset,
  type OralEditProject,
  type OralEditScript,
  type OralEditStyle,
  type OralLayoutMode,
  type OralSilenceMode,
  type SubtitleConfig,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createIdempotencyKey } from '../../lib/api-client';
import { authApi } from '../../lib/api-endpoints';
import { oralEditApi } from '../../lib/api-oral-edit';
import { ApiClientError, resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import { isOralProjectRendering, type OralWizardStep } from './oral-helpers';

const EMPTY_SCRIPT: OralEditScript = { summaryTitle: '口播智能图解', styleTheme: 'TECH_DARK', overlays: [], subtitles: [] };
const RENDER_LOCK_MSG = '渲染进行中，请前往第 4 步查看进度或先取消渲染';

function useOralPolling(project: OralEditProject | null, onUpdate: (p: OralEditProject) => void, onTerminal: () => void) {
  const isRunning = project?.status === 'QUEUED' || project?.status === 'PROCESSING';
  const projectId = project?.id ?? null;

  useEffect(() => {
    if (!isRunning || !projectId) return;
    let active = true;
    const timer = window.setInterval(() => {
      void oralEditApi.getProject(projectId).then((next) => {
        if (!active) return;
        onUpdate(next);
        if (next.status !== 'QUEUED' && next.status !== 'PROCESSING') {
          onTerminal();
          if (next.status === 'COMPLETED') notifyToast('success', '口播高清成片已渲染完成！');
          else if (next.status === 'FAILED') notifyToast('error', next.errorMsg || '口播渲染失败，已退还额度');
        }
      }).catch(() => undefined);
    }, 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, [isRunning, projectId]);
}

function useOralFormSync() {
  const [step, setStep] = useState<OralWizardStep>(1);
  const [project, setProject] = useState<OralEditProject | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [cutSilence, setCutSilence] = useState(true);
  const [silenceMode, setSilenceMode] = useState<OralSilenceMode>('BALANCED');
  const [visualStyle, setVisualStyle] = useState<OralEditStyle>('TECH_DARK');
  const [layoutMode, setLayoutMode] = useState<OralLayoutMode>('BOTTOM_CARD');
  const [enableSubtitle, setEnableSubtitle] = useState(true);
  const [subtitleConfig, setSubtitleConfig] = useState<SubtitleConfig>(DEFAULT_SUBTITLE_CONFIG);
  const [transcriptText, setTranscriptText] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [draftScript, setDraftScript] = useState<OralEditScript>(EMPTY_SCRIPT);

  const hydrateProject = (p: OralEditProject) => {
    setProject(p);
    if (p.presetId) setSelectedPresetId(p.presetId);
    setCutSilence(p.cutSilence);
    setSilenceMode(p.silenceAggressiveness);
    setVisualStyle(p.visualStyle);
    setLayoutMode(p.layoutMode);
    setEnableSubtitle(p.enableSubtitle);
    setSubtitleConfig(p.subtitleConfig ?? DEFAULT_SUBTITLE_CONFIG);
    setTranscriptText(p.transcriptText ?? '');
    setCustomNote(p.customNote ?? '');
    setDraftScript(p.editScript ?? { ...EMPTY_SCRIPT, summaryTitle: p.title, styleTheme: p.visualStyle, subtitles: p.transcriptSegments });
  };

  return {
    step, setStep, project, setProject, selectedPresetId, setSelectedPresetId,
    cutSilence, setCutSilence, silenceMode, setSilenceMode, visualStyle, setVisualStyle,
    layoutMode, setLayoutMode, enableSubtitle, setEnableSubtitle, subtitleConfig, setSubtitleConfig,
    transcriptText, setTranscriptText, customNote, setCustomNote, draftScript, setDraftScript, hydrateProject,
  };
}

type OralBusyKind = 'script' | 'save' | 'render' | 'cancel' | 'delete' | null;

function useOralScriptActions(form: ReturnType<typeof useOralFormSync>, activePreset: OralEditPreset | null, syncAll: () => Promise<void>, busy: OralBusyKind, setBusy: (b: OralBusyKind) => void) {
  const [channelMissing, setChannelMissing] = useState(false);

  const generateScript = async () => {
    if (!form.project || !activePreset || busy) return;
    if (isOralProjectRendering(form.project)) { notifyToast('warning', RENDER_LOCK_MSG); return; }
    setBusy('script'); setChannelMissing(false);
    try {
      const updated = await oralEditApi.generateScript(form.project.id, {
        presetId: activePreset.id, visualStyle: form.visualStyle, layoutMode: form.layoutMode,
        transcriptText: form.transcriptText.trim() || undefined, customNote: form.customNote.trim() || undefined,
        cutSilence: form.cutSilence, silenceAggressiveness: form.silenceMode, enableSubtitle: form.enableSubtitle, subtitleConfig: form.subtitleConfig,
      });
      form.hydrateProject(updated); await syncAll();
      notifyToast('success', `已生成 ${updated.editScript?.overlays.length ?? 0} 张代码/图解方案（不扣次数）`);
    } catch (e) {
      if (e instanceof ApiClientError && e.code === 'ORAL_CHANNEL_REQUIRED') setChannelMissing(true);
      notifyToast('error', resolveFriendlyErrorZh(e));
    } finally { setBusy(null); }
  };

  const saveScript = async () => {
    if (!form.project || busy) return;
    if (isOralProjectRendering(form.project)) { notifyToast('warning', RENDER_LOCK_MSG); return; }
    setBusy('save');
    try {
      const updated = await oralEditApi.updateScript(form.project.id, {
        visualStyle: form.visualStyle, layoutMode: form.layoutMode, enableSubtitle: form.enableSubtitle,
        subtitleConfig: form.subtitleConfig, transcriptText: form.transcriptText.trim() || undefined,
        customNote: form.customNote.trim() || null, editScript: { ...form.draftScript, styleTheme: form.visualStyle },
      });
      form.hydrateProject(updated); notifyToast('success', '代码与图解修改已保存');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  return { channelMissing, generateScript, saveScript };
}

function useOralRenderActions(form: ReturnType<typeof useOralFormSync>, activePreset: OralEditPreset | null, syncAll: () => Promise<void>, busy: OralBusyKind, setBusy: (b: OralBusyKind) => void) {
  const renderProject = async () => {
    if (!form.project || busy) return;
    setBusy('render');
    try {
      const updated = await oralEditApi.renderProject(form.project.id, {
        presetId: activePreset?.id, visualStyle: form.visualStyle, layoutMode: form.layoutMode,
        cutSilence: form.cutSilence, silenceAggressiveness: form.silenceMode, enableSubtitle: form.enableSubtitle,
        subtitleConfig: form.subtitleConfig, editScript: { ...form.draftScript, styleTheme: form.visualStyle },
        idempotencyKey: createIdempotencyKey('oral'),
      });
      form.hydrateProject(updated); await syncAll(); notifyToast('info', '已提交口播高清渲染任务，请稍候...');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  const cancelProject = async () => {
    if (!form.project || busy) return;
    setBusy('cancel');
    try { form.hydrateProject(await oralEditApi.cancelProject(form.project.id)); await syncAll(); notifyToast('info', '已取消渲染，冻结额度已退还'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  const deleteProject = async (id: string, onDone: () => void) => {
    if (busy) return;
    setBusy('delete');
    try {
      await oralEditApi.deleteProject(id);
      if (form.project?.id === id) { form.setProject(null); form.setStep(1); }
      await syncAll(); onDone(); notifyToast('info', '已删除该口播项目');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  return { renderProject, cancelProject, deleteProject };
}

function useOralUploadActions(form: ReturnType<typeof useOralFormSync>, activePreset: OralEditPreset | null, syncAll: () => Promise<void>) {
  const [uploadBusy, setUploadBusy] = useState<'upload' | 'reanalyze' | null>(null);

  const uploadFile = async (file: File) => {
    if (uploadBusy) return;
    if (isOralProjectRendering(form.project)) { notifyToast('warning', RENDER_LOCK_MSG); return; }
    setUploadBusy('upload');
    try {
      const created = await oralEditApi.uploadProject(file, { presetId: activePreset?.id, cutSilence: form.cutSilence, silenceAggressiveness: form.silenceMode });
      form.hydrateProject(created); await syncAll();
      notifyToast('success', `解析完成：检测到 ${created.silenceCount} 处气口，可省 ${created.silenceRemovedSec.toFixed(1)}s`);
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setUploadBusy(null); }
  };

  const reanalyzeSilence = async (nextCut: boolean, nextMode: OralSilenceMode) => {
    if (uploadBusy) return;
    if (isOralProjectRendering(form.project)) { notifyToast('warning', RENDER_LOCK_MSG); return; }
    form.setCutSilence(nextCut); form.setSilenceMode(nextMode);
    if (!form.project) return;
    setUploadBusy('reanalyze');
    try {
      const updated = await oralEditApi.reanalyzeSilence(form.project.id, { cutSilence: nextCut, silenceAggressiveness: nextMode });
      form.hydrateProject(updated);
      notifyToast('info', nextCut ? `已重算气口：预计剪除 ${updated.silenceRemovedSec.toFixed(1)}s` : '已关闭气口剪除，将保留完整原片');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setUploadBusy(null); }
  };

  return { uploadBusy, uploadFile, reanalyzeSilence };
}

export function useOralEditWorkspace() {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const presetsQuery = useQuery({ queryKey: ['oral-presets'], queryFn: oralEditApi.listPresets, retry: 1 });
  const projectsQuery = useQuery({ queryKey: ['oral-projects'], queryFn: oralEditApi.listProjects, retry: 1 });
  const form = useOralFormSync();
  const [busy, setBusy] = useState<OralBusyKind>(null);
  const presets = presetsQuery.data ?? [];
  const projects = projectsQuery.data ?? [];
  const activePreset = presets.find((p) => p.id === form.selectedPresetId) ?? presets[0] ?? null;

  useEffect(() => { if (!form.selectedPresetId && presets[0]) form.setSelectedPresetId(presets[0].id); }, [presets, form.selectedPresetId]);

  const syncAll = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['oral-projects'] }), queryClient.invalidateQueries({ queryKey: ['quota'] })]);
    void authApi.me().then(setUser).catch(() => undefined);
  };

  useOralPolling(form.project, form.hydrateProject, () => { void syncAll(); });
  const scriptAct = useOralScriptActions(form, activePreset, syncAll, busy, setBusy);
  const renderAct = useOralRenderActions(form, activePreset, syncAll, busy, setBusy);
  const uploadAct = useOralUploadActions(form, activePreset, syncAll);
  const selectPreset = (preset: OralEditPreset) => {
    form.setSelectedPresetId(preset.id); form.setVisualStyle(preset.visualStyle);
    form.setLayoutMode(preset.layoutMode); form.setEnableSubtitle(preset.defaultEnableSubtitle);
  };

  return { ...form, busy, ...scriptAct, ...renderAct, ...uploadAct, presets, projects, activePreset, selectPreset };
}
