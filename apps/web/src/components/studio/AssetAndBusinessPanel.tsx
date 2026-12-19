// Multi-image local upload + URL link import, VLM role tags, 3-field business form, and scoped menu chips.
import type { MenuGroup, VideoTemplate } from '@yusan/shared';
import { ImagePlus, Layers, Link2, Trash2, Wand2 } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { UploadedAssetView } from '../../lib/api-types';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { ImageUrlImportBox } from './ImageUrlImportBox';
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
  importingUrls: boolean;
  rescueEnabled: boolean;
  business: BusinessInputForm;
  onToggleRescue: (enabled: boolean) => void;
  onFilesSelected: (files: File[]) => void;
  onImportUrls: (urls: string[], roleTag: string) => Promise<boolean>;
  onApplyMultiImagePlan: () => void;
  onChangeRoleTag: (assetId: string, roleTag: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onChangeBusiness: (patch: Partial<BusinessInputForm>) => void;
  onToggleChip: (group: MenuGroup, itemId: string) => void;
}

const INPUT_CLASS =
  'w-full h-9 px-3 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function AssetThumb({ asset, index, onTag, onRemove }: { asset: UploadedAssetView; index: number; onTag: (t: string) => void; onRemove: () => void }) {
  return (
    <div className="relative aspect-square rounded-2xl overflow-hidden border border-border-subtle bg-stage">
      <img src={asset.publicUrl} alt={asset.fileName} className="w-full h-full object-contain" />
      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-stage/80 text-stage-fg text-[10px] font-bold">#{index + 1}</span>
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
      <span className="text-[10px] text-text-muted">最多 8 张 · 拖拽多选</span>
    </button>
  );
}

function BusinessInfoStrip({ template, business, onChange }: { template: VideoTemplate; business: BusinessInputForm; onChange: (patch: Partial<BusinessInputForm>) => void }) {
  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-border-subtle grid sm:grid-cols-3 gap-2.5">
      <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">店名 / 品牌名</span><input value={business.businessName} onChange={(e) => onChange({ businessName: e.target.value })} placeholder={template.defaultBusinessNamePlaceholder || '例如：老灶火锅·春熙路店'} className={INPUT_CLASS} /></label>
      <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">主打卖点 / 产品</span><input value={business.productHighlights} onChange={(e) => onChange({ productHighlights: e.target.value })} placeholder={template.defaultProductPlaceholder || '鲜切毛肚、现炒锅底'} className={INPUT_CLASS} /></label>
      <label className="block space-y-1"><span className="text-[11px] font-medium text-text-secondary">结尾引流钩子</span><input value={business.promoHook} onChange={(e) => onChange({ promoHook: e.target.value })} placeholder={template.defaultHookPlaceholder || '左下角 9.9 限时团购'} className={INPUT_CLASS} /></label>
    </div>
  );
}

export function AssetAndBusinessPanel(props: AssetAndBusinessPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlBoxOpen, setUrlBoxOpen] = useState(false);
  const remainingSlots = Math.max(0, 8 - props.assets.length);

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) props.onFilesSelected(files);
    e.target.value = '';
  };

  return (
    <section className="space-y-4 pt-2 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-text-primary">实拍参考图（本地上传或链接导入，最多 8 张）与业务信息</span>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" size="sm" icon={<Link2 className="h-3.5 w-3.5 text-primary" />} onClick={() => setUrlBoxOpen((v) => !v)}>粘贴多图链接导入</Button>
          <Switch checked={props.rescueEnabled} onChange={props.onToggleRescue} label="废片提亮去杂物" />
        </div>
      </div>
      {urlBoxOpen && <ImageUrlImportBox roleTags={VLM_ROLE_TAGS} importing={props.importingUrls} remainingSlots={remainingSlots} onImport={props.onImportUrls} onClose={() => setUrlBoxOpen(false)} />}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
        {props.assets.map((asset, idx) => (
          <AssetThumb key={asset.id} asset={asset} index={idx} onTag={(t) => props.onChangeRoleTag(asset.id, t)} onRemove={() => props.onRemoveAsset(asset.id)} />
        ))}
        {remainingSlots > 0 && <UploadDropzoneTile uploading={props.uploading} onClick={() => inputRef.current?.click()} onDropFiles={props.onFilesSelected} />}
      </div>
      {props.assets.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-primary-soft/55 border border-primary-border text-xs">
          <span className="font-medium text-primary">已备好 {props.assets.length} 张参考图，可按顺序逐张绑定为串联分镜</span>
          <Button variant="secondary" size="sm" icon={<Layers className="h-3.5 w-3.5" />} onClick={props.onApplyMultiImagePlan}>
            已备好 {props.assets.length} 张图 · 一键按多图顺序生成 {Math.min(8, props.assets.length)} 段串联分镜
          </Button>
        </div>
      )}
      <input ref={inputRef} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={handleFileInput} className="hidden" />
      <BusinessInfoStrip template={props.template} business={props.business} onChange={props.onChangeBusiness} />
      <MenuChipSelector groups={props.groups} templateSlug={props.template.slug} selectedIds={props.selectedMenuIds} onToggle={props.onToggleChip} />
    </section>
  );
}
