// Optional reference photo upload, VLM role tags, 3-field inline business form, and scoped menu chips.
import type { MenuGroup, VideoTemplate } from '@yusan/shared';
import { ImagePlus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { MenuChipSelector } from './MenuChipSelector';

export const VLM_ROLE_TAGS = ['招牌产品', '门店门头', '生产车间', '人物出镜', '原料细节', '环境实景'] as const;

export interface BusinessInputForm {
  businessName: string;
  productHighlights: string;
  promoHook: string;
}

export interface AssetAndBusinessPanelProps {
  template: VideoTemplate;
  groups: readonly MenuGroup[];
  selectedMenuIds: readonly string[];
  assets: readonly UploadedAssetView[];
  uploading: boolean;
  loadingDemo: boolean;
  rescueEnabled: boolean;
  business: BusinessInputForm;
  onToggleRescue: (enabled: boolean) => void;
  onFilesSelected: (files: File[]) => void;
  onLoadDemoPack: () => void;
  onChangeRoleTag: (assetId: string, roleTag: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onChangeBusiness: (patch: Partial<BusinessInputForm>) => void;
  onToggleChip: (group: MenuGroup, itemId: string) => void;
}

const INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function AssetThumb({ asset, onTag, onRemove }: { asset: UploadedAssetView; onTag: (t: string) => void; onRemove: () => void }) {
  return (
    <div className="relative aspect-square rounded-2xl overflow-hidden border border-border-subtle bg-muted">
      <img src={asset.publicUrl} alt={asset.fileName} className="w-full h-full object-cover" />
      <button type="button" onClick={onRemove} aria-label={`移除 ${asset.fileName}`} className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-stage/75 text-stage-fg flex items-center justify-center cursor-pointer">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      <div className="absolute inset-x-1.5 bottom-1.5">
        <select aria-label="AI 识图角色标签" value={asset.roleTag} onChange={(e) => onTag(e.target.value)} className="w-full h-6 px-2 rounded-full bg-stage/80 text-stage-fg text-[11px] font-medium text-center focus:outline-none cursor-pointer">
          {VLM_ROLE_TAGS.map((tag) => (<option key={tag} value={tag} className="bg-surface text-text-primary">{tag}</option>))}
        </select>
      </div>
    </div>
  );
}

function UploadDropzoneTile({ uploading, onClick, onDropFiles }: { uploading: boolean; onClick: () => void; onDropFiles: (files: File[]) => void }) {
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (dropped.length > 0) onDropFiles(dropped);
  };

  return (
    <button
      type="button"
      disabled={uploading}
      onClick={onClick}
      onDragOver={(e) => { e.preventDefault(); if (!dragActive) setDragActive(true); }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
      className={`aspect-square rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
        dragActive ? 'border-primary bg-primary-soft/50 ring-2 ring-ring' : 'border-border-strong bg-elevated hover:border-primary hover:bg-primary-soft/30'
      }`}
    >
      {uploading ? <Wand2 className="h-5 w-5 text-primary animate-pulse" /> : <ImagePlus className="h-5 w-5 text-primary" />}
      <span className="text-xs font-semibold text-text-primary">{uploading ? '上传中' : dragActive ? '松手上传' : '+ 传参考图'}</span>
      <span className="text-[10px] text-text-muted">可选 · 拖拽点击</span>
    </button>
  );
}

export function AssetAndBusinessPanel(props: AssetAndBusinessPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) props.onFilesSelected(files);
    e.target.value = '';
  };

  return (
    <section className="space-y-4 pt-2 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">实拍参考图（可选）与业务核心信息</span>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" size="sm" loading={props.loadingDemo} icon={<Sparkles className="h-3.5 w-3.5 text-primary" />} onClick={props.onLoadDemoPack}>填入配套示例图</Button>
          <Switch checked={props.rescueEnabled} onChange={props.onToggleRescue} label="废片提亮去杂物" />
        </div>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        {props.assets.map((asset) => (
          <AssetThumb key={asset.id} asset={asset} onTag={(t) => props.onChangeRoleTag(asset.id, t)} onRemove={() => props.onRemoveAsset(asset.id)} />
        ))}
        <UploadDropzoneTile uploading={props.uploading} onClick={() => inputRef.current?.click()} onDropFiles={props.onFilesSelected} />
      </div>
      <input ref={inputRef} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={handleFileInput} className="hidden" />
      <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle grid sm:grid-cols-3 gap-2.5">
        <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">店名 / 品牌名</span><input value={props.business.businessName} onChange={(e) => props.onChangeBusiness({ businessName: e.target.value })} placeholder={props.template.defaultBusinessNamePlaceholder || '例如：老灶火锅·春熙路店'} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">主打卖点 / 产品</span><input value={props.business.productHighlights} onChange={(e) => props.onChangeBusiness({ productHighlights: e.target.value })} placeholder={props.template.defaultProductPlaceholder || '鲜切毛肚、现炒锅底'} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">结尾引流钩子</span><input value={props.business.promoHook} onChange={(e) => props.onChangeBusiness({ promoHook: e.target.value })} placeholder={props.template.defaultHookPlaceholder || '左下角 9.9 限时团购'} className={INPUT_CLASS} /></label>
      </div>
      <MenuChipSelector groups={props.groups} templateSlug={props.template.slug} selectedIds={props.selectedMenuIds} onToggle={props.onToggleChip} />
    </section>
  );
}
