// Step 2 dynamic model-driven Output Specs selector (SINGLE_CLIP vs MULTI_SEGMENT) and visual prompt editor.
import type {
  AspectRatio,
  VideoModelCapabilitiesSummary,
  VideoStructureMode,
  VisualSegment,
} from '@yusan/shared';
import { Cpu, Film, Layers, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';

export interface VisualPlanPanelProps {
  videoCapabilities: VideoModelCapabilitiesSummary;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  segmentCountHint: number | null;
  segments: readonly VisualSegment[];
  hasCopy: boolean;
  building: boolean;
  onStructureMode: (mode: VideoStructureMode) => void;
  onAspectRatio: (ratio: AspectRatio) => void;
  onClipDurationSec: (sec: number) => void;
  onSegmentCountHint: (count: number | null) => void;
  onBuildVisualPlan: (polishExisting: boolean) => void;
  onUpdateSegment: (segmentIndex: number, patch: Partial<VisualSegment>) => void;
  onAddSegment: () => void;
  onRemoveSegment: (segmentIndex: number) => void;
}

const INPUT_CLASS =
  'w-full px-3 py-2 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function StructureModeCards(props: {
  structureMode: VideoStructureMode;
  segmentCountHint: number | null;
  onStructureMode: (mode: VideoStructureMode) => void;
  onSegmentCountHint: (count: number | null) => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="grid sm:grid-cols-2 gap-2.5">
        <button type="button" onClick={() => props.onStructureMode('SINGLE_CLIP')} className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${props.structureMode === 'SINGLE_CLIP' ? 'border-primary bg-primary-soft/65 ring-1 ring-primary' : 'border-border-subtle bg-surface hover:border-border-strong'}`}>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"><Film className="h-3.5 w-3.5 text-primary" /><span>单条一镜直出（推荐）</span></div>
          <p className="text-[11px] text-text-muted mt-1">不强制拆镜，兼容所有视频模型，快速直出完整一条连续画面</p>
        </button>
        <button type="button" onClick={() => props.onStructureMode('MULTI_SEGMENT')} className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${props.structureMode === 'MULTI_SEGMENT' ? 'border-primary bg-primary-soft/65 ring-1 ring-primary' : 'border-border-subtle bg-surface hover:border-border-strong'}`}>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"><Layers className="h-3.5 w-3.5 text-primary" /><span>长视频多段拆镜</span></div>
          <p className="text-[11px] text-text-muted mt-1">按文案动态拆分为多段，每段严格采用模型支持时长并自动无缝拼接</p>
        </button>
      </div>
      {props.structureMode === 'MULTI_SEGMENT' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-text-secondary">拆分段数：</span>
          <Chip selected={props.segmentCountHint === null} onClick={() => props.onSegmentCountHint(null)}>AI 自动拆分</Chip>
          {[2, 3, 4, 5, 6].map((n) => (
            <Chip key={n} selected={props.segmentCountHint === n} onClick={() => props.onSegmentCountHint(n)}>{n} 段</Chip>
          ))}
        </div>
      )}
    </div>
  );
}

