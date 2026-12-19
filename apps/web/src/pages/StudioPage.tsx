// 5-Step Focused Wizard Studio rendering strictly one step per screen with live delivery preview on Steps 2-5.
import type { UserProfile, WorkflowDetail } from '@yusan/shared';
import { AlertTriangle, CalendarClock, PlugZap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { StudioStepId } from '../components/layout/nav-types';
import { MediaRefineModal } from '../components/storyboard/MediaRefineModal';
import { LiveDeliveryPanel } from '../components/studio/LiveDeliveryPanel';
import { StudioStageBar } from '../components/studio/StudioStageBar';
import { StudioStepFooterBar } from '../components/studio/StudioStepFooterBar';
import { StudioFocusedStepCard } from '../components/studio/StudioStepViews';
import { TemplateSelectorGrid } from '../components/studio/TemplateSelectorGrid';
import { computeStudioBilling, inferCompletedStages } from '../components/studio/studio-helpers';
import { useStudioActions } from '../components/studio/useStudioActions';
import { useStudioState } from '../components/studio/useStudioState';
import { Button } from '../components/ui/Button';
import type { StudioPrefillDraft } from '../lib/api-types';
import { useAuthStore } from '../stores/auth.store';

export interface StudioPageProps {
  activeStep?: StudioStepId;
  onSelectStep?: (step: StudioStepId) => void;
  prefill: StudioPrefillDraft | null;
  onConsumePrefill: () => void;
  onOpenChannels?: () => void;
}

interface RefineTarget {
  mode: 'IMAGE' | 'VIDEO';
  workflowId: string;
  segmentIndex: number;
  sourceImageUrl?: string;
}

function StudioNoChannelsBanner({ isAdmin, onOpenChannels }: { isAdmin: boolean; onOpenChannels?: () => void }) {
  return (
    <div className="px-4 py-2.5 rounded-2xl border border-warning/40 bg-warning-bg text-warning text-xs flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 min-w-0">
        <PlugZap className="h-4 w-4 shrink-0" />
        <span>
          {isAdmin
            ? '尚未配置 AI 模型渠道，请先前往「管理后台 → API 模型配置」接入大模型 API 后开始创作。'
            : '当前站点尚未配置可用 AI 模型渠道，请联系管理员在后台完成模型接入。'}
        </span>
      </div>
      {isAdmin && onOpenChannels && (
        <Button variant="secondary" size="sm" onClick={onOpenChannels} className="shrink-0">去配置模型渠道</Button>
      )}
    </div>
  );
}

function StudioQuotaNoticeBanner({ user }: { user: UserProfile | null }) {
  if (!user) return null;
  const zeroQuota = !user.videoQuotaUnlimited && user.videoQuotaRemaining <= 0;
  const daysLeft = user.expiresAt ? Math.ceil((new Date(user.expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  const expiringSoon = daysLeft !== null && daysLeft <= 7;
  if (!zeroQuota && !expiringSoon) return null;

  return (
    <div className="px-4 py-2.5 rounded-2xl border border-warning/40 bg-warning-bg text-warning text-xs flex items-center gap-2.5">
      {zeroQuota ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CalendarClock className="h-4 w-4 shrink-0" />}
      <span>
        {zeroQuota
          ? '当前可用视频生成次数为 0：你仍可免费使用 AI 写文案、首帧定妆图与专属声音克隆；如需合成视频，请联系管理员补充次数。'
          : `账号有效期剩余 ${Math.max(0, daysLeft ?? 0)} 天（${new Date(user.expiresAt!).toLocaleDateString('zh-CN')} 到期），如需续期请联系管理员。`}
      </span>
    </div>
  );
}

export function StudioPage({ activeStep = 'template', onSelectStep, prefill, onConsumePrefill, onOpenChannels }: StudioPageProps) {
  const user = useAuthStore((s) => s.user);
  const goStep = (step: StudioStepId) => onSelectStep?.(step);
  const st = useStudioState(prefill, onConsumePrefill, onSelectStep);
  const act = useStudioActions(st);
  const [refineTarget, setRefineTarget] = useState<RefineTarget | null>(null);
  const billing = computeStudioBilling({
    structureMode: st.structureMode, copyText: st.copyText, segmentCountHint: st.segmentCountHint,
    draftSegmentsCount: st.draftSegments.length, assetsCount: st.assets.length,
    templateBaseCost: st.template.videoCostCount, batchCount: st.batchCount,
  });
  const completed = inferCompletedStages({
    assetsCount: st.assets.length, businessName: st.business.businessName,
    productHighlights: st.business.productHighlights, copyText: st.copyText,
    segments: st.draftSegments, workflow: st.activeWorkflow,
  });
  const prevStepRef = useRef<StudioStepId>(activeStep);
  useEffect(() => {
    if (prevStepRef.current === activeStep) return;
    prevStepRef.current = activeStep;
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeStep]);
  const handleRefineUpdated = (wf: WorkflowDetail) => {
    st.setActiveWorkflow(wf);
    if (wf.visualPlan?.segments.length) st.setDraftSegments(wf.visualPlan.segments);
  };

  return (
    <div className="space-y-4">
      {st.catalogReady && st.videoCapabilities.activeModels.length === 0 && (
        <StudioNoChannelsBanner isAdmin={user?.role === 'ADMIN'} onOpenChannels={onOpenChannels} />
      )}
      <StudioQuotaNoticeBanner user={user} />
      <StudioStageBar activeStep={activeStep} completed={completed} workflow={st.activeWorkflow} autoBusy={act.videoBusy} costCount={billing.unitCost} onSelectStep={goStep} onOneClickAuto={() => void act.generateVideo(1)} onResetDraft={st.resetDraft} />
      {activeStep === 'template' ? (
        <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 sm:p-6 space-y-5">
          <TemplateSelectorGrid templates={st.templates} selectedId={st.template.id} onSelect={st.selectTemplate} />
          <StudioStepFooterBar activeStep="template" templateName={st.template.name} onSelectStep={goStep} />
        </div>
      ) : (
        <div className="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
          <StudioFocusedStepCard activeStep={activeStep} st={st} act={act} billing={billing} onSelectStep={goStep} onOpenImageRefine={(img) => st.activeWorkflow && setRefineTarget({ mode: 'IMAGE', workflowId: st.activeWorkflow.id, segmentIndex: img.segmentIndex, sourceImageUrl: img.imageUrl })} />
          <LiveDeliveryPanel template={st.template} structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} enableSubtitle={st.enableSubtitle} subtitleConfig={st.subtitleConfig} copyText={st.copyText} draftSegments={st.structureMode === 'SINGLE_CLIP' ? st.draftSegments.slice(0, 1) : st.draftSegments} workflow={st.activeWorkflow} liveEvent={st.liveEvent} cancelling={act.cancelling} fissionBusy={act.fissionBusy} onCancelVideo={() => void act.cancelVideo()} onOpenRefine={() => st.activeWorkflow && setRefineTarget({ mode: 'VIDEO', workflowId: st.activeWorkflow.id, segmentIndex: 1 })} onRunFission={() => void act.runFission()} onResetPreview={() => { st.setActiveWorkflow(null); st.setLiveEvent(null); }} />
        </div>
      )}
      <MediaRefineModal open={Boolean(refineTarget)} mode={refineTarget?.mode ?? 'VIDEO'} workflowId={refineTarget?.workflowId ?? null} initialSegmentIndex={refineTarget?.segmentIndex ?? 1} sourceImageUrl={refineTarget?.sourceImageUrl ?? null} onClose={() => setRefineTarget(null)} onUpdated={handleRefineUpdated} />
    </div>
  );
}
