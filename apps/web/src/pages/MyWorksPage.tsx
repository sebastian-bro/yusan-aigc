// My Works gallery defaulting to compact grid with URL-synced filters, Refine modal, and double-confirm delete.
import type { WorkflowSummary } from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Film, Grid2X2, LayoutGrid, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { MediaRefineModal } from '../components/storyboard/MediaRefineModal';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { EmptyState } from '../components/ui/EmptyState';
import { WorkCard } from '../components/works/WorkCard';
import { WorkPreviewModal } from '../components/works/WorkPreviewModal';
import { createIdempotencyKey } from '../lib/api-client';
import { authApi, workflowApi } from '../lib/api-endpoints';
import { copyTextToClipboard } from '../lib/clipboard';
import type { StudioPrefillDraft } from '../lib/api-types';
import { resolveFriendlyErrorZh } from '../lib/error-mapper';
import type { WorkFilter } from '../lib/url-nav';
import { useAuthStore } from '../stores/auth.store';
import { notifyToast } from '../stores/toast.store';

const DENSE_STORAGE_KEY = 'yusan_works_dense';

export interface MyWorksPageProps {
  filter: WorkFilter;
  onChangeFilter: (filter: WorkFilter) => void;
  onGoCreate: (prefill?: StudioPrefillDraft) => void;
}

const FILTER_LABELS: readonly { id: WorkFilter; label: string }[] = [
  { id: 'ALL', label: '全部作品' },
  { id: 'UNSEEN', label: '未看 NEW' },
  { id: 'PROCESSING', label: '生成中' },
  { id: 'STARRED', label: '已精选' },
];

function readInitialDense(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(DENSE_STORAGE_KEY) !== '0';
}

function filterWorks(items: readonly WorkflowSummary[], filter: WorkFilter): WorkflowSummary[] {
  if (filter === 'UNSEEN') return items.filter((w) => w.unseen);
  if (filter === 'PROCESSING') return items.filter((w) => w.status === 'QUEUED' || w.status === 'PROCESSING');
  if (filter === 'STARRED') return items.filter((w) => w.starred);
  return [...items];
}

async function copyWorkTrafficText(item: WorkflowSummary): Promise<void> {
  try {
    const detail = await workflowApi.get(item.id);
    const pack = detail.trafficPack;
    const text = pack ? `${pack.viralTitles.join('\n')}\n${pack.cityHashtags.join(' ')}\n置顶评论：${pack.pinnedCommentHook}` : item.title;
    const ok = await copyTextToClipboard(text);
    notifyToast(ok ? 'success' : 'error', ok ? '标题与流量包文案已复制' : '当前环境无法自动复制，请手动选中复制');
  } catch {
    const ok = await copyTextToClipboard(item.title);
    notifyToast(ok ? 'success' : 'error', ok ? '作品标题已复制' : '当前环境无法自动复制，请手动选中复制');
  }
}

async function fetchWorkRemakeDraft(item: WorkflowSummary): Promise<StudioPrefillDraft> {
  try {
    const d = await workflowApi.get(item.id);
    return {
      templateId: d.templateId ?? undefined, copyText: d.copyText ?? undefined,
      businessName: d.businessName ?? undefined, productHighlights: d.productHighlights ?? undefined,
      promoHook: d.promoHook ?? undefined, structureMode: d.structureMode,
      aspectRatio: d.aspectRatio, clipDurationSec: d.clipDurationSec,
      selectedMenuItemIds: d.selectedMenuItemIds,
      voiceProfileId: d.voiceProfileId ?? null,
      subtitleConfig: d.subtitleConfig ?? null,
    };
  } catch {
    return { businessName: item.title.split('·')[0] ?? '' };
  }
}

function useWorksActions(onGoCreate: (prefill?: StudioPrefillDraft) => void) {
  const queryClient = useQueryClient();
  const setUser = useAuthStore((s) => s.setUser);
  const [fissionId, setFissionId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['workflows'] });

  const toggleStar = async (item: WorkflowSummary) => {
    try { await workflowApi.patch(item.id, { starred: !item.starred }); await refresh(); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); }
  };

  const markSeen = (item: WorkflowSummary) => {
    if (item.unseen) void workflowApi.patch(item.id, { unseen: false }).then(refresh).catch(() => undefined);
  };

  const runFission = async (item: WorkflowSummary) => {
    setFissionId(item.id);
    try {
      const spawned = await workflowApi.fission(item.id, { count: 2, varyHook: true, varyCamera: true, varyStyle: false, varyVoiceover: true, idempotencyKey: createIdempotencyKey('fission') });
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['quota'] })]);
      void authApi.me().then(setUser).catch(() => undefined);
      notifyToast('success', `已生成 ${spawned.length} 条同款裂变任务`);
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setFissionId(null); }
  };

  const removeWork = async (id: string, onDone: () => void) => {
    setDeleting(true);
    try { await workflowApi.remove(id); await refresh(); onDone(); notifyToast('info', '已删除该作品'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setDeleting(false); }
  };

  return {
    fissionId, deleting, toggleStar, markSeen, copyTitle: copyWorkTrafficText,
    remakeWork: async (item: WorkflowSummary) => onGoCreate(await fetchWorkRemakeDraft(item)),
    runFission, removeWork,
  };
}