function OutputSpecsSelector(props: {
  caps: VideoModelCapabilitiesSummary;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  structureMode: VideoStructureMode;
  segmentCountHint: number | null;
  onAspectRatio: (r: AspectRatio) => void;
  onClipDurationSec: (s: number) => void;
  onStructureMode: (m: VideoStructureMode) => void;
  onSegmentCountHint: (n: number | null) => void;
}) {
  const modelNames = props.caps.activeModels.map((m) => m.name).join(' · ');
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">视频输出规格（实时读取后台已启用视频模型能力）</span>
        {modelNames && (
          <span className="inline-flex items-center gap-1 text-[11px] text-text-muted"><Cpu className="h-3 w-3 text-primary" /><span>{modelNames}</span></span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-text-secondary">画幅比例：</span>
          {props.caps.aspectRatios.map((r) => (
            <Chip key={r} selected={props.aspectRatio === r} onClick={() => props.onAspectRatio(r)}>{r}</Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-text-secondary">单段时长：</span>
          {props.caps.durations.map((sec) => (
            <Chip key={sec} selected={props.clipDurationSec === sec} onClick={() => props.onClipDurationSec(sec)}>{sec}s</Chip>
          ))}
        </div>
      </div>
      <StructureModeCards structureMode={props.structureMode} segmentCountHint={props.segmentCountHint} onStructureMode={props.onStructureMode} onSegmentCountHint={props.onSegmentCountHint} />
    </div>
  );
}

function SegmentCard(props: {
  seg: VisualSegment;
  isMulti: boolean;
  canDelete: boolean;
  durations: readonly number[];
  onPatch: (p: Partial<VisualSegment>) => void;
  onDelete: () => void;
}) {
  const { seg } = props;
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone="primary">{props.isMulti ? `第 ${seg.segmentIndex} 段` : '完整画面指令'}</Badge>
          <input value={seg.title} onChange={(e) => props.onPatch({ title: e.target.value })} className="h-7 px-2.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="段落时长" value={seg.durationSec} onChange={(e) => props.onPatch({ durationSec: Number(e.target.value) })} className="h-7 px-2 rounded-lg bg-surface border border-border-subtle text-xs font-mono text-text-primary">
            {props.durations.map((d) => (<option key={d} value={d}>{d}s</option>))}
          </select>
          {props.isMulti && props.canDelete && (
            <button type="button" onClick={props.onDelete} aria-label={`删除第 ${seg.segmentIndex} 段`} className="text-text-muted hover:text-danger cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
          )}
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="block space-y-1"><span className="text-[11px] text-text-muted">对应口播 / 字幕</span><textarea rows={2} value={seg.narration} onChange={(e) => props.onPatch({ narration: e.target.value })} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-[11px] text-text-muted">画面指令（光影 / 主体 / 动作）</span><textarea rows={2} value={seg.visualPrompt} onChange={(e) => props.onPatch({ visualPrompt: e.target.value })} className={INPUT_CLASS} /></label>
      </div>
      <input value={seg.cameraHint} onChange={(e) => props.onPatch({ cameraHint: e.target.value })} placeholder="运镜与节奏提示（例如：手持平稳缓推）" className="w-full h-8 px-3 rounded-lg bg-surface border border-border-subtle text-xs text-text-secondary focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  );
}

export function VisualPlanPanel(props: VisualPlanPanelProps) {
  const isMulti = props.structureMode === 'MULTI_SEGMENT';
  return (
    <section className="space-y-3.5 pt-4 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">2</span>
          <h2 className="text-sm font-semibold text-text-primary">选模型规格 · AI 结合文案润色画面/分镜</h2>
          <Badge tone="success">不扣视频次数</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={!props.hasCopy} loading={props.building} icon={<Wand2 className="h-3.5 w-3.5" />} onClick={() => props.onBuildVisualPlan(false)}>
            AI 结合文案润色画面指令（不扣次数）
          </Button>
          {props.segments.length > 0 && (
            <Button variant="outline" size="sm" loading={props.building} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={() => props.onBuildVisualPlan(true)}>
              {isMulti ? 'AI 结合分镜再润色' : 'AI 再润色'}
            </Button>
          )}
        </div>
      </div>

      <OutputSpecsSelector caps={props.videoCapabilities} aspectRatio={props.aspectRatio} clipDurationSec={props.clipDurationSec} structureMode={props.structureMode} segmentCountHint={props.segmentCountHint} onAspectRatio={props.onAspectRatio} onClipDurationSec={props.onClipDurationSec} onStructureMode={props.onStructureMode} onSegmentCountHint={props.onSegmentCountHint} />

      {props.segments.length === 0 ? (
        <div className="p-4 rounded-2xl bg-elevated border border-dashed border-border-strong text-xs text-text-muted flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary shrink-0" />
          <span>{props.hasCopy ? '点击上方「AI 结合文案润色画面指令」，按所选画幅与时长生成可编辑画面指令，也可直接跳过一键出片。' : '请先在步骤 1 写好或 AI 生成文案，再按模型实际支持的画幅与时长润色画面指令。'}</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {props.segments.map((seg) => (
            <SegmentCard key={seg.segmentIndex} seg={seg} isMulti={isMulti} canDelete={props.segments.length > 1} durations={props.videoCapabilities.durations} onPatch={(p) => props.onUpdateSegment(seg.segmentIndex, p)} onDelete={() => props.onRemoveSegment(seg.segmentIndex)} />
          ))}
          {isMulti && props.segments.length < 8 && (
            <Button variant="outline" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={props.onAddSegment}>+ 添加一段</Button>
          )}
        </div>
      )}
    </section>
  );
}
