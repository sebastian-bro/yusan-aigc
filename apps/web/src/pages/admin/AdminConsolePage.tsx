// Admin Console shell (ADMIN role ONLY) with minimalist PC module header and mobile-only sub-tabs.
import { Cpu, Palette, ShieldAlert, SlidersHorizontal, Users } from 'lucide-react';
import { ADMIN_MODULE_META, type AdminTabId } from '../../components/layout/nav-types';
import { Tabs, type TabOption } from '../../components/ui/Tabs';
import { AdminBrandingTab } from './AdminBrandingTab';
import { AdminChannelsTab } from './AdminChannelsTab';
import { AdminMenusTemplatesTab } from './AdminMenusTemplatesTab';
import { AdminSecurityPurgeTab } from './AdminSecurityPurgeTab';
import { AdminUsersTab } from './AdminUsersTab';

export type { AdminTabId };

const ADMIN_TABS: readonly TabOption<AdminTabId>[] = ADMIN_MODULE_META.map((m) => ({
  id: m.id,
  label: m.label,
}));

function ModuleHeaderIcon({ id }: { id: AdminTabId }) {
  if (id === 'channels') return <Cpu className="h-5 w-5 text-primary" />;
  if (id === 'users') return <Users className="h-5 w-5 text-primary" />;
  if (id === 'menus') return <SlidersHorizontal className="h-5 w-5 text-primary" />;
  if (id === 'branding') return <Palette className="h-5 w-5 text-primary" />;
  return <ShieldAlert className="h-5 w-5 text-primary" />;
}

export function AdminConsolePage({
  activeTab,
  onSelectTab,
  onFactoryReset,
}: {
  activeTab: AdminTabId;
  onSelectTab: (tab: AdminTabId) => void;
  onFactoryReset: () => void;
}) {
  const current = ADMIN_MODULE_META.find((m) => m.id === activeTab) ?? ADMIN_MODULE_META[0]!;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <span className="h-10 w-10 rounded-xl bg-primary-soft border border-primary-border inline-flex items-center justify-center shrink-0">
            <ModuleHeaderIcon id={current.id} />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-text-primary leading-tight">{current.label}</h1>
            <p className="text-xs text-text-muted mt-1 leading-relaxed">{current.subtitle}</p>
          </div>
        </div>
        <div className="md:hidden w-full min-w-0 max-w-full">
          <Tabs items={ADMIN_TABS} activeId={activeTab} onChange={onSelectTab} />
        </div>
      </div>

      {activeTab === 'channels' && <AdminChannelsTab />}
      {activeTab === 'users' && <AdminUsersTab />}
      {activeTab === 'menus' && <AdminMenusTemplatesTab />}
      {activeTab === 'branding' && <AdminBrandingTab />}
      {activeTab === 'security' && <AdminSecurityPurgeTab onFactoryReset={onFactoryReset} />}
    </div>
  );
}
