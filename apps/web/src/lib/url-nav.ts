// Pure URL pathname/query parser and History API sync helpers for refresh-safe 5-step SPA routing.
import {
  STUDIO_STEP_META,
  type AdminTabId,
  type NavTab,
  type StudioStepId,
} from '../components/layout/nav-types';

export type { AdminTabId, StudioStepId };
export type WorkFilter = 'ALL' | 'UNSEEN' | 'PROCESSING' | 'STARRED';

export interface AppLocationState {
  tab: NavTab;
  studioStep: StudioStepId;
  adminTab: AdminTabId;
  worksFilter: WorkFilter;
}

const VALID_STUDIO_STEPS: readonly StudioStepId[] = STUDIO_STEP_META.map((s) => s.id);
const VALID_ADMIN_TABS: readonly AdminTabId[] = ['channels', 'users', 'menus', 'branding', 'security'];
const VALID_WORK_FILTERS: readonly WorkFilter[] = ['ALL', 'UNSEEN', 'PROCESSING', 'STARRED'];

const DEFAULT_LOCATION: AppLocationState = {
  tab: 'studio',
  studioStep: 'template',
  adminTab: 'channels',
  worksFilter: 'ALL',
};

function isStudioStep(value: string): value is StudioStepId {
  return (VALID_STUDIO_STEPS as readonly string[]).includes(value);
}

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

  if (head === 'oral-edit') {
    return { tab: 'oral-edit', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' };
  }
  if (head === 'works') {
    const rawFilter = new URLSearchParams(search).get('filter')?.toUpperCase() ?? 'ALL';
    const worksFilter: WorkFilter = isWorkFilter(rawFilter) ? rawFilter : 'ALL';
    return { tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter };
  }
  if (head === 'admin') {
    const sub = (segments[1] ?? '').toLowerCase();
    const adminTab: AdminTabId = isAdminTab(sub) ? sub : 'channels';
    return { tab: 'admin', studioStep: 'template', adminTab, worksFilter: 'ALL' };
  }
  if (head === 'studio') {
    const sub = (segments[1] ?? '').toLowerCase();
    const studioStep: StudioStepId = isStudioStep(sub) ? sub : 'template';
    return { tab: 'studio', studioStep, adminTab: 'channels', worksFilter: 'ALL' };
  }
  return { ...DEFAULT_LOCATION };
}

export function buildAppPath(state: AppLocationState): string {
  if (state.tab === 'oral-edit') {
    return '/oral-edit';
  }
  if (state.tab === 'works') {
    return state.worksFilter === 'ALL' ? '/works' : `/works?filter=${state.worksFilter}`;
  }
  if (state.tab === 'admin') {
    return `/admin/${state.adminTab}`;
  }
  return state.studioStep === 'template' ? '/studio' : `/studio/${state.studioStep}`;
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
