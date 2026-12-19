// Admin modals for creating username-based users, editing profile/password, and adjusting video counts.
import type {
  AdminAdjustVideoQuotaInput,
  AdminCreateUserInput,
  AdminUpdateUserInput,
  UserProfile,
  VideoQuotaAdjustMode,
} from '@yusan/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { Modal } from '../ui/Modal';
import { Switch } from '../ui/Switch';

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

const MODE_OPTIONS: readonly [VideoQuotaAdjustMode, string][] = [
  ['ADD', '增加 (+N)'],
  ['DEDUCT', '扣减 (-N)'],
  ['SET', '直接设为 N'],
];

interface NewUserForm {
  username: string;
  password: string;
  displayName: string;
  videoQuotaInitial: number;
  videoQuotaUnlimited: boolean;
  expiresDate: string;
}

const EMPTY_USER: NewUserForm = {
  username: '', password: '', displayName: '',
  videoQuotaInitial: 30, videoQuotaUnlimited: false, expiresDate: '',
};

export function AdjustVideoQuotaModal(props: {
  user: UserProfile | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (userId: string, input: AdminAdjustVideoQuotaInput) => Promise<void>;
}) {
  const [mode, setMode] = useState<VideoQuotaAdjustMode>('ADD');
  const [amount, setAmount] = useState(20);
  const [unlimited, setUnlimited] = useState(false);
  const [reason, setReason] = useState('管理员调整视频生成次数');
  useEffect(() => { setUnlimited(props.user?.videoQuotaUnlimited ?? false); }, [props.user?.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!props.user || props.saving) return;
    await props.onSubmit(props.user.id, { mode, amount, unlimited, reason: reason.trim() || '管理员调额' });
  };

  return (
    <Modal open={Boolean(props.user)} title={`设置生成次数 · ${props.user?.displayName ?? ''}`} subtitle={`当前状态：${props.user?.videoQuotaUnlimited ? '不限次数' : `剩余 ${props.user?.videoQuotaRemaining ?? 0} 次`}`} onClose={props.onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {MODE_OPTIONS.map(([m, label]) => (<Chip key={m} selected={mode === m} onClick={() => setMode(m)}>{label}</Chip>))}
        </div>
        <div className="flex items-center justify-between p-3 rounded-xl bg-elevated border border-border-subtle">
          <span className="text-xs font-medium text-text-primary">设为不限生成次数</span>
          <Switch checked={unlimited} onChange={setUnlimited} />
        </div>
        {!unlimited && (
          <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">视频生成次数</span><input type="number" min={0} max={1000000} required value={amount} onChange={(e) => setAmount(Number(e.target.value))} className={INPUT_CLASS} /></label>
        )}
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">变动备注原因（写入账本）</span><input required value={reason} onChange={(e) => setReason(e.target.value)} className={INPUT_CLASS} /></label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button type="submit" loading={props.saving}>确认生效</Button>
        </div>
      </form>
    </Modal>
  );
}

export function EditUserModal(props: {
  user: UserProfile | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (userId: string, input: AdminUpdateUserInput) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState('');
  const [expiresDate, setExpiresDate] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    setDisplayName(props.user?.displayName ?? '');
    setExpiresDate(props.user?.expiresAt ? props.user.expiresAt.slice(0, 10) : '');
    setNewPassword('');
  }, [props.user?.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!props.user || props.saving) return;
    await props.onSubmit(props.user.id, {
      displayName: displayName.trim() || props.user.displayName,
      expiresAt: expiresDate ? new Date(`${expiresDate}T23:59:59.000Z`).toISOString() : null,
      ...(newPassword.trim() ? { newPassword: newPassword.trim() } : {}),
    });
  };

  return (
    <Modal open={Boolean(props.user)} title={`编辑用户 / 重置密码 · @${props.user?.username ?? ''}`} onClose={props.onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">用户称呼</span><input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">有效期至（留空表示长期有效）</span><input type="date" value={expiresDate} onChange={(e) => setExpiresDate(e.target.value)} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">重置新密码（选填，≥ 6 位，不改请留空）</span><input type="password" minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="留空则保持原密码不变" className={INPUT_CLASS} /></label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button type="submit" loading={props.saving}>保存修改</Button>
        </div>
      </form>
    </Modal>
  );
}

export function CreateUserModal(props: {
  open: boolean;
  saving: boolean;
  onClose: () => void;
  onSubmit: (input: AdminCreateUserInput) => Promise<void>;
}) {
  const [form, setForm] = useState<NewUserForm>(EMPTY_USER);
  const patch = (p: Partial<NewUserForm>) => setForm((prev) => ({ ...prev, ...p }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.username.trim() || !form.password || props.saving) return;
    await props.onSubmit({
      username: form.username.trim(), password: form.password,
      displayName: form.displayName.trim() || form.username.trim(), role: 'USER',
      videoQuotaInitial: form.videoQuotaInitial, videoQuotaUnlimited: form.videoQuotaUnlimited,
      maxConcurrency: 2,
      expiresAt: form.expiresDate ? new Date(`${form.expiresDate}T23:59:59.000Z`).toISOString() : null,
    });
    setForm(EMPTY_USER);
  };

  return (
    <Modal open={props.open} title="开通新用户账号" subtitle="全员享有完整一致的创作功能，仅按视频生成次数管控" onClose={props.onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block space-y-1"><span className="text-xs text-text-secondary">登录账号</span><input required minLength={2} value={form.username} onChange={(e) => patch({ username: e.target.value })} placeholder="例如：laozhao" className={INPUT_CLASS} /></label>
          <label className="block space-y-1"><span className="text-xs text-text-secondary">用户称呼</span><input required value={form.displayName} onChange={(e) => patch({ displayName: e.target.value })} placeholder="例如：老灶火锅老板" className={INPUT_CLASS} /></label>
          <label className="block space-y-1"><span className="text-xs text-text-secondary">初始密码（≥ 6 位）</span><input type="password" required minLength={6} value={form.password} onChange={(e) => patch({ password: e.target.value })} placeholder="请输入初始密码" className={INPUT_CLASS} /></label>
          <label className="block space-y-1"><span className="text-xs text-text-secondary">有效期至（可选）</span><input type="date" value={form.expiresDate} onChange={(e) => patch({ expiresDate: e.target.value })} className={INPUT_CLASS} /></label>
        </div>
        <div className="grid sm:grid-cols-2 gap-3 items-center pt-1">
          <label className="block space-y-1"><span className="text-xs text-text-secondary">初始视频生成次数</span><input type="number" min={0} disabled={form.videoQuotaUnlimited} value={form.videoQuotaInitial} onChange={(e) => patch({ videoQuotaInitial: Number(e.target.value) })} className={INPUT_CLASS} /></label>
          <div className="sm:pt-5"><Switch checked={form.videoQuotaUnlimited} onChange={(v) => patch({ videoQuotaUnlimited: v })} label="设为不限生成次数" /></div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button type="submit" loading={props.saving}>确认开户</Button>
        </div>
      </form>
    </Modal>
  );
}
