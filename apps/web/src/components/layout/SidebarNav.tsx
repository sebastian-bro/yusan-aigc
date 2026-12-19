// Collapsible PC left sidebar navigation with 5-step Studio checklist, direct Admin modules, and account footer.
import { DEFAULT_SITE_SUBTITLE, type SiteBranding, type UserProfile } from '@yusan/shared';
import {
  Cpu,
  Film,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { SiteBrandLogo } from '../ui/BrandEmblem';
import { SidebarAccountPanel } from './SidebarAccountPanel';
import {
  ADMIN_MODULE_META,
  STUDIO_STEP_META,
  type AdminTabId,
  type NavTab,
  type StudioStepId,
} from './nav-types';

const SIDEBAR_STORAGE_KEY = 'yusan_sidebar_collapsed';

export interface SidebarNavProps {
  branding: SiteBranding;
  user: UserProfile;
  version: string;
  activeTab: NavTab;
  activeStudioStep: StudioStepId;
  activeAdminTab: AdminTabId;
  onSelectTab: (tab: NavTab) => void;
  onSelectStudioStep: (step: StudioStepId) => void;
  onSelectAdminTab: (tab: AdminTabId) => void;
  onOpenQuota: () => void;
  onOpenPassword: () => void;
  onOpenPurge: () => void;
  onLogout: () => void;
}

function readInitialCollapsed(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
}

function AdminModuleIcon({ id }: { id: AdminTabId }) {
  if (id === 'channels') return <Cpu className="h-4 w-4 shrink-0" />;
  if (id === 'users') return <Users className="h-4 w-4 shrink-0" />;
  if (id === 'menus') return <SlidersHorizontal className="h-4 w-4 shrink-0" />;
  if (id === 'branding') return <Palette className="h-4 w-4 shrink-0" />;
  return <ShieldAlert className="h-4 w-4 shrink-0" />;
}

function SidebarBrandHeader(props: {
  branding: SiteBranding;
  collapsed: boolean;
  onGoStudio: () => void;
  onToggle: () => void;
}) {
  return (
    <div className={`px-3 py-3.5 border-b border-border-subtle flex items-center shrink-0 ${props.collapsed ? 'flex-col gap-2' : 'justify-between gap-2'}`}>
      <button type="button" onClick={props.onGoStudio} className="inline-flex items-center gap-2.5 text-left cursor-pointer min-w-0">
        <SiteBrandLogo logoUrl={props.branding.logoUrl} siteName={props.branding.siteName} size={34} />
        {!props.collapsed && (
          <div className="min-w-0">
            <div className="text-sm font-bold text-text-primary leading-tight truncate">{props.branding.siteName}</div>
            <div className="text-[11px] text-text-muted leading-tight truncate mt-0.5">{props.branding.siteSubtitle || DEFAULT_SITE_SUBTITLE}</div>
          </div>
        )}
      </button>
      <button
        type="button"
        onClick={props.onToggle}
        title={props.collapsed ? '展开侧边栏' : '收起侧边栏'}
        aria-label={props.collapsed ? '展开侧边栏' : '收起侧边栏'}
        className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-hover shrink-0 cursor-pointer"
      >
        {props.collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      </button>
    </div>
  );
}

function StudioStepChecklist({
  activeStep,
  onSelectStep,
}: {
  activeStep: StudioStepId;
  onSelectStep: (step: StudioStepId) => void;
}) {
  const activeIdx = STUDIO_STEP_META.findIndex((s) => s.id === activeStep);
  return (
    <div className="ml-4 pl-3 border-l border-border-subtle space-y-1 mt-1.5">
      {STUDIO_STEP_META.map((step, idx) => {
        const isCurrent = step.id === activeStep;
        const isPast = idx < activeIdx;
        return (
          <button
            key={step.id}
            type="button"
            aria-current={isCurrent ? 'step' : undefined}
            onClick={() => onSelectStep(step.id)}
            className={`w-full min-h-[32px] px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center gap-2 transition-colors cursor-pointer ${
              isCurrent ? 'bg-primary-soft text-primary font-semibold' : 'text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
          >
            <span className={`h-4 w-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${isCurrent ? 'bg-primary text-primary-fg' : isPast ? 'bg-success-bg text-success' : 'bg-muted text-text-muted'}`}>
              {step.order}
            </span>
            <span className="truncate">{step.shortTitle}</span>
          </button>
        );
      })}
    </div>
  );
}

function StudioSidebarSection(props: {
  collapsed: boolean;
  activeTab: NavTab;
  activeStudioStep: StudioStepId;
  onSelectTab: (tab: NavTab) => void;
  onSelectStudioStep: (step: StudioStepId) => void;
}) {
  const studioActive = props.activeTab === 'studio';
  const worksActive = props.activeTab === 'works';
  const itemCls = (active: boolean) =>
    `w-full min-h-[40px] rounded-xl text-xs font-medium flex items-center transition-colors cursor-pointer ${props.collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'} ${
      active ? 'bg-primary-soft text-primary font-semibold border border-primary-border' : 'text-text-secondary hover:bg-hover hover:text-text-primary border border-transparent'
    }`;
  return (
    <div className="space-y-1">
      {!props.collapsed && <div className="px-2.5 pb-1 text-[11px] font-semibold text-text-muted">创作中心</div>}
      <div>
        <button type="button" title={props.collapsed ? '创作工作台' : undefined} aria-current={studioActive ? 'page' : undefined} onClick={() => props.onSelectTab('studio')} className={itemCls(studioActive)}>
          <Sparkles className="h-4 w-4 shrink-0" />
          {!props.collapsed && <span className="truncate">创作工作台</span>}
        </button>
        {studioActive && !props.collapsed && (
          <StudioStepChecklist activeStep={props.activeStudioStep} onSelectStep={props.onSelectStudioStep} />
        )}
      </div>
      <button type="button" title={props.collapsed ? '我的作品' : undefined} aria-current={worksActive ? 'page' : undefined} onClick={() => props.onSelectTab('works')} className={itemCls(worksActive)}>
        <Film className="h-4 w-4 shrink-0" />
        {!props.collapsed && <span className="truncate">我的作品</span>}
      </button>
    </div>
  );
}

function AdminSidebarSection(props: {
  collapsed: boolean;
  activeTab: NavTab;
  activeAdminTab: AdminTabId;
  onSelectAdminTab: (tab: AdminTabId) => void;
}) {
  return (
    <div className="space-y-1">
      {props.collapsed ? <div className="mx-2 my-2 border-t border-border-subtle" /> : <div className="px-2.5 pb-1 text-[11px] font-semibold text-text-muted">管理后台</div>}
      {ADMIN_MODULE_META.map((item) => {
        const active = props.activeTab === 'admin' && props.activeAdminTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={props.collapsed ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            onClick={() => props.onSelectAdminTab(item.id)}
            className={`w-full min-h-[38px] rounded-xl text-xs font-medium flex items-center transition-colors cursor-pointer ${props.collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'} ${
              active ? 'bg-primary-soft text-primary font-semibold border border-primary-border' : 'text-text-secondary hover:bg-hover hover:text-text-primary border border-transparent'
            }`}
          >
            <AdminModuleIcon id={item.id} />
            {!props.collapsed && <span className="truncate">{item.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof localStorage !== 'undefined') localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      return next;
    });
  };

  return (
    <aside aria-label="主导航侧边栏" className={`hidden md:flex flex-col sticky top-0 h-screen shrink-0 bg-surface border-r border-border-subtle transition-[width] duration-200 z-30 ${collapsed ? 'w-[72px]' : 'w-[244px]'}`}>
      <SidebarBrandHeader branding={props.branding} collapsed={collapsed} onGoStudio={() => props.onSelectTab('studio')} onToggle={toggleCollapsed} />
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        <StudioSidebarSection collapsed={collapsed} activeTab={props.activeTab} activeStudioStep={props.activeStudioStep} onSelectTab={props.onSelectTab} onSelectStudioStep={props.onSelectStudioStep} />
        {props.user.role === 'ADMIN' && (
          <AdminSidebarSection collapsed={collapsed} activeTab={props.activeTab} activeAdminTab={props.activeAdminTab} onSelectAdminTab={props.onSelectAdminTab} />
        )}
      </nav>
      <SidebarAccountPanel user={props.user} version={props.version} collapsed={collapsed} onOpenQuota={props.onOpenQuota} onOpenPassword={props.onOpenPassword} onOpenPurge={props.onOpenPurge} onLogout={props.onLogout} />
    </aside>
  );
}
