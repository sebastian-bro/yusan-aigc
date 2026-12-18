// Dynamic multi-segment storyboard timeline bar shown only when a video contains multiple segments.
import type { VisualSegment } from '@yusan/shared';
import { Mic, Music, RefreshCw, Sparkles } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface ShotTimelineBarProps {
  segments: readonly VisualSegment[];
  activeSegmentIndex: number;
  rerollingIndex: number | null;
  onSelectSegment: (segmentIndex: number) => void;
  onRerollSegment: (segmentIndex: number) => void;
}

function SegmentCard(props: {
  segment: VisualSegment;
  active: boolean;
  rerolling: boolean;
  onSelect: () => void;
  onReroll: () => void;
}) {
  const { segment, active } = props;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={props.onSelect}
      onKeyDown={(e) => e.key === 'Enter' && props.onSelect()}
      className={`min-w-[205px] flex-1 p-3 rounded-xl border transition-all cursor-pointer ${
        active
          ? 'border-primary bg-primary-soft/60 ring-1 ring-primary'
          : 'border-border-subtle bg-elevated hover:border-border-strong'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <Badge tone={active ? 'primary' : 'neutral'}>
          {active ? `正在微调 · 第${segment.segmentIndex}段` : `第${segment.segmentIndex}段`}
        </Badge>
        <span className="text-[11px] font-mono text-text-muted">{segment.durationSec}s</span>
      </div>
      <div className="text-xs font-semibold text-text-primary line-clamp-1">{segment.title}</div>
      <p className="text-[11px] text-text-muted mt-0.5 line-clamp-1">
        {segment.narration || segment.cameraHint}
      </p>
      <div className="mt-2.5 flex justify-end">
        <Button
          variant={active ? 'primary' : 'outline'}
          size="sm"
          loading={props.rerolling}
          icon={<RefreshCw className="h-3 w-3" />}
          onClick={(e) => {
            e.stopPropagation();
            props.onReroll();
          }}
        >
          单段重拍（消耗 1 次）
        </Button>
      </div>
    </div>
  );
}

export function ShotTimelineBar({
  segments,
  activeSegmentIndex,
  rerollingIndex,
  onSelectSegment,
  onRerollSegment,
}: ShotTimelineBarProps) {
  return (
    <section className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 space-y-3">
      <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
        {segments.map((segment) => (
          <SegmentCard
            key={segment.segmentIndex}
            segment={segment}
            active={segment.segmentIndex === activeSegmentIndex}
            rerolling={rerollingIndex === segment.segmentIndex}
            onSelect={() => onSelectSegment(segment.segmentIndex)}
            onReroll={() => onRerollSegment(segment.segmentIndex)}
          />
        ))}
        <div className="min-w-[165px] p-3 rounded-xl border border-dashed border-primary-border bg-primary-soft/40 flex flex-col justify-between">
          <Badge tone="primary">无缝封装</Badge>
          <div className="text-xs font-semibold text-text-primary mt-1">多段转场与字幕合流</div>
          <div className="text-[11px] text-text-muted flex items-center gap-1 mt-1">
            <Sparkles className="h-3 w-3 text-primary" />
            <span>自动合成交付</span>
          </div>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-border-subtle">
        <div className="h-8 px-3 rounded-lg bg-warning-bg/70 border border-warning/20 flex items-center justify-between text-xs text-warning">
          <span className="inline-flex items-center gap-1.5 font-medium"><Mic className="h-3.5 w-3.5" />AI 拟真配音 & 字幕轨</span>
          <span className="text-[11px] opacity-80">自动对齐</span>
        </div>
        <div className="h-8 px-3 rounded-lg bg-success-bg/70 border border-success/20 flex items-center justify-between text-xs text-success">
          <span className="inline-flex items-center gap-1.5 font-medium"><Music className="h-3.5 w-3.5" />热门卡点 BGM 音轨</span>
          <span className="text-[11px] opacity-80">自动闪避人声</span>
        </div>
      </div>
    </section>
  );
}
