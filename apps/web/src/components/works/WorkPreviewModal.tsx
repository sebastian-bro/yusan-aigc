// Full-size unclipped video and poster preview modal with unified 1-click publish deliverables pack.
import type { WorkflowSummary } from '@yusan/shared';
import { useQuery } from '@tanstack/react-query';
import { Clapperboard, Film } from 'lucide-react';
import { workflowApi } from '../../lib/api-endpoints';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { PublishPackPanel } from './PublishPackPanel';

export interface WorkPreviewModalProps {
  work: WorkflowSummary | null;
  onClose: () => void;
  onRefine: (work: WorkflowSummary) => void;
}

function PreviewMediaStage({ work }: { work: WorkflowSummary }) {
  if (work.finalVideoUrl) {
    return (
      <video
        key={work.id}
        src={work.finalVideoUrl}
        poster={work.coverUrl ?? undefined}
        controls
        autoPlay
        playsInline
        className="w-full max-h-[60vh] object-contain bg-stage rounded-xl"
      />
    );
  }
  if (work.coverUrl) {
    return (
      <img
        src={work.coverUrl}
        alt={work.title}
        className="w-full max-h-[60vh] object-contain bg-stage rounded-xl"
      />
    );
  }
  return (
    <div className="w-full h-[240px] rounded-xl bg-stage flex flex-col items-center justify-center gap-2 text-stage-fg/75">
      <Film className="h-7 w-7 text-primary" />
      <span className="text-xs">成片尚未生成完成，请稍候查看</span>
    </div>
  );
}

export function WorkPreviewModal({ work, onClose, onRefine }: WorkPreviewModalProps) {
  const detailQuery = useQuery({
    queryKey: ['workflow-detail', work?.id],
    queryFn: () => workflowApi.get(work!.id),
    enabled: Boolean(work),
    retry: 1,
  });

  if (!work) return null;
  const modeTag = work.structureMode === 'MULTI_SEGMENT' ? '多段成片' : '单条成片';
  const footer = (
    <>
      <Button variant="secondary" size="sm" icon={<Clapperboard className="h-3.5 w-3.5" />} onClick={() => onRefine(work)}>去微调</Button>
      <Button variant="ghost" size="sm" onClick={onClose}>关闭</Button>
    </>
  );

  return (
    <Modal open={Boolean(work)} title={work.title} onClose={onClose} maxWidthClass="max-w-3xl" footer={footer}>
      <div className="space-y-3">
        <PreviewMediaStage work={work} />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge tone="neutral">{modeTag}</Badge>
          <Badge tone="info">{work.aspectRatio}</Badge>
          <Badge tone="neutral">{work.targetDurationSec}s</Badge>
          <Badge tone="primary">消耗 {work.videoCostCount} 次</Badge>
          <span className="text-text-muted ml-auto">{new Date(work.createdAt).toLocaleString('zh-CN')}</span>
        </div>
        <PublishPackPanel
          workflowId={work.id}
          title={work.title}
          hasVideo={Boolean(work.finalVideoUrl)}
          hasCover={Boolean(work.coverUrl)}
          trafficPack={detailQuery.data?.trafficPack ?? null}
        />
      </div>
    </Modal>
  );
}
