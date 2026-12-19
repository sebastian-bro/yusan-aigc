// Step 4 video generation controls with exact multi-segment cost, keyframe toggle, voice clone, subtitles, and BGM.
import type { AspectRatio, SubtitleConfig, VideoStructureMode } from '@yusan/shared';
import { Clapperboard, Sparkles } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Switch } from '../ui/Switch';
import { BgmEndingCardPanel } from './BgmEndingCardPanel';
import { SubtitleSettingsPanel } from './SubtitleSettingsPanel';
import { VoiceClonePanel } from './VoiceClonePanel';

const BATCH_COUNTS = [1, 2, 3, 4] as const;

export interface StudioVideoFooterProps {
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  effectiveSegments: number;
  totalDurationSec: number;
  batchCount: number;
  unitCost: number;
  totalCost: number;
  enableAudio: boolean;
  enableSubtitle: boolean;
  generateKeyframes: boolean;
  voiceProfileId: string | null;
  subtitleConfig: SubtitleConfig;
  bgmUrl: string | null;
  bgmFileName: string | null;
  enableEndingCard: boolean;
  endingCardText: string;
  hasVisualPlan: boolean;
  submitting: boolean;
  onBatchCount: (count: number) => void;
  onToggleAudio: (val: boolean) => void;
  onToggleSubtitle: (val: boolean) => void;
  onToggleGenerateKeyframes: (val: boolean) => void;
  onVoiceProfileId: (id: string | null) => void;
  onSubtitleConfig: (cfg: SubtitleConfig) => void;
  onChangeBgm: (url: string | null, fileName: string | null) => void;
  onToggleEndingCard: (enabled: boolean) => void;
  onChangeEndingCardText: (text: string) => void;
  onGenerateVideo: () => void;
}

export function StudioVideoFooter(props: StudioVideoFooterProps) {
  const isMulti = props.structureMode === 'MULTI_SEGMENT';
  const specBadge = isMulti
    ? `多段拼接（${props.effectiveSegments} 段）· ${props.aspectRatio} · 约 ${props.totalDurationSec}s`
    : `单条一镜直出 · ${props.aspectRatio} · ${props.clipDurationSec}s`;

  return (
    <section className="pt-4 border-t border-border-subtle space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">4</span>
          <h2 className="text-sm font-semibold text-text-primary">合成视频成片</h2>
          <Badge tone="primary">{specBadge}</Badge>
          {isMulti && (
            <Badge tone="warning">{props.effectiveSegments} 段 × {props.batchCount} 条 = 共消耗 {props.totalCost} 次</Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-text-secondary">出片数量：</span>
          {BATCH_COUNTS.map((n) => (
            <Chip key={n} selected={props.batchCount === n} onClick={() => props.onBatchCount(n)}>{n} 条</Chip>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-elevated border border-border-subtle">
        <div className="flex flex-wrap items-center gap-4">
          <Switch checked={props.enableAudio} onChange={props.onToggleAudio} label="AI 配音与 BGM" />
          <Switch checked={props.enableSubtitle} onChange={props.onToggleSubtitle} label="自动花字字幕" />
          <Switch checked={props.generateKeyframes} onChange={props.onToggleGenerateKeyframes} label="未选首帧时自动先 AI 出首帧（图生视频）" />
        </div>
        <Button size="lg" loading={props.submitting} icon={props.hasVisualPlan ? <Clapperboard className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />} onClick={props.onGenerateVideo}>
          {props.hasVisualPlan ? `按当前润色画面生成视频（消耗 ${props.totalCost} 次）` : `一键全自动生成视频（消耗 ${props.totalCost} 次）`}
        </Button>
      </div>
      {props.enableAudio && <VoiceClonePanel selectedVoiceId={props.voiceProfileId} onSelectVoice={props.onVoiceProfileId} />}
      {props.enableSubtitle && <SubtitleSettingsPanel value={props.subtitleConfig} onChange={props.onSubtitleConfig} />}
      <BgmEndingCardPanel bgmUrl={props.bgmUrl} bgmFileName={props.bgmFileName} enableEndingCard={props.enableEndingCard} endingCardText={props.endingCardText} onChangeBgm={props.onChangeBgm} onToggleEndingCard={props.onToggleEndingCard} onChangeEndingCardText={props.onChangeEndingCardText} />
    </section>
  );
}
