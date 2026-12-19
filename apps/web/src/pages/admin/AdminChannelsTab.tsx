// Admin AI model channels tab with visual routing topology, config drawer, and double-confirmed delete.
import {
  getChannelDriverLabel,
  type Channel,
  type ChannelCapability,
  type CreateChannelInput,
  type ProbeChannelInput,
  type TestChannelConnectivityResult,
  type UpdateChannelInput,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Cpu, PlugZap, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { AdminChannelMobileList } from '../../components/admin/AdminChannelMobileList';
import { ChannelConfigDrawer } from '../../components/admin/ChannelConfigDrawer';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { Switch } from '../../components/ui/Switch';
import { Tabs, type TabOption } from '../../components/ui/Tabs';
import { adminApi } from '../../lib/api-admin';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { CAPABILITY_LABELS_ZH } from './admin-fallbacks';

type CapFilter = 'ALL' | ChannelCapability;

const CAP_TABS: readonly TabOption<CapFilter>[] = [
  { id: 'ALL', label: '全部' },
  { id: 'VLM', label: 'AI 识图' },
  { id: 'LLM', label: 'AI 文案' },
  { id: 'IMAGE', label: 'AI 图片' },
  { id: 'VIDEO', label: 'AI 视频' },
  { id: 'AUDIO', label: 'AI 音频' },
];

function RoutingTopologyStrip({ channels }: { channels: readonly Channel[] }) {
  const ordered = [...channels].filter((c) => c.enabled).sort((a, b) => b.weight - a.weight).slice(0, 3);
  const roles = ['主路由通道', '自动降级备援 1', '兜底保障通道'] as const;
  return (
    <Card title="主备融合路由拓扑" subtitle="按权重调度，主通道遇 429/5xx 或超时自动熔断并毫秒级切至备援" action={<Badge tone="success"><ShieldCheck className="h-3 w-3" />熔断保护开启</Badge>}>
      {ordered.length === 0 ? (
        <p className="text-xs text-text-muted">当前分类暂无启用渠道，点击右上角「添加模型渠道」配置。</p>
      ) : (
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          {ordered.map((ch, idx) => (
            <div key={ch.id} className="flex items-center gap-3 flex-1">
              <div className={`flex-1 p-3 rounded-xl border ${idx === ordered.length - 1 && ordered.length > 1 ? 'border-warning/50 bg-warning-bg/50' : 'border-border-subtle bg-elevated'}`}>
                <div className="text-[11px] text-text-muted">{roles[idx] ?? '备援通道'} · {CAPABILITY_LABELS_ZH[ch.capability]}</div>
                <div className="text-xs font-semibold text-text-primary mt-0.5 truncate">{ch.name}（权重 {ch.weight}）</div>
              </div>
              {idx < ordered.length - 1 && <ArrowRight className="h-4 w-4 text-text-muted hidden md:block shrink-0" />}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function ChannelRow(props: { ch: Channel; testing: boolean; onEdit: () => void; onToggle: (v: boolean) => void; onTest: () => void; onDelete: () => void }) {
  const { ch } = props;
  const driverLabel = getChannelDriverLabel(ch.driver);
  return (
    <tr className="hover:bg-elevated">
      <td className="py-3 px-4 whitespace-nowrap">
        <button type="button" onClick={props.onEdit} className="font-semibold text-text-primary hover:text-primary cursor-pointer text-left">{ch.name}</button>
        <div className="text-[11px] text-text-muted">{CAPABILITY_LABELS_ZH[ch.capability]} · {ch.modelId} · {ch.apiKeyMask}</div>
      </td>
      <td className="py-3 px-4 whitespace-nowrap">
        <Badge tone="neutral" className="max-w-[220px]"><span className="truncate" title={driverLabel}>{driverLabel}</span></Badge>
      </td>
      <td className="py-3 px-4 text-text-secondary whitespace-nowrap">权重 {ch.weight} · 并发 {ch.maxConcurrency}</td>
      <td className="py-3 px-4 whitespace-nowrap"><Badge tone={ch.healthStatus === 'HEALTHY' ? 'success' : ch.healthStatus === 'DEGRADED' ? 'warning' : 'danger'}>{ch.healthStatus}{ch.lastLatencyMs ? ` · ${ch.lastLatencyMs}ms` : ''}</Badge></td>
      <td className="py-3 px-4 whitespace-nowrap"><Switch checked={ch.enabled} onChange={props.onToggle} ariaLabel={`启用或停用渠道 ${ch.name}`} /></td>
      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
        <Button variant="outline" size="sm" loading={props.testing} icon={<PlugZap className="h-3 w-3" />} onClick={props.onTest}>测通</Button>
        <Button variant="ghost" size="sm" onClick={props.onEdit}>配置</Button>
        <Button variant="ghost" size="sm" aria-label={`删除渠道 ${ch.name}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} />
      </td>
    </tr>
  );
}

function useChannelMutations(onCloseDrawer: () => void) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestChannelConnectivityResult | null>(null);
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin-channels'] }),
    queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  ]);

  const testChannel = async (id: string) => {
    setTestingId(id);
    try { const res = await adminApi.testChannel(id); setTestResult(res); await refresh(); notifyToast(res.ok ? 'success' : 'error', `${res.messageZh}（${res.latencyMs}ms）`); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setTestingId(null); }
  };

  const probeChannel = async (input: ProbeChannelInput) => {
    setProbing(true);
    try { const res = await adminApi.probeChannel(input); setTestResult(res); notifyToast(res.ok ? 'success' : 'error', `${res.messageZh}（${res.latencyMs}ms）`); }
    catch (e) { const msg = resolveFriendlyErrorZh(e); setTestResult({ ok: false, latencyMs: 0, messageZh: msg, checkedAt: new Date().toISOString() }); notifyToast('error', msg); }
    finally { setProbing(false); }
  };

  const createChannel = async (input: CreateChannelInput) => {
    setSaving(true);
    try { await adminApi.createChannel(input); await refresh(); onCloseDrawer(); notifyToast('success', '渠道已加密保存'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setSaving(false); }
  };

  const updateChannel = async (id: string, input: UpdateChannelInput) => {
    setSaving(true);
    try { await adminApi.updateChannel(id, input); await refresh(); onCloseDrawer(); notifyToast('success', '渠道配置已更新'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setSaving(false); }
  };

  const removeChannel = async (id: string, onDone: () => void) => {
    setDeleting(true);
    try { await adminApi.deleteChannel(id); await refresh(); onDone(); notifyToast('info', '渠道已移除'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setDeleting(false); }
  };

  return { saving, deleting, probing, testingId, testResult, setTestResult, testChannel, probeChannel, createChannel, updateChannel, removeChannel, refresh };
}

function ChannelTableSection(props: {
  channels: readonly Channel[]; cap: CapFilter; testingId: string | null;
  onResetFilter: () => void; onAdd: () => void; onEdit: (ch: Channel) => void;
  onToggle: (ch: Channel, enabled: boolean) => void; onTest: (id: string) => void; onDelete: (ch: Channel) => void;
}) {
  if (props.channels.length === 0) {
    const label = props.cap === 'ALL' ? '全局模型' : CAPABILITY_LABELS_ZH[props.cap];
    return (
      <EmptyState
        icon={<Cpu className="h-6 w-6" />}
        title={`当前「${label}」暂无已配置渠道`}
        description="添加并启用对应能力的模型渠道后，创作工作台将自动调度并同步可用能力。"
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {props.cap !== 'ALL' && <Button variant="outline" size="sm" onClick={props.onResetFilter}>查看全部分类</Button>}
            <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={props.onAdd}>添加模型渠道</Button>
          </div>
        }
      />
    );
  }
  return (
    <Card padded={false}>
      <div className="md:hidden">
        <AdminChannelMobileList channels={props.channels} testingId={props.testingId} onEdit={props.onEdit} onToggle={props.onToggle} onTest={props.onTest} onDelete={props.onDelete} />
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="border-b border-border-subtle text-text-muted bg-elevated">
            <tr>
              <th className="py-3 px-4 font-medium whitespace-nowrap">渠道名称 / 模型</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">驱动协议</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">权重 / 并发</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">健康状态</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">启用</th>
              <th className="py-3 px-4 font-medium text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {props.channels.map((ch) => (
              <ChannelRow key={ch.id} ch={ch} testing={props.testingId === ch.id} onEdit={() => props.onEdit(ch)} onToggle={(v) => props.onToggle(ch, v)} onTest={() => props.onTest(ch.id)} onDelete={() => props.onDelete(ch)} />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function AdminChannelsTab() {
  const query = useQuery({ queryKey: ['admin-channels'], queryFn: adminApi.listChannels });
  const [cap, setCap] = useState<CapFilter>('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Channel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Channel | null>(null);
  const mut = useChannelMutations(() => setDrawerOpen(false));
  const filtered = cap === 'ALL' ? (query.data ?? []) : (query.data ?? []).filter((c) => c.capability === cap);
  const openCreate = () => { setEditing(null); mut.setTestResult(null); setDrawerOpen(true); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-full flex-1">
          <Tabs items={CAP_TABS} activeId={cap} onChange={setCap} />
        </div>
        <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate} className="shrink-0">添加模型渠道</Button>
      </div>
      <RoutingTopologyStrip channels={filtered} />
      <ChannelTableSection
        channels={filtered}
        cap={cap}
        testingId={mut.testingId}
        onResetFilter={() => setCap('ALL')}
        onAdd={openCreate}
        onEdit={(ch) => { setEditing(ch); mut.setTestResult(null); setDrawerOpen(true); }}
        onToggle={(ch, enabled) => void adminApi.updateChannel(ch.id, { enabled }).then(mut.refresh).catch((e) => notifyToast('error', resolveFriendlyErrorZh(e)))}
        onTest={(id) => void mut.testChannel(id)}
        onDelete={setDeleteTarget}
      />
      <ChannelConfigDrawer open={drawerOpen} channel={editing} defaultCapability={cap === 'ALL' ? 'VIDEO' : cap} saving={mut.saving} probing={mut.probing} testResult={mut.testResult} onClose={() => setDrawerOpen(false)} onClearTestResult={() => mut.setTestResult(null)} onProbeDraft={mut.probeChannel} onCreate={mut.createChannel} onUpdate={mut.updateChannel} />
      <ConfirmModal open={Boolean(deleteTarget)} title="确认移除模型渠道" description="移除后该渠道将停止参与全站模型路由，且存储的加密密钥会被彻底清除。" highlightLabel={deleteTarget ? `${deleteTarget.name} · ${CAPABILITY_LABELS_ZH[deleteTarget.capability]}` : undefined} confirmText="确认移除渠道" busy={mut.deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => deleteTarget ? mut.removeChannel(deleteTarget.id, () => setDeleteTarget(null)) : undefined} />
    </div>
  );
}
