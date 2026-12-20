// Interactive talking-head previewer syncing programmatic code/diagram overlays, subtitles, and silence skip.
import type { OralEditProject, OralEditScript, OralEditStyle, OralKeepSegment, SubtitleConfig } from '@yusan/shared';
import { Clock, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '../ui/Badge';
import { Switch } from '../ui/Switch';
import { OralOverlayCanvas } from './OralOverlayCanvas';
import {
  ORAL_OVERLAY_KIND_LABELS,
  findActiveOverlayAtTime,
  findActiveSubtitleAtTime,
  findNextPlayableTime,
  formatSecLabel,
  sourceTimeToTrimmedTime,
  trimmedTimeToSourceTime,
} from './oral-helpers';

export interface OralLivePlayerProps {
  project: OralEditProject;
  script: OralEditScript | null;
  visualStyle: OralEditStyle;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig;
}

function resolvePreviewFrameClass(aspectRatio: string): string {
  if (aspectRatio === '16:9' || aspectRatio === '4:3') return 'aspect-video w-full';
  if (aspectRatio === '1:1') return 'aspect-square max-h-[360px] mx-auto';
  return 'aspect-[9/16] max-h-[420px] mx-auto';
}

function LiveSubtitleBar({
  text,
  config,
}: {
  text: string | null;
  config: SubtitleConfig;
}) {
  if (!text || !config.enabled) return null;
  const sizeCls = config.fontSize === 'SM' ? 'text-[11px]' : config.fontSize === 'LG' ? 'text-sm' : 'text-xs';
  const styleCls =
    config.stylePreset === 'GOLD_HIGHLIGHT'
      ? 'ys-sub-gold font-bold'
      : config.stylePreset === 'DARK_PILL'
        ? 'ys-sub-pill font-semibold'
        : 'ys-sub-classic font-bold';
  return (
    <div style={{ bottom: `${config.marginBottomPct}%` }} className="absolute inset-x-3 text-center pointer-events-none z-10">
      <span className={`inline-block px-2 py-0.5 leading-snug max-w-full ${sizeCls} ${styleCls}`}>{text}</span>
    </div>
  );
}

function OverlayJumpChips({
  overlays,
  activeId,
  onJump,
}: {
  overlays: readonly NonNullable<OralEditScript['overlays']>[number][];
  activeId: string | null;
  onJump: (sec: number) => void;
}) {
  if (overlays.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-text-secondary">点击卡片快速定位预览（共 {overlays.length} 张）</div>
      <div className="flex flex-wrap gap-1.5">
        {overlays.map((ov) => (
          <button
            key={ov.id}
            type="button"
            onClick={() => onJump(ov.startSec)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] transition-colors cursor-pointer ${
              activeId === ov.id ? 'bg-primary-soft text-primary border-primary-border font-semibold' : 'bg-elevated text-text-secondary border-border-subtle hover:border-border-strong'
            }`}
          >
            <Play className="h-2.5 w-2.5 shrink-0" />
            <span className="font-mono">{formatSecLabel(ov.startSec)}</span>
            <span className="truncate max-w-[110px]">{ORAL_OVERLAY_KIND_LABELS[ov.kind]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SilenceSkipToggleBar({
  removedSec,
  checked,
  onChange,
}: {
  removedSec: number;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-elevated border border-border-subtle">
      <span className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
        <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
        <span>试看跳过气口（省 {removedSec.toFixed(1)}s）</span>
      </span>
      <Switch checked={checked} onChange={onChange} ariaLabel="试看跳过气口" />
    </div>
  );
}

function syncPlaybackWithKeepSegments(
  el: HTMLVideoElement,
  keepSegments: readonly OralKeepSegment[],
): number {
  const lastSeg = keepSegments[keepSegments.length - 1];
  if (lastSeg && el.currentTime >= lastSeg.endSec - 0.04) {
    if (!el.paused) el.pause();
    if (el.currentTime > lastSeg.endSec) el.currentTime = lastSeg.endSec;
    return lastSeg.endSec;
  }
  if (!el.paused) {
    const next = findNextPlayableTime(keepSegments, el.currentTime);
    if (next !== null && Math.abs(next - el.currentTime) > 0.08) {
      el.currentTime = next;
      return next;
    }
  }
  return el.currentTime;
}

function PlayerHeaderBar({ showFinal, aspectRatio, displaySec }: { showFinal: boolean; aspectRatio: string; displaySec: number }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-text-primary">实时口播效果预览</span>
      <div className="flex items-center gap-1.5">
        <Badge tone={showFinal ? 'success' : 'primary'}>{showFinal ? '已渲染成片' : aspectRatio}</Badge>
        <span className="text-[11px] font-mono text-text-muted">{formatSecLabel(displaySec)}</span>
      </div>
    </div>
  );
}

export function OralLivePlayer(props: OralLivePlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [rawSec, setRawSec] = useState(0);
  const [skipSilence, setSkipSilence] = useState(props.project.cutSilence);
  const showFinal = props.project.status === 'COMPLETED' && Boolean(props.project.finalVideoUrl);
  const mediaUrl = showFinal ? props.project.finalVideoUrl! : props.project.sourceVideoUrl;
  const keepSegments = props.project.keepSegments;
  const useTrimmedAxis = !showFinal && skipSilence && keepSegments.length > 0;
  const displaySec = useTrimmedAxis ? sourceTimeToTrimmedTime(rawSec, keepSegments) : rawSec;
  const overlays = props.script?.overlays ?? [];
  const subtitles = props.script?.subtitles ?? props.project.transcriptSegments;
  const activeOverlay = showFinal ? null : findActiveOverlayAtTime(overlays, displaySec);
  const activeSubtitle = showFinal || !props.enableSubtitle ? null : findActiveSubtitleAtTime(subtitles, displaySec);

  useEffect(() => { setSkipSilence(props.project.cutSilence); setRawSec(0); }, [props.project.id, props.project.cutSilence]);

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (el) setRawSec(useTrimmedAxis ? syncPlaybackWithKeepSegments(el, keepSegments) : el.currentTime);
  };

  const jumpToSec = (trimmedSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const targetSource = useTrimmedAxis ? trimmedTimeToSourceTime(trimmedSec, keepSegments) : Math.max(0, trimmedSec);
    el.currentTime = targetSource;
    setRawSec(targetSource);
    void el.play().catch(() => undefined);
  };

  return (
    <aside className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 space-y-3 xl:sticky xl:top-5 xl:max-h-[calc(100vh-2.5rem)] xl:overflow-y-auto">
      <PlayerHeaderBar showFinal={showFinal} aspectRatio={props.project.aspectRatio} displaySec={displaySec} />
      <div className={`${resolvePreviewFrameClass(props.project.aspectRatio)} relative rounded-2xl overflow-hidden bg-stage border border-border-strong`}>
        <video ref={videoRef} key={mediaUrl} src={mediaUrl} poster={props.project.coverUrl ?? props.project.keyframeUrls[0] ?? undefined} controls playsInline onTimeUpdate={handleTimeUpdate} className="w-full h-full object-contain" />
        <OralOverlayCanvas overlay={activeOverlay} visualStyle={props.visualStyle} />
        <LiveSubtitleBar text={activeSubtitle?.text ?? null} config={props.subtitleConfig} />
      </div>
      {!showFinal && keepSegments.length > 0 && <SilenceSkipToggleBar removedSec={props.project.silenceRemovedSec} checked={skipSilence} onChange={setSkipSilence} />}
      <OverlayJumpChips overlays={overlays} activeId={activeOverlay?.id ?? null} onJump={jumpToSec} />
    </aside>
  );
}
