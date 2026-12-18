// Admin Atomic Data Purge panel with 4-step checklist, Business/Factory tiers, and dual verification.
import { PURGE_CONFIRM_PHRASES, type PurgeResult } from '@yusan/shared';
import { AlertTriangle, Database, HardDrive, LogOut, OctagonX, Terminal } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { adminApi } from '../../lib/api-admin';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Button } from '../ui/Button';

type AdminPurgeTier = 'ADMIN_BUSINESS' | 'ADMIN_FACTORY';

const CHECKLIST_STEPS = [
  { icon: OctagonX, text: '① 立即中止并清空 BullMQ 任务队列' },
  { icon: HardDrive, text: '② 物理清空对象存储（素材 / 成片 / 封面零残留）' },
  { icon: Database, text: '③ 数据库 TRUNCATE CASCADE 清理业务表' },
  { icon: LogOut, text: '④ 清空 Redis 缓存并强制全员登出' },
] as const;

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-canvas border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-danger';

function TierOptionCard({ active, title, desc, onClick }: { active: boolean; title: string; desc: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${active ? 'border-danger bg-danger-bg/60' : 'border-border-subtle bg-canvas hover:border-border-strong'}`}>
      <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
        <span className={`h-3.5 w-3.5 rounded-full border-4 ${active ? 'border-danger bg-surface' : 'border-border-strong bg-transparent'}`} />
        <span>{title}</span>
      </div>
      <p className="text-[11px] text-text-muted mt-1 pl-5">{desc}</p>
    </button>
  );
}

function PurgeStepChecklist() {
  return (
    <div className="space-y-2">
      {CHECKLIST_STEPS.map((step) => {
        const Icon = step.icon;
        return (
          <div key={step.text} className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-canvas border border-border-subtle text-xs text-text-secondary">
            <Icon className="h-3.5 w-3.5 text-danger shrink-0" />
            <span>{step.text}</span>
          </div>
        );
      })}
    </div>
  );
}

function PurgeTierCards({ tier, onSelect }: { tier: AdminPurgeTier; onSelect: (next: AdminPurgeTier) => void }) {
  return (
    <div className="space-y-2">
      <TierOptionCard active={tier === 'ADMIN_BUSINESS'} title="档位一 · 清空业务数据（保留管理员与系统内置模板）" desc="清理全站普通用户、素材、生成图/视频与账本记录，保留管理员与模板/渠道配置。" onClick={() => onSelect('ADMIN_BUSINESS')} />
      <TierOptionCard active={tier === 'ADMIN_FACTORY'} title="档位二 · 彻底恢复出厂设置（重置为首次安装向导）" desc="全量归零至首次部署状态，所有账号与业务文件彻底销毁。" onClick={() => onSelect('ADMIN_FACTORY')} />
    </div>
  );
}

function PurgeVerifyForm(props: {
  requiredPhrase: string;
  password: string;
  confirmPhrase: string;
  executing: boolean;
  onPassword: (v: string) => void;
  onPhrase: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
}) {
  return (
    <form onSubmit={props.onSubmit} className="space-y-3 pt-1">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="text-[11px] text-text-secondary">复核管理员登录密码</span>
          <input type="password" required value={props.password} onChange={(e) => props.onPassword(e.target.value)} placeholder="请输入管理员密码" className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-text-secondary">输入确认口令：{props.requiredPhrase}</span>
          <input type="text" required value={props.confirmPhrase} onChange={(e) => props.onPhrase(e.target.value)} placeholder={props.requiredPhrase} className={INPUT_CLASS} />
        </label>
      </div>
      <Button type="submit" variant="danger" size="lg" loading={props.executing} disabled={props.confirmPhrase.trim() !== props.requiredPhrase} className="w-full">
        确认执行一键销毁（不可撤销）
      </Button>
    </form>
  );
}

export function AtomicPurgePanel({ onFactoryReset }: { onFactoryReset: () => void }) {
  const [tier, setTier] = useState<AdminPurgeTier>('ADMIN_BUSINESS');
  const [password, setPassword] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [executing, setExecuting] = useState(false);
  const [lastResult, setLastResult] = useState<PurgeResult | null>(null);
  const requiredPhrase = PURGE_CONFIRM_PHRASES[tier];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || confirmPhrase.trim() !== requiredPhrase || executing) return;
    setExecuting(true);
    try {
      const res = await adminApi.executePurge({ mode: tier, password, confirmPhrase: confirmPhrase.trim() });
      setLastResult(res); setPassword(''); setConfirmPhrase('');
      notifyToast('success', res.summaryZh);
      if (tier === 'ADMIN_FACTORY') onFactoryReset();
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setExecuting(false); }
  };

  return (
    <section className="rounded-2xl border border-danger/40 bg-surface shadow-card p-5 space-y-4">
      <div className="flex items-center gap-2 text-danger font-bold text-sm">
        <AlertTriangle className="h-4 w-4" />
        <span>安全中心 · 一键销毁数据与恢复出厂设置</span>
      </div>
      <PurgeStepChecklist />
      <PurgeTierCards tier={tier} onSelect={(next) => { setTier(next); setConfirmPhrase(''); }} />
      <PurgeVerifyForm requiredPhrase={requiredPhrase} password={password} confirmPhrase={confirmPhrase} executing={executing} onPassword={setPassword} onPhrase={setConfirmPhrase} onSubmit={(e) => void handleSubmit(e)} />
      {lastResult && <div className="p-3 rounded-xl bg-success-bg text-success text-xs">{lastResult.summaryZh}</div>}
      <div className="flex items-center justify-center gap-1.5 text-[11px] text-text-muted font-mono">
        <Terminal className="h-3.5 w-3.5" />
        <span>支持服务器 CLI 急救命令：pnpm ops:purge --mode=factory --confirm=DESTROY_ALL</span>
      </div>
    </section>
  );
}
