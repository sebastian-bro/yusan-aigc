// Admin Console shell (ADMIN role ONLY) with URL-controlled 5-module sub-tab navigation.
import { Tabs, type TabOption } from '../../components/ui/Tabs';
import type { AdminTabId } from '../../lib/url-nav';
import { AdminBrandingTab } from './AdminBrandingTab';
import { AdminChannelsTab } from './AdminChannelsTab';
import { AdminMenusTemplatesTab } from './AdminMenusTemplatesTab';
import { AdminSecurityPurgeTab } from './AdminSecurityPurgeTab';
import { AdminUsersTab } from './AdminUsersTab';

export type { AdminTabId };

const ADMIN_TABS: readonly TabOption<AdminTabId>[] = [
  { id: 'channels', label: 'API 模型配置' },
  { id: 'users', label: '用户与次数管理' },
  { id: 'menus', label: '内置模板与菜单' },
  { id: 'branding', label: '网站与品牌配置' },
  { id: 'security', label: '安全与一键销毁' },
];

export function AdminConsolePage({
  activeTab,
  onSelectTab,
  onFactoryReset,
}: {
  activeTab: AdminTabId;
  onSelectTab: (tab: AdminTabId) => void;
  onFactoryReset: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border-subtle rounded-2xl px-4 sm:px-5 py-3.5 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-text-primary">管理员控制台</h1>
          <p className="text-xs text-text-muted mt-0.5">
            全局多模型配置 · 用户开户与次数分配 · 内置模板菜单 · 网站品牌 Logo · 安全销毁
          </p>
        </div>
        <div className="w-full lg:w-auto min-w-0 max-w-full">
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
