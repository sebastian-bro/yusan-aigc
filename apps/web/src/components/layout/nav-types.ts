// Navigation tab identifiers for the simplified two-tab user + admin-only layout.
export type NavTab = 'studio' | 'works' | 'admin';

export interface NavTabMeta {
  id: NavTab;
  label: string;
  adminOnly?: boolean;
}

export const NAV_TABS: readonly NavTabMeta[] = [
  { id: 'studio', label: '创作工作台' },
  { id: 'works', label: '我的作品' },
  { id: 'admin', label: '管理后台', adminOnly: true },
];
