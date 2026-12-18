// Step 1 Copy-First editor allowing users to type/paste copy directly or AI generate/polish/rewrite (FREE).
import type { TrafficPack } from '@yusan/shared';
import { Copy, FileText, RefreshCw, Save, Wand2 } from 'lucide-react';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface CopyFirstPanelProps {
  copyText: string;
  copyHook: string;
  trafficPack: TrafficPack | null;
  hasWorkflow: boolean;
  copyDirty: boolean;
  busyMode: 'GENERATE' | 'POLISH' | 'REWRITE' | 'SAVE' | null;
  onChangeCopyText: (val: string) => void;
  onChangeCopyHook: (val: string) => void;
  onGenerateCopy: (mode: 'GENERATE' | 'POLISH' | 'REWRITE') => void;
  onSaveCopy: () => void;
  onUpdateTitle: (index: number, value: string) => void;
  onUpdatePinnedHook: (value: string) => void;
}

function TrafficPackBox(props: {
  pack: TrafficPack;
  onUpdateTitle: (index: number, value: string) => void;
  onUpdatePinnedHook: (value: string) => void;
}) {
  const copyAll = () => {
    const text = `${props.pack.viralTitles.join('\n')}\n${props.pack.cityHashtags.join(' ')}\n置顶评论：${props.pack.pinnedCommentHook}`;
    void navigator.clipboard?.writeText(text);
    notifyToast('success', '爆款标题与话题已复制');
  };

  return (
    <div className="p-3.5 rounded-2xl bg-primary-soft/45 border border-primary-border space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-primary">配套爆款标题与发布流量包（可直接修改）</span>
        <Button variant="ghost" size="sm" icon={<Copy className="h-3 w-3" />} onClick={copyAll}>复制文案</Button>
      </div>
      <div className="space-y-1.5">
        {props.pack.viralTitles.map((title, idx) => (
          <input key={idx} value={title} onChange={(e) => props.onUpdateTitle(idx, e.target.value)} className="w-full h-8 px-3 rounded-lg bg-surface border border-border-subtle text-xs text-text-primary" />
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {props.pack.cityHashtags.map((tag) => (<Badge key={tag} tone="neutral">{tag}</Badge>))}
      </div>
      <input value={props.pack.pinnedCommentHook} onChange={(e) => props.onUpdatePinnedHook(e.target.value)} placeholder="置顶评论引导语" className="w-full h-8 px-3 rounded-lg bg-surface border border-border-subtle text-xs text-text-secondary" />
    </div>
  );
}

export function CopyFirstPanel(props: CopyFirstPanelProps) {
  const hasCopy = props.copyText.trim().length > 0;
  return (
    <section className="space-y-3 pt-4 border-t border-border-subtle">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-text-primary">核心文案 / 口播脚本（先定文案，不碰分镜）</h3>
          <Badge tone="success">不扣视频次数</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" size="sm" loading={props.busyMode === 'GENERATE'} icon={<FileText className="h-3.5 w-3.5" />} onClick={() => props.onGenerateCopy('GENERATE')}>
            AI 生成完整文案（不扣次数）
          </Button>
          <Button variant="outline" size="sm" disabled={!hasCopy} loading={props.busyMode === 'POLISH'} icon={<Wand2 className="h-3.5 w-3.5" />} onClick={() => props.onGenerateCopy('POLISH')}>
            AI 润色当前文案
          </Button>
          <Button variant="outline" size="sm" disabled={!hasCopy} loading={props.busyMode === 'REWRITE'} icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => props.onGenerateCopy('REWRITE')}>
            换一版重写
          </Button>
          {props.hasWorkflow && props.copyDirty && hasCopy && (
            <Button variant="ghost" size="sm" loading={props.busyMode === 'SAVE'} icon={<Save className="h-3.5 w-3.5" />} onClick={props.onSaveCopy}>
              保存手改文案
            </Button>
          )}
        </div>
      </div>

      <textarea
        rows={5}
        value={props.copyText}
        onChange={(e) => props.onChangeCopyText(e.target.value)}
        placeholder="在这里直接输入或粘贴你的口播文案、产品卖点或视频创意；也可以留空直接点上方「AI 生成完整文案」由 AI 帮你写好..."
        className="w-full p-3.5 rounded-2xl bg-elevated border border-border-subtle text-xs leading-relaxed text-text-primary focus:outline-none focus:ring-2 focus:ring-ring"
      />

      {hasCopy && (
        <input
          value={props.copyHook}
          onChange={(e) => props.onChangeCopyHook(e.target.value)}
          placeholder="开场金句 / 核心钩子（选填，用于强化前几秒留人）"
          className="w-full h-9 px-3.5 rounded-xl bg-elevated border border-border-subtle text-xs text-text-secondary focus:outline-none focus:ring-2 focus:ring-ring"
        />
      )}

      {props.trafficPack && (
        <TrafficPackBox pack={props.trafficPack} onUpdateTitle={props.onUpdateTitle} onUpdatePinnedHook={props.onUpdatePinnedHook} />
      )}
    </section>
  );
}
