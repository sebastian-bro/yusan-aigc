// Live SSE workflow progress tracking with periodic status-poll fallback and mid-render reload recovery.
import type { WorkflowDetail, WorkflowProgressEvent } from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { authApi, workflowApi } from '../../lib/api-endpoints';
import { subscribeWorkflowProgress } from '../../lib/sse-client';
import { useAuthStore } from '../../stores/auth.store';
import { notifyToast } from '../../stores/toast.store';

const FALLBACK_POLL_MS = 3000;

function isTerminal(status: WorkflowProgressEvent['status']): boolean {
  return status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED';
}

function startWorkflowPollLoop(
  workflowId: string,
  isSettled: () => boolean,
  onEvent: (evt: WorkflowProgressEvent) => void,
  onTerminal: (status: WorkflowProgressEvent['status'], messageZh?: string | null) => void,
): () => void {
  const pollOnce = () => {
    void workflowApi.get(workflowId).then((wf) => {
      if (isSettled()) return;
      onEvent({
        workflowId: wf.id,
        status: wf.status,
        stage: wf.status,
        progress: wf.progress,
        messageZh: wf.errorMsg || '正在同步最新渲染进度...',
        timestamp: wf.updatedAt,
      });
      if (isTerminal(wf.status)) onTerminal(wf.status, wf.errorMsg);
    }).catch(() => undefined);
  };
  pollOnce();
  const timer = window.setInterval(pollOnce, FALLBACK_POLL_MS);
  return () => window.clearInterval(timer);
}

export function useWorkflowLiveSync(
  activeWorkflow: WorkflowDetail | null,
  onSync: (wf: WorkflowDetail) => void,
  onEvent: (evt: WorkflowProgressEvent | null) => void,
): void {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const runningId = activeWorkflow && (activeWorkflow.status === 'QUEUED' || activeWorkflow.status === 'PROCESSING') ? activeWorkflow.id : null;

  useEffect(() => {
    if (!runningId) { onEvent(null); return; }
    let settled = false;
    let stopPoll: (() => void) | null = null;
    const handleTerminal = (status: WorkflowProgressEvent['status'], messageZh?: string | null) => {
      if (settled) return;
      settled = true;
      stopPoll?.();
      void workflowApi.get(runningId).then(onSync).catch(() => undefined);
      void Promise.all([queryClient.invalidateQueries({ queryKey: ['workflows'] }), queryClient.invalidateQueries({ queryKey: ['quota'] })]);
      void authApi.me().then(setUser).catch(() => undefined);
      if (status === 'COMPLETED') notifyToast('success', '视频成片已合成完成！');
      if (status === 'FAILED') notifyToast('error', messageZh || '生成失败，次数已自动退还');
      if (status === 'CANCELLED') notifyToast('info', '生成任务已取消，冻结次数已退还');
    };
    const unsubscribe = subscribeWorkflowProgress({
      workflowId: runningId,
      onEvent: (evt) => { onEvent(evt); if (isTerminal(evt.status)) handleTerminal(evt.status, evt.messageZh); },
      onError: () => { if (!settled && !stopPoll) stopPoll = startWorkflowPollLoop(runningId, () => settled, onEvent, handleTerminal); },
    });
    return () => { settled = true; stopPoll?.(); unsubscribe(); };
  }, [runningId]);
}

export function shouldRunWorkflowRecovery(alreadyChecked: boolean, hasActiveWorkflow: boolean, hasPrefill: boolean): boolean {
  return !alreadyChecked && !hasActiveWorkflow && !hasPrefill;
}

export function useRunningWorkflowRecovery(
  activeWorkflow: WorkflowDetail | null,
  hasPrefill: boolean,
  onRecover: (wf: WorkflowDetail) => void,
): void {
  const checkedRef = useRef(hasPrefill);
  useEffect(() => {
    if (hasPrefill) {
      checkedRef.current = true;
      return;
    }
    if (!shouldRunWorkflowRecovery(checkedRef.current, Boolean(activeWorkflow), hasPrefill)) return;
    let cancelled = false;
    checkedRef.current = true;
    void workflowApi.list()
      .then((list) => {
        if (cancelled) return null;
        const running = list.find((w) => w.status === 'QUEUED' || w.status === 'PROCESSING');
        return running ? workflowApi.get(running.id) : null;
      })
      .then((detail) => {
        if (cancelled) return;
        if (detail && (detail.status === 'QUEUED' || detail.status === 'PROCESSING')) {
          onRecover(detail);
          notifyToast('info', '已自动恢复正在渲染中的视频进度');
        }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [hasPrefill]);
}
