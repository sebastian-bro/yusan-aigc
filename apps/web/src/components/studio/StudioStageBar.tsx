// Top 4-stage interactive stepper for Copy-First -> Dynamic Visual Plan -> Optional Keyframe -> Video flow.
import { Check, Clapperboard, FileText, Image as ImageIcon, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Button } from '../ui/Button';
import type { StudioStageId } from './studio-helpers';

export interface StudioStageBarProps {
  activeStage: StudioStageId;
  completed: Record<StudioStageId, boolean>;
  autoBusy: boolean;
  costCount: number;
  onSelectStage: (stage: StudioStageId) => void;
  onOneClickAuto: () => void;
  onResetDraft: () => void;
}

const STAGES: readonly { id: StudioStageId; title: string; sub: string }[] = [
  { id: 'copy', title: '1. 模板与文案', sub: '先定文案 · 不扣次数' },
  { id: 'visual', title: '2. 规格与分镜', sub: '单条直出 / 动态拆镜' },
  { id: 'images', title: '3. 首帧定妆图', sub: '随时可用 · 不扣次数' },
  { id: 'video', title: '4. 合成与微调', sub: '按次合成 · 局部精修' },
];

function StageIcon({ id }: { id: StudioStageId }) {
  if (id === 'copy') return <FileText className="h-3.5 w-3.5" />;
  if (id === 'visual') return <SlidersHorizontal className="h-3.5 w-3.5" />;
  if (id === 'images') return <ImageIcon className="h-3.5 w-3.5" />;
  return <Clapperboard className="h-3.5 w-3.5" />;
}

export function StudioStageBar(props: StudioStageBarProps) {
  return (
    <div className="bg-surface border border-border-subtle rounded-2xl shadow-card p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
        {STAGES.map((stage) => {
          const active = props.activeStage === stage.id;
          const done = props.completed[stage.id];
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => props.onSelectStage(stage.id)}
              className={`px-3 py-2 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                active ? 'border-primary bg-primary-soft/70 ring-1 ring-primary' : 'border-border-subtle bg-elevated hover:border-border-strong'
              }`}
            >
              <span className={`h-6 w-6 rounded-full text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${done ? 'bg-success text-primary-fg' : active ? 'bg-primary text-primary-fg' : 'bg-muted text-text-secondary'}`}>
                {done ? <Check className="h-3.5 w-3.5" /> : <StageIcon id={stage.id} />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-text-primary truncate">{stage.title}</div>
                <div className="text-[10px] text-text-muted truncate">{stage.sub}</div>
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
        <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={props.onResetDraft} className="whitespace-nowrap">重置草稿</Button>
        <Button size="md" loading={props.autoBusy} icon={<Sparkles className="h-4 w-4" />} onClick={props.onOneClickAuto} className="whitespace-nowrap">
          一键全自动出成片（消耗 {props.costCount} 次）
        </Button>
      </div>
    </div>
  );
}
