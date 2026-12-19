// Unified 4-Stage Copy-First Studio with quota/expiry banner, draft recovery, and live subtitle preview.
import type { GeneratedImageOption, UserProfile, WorkflowDetail } from '@yusan/shared';
import { AlertTriangle, CalendarClock, PlugZap } from 'lucide-react';
import { useRef, useState, type RefObject } from 'react';
import { MediaRefineModal } from '../components/storyboard/MediaRefineModal';
import { Button } from '../components/ui/Button';
import { AssetAndBusinessPanel } from '../components/studio/AssetAndBusinessPanel';
import { CopyFirstPanel } from '../components/studio/CopyFirstPanel';
import { KeyframeImagePanel } from '../components/studio/KeyframeImagePanel';
import { LiveDeliveryPanel } from '../components/studio/LiveDeliveryPanel';
import { StudioStageBar } from '../components/studio/StudioStageBar';
import { StudioVideoFooter } from '../components/studio/StudioVideoFooter';
import { TemplateSelectorGrid } from '../components/studio/TemplateSelectorGrid';
import { VisualPlanPanel } from '../components/studio/VisualPlanPanel';
import { inferCompletedStages, type StudioStageId } from '../components/studio/studio-helpers';
import { useStudioActions } from '../components/studio/useStudioActions';
import { useStudioState } from '../components/studio/useStudioState';
import type { StudioPrefillDraft } from '../lib/api-types';
import { useAuthStore } from '../stores/auth.store';

export interface StudioPageProps {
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
        <Button variant="secondary" size="sm" onClick={onOpenChannels} className="shrink-0">
          去配置模型渠道
        </Button>
      )}
    </div>
  );
}

function StudioQuotaNoticeBanner({ user }: { user: UserProfile | null }) {
  if (!user) return null;
  const zeroQuota = !user.videoQuotaUnlimited && user.videoQuotaRemaining <= 0;
  const daysLeft = user.expiresAt
    ? Math.ceil((new Date(user.expiresAt).getTime() - Date.now()) / 86_400_000)
    : null;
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

function StudioLeftColumn(props: {
  st: ReturnType<typeof useStudioState>;
  act: ReturnType<typeof useStudioActions>;
  visualRef: RefObject<HTMLDivElement | null>;
  imagesRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLDivElement | null>;
  onOpenImageRefine: (img: GeneratedImageOption) => void;
}) {
  const { st, act } = props;
  const totalDur = st.draftSegments.length
    ? st.draftSegments.reduce((sum, s) => sum + s.durationSec, 0)
    : st.clipDurationSec;
  const updateTitle = (idx: number, val: string) =>
    st.setDraftTrafficPack((p) => (p ? { ...p, viralTitles: p.viralTitles.map((t, i) => (i === idx ? val : t)) } : p));

  return (
    <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-5 space-y-5">
      <TemplateSelectorGrid templates={st.templates} selectedId={st.template.id} onSelect={st.selectTemplate} />
      <AssetAndBusinessPanel template={st.template} groups={st.groups} selectedMenuIds={st.selectedMenuIds} assets={st.assets} uploading={act.uploading} loadingDemo={act.loadingDemo} rescueEnabled={st.rescueEnabled} business={st.business} onToggleRescue={st.setRescueEnabled} onFilesSelected={(f) => void act.uploadFiles(f)} onLoadDemoPack={() => void act.loadDemoPack()} onChangeRoleTag={(id, roleTag) => st.setAssets((p) => p.map((a) => (a.id === id ? { ...a, roleTag } : a)))} onRemoveAsset={(id) => st.setAssets((p) => p.filter((a) => a.id !== id))} onChangeBusiness={(p) => st.setBusiness((prev) => ({ ...prev, ...p }))} onToggleChip={st.toggleMenuChip} />
      <CopyFirstPanel copyText={st.copyText} copyHook={st.copyHook} targetDurationSec={totalDur} structureMode={st.structureMode} trafficPack={st.draftTrafficPack} hasWorkflow={Boolean(st.activeWorkflow)} copyDirty={st.copyDirty} busyMode={act.copyBusyMode} onChangeCopyText={(v) => { st.setCopyText(v); st.setCopyDirty(true); }} onChangeCopyHook={(v) => { st.setCopyHook(v); st.setCopyDirty(true); }} onGenerateCopy={(m) => void act.generateCopy(m)} onSaveCopy={() => void act.saveCopy()} onUpdateTitle={updateTitle} onUpdatePinnedHook={(v) => st.setDraftTrafficPack((p) => (p ? { ...p, pinnedCommentHook: v } : p))} />
      <div ref={props.visualRef}>
        <VisualPlanPanel videoCapabilities={st.videoCapabilities} structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} segmentCountHint={st.segmentCountHint} segments={st.draftSegments} hasCopy={st.copyText.trim().length > 0} building={act.visualBusy} onStructureMode={st.setStructureMode} onAspectRatio={st.setAspectRatio} onClipDurationSec={st.setClipDurationSec} onSegmentCountHint={st.setSegmentCountHint} onBuildVisualPlan={(polish) => void act.buildVisualPlan(polish)} onUpdateSegment={st.updateSegment} onAddSegment={st.addSegment} onRemoveSegment={st.removeSegment} />
      </div>
      <div ref={props.imagesRef}>
        <KeyframeImagePanel workflowId={st.activeWorkflow?.id ?? null} structureMode={st.structureMode} segments={st.draftSegments} images={st.activeWorkflow?.generatedImages ?? []} generating={act.imageBusy} selectingImageId={act.selectingImageId} onGenerateImages={(idx) => void act.generateImages(idx)} onSelectImage={(id) => void act.selectImage(id)} onRefineImage={props.onOpenImageRefine} />
      </div>
      <div ref={props.videoRef}>
        <StudioVideoFooter structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} segmentCount={st.draftSegments.length} totalDurationSec={totalDur} batchCount={st.batchCount} unitCost={st.template.videoCostCount} enableAudio={st.enableAudio} enableSubtitle={st.enableSubtitle} voiceProfileId={st.voiceProfileId} subtitleConfig={st.subtitleConfig} bgmUrl={st.bgmUrl} bgmFileName={st.bgmFileName} enableEndingCard={st.enableEndingCard} endingCardText={st.endingCardText} hasVisualPlan={st.draftSegments.length > 0} submitting={act.videoBusy} onBatchCount={st.setBatchCount} onToggleAudio={st.setEnableAudio} onToggleSubtitle={st.setEnableSubtitle} onVoiceProfileId={st.setVoiceProfileId} onSubtitleConfig={st.setSubtitleConfig} onChangeBgm={st.setBgm} onToggleEndingCard={st.setEnableEndingCard} onChangeEndingCardText={st.updateEndingCardText} onGenerateVideo={() => void act.generateVideo()} />
      </div>
    </div>
  );
}

