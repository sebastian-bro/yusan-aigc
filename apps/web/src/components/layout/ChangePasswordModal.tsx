// Modal dialog allowing the logged-in user to update their account login password.
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { authApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function validateNewPassword(next: string, confirm: string): string | null {
  if (next.length < 6) return '新密码长度至少需要 6 位。';
  if (next !== confirm) return '两次输入的新密码不一致，请核对。';
  return null;
}

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) { setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setShowNew(false); }
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const msg = validateNewPassword(newPassword, confirmPassword);
    if (msg) { notifyToast('warning', msg); return; }
    setSaving(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      notifyToast('success', '登录密码已修改成功');
      onClose();
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSaving(false); }
  };

  return (
    <Modal open={open} title="修改登录密码" subtitle="建议使用 6 位以上字母与数字组合" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">当前密码</span><input type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="请输入当前密码" className={INPUT_CLASS} /></label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">新密码（不少于 6 位）</span>
          <div className="relative">
            <input type={showNew ? 'text' : 'password'} required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="请输入新密码" className={`${INPUT_CLASS} pr-10`} />
            <button type="button" onClick={() => setShowNew((v) => !v)} aria-label={showNew ? '隐藏新密码' : '显示新密码'} className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg inline-flex items-center justify-center text-text-muted hover:text-text-primary cursor-pointer">
              {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">确认新密码</span><input type="password" required minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="请再次输入新密码" className={INPUT_CLASS} /></label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button type="submit" loading={saving} icon={<KeyRound className="h-4 w-4" />}>保存新密码</Button>
        </div>
      </form>
    </Modal>
  );
}
