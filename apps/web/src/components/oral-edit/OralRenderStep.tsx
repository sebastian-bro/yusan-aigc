// Step 4 programmatic MP4 render trigger, live polling progress, downloads, and history list.
import type { OralEditPreset, OralEditProject, OralEditStyle, OralLayoutMode } from '@yusan/shared';
import {
  CheckCircle2,
  Clapperboard,
  Download,
  Image as ImageIcon,
  Loader2,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { oralEditApi } from '../../lib/api-oral-edit';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmModal } from '../ui/ConfirmModal';
import { ORAL_LAYOUT_LABELS, ORAL_STYLE_LABELS, formatSecLabel } from './oral-helpers';

export interface OralRenderStepProps {
  project: OralEditProject;
  preset: OralEditPreset | null;
  projects: readonly OralEditProject[];
  visualStyle: OralEditStyle;
  layoutMode: OralLayoutMode;
  cutSilence: boolean;
  enableSubtitle: boolean;
  overlayCount: number;
  rendering: boolean;
  cancelling: boolean;
  deleting: boolean;
  onRender: () => void;
  onCancel: () => void;
  onSelectProject: (proj: OralEditProject) => void;
  onDeleteProject: (id: string, onDone: () => void) => void;
}

function RenderProgressBox({ project, cancelling, onCancel }: { project: OralEditProject; cancelling: boolean; onCancel: () => void }) {
  return (
    <div className="p-4 rounded-2xl bg-elevated border border-border-subtle space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-primary">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在执行气口剪切、矢量代码图解与字幕合成...</span>
        </span>
        <span className="text-sm font-bold font-mono text-text-primary">{project.progress}%</span>
      </div>
      <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
        <div className="h-full bg-primary transition-all duration-300" style={{ width: `${Math.max(8, project.progress)}%` }} />
      </div>
      <Button variant="danger" size="sm" loading={cancelling} icon={<XCircle className="h-3.5 w-3.5" />} onClick={onCancel}>
        取消渲染（冻结额度立即退还）
      </Button>
    </div>
  );
}

function CompletedDownloadBox({ project }: { project: OralEditProject }) {
  const [busy, setBusy] = useState<'video' | 'cover' | null>(null);
  const run = async (kind: 'video' | 'cover') => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'video') await oralEditApi.downloadVideo(project.id, project.title);
      else await oralEditApi.downloadCover(project.id, project.title);
      notifyToast('success', kind === 'video' ? '口播成片 MP4 已开始保存' : '封面图已开始保存');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  return (
    <div className="p-4 rounded-2xl bg-success-bg/60 border border-success/40 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-success">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>口播高清成片已渲染完毕（{formatSecLabel(project.trimmedDurationSec)} · {project.aspectRatio}），可在右侧直接播放</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={busy === 'video'} icon={<Download className="h-3.5 w-3.5" />} onClick={() => void run('video')}>
          下载无水印 MP4
        </Button>
        {project.coverUrl && (
          <Button variant="outline" size="sm" loading={busy === 'cover'} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={() => void run('cover')}>
            下载高清封面图
          </Button>
        )}
      </div>
    </div>
  );
}

function OralProjectHistoryList({
  projects,
  onSelect,
  onDelete,
}: {
  projects: readonly OralEditProject[];
  onSelect: (p: OralEditProject) => void;
  onDelete: (p: OralEditProject) => void;
}) {
  if (projects.length === 0) return null;
  return (
    <div className="space-y-2 pt-2 border-t border-border-subtle">
      <div className="text-xs font-semibold text-text-secondary">我的历史口播成片与草稿（{projects.length}）</div>
      <div className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-elevated overflow-hidden">
        {projects.map((item) => (
          <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <button type="button" onClick={() => onSelect(item)} className="min-w-0 text-left flex-1 cursor-pointer hover:text-primary">
              <div className="font-semibold text-text-primary truncate">{item.title}</div>
              <div className="text-[11px] text-text-muted mt-0.5">{formatSecLabel(item.trimmedDurationSec)} · {item.aspectRatio} · {new Date(item.updatedAt).toLocaleDateString('zh-CN')}</div>
            </button>
            <Badge tone={item.status === 'COMPLETED' ? 'success' : item.status === 'PROCESSING' || item.status === 'QUEUED' ? 'warning' : item.status === 'FAILED' ? 'danger' : 'neutral'}>
              {item.status === 'COMPLETED' ? '已完成' : item.status === 'PROCESSING' || item.status === 'QUEUED' ? `${item.progress}%` : item.status === 'FAILED' ? '失败' : '草稿'}
            </Badge>
            <Button variant="ghost" size="sm" aria-label={`删除口播项目 ${item.title}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={() => onDelete(item)} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OralRenderStep(props: OralRenderStepProps) {
  const { project } = props;
  const [deleteTarget, setDeleteTarget] = useState<OralEditProject | null>(null);
  const cost = props.preset?.costCount ?? project.costCount ?? 1;
  const isRunning = project.status === 'QUEUED' || project.status === 'PROCESSING';
  const isCompleted = project.status === 'COMPLETED' && Boolean(project.finalVideoUrl);

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl bg-elevated border border-border-subtle space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-text-primary">渲染配置确认</div>
            <p className="text-xs text-text-muted">
              {ORAL_STYLE_LABELS[props.visualStyle]} · {ORAL_LAYOUT_LABELS[props.layoutMode]} · {props.overlayCount} 张代码/图解插卡 · {props.cutSilence ? `剪气口（省 ${project.silenceRemovedSec.toFixed(1)}s）` : '保留原片节奏'} · {props.enableSubtitle ? '同步字幕' : '无字幕'}
            </p>
          </div>
          <Badge tone={cost === 0 ? 'success' : 'primary'}>{cost === 0 ? '当前预设免费' : `消耗 ${cost} 次口播剪辑额度`}</Badge>
        </div>
        <Button size="lg" disabled={isRunning} loading={props.rendering} icon={<Clapperboard className="h-4 w-4" />} onClick={props.onRender} className="w-full">
          {isRunning ? '正在渲染成片...' : isCompleted ? `重新渲染高清 MP4（${cost === 0 ? '免费' : `消耗 ${cost} 次口播`}）` : `开始程序化渲染高清 MP4（${cost === 0 ? '免费' : `消耗 ${cost} 次口播`}）`}
        </Button>
      </div>
      {isRunning && <RenderProgressBox project={project} cancelling={props.cancelling} onCancel={props.onCancel} />}
      {isCompleted && <CompletedDownloadBox project={project} />}
      {project.status === 'FAILED' && project.errorMsg && (
        <div className="p-3.5 rounded-xl bg-danger-bg border border-danger/30 text-xs text-danger">渲染失败（已自动退还冻结额度）：{project.errorMsg}</div>
      )}
      <OralProjectHistoryList projects={props.projects} onSelect={props.onSelectProject} onDelete={setDeleteTarget} />
      <ConfirmModal open={Boolean(deleteTarget)} title="确认删除口播项目" description="删除后原片、代码图解脚本及渲染成片将一并清除，无法恢复。" highlightLabel={deleteTarget?.title} confirmText="确认删除" busy={props.deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => deleteTarget ? props.onDeleteProject(deleteTarget.id, () => setDeleteTarget(null)) : undefined} />
    </div>
  );
}