export function StudioPage({ prefill, onConsumePrefill, onOpenChannels }: StudioPageProps) {
  const user = useAuthStore((s) => s.user);
  const st = useStudioState(prefill, onConsumePrefill);
  const act = useStudioActions(st);
  const [refineTarget, setRefineTarget] = useState<RefineTarget | null>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const imagesRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLDivElement>(null);

  const jumpToStage = (stage: StudioStageId) => {
    st.setActiveStage(stage);
    const refs = { copy: null, visual: visualRef.current, images: imagesRef.current, video: videoRef.current };
    refs[stage]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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
      <StudioStageBar activeStage={st.activeStage} completed={inferCompletedStages(st.copyText, st.draftSegments, st.activeWorkflow)} autoBusy={act.videoBusy} costCount={st.template.videoCostCount} onSelectStage={jumpToStage} onOneClickAuto={() => void act.generateVideo(1)} onResetDraft={st.resetDraft} />
      <div className="grid xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <StudioLeftColumn st={st} act={act} visualRef={visualRef} imagesRef={imagesRef} videoRef={videoRef} onOpenImageRefine={(img) => st.activeWorkflow && setRefineTarget({ mode: 'IMAGE', workflowId: st.activeWorkflow.id, segmentIndex: img.segmentIndex, sourceImageUrl: img.imageUrl })} />
        <LiveDeliveryPanel template={st.template} structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} enableSubtitle={st.enableSubtitle} subtitleConfig={st.subtitleConfig} copyText={st.copyText} draftSegments={st.draftSegments} workflow={st.activeWorkflow} liveEvent={st.liveEvent} cancelling={act.cancelling} fissionBusy={act.fissionBusy} onCancelVideo={() => void act.cancelVideo()} onOpenRefine={() => st.activeWorkflow && setRefineTarget({ mode: 'VIDEO', workflowId: st.activeWorkflow.id, segmentIndex: 1 })} onRunFission={() => void act.runFission()} onResetPreview={() => { st.setActiveWorkflow(null); st.setLiveEvent(null); }} />
      </div>
      <MediaRefineModal open={Boolean(refineTarget)} mode={refineTarget?.mode ?? 'VIDEO'} workflowId={refineTarget?.workflowId ?? null} initialSegmentIndex={refineTarget?.segmentIndex ?? 1} sourceImageUrl={refineTarget?.sourceImageUrl ?? null} onClose={() => setRefineTarget(null)} onUpdated={handleRefineUpdated} />
    </div>
  );
}
