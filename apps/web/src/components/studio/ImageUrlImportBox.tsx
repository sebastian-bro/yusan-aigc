// Multi-image HTTP(S) URL link import drawer-box for Step 1 reference media ingestion.
import { Link2, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/Button';
import { parseImageUrlList } from './studio-helpers';

export interface ImageUrlImportBoxProps {
  roleTags: readonly string[];
  importing: boolean;
  remainingSlots: number;
  onImport: (urls: string[], roleTag: string) => Promise<boolean>;
  onClose: () => void;
}

export function ImageUrlImportBox(props: ImageUrlImportBoxProps) {
  const [raw, setRaw] = useState('');
  const [roleTag, setRoleTag] = useState(props.roleTags[0] ?? '招牌产品');
  const parsed = parseImageUrlList(raw);
  const maxBatch = Math.min(8, Math.max(1, props.remainingSlots));
  const cappedValid = parsed.valid.slice(0, maxBatch);

  const handleSubmit = async () => {
    if (cappedValid.length === 0 || props.importing) return;
    const ok = await props.onImport(cappedValid, roleTag);
    if (ok) {
      setRaw('');
      props.onClose();
    }
  };

  return (
    <div className="p-3.5 rounded-2xl bg-elevated border border-primary-border space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Link2 className="h-3.5 w-3.5 text-primary" />
          <span>粘贴多图链接导入（支持 1~8 条 http/https 图片直链）</span>
        </span>
        <button type="button" onClick={props.onClose} aria-label="关闭链接导入" className="text-text-muted hover:text-text-primary cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <textarea
        rows={3}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder="每行粘贴 1 条图片 URL（或用逗号分隔），导入后自动下载并转存至自有媒体库..."
        className="w-full p-2.5 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
          <select aria-label="导入图片默认角色标签" value={roleTag} onChange={(e) => setRoleTag(e.target.value)} className="h-8 px-2.5 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary">
            {props.roleTags.map((tag) => (<option key={tag} value={tag}>{tag}</option>))}
          </select>
          <span>已识别 {cappedValid.length} 条有效链接{parsed.invalid.length > 0 ? `（忽略 ${parsed.invalid.length} 条无效格式）` : ''}</span>
        </div>
        <Button size="sm" loading={props.importing} disabled={cappedValid.length === 0 || props.remainingSlots <= 0} onClick={() => void handleSubmit()}>
          导入多图链接
        </Button>
      </div>
    </div>
  );
}
