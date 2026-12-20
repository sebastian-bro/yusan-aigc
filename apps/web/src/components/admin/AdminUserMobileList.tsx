// Mobile card list renderer for Admin Users & Quota management preventing narrow-viewport table squishing.
import type { UserProfile } from '@yusan/shared';
import { Trash2 } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export interface AdminUserMobileListProps {
  users: readonly UserProfile[];
  onAdjust: (u: UserProfile) => void;
  onEdit: (u: UserProfile) => void;
  onToggleStatus: (u: UserProfile) => void;
  onDelete: (u: UserProfile) => void;
}

function UserMobileCard(props: {
  u: UserProfile;
  onAdjust: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onDelete: () => void;
}) {
  const { u } = props;
  const expiry = u.expiresAt ? new Date(u.expiresAt).toLocaleDateString('zh-CN') : '长期有效';
  return (
    <div className="p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-text-primary flex items-center gap-1.5 flex-wrap">
            <span className="truncate">{u.displayName}</span>
            {u.role === 'ADMIN' && <Badge tone="primary">管理员</Badge>}
          </div>
          <div className="text-[11px] text-text-muted mt-0.5 truncate">@{u.username} · {expiry}</div>
        </div>
        <Badge tone={u.status === 'ACTIVE' ? 'success' : 'danger'}>{u.status === 'ACTIVE' ? '正常' : '已停用'}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3 py-2 rounded-xl bg-elevated text-xs">
        <div className="min-w-0">
          <div className="text-[10px] text-text-muted">视频额度</div>
          <div className="font-semibold text-text-primary truncate">{u.videoQuotaUnlimited ? '不限' : `余 ${u.videoQuotaRemaining} 次`}</div>
        </div>
        <div className="min-w-0">
          <div className="text-[10px] text-text-muted">口播额度</div>
          <div className="font-semibold text-text-primary truncate">{u.oralEditQuotaUnlimited ? '不限' : `余 ${u.oralEditQuotaRemaining} 次`}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" onClick={props.onAdjust}>设置次数</Button>
        <Button variant="ghost" size="sm" onClick={props.onEdit}>编辑/改密</Button>
        {u.role !== 'ADMIN' && (
          <>
            <Button variant="ghost" size="sm" onClick={props.onToggleStatus}>{u.status === 'ACTIVE' ? '停用' : '启用'}</Button>
            <Button variant="ghost" size="sm" aria-label={`删除用户 ${u.username}`} icon={<Trash2 className="h-3.5 w-3.5 text-danger" />} onClick={props.onDelete} className="ml-auto" />
          </>
        )}
      </div>
    </div>
  );
}

export function AdminUserMobileList(props: AdminUserMobileListProps) {
  return (
    <div className="divide-y divide-border-subtle">
      {props.users.map((u) => (
        <UserMobileCard
          key={u.id}
          u={u}
          onAdjust={() => props.onAdjust(u)}
          onEdit={() => props.onEdit(u)}
          onToggleStatus={() => props.onToggleStatus(u)}
          onDelete={() => props.onDelete(u)}
        />
      ))}
    </div>
  );
}
