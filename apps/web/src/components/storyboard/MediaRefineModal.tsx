// Unified Media Refine modal adapting cleanly to SINGLE_CLIP (no timeline dock) vs MULTI_SEGMENT videos.
import {
  getAnnotationFixMenuItems,
  type MenuItem,
  type VisualSegment,
  type WorkflowDetail,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createIdempotencyKey } from '../../lib/api-client';
import { authApi, publicApi, workflowApi } from '../../lib/api-endpoints';
import { DEFAULT_MENU_GROUPS } from '../../lib/default-catalog';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';
import { Modal } from '../ui/Modal';
import { AnnotationCanvasStage } from './AnnotationCanvasStage';
import { QuickFixChipPanel, resolvePresetFromItem } from './QuickFixChipPanel';
import { ShotTimelineBar } from './ShotTimelineBar';
import type { StageAnnotation } from './types';

export interface MediaRefineModalProps {
  open: boolean;
  mode: 'IMAGE' | 'VIDEO';
  workflowId: string | null;
  initialSegmentIndex?: number;
  sourceImageUrl?: string | null;
  onClose: () => void;
  onUpdated?: (workflow: WorkflowDetail) => void;
}

function extractWorkflowSegments(workflow: WorkflowDetail | undefined): VisualSegment[] {
  if (workflow?.visualPlan?.segments.length) return workflow.visualPlan.segments;
  return (workflow?.shots ?? []).map((s) => ({
    segmentIndex: s.segmentIndex,
    title: s.title,
    durationSec: s.durationSec,
    narration: s.narration,
    visualPrompt: s.visualPrompt,
    cameraHint: s.cameraHint,
    imagePrompt: s.imagePrompt,
  }));
}

function toggleAnnotationChip(prev: readonly StageAnnotation[], annId: string, chip: MenuItem): StageAnnotation[] {
  return prev.map((a) => {
    if (a.id !== annId) return a;
    const exists = a.selectedChipIds.includes(chip.id);
    const nextIds = exists ? a.selectedChipIds.filter((i) => i !== chip.id) : [...a.selectedChipIds, chip.id];
    return { ...a, selectedChipIds: nextIds, preset: resolvePresetFromItem(chip) };
  });
}

async function executeRefineApi(params: {
  mode: 'IMAGE' | 'VIDEO'; workflowId: string; activeSegmentIndex: number; currentTimeSec: number;
  sourceImageUrl: string | null; annotations: readonly StageAnnotation[]; extraNote: string;
}): Promise<{ wf: WorkflowDetail; message: string }> {
  const boxes = params.annotations.map((a, idx) => ({ ...a.box, label: `#${idx + 1}` }));
  const menuItemIds = Array.from(new Set(params.annotations.flatMap((a) => a.selectedChipIds)));
  if (params.mode === 'IMAGE' && params.sourceImageUrl) {
    const wf = await workflowApi.refineImage(params.workflowId, {
      segmentIndex: params.activeSegmentIndex,
      sourceImageUrl: params.sourceImageUrl, boxes, menuItemIds,
      instruction: params.extraNote.trim() || undefined,
    });
    return { wf, message: '图片局部微调完成，已加入候选定妆图（不扣视频次数）' };
  }
  const wf = await workflowApi.refineShot(params.workflowId, params.activeSegmentIndex, {
    segmentIndex: params.activeSegmentIndex, frameTimestampSec: params.currentTimeSec, boxes,
    actionPreset: params.annotations[0]?.preset ?? 'CUSTOM', menuItemIds,
    instruction: params.extraNote.trim() || undefined,
    idempotencyKey: createIdempotencyKey('refine'),
  });
  return { wf, message: `第 ${params.activeSegmentIndex} 段局部重修已提交，正在重新合成成片` };
}

function useRefineSubmission(onDone: (wf: WorkflowDetail) => void) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const [submitting, setSubmitting] = useState(false);
  const [rerollingIndex, setRerollingIndex] = useState<number | null>(null);

  const syncAfter = async (wf: WorkflowDetail) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workflows'] }),
      queryClient.invalidateQueries({ queryKey: ['workflow', wf.id] }),
      queryClient.invalidateQueries({ queryKey: ['quota'] }),
    ]);
    void authApi.me().then(setUser).catch(() => undefined);
    onDone(wf);
  };

  const submitRefine = async (params: Parameters<typeof executeRefineApi>[0]) => {
    if (params.annotations.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const { wf, message } = await executeRefineApi(params);
      notifyToast('success', message);
      await syncAfter(wf);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSubmitting(false); }
  };

  const rerollSegment = async (workflowId: string, segmentIndex: number) => {
    if (rerollingIndex !== null) return;
    setRerollingIndex(segmentIndex);
    try {
      const wf = await workflowApi.rerollShot(workflowId, segmentIndex, {
        segmentIndex, idempotencyKey: createIdempotencyKey('reroll'),
      });
      notifyToast('success', `第 ${segmentIndex} 段单段重拍已提交`);
      await syncAfter(wf);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setRerollingIndex(null); }
  };

  return { submitting, rerollingIndex, submitRefine, rerollSegment };
}