function WorksToolbar(props: {
  filter: WorkFilter; dense: boolean; onFilter: (f: WorkFilter) => void;
  onDense: (d: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-border-subtle rounded-2xl px-4 sm:px-5 py-3 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        {FILTER_LABELS.map((f) => (<Chip key={f.id} selected={props.filter === f.id} onClick={() => props.onFilter(f.id)}>{f.label}</Chip>))}
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant={props.dense ? 'secondary' : 'ghost'} size="sm" icon={<LayoutGrid className="h-3.5 w-3.5" />} onClick={() => props.onDense(true)}>紧凑</Button>
        <Button variant={props.dense ? 'ghost' : 'secondary'} size="sm" icon={<Grid2X2 className="h-3.5 w-3.5" />} onClick={() => props.onDense(false)}>舒适</Button>
      </div>
    </div>
  );
}

function WorksPageHeader({ totalCount, onNew }: { totalCount: number; onNew: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <span className="h-10 w-10 rounded-xl bg-primary-soft border border-primary-border inline-flex items-center justify-center shrink-0">
          <Film className="h-5 w-5 text-primary" />
        </span>
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-text-primary leading-tight">我的作品</h1>
          <p className="text-xs text-text-muted mt-0.5">
            共 {totalCount} 条作品 · 支持在线预览、拉框局部微调、做同款与一键裂变
          </p>
        </div>
      </div>
      <Button size="sm" icon={<Sparkles className="h-4 w-4" />} onClick={onNew} className="shrink-0">去做新作品</Button>
    </div>
  );
}

export function MyWorksPage({ filter, onChangeFilter, onGoCreate }: MyWorksPageProps) {
  const query = useQuery({ queryKey: ['workflows'], queryFn: () => workflowApi.list() });
  const [dense, setDense] = useState<boolean>(readInitialDense);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [previewWork, setPreviewWork] = useState<WorkflowSummary | null>(null);
  const [refineWorkId, setRefineWorkId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkflowSummary | null>(null);
  const actions = useWorksActions(onGoCreate);
  const visible = filterWorks(query.data ?? [], filter);
  const handleSetDense = (next: boolean) => {
    setDense(next);
    if (typeof localStorage !== 'undefined') localStorage.setItem(DENSE_STORAGE_KEY, next ? '1' : '0');
  };
  const gridCls = dense
    ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3'
    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 gap-3.5';

  return (
    <div className="space-y-4">
      <WorksPageHeader totalCount={query.data?.length ?? 0} onNew={() => onGoCreate()} />
      <WorksToolbar filter={filter} dense={dense} onFilter={onChangeFilter} onDense={handleSetDense} />
      {visible.length === 0 ? (
        <EmptyState
          icon={<Film className="h-6 w-6" />}
          title="这里还没有符合条件的作品"
          description={filter === 'ALL' ? '前往「创作工作台」选择内置风格模板，一键生成文案、首帧图与高清成片。' : '当前筛选分类下暂无作品，可切换查看全部作品或去创作新视频。'}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {filter !== 'ALL' && <Button variant="outline" onClick={() => onChangeFilter('ALL')}>查看全部作品</Button>}
              <Button onClick={() => onGoCreate()}>立即去创作一条视频</Button>
            </div>
          }
        />
      ) : (
        <div className={gridCls}>
          {visible.map((item) => (
            <WorkCard key={item.id} item={item} compact={dense} isPlaying={playingId === item.id} fissionBusy={actions.fissionId === item.id} onTogglePlay={() => { actions.markSeen(item); setPlayingId(playingId === item.id ? null : item.id); }} onPreview={() => { actions.markSeen(item); setPlayingId(null); setPreviewWork(item); }} onToggleStar={() => void actions.toggleStar(item)} onCopyTitle={() => void actions.copyTitle(item)} onRefine={() => { actions.markSeen(item); setRefineWorkId(item.id); }} onRemake={() => void actions.remakeWork(item)} onFission={() => void actions.runFission(item)} onDelete={() => setDeleteTarget(item)} />
          ))}
        </div>
      )}
      <WorkPreviewModal work={previewWork} onClose={() => setPreviewWork(null)} onRefine={(work) => { setPreviewWork(null); setRefineWorkId(work.id); }} />
      <MediaRefineModal open={Boolean(refineWorkId)} mode="VIDEO" workflowId={refineWorkId} onClose={() => setRefineWorkId(null)} />
      <ConfirmModal open={Boolean(deleteTarget)} title="确认删除视频作品" description="删除后该作品的文案脚本、首帧图与成片视频将被彻底移除，无法恢复。" highlightLabel={deleteTarget?.title} confirmText="确认删除作品" busy={actions.deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => deleteTarget ? actions.removeWork(deleteTarget.id, () => setDeleteTarget(null)) : undefined} />
    </div>
  );
}
