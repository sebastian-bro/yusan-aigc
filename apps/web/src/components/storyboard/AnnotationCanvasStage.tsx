// Aspect-adaptive interactive stage supporting Image and Video HTML5 Canvas multi-box annotation drawing.
import type { AspectRatio } from '@yusan/shared';
import { Pause, Play, RotateCcw, SquareDashedMousePointer } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { readAnnotationCssColor } from '../../lib/theme-engine';
import { Button } from '../ui/Button';
import { clampNormalizedBox, type StageAnnotation } from './types';

export interface AnnotationCanvasStageProps {
  mode: 'IMAGE' | 'VIDEO';
  aspectRatio?: AspectRatio;
  imageUrl?: string | null;
  videoUrl?: string | null;
  coverUrl?: string | null;
  shotTitle: string;
  durationSec: number;
  currentTimeSec: number;
  annotations: readonly StageAnnotation[];
  onSeekTime: (sec: number) => void;
  onAddAnnotation: (box: StageAnnotation['box'], timestampSec: number) => void;
  onClearAnnotations: () => void;
}

interface DragRect { x0: number; y0: number; x1: number; y1: number; }

function resolveStageGeometry(ratio: AspectRatio = '9:16'): { frameCls: string; width: number; height: number } {
  if (ratio === '16:9' || ratio === '4:3') return { frameCls: 'aspect-video w-full max-w-[440px]', width: 480, height: 270 };
  if (ratio === '1:1') return { frameCls: 'aspect-square h-[260px] sm:h-[320px]', width: 360, height: 360 };
  return { frameCls: 'aspect-[9/16] h-[260px] sm:h-[360px]', width: 270, height: 480 };
}

function drawAnnotationBoxes(
  ctx: CanvasRenderingContext2D, width: number, height: number,
  annotations: readonly StageAnnotation[], draft: DragRect | null,
): void {
  ctx.clearRect(0, 0, width, height);
  const labelFg = getComputedStyle(document.documentElement).getPropertyValue('--ys-stage-fg').trim() || 'white';
  annotations.forEach((item, idx) => {
    const color = readAnnotationCssColor(item.slotIndex);
    const rx = item.box.x * width;
    const ry = item.box.y * height;
    ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    ctx.strokeRect(rx, ry, item.box.width * width, item.box.height * height);
    ctx.fillStyle = color; ctx.fillRect(rx, Math.max(0, ry - 20), 30, 20);
    ctx.fillStyle = labelFg; ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`#${idx + 1}`, rx + 6, Math.max(14, ry - 6));
  });
  if (!draft) return;
  const preview = clampNormalizedBox(draft.x0, draft.y0, draft.x1, draft.y1);
  if (!preview) return;
  ctx.setLineDash([6, 4]); ctx.strokeStyle = readAnnotationCssColor(annotations.length); ctx.lineWidth = 2;
  ctx.strokeRect(preview.x * width, preview.y * height, preview.width * width, preview.height * height);
  ctx.setLineDash([]);
}

function StageControlBar(props: {
  mode: 'IMAGE' | 'VIDEO'; playing: boolean; currentTimeSec: number; durationSec: number;
  onTogglePlay: () => void; onSeek: (val: number) => void; onClear: () => void;
}) {
  const maxSec = Math.max(1, props.durationSec);
  const rangePct = `${Math.max(0, Math.min(100, (props.currentTimeSec / maxSec) * 100)).toFixed(1)}%`;
  const rangeStyle = { '--ys-range-pct': rangePct } as CSSProperties;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-2.5 bg-surface border-t border-border-subtle">
      {props.mode === 'VIDEO' ? (
        <>
          <button type="button" onClick={props.onTogglePlay} aria-label={props.playing ? '暂停画面' : '播放画面'} className="h-8 w-8 rounded-lg bg-muted text-text-primary hover:bg-hover inline-flex items-center justify-center cursor-pointer shrink-0">
            {props.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <input type="range" min={0} max={maxSec} step={0.1} value={props.currentTimeSec} onChange={(e) => props.onSeek(Number(e.target.value))} aria-label="镜头时间进度" style={rangeStyle} className="ys-range flex-1 min-w-[120px]" />
          <span className="text-xs font-mono text-text-secondary shrink-0">{props.currentTimeSec.toFixed(1)}s / {props.durationSec.toFixed(1)}s</span>
        </>
      ) : (
        <span className="text-xs text-text-muted">在画布区域拖拽拉出 #1 / #2 标注框即可指定局部改图区域</span>
      )}
      <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={props.onClear}>清空框选</Button>
    </div>
  );
}

