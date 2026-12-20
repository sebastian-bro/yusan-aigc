// Read-only dual-pool modal displaying Video & Oral-Edit quotas, expiry, and tagged quota ledger.
import type { LedgerAction, QuotaLedgerEntry } from '@yusan/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Scissors, Video } from 'lucide-react';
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

function QuotaPoolSection(props: {
  title: string;
  icon: 'video' | 'oral';
  remaining: number;
  frozen: number;
  used: number;
  unlimited: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-text-secondary">
        {props.icon === 'video' ? <Video className="h-3.5 w-3.5 text-primary" /> : <Scissors className="h-3.5 w-3.5 text-primary" />}
        <span>{props.title}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-xl bg-elevated border border-border-subtle">
          <div className="text-[11px] text-text-muted">当前可用</div>
          <div className="text-base font-bold mt-0.5 text-primary">{props.unlimited ? '不限' : `${props.remaining} 次`}</div>
        </div>
        <div className="p-2.5 rounded-xl bg-elevated border border-border-subtle">
          <div className="text-[11px] text-text-muted">渲染中冻结</div>
          <div className="text-base font-bold mt-0.5 text-text-primary">{props.frozen} 次</div>
        </div>
        <div className="p-2.5 rounded-xl bg-elevated border border-border-subtle">
          <div className="text-[11px] text-text-muted">累计已用</div>
          <div className="text-base font-bold mt-0.5 text-text-primary">{props.used} 次</div>
        </div>
      </div>
    </div>
  );
}

function QuotaLedgerList({ ledgers }: { ledgers: readonly QuotaLedgerEntry[] }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-text-secondary">最近变动明细</h3>
      <div className="divide-y divide-border-subtle max-h-56 overflow-y-auto rounded-xl border border-border-subtle bg-elevated px-3 text-xs">
        {ledgers.length === 0 ? (
          <p className="py-6 text-center text-text-muted">暂无次数变动记录</p>
        ) : (
          ledgers.slice(0, 20).map((row) => {
            const meta = LEDGER_ACTION_META[row.action];
            const isOral = row.quotaKind === 'ORAL_EDIT';
            return (
              <div key={row.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Badge tone={isOral ? 'info' : 'neutral'}>{isOral ? '口播' : '视频'}</Badge>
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
    oralEditRemaining: user?.oralEditQuotaRemaining ?? 0,
    oralEditFrozen: user?.oralEditQuotaFrozen ?? 0,
    oralEditUsed: user?.oralEditQuotaUsed ?? 0,
    oralEditUnlimited: user?.oralEditQuotaUnlimited ?? false,
    expiresAt: user?.expiresAt ?? null,
  };
  const expiryText = summary.expiresAt ? new Date(summary.expiresAt).toLocaleDateString('zh-CN') : '长期有效';

  return (
    <Modal open={open} title="我的次数明细" subtitle="AI 文案、首帧图与口播代码图解方案均不扣次数，仅成片渲染时按次结算" onClose={onClose}>
      <div className="space-y-4">
        <QuotaPoolSection title="AI 视频生成次数" icon="video" remaining={summary.remaining} frozen={summary.frozen} used={summary.used} unlimited={summary.unlimited} />
        <QuotaPoolSection title="口播剪辑次数（独立计费）" icon="oral" remaining={summary.oralEditRemaining} frozen={summary.oralEditFrozen} used={summary.oralEditUsed} unlimited={summary.oralEditUnlimited} />
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-primary-soft/50 border border-primary-border text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 text-primary" /><span>账号有效期：{expiryText}</span></span>
          <span className="text-text-muted">如需补充次数请联系管理员</span>
        </div>
        <QuotaLedgerList ledgers={query.data?.ledgers ?? []} />
      </div>
    </Modal>
  );
}
