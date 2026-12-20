// Step 1 (Upload & Silence Detection) and Step 2 (Preset Prompts, Visual Style & Subtitles) panels.
import {
  ORAL_EDIT_STYLES,
  ORAL_LAYOUT_MODES,
  ORAL_SILENCE_MODES,
  type OralEditPreset,
  type OralEditProject,
  type OralEditStyle,
  type OralLayoutMode,
  type OralSilenceMode,
  type SubtitleConfig,
} from '@yusan/shared';
import { Clock, Film, Loader2, Scissors, Sparkles, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { SubtitleSettingsPanel } from '../studio/SubtitleSettingsPanel';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Chip } from '../ui/Chip';
import { Switch } from '../ui/Switch';
import {
  ORAL_CATEGORY_LABELS,
  ORAL_LAYOUT_LABELS,
  ORAL_MAX_VIDEO_BYTES,
  ORAL_MAX_VIDEO_MB,
  ORAL_SILENCE_LABELS,
  ORAL_STYLE_LABELS,
  formatSecLabel,
} from './oral-helpers';

export interface OralUploadStepProps {
  project: OralEditProject | null;
  projects: readonly OralEditProject[];
  uploading: boolean;
  reanalyzing: boolean;
  renderLocked: boolean;
  cutSilence: boolean;
  silenceMode: OralSilenceMode;
  onUploadFile: (file: File) => void;
  onSelectProject: (proj: OralEditProject) => void;
  onChangeSilence: (cutSilence: boolean, mode: OralSilenceMode) => void;
}

function SilenceStatsStrip({ project }: { project: OralEditProject }) {
  const stats = [
    { label: '原片时长', value: formatSecLabel(project.sourceDurationSec) },
    { label: '检测停顿气口', value: `${project.silenceCount} 处` },
    { label: '预计剪除静音', value: `-${project.silenceRemovedSec.toFixed(1)}s`, highlight: true },
    { label: '精简后时长', value: formatSecLabel(project.trimmedDurationSec) },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {stats.map((s) => (
        <div key={s.label} className="p-3 rounded-xl bg-elevated border border-border-subtle">
          <div className="text-[11px] text-text-muted">{s.label}</div>
          <div className={`text-base font-bold font-mono mt-0.5 ${s.highlight ? 'text-primary' : 'text-text-primary'}`}>{s.value}</div>
        </div>
      ))}
    </div>
  );
}

