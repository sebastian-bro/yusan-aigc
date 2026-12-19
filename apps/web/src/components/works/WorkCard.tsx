// Work gallery card with compact/comfortable proportions, playback, refine, remake, and fission actions.
import { calculateFissionVideoCost, type WorkflowSummary } from '@yusan/shared';
import { Clapperboard, Copy, CopyPlus, Download, Film, Maximize2, Pause, Play, Sparkles, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { workflowApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Badge, type BadgeTone } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface WorkCardProps {
  item: WorkflowSummary;
  compact?: boolean;
  isPlaying: boolean;
  fissionBusy: boolean;
  onTogglePlay: () => void;
  onPreview: () => void;
  onToggleStar: () => void;
  onCopyTitle: () => void;
  onRefine: () => void;
  onRemake: () => void;
  onFission: () => void;
  onDelete: () => void;
}

function resolveStatusBadge(item: WorkflowSummary): { label: string; tone: BadgeTone } {
  if (item.status === 'QUEUED' || item.status === 'PROCESSING') return { label: `生成中 ${item.progress}%`, tone: 'warning' };
  if (item.status === 'FAILED' || item.status === 'CANCELLED') return { label: '已终止退回', tone: 'danger' };
  if (item.status === 'COPY_READY') return { label: '文案定稿', tone: 'info' };
  if (item.status === 'VISUAL_READY') return { label: '画面润色', tone: 'info' };
  if (item.status === 'IMAGES_READY') return { label: '首帧定妆', tone: 'info' };
  if (item.status === 'DRAFT') return { label: '草稿', tone: 'neutral' };
  if (item.unseen && item.status === 'COMPLETED') return { label: 'NEW', tone: 'primary' };
  return { label: '已完成', tone: 'success' };
}

function CardMediaArea({
  item, compact, isPlaying, onTogglePlay, onPreview, onToggleStar,
}: { item: WorkflowSummary; compact: boolean; isPlaying: boolean; onTogglePlay: () => void; onPreview: () => void; onToggleStar: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoErr, setVideoErr] = useState(false);
  const badge = resolveStatusBadge(item);

  useEffect(() => { setVideoErr(false); }, [item.finalVideoUrl]);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (isPlaying) void el.play().catch(() => undefined);
    else el.pause();
  }, [isPlaying]);

  return (
    <div className={`relative w-full bg-stage flex items-center justify-center overflow-hidden ${compact ? 'h-[235px]' : 'h-[300px]'}`}>
      {item.finalVideoUrl && !videoErr ? (
        <video ref={videoRef} src={item.finalVideoUrl} poster={item.coverUrl ?? undefined} preload="metadata" playsInline loop onError={() => setVideoErr(true)} className="w-full h-full object-contain" />
      ) : item.coverUrl ? (
        <img src={item.coverUrl} alt={item.title} loading="lazy" className="w-full h-full object-contain" />
      ) : (
        <div className="text-center text-stage-fg/75 p-3 space-y-1">
          <Film className={compact ? 'h-5 w-5 mx-auto text-primary' : 'h-6 w-6 mx-auto text-primary'} />
          <span className="text-[11px] block">{badge.label}</span>
        </div>
      )}
      <div className="absolute top-2 left-2"><Badge tone={badge.tone}>{badge.label}</Badge></div>
      <button type="button" onClick={onToggleStar} aria-label={item.starred ? '取消精选' : '加入精选'} className={`absolute top-2 right-2 h-7 w-7 rounded-full flex items-center justify-center cursor-pointer ${item.starred ? 'bg-warning text-primary-fg' : 'bg-stage/70 text-stage-fg hover:bg-stage'}`}>
        <Star className="h-3.5 w-3.5" fill={item.starred ? 'currentColor' : 'none'} />
      </button>
      <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
        {(item.finalVideoUrl || item.coverUrl) && (
          <button type="button" onClick={onPreview} aria-label="放大预览" title="放大预览" className="h-7 w-7 rounded-full bg-stage/80 text-stage-fg flex items-center justify-center hover:bg-primary hover:text-primary-fg cursor-pointer">
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}
        {item.finalVideoUrl && !videoErr && (
          <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? '暂停播放' : '播放成片'} className="h-7 w-7 rounded-full bg-stage/80 text-stage-fg flex items-center justify-center hover:bg-primary hover:text-primary-fg cursor-pointer">
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
}

function CardActionsGrid(props: {
  compact: boolean;
  workflowId: string;
  title: string;
  fissionTotalCost: number;
  finalVideoUrl: string | null;
  fissionBusy: boolean;
  onRefine: () => void;
  onRemake: () => void;
  onFission: () => void;
  onDelete: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const btnCls = props.compact ? 'h-7 px-2 text-[11px] gap-1' : '';
  const iconBtnCls = props.compact ? 'h-7 w-7' : 'h-8 w-8';
  const handleDownload = async () => {
    if (!props.finalVideoUrl || downloading) return;
    setDownloading(true);
    try { await workflowApi.downloadVideo(props.workflowId, props.title); notifyToast('success', '成片 MP4 已开始保存'); }
    catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); }
    finally { setDownloading(false); }
  };

  return (
    <div className="grid grid-cols-2 gap-1.5">
      <Button variant="secondary" size="sm" icon={<Clapperboard className="h-3 w-3 shrink-0" />} onClick={props.onRefine} className={btnCls}>微调</Button>
      <Button variant="outline" size="sm" icon={<CopyPlus className="h-3 w-3 shrink-0" />} onClick={props.onRemake} className={btnCls}>同款</Button>
      <Button variant="outline" size="sm" loading={props.fissionBusy} title={`同款裂变 ×2（共 ${props.fissionTotalCost} 次）`} icon={<Sparkles className="h-3 w-3 shrink-0" />} onClick={props.onFission} className={btnCls}>裂变</Button>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" loading={downloading} disabled={!props.finalVideoUrl} aria-label="下载成片" icon={<Download className="h-3 w-3 shrink-0" />} onClick={() => void handleDownload()} className={`flex-1 ${btnCls}`}>
          {props.compact ? '' : '下载'}
        </Button>
        <button type="button" onClick={props.onDelete} aria-label="删除作品" className={`${iconBtnCls} shrink-0 rounded-lg border border-border-subtle text-text-muted hover:text-danger hover:bg-danger-bg inline-flex items-center justify-center cursor-pointer`}>
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

export function WorkCard(props: WorkCardProps) {
  const { item } = props;
  const compact = props.compact ?? true;
  const modeTag = item.structureMode === 'MULTI_SEGMENT' ? '多段' : '单条';
  const estSegments =
    item.structureMode === 'MULTI_SEGMENT'
      ? Math.max(1, Math.round(item.targetDurationSec / Math.max(1, item.clipDurationSec)))
      : 1;
  const fissionTotalCost = calculateFissionVideoCost({
    structureMode: item.structureMode,
    segmentCount: estSegments,
    variantCount: 2,
  }).totalCost;
  return (
    <article className="rounded-2xl border border-border-subtle bg-surface overflow-hidden shadow-card flex flex-col">
      <CardMediaArea item={item} compact={compact} isPlaying={props.isPlaying} onTogglePlay={props.onTogglePlay} onPreview={props.onPreview} onToggleStar={props.onToggleStar} />
      <div className={compact ? 'p-2.5 space-y-1.5 flex-1 flex flex-col justify-between' : 'p-3 space-y-2 flex-1 flex flex-col justify-between'}>
        <div>
          <div className="flex items-center justify-between gap-1">
            <h3 className={compact ? 'text-[11px] font-semibold text-text-primary line-clamp-1' : 'text-xs font-semibold text-text-primary line-clamp-1'}>{item.title}</h3>
            <button type="button" onClick={props.onCopyTitle} title="复制标题文案" aria-label="复制标题文案" className="text-text-muted hover:text-primary cursor-pointer shrink-0">
              <Copy className="h-3 w-3" />
            </button>
          </div>
          <div className={compact ? 'text-[10px] text-text-muted mt-0.5 truncate' : 'flex items-center justify-between text-[11px] text-text-muted mt-1'}>
            <span>{modeTag} · {item.aspectRatio} · {item.targetDurationSec}s · {item.videoCostCount}次</span>
            {!compact && <span>{new Date(item.createdAt).toLocaleDateString('zh-CN')}</span>}
          </div>
        </div>
        <CardActionsGrid compact={compact} workflowId={item.id} title={item.title} fissionTotalCost={fissionTotalCost} finalVideoUrl={item.finalVideoUrl} fissionBusy={props.fissionBusy} onRefine={props.onRefine} onRemake={props.onRemake} onFission={props.onFission} onDelete={props.onDelete} />
      </div>
    </article>
  );
}
