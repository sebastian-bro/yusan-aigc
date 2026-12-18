// Pure theme token resolution and DOM CSS-variable synchronization backed by @yusan/shared.
import {
  THEME_MODES,
  THEME_PALETTES,
  resolveThemeTokens,
  toCssVariables,
  type ResolvedThemeMode,
  type ThemeMode,
  type ThemePalette,
} from '@yusan/shared';

export const THEME_MODE_STORAGE_KEY = 'yusan_theme_mode';
export const THEME_PALETTE_STORAGE_KEY = 'yusan_theme_palette';

export interface BrandPaletteOption {
  id: ThemePalette;
  labelZh: string;
  taglineZh: string;
  swatchClass: string;
}

export const BRAND_PALETTE_OPTIONS: readonly BrandPaletteOption[] = [
  {
    id: 'vermilion',
    labelZh: '御三赤橙',
    taglineZh: '餐饮烟火与高转化门店引流主色',
    swatchClass: 'ys-swatch-vermilion',
  },
  {
    id: 'indigo',
    labelZh: '科技靛蓝',
    taglineZh: '沉稳商务与企业级工厂协同配色',
    swatchClass: 'ys-swatch-indigo',
  },
  {
    id: 'emerald',
    labelZh: '翡翠青绿',
    taglineZh: '生鲜美业与清爽品质门店视觉',
    swatchClass: 'ys-swatch-emerald',
  },
  {
    id: 'amber',
    labelZh: '曜石尊金',
    taglineZh: '轻奢招牌菜与大促快闪暖金质感',
    swatchClass: 'ys-swatch-amber',
  },
] as const;

export function isValidThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

export function isValidThemePalette(value: unknown): value is ThemePalette {
  return typeof value === 'string' && (THEME_PALETTES as readonly string[]).includes(value);
}

export function resolveEffectiveThemeMode(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): ResolvedThemeMode {
  if (mode === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return mode;
}

export function buildThemeCssVariables(
  mode: ThemeMode,
  palette: ThemePalette,
  systemPrefersDark: boolean,
): { resolvedMode: ResolvedThemeMode; cssVars: Record<string, string> } {
  const resolvedMode = resolveEffectiveThemeMode(mode, systemPrefersDark);
  const tokens = resolveThemeTokens(resolvedMode, palette);
  return {
    resolvedMode,
    cssVars: toCssVariables(tokens),
  };
}

export function applyThemeToDocument(
  mode: ThemeMode,
  palette: ThemePalette,
  systemPrefersDark: boolean,
): ResolvedThemeMode {
  const { resolvedMode, cssVars } = buildThemeCssVariables(mode, palette, systemPrefersDark);
  if (typeof document === 'undefined') {
    return resolvedMode;
  }
  const root = document.documentElement;
  root.setAttribute('data-theme', resolvedMode);
  root.setAttribute('data-palette', palette);
  root.classList.toggle('dark', resolvedMode === 'dark');
  root.style.colorScheme = resolvedMode;
  for (const [key, value] of Object.entries(cssVars)) {
    root.style.setProperty(key, value);
  }
  return resolvedMode;
}

export function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function readAnnotationCssColor(index: number): string {
  const slot = (index % 4) + 1;
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
    return `var(--ys-annot-${slot})`;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(`--ys-annot-${slot}`)
    .trim();
  return value || 'currentColor';
}