function useRefineLocalState(props: MediaRefineModalProps, segments: readonly VisualSegment[]) {
  const [activeSegmentIndex, setActiveSegmentIndex] = useState(props.initialSegmentIndex ?? 1);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [annotations, setAnnotations] = useState<StageAnnotation[]>([]);
  const [extraNote, setExtraNote] = useState('');

  useEffect(() => {
    setActiveSegmentIndex(props.initialSegmentIndex ?? segments[0]?.segmentIndex ?? 1);
    setAnnotations([]); setExtraNote(''); setCurrentTimeSec(0);
  }, [props.open, props.workflowId, props.initialSegmentIndex, props.sourceImageUrl]);

  return { activeSegmentIndex, setActiveSegmentIndex, currentTimeSec, setCurrentTimeSec, annotations, setAnnotations, extraNote, setExtraNote };
}

export function MediaRefineModal(props: MediaRefineModalProps) {
  const wfQuery = useQuery({ queryKey: ['workflow', props.workflowId], queryFn: () => workflowApi.get(props.workflowId!), enabled: props.open && Boolean(props.workflowId) });
  const catalogQuery = useQuery({ queryKey: ['catalog'], queryFn: publicApi.getCatalog, retry: 1 });
  const fixItems = getAnnotationFixMenuItems(catalogQuery.data?.groups.length ? catalogQuery.data.groups : DEFAULT_MENU_GROUPS);
  const segments = extractWorkflowSegments(wfQuery.data);
  const st = useRefineLocalState(props, segments);
  const sub = useRefineSubmission((wf) => {
    st.setAnnotations([]); st.setExtraNote(''); props.onUpdated?.(wf);
    if (props.mode === 'IMAGE') props.onClose();
  });
  const activeSeg = segments.find((s) => s.segmentIndex === st.activeSegmentIndex) ?? segments[0];
  const liveShot = wfQuery.data?.shots.find((s) => s.segmentIndex === st.activeSegmentIndex);
  const showTimeline = props.mode === 'VIDEO' && segments.length > 1;

  return (
    <Modal open={props.open} maxWidthClass="max-w-5xl" title={props.mode === 'IMAGE' ? `首帧图片拉框微调 · 第${st.activeSegmentIndex}段` : `画面拉框微调工坊 · ${wfQuery.data?.title ?? '加载中...'}`} subtitle={props.mode === 'IMAGE' ? '拉框选区 + 点选快捷芯片局部重绘首帧图，不扣视频次数' : showTimeline ? '多段视频可按段拉框精修或单段重拍（消耗 1 次）' : '在视频画面上直接拉框选区 + 点选快捷芯片局部重修（消耗 1 次）'} onClose={props.onClose}>
      <div className="space-y-4">
        <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
          <AnnotationCanvasStage mode={props.mode} aspectRatio={wfQuery.data?.aspectRatio ?? '9:16'} imageUrl={props.sourceImageUrl} videoUrl={liveShot?.videoUrl ?? wfQuery.data?.finalVideoUrl ?? null} coverUrl={liveShot?.coverUrl ?? wfQuery.data?.coverUrl ?? null} shotTitle={activeSeg?.title ?? `画面 ${st.activeSegmentIndex}`} durationSec={activeSeg?.durationSec ?? wfQuery.data?.clipDurationSec ?? 5} currentTimeSec={st.currentTimeSec} annotations={st.annotations} onSeekTime={st.setCurrentTimeSec} onAddAnnotation={(box, ts) => st.setAnnotations((p) => [...p, { id: `ann-${Date.now()}-${p.length}`, slotIndex: p.length, timestampSec: ts, box, preset: 'CUSTOM', selectedChipIds: [] }])} onClearAnnotations={() => st.setAnnotations([])} />
          <QuickFixChipPanel mode={props.mode} fixItems={fixItems} annotations={st.annotations} extraNote={st.extraNote} submitting={sub.submitting} onToggleChip={(id, chip) => st.setAnnotations((p) => toggleAnnotationChip(p, id, chip))} onRemoveAnnotation={(id) => st.setAnnotations((p) => p.filter((a) => a.id !== id))} onChangeNote={st.setExtraNote} onSubmitRefine={() => props.workflowId && void sub.submitRefine({ mode: props.mode, workflowId: props.workflowId, activeSegmentIndex: st.activeSegmentIndex, currentTimeSec: st.currentTimeSec, sourceImageUrl: props.sourceImageUrl ?? null, annotations: st.annotations, extraNote: st.extraNote })} />
        </div>
        {showTimeline && (
          <ShotTimelineBar segments={segments} activeSegmentIndex={st.activeSegmentIndex} rerollingIndex={sub.rerollingIndex} onSelectSegment={(idx) => { st.setActiveSegmentIndex(idx); st.setAnnotations([]); st.setCurrentTimeSec(0); }} onRerollSegment={(idx) => props.workflowId && void sub.rerollSegment(props.workflowId, idx)} />
        )}
      </div>
    </Modal>
  );
}
