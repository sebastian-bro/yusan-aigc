// Ultra-clean top navigation bar with live SiteBranding logo, 2 user tabs (+ Admin), quota pill, and user menu.
import { DEFAULT_SITE_SUBTITLE, type SiteBranding, type UserProfile } from '@yusan/shared';
import { ChevronDown, Film, KeyRound, LogOut, ShieldCheck, Sparkles, Trash2, UserCircle2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatVideoQuotaLabel } from '../../stores/auth.store';
import { SiteBrandLogo } from '../ui/BrandEmblem';
import { ThemeModeToggle } from '../ui/ThemeControls';
import { NAV_TABS, type NavTab } from './nav-types';

export interface TopNavBarProps {
  branding: SiteBranding;
  user: UserProfile;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenQuota: () => void;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}

function UserAccountDropdown(props: {
  user: UserProfile;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const trigger = (fn: () => void) => { setOpen(false); fn(); };

  return (
    <div ref={boxRef} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="h-9 px-2.5 rounded-xl border border-border-subtle bg-surface hover:bg-hover inline-flex items-center gap-1.5 text-xs font-medium text-text-primary cursor-pointer">
        <UserCircle2 className="h-4 w-4 text-primary shrink-0" />
        <span className="max-w-[92px] truncate hidden sm:inline">{props.user.displayName}</span>
        <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-48 rounded-2xl bg-surface border border-border-subtle shadow-card p-1.5 z-50">
          <div className="px-3 py-2 border-b border-border-subtle mb-1">
            <div className="text-xs font-semibold text-text-primary truncate">{props.user.displayName}</div>
            <div className="text-[11px] text-text-muted truncate">@{props.user.username}</div>
          </div>
          <button type="button" onClick={() => trigger(props.onOpenPassword)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-text-primary hover:bg-hover inline-flex items-center gap-2 cursor-pointer"><KeyRound className="h-3.5 w-3.5 text-text-muted" /><span>修改密码</span></button>
          <button type="button" onClick={() => trigger(props.onOpenPurge)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-danger hover:bg-danger-bg inline-flex items-center gap-2 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /><span>一键清空我的数据</span></button>
          <button type="button" onClick={() => trigger(props.onLogout)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-text-secondary hover:bg-hover inline-flex items-center gap-2 cursor-pointer"><LogOut className="h-3.5 w-3.5 text-text-muted" /><span>退出登录</span></button>
        </div>
      )}
    </div>
  );
}

function NavIcon({ id }: { id: NavTab }) {
  if (id === 'studio') return <Sparkles className="h-3.5 w-3.5" />;
  if (id === 'works') return <Film className="h-3.5 w-3.5" />;
  return <ShieldCheck className="h-3.5 w-3.5" />;
}

function DesktopNavTabs({ isAdmin, activeTab, onSelectTab }: { isAdmin: boolean; activeTab: NavTab; onSelectTab: (tab: NavTab) => void }) {
  const tabs = NAV_TABS.filter((item) => !item.adminOnly || isAdmin);
  return (
    <nav className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-muted border border-border-subtle">
      {tabs.map((item) => (
        <button key={item.id} type="button" onClick={() => onSelectTab(item.id)} className={`px-4 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === item.id ? 'bg-surface text-primary shadow-sm' : 'text-text-secondary hover:text-text-primary'}`}>
          <NavIcon id={item.id} />
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function TopNavBar(props: TopNavBarProps) {
  const quotaLabel = formatVideoQuotaLabel(props.user);
  return (
    <header className="sticky top-0 z-30 h-16 bg-surface/95 backdrop-blur border-b border-border-subtle">
      <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
        <button type="button" onClick={() => props.onSelectTab('studio')} className="inline-flex items-center gap-2.5 text-left cursor-pointer shrink-0">
          <SiteBrandLogo logoUrl={props.branding.logoUrl} siteName={props.branding.siteName} size={34} />
          <div className="min-w-0">
            <div className="text-sm font-bold text-text-primary leading-tight truncate max-w-[140px] sm:max-w-[200px]">{props.branding.siteName}</div>
            <div className="text-[11px] text-text-muted leading-tight hidden sm:block truncate max-w-[180px]">{props.branding.siteSubtitle || DEFAULT_SITE_SUBTITLE}</div>
          </div>
        </button>
        <DesktopNavTabs isAdmin={props.user.role === 'ADMIN'} activeTab={props.activeTab} onSelectTab={props.onSelectTab} />
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={props.onOpenQuota} className="h-9 px-3 rounded-xl bg-primary-soft border border-primary-border text-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer">
            <Film className="h-3.5 w-3.5" />
            <span>{quotaLabel}</span>
          </button>
          <ThemeModeToggle compact />
          <UserAccountDropdown user={props.user} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
        </div>
      </div>
    </header>
  );
}
