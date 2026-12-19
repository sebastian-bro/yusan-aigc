// Step 3 always-unlocked AI keyframe image generator & direct first/last frame binder.
import type { GeneratedImageOption, VideoStructureMode, VisualSegment } from '@yusan/shared';
import { Image as ImageIcon, Sparkles } from 'lucide-react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { KeyframeSegmentRow } from './KeyframeSegmentRow';

export interface KeyframeImagePanelProps {
  structureMode: VideoStructureMode;
  effectiveSegments: number;
  segments: readonly VisualSegment[];
  assets: readonly UploadedAssetView[];
  images: readonly GeneratedImageOption[];
  generating: boolean;
  selectingImageId: string | null;
  onGenerateImages: (segmentIndex?: number) => void;
  onUpdateSegmentImagePrompt: (segmentIndex: number, imagePrompt: string) => void;
  onSelectImage: (imageId: string) => void;
  onBindSegmentFrame: (segmentIndex: number, imageUrl: string | null, role: 'FIRST_FRAME' | 'LAST_FRAME', boundAssetId?: string | null) => void;
  onRefineImage: (img: GeneratedImageOption) => void;
}

function UpcomingSegmentsPreview(props: {
  structureMode: VideoStructureMode;
  effectiveSegments: number;
  assets: readonly UploadedAssetView[];
  generating: boolean;
  onGenerateImages: () => void;
  onBindFirstFrame: (asset: UploadedAssetView) => void;
}) {
  const modeHint = props.structureMode === 'MULTI_SEGMENT' ? `预计 ${props.effectiveSegments} 段串联画面` : '单条主画面';
  return (
    <div className="p-4 rounded-2xl bg-elevated border border-dashed border-border-strong space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-text-secondary">
          <Sparkles className="h-4 w-4 text-primary shrink-0" />
          <span>当前为「{modeHint}」：无需先跑步骤 2，可直接点击免费生成首帧定妆图，或选用实拍图锁定首帧。</span>
        </div>
        <Button variant="secondary" size="sm" loading={props.generating} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={props.onGenerateImages}>
          一键 AI 生成首帧图（不扣次数）
        </Button>
      </div>
      {props.assets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] text-text-muted">已备好实拍图，点选直接设为第 1 段首帧：</span>
          {props.assets.slice(0, 6).map((asset, idx) => (
            <button key={asset.id} type="button" onClick={() => props.onBindFirstFrame(asset)} className="inline-flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded-full bg-surface border border-border-subtle hover:border-primary text-[11px] text-text-primary cursor-pointer">
              <img src={asset.publicUrl} alt={asset.fileName} className="h-5 w-5 rounded-full object-cover" />
              <span>#{idx + 1} {asset.roleTag}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function KeyframeImagePanel(props: KeyframeImagePanelProps) {
  const isMulti = props.structureMode === 'MULTI_SEGMENT' || props.segments.length > 1;

  return (
    <section className="space-y-3 pt-4 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center justify-center">3</span>
          <h2 className="text-sm font-semibold text-text-primary">AI 首帧定妆图 / 首尾帧绑定 / 拉框改图</h2>
          <Badge tone="success">随时可用 · 不扣次数</Badge>
        </div>
        <Button variant="secondary" size="sm" loading={props.generating} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={() => props.onGenerateImages()}>
          {props.images.length > 0 ? '重新生成首帧定妆图' : 'AI 生成首帧定妆图（不扣次数）'}
        </Button>
      </div>
      {props.segments.length === 0 ? (
        <UpcomingSegmentsPreview
          structureMode={props.structureMode}
          effectiveSegments={props.effectiveSegments}
          assets={props.assets}
          generating={props.generating}
          onGenerateImages={() => props.onGenerateImages()}
          onBindFirstFrame={(asset) => props.onBindSegmentFrame(1, asset.publicUrl, 'FIRST_FRAME', asset.id)}
        />
      ) : (
        <div className="space-y-3">
          {props.segments.map((seg) => (
            <KeyframeSegmentRow
              key={seg.segmentIndex}
              seg={seg}
              isMulti={isMulti}
              assets={props.assets}
              candidates={props.images.filter((i) => i.segmentIndex === seg.segmentIndex)}
              generating={props.generating}
              selectingImageId={props.selectingImageId}
              onUpdateImagePrompt={(p) => props.onUpdateSegmentImagePrompt(seg.segmentIndex, p)}
              onRegenerate={() => props.onGenerateImages(seg.segmentIndex)}
              onSelectImage={props.onSelectImage}
              onBindFrame={(url, role, boundId) => props.onBindSegmentFrame(seg.segmentIndex, url, role, boundId)}
              onRefineImage={props.onRefineImage}
            />
          ))}
        </div>
      )}
    </section>
  );
}
