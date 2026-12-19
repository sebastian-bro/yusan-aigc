// Right panel rendering ONLY ANNOTATION_FIX quick-fix menu chips for Image or Video local refinement.
import type { AnnotationActionPreset, MenuItem } from '@yusan/shared';
import { Info, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { describeBoxLocationZh, type StageAnnotation } from './types';

export interface QuickFixChipPanelProps {
  mode: 'IMAGE' | 'VIDEO';
  fixItems: readonly MenuItem[];
  annotations: readonly StageAnnotation[];
  extraNote: string;
  submitting: boolean;
  onToggleChip: (annotationId: string, item: MenuItem) => void;
  onRemoveAnnotation: (annotationId: string) => void;
  onChangeNote: (note: string) => void;
  onSubmitRefine: () => void;
}

const DOT_SLOT_CLASS = ['bg-danger', 'bg-info', 'bg-warning', 'bg-success'] as const;

export function resolvePresetFromItem(item: MenuItem): AnnotationActionPreset {
  const raw = item.recommendedParams['preset'];
  if (
    raw === 'REMOVE_EXTRA_HAND' || raw === 'NATURAL_EXPRESSION' || raw === 'BOOST_STEAM' ||
    raw === 'REMOVE_GARBLED_TEXT' || raw === 'REAL_PHONE_LOOK' || raw === 'CLEAN_BACKGROUND'
  ) {
    return raw;
  }
  return 'CUSTOM';
}

function AnnotationCard(props: {
  mode: 'IMAGE' | 'VIDEO'; item: StageAnnotation; fixItems: readonly MenuItem[];
  displayNumber: number; onToggleChip: (chip: MenuItem) => void; onRemove: () => void;
}) {
  const dotClass = DOT_SLOT_CLASS[props.item.slotIndex % 4] ?? 'bg-primary';
  return (
    <div className="p-3.5 rounded-xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
          <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
          <span>标注 #{props.displayNumber} · {describeBoxLocationZh(props.item.box)}</span>
          {props.mode === 'VIDEO' && <span className="text-[11px] font-normal text-text-muted">{props.item.timestampSec.toFixed(1)}s</span>}
        </div>
        <button type="button" onClick={props.onRemove} aria-label={`删除标注 #${props.displayNumber}`} className="text-text-muted hover:text-danger cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {props.fixItems.map((chip) => (
          <Chip key={chip.id} selected={props.item.selectedChipIds.includes(chip.id)} onClick={() => props.onToggleChip(chip)}>{chip.label}</Chip>
        ))}
      </div>
    </div>
  );
}

export function QuickFixChipPanel(props: QuickFixChipPanelProps) {
  const ctaLabel = props.mode === 'IMAGE' ? '执行图片局部微调（不扣视频次数）' : '重修当前镜头并合成（消耗 1 次）';
  return (
    <aside className="bg-surface border border-border-subtle rounded-2xl shadow-card p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">{props.mode === 'IMAGE' ? '图片拉框局部改图（点选即改）' : '分镜拉框局部微调（点选即改）'}</h3>
        <Info className="h-4 w-4 text-text-muted shrink-0" />
      </div>
      {props.annotations.length === 0 ? (
        <div className="p-5 rounded-xl border border-dashed border-border-strong bg-elevated text-center space-y-1.5">
          <p className="text-xs font-medium text-text-primary">尚未拉出标注框</p>
          <p className="text-[11px] text-text-muted leading-relaxed">在画布区域拖拽拉出 #1 / #2 标注框，即可点选下方快捷微调芯片。</p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[280px] overflow-y-auto pr-1">
          {props.annotations.map((ann, idx) => (
            <AnnotationCard key={ann.id} mode={props.mode} item={ann} fixItems={props.fixItems} displayNumber={idx + 1} onToggleChip={(chip) => props.onToggleChip(ann.id, chip)} onRemove={() => props.onRemoveAnnotation(ann.id)} />
          ))}
        </div>
      )}
      <input type="text" value={props.extraNote} onChange={(e) => props.onChangeNote(e.target.value)} placeholder="补充一句话（选填，例如：把筷子动作改自然、增加热气）" className="w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
      <Button size="lg" loading={props.submitting} disabled={props.annotations.length === 0} icon={<Sparkles className="h-4 w-4" />} onClick={props.onSubmitRefine} className="w-full">{ctaLabel}</Button>
    </aside>
  );
}
