// Unified 1-click publish deliverables panel for downloading MP4/cover and copying viral titles, hashtags, and hook.
import type { TrafficPack } from '@yusan/shared';
import { Copy, Download, Image as ImageIcon } from 'lucide-react';
import { useState } from 'react';
import { workflowApi } from '../../lib/api-endpoints';
import { copyTextToClipboard } from '../../lib/clipboard';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface PublishPackPanelProps {
  workflowId: string;
  title: string;
  hasVideo: boolean;
  hasCover: boolean;
  trafficPack: TrafficPack | null;
}

async function copySnippet(text: string, successMsg: string): Promise<void> {
  const ok = await copyTextToClipboard(text);
  if (ok) notifyToast('success', successMsg);
  else notifyToast('error', '当前环境无法自动复制，请手动选中复制');
}

function TrafficCopyRows({ pack }: { pack: TrafficPack }) {
  const titlesText = pack.viralTitles.slice(0, 3).join('\n');
  const tagsText = pack.cityHashtags.slice(0, 6).join(' ');
  const fullText = `${titlesText}\n${tagsText}\n置顶评论：${pack.pinnedCommentHook}`;

  return (
    <div className="space-y-2 pt-2 border-t border-border-subtle">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-text-secondary">配套引流文案</span>
        <Button variant="ghost" size="sm" icon={<Copy className="h-3 w-3 shrink-0" />} onClick={() => void copySnippet(fullText, '已复制全部发布文案')} className="whitespace-nowrap shrink-0">
          复制全部
        </Button>
      </div>
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-2">
          <ul className="space-y-0.5 text-text-primary flex-1 min-w-0">
            {pack.viralTitles.slice(0, 3).map((t, i) => (<li key={i} className="line-clamp-1">{i + 1}. {t}</li>))}
          </ul>
          <Button variant="ghost" size="sm" onClick={() => void copySnippet(titlesText, '已复制推荐标题')} className="whitespace-nowrap shrink-0">复制标题</Button>
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap gap-1 flex-1 min-w-0">
            {pack.cityHashtags.slice(0, 6).map((tag) => (<Badge key={tag} tone="neutral">{tag}</Badge>))}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void copySnippet(tagsText, '已复制话题标签')} className="whitespace-nowrap shrink-0">复制标签</Button>
        </div>
        {pack.pinnedCommentHook && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-text-secondary truncate flex-1">置顶评论：{pack.pinnedCommentHook}</span>
            <Button variant="ghost" size="sm" onClick={() => void copySnippet(pack.pinnedCommentHook, '已复制置顶评论')} className="whitespace-nowrap shrink-0">复制置顶</Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function PublishPackPanel(props: PublishPackPanelProps) {
  const [downloading, setDownloading] = useState<'video' | 'cover' | null>(null);

  const runDownload = async (kind: 'video' | 'cover') => {
    if (downloading) return;
    setDownloading(kind);
    try {
      if (kind === 'video') await workflowApi.downloadVideo(props.workflowId, props.title);
      else await workflowApi.downloadCover(props.workflowId, props.title);
      notifyToast('success', kind === 'video' ? '成片 MP4 已开始保存' : '高清封面图已开始保存');
    } catch (err) {
      notifyToast('error', resolveFriendlyErrorZh(err));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="p-3 rounded-xl bg-elevated border border-border-subtle space-y-2.5 text-xs">
      <div className="font-semibold text-text-primary">一键发布交付包</div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" disabled={!props.hasVideo} loading={downloading === 'video'} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void runDownload('video')}>
          下载无水印 MP4
        </Button>
        <Button variant="outline" size="sm" disabled={!props.hasCover} loading={downloading === 'cover'} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={() => void runDownload('cover')}>
          下载高清封面图
        </Button>
      </div>
      {props.trafficPack && <TrafficCopyRows pack={props.trafficPack} />}
    </div>
  );
}
