// Standalone 4-step Talking-Head Smart Edit & Programmatic Video-Code Studio page.
import { ArrowLeft, ArrowRight, Check, Loader2, PlugZap, Save, Sparkles } from 'lucide-react';
import { OralLivePlayer } from '../components/oral-edit/OralLivePlayer';
import { OralRenderStep } from '../components/oral-edit/OralRenderStep';
import { OralScriptEditor } from '../components/oral-edit/OralScriptEditor';
import { OralStyleStep, OralUploadStep } from '../components/oral-edit/OralStepPanels';
import { ORAL_WIZARD_STEPS, isOralProjectRendering, type OralWizardStep } from '../components/oral-edit/oral-helpers';
import { useOralEditWorkspace } from '../components/oral-edit/useOralEditWorkspace';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { useAuthStore } from '../stores/auth.store';

export interface OralEditPageProps {
  onOpenChannels?: () => void;
}

function OralStepPillsGrid({ step, hasProject, doneMap, onSelectStep }: { step: OralWizardStep; hasProject: boolean; doneMap: Record<OralWizardStep, boolean>; onSelectStep: (s: OralWizardStep) => void }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
      {ORAL_WIZARD_STEPS.map((meta) => {
        const active = meta.step === step;
        const locked = meta.step > 1 && !hasProject;
        const done = doneMap[meta.step];
        return (
          <button
            key={meta.step}
            type="button"
            disabled={locked}
            aria-current={active ? 'step' : undefined}
            onClick={() => !locked && onSelectStep(meta.step)}
            className={`px-3 py-2 rounded-xl border text-left transition-all flex items-center gap-2 min-w-0 ${locked ? 'opacity-50 cursor-not-allowed border-border-subtle bg-elevated' : 'cursor-pointer'} ${active ? 'border-primary bg-primary-soft/75 ring-1 ring-primary' : 'border-border-subtle bg-elevated hover:border-border-strong'}`}
          >
            <span className={`h-6 w-6 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${active ? 'bg-primary text-primary-fg' : done ? 'bg-success text-primary-fg' : 'bg-muted text-text-secondary'}`}>
              {done && !active ? <Check className="h-3.5 w-3.5" /> : meta.step}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-text-primary truncate">{meta.shortTitle}</div>
              <div className="text-[10px] text-text-muted truncate">{meta.badge}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function OralWizardHeader({ step, hasProject, hasScript, isCompleted, onSelectStep }: { step: OralWizardStep; hasProject: boolean; hasScript: boolean; isCompleted: boolean; onSelectStep: (s: OralWizardStep) => void }) {
  const current = ORAL_WIZARD_STEPS[step - 1]!;
  const doneMap: Record<OralWizardStep, boolean> = { 1: hasProject, 2: hasProject, 3: hasScript, 4: isCompleted };
  return (
    <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-3.5 sm:p-4 space-y-3.5">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="primary">口播剪辑 · 第 {current.step} / 4 步</Badge>
          <h1 className="text-base sm:text-lg font-bold text-text-primary leading-tight">{current.fullTitle}</h1>
          <Badge tone={current.step === 4 ? 'primary' : 'success'}>{current.badge}</Badge>
        </div>
        <p className="text-xs text-text-muted leading-relaxed">{current.subtitle}</p>
      </div>
      <OralStepPillsGrid step={step} hasProject={hasProject} doneMap={doneMap} onSelectStep={onSelectStep} />
    </div>
  );
}

function OralStepFooter({
  step,
  canNext,
  onSelectStep,
}: {
  step: OralWizardStep;
  canNext: boolean;
  onSelectStep: (s: OralWizardStep) => void;
}) {
  const prev = step > 1 ? ORAL_WIZARD_STEPS[step - 2]! : null;
  const next = step < 4 ? ORAL_WIZARD_STEPS[step]! : null;
  return (
    <div className="pt-4 border-t border-border-subtle flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
      {prev ? (
        <Button variant="outline" size="md" icon={<ArrowLeft className="h-4 w-4" />} onClick={() => onSelectStep(prev.step)} className="w-full sm:w-auto whitespace-nowrap">
          上一步：{prev.shortTitle}
        </Button>
      ) : (
        <span className="hidden sm:inline-block" />
      )}
      <p className="text-xs text-text-muted text-center">
        {canNext ? '步骤间可自由返回微调，仅第 4 步渲染成片消耗口播次数' : '请先上传口播视频或选择历史项目进入下一步'}
      </p>
      {next ? (
        <Button size="md" disabled={!canNext} onClick={() => onSelectStep(next.step)} className="w-full sm:w-auto whitespace-nowrap">
          <span>下一步：{next.shortTitle}</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Button>
      ) : (
        <span className="hidden sm:inline-block" />
      )}
    </div>
  );
}

function OralScriptStepBody({ ws, isAdmin, renderLocked, onOpenChannels }: { ws: ReturnType<typeof useOralEditWorkspace>; isAdmin: boolean; renderLocked: boolean; onOpenChannels?: () => void }) {
  if (!ws.project) return null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-elevated border border-border-subtle">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-text-primary">AI 剪辑/代码方案（免费生成 · 不扣口播次数）</div>
          <p className="text-[11px] text-text-muted mt-0.5">当前预设：{ws.activePreset?.name ?? '默认'} · 生成后可随时可视化修改或编辑 JSON</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={renderLocked} loading={ws.busy === 'script'} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => void ws.generateScript()}>
            AI 生成代码 / 图解方案
          </Button>
          <Button variant="outline" size="sm" disabled={renderLocked} loading={ws.busy === 'save'} icon={<Save className="h-3.5 w-3.5" />} onClick={() => void ws.saveScript()}>
            保存修改
          </Button>
        </div>
      </div>
      {ws.channelMissing && (
        <div className="px-3.5 py-2.5 rounded-xl bg-warning-bg border border-warning/40 text-warning text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5"><PlugZap className="h-4 w-4 shrink-0" /><span>尚未配置「AI 剪辑/代码」专用模型渠道，请先在后台接入后再生成代码/图解方案。</span></span>
          {isAdmin && onOpenChannels && <Button variant="secondary" size="sm" onClick={onOpenChannels}>去配置「AI 剪辑/代码」渠道</Button>}
        </div>
      )}
      <OralScriptEditor project={ws.project} layoutMode={ws.layoutMode} script={ws.draftScript} disabled={renderLocked} onChangeScript={ws.setDraftScript} />
    </div>
  );
}

export function OralEditPage({ onOpenChannels }: OralEditPageProps) {
  const user = useAuthStore((s) => s.user);
  const ws = useOralEditWorkspace();
  const hasProject = Boolean(ws.project);
  const renderLocked = isOralProjectRendering(ws.project);
  const showSidePlayer = hasProject && (ws.step === 3 || ws.step === 4);

  return (
    <div className="space-y-4">
      <OralWizardHeader step={ws.step} hasProject={hasProject} hasScript={ws.draftScript.overlays.length > 0} isCompleted={ws.project?.status === 'COMPLETED'} onSelectStep={ws.setStep} />

      <div className={showSidePlayer ? 'grid xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start' : ''}>
        <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 sm:p-5 space-y-5 min-w-0">
          {renderLocked && ws.step !== 4 && (
            <div className="px-3.5 py-2.5 rounded-xl bg-warning-bg border border-warning/40 text-warning text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /><span>渲染进行中，请前往第 4 步查看进度或先取消渲染</span></span>
              <Button variant="secondary" size="sm" onClick={() => ws.setStep(4)}>查看渲染进度</Button>
            </div>
          )}
          {ws.step === 1 && (
            <OralUploadStep project={ws.project} projects={ws.projects} uploading={ws.uploadBusy === 'upload'} reanalyzing={ws.uploadBusy === 'reanalyze'} renderLocked={renderLocked} cutSilence={ws.cutSilence} silenceMode={ws.silenceMode} onUploadFile={(f) => void ws.uploadFile(f)} onSelectProject={(p) => { ws.hydrateProject(p); ws.setStep(p.status === 'COMPLETED' ? 4 : 2); }} onChangeSilence={(c, m) => void ws.reanalyzeSilence(c, m)} />
          )}
          {ws.step === 2 && (
            <OralStyleStep presets={ws.presets} selectedPresetId={ws.selectedPresetId} visualStyle={ws.visualStyle} layoutMode={ws.layoutMode} enableSubtitle={ws.enableSubtitle} subtitleConfig={ws.subtitleConfig} transcriptText={ws.transcriptText} customNote={ws.customNote} onSelectPreset={ws.selectPreset} onVisualStyle={ws.setVisualStyle} onLayoutMode={ws.setLayoutMode} onToggleSubtitle={ws.setEnableSubtitle} onSubtitleConfig={ws.setSubtitleConfig} onTranscriptText={ws.setTranscriptText} onCustomNote={ws.setCustomNote} />
          )}
          {ws.step === 3 && <OralScriptStepBody ws={ws} isAdmin={user?.role === 'ADMIN'} renderLocked={renderLocked} onOpenChannels={onOpenChannels} />}
          {ws.step === 4 && ws.project && (
            <OralRenderStep project={ws.project} preset={ws.activePreset} projects={ws.projects} visualStyle={ws.visualStyle} layoutMode={ws.layoutMode} cutSilence={ws.cutSilence} enableSubtitle={ws.enableSubtitle} overlayCount={ws.draftScript.overlays.length} rendering={ws.busy === 'render'} cancelling={ws.busy === 'cancel'} deleting={ws.busy === 'delete'} onRender={() => void ws.renderProject()} onCancel={() => void ws.cancelProject()} onSelectProject={(p) => ws.hydrateProject(p)} onDeleteProject={(id, done) => void ws.deleteProject(id, done)} />
          )}
          <OralStepFooter step={ws.step} canNext={hasProject} onSelectStep={ws.setStep} />
        </div>

        {showSidePlayer && ws.project && (
          <OralLivePlayer project={ws.project} script={ws.draftScript} visualStyle={ws.visualStyle} enableSubtitle={ws.enableSubtitle} subtitleConfig={ws.subtitleConfig} />
        )}
      </div>
    </div>
  );
}
