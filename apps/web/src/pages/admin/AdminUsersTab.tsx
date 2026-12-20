// Admin Users & Video Count Quota management tab with double-confirmed user deletion and quota ledger.
import type {
  AdminAdjustVideoQuotaInput,
  AdminCreateUserInput,
  AdminUpdateUserInput,
  QuotaLedgerEntry,
  UserProfile,
} from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { AdminUserMobileList } from '../../components/admin/AdminUserMobileList';
import {
  AdjustVideoQuotaModal,
  CreateUserModal,
  EditUserModal,
} from '../../components/admin/UserProvisionModals';
import { LEDGER_ACTION_META } from '../../components/layout/QuotaDetailModal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';
import { adminApi } from '../../lib/api-admin';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';

function UserRow(props: {
  u: UserProfile;
  onAdjust: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  const { u } = props;
  const expiry = u.expiresAt ? new Date(u.expiresAt).toLocaleDateString('zh-CN') : '长期有效';
  return (
    <tr className="hover:bg-elevated">
      <td className="py-3 px-4 whitespace-nowrap">
        <div className="font-semibold text-text-primary flex items-center gap-1.5">
          <span>{u.displayName}</span>
          {u.role === 'ADMIN' && <Badge tone="primary">管理员</Badge>}
        </div>
        <div className="text-[11px] text-text-muted">@{u.username}</div>
      </td>
      <td className="py-3 px-4 font-medium text-text-primary whitespace-nowrap">
        <div>视频：{u.videoQuotaUnlimited ? '不限' : `余 ${u.videoQuotaRemaining} 次`} <span className="text-[11px] font-normal text-text-muted">（用 {u.videoQuotaUsed}）</span></div>
        <div className="text-[11px] text-text-secondary mt-0.5">口播：{u.oralEditQuotaUnlimited ? '不限' : `余 ${u.oralEditQuotaRemaining} 次`} <span className="text-text-muted">（用 {u.oralEditQuotaUsed}）</span></div>
      </td>
      <td className="py-3 px-4 text-text-secondary whitespace-nowrap">
        <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status === 'ACTIVE' ? '正常' : '已停用'}</Badge>
        <div className="text-[11px] text-text-muted mt-0.5">{expiry}</div>
      </td>
      <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
        <Button variant="outline" size="sm" onClick={props.onAdjust}>设置次数</Button>
        <Button variant="ghost" size="sm" onClick={props.onEdit}>编辑/改密</Button>
        {u.role !== 'ADMIN' && (
          <>
            <Button variant="ghost" size="sm" onClick={props.onToggleStatus}>{u.status === 'ACTIVE' ? '停用' : '启用'}</Button>
            <Button variant="ghost" size="sm" aria-label={`删除用户 ${u.username}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} />
          </>
        )}
      </td>
    </tr>
  );
}

function GlobalLedgerCard({ ledgers }: { ledgers: readonly QuotaLedgerEntry[] }) {
  return (
    <Card title="全站次数变动账本" subtitle="管理员调额、视频生成与口播剪辑预扣、成片结算及失败退还实时记录">
      <div className="divide-y divide-border-subtle max-h-[280px] overflow-y-auto text-xs">
        {ledgers.length === 0 ? (
          <p className="py-6 text-center text-text-muted">暂无全站次数变动记录。</p>
        ) : (
          ledgers.slice(0, 30).map((row) => {
            const meta = LEDGER_ACTION_META[row.action];
            const isOral = row.quotaKind === 'ORAL_EDIT';
            return (
              <div key={row.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Badge tone={isOral ? 'info' : 'neutral'}>{isOral ? '口播' : '视频'}</Badge>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {row.username && <span className="text-text-muted shrink-0">@{row.username}</span>}
                  <span className="text-text-primary truncate">{row.reason || meta.label}</span>
                </div>
                <span className="font-mono text-text-secondary shrink-0">
                  {row.deltaVideos >= 0 ? `+${row.deltaVideos}` : row.deltaVideos} 次（余 {row.balanceAfter}）
                </span>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

function useAdminUserActions() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<'create' | 'adjust' | 'edit' | 'delete' | null>(null);
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
    queryClient.invalidateQueries({ queryKey: ['admin-quota-ledger'] }),
    queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
  ]);

  const createUser = async (input: AdminCreateUserInput, onDone: () => void) => {
    setBusy('create');
    try { await adminApi.createUser(input); await refresh(); onDone(); notifyToast('success', '新用户已开通'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  const adjustQuota = async (userId: string, input: AdminAdjustVideoQuotaInput, onDone: () => void) => {
    setBusy('adjust');
    try {
      await adminApi.adjustVideoQuota(userId, input);
      await refresh();
      onDone();
      notifyToast('success', input.quotaKind === 'ORAL_EDIT' ? '口播剪辑次数已更新并写入账本' : '视频生成次数已更新并写入账本');
    } catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  const editUser = async (userId: string, input: AdminUpdateUserInput, onDone: () => void) => {
    setBusy('edit');
    try { await adminApi.updateUser(userId, input); await refresh(); onDone(); notifyToast('success', '用户信息已更新'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  const toggleStatus = (u: UserProfile) => {
    const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    void adminApi.updateUser(u.id, { status: next })
      .then(async () => { await refresh(); notifyToast('success', next === 'SUSPENDED' ? '已停用该账号' : '已重新启用该账号'); })
      .catch((e) => notifyToast('error', resolveFriendlyErrorZh(e)));
  };

  const deleteUser = async (u: UserProfile, onDone: () => void) => {
    setBusy('delete');
    try { await adminApi.deleteUser(u.id); await refresh(); onDone(); notifyToast('info', `已删除账号 @${u.username}`); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); } finally { setBusy(null); }
  };

  return { busy, createUser, adjustQuota, editUser, toggleStatus, deleteUser };
}

function UserTableSkeleton() {
  return (
    <Card title="用户账号与次数管理" subtitle="正在加载全站用户与视频次数账本...">
      <div className="space-y-2.5">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </Card>
  );
}

interface UserTableCardProps {
  loading: boolean;
  users: readonly UserProfile[];
  hasSearch: boolean;
  onClearSearch: () => void;
  onCreate: () => void;
  onAdjust: (u: UserProfile) => void;
  onEdit: (u: UserProfile) => void;
  onToggleStatus: (u: UserProfile) => void;
  onDelete: (u: UserProfile) => void;
}

function UserTableCard(props: UserTableCardProps) {
  if (props.loading) return <UserTableSkeleton />;
  if (props.users.length === 0) {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title={props.hasSearch ? '未找到匹配的用户账号' : '暂无用户账号记录'}
        description={props.hasSearch ? '请尝试更换搜索关键词，或清空搜索条件查看全站用户。' : '点击下方按钮开通首个普通用户账号并分配视频生成次数。'}
        action={
          props.hasSearch ? (
            <Button variant="outline" size="sm" onClick={props.onClearSearch}>清空搜索条件</Button>
          ) : (
            <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={props.onCreate}>开通新用户</Button>
          )
        }
      />
    );
  }
  return (
    <Card title={`用户账号与次数管理（共 ${props.users.length} 人）`} padded={false}>
      <div className="md:hidden">
        <AdminUserMobileList users={props.users} onAdjust={props.onAdjust} onEdit={props.onEdit} onToggleStatus={props.onToggleStatus} onDelete={props.onDelete} />
      </div>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead className="border-b border-border-subtle text-text-muted bg-elevated">
            <tr>
              <th className="py-3 px-4 font-medium whitespace-nowrap">账号与称呼</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">可用视频 / 口播次数</th>
              <th className="py-3 px-4 font-medium whitespace-nowrap">状态与有效期</th>
              <th className="py-3 px-4 font-medium text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {props.users.map((u) => (
              <UserRow key={u.id} u={u} onAdjust={() => props.onAdjust(u)} onEdit={() => props.onEdit(u)} onToggleStatus={() => props.onToggleStatus(u)} onDelete={() => props.onDelete(u)} />
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function AdminUsersTab() {
  const usersQuery = useQuery({ queryKey: ['admin-users'], queryFn: adminApi.listUsers });
  const ledgerQuery = useQuery({ queryKey: ['admin-quota-ledger'], queryFn: adminApi.listQuotaLedger });
  const actions = useAdminUserActions();
  const [keyword, setKeyword] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<UserProfile | null>(null);
  const [editTarget, setEditTarget] = useState<UserProfile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);

  const kw = keyword.trim().toLowerCase();
  const users = (usersQuery.data ?? []).filter(
    (u) => !kw || u.displayName.toLowerCase().includes(kw) || u.username.toLowerCase().includes(kw),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-auto">
          <Search className="h-3.5 w-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索登录账号或用户称呼" className="h-8 w-full sm:w-64 pl-8 pr-3 rounded-xl bg-surface border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>开通新用户</Button>
      </div>
      <UserTableCard loading={usersQuery.isPending} users={users} hasSearch={Boolean(kw)} onClearSearch={() => setKeyword('')} onCreate={() => setCreateOpen(true)} onAdjust={setAdjustTarget} onEdit={setEditTarget} onToggleStatus={actions.toggleStatus} onDelete={setDeleteTarget} />
      <GlobalLedgerCard ledgers={ledgerQuery.data ?? []} />
      <CreateUserModal open={createOpen} saving={actions.busy === 'create'} onClose={() => setCreateOpen(false)} onSubmit={(input) => actions.createUser(input, () => setCreateOpen(false))} />
      <AdjustVideoQuotaModal user={adjustTarget} saving={actions.busy === 'adjust'} onClose={() => setAdjustTarget(null)} onSubmit={(id, input) => actions.adjustQuota(id, input, () => setAdjustTarget(null))} />
      <EditUserModal user={editTarget} saving={actions.busy === 'edit'} onClose={() => setEditTarget(null)} onSubmit={(id, input) => actions.editUser(id, input, () => setEditTarget(null))} />
      <ConfirmModal open={Boolean(deleteTarget)} title="确认删除用户账号" description="删除后该用户将立即无法登录，其名下作品、素材与配额记录将一并清理。" highlightLabel={deleteTarget ? `${deleteTarget.displayName} (@${deleteTarget.username})` : undefined} confirmText="确认删除账号" busy={actions.busy === 'delete'} onCancel={() => setDeleteTarget(null)} onConfirm={() => deleteTarget ? actions.deleteUser(deleteTarget, () => setDeleteTarget(null)) : undefined} />
    </div>
  );
}
