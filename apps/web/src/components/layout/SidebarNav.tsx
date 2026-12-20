// Collapsible PC left sidebar navigation with divider toggle, 5-step rail, direct Admin modules, and account footer.
import { DEFAULT_SITE_SUBTITLE, type SiteBranding, type UserProfile } from '@yusan/shared';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Film,
  Palette,
  Scissors,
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

function navItemClass(collapsed: boolean, active: boolean): string {
  const layout = collapsed ? 'w-10 h-10 mx-auto justify-center px-0' : 'w-full min-h-[40px] gap-2.5 px-3';
  const tone = active
    ? 'bg-primary-soft text-primary font-semibold border border-primary-border'
    : 'text-text-secondary hover:bg-hover hover:text-text-primary border border-transparent';
  return `rounded-xl text-xs font-medium flex items-center transition-colors cursor-pointer ${layout} ${tone}`;
}

function SidebarBrandHeader(props: { branding: SiteBranding; collapsed: boolean; onGoStudio: () => void }) {
  return (
    <div className={`h-16 px-3 border-b border-border-subtle flex items-center shrink-0 ${props.collapsed ? 'justify-center' : 'justify-start'}`}>
      <button type="button" onClick={props.onGoStudio} title={props.collapsed ? props.branding.siteName : undefined} className="inline-flex items-center gap-2.5 text-left cursor-pointer min-w-0">
        <SiteBrandLogo logoUrl={props.branding.logoUrl} siteName={props.branding.siteName} size={34} />
        {!props.collapsed && (
          <div className="min-w-0">
            <div className="text-sm font-bold text-text-primary leading-tight truncate">{props.branding.siteName}</div>
            <div className="text-[11px] text-text-muted leading-tight truncate mt-0.5">{props.branding.siteSubtitle || DEFAULT_SITE_SUBTITLE}</div>
          </div>
        )}
      </button>
    </div>
  );
}

function CollapsedStepRail({ activeStep, onSelectStep }: { activeStep: StudioStepId; onSelectStep: (step: StudioStepId) => void }) {
  return (
    <div className="w-10 mx-auto py-1.5 rounded-xl bg-elevated/70 border border-border-subtle flex flex-col items-center gap-1.5 mt-1.5">
      {STUDIO_STEP_META.map((step) => {
        const isCurrent = step.id === activeStep;
        const tip = `第 ${step.order} 步 · ${step.shortTitle}`;
        return (
          <button
            key={step.id}
            type="button"
            title={tip}
            aria-label={tip}
            aria-current={isCurrent ? 'step' : undefined}
            onClick={() => onSelectStep(step.id)}
            className={`h-6 w-6 rounded-full text-[11px] font-bold inline-flex items-center justify-center transition-colors cursor-pointer ${
              isCurrent ? 'bg-primary text-primary-fg shadow-sm ring-2 ring-primary/25' : 'bg-muted text-text-secondary hover:bg-hover hover:text-text-primary'
            }`}
          >
            {step.order}
          </button>
        );
      })}
    </div>
  );
}

function StudioStepChecklist({ collapsed, activeStep, onSelectStep }: { collapsed: boolean; activeStep: StudioStepId; onSelectStep: (step: StudioStepId) => void }) {
  if (collapsed) return <CollapsedStepRail activeStep={activeStep} onSelectStep={onSelectStep} />;
  return (
    <div className="ml-4 pl-3 border-l border-border-subtle space-y-1 mt-1.5">
      {STUDIO_STEP_META.map((step) => {
        const isCurrent = step.id === activeStep;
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
            <span className={`h-4 w-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${isCurrent ? 'bg-primary text-primary-fg' : 'bg-muted text-text-secondary'}`}>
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
  const oralActive = props.activeTab === 'oral-edit';
  const worksActive = props.activeTab === 'works';
  return (
    <div className="space-y-1.5">
      {!props.collapsed && <div className="px-2.5 pb-0.5 text-[11px] font-semibold text-text-muted">创作中心</div>}
      <div>
        <button type="button" title={props.collapsed ? '创作工作台' : undefined} aria-current={studioActive ? 'page' : undefined} onClick={() => props.onSelectTab('studio')} className={navItemClass(props.collapsed, studioActive)}>
          <Sparkles className="h-4 w-4 shrink-0" />
          {!props.collapsed && <span className="truncate">创作工作台</span>}
        </button>
        {studioActive && (
          <StudioStepChecklist collapsed={props.collapsed} activeStep={props.activeStudioStep} onSelectStep={props.onSelectStudioStep} />
        )}
      </div>
      <button type="button" title={props.collapsed ? '口播剪辑' : undefined} aria-current={oralActive ? 'page' : undefined} onClick={() => props.onSelectTab('oral-edit')} className={navItemClass(props.collapsed, oralActive)}>
        <Scissors className="h-4 w-4 shrink-0" />
        {!props.collapsed && <span className="truncate">口播剪辑</span>}
      </button>
      <button type="button" title={props.collapsed ? '我的作品' : undefined} aria-current={worksActive ? 'page' : undefined} onClick={() => props.onSelectTab('works')} className={navItemClass(props.collapsed, worksActive)}>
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
    <div className="space-y-1.5">
      {props.collapsed ? <div className="mx-3 my-2 border-t border-border-subtle" /> : <div className="px-2.5 pb-0.5 text-[11px] font-semibold text-text-muted">管理后台</div>}
      {ADMIN_MODULE_META.map((item) => {
        const active = props.activeTab === 'admin' && props.activeAdminTab === item.id;
        return (
          <button key={item.id} type="button" title={props.collapsed ? item.label : undefined} aria-current={active ? 'page' : undefined} onClick={() => props.onSelectAdminTab(item.id)} className={navItemClass(props.collapsed, active)}>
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
      <button
        type="button"
        onClick={toggleCollapsed}
        title={collapsed ? '展开侧边栏' : '收起侧边栏'}
        aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        className="absolute -right-3 top-5 z-40 h-6 w-6 rounded-full bg-surface border border-border-strong shadow-card ring-2 ring-canvas text-text-secondary hover:text-primary hover:border-primary inline-flex items-center justify-center transition-colors cursor-pointer"
      >
        {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
      </button>
      <SidebarBrandHeader branding={props.branding} collapsed={collapsed} onGoStudio={() => props.onSelectTab('studio')} />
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
