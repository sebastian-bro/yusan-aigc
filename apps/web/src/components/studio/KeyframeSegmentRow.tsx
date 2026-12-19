// Per-segment Step 4 keyframe row with editable imagePrompt, direct asset binding, and AI candidate cards.
import type { GeneratedImageOption, VisualSegment } from '@yusan/shared';
import { CheckCircle2, Crop, Flag, Sparkles } from 'lucide-react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Button } from '../ui/Button';

export interface KeyframeSegmentRowProps {
  seg: VisualSegment;
  isMulti: boolean;
  assets: readonly UploadedAssetView[];
  candidates: readonly GeneratedImageOption[];
  generating: boolean;
  selectingImageId: string | null;
  onUpdateImagePrompt: (prompt: string) => void;
  onRegenerate: () => void;
  onSelectImage: (imageId: string) => void;
  onBindFrame: (imageUrl: string | null, role: 'FIRST_FRAME' | 'LAST_FRAME', boundAssetId?: string | null) => void;
  onRefineImage: (img: GeneratedImageOption) => void;
}

function AssetQuickBindStrip(props: {
  seg: VisualSegment;
  assets: readonly UploadedAssetView[];
  onBindFrame: KeyframeSegmentRowProps['onBindFrame'];
}) {
  if (props.assets.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <span className="text-[11px] font-medium text-text-secondary">直接选用已传实拍图作首帧 / 尾帧：</span>
      <div className="flex flex-wrap gap-2">
        {props.assets.map((asset, idx) => {
          const isFirst = props.seg.selectedImageUrl
            ? props.seg.selectedImageUrl === asset.publicUrl
            : props.seg.boundAssetId === asset.id;
          const isLast = props.seg.endImageUrl === asset.publicUrl;
          return (
            <div key={asset.id} className={`flex items-center gap-1.5 p-1.5 rounded-xl border bg-surface ${isFirst || isLast ? 'border-primary' : 'border-border-subtle'}`}>
              <img src={asset.publicUrl} alt={asset.fileName} className="h-9 w-9 rounded-lg object-contain bg-stage shrink-0" />
              <div className="space-y-1">
                <div className="text-[10px] font-semibold text-text-primary max-w-[90px] truncate">#{idx + 1} {asset.roleTag}</div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => props.onBindFrame(isFirst ? null : asset.publicUrl, 'FIRST_FRAME', isFirst ? null : asset.id)} className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer ${isFirst ? 'bg-primary text-primary-fg' : 'bg-elevated text-text-secondary hover:bg-hover'}`}>
                    {isFirst ? '已作首帧' : '作首帧'}
                  </button>
                  <button type="button" onClick={() => props.onBindFrame(isLast ? null : asset.publicUrl, 'LAST_FRAME')} className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer ${isLast ? 'bg-primary text-primary-fg' : 'bg-elevated text-text-secondary hover:bg-hover'}`}>
                    {isLast ? '已作尾帧' : '作尾帧'}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ImageCandidateCard(props: {
  img: GeneratedImageOption;
  isEndFrame: boolean;
  selecting: boolean;
  onSelect: () => void;
  onSetEndFrame: () => void;
  onRefine: () => void;
}) {
  return (
    <div className={`rounded-xl overflow-hidden border transition-all bg-surface ${props.img.selected ? 'border-primary ring-2 ring-primary' : 'border-border-subtle hover:border-border-strong'}`}>
      <button type="button" onClick={props.onSelect} className="relative block w-full h-[200px] bg-stage overflow-hidden cursor-pointer">
        <img src={props.img.imageUrl} alt={`第${props.img.segmentIndex}段首帧图`} loading="lazy" className="w-full h-full object-contain" />
        {props.img.selected && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-primary text-primary-fg text-[10px] font-semibold inline-flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" />已选首帧
          </span>
        )}
        {props.isEndFrame && (
          <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-stage/85 text-stage-fg text-[10px] font-semibold inline-flex items-center gap-1">
            <Flag className="h-3 w-3 text-primary" />已设尾帧
          </span>
        )}
      </button>
      <div className="p-2 space-y-1.5">
        <div className="flex items-center gap-1">
          <Button variant={props.img.selected ? 'primary' : 'outline'} size="sm" loading={props.selecting} onClick={props.onSelect} className="flex-1">
            {props.img.selected ? '已定妆' : '选为首帧'}
          </Button>
          <Button variant={props.isEndFrame ? 'secondary' : 'outline'} size="sm" onClick={props.onSetEndFrame}>
            {props.isEndFrame ? '撤尾帧' : '设尾帧'}
          </Button>
        </div>
        <Button variant="ghost" size="sm" icon={<Crop className="h-3.5 w-3.5" />} onClick={props.onRefine} className="w-full">拉框改图</Button>
      </div>
    </div>
  );
}

export function KeyframeSegmentRow(props: KeyframeSegmentRowProps) {
  const heading = props.isMulti ? `第 ${props.seg.segmentIndex} 段 · ${props.seg.title}` : `单条主画面 · ${props.seg.title}`;
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">{heading}</span>
        <Button variant="outline" size="sm" loading={props.generating} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={props.onRegenerate}>
          {props.candidates.length > 0 ? '重出本段首帧' : '生成本段首帧'}
        </Button>
      </div>
      <input
        value={props.seg.imagePrompt}
        onChange={(e) => props.onUpdateImagePrompt(e.target.value)}
        placeholder="本段首帧生图提示词（可直接修改后再点「生成本段首帧」）"
        className="w-full h-8 px-3 rounded-lg bg-surface border border-border-subtle text-xs text-text-secondary focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <AssetQuickBindStrip seg={props.seg} assets={props.assets} onBindFrame={props.onBindFrame} />
      {props.candidates.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {props.candidates.map((img) => {
            const isEnd = props.seg.endImageUrl === img.imageUrl;
            return (
              <ImageCandidateCard key={img.id} img={img} isEndFrame={isEnd} selecting={props.selectingImageId === img.id} onSelect={() => props.onSelectImage(img.id)} onSetEndFrame={() => props.onBindFrame(isEnd ? null : img.imageUrl, 'LAST_FRAME')} onRefine={() => props.onRefineImage(img)} />
            );
          })}
        </div>
      )}
    </div>
  );
}
