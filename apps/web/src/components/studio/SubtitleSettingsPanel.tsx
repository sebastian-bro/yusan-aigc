// Visual ASS subtitle height preset chips, fine bottom-margin slider, font size, and commercial style picker.
import {
  SUBTITLE_PRESET_MARGIN_PCT,
  type SubtitleConfig,
  type SubtitleFontSize,
  type SubtitlePositionPreset,
  type SubtitleStylePreset,
} from '@yusan/shared';
import type { CSSProperties } from 'react';
import { Type } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Chip } from '../ui/Chip';

export interface SubtitleSettingsPanelProps {
  value: SubtitleConfig;
  onChange: (next: SubtitleConfig) => void;
}

type FixedPreset = Exclude<SubtitlePositionPreset, 'CUSTOM'>;

const POSITION_PRESETS: readonly { id: FixedPreset; label: string }[] = [
  { id: 'BOTTOM_SAFE', label: '抖音安全区 (22%)' },
  { id: 'LOWER_MID', label: '居中偏下 (35%)' },
  { id: 'CENTER', label: '画面居中 (50%)' },
  { id: 'TOP_SAFE', label: '画面偏上 (74%)' },
];

const FONT_SIZE_OPTIONS: readonly { id: SubtitleFontSize; label: string }[] = [
  { id: 'SM', label: '小' },
  { id: 'MD', label: '中（推荐）' },
  { id: 'LG', label: '大' },
];

const STYLE_PRESET_OPTIONS: readonly { id: SubtitleStylePreset; label: string }[] = [
  { id: 'CLASSIC_OUTLINE', label: '经典白字描边' },
  { id: 'GOLD_HIGHLIGHT', label: '暖金高亮' },
  { id: 'DARK_PILL', label: '半透黑底条' },
];

function SubtitleFontAndStyleRow({ value, onChange }: SubtitleSettingsPanelProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 border-t border-border-subtle">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-text-secondary">字号：</span>
        {FONT_SIZE_OPTIONS.map((f) => (
          <Chip key={f.id} selected={value.fontSize === f.id} onClick={() => onChange({ ...value, fontSize: f.id })}>
            {f.label}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-text-secondary">样式：</span>
        {STYLE_PRESET_OPTIONS.map((s) => (
          <Chip key={s.id} selected={value.stylePreset === s.id} onClick={() => onChange({ ...value, stylePreset: s.id })}>
            {s.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function SubtitleSettingsPanel({ value, onChange }: SubtitleSettingsPanelProps) {
  const selectPosition = (preset: FixedPreset) =>
    onChange({ ...value, enabled: true, positionPreset: preset, marginBottomPct: SUBTITLE_PRESET_MARGIN_PCT[preset] });
  const changeMargin = (pct: number) =>
    onChange({ ...value, enabled: true, positionPreset: 'CUSTOM', marginBottomPct: pct });
  const rangePct = `${Math.max(0, Math.min(100, ((value.marginBottomPct - 8) / (82 - 8)) * 100)).toFixed(1)}%`;
  const rangeStyle = { '--ys-range-pct': rangePct } as CSSProperties;

  return (
    <div className="p-3.5 rounded-2xl bg-elevated/70 border border-border-subtle space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Type className="h-3.5 w-3.5 text-primary" />
          <span>字幕高度与商业样式（右侧实时预览）</span>
        </div>
        <Badge tone="primary">距底部 {value.marginBottomPct}%{value.positionPreset === 'CUSTOM' ? ' · 自定义' : ''}</Badge>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-text-secondary">高度预设：</span>
          {POSITION_PRESETS.map((p) => (
            <Chip key={p.id} selected={value.positionPreset === p.id} onClick={() => selectPosition(p.id)}>{p.label}</Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-0.5">
          <label className="text-[11px] font-medium text-text-secondary shrink-0">
            精准高度：距底部 <span className="font-mono font-semibold text-text-primary">{value.marginBottomPct}%</span>
          </label>
          <input type="range" min={8} max={82} step={1} aria-label="字幕距底部百分比" value={value.marginBottomPct} onChange={(e) => changeMargin(Number(e.target.value))} style={rangeStyle} className="ys-range flex-1 min-w-[140px]" />
          <span className="text-[11px] text-text-muted">数值越大字幕越靠上</span>
        </div>
      </div>
      <SubtitleFontAndStyleRow value={value} onChange={onChange} />
    </div>
  );
}
