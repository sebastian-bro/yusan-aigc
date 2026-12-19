// 5-step wizard header with novice guidance, horizontal clickable stepper, power shortcut, and live task jump.
import type { WorkflowDetail } from '@yusan/shared';
import { ArrowRight, Check, CheckCircle2, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { STUDIO_STEP_META, type StudioStepId } from '../layout/nav-types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { getAdjacentStudioSteps } from './studio-helpers';

export interface StudioStageBarProps {
  activeStep: StudioStepId;
  completed: Record<StudioStepId, boolean>;
  workflow: WorkflowDetail | null;
  autoBusy: boolean;
  costCount: number;
  onSelectStep: (step: StudioStepId) => void;
  onOneClickAuto: () => void;
  onResetDraft: () => void;
}

function ActiveTaskNoticeStrip({
  workflow,
  activeStep,
  onJumpRender,
}: {
  workflow: WorkflowDetail | null;
  activeStep: StudioStepId;
  onJumpRender: () => void;
}) {
  if (!workflow || activeStep === 'render') return null;
  const running = workflow.status === 'QUEUED' || workflow.status === 'PROCESSING';
  const done = workflow.status === 'COMPLETED' && Boolean(workflow.finalVideoUrl);
  if (!running && !done) return null;

  return (
    <button
      type="button"
      onClick={onJumpRender}
      className={`w-full px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 transition-opacity hover:opacity-90 cursor-pointer ${
        running
          ? 'bg-warning-bg border-warning/40 text-warning'
          : 'bg-success-bg border-success/40 text-success'
      }`}
    >
      <span className="inline-flex items-center gap-2 min-w-0 font-medium">
        {running ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
        <span className="truncate">
          {running ? '当前有视频任务正在生成中，点击前往第 5 步查看实时进度' : '最新成片已生成完毕，点击前往第 5 步预览、下载或拉框微调'}
        </span>
      </span>
      <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0">
        <span>查看进度</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}

function StudioStepPills({
  activeStep,
  completed,
  onSelectStep,
}: {
  activeStep: StudioStepId;
  completed: Record<StudioStepId, boolean>;
  onSelectStep: (step: StudioStepId) => void;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
      {STUDIO_STEP_META.map((step) => {
        const active = activeStep === step.id;
        const done = completed[step.id];
        return (
          <button
            key={step.id}
            type="button"
            aria-current={active ? 'step' : undefined}
            onClick={() => onSelectStep(step.id)}
            className={`px-3 py-2 rounded-xl border text-left transition-all flex items-center gap-2 cursor-pointer min-w-0 ${
              active ? 'border-primary bg-primary-soft/75 ring-1 ring-primary' : 'border-border-subtle bg-elevated hover:border-border-strong'
            }`}
          >
            <span className={`h-6 w-6 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${active ? 'bg-primary text-primary-fg' : done ? 'bg-success text-primary-fg' : 'bg-muted text-text-secondary'}`}>
              {done && !active ? <Check className="h-3.5 w-3.5" /> : step.order}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-text-primary truncate">{step.shortTitle}</div>
              <div className="text-[10px] text-text-muted truncate">{step.badge}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function StudioStageBar(props: StudioStageBarProps) {
  const { current } = getAdjacentStudioSteps(props.activeStep);

  return (
    <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-3.5 sm:p-4 space-y-3.5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="primary">第 {current.order} / 5 步</Badge>
            <h1 className="text-base sm:text-lg font-bold text-text-primary leading-tight">{current.fullTitle}</h1>
            <Badge tone={current.badgeTone}>{current.badge}</Badge>
          </div>
          <p className="text-xs text-text-muted leading-relaxed">{current.subtitle}</p>
        </div>
        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={props.onResetDraft} className="whitespace-nowrap">重置草稿</Button>
          {props.activeStep !== 'render' && (
            <Button size="sm" loading={props.autoBusy} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={props.onOneClickAuto} className="whitespace-nowrap">
              一键全自动出片（消耗 {props.costCount} 次）
            </Button>
          )}
        </div>
      </div>
      <StudioStepPills activeStep={props.activeStep} completed={props.completed} onSelectStep={props.onSelectStep} />
      <ActiveTaskNoticeStrip workflow={props.workflow} activeStep={props.activeStep} onJumpRender={() => props.onSelectStep('render')} />
    </div>
  );
}
