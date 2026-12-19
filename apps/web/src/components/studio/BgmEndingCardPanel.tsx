// Compact Step 4 panel for optional custom BGM upload (auto-ducked) and ending promotional card overlay.
import { Music, Sparkles, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { assetApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';

export interface BgmEndingCardPanelProps {
  bgmUrl: string | null;
  bgmFileName: string | null;
  enableEndingCard: boolean;
  endingCardText: string;
  onChangeBgm: (url: string | null, fileName: string | null) => void;
  onToggleEndingCard: (enabled: boolean) => void;
  onChangeEndingCardText: (text: string) => void;
}

function BgmUploadHeader(props: {
  bgmUrl: string | null;
  bgmFileName: string | null;
  uploading: boolean;
  onFile: (file: File) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
        <Music className="h-3.5 w-3.5 text-primary" />
        <span>背景乐 BGM 与片尾福利卡</span>
        <span className="text-[11px] font-normal text-text-muted">（人声口播时自动闪避压低背景乐）</span>
      </div>
      <div className="flex items-center gap-2">
        <input ref={inputRef} type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onFile(f); e.target.value = ''; }} />
        {props.bgmUrl ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary-soft text-primary text-[11px] font-medium max-w-[200px]">
            <span className="truncate">{props.bgmFileName || '自定义 BGM'}</span>
            <button type="button" aria-label="清除背景音乐" onClick={props.onClear} className="hover:text-danger cursor-pointer shrink-0"><X className="h-3 w-3" /></button>
          </span>
        ) : (
          <Button variant="outline" size="sm" loading={props.uploading} icon={<Upload className="h-3.5 w-3.5" />} onClick={() => inputRef.current?.click()}>上传本地 BGM（MP3/WAV）</Button>
        )}
      </div>
    </div>
  );
}

export function BgmEndingCardPanel(props: BgmEndingCardPanelProps) {
  const [uploading, setUploading] = useState(false);

  const handleUploadBgm = async (file: File) => {
    setUploading(true);
    try {
      const asset = await assetApi.upload(file, 'BGM');
      props.onChangeBgm(asset.publicUrl, asset.fileName);
      notifyToast('success', '背景音乐已上传，合成时将自动闪避压低音量');
    } catch (err) {
      notifyToast('error', resolveFriendlyErrorZh(err));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="p-3.5 rounded-2xl bg-elevated/70 border border-border-subtle space-y-3">
      <BgmUploadHeader bgmUrl={props.bgmUrl} bgmFileName={props.bgmFileName} uploading={uploading} onFile={(f) => void handleUploadBgm(f)} onClear={() => props.onChangeBgm(null, null)} />
      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border-subtle">
        <Switch checked={props.enableEndingCard} onChange={props.onToggleEndingCard} label="片尾叠加引流福利卡" />
        {props.enableEndingCard && (
          <div className="flex-1 min-w-[200px] relative">
            <Sparkles className="h-3.5 w-3.5 text-primary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input value={props.endingCardText} onChange={(e) => props.onChangeEndingCardText(e.target.value)} maxLength={80} placeholder="输入片尾引流福利文案（默认同步你的门店优惠钩子）" className="w-full h-8 pl-8 pr-3 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
        )}
      </div>
    </div>
  );
}
