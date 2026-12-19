// Step 2 dynamic model-driven Output Specs selector (SINGLE_CLIP vs MULTI_SEGMENT) with live segment billing.
import type {
  AspectRatio,
  VideoModelCapabilitiesSummary,
  VideoStructureMode,
  VisualSegment,
} from '@yusan/shared';
import { Cpu, Film, Layers, Plus, Sparkles, Wand2 } from 'lucide-react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { SegmentPlanCard } from './SegmentPlanCard';

export interface VisualPlanPanelProps {
  videoCapabilities: VideoModelCapabilitiesSummary;
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  segmentCountHint: number | null;
  effectiveSegments: number;
  unitCost: number;
  segments: readonly VisualSegment[];
  assets: readonly UploadedAssetView[];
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

function StructureModeCards(props: {
  structureMode: VideoStructureMode;
  segmentCountHint: number | null;
  effectiveSegments: number;
  unitCost: number;
  onStructureMode: (mode: VideoStructureMode) => void;
  onSegmentCountHint: (count: number | null) => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="grid sm:grid-cols-2 gap-2.5">
        <button type="button" onClick={() => props.onStructureMode('SINGLE_CLIP')} className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${props.structureMode === 'SINGLE_CLIP' ? 'border-primary bg-primary-soft/65 ring-1 ring-primary' : 'border-border-subtle bg-surface hover:border-border-strong'}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"><Film className="h-3.5 w-3.5 text-primary" /><span>单条一镜直出（推荐）</span></span>
            <Badge tone="primary">消耗 1 次</Badge>
          </div>
          <p className="text-[11px] text-text-muted mt-1">不强制拆镜，兼容所有视频模型，快速直出完整一条连续画面</p>
        </button>
        <button type="button" onClick={() => props.onStructureMode('MULTI_SEGMENT')} className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${props.structureMode === 'MULTI_SEGMENT' ? 'border-primary bg-primary-soft/65 ring-1 ring-primary' : 'border-border-subtle bg-surface hover:border-border-strong'}`}>
          <div className="flex items-center justify-between gap-1.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-text-primary"><Layers className="h-3.5 w-3.5 text-primary" /><span>长视频多段拆镜</span></span>
            <Badge tone="primary">按段计次（N 段 = N 次）</Badge>
          </div>
          <p className="text-[11px] text-text-muted mt-1">按文案或多图动态拆分为多段，每段调用 1 次视频模型并自动拼接</p>
        </button>
      </div>
      {props.structureMode === 'MULTI_SEGMENT' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-text-secondary">拆分段数：</span>
            <Chip selected={props.segmentCountHint === null} onClick={() => props.onSegmentCountHint(null)}>AI 自动拆分</Chip>
            {[2, 3, 4, 5, 6].map((n) => (
              <Chip key={n} selected={props.segmentCountHint === n} onClick={() => props.onSegmentCountHint(n)}>{n} 段</Chip>
            ))}
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-primary-soft/50 border border-primary-border text-[11px] text-primary font-medium">
            当前预计 {props.effectiveSegments} 段 · 每条成片消耗 {props.unitCost} 次（每段调用 1 次视频模型）
          </div>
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
  effectiveSegments: number;
  unitCost: number;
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
      <StructureModeCards structureMode={props.structureMode} segmentCountHint={props.segmentCountHint} effectiveSegments={props.effectiveSegments} unitCost={props.unitCost} onStructureMode={props.onStructureMode} onSegmentCountHint={props.onSegmentCountHint} />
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

      <OutputSpecsSelector caps={props.videoCapabilities} aspectRatio={props.aspectRatio} clipDurationSec={props.clipDurationSec} structureMode={props.structureMode} segmentCountHint={props.segmentCountHint} effectiveSegments={props.effectiveSegments} unitCost={props.unitCost} onAspectRatio={props.onAspectRatio} onClipDurationSec={props.onClipDurationSec} onStructureMode={props.onStructureMode} onSegmentCountHint={props.onSegmentCountHint} />

      {props.segments.length === 0 ? (
        <div className="p-4 rounded-2xl bg-elevated border border-dashed border-border-strong text-xs text-text-muted flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary shrink-0" />
          <span>{props.hasCopy ? '点击上方「AI 结合文案润色画面指令」生成可编辑画面指令，或直接前往步骤 3 生首帧图 / 步骤 4 一键出片。' : '写好文案后可润色分镜；已有实拍参考图也可直接在步骤 3 绑首尾帧或步骤 4 一键生成。'}</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {props.segments.map((seg) => (
            <SegmentPlanCard key={seg.segmentIndex} seg={seg} isMulti={isMulti} canDelete={props.segments.length > 1} durations={props.videoCapabilities.durations} assets={props.assets} onPatch={(p) => props.onUpdateSegment(seg.segmentIndex, p)} onDelete={() => props.onRemoveSegment(seg.segmentIndex)} />
          ))}
          {isMulti && props.segments.length < 8 && (
            <Button variant="outline" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={props.onAddSegment}>+ 添加一段</Button>
          )}
        </div>
      )}
    </section>
  );
}
