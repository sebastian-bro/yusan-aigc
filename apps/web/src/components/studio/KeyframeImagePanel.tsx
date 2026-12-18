// Step 3 optional AI keyframe image generator supporting both SINGLE_CLIP and MULTI_SEGMENT workflows.
import type { GeneratedImageOption, VideoStructureMode, VisualSegment } from '@yusan/shared';
import { CheckCircle2, Crop, Image as ImageIcon, Sparkles } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface KeyframeImagePanelProps {
  workflowId: string | null;
  structureMode: VideoStructureMode;
  segments: readonly VisualSegment[];
  images: readonly GeneratedImageOption[];
  generating: boolean;
  selectingImageId: string | null;
  onGenerateImages: (segmentIndex?: number) => void;
  onSelectImage: (imageId: string) => void;
  onRefineImage: (img: GeneratedImageOption) => void;
}

function ImageCandidateCard(props: {
  img: GeneratedImageOption; selecting: boolean; onSelect: () => void; onRefine: () => void;
}) {
  return (
    <div className={`rounded-xl overflow-hidden border transition-all bg-surface ${props.img.selected ? 'border-primary ring-2 ring-primary' : 'border-border-subtle hover:border-border-strong'}`}>
      <button type="button" onClick={props.onSelect} className="relative block w-full aspect-[9/16] bg-muted overflow-hidden cursor-pointer">
        <img src={props.img.imageUrl} alt={`第${props.img.segmentIndex}段首帧图`} loading="lazy" className="w-full h-full object-cover" />
        {props.img.selected && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-primary text-primary-fg text-[10px] font-semibold inline-flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" />已选首帧
          </span>
        )}
      </button>
      <div className="p-2 flex items-center justify-between gap-1.5">
        <Button variant={props.img.selected ? 'primary' : 'outline'} size="sm" loading={props.selecting} onClick={props.onSelect} className="flex-1">
          {props.img.selected ? '已定妆' : '选为首帧'}
        </Button>
        <Button variant="ghost" size="sm" icon={<Crop className="h-3.5 w-3.5" />} onClick={props.onRefine}>拉框改图</Button>
      </div>
    </div>
  );
}

function SegmentImageGroupRow(props: {
  seg: VisualSegment; isMulti: boolean; candidates: readonly GeneratedImageOption[]; generating: boolean;
  selectingImageId: string | null; onRegenerate: () => void;
  onSelectImage: (id: string) => void; onRefineImage: (img: GeneratedImageOption) => void;
}) {
  const heading = props.isMulti ? `第 ${props.seg.segmentIndex} 段 · ${props.seg.title}` : `单条主画面 · ${props.seg.title}`;
  return (
    <div className="p-3 rounded-2xl bg-elevated border border-border-subtle space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">{heading}</span>
        <Button variant="ghost" size="sm" loading={props.generating} onClick={props.onRegenerate}>重出候选图</Button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {props.candidates.map((img) => (
          <ImageCandidateCard key={img.id} img={img} selecting={props.selectingImageId === img.id} onSelect={() => props.onSelectImage(img.id)} onRefine={() => props.onRefineImage(img)} />
        ))}
      </div>
    </div>
  );
}

export function KeyframeImagePanel(props: KeyframeImagePanelProps) {
  const canGenerate = Boolean(props.workflowId) && props.segments.length > 0;
  const isMulti = props.structureMode === 'MULTI_SEGMENT' || props.segments.length > 1;

  return (
    <section className="space-y-3 pt-4 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">3</span>
          <h2 className="text-sm font-semibold text-text-primary">AI 首帧定妆图 / 拉框改图</h2>
          <Badge tone="success">完全可选 · 不扣次数</Badge>
        </div>
        <Button variant="secondary" size="sm" disabled={!canGenerate} loading={props.generating} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={() => props.onGenerateImages()}>
          {props.images.length > 0 ? '重新生成首帧定妆图' : '生成首帧定妆图（不扣次数）'}
        </Button>
      </div>
      {!canGenerate ? (
        <p className="text-xs text-text-muted px-3.5 py-3 rounded-xl bg-elevated border border-border-subtle">
          已有满意实拍图可直接跳过本步，直奔下方生成视频；如需先锁定构图，请在步骤 2 润色画面后生成首帧定妆图。
        </p>
      ) : props.images.length === 0 ? (
        <div className="p-4 rounded-2xl bg-elevated border border-dashed border-border-strong text-xs text-text-muted flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary shrink-0" />
          <span>已有满意实拍图可直接跳过，直奔下方生成视频；也可先免费出首帧定妆图并拉框微调满意再合成。</span>
        </div>
      ) : (
        <div className="space-y-3">
          {props.segments.map((seg) => (
            <SegmentImageGroupRow key={seg.segmentIndex} seg={seg} isMulti={isMulti} candidates={props.images.filter((i) => i.segmentIndex === seg.segmentIndex)} generating={props.generating} selectingImageId={props.selectingImageId} onRegenerate={() => props.onGenerateImages(seg.segmentIndex)} onSelectImage={props.onSelectImage} onRefineImage={props.onRefineImage} />
          ))}
        </div>
      )}
    </section>
  );
}
