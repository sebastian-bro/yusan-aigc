// Login-only authentication page rendering live SiteBranding name/logo with zero public registration.
import { APP_VERSION, DEFAULT_SITE_SUBTITLE, type AuthSession } from '@yusan/shared';
import { Eye, EyeOff, LogIn, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { SiteBrandLogo } from '../components/ui/BrandEmblem';
import { Button } from '../components/ui/Button';
import { PaletteSwatches, ThemeModeToggle } from '../components/ui/ThemeControls';
import { authApi } from '../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../lib/error-mapper';
import { useAuthStore } from '../stores/auth.store';
import { useThemeStore } from '../stores/theme.store';
import { notifyToast } from '../stores/toast.store';

export interface AuthPageProps {
  onAuthenticated: (session: AuthSession) => void;
}

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-xl bg-elevated border border-border-subtle text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-ring';

function LoginFormBox(props: {
  username: string;
  password: string;
  submitting: boolean;
  onUsername: (v: string) => void;
  onPassword: (v: string) => void;
  onSubmit: (e: FormEvent) => void;
}) {
  const [showPwd, setShowPwd] = useState(false);
  return (
    <form onSubmit={props.onSubmit} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-text-secondary">登录账号</span>
        <input type="text" required autoComplete="username" value={props.username} onChange={(e) => props.onUsername(e.target.value)} placeholder="请输入管理员分配的登录账号" className={INPUT_CLASS} />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-text-secondary">登录密码</span>
        <div className="relative">
          <input type={showPwd ? 'text' : 'password'} required autoComplete="current-password" value={props.password} onChange={(e) => props.onPassword(e.target.value)} placeholder="请输入登录密码" className={`${INPUT_CLASS} pr-10`} />
          <button type="button" onClick={() => setShowPwd((v) => !v)} aria-label={showPwd ? '隐藏密码' : '显示密码'} className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg inline-flex items-center justify-center text-text-muted hover:text-text-primary cursor-pointer">
            {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>
      <Button type="submit" size="lg" loading={props.submitting} icon={<LogIn className="h-4 w-4" />} className="w-full">
        登录进入创作台
      </Button>
    </form>
  );
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const branding = useThemeStore((s) => s.branding);
  const version = useAuthStore((s) => s.bootstrap?.version ?? APP_VERSION);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password || submitting) return;
    setSubmitting(true);
    try {
      const session = await authApi.login({ username: username.trim(), password });
      notifyToast('success', `欢迎回来，${session.user.displayName}`);
      onAuthenticated(session);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSubmitting(false); }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col justify-between p-4">
      <div className="flex justify-end items-center gap-2 max-w-5xl w-full mx-auto pt-2">
        <PaletteSwatches />
        <ThemeModeToggle compact />
      </div>
      <div className="w-full max-w-md mx-auto bg-surface border border-border-subtle rounded-3xl shadow-card p-7 sm:p-8 space-y-6 my-8">
        <div className="flex flex-col items-center text-center space-y-3">
          <SiteBrandLogo logoUrl={branding.logoUrl} siteName={branding.siteName} size={56} />
          <div>
            <h1 className="text-xl font-bold text-text-primary">{branding.siteName}</h1>
            <p className="text-xs text-text-muted mt-1">{branding.siteSubtitle || DEFAULT_SITE_SUBTITLE}</p>
          </div>
        </div>
        <LoginFormBox username={username} password={password} submitting={submitting} onUsername={setUsername} onPassword={setPassword} onSubmit={(e) => void handleSubmit(e)} />
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-text-muted pt-1">
          <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
          <span>账号由管理员统一开通与分配次数，如需账号请联系管理员</span>
        </div>
      </div>
      <footer className="text-center text-[11px] text-text-muted pb-3">
        {branding.footerText || `${branding.siteName} · ${DEFAULT_SITE_SUBTITLE}`} · v{version}
      </footer>
    </div>
  );
}
