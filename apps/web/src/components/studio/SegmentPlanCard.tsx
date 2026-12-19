// Editable visual segment card with duration, narration, visual prompt, and first/last frame selectors.
import type { VisualSegment } from '@yusan/shared';
import { Trash2 } from 'lucide-react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Badge } from '../ui/Badge';

const INPUT_CLASS =
  'w-full px-3 py-2 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

export interface SegmentPlanCardProps {
  seg: VisualSegment;
  isMulti: boolean;
  canDelete: boolean;
  durations: readonly number[];
  assets: readonly UploadedAssetView[];
  onPatch: (p: Partial<VisualSegment>) => void;
  onDelete: () => void;
}

function FrameBindingSelectors(props: {
  seg: VisualSegment;
  assets: readonly UploadedAssetView[];
  onPatch: (p: Partial<VisualSegment>) => void;
}) {
  if (props.assets.length === 0) return null;
  const firstAsset = props.assets.find((a) => a.id === props.seg.boundAssetId);
  const lastAsset = props.assets.find((a) => a.publicUrl === props.seg.endImageUrl);

  const selectFirst = (assetId: string) => {
    const picked = props.assets.find((a) => a.id === assetId);
    props.onPatch({
      boundAssetId: picked ? picked.id : null,
      selectedImageUrl: picked ? picked.publicUrl : null,
      referenceImageUrls: picked ? [picked.publicUrl] : undefined,
    });
  };

  return (
    <div className="grid sm:grid-cols-2 gap-2 pt-1 border-t border-border-subtle">
      <div className="flex items-center gap-2">
        {firstAsset && <img src={firstAsset.publicUrl} alt="首帧参考" className="h-8 w-8 rounded-lg object-contain bg-stage border border-border-subtle shrink-0" />}
        <label className="flex-1 min-w-0 space-y-0.5">
          <span className="text-[11px] text-text-muted block">首帧参考图</span>
          <select aria-label="首帧参考图" value={props.seg.boundAssetId ?? ''} onChange={(e) => selectFirst(e.target.value)} className="w-full h-8 px-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary">
            <option value="">自动分配参考图</option>
            {props.assets.map((a, idx) => (<option key={a.id} value={a.id}>#{idx + 1} {a.roleTag} · {a.fileName}</option>))}
          </select>
        </label>
      </div>
      <div className="flex items-center gap-2">
        {lastAsset && <img src={lastAsset.publicUrl} alt="尾帧衔接" className="h-8 w-8 rounded-lg object-contain bg-stage border border-border-subtle shrink-0" />}
        <label className="flex-1 min-w-0 space-y-0.5">
          <span className="text-[11px] text-text-muted block">尾帧衔接图（可选）</span>
          <select aria-label="尾帧衔接图" value={props.seg.endImageUrl ?? ''} onChange={(e) => props.onPatch({ endImageUrl: e.target.value || null })} className="w-full h-8 px-2 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary">
            <option value="">不指定尾帧</option>
            {props.assets.map((a, idx) => (<option key={a.id} value={a.publicUrl}>#{idx + 1} {a.roleTag} · {a.fileName}</option>))}
          </select>
        </label>
      </div>
    </div>
  );
}

export function SegmentPlanCard(props: SegmentPlanCardProps) {
  const { seg } = props;
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Badge tone="primary">{props.isMulti ? `第 ${seg.segmentIndex} 段` : '完整画面指令'}</Badge>
          <input value={seg.title} onChange={(e) => props.onPatch({ title: e.target.value })} className="h-8 px-2.5 rounded-lg bg-surface border border-border-subtle text-xs font-semibold text-text-primary min-w-0 flex-1 sm:flex-initial" />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <select aria-label="段落时长" value={seg.durationSec} onChange={(e) => props.onPatch({ durationSec: Number(e.target.value) })} className="h-8 px-2 rounded-lg bg-surface border border-border-subtle text-xs font-mono text-text-primary">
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
      <FrameBindingSelectors seg={seg} assets={props.assets} onPatch={props.onPatch} />
    </div>
  );
}
