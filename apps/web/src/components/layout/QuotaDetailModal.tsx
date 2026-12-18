// Read-only modal displaying remaining/frozen/used video counts, expiry, and Chinese quota ledger.
import type { LedgerAction, QuotaLedgerEntry } from '@yusan/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Video } from 'lucide-react';
import { quotaApi } from '../../lib/api-endpoints';
import { useAuthStore } from '../../stores/auth.store';
import { Badge, type BadgeTone } from '../ui/Badge';
import { Modal } from '../ui/Modal';

export const LEDGER_ACTION_META: Record<LedgerAction, { label: string; tone: BadgeTone }> = {
  ADMIN_ADJUST: { label: '管理员调整', tone: 'primary' },
  RESERVE: { label: '生成预扣', tone: 'warning' },
  SETTLE: { label: '成片结算', tone: 'neutral' },
  REFUND: { label: '失败退还', tone: 'success' },
};

function QuotaStatTile({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="p-3 rounded-xl bg-elevated border border-border-subtle">
      <div className="text-[11px] text-text-muted">{label}</div>
      <div className={`text-lg font-bold mt-0.5 ${highlight ? 'text-primary' : 'text-text-primary'}`}>{value}</div>
    </div>
  );
}

function QuotaLedgerList({ ledgers }: { ledgers: readonly QuotaLedgerEntry[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-text-secondary">最近变动明细</h3>
      <div className="divide-y divide-border-subtle max-h-60 overflow-y-auto rounded-xl border border-border-subtle bg-elevated px-3 text-xs">
        {ledgers.length === 0 ? (
          <p className="py-6 text-center text-text-muted">暂无视频次数变动记录</p>
        ) : (
          ledgers.slice(0, 20).map((row) => {
            const meta = LEDGER_ACTION_META[row.action];
            return (
              <div key={row.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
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
    </div>
  );
}

export function QuotaDetailModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useAuthStore((s) => s.user);
  const query = useQuery({ queryKey: ['quota'], queryFn: quotaApi.getOverview, enabled: open && Boolean(user) });
  const summary = query.data?.summary ?? {
    remaining: user?.videoQuotaRemaining ?? 0,
    frozen: user?.videoQuotaFrozen ?? 0,
    used: user?.videoQuotaUsed ?? 0,
    unlimited: user?.videoQuotaUnlimited ?? false,
    expiresAt: user?.expiresAt ?? null,
  };
  const expiryText = summary.expiresAt ? new Date(summary.expiresAt).toLocaleDateString('zh-CN') : '长期有效';

  return (
    <Modal open={open} title="我的次数明细" subtitle="AI 文案脚本与首帧定妆生图不扣次数，仅生成视频或重拍时按次消耗" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2.5">
          <QuotaStatTile label="当前可用" value={summary.unlimited ? '不限' : `${summary.remaining} 次`} highlight />
          <QuotaStatTile label="生成中冻结" value={`${summary.frozen} 次`} />
          <QuotaStatTile label="累计已用" value={`${summary.used} 次`} />
        </div>
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-primary-soft/50 border border-primary-border text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-primary" /><span>账号有效期：{expiryText}</span></span>
          <span className="inline-flex items-center gap-1 text-text-muted"><Video className="h-3.5 w-3.5" /><span>如需增加次数请联系管理员</span></span>
        </div>
        <QuotaLedgerList ledgers={query.data?.ledgers ?? []} />
      </div>
    </Modal>
  );
}
