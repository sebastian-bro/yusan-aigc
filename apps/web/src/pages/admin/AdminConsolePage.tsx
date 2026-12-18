// Admin Console shell (ADMIN role ONLY) with 5 focused management modules.
import { useState } from 'react';
import { Tabs, type TabOption } from '../../components/ui/Tabs';
import { AdminBrandingTab } from './AdminBrandingTab';
import { AdminChannelsTab } from './AdminChannelsTab';
import { AdminMenusTemplatesTab } from './AdminMenusTemplatesTab';
import { AdminSecurityPurgeTab } from './AdminSecurityPurgeTab';
import { AdminUsersTab } from './AdminUsersTab';

export type AdminTabId = 'channels' | 'users' | 'menus' | 'branding' | 'security';

const ADMIN_TABS: readonly TabOption<AdminTabId>[] = [
  { id: 'channels', label: 'API 模型配置' },
  { id: 'users', label: '用户与次数管理' },
  { id: 'menus', label: '内置模板与菜单' },
  { id: 'branding', label: '网站与品牌配置' },
  { id: 'security', label: '安全与一键销毁' },
];

export function AdminConsolePage({ onFactoryReset }: { onFactoryReset: () => void }) {
  const [tab, setTab] = useState<AdminTabId>('channels');

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-border-subtle rounded-2xl px-5 py-3.5 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-text-primary">管理员控制台</h1>
          <p className="text-xs text-text-muted mt-0.5">
            全局多模型配置 · 用户开户与次数分配 · 内置模板菜单 · 网站品牌 Logo · 安全销毁
          </p>
        </div>
        <Tabs items={ADMIN_TABS} activeId={tab} onChange={setTab} />
      </div>

      {tab === 'channels' && <AdminChannelsTab />}
      {tab === 'users' && <AdminUsersTab />}
      {tab === 'menus' && <AdminMenusTemplatesTab />}
      {tab === 'branding' && <AdminBrandingTab />}
      {tab === 'security' && <AdminSecurityPurgeTab onFactoryReset={onFactoryReset} />}
    </div>
  );
}