function RecentOralProjectsGrid({ projects, activeId, onSelect }: { projects: readonly OralEditProject[]; activeId?: string; onSelect: (p: OralEditProject) => void }) {
  if (projects.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-text-secondary flex items-center gap-1.5">
        <Clock className="h-3.5 w-3.5 text-primary" />
        <span>或从历史口播项目中继续编辑（共 {projects.length} 个）</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {projects.slice(0, 6).map((item) => (
          <button key={item.id} type="button" onClick={() => onSelect(item)} className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${item.id === activeId ? 'border-primary bg-primary-soft/60' : 'border-border-subtle bg-elevated hover:border-border-strong'}`}>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-text-primary truncate">{item.title}</div>
              <div className="text-[11px] text-text-muted mt-0.5">{formatSecLabel(item.trimmedDurationSec)} · {item.aspectRatio}</div>
            </div>
            <Badge tone={item.status === 'COMPLETED' ? 'success' : 'neutral'}>{item.status === 'COMPLETED' ? '已出片' : '草稿'}</Badge>
          </button>
        ))}
      </div>
    </div>
  );
}

function SilenceControlBox({ project, cutSilence, silenceMode, reanalyzing, locked, onChange }: { project: OralEditProject; cutSilence: boolean; silenceMode: OralSilenceMode; reanalyzing: boolean; locked: boolean; onChange: (c: boolean, m: OralSilenceMode) => void }) {
  const disabled = reanalyzing || locked;
  return (
    <div className="space-y-3 p-4 rounded-2xl bg-surface border border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary"><Scissors className="h-3.5 w-3.5 text-primary" /><span>智能气口剪辑设置</span></span>
        <Switch checked={cutSilence} disabled={disabled} onChange={(v) => onChange(v, silenceMode)} label="自动剪除停顿气口" />
      </div>
      <SilenceStatsStrip project={project} />
      {cutSilence && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-text-secondary">剪辑紧凑度：</span>
          {ORAL_SILENCE_MODES.map((m) => (
            <Chip key={m} disabled={disabled} selected={silenceMode === m} onClick={() => onChange(true, m)}>{ORAL_SILENCE_LABELS[m].label}</Chip>
          ))}
          {reanalyzing && <Loader2 className="h-3.5 w-3.5 text-primary animate-spin" />}
        </div>
      )}
    </div>
  );
}

export function OralUploadStep(props: OralUploadStepProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const uploadDisabled = props.uploading || props.renderLocked;
  const pickFile = (file: File | undefined) => {
    if (!file || uploadDisabled) return;
    if (file.size > ORAL_MAX_VIDEO_BYTES) {
      notifyToast('warning', `单个口播视频大小不能超过 ${ORAL_MAX_VIDEO_MB}MB，请压缩后再上传。`);
      return;
    }
    props.onUploadFile(file);
  };
  const handleInput = (e: ChangeEvent<HTMLInputElement>) => { pickFile(e.target.files?.[0]); e.target.value = ''; };
  const handleDrop = (e: DragEvent<HTMLButtonElement>) => { e.preventDefault(); setDragActive(false); pickFile(e.dataTransfer.files?.[0]); };

  return (
    <div className="space-y-4">
      <button type="button" disabled={uploadDisabled} onClick={() => fileRef.current?.click()} onDragOver={(e) => { e.preventDefault(); if (!uploadDisabled && !dragActive) setDragActive(true); }} onDragLeave={() => setDragActive(false)} onDrop={handleDrop} className={`w-full p-7 rounded-2xl border-2 border-dashed transition-colors flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${dragActive ? 'border-primary bg-primary-soft/50' : 'border-border-strong bg-elevated hover:border-primary hover:bg-primary-soft/25'}`}>
        {props.uploading ? <Loader2 className="h-7 w-7 text-primary animate-spin" /> : <Upload className="h-7 w-7 text-primary" />}
        <div className="text-sm font-bold text-text-primary">
          {props.uploading ? '正在上传并自动分析视频气口与关键帧...' : props.renderLocked ? '渲染进行中，请前往第 4 步查看进度或先取消渲染' : props.project ? `已载入：${props.project.title}（点击可重新上传新口播视频）` : '点击或拖拽上传你录好的口播视频'}
        </div>
        <p className="text-xs text-text-muted">支持 MP4 / MOV / WebM（最大 {ORAL_MAX_VIDEO_MB}MB），上传后自动执行 FFmpeg 气口检测与抽帧</p>
      </button>
      <input ref={fileRef} type="file" disabled={uploadDisabled} accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" onChange={handleInput} className="hidden" />
      {props.project && <SilenceControlBox project={props.project} cutSilence={props.cutSilence} silenceMode={props.silenceMode} reanalyzing={props.reanalyzing} locked={props.renderLocked} onChange={props.onChangeSilence} />}
      <RecentOralProjectsGrid projects={props.projects} activeId={props.project?.id} onSelect={props.onSelectProject} />
    </div>
  );
}

export interface OralStyleStepProps {
  presets: readonly OralEditPreset[];
  selectedPresetId: string;
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  enableSubtitle: boolean;
  subtitleConfig: SubtitleConfig;
  transcriptText: string;
  customNote: string;
  onSelectPreset: (preset: OralEditPreset) => void;
  onVisualStyle: (style: OralEditStyle) => void;
  onLayoutMode: (layout: OralLayoutMode) => void;
  onToggleSubtitle: (val: boolean) => void;
  onSubtitleConfig: (cfg: SubtitleConfig) => void;
  onTranscriptText: (text: string) => void;
  onCustomNote: (note: string) => void;
}

function PresetCardsGrid({ presets, selectedId, onSelect }: { presets: readonly OralEditPreset[]; selectedId: string; onSelect: (p: OralEditPreset) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary inline-flex items-center gap-1.5"><Sparkles className="h-3.5 w-3.5 text-primary" /><span>选择口播剪辑专用预设提示词（按所选预设单独计费）</span></span>
        <span className="text-[11px] text-text-muted">共 {presets.length} 套预设</span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {presets.map((preset) => {
          const active = preset.id === selectedId;
          return (
            <button key={preset.id} type="button" onClick={() => onSelect(preset)} className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer space-y-1.5 ${active ? 'border-primary bg-primary-soft/65 ring-1 ring-primary' : 'border-border-subtle bg-elevated hover:border-border-strong'}`}>
              <div className="flex items-center justify-between gap-1.5">
                <Badge tone={active ? 'primary' : 'neutral'}>{ORAL_CATEGORY_LABELS[preset.category]}</Badge>
                <Badge tone={preset.costCount === 0 ? 'success' : 'primary'}>{preset.costCount === 0 ? '免费' : `消耗 ${preset.costCount} 次`}</Badge>
              </div>
              <div className="text-xs font-bold text-text-primary line-clamp-1">{preset.name}</div>
              <p className="text-[11px] text-text-muted leading-snug line-clamp-2">{preset.tagline || 'AI 自动拆解口播逻辑并生成可视化卡片'}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OralStyleStep(props: OralStyleStepProps) {
  return (
    <div className="space-y-4">
      <PresetCardsGrid presets={props.presets} selectedId={props.selectedPresetId} onSelect={props.onSelectPreset} />
      <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-text-secondary">视觉卡片风格</span>
          <div className="flex flex-wrap gap-1.5">
            {ORAL_EDIT_STYLES.map((s) => (<Chip key={s} selected={props.visualStyle === s} onClick={() => props.onVisualStyle(s)}>{ORAL_STYLE_LABELS[s]}</Chip>))}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-text-secondary">卡片弹出排版位置</span>
          <div className="flex flex-wrap gap-1.5">
            {ORAL_LAYOUT_MODES.map((m) => (<Chip key={m} selected={props.layoutMode === m} onClick={() => props.onLayoutMode(m)}>{ORAL_LAYOUT_LABELS[m]}</Chip>))}
          </div>
        </div>
        <div className="flex items-center justify-between pt-1 border-t border-border-subtle">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-primary"><Film className="h-3.5 w-3.5 text-primary" /><span>自动烧录同步口播字幕</span></span>
          <Switch checked={props.enableSubtitle} onChange={props.onToggleSubtitle} ariaLabel="自动烧录同步口播字幕" />
        </div>
      </div>
      {props.enableSubtitle && <SubtitleSettingsPanel value={props.subtitleConfig} onChange={props.onSubtitleConfig} />}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">口播逐字稿（选填，粘贴稿件可让时间轴更精准）</span><textarea rows={4} value={props.transcriptText} onChange={(e) => props.onTranscriptText(e.target.value)} placeholder="留空时由多模态模型直接分析；也可在此粘贴口播文案..." className="w-full p-3 rounded-xl bg-elevated border border-border-subtle text-xs leading-relaxed text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">补充导演指令（选填）</span><textarea rows={4} value={props.customNote} onChange={(e) => props.onCustomNote(e.target.value)} placeholder="例如：重点在第 10 秒展示代码块对比，每张卡保持精炼..." className="w-full p-3 rounded-xl bg-elevated border border-border-subtle text-xs leading-relaxed text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" /></label>
      </div>
    </div>
  );
}
