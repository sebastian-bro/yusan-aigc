// Zustand store managing persisted Light/Dark/System theme mode, 4 palettes, and live SiteBranding.
import {
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  type ResolvedThemeMode,
  type SiteBranding,
  type ThemeMode,
  type ThemePalette,
} from '@yusan/shared';
import { create } from 'zustand';
import {
  THEME_MODE_STORAGE_KEY,
  THEME_PALETTE_STORAGE_KEY,
  applyThemeToDocument,
  isValidThemeMode,
  isValidThemePalette,
  readSystemPrefersDark,
} from '../lib/theme-engine';

const DEFAULT_FAVICON_HREF = '/favicon.svg';

const DEFAULT_BRANDING: SiteBranding = {
  siteName: import.meta.env.VITE_BRAND_NAME || DEFAULT_SITE_NAME,
  siteSubtitle: DEFAULT_SITE_SUBTITLE,
  logoUrl: null,
  defaultThemeMode: 'system',
  defaultThemePalette: 'vermilion',
  footerText: '',
};

interface ThemeState {
  mode: ThemeMode;
  palette: ThemePalette;
  resolvedMode: ResolvedThemeMode;
  branding: SiteBranding;
  setMode: (mode: ThemeMode) => void;
  setPalette: (palette: ThemePalette) => void;
  setBranding: (branding: SiteBranding) => void;
  hydrateBranding: (branding: SiteBranding) => void;
  syncSystemPreference: () => void;
}

function readStoredMode(): ThemeMode {
  if (typeof localStorage === 'undefined') return 'system';
  const raw = localStorage.getItem(THEME_MODE_STORAGE_KEY);
  return isValidThemeMode(raw) ? raw : 'system';
}

function readStoredPalette(): ThemePalette {
  if (typeof localStorage === 'undefined') return 'vermilion';
  const raw = localStorage.getItem(THEME_PALETTE_STORAGE_KEY);
  return isValidThemePalette(raw) ? raw : 'vermilion';
}

function persistAndApply(mode: ThemeMode, palette: ThemePalette): ResolvedThemeMode {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
    localStorage.setItem(THEME_PALETTE_STORAGE_KEY, palette);
  }
  return applyThemeToDocument(mode, palette, readSystemPrefersDark());
}

function syncDocumentTitle(siteName: string, siteSubtitle: string): void {
  if (typeof document === 'undefined') return;
  const cleanName = siteName.trim() || DEFAULT_SITE_NAME;
  const cleanSub = siteSubtitle.trim();
  document.title = cleanSub ? `${cleanName} · ${cleanSub}` : cleanName;
}

function syncDocumentFavicon(logoUrl: string | null | undefined): void {
  if (typeof document === 'undefined') return;
  const head = document.head;
  if (!head) return;
  let link = head.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    head.appendChild(link);
  }
  const cleanUrl = logoUrl?.trim();
  if (cleanUrl) {
    link.href = cleanUrl;
    link.removeAttribute('type');
  } else {
    link.href = DEFAULT_FAVICON_HREF;
    link.type = 'image/svg+xml';
  }
}

const initialMode = readStoredMode();
const initialPalette = readStoredPalette();
const initialResolved = applyThemeToDocument(initialMode, initialPalette, readSystemPrefersDark());

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: initialMode,
  palette: initialPalette,
  resolvedMode: initialResolved,
  branding: DEFAULT_BRANDING,

  setMode: (mode) => {
    const resolvedMode = persistAndApply(mode, get().palette);
    set({ mode, resolvedMode });
  },

  setPalette: (palette) => {
    const resolvedMode = persistAndApply(get().mode, palette);
    set({ palette, resolvedMode });
  },

  setBranding: (branding) => {
    const clean: SiteBranding = {
      ...branding,
      siteName: branding.siteName.trim() || DEFAULT_SITE_NAME,
    };
    set({ branding: clean });
    syncDocumentTitle(clean.siteName, clean.siteSubtitle);
    syncDocumentFavicon(clean.logoUrl);
  },

  hydrateBranding: (branding) => {
    const hasSavedMode =
      typeof localStorage !== 'undefined' && localStorage.getItem(THEME_MODE_STORAGE_KEY) !== null;
    const hasSavedPalette =
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(THEME_PALETTE_STORAGE_KEY) !== null;
    const nextMode = hasSavedMode ? get().mode : branding.defaultThemeMode;
    const nextPalette = hasSavedPalette ? get().palette : branding.defaultThemePalette;
    const resolvedMode = applyThemeToDocument(nextMode, nextPalette, readSystemPrefersDark());
    set({ mode: nextMode, palette: nextPalette, resolvedMode });
    get().setBranding(branding);
  },

  syncSystemPreference: () => {
    const { mode, palette } = get();
    const resolvedMode = applyThemeToDocument(mode, palette, readSystemPrefersDark());
    set({ resolvedMode });
  },
}));
