// Focused single-step Studio views (Steps 2-5) with template context strip and Step 4 2-tab switcher.
import type { GeneratedImageOption, WorkflowVideoCostResult } from '@yusan/shared';
import { ArrowRight, Image as ImageIcon, Layers, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { StudioStepId } from '../layout/nav-types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { AssetAndBusinessPanel } from './AssetAndBusinessPanel';
import { CopyFirstPanel } from './CopyFirstPanel';
import { KeyframeImagePanel } from './KeyframeImagePanel';
import { MenuChipSelector } from './MenuChipSelector';
import { StudioStepFooterBar } from './StudioStepFooterBar';
import { StudioVideoFooter } from './StudioVideoFooter';
import { VisualPlanPanel } from './VisualPlanPanel';
import type { useStudioActions } from './useStudioActions';
import type { useStudioState } from './useStudioState';

export interface StudioFocusedStepCardProps {
  activeStep: Exclude<StudioStepId, 'template'>;
  st: ReturnType<typeof useStudioState>;
  act: ReturnType<typeof useStudioActions>;
  billing: WorkflowVideoCostResult;
  onSelectStep: (step: StudioStepId) => void;
  onOpenImageRefine: (img: GeneratedImageOption) => void;
}

function StudioContextStrip(props: {
  templateName: string;
  assetsCount: number;
  hasCopy: boolean;
  onChangeTemplate: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-elevated border border-border-subtle text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="truncate">当前模板：{props.templateName}</span>
        </span>
        <button
          type="button"
          onClick={props.onChangeTemplate}
          className="text-[11px] font-medium text-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          换模板
        </button>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <Badge tone={props.assetsCount > 0 ? 'primary' : 'neutral'}>素材 {props.assetsCount} 张</Badge>
        <Badge tone={props.hasCopy ? 'success' : 'neutral'}>{props.hasCopy ? '已写文案' : '待写文案'}</Badge>
      </div>
    </div>
  );
}

function VisualSubTabSwitcher({
  subTab,
  imageCount,
  onSelect,
}: {
  subTab: 'specs' | 'keyframes';
  imageCount: number;
  onSelect: (tab: 'specs' | 'keyframes') => void;
}) {
  const btnCls = (active: boolean) =>
    `flex-1 min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
      active ? 'bg-surface text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'
    }`;
  return (
    <div className="flex flex-wrap items-center gap-2 p-1 rounded-2xl bg-muted border border-border-subtle">
      <button type="button" onClick={() => onSelect('specs')} className={btnCls(subTab === 'specs')}>
        <Layers className="h-3.5 w-3.5 shrink-0" />
        <span>① 规格与分镜润色</span>
      </button>
      <button type="button" onClick={() => onSelect('keyframes')} className={btnCls(subTab === 'keyframes')}>
        <ImageIcon className="h-3.5 w-3.5 shrink-0" />
        <span>② AI 首帧定妆图（可选 · 免费）</span>
        {imageCount > 0 && <Badge tone="primary">{imageCount}</Badge>}
      </button>
    </div>
  );
}

function StudioStepVisualView(props: {
  st: ReturnType<typeof useStudioState>;
  act: ReturnType<typeof useStudioActions>;
  billing: WorkflowVideoCostResult;
  onOpenImageRefine: (img: GeneratedImageOption) => void;
}) {
  const { st, act, billing } = props;
  const [subTab, setSubTab] = useState<'specs' | 'keyframes'>('specs');
  const images = st.activeWorkflow?.generatedImages ?? [];

  return (
    <div className="space-y-4">
      <VisualSubTabSwitcher subTab={subTab} imageCount={images.length} onSelect={setSubTab} />
      {subTab === 'specs' ? (
        <div className="space-y-3.5">
          <VisualPlanPanel videoCapabilities={st.videoCapabilities} structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} segmentCountHint={st.segmentCountHint} effectiveSegments={billing.effectiveSegments} unitCost={billing.unitCost} segments={st.draftSegments} assets={st.assets} hasCopy={st.copyText.trim().length > 0} building={act.visualBusy} onStructureMode={st.setStructureMode} onAspectRatio={st.setAspectRatio} onClipDurationSec={st.setClipDurationSec} onSegmentCountHint={st.setSegmentCountHint} onBuildVisualPlan={(polish) => void act.buildVisualPlan(polish)} onUpdateSegment={st.updateSegment} onAddSegment={st.addSegment} onRemoveSegment={st.removeSegment} />
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-elevated border border-border-subtle text-xs">
            <span className="text-text-secondary">想先看看画面定妆效果，或手动绑定每段首尾帧图？</span>
            <Button variant="ghost" size="sm" onClick={() => setSubTab('keyframes')} className="text-primary whitespace-nowrap">
              <span>去免费生成首帧图</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : (
        <KeyframeImagePanel structureMode={st.structureMode} effectiveSegments={billing.effectiveSegments} segments={st.draftSegments} assets={st.assets} images={images} generating={act.imageBusy} selectingImageId={act.selectingImageId} onGenerateImages={(idx) => void act.generateImages(idx)} onUpdateSegmentImagePrompt={(idx, imagePrompt) => st.updateSegment(idx, { imagePrompt })} onSelectImage={(id) => void act.selectImage(id)} onBindSegmentFrame={(idx, url, role, assetId) => void act.bindSegmentImage(idx, url, role, assetId)} onRefineImage={props.onOpenImageRefine} />
      )}
    </div>
  );
}

export function StudioFocusedStepCard(props: StudioFocusedStepCardProps) {
  const { activeStep, st, act, billing } = props;
  const activeSegments = st.structureMode === 'SINGLE_CLIP' ? st.draftSegments.slice(0, 1) : st.draftSegments;
  const totalDur = activeSegments.length
    ? activeSegments.reduce((sum, s) => sum + s.durationSec, 0)
    : st.clipDurationSec * billing.effectiveSegments;
  const updateTitle = (idx: number, val: string) =>
    st.setDraftTrafficPack((p) => (p ? { ...p, viralTitles: p.viralTitles.map((t, i) => (i === idx ? val : t)) } : p));

  return (
    <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 sm:p-5 space-y-5 min-w-0">
      <StudioContextStrip
        templateName={st.template.name}
        assetsCount={st.assets.length}
        hasCopy={st.copyText.trim().length > 0}
        onChangeTemplate={() => props.onSelectStep('template')}
      />
      {activeStep === 'materials' && (
        <AssetAndBusinessPanel template={st.template} assets={st.assets} uploading={act.uploading} importingUrls={act.importingUrls} rescueEnabled={st.rescueEnabled} business={st.business} onToggleRescue={st.setRescueEnabled} onFilesSelected={(f) => void act.uploadFiles(f)} onImportUrls={act.importImageUrls} onApplyMultiImagePlan={act.applyMultiImagePlan} onChangeRoleTag={act.updateAssetRoleTag} onRemoveAsset={(id) => st.setAssets((p) => p.filter((a) => a.id !== id))} onChangeBusiness={(p) => st.setBusiness((prev) => ({ ...prev, ...p }))} />
      )}
      {activeStep === 'copy' && (
        <div className="space-y-4">
          <MenuChipSelector groups={st.groups} templateSlug={st.template.slug} selectedIds={st.selectedMenuIds} onToggle={st.toggleMenuChip} />
          <div className="pt-3 border-t border-border-subtle">
            <CopyFirstPanel copyText={st.copyText} copyHook={st.copyHook} targetDurationSec={totalDur} structureMode={st.structureMode} trafficPack={st.draftTrafficPack} hasWorkflow={Boolean(st.activeWorkflow)} copyDirty={st.copyDirty} busyMode={act.copyBusyMode} onChangeCopyText={(v) => { st.setCopyText(v); st.setCopyDirty(true); }} onChangeCopyHook={(v) => { st.setCopyHook(v); st.setCopyDirty(true); }} onGenerateCopy={(m) => void act.generateCopy(m)} onSaveCopy={() => void act.saveCopy()} onUpdateTitle={updateTitle} onUpdatePinnedHook={(v) => st.setDraftTrafficPack((p) => (p ? { ...p, pinnedCommentHook: v } : p))} />
          </div>
        </div>
      )}
      {activeStep === 'visual' && (
        <StudioStepVisualView st={st} act={act} billing={billing} onOpenImageRefine={props.onOpenImageRefine} />
      )}
      {activeStep === 'render' && (
        <StudioVideoFooter structureMode={st.structureMode} aspectRatio={st.aspectRatio} clipDurationSec={st.clipDurationSec} effectiveSegments={billing.effectiveSegments} totalDurationSec={totalDur} batchCount={st.batchCount} unitCost={billing.unitCost} totalCost={billing.totalCost} enableAudio={st.enableAudio} enableSubtitle={st.enableSubtitle} generateKeyframes={st.generateKeyframes} voiceProfileId={st.voiceProfileId} subtitleConfig={st.subtitleConfig} bgmUrl={st.bgmUrl} bgmFileName={st.bgmFileName} enableEndingCard={st.enableEndingCard} endingCardText={st.endingCardText} hasVisualPlan={st.draftSegments.length > 0} submitting={act.videoBusy} onBatchCount={st.setBatchCount} onToggleAudio={st.setEnableAudio} onToggleSubtitle={st.setEnableSubtitle} onToggleGenerateKeyframes={st.setGenerateKeyframes} onVoiceProfileId={st.setVoiceProfileId} onSubtitleConfig={st.setSubtitleConfig} onChangeBgm={st.setBgm} onToggleEndingCard={st.setEnableEndingCard} onChangeEndingCardText={st.updateEndingCardText} onGenerateVideo={() => void act.generateVideo()} />
      )}
      <StudioStepFooterBar activeStep={activeStep} templateName={st.template.name} onSelectStep={props.onSelectStep} />
    </div>
  );
}
