// Work gallery card showing dynamic structure/ratio/duration badges with playback, refine, remake, and fission.
import type { WorkflowSummary } from '@yusan/shared';
import { Clapperboard, Copy, CopyPlus, Download, Film, Pause, Play, Sparkles, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge, type BadgeTone } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface WorkCardProps {
  item: WorkflowSummary;
  isPlaying: boolean;
  fissionBusy: boolean;
  onTogglePlay: () => void;
  onToggleStar: () => void;
  onCopyTitle: () => void;
  onRefine: () => void;
  onRemake: () => void;
  onFission: () => void;
  onDelete: () => void;
}

function resolveStatusBadge(item: WorkflowSummary): { label: string; tone: BadgeTone } {
  if (item.status === 'QUEUED' || item.status === 'PROCESSING') return { label: `生成中 ${item.progress}%`, tone: 'warning' };
  if (item.status === 'FAILED' || item.status === 'CANCELLED') return { label: '已终止并退回', tone: 'danger' };
  if (item.status === 'COPY_READY') return { label: '文案已定稿', tone: 'info' };
  if (item.status === 'VISUAL_READY') return { label: '画面已润色', tone: 'info' };
  if (item.status === 'IMAGES_READY') return { label: '首帧已定妆', tone: 'info' };
  if (item.status === 'DRAFT') return { label: '草稿', tone: 'neutral' };
  if (item.unseen && item.status === 'COMPLETED') return { label: 'NEW 未看', tone: 'primary' };
  return { label: '已完成', tone: 'success' };
}

function CardMediaArea({
  item, isPlaying, onTogglePlay, onToggleStar,
}: { item: WorkflowSummary; isPlaying: boolean; onTogglePlay: () => void; onToggleStar: () => void }) {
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
    <div className="relative aspect-[9/16] bg-stage flex items-center justify-center overflow-hidden">
      {item.finalVideoUrl && !videoErr ? (
        <video ref={videoRef} src={item.finalVideoUrl} poster={item.coverUrl ?? undefined} preload="metadata" playsInline loop onError={() => setVideoErr(true)} className="w-full h-full object-cover" />
      ) : item.coverUrl ? (
        <img src={item.coverUrl} alt={item.title} loading="lazy" className="w-full h-full object-cover" />
      ) : (
        <div className="text-center text-stage-fg/75 p-4 space-y-1.5">
          <Film className="h-7 w-7 mx-auto text-primary" />
          <span className="text-xs block">{badge.label}</span>
        </div>
      )}
      <div className="absolute top-2.5 left-2.5"><Badge tone={badge.tone}>{badge.label}</Badge></div>
      <button type="button" onClick={onToggleStar} aria-label={item.starred ? '取消精选' : '加入精选'} className={`absolute top-2.5 right-2.5 h-8 w-8 rounded-full flex items-center justify-center cursor-pointer ${item.starred ? 'bg-warning text-primary-fg' : 'bg-stage/70 text-stage-fg hover:bg-stage'}`}>
        <Star className="h-4 w-4" fill={item.starred ? 'currentColor' : 'none'} />
      </button>
      {item.finalVideoUrl && !videoErr && (
        <button type="button" onClick={onTogglePlay} aria-label={isPlaying ? '暂停播放' : '播放成片'} className="absolute bottom-3 right-3 h-9 w-9 rounded-full bg-stage/80 text-stage-fg flex items-center justify-center hover:bg-primary hover:text-primary-fg cursor-pointer">
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}

export function WorkCard(props: WorkCardProps) {
  const { item } = props;
  const modeTag = item.structureMode === 'MULTI_SEGMENT' ? '多段拼接' : '单条直出';
  return (
    <article className="rounded-2xl border border-border-subtle bg-surface overflow-hidden shadow-card flex flex-col">
      <CardMediaArea item={item} isPlaying={props.isPlaying} onTogglePlay={props.onTogglePlay} onToggleStar={props.onToggleStar} />
      <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <h3 className="text-xs font-semibold text-text-primary line-clamp-1">{item.title}</h3>
            <button type="button" onClick={props.onCopyTitle} title="复制标题文案" aria-label="复制标题文案" className="text-text-muted hover:text-primary cursor-pointer shrink-0">
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-between text-[11px] text-text-muted mt-1">
            <span>{modeTag} · {item.aspectRatio} · {item.targetDurationSec}s · 消耗 {item.videoCostCount} 次</span>
            <span>{new Date(item.createdAt).toLocaleDateString('zh-CN')}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button variant="secondary" size="sm" icon={<Clapperboard className="h-3 w-3" />} onClick={props.onRefine}>去微调</Button>
          <Button variant="outline" size="sm" icon={<CopyPlus className="h-3 w-3" />} onClick={props.onRemake}>同款再拍</Button>
          <Button variant="outline" size="sm" loading={props.fissionBusy} icon={<Sparkles className="h-3 w-3" />} onClick={props.onFission}>同款裂变</Button>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" disabled={!item.finalVideoUrl} icon={<Download className="h-3 w-3" />} onClick={() => item.finalVideoUrl && window.open(item.finalVideoUrl, '_blank', 'noopener')} className="flex-1">下载</Button>
            <button type="button" onClick={props.onDelete} aria-label="删除作品" className="h-8 w-8 shrink-0 rounded-lg border border-border-subtle text-text-muted hover:text-danger hover:bg-danger-bg inline-flex items-center justify-center cursor-pointer">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
