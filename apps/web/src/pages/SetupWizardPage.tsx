// One-time first-boot setup wizard generating a CSPRNG admin password and closing /setup upon confirmation.
import { APP_VERSION, DEFAULT_SITE_NAME, type AuthSession } from '@yusan/shared';
import { AlertTriangle, Copy, Eye, EyeOff, RefreshCw, Rocket } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { BrandEmblem } from '../components/ui/BrandEmblem';
import { Button } from '../components/ui/Button';
import { PaletteSwatches, ThemeModeToggle } from '../components/ui/ThemeControls';
import { publicApi } from '../lib/api-endpoints';
import { copyTextToClipboard } from '../lib/clipboard';
import { resolveFriendlyErrorZh } from '../lib/error-mapper';
import { useAuthStore } from '../stores/auth.store';
import { useThemeStore } from '../stores/theme.store';
import { notifyToast } from '../stores/toast.store';

export interface SetupWizardPageProps {
  onInitialized: (session: AuthSession) => void;
}

const INPUT_CLASS =
  'w-full h-10 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '!@#$%^&*_-+=';
const ALL_CHARS = `${UPPER_CHARS}${LOWER_CHARS}${DIGIT_CHARS}${SYMBOL_CHARS}`;

function pickRandomChar(pool: string): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return pool[(buf[0] ?? 0) % pool.length] ?? pool[0]!;
}

export function generateStrongPassword(length = 16): string {
  const chars = [
    pickRandomChar(UPPER_CHARS),
    pickRandomChar(LOWER_CHARS),
    pickRandomChar(DIGIT_CHARS),
    pickRandomChar(SYMBOL_CHARS),
  ];
  while (chars.length < length) {
    chars.push(pickRandomChar(ALL_CHARS));
  }
  const shuffleBuf = new Uint32Array(chars.length);
  crypto.getRandomValues(shuffleBuf);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = (shuffleBuf[i] ?? 0) % (i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}

interface SetupFormData {
  siteName: string;
  adminUsername: string;
  adminDisplayName: string;
  adminPassword: string;
}

function SetupWizardHeader({ version }: { version: string }) {
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <BrandEmblem size={42} />
          <div>
            <h1 className="text-xl font-bold text-text-primary">首次部署 · 一次性初始化向导</h1>
            <p className="text-xs text-text-muted mt-0.5">版本 v{version} · 自动生成 CSPRNG 高强度管理员密码</p>
          </div>
        </div>
        <ThemeModeToggle compact />
      </div>
      <div className="p-3.5 rounded-2xl bg-warning-bg border border-warning/30 text-warning text-xs flex items-start gap-2 leading-relaxed">
        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <span>确认启用后初始化入口将关闭且不可再次访问，请先复制妥善保存管理员凭据。</span>
      </div>
    </>
  );
}

function SetupFormFields(props: {
  form: SetupFormData;
  showPassword: boolean;
  onToggleShow: () => void;
  onRegenerate: () => void;
  onCopy: () => void;
  onPatch: (p: Partial<SetupFormData>) => void;
}) {
  return (
    <div className="space-y-3.5">
      <div className="grid sm:grid-cols-2 gap-3.5">
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">网站名称</span><input type="text" required value={props.form.siteName} onChange={(e) => props.onPatch({ siteName: e.target.value })} placeholder={DEFAULT_SITE_NAME} className={INPUT_CLASS} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">管理员称呼</span><input type="text" required value={props.form.adminDisplayName} onChange={(e) => props.onPatch({ adminDisplayName: e.target.value })} placeholder="系统管理员" className={INPUT_CLASS} /></label>
      </div>
      <div className="grid sm:grid-cols-2 gap-3.5">
        <label className="block space-y-1"><span className="text-xs font-medium text-text-secondary">管理员登录账号</span><input type="text" required minLength={2} value={props.form.adminUsername} onChange={(e) => props.onPatch({ adminUsername: e.target.value })} placeholder="admin" className={INPUT_CLASS} /></label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-text-secondary">管理员登录密码</span>
          <div className="relative">
            <input type={props.showPassword ? 'text' : 'password'} required minLength={6} value={props.form.adminPassword} onChange={(e) => props.onPatch({ adminPassword: e.target.value })} className={`${INPUT_CLASS} pr-10 font-mono`} />
            <button type="button" onClick={props.onToggleShow} aria-label={props.showPassword ? '隐藏密码' : '显示密码'} className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg inline-flex items-center justify-center text-text-muted hover:text-text-primary cursor-pointer">
              {props.showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" icon={<Copy className="h-3.5 w-3.5" />} onClick={props.onCopy}>一键复制账号密码</Button>
        <Button variant="outline" size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} onClick={props.onRegenerate}>重新生成强密码</Button>
      </div>
    </div>
  );
}

export function SetupWizardPage({ onInitialized }: SetupWizardPageProps) {
  const branding = useThemeStore((s) => s.branding);
  const setBranding = useThemeStore((s) => s.setBranding);
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const [showPassword, setShowPassword] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState<SetupFormData>(() => ({
    siteName: branding.siteName, adminUsername: 'admin',
    adminDisplayName: '系统管理员', adminPassword: generateStrongPassword(16),
  }));

  const copyCredentials = async () => {
    const ok = await copyTextToClipboard(`账号：${form.adminUsername.trim()}\n密码：${form.adminPassword}`);
    notifyToast(ok ? 'success' : 'error', ok ? '管理员账号密码已复制到剪贴板，请妥善保存' : '复制失败，请手动选中复制');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const cleanName = form.siteName.trim() || DEFAULT_SITE_NAME;
      const session = await publicApi.initSetup({
        adminUsername: form.adminUsername.trim(), adminPassword: form.adminPassword,
        adminDisplayName: form.adminDisplayName.trim() || '系统管理员', siteName: cleanName,
      });
      setBranding({ ...branding, siteName: cleanName });
      notifyToast('success', '初始化已完成，入口已关闭，正在进入创作台！');
      onInitialized(session);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSubmitting(false); }
  };

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-surface border border-border-subtle rounded-3xl shadow-card p-6 sm:p-8 space-y-5">
        <SetupWizardHeader version={version} />
        <form onSubmit={handleSubmit} className="space-y-4">
          <SetupFormFields form={form} showPassword={showPassword} onToggleShow={() => setShowPassword((v) => !v)} onRegenerate={() => setForm((p) => ({ ...p, adminPassword: generateStrongPassword(16) }))} onCopy={copyCredentials} onPatch={(p) => setForm((prev) => ({ ...prev, ...p }))} />
          <div className="space-y-2 pt-1"><span className="text-xs font-medium text-text-secondary">默认品牌主题色系</span><PaletteSwatches showLabels /></div>
          <Button type="submit" size="lg" loading={submitting} icon={<Rocket className="h-4 w-4" />} className="w-full">确认启用并关闭初始化入口</Button>
        </form>
      </div>
    </div>
  );
}
