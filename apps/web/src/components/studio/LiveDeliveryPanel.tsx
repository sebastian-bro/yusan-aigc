// Right preview & delivery panel reflecting live selected model specs, real visualPlan, SSE progress, and video.
import type {
  AspectRatio,
  SubtitleConfig,
  TrafficPack,
  VideoStructureMode,
  VideoTemplate,
  VisualSegment,
  WorkflowDetail,
  WorkflowProgressEvent,
} from '@yusan/shared';
import {
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  Film,
  Loader2,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface LiveDeliveryPanelProps {
  template: VideoTemplate;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig;
  copyText: string;
  draftSegments: readonly VisualSegment[];
  workflow: WorkflowDetail | null;
  liveEvent: WorkflowProgressEvent | null;
  cancelling: boolean;
  fissionBusy: boolean;
  onCancelVideo: () => void;
  onOpenRefine: () => void;
  onRunFission: () => void;
  onResetPreview: () => void;
}

const PROGRESS_STAGES = [
  { key: 'VLM', label: '① 识图与文案语义对齐', threshold: 25 },
  { key: 'IMAGE', label: '② 首帧参考与视觉定妆', threshold: 50 },
  { key: 'VIDEO', label: '③ 调用视频模型生成中', threshold: 80 },
  { key: 'COMPOSE', label: '④ 配音字幕与成片封装', threshold: 100 },
] as const;

function aspectFrameClass(ratio: AspectRatio): string {
  if (ratio === '16:9' || ratio === '4:3') return 'aspect-video w-full';
  if (ratio === '1:1') return 'aspect-square max-h-[300px] mx-auto';
  return 'aspect-[9/16] max-h-[330px] mx-auto';
}

function SubtitleOverlayPreview(props: {
  enabled: boolean;
  config: SubtitleConfig;
  aspectRatio: AspectRatio;
  copyText: string;
}) {
  if (!props.enabled || !props.config.enabled) return null;
  const clean = props.copyText.replace(/\s+/g, '').trim();
  const sample = clean ? clean.slice(0, 12) : '示例字幕 · 拖动高度实时预览';
  const sizeCls = props.config.fontSize === 'SM' ? 'text-[11px]' : props.config.fontSize === 'LG' ? 'text-sm' : 'text-xs';
  const styleCls =
    props.config.stylePreset === 'GOLD_HIGHLIGHT'
      ? 'ys-sub-gold font-bold'
      : props.config.stylePreset === 'DARK_PILL'
        ? 'ys-sub-pill font-semibold'
        : 'ys-sub-classic font-bold';

  return (
    <>
      {props.aspectRatio === '9:16' && (
        <div style={{ bottom: '18%' }} className="absolute inset-x-0 border-t border-dashed border-stage-fg/30 pointer-events-none">
          <span className="absolute right-2 -top-4 text-[9px] text-stage-fg/55">底部安全线</span>
        </div>
      )}
      <div style={{ bottom: `${props.config.marginBottomPct}%` }} className="absolute inset-x-2 text-center pointer-events-none transition-all duration-150 z-10">
        <span className={`inline-block leading-snug max-w-full truncate ${sizeCls} ${styleCls}`}>{sample}</span>
      </div>
    </>
  );
}

function DynamicIdlePreviewCard(props: {
  template: VideoTemplate;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig;
  copyText: string;
  segments: readonly VisualSegment[];
}) {
  const totalSec = props.segments.length
    ? props.segments.reduce((sum, s) => sum + s.durationSec, 0)
    : props.clipDurationSec;
  const modeLabel =
    props.structureMode === 'SINGLE_CLIP' ? '单条一镜直出' : `动态多段（${props.segments.length || '待拆'}段）`;

  return (
    <div className="space-y-3">
      <div className={`${aspectFrameClass(props.aspectRatio)} relative overflow-hidden rounded-2xl bg-stage text-stage-fg p-5 flex flex-col justify-between border border-border-strong`}>
        <div className="flex items-center justify-between gap-2">
          <Badge tone="primary">{props.aspectRatio}</Badge>
          <span className="text-[11px] font-mono opacity-80">{modeLabel} · {totalSec}s</span>
        </div>
        <div className="space-y-2 text-center my-2">
          <Film className="h-8 w-8 text-primary mx-auto" />
          <div className="text-sm font-bold">{props.template.name}</div>
          <p className="text-[11px] opacity-75 leading-relaxed">{props.template.styleGuideSummary}</p>
        </div>
        <div className="text-[11px] text-center opacity-70">规格随所选模型实时变化，生成后自动播放真实成片</div>
        <SubtitleOverlayPreview enabled={props.enableSubtitle} config={props.subtitleConfig} aspectRatio={props.aspectRatio} copyText={props.copyText} />
      </div>

      {props.segments.length > 0 ? (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-text-secondary">已润色画面方案（共 {props.segments.length} 段 · {totalSec}s）</div>
          {props.segments.map((seg) => (
            <div key={seg.segmentIndex} className="px-3 py-2 rounded-xl bg-elevated border border-border-subtle flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-text-primary truncate">{props.segments.length === 1 ? seg.title : `第${seg.segmentIndex}段 · ${seg.title}`}</span>
              <span className="text-[11px] font-mono text-text-muted shrink-0">{seg.durationSec}s</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-muted leading-relaxed">
          先在左侧完成「写/生成文案」与「选择模型画幅时长」，AI 将按你的真实文案润色画面指令，不再强拆固定镜头。
        </div>
      )}
    </div>
  );
}

function LiveProgressCard(props: { progress: number; messageZh: string; cancelling: boolean; onCancel: () => void }) {
  return (
    <div className="space-y-4">
      <div className="aspect-[9/16] max-h-[320px] mx-auto rounded-2xl bg-stage text-stage-fg p-5 flex flex-col items-center justify-center gap-3 text-center border border-border-strong">
        <Loader2 className="h-9 w-9 text-primary animate-spin" />
        <div className="text-2xl font-bold font-mono">{props.progress}%</div>
        <p className="text-xs opacity-85">{props.messageZh}</p>
        <div className="w-full h-2 rounded-full bg-surface/20 overflow-hidden">
          <div className="h-full bg-primary transition-all duration-300" style={{ width: `${Math.max(6, props.progress)}%` }} />
        </div>
      </div>
      <div className="space-y-1.5">
        {PROGRESS_STAGES.map((st) => (
          <div key={st.key} className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between ${props.progress >= st.threshold ? 'border-success/40 bg-success-bg/50 text-success' : 'border-border-subtle bg-elevated text-text-muted'}`}>
            <span>{st.label}</span>
            {props.progress >= st.threshold && <CheckCircle2 className="h-3.5 w-3.5" />}
          </div>
        ))}
      </div>
      <Button variant="danger" size="md" loading={props.cancelling} icon={<XCircle className="h-4 w-4" />} onClick={props.onCancel} className="w-full">
        取消生成（立即退还次数）
      </Button>
    </div>
  );
}

function DeliveryTrafficPackCard({ pack }: { pack: TrafficPack }) {
  const copyPack = () => {
    const text = `${pack.viralTitles.join('\n')}\n${pack.cityHashtags.join(' ')}\n置顶评论：${pack.pinnedCommentHook}`;
    void navigator.clipboard?.writeText(text);
    notifyToast('success', '发布流量包文案已复制');
  };
  return (
    <div className="p-3 rounded-xl bg-elevated border border-border-subtle space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-text-primary">发布流量包</span>
        <Button variant="ghost" size="sm" icon={<Copy className="h-3 w-3" />} onClick={copyPack}>复制全部</Button>
      </div>
      <ul className="space-y-1 text-text-secondary">
        {pack.viralTitles.slice(0, 3).map((t, i) => (<li key={i} className="line-clamp-1">{i + 1}. {t}</li>))}
      </ul>
      <div className="flex flex-wrap gap-1">
        {pack.cityHashtags.slice(0, 5).map((tag) => (<Badge key={tag} tone="neutral">{tag}</Badge>))}
      </div>
    </div>
  );
}

function CompletedDeliveryCard(props: {
  workflow: WorkflowDetail; fissionBusy: boolean; onOpenRefine: () => void; onRunFission: () => void; onResetPreview: () => void;
}) {
  const [videoFailed, setVideoFailed] = useState(false);
  const { workflow } = props;
  useEffect(() => { setVideoFailed(false); }, [workflow.id, workflow.finalVideoUrl]);

  return (
    <div className="space-y-3.5">
      <div className={`${aspectFrameClass(workflow.aspectRatio)} rounded-2xl overflow-hidden bg-stage border border-border-strong relative`}>
        {workflow.finalVideoUrl && !videoFailed ? (
          <video key={workflow.finalVideoUrl} src={workflow.finalVideoUrl} poster={workflow.coverUrl ?? undefined} controls playsInline onError={() => setVideoFailed(true)} className="w-full h-full object-contain" />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-stage-fg/85 gap-2">
            {workflow.coverUrl && <img src={workflow.coverUrl} alt={workflow.title} className="w-28 h-44 object-contain rounded-xl border border-border-subtle" />}
            <span className="text-xs font-medium">成片已生成，可直接下载或拉框微调</span>
          </div>
        )}
      </div>
      {workflow.trafficPack && <DeliveryTrafficPackCard pack={workflow.trafficPack} />}
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" icon={<Clapperboard className="h-3.5 w-3.5" />} onClick={props.onOpenRefine}>拉框微调</Button>
        <Button variant="secondary" size="sm" loading={props.fissionBusy} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={props.onRunFission}>同款裂变 ×2</Button>
        <Button variant="outline" size="sm" disabled={!workflow.finalVideoUrl} icon={<Download className="h-3.5 w-3.5" />} onClick={() => workflow.finalVideoUrl && window.open(workflow.finalVideoUrl, '_blank', 'noopener')}>下载无水印成片</Button>
        <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={props.onResetPreview}>返回规格预览</Button>
      </div>
    </div>
  );
}

export function LiveDeliveryPanel(props: LiveDeliveryPanelProps) {
  const wf = props.workflow;
  const isRunning = wf?.status === 'QUEUED' || wf?.status === 'PROCESSING';
  const isCompleted = wf?.status === 'COMPLETED' && Boolean(wf.finalVideoUrl);

  return (
    <aside className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 space-y-3 xl:sticky xl:top-20">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">实时预览与成片交付</h3>
        <Badge tone={isRunning ? 'warning' : isCompleted ? 'success' : 'neutral'}>{isRunning ? '生成中' : isCompleted ? '已出片' : '动态规格'}</Badge>
      </div>
      {isRunning ? (
        <LiveProgressCard progress={props.liveEvent?.progress ?? wf.progress ?? 12} messageZh={props.liveEvent?.messageZh ?? '正在调用模型渲染合成成片...'} cancelling={props.cancelling} onCancel={props.onCancelVideo} />
      ) : isCompleted ? (
        <CompletedDeliveryCard workflow={wf} fissionBusy={props.fissionBusy} onOpenRefine={props.onOpenRefine} onRunFission={props.onRunFission} onResetPreview={props.onResetPreview} />
      ) : (
        <DynamicIdlePreviewCard template={props.template} structureMode={props.structureMode} aspectRatio={props.aspectRatio} clipDurationSec={props.clipDurationSec} enableSubtitle={props.enableSubtitle} subtitleConfig={props.subtitleConfig} copyText={props.copyText} segments={props.draftSegments} />
      )}
    </aside>
  );
}
