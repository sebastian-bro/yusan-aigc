// Pure URL pathname/query parser and History API sync helpers for refresh-safe SPA routing.
import type { NavTab } from '../components/layout/nav-types';

export type AdminTabId = 'channels' | 'users' | 'menus' | 'branding' | 'security';
export type WorkFilter = 'ALL' | 'UNSEEN' | 'PROCESSING' | 'STARRED';

export interface AppLocationState {
  tab: NavTab;
  adminTab: AdminTabId;
  worksFilter: WorkFilter;
}

const VALID_ADMIN_TABS: readonly AdminTabId[] = ['channels', 'users', 'menus', 'branding', 'security'];
const VALID_WORK_FILTERS: readonly WorkFilter[] = ['ALL', 'UNSEEN', 'PROCESSING', 'STARRED'];

const DEFAULT_LOCATION: AppLocationState = {
  tab: 'studio',
  adminTab: 'channels',
  worksFilter: 'ALL',
};

function isAdminTab(value: string): value is AdminTabId {
  return (VALID_ADMIN_TABS as readonly string[]).includes(value);
}

function isWorkFilter(value: string): value is WorkFilter {
  return (VALID_WORK_FILTERS as readonly string[]).includes(value);
}

export function parseAppLocation(pathname: string, search = ''): AppLocationState {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);
  const head = (segments[0] ?? '').toLowerCase();

  if (head === 'works') {
    const rawFilter = new URLSearchParams(search).get('filter')?.toUpperCase() ?? 'ALL';
    const worksFilter: WorkFilter = isWorkFilter(rawFilter) ? rawFilter : 'ALL';
    return { tab: 'works', adminTab: 'channels', worksFilter };
  }
  if (head === 'admin') {
    const sub = (segments[1] ?? '').toLowerCase();
    const adminTab: AdminTabId = isAdminTab(sub) ? sub : 'channels';
    return { tab: 'admin', adminTab, worksFilter: 'ALL' };
  }
  return { ...DEFAULT_LOCATION };
}

export function buildAppPath(state: AppLocationState): string {
  if (state.tab === 'works') {
    return state.worksFilter === 'ALL' ? '/works' : `/works?filter=${state.worksFilter}`;
  }
  if (state.tab === 'admin') {
    return `/admin/${state.adminTab}`;
  }
  return '/studio';
}

export function readAppLocation(): AppLocationState {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_LOCATION };
  }
  return parseAppLocation(window.location.pathname, window.location.search);
}

export function writeAppLocation(state: AppLocationState, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined' || !window.history) {
    return;
  }
  const nextUrl = buildAppPath(state);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (currentUrl === nextUrl) {
    return;
  }
  if (mode === 'replace') {
    window.history.replaceState(null, '', nextUrl);
  } else {
    window.history.pushState(null, '', nextUrl);
  }
}
