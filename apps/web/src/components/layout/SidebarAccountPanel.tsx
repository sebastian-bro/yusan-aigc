// Bottom sidebar account panel and shared account dropdown popover with Escape/outside-click dismiss.
import type { UserProfile } from '@yusan/shared';
import { ChevronUp, Film, KeyRound, LogOut, Trash2, UserCircle2 } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { formatOralEditQuotaLabel, formatVideoQuotaLabel } from '../../stores/auth.store';
import { useThemeStore } from '../../stores/theme.store';
import { ThemeModeToggle } from '../ui/ThemeControls';

export interface SidebarAccountPanelProps {
  user: UserProfile;
  version: string;
  collapsed: boolean;
  onOpenQuota: () => void;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}

const MODE_LABEL_ZH = { light: '浅色', dark: '深色', system: '跟随系统' } as const;

export function useMenuDismiss(open: boolean, boxRef: RefObject<HTMLDivElement | null>, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onDocClick); window.removeEventListener('keydown', onKeyDown); };
  }, [open, boxRef, onClose]);
}

export function AccountMenuPopover(props: {
  user: UserProfile;
  placementClass: string;
  onClose: () => void;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}) {
  const trigger = (fn: () => void) => { props.onClose(); fn(); };
  return (
    <div role="menu" className={`absolute w-52 rounded-2xl bg-surface border border-border-subtle shadow-card p-1.5 z-50 ${props.placementClass}`}>
      <div className="px-3 py-2 border-b border-border-subtle mb-1">
        <div className="text-xs font-semibold text-text-primary truncate">{props.user.displayName}</div>
        <div className="text-[11px] text-text-muted truncate">@{props.user.username}</div>
      </div>
      <button type="button" role="menuitem" onClick={() => trigger(props.onOpenPassword)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-text-primary hover:bg-hover inline-flex items-center gap-2 cursor-pointer">
        <KeyRound className="h-3.5 w-3.5 text-text-muted" />
        <span>修改密码</span>
      </button>
      <button type="button" role="menuitem" onClick={() => trigger(props.onOpenPurge)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-danger hover:bg-danger-bg inline-flex items-center gap-2 cursor-pointer">
        <Trash2 className="h-3.5 w-3.5" />
        <span>一键清空我的数据</span>
      </button>
      <button type="button" role="menuitem" onClick={() => trigger(props.onLogout)} className="w-full px-3 py-2 rounded-xl text-left text-xs text-text-secondary hover:bg-hover inline-flex items-center gap-2 cursor-pointer">
        <LogOut className="h-3.5 w-3.5 text-text-muted" />
        <span>退出登录</span>
      </button>
    </div>
  );
}

function SidebarAccountMenu(props: {
  user: UserProfile;
  collapsed: boolean;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, boxRef, () => setOpen(false));

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`账号菜单：${props.user.displayName}`}
        title={props.collapsed ? `${props.user.displayName} (@${props.user.username})` : undefined}
        onClick={() => setOpen((v) => !v)}
        className={`rounded-xl border border-border-subtle bg-elevated hover:bg-hover transition-colors flex items-center cursor-pointer ${props.collapsed ? 'w-10 h-10 mx-auto justify-center px-0' : 'w-full min-h-[40px] justify-between gap-2 px-2.5'}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <UserCircle2 className="h-4 w-4 text-primary shrink-0" />
          {!props.collapsed && (
            <span className="min-w-0 text-left">
              <span className="block text-xs font-semibold text-text-primary truncate">{props.user.displayName}</span>
              <span className="block text-[10px] text-text-muted truncate">@{props.user.username}</span>
            </span>
          )}
        </span>
        {!props.collapsed && <ChevronUp className={`h-3.5 w-3.5 text-text-muted shrink-0 transition-transform ${open ? '' : 'rotate-180'}`} />}
      </button>
      {open && (
        <AccountMenuPopover user={props.user} placementClass="bottom-full left-0 mb-2" onClose={() => setOpen(false)} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
      )}
    </div>
  );
}

export function SidebarAccountPanel(props: SidebarAccountPanelProps) {
  const videoShort = props.user.videoQuotaUnlimited ? '不限' : `${props.user.videoQuotaRemaining}次`;
  const oralShort = props.user.oralEditQuotaUnlimited ? '不限' : `${props.user.oralEditQuotaRemaining}次`;
  const quotaSummary = `视频 ${videoShort} · 口播 ${oralShort}`;
  const quotaTip = `${formatVideoQuotaLabel(props.user)} · ${formatOralEditQuotaLabel(props.user)} · 点击查看账本`;
  const mode = useThemeStore((s) => s.mode);

  return (
    <div className="border-t border-border-subtle p-2.5 space-y-2 shrink-0">
      <button
        type="button"
        onClick={props.onOpenQuota}
        title={quotaTip}
        aria-label={quotaTip}
        className={`rounded-xl bg-primary-soft/80 border border-primary-border text-primary hover:opacity-90 transition-opacity cursor-pointer flex items-center ${props.collapsed ? 'w-10 h-10 mx-auto justify-center px-0' : 'w-full min-h-[40px] justify-between gap-2 px-3 py-2'}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Film className="h-4 w-4 shrink-0" />
          {!props.collapsed && <span className="text-[11px] font-semibold truncate">{quotaSummary}</span>}
        </span>
        {!props.collapsed && <span className="text-[10px] opacity-80 whitespace-nowrap shrink-0">账本</span>}
      </button>
      {props.collapsed ? (
        <div className="flex justify-center">
          <ThemeModeToggle compact className="w-10 h-10 bg-elevated" />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-elevated border border-border-subtle">
          <span className="text-xs text-text-secondary truncate">主题 · {MODE_LABEL_ZH[mode]}</span>
          <ThemeModeToggle compact className="h-8 w-8 bg-surface" />
        </div>
      )}
      <SidebarAccountMenu user={props.user} collapsed={props.collapsed} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
      {!props.collapsed && (
        <div className="px-2 pt-0.5 text-[10px] text-text-muted flex items-center justify-between">
          <span>安全隔离运行</span>
          <span>v{props.version}</span>
        </div>
      )}
    </div>
  );
}