function StageMediaBackdrop(props: {
  mode: 'IMAGE' | 'VIDEO'; imageUrl?: string | null; videoUrl?: string | null; coverUrl?: string | null;
  shotTitle: string; videoRef: RefObject<HTMLVideoElement | null>; onTime: (t: number) => void;
}) {
  if (props.mode === 'IMAGE' && props.imageUrl) {
    return <img src={props.imageUrl} alt={props.shotTitle} className="w-full h-full object-contain bg-stage" />;
  }
  if (props.videoUrl) {
    return <video ref={props.videoRef} src={props.videoUrl} poster={props.coverUrl ?? undefined} onTimeUpdate={(e) => props.onTime(e.currentTarget.currentTime)} className="w-full h-full object-contain bg-stage" />;
  }
  if (props.coverUrl) {
    return <img src={props.coverUrl} alt={props.shotTitle} className="w-full h-full object-contain bg-stage" />;
  }
  return (
    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center text-stage-fg/80 gap-2">
      <SquareDashedMousePointer className="h-8 w-8 text-primary" />
      <p className="text-xs font-semibold">{props.shotTitle}</p>
      <p className="text-[11px] opacity-75">在画布区域拖拽拉出 #1 / #2 标注框即可局部精修</p>
    </div>
  );
}

function useCanvasDrawHandlers(currentTimeSec: number, onAddAnnotation: AnnotationCanvasStageProps['onAddAnnotation']) {
  const [draft, setDraft] = useState<DragRect | null>(null);
  const toNorm = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  return {
    draft,
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); const pt = toNorm(e); setDraft({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y }); },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => { if (!draft) return; const pt = toNorm(e); setDraft((p) => (p ? { ...p, x1: pt.x, y1: pt.y } : null)); },
    onPointerUp: () => { if (!draft) return; const box = clampNormalizedBox(draft.x0, draft.y0, draft.x1, draft.y1); setDraft(null); if (box) onAddAnnotation(box, currentTimeSec); },
  };
}

export function AnnotationCanvasStage(props: AnnotationCanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const draw = useCanvasDrawHandlers(props.currentTimeSec, props.onAddAnnotation);
  const geom = resolveStageGeometry(props.aspectRatio);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current) drawAnnotationBoxes(ctx, canvasRef.current.width, canvasRef.current.height, props.annotations, draw.draft);
  }, [props.annotations, draw.draft, geom.width, geom.height]);

  const handleTogglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) { void video.play(); setPlaying(true); } else { video.pause(); setPlaying(false); }
  };

  return (
    <div className="rounded-2xl border border-border-subtle bg-stage overflow-hidden shadow-card flex flex-col">
      <div className="relative flex-1 min-h-[280px] sm:min-h-[360px] flex items-center justify-center p-3 sm:p-4">
        <div className={`relative ${geom.frameCls} rounded-xl overflow-hidden bg-stage border border-border-strong`}>
          <StageMediaBackdrop mode={props.mode} imageUrl={props.imageUrl} videoUrl={props.videoUrl} coverUrl={props.coverUrl} shotTitle={props.shotTitle} videoRef={videoRef} onTime={props.onSeekTime} />
          <canvas ref={canvasRef} width={geom.width} height={geom.height} onPointerDown={draw.onPointerDown} onPointerMove={draw.onPointerMove} onPointerUp={draw.onPointerUp} className="absolute inset-0 w-full h-full cursor-crosshair touch-none" />
        </div>
      </div>
      <StageControlBar mode={props.mode} playing={playing} currentTimeSec={props.currentTimeSec} durationSec={props.durationSec} onTogglePlay={handleTogglePlay} onSeek={(v) => { props.onSeekTime(v); if (videoRef.current) videoRef.current.currentTime = v; }} onClear={props.onClearAnnotations} />
    </div>
  );
}
