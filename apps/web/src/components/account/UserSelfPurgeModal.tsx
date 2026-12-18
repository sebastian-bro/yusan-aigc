// Dual-verified Personal Data Self-Purge modal backed by PURGE_CONFIRM_PHRASES.USER_SELF.
import { PURGE_CONFIRM_PHRASES } from '@yusan/shared';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-danger';

export function UserSelfPurgeModal(props: {
  open: boolean;
  purging: boolean;
  onClose: () => void;
  onConfirm: (password: string, confirmPhrase: string) => Promise<void>;
}) {
  const requiredPhrase = PURGE_CONFIRM_PHRASES.USER_SELF;
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || phrase.trim() !== requiredPhrase || props.purging) return;
    await props.onConfirm(password, phrase.trim());
    setPassword('');
    setPhrase('');
  };

  return (
    <Modal
      open={props.open}
      title="一键清空我的全部个人数据"
      subtitle="彻底销毁本人名下所有作品、上传素材、生成图片/视频、封面图与任务记录"
      onClose={props.onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-xl bg-danger-bg text-danger text-xs flex items-start gap-2.5 leading-relaxed">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>此操作不可撤销：将立即清除您上传的素材与生成的图片、视频及历史记录，但保留您的登录账号与剩余视频次数。</span>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">复核当前账号登录密码</span>
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="请输入登录密码" className={INPUT_CLASS} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">请输入确认口令：{requiredPhrase}</span>
          <input type="text" required value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder={requiredPhrase} className={INPUT_CLASS} />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={props.onClose}>取消</Button>
          <Button type="submit" variant="danger" loading={props.purging} disabled={phrase.trim() !== requiredPhrase} icon={<Trash2 className="h-4 w-4" />}>
            确认彻底清空我的数据
          </Button>
        </div>
      </form>
    </Modal>
  );
}
