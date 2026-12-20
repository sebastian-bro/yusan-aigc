// Mobile-only compact header bar (hidden on md+) with brand, quota pill, theme switch, and account menu.
import type { SiteBranding, UserProfile } from '@yusan/shared';
import { ChevronDown, Film, UserCircle2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatOralEditQuotaLabel, formatVideoQuotaLabel } from '../../stores/auth.store';
import { SiteBrandLogo } from '../ui/BrandEmblem';
import { ThemeModeToggle } from '../ui/ThemeControls';
import { AccountMenuPopover, useMenuDismiss } from './SidebarAccountPanel';

export interface MobileHeaderBarProps {
  branding: SiteBranding;
  user: UserProfile;
  onGoStudio: () => void;
  onOpenQuota: () => void;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}

function MobileAccountMenu(props: {
  user: UserProfile;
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
        onClick={() => setOpen((v) => !v)}
        className="h-9 px-2 rounded-xl border border-border-subtle bg-surface hover:bg-hover inline-flex items-center gap-1 text-xs font-medium text-text-primary cursor-pointer"
      >
        <UserCircle2 className="h-4 w-4 text-primary shrink-0" />
        <ChevronDown className="h-3 w-3 text-text-muted shrink-0" />
      </button>
      {open && (
        <AccountMenuPopover user={props.user} placementClass="right-0 mt-2" onClose={() => setOpen(false)} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
      )}
    </div>
  );
}

export function MobileHeaderBar(props: MobileHeaderBarProps) {
  const videoShort = props.user.videoQuotaUnlimited ? '不限' : `${props.user.videoQuotaRemaining}`;
  const oralShort = props.user.oralEditQuotaUnlimited ? '不限' : `${props.user.oralEditQuotaRemaining}`;
  const compactQuota = `视频 ${videoShort} · 口播 ${oralShort}`;
  const quotaTip = `${formatVideoQuotaLabel(props.user)} · ${formatOralEditQuotaLabel(props.user)} · 点击查看账本`;
  return (
    <header className="md:hidden sticky top-0 z-30 h-14 bg-surface/95 backdrop-blur border-b border-border-subtle px-3 flex items-center justify-between gap-2">
      <button type="button" onClick={props.onGoStudio} className="inline-flex items-center gap-2 text-left cursor-pointer min-w-0">
        <SiteBrandLogo logoUrl={props.branding.logoUrl} siteName={props.branding.siteName} size={30} />
        <span className="text-sm font-bold text-text-primary truncate max-w-[96px]">{props.branding.siteName}</span>
      </button>
      <div className="flex items-center gap-1.5 shrink-0">
        <button type="button" onClick={props.onOpenQuota} title={quotaTip} aria-label={quotaTip} className="h-9 px-2 rounded-xl bg-primary-soft border border-primary-border text-primary text-[11px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 max-w-[144px] cursor-pointer">
          <Film className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{compactQuota}</span>
        </button>
        <ThemeModeToggle compact />
        <MobileAccountMenu user={props.user} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
      </div>
    </header>
  );
}
