// Semantic Light/Dark theme tokens and WCAG-AA compliant brand palettes.
import type { ThemePalette } from '../enums.js';

export type ResolvedThemeMode = 'light' | 'dark';

export interface ThemePaletteMeta {
  id: ThemePalette;
  labelZh: string;
  descriptionZh: string;
  swatchLight: string;
  swatchDark: string;
}

export interface ThemeSurfaceTokens {
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  bgMuted: string;
  bgHover: string;
  borderSubtle: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  statusSuccess: string;
  statusSuccessBg: string;
  statusWarning: string;
  statusWarningBg: string;
  statusDanger: string;
  statusDangerBg: string;
  statusInfo: string;
  statusInfoBg: string;
  shadowCard: string;
}

export interface ThemePaletteTokens {
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  primarySoft: string;
  primaryBorder: string;
  accent: string;
  accentForeground: string;
  ring: string;
}

export type ResolvedThemeTokens = ThemeSurfaceTokens & ThemePaletteTokens;

export const THEME_PALETTE_METAS: readonly ThemePaletteMeta[] = [
  {
    id: 'vermilion',
    labelZh: '朱砂红',
    descriptionZh: '餐饮零售与直播引流的高转化暖色视觉',
    swatchLight: '#C83E2B',
    swatchDark: '#F06449',
  },
  {
    id: 'indigo',
    labelZh: '星辰靛',
    descriptionZh: '科技感与专业创作台的沉稳商务配色',
    swatchLight: '#4338CA',
    swatchDark: '#818CF8',
  },
  {
    id: 'emerald',
    labelZh: '松石绿',
    descriptionZh: '生鲜美业与品质生活的清爽通透色系',
    swatchLight: '#047857',
    swatchDark: '#34D399',
  },
  {
    id: 'amber',
    labelZh: '鎏金琥珀',
    descriptionZh: '轻奢门店与节庆营销的暖金质感色系',
    swatchLight: '#B45309',
    swatchDark: '#FBBF24',
  },
] as const;

export const THEME_SURFACE_TOKENS: Record<ResolvedThemeMode, ThemeSurfaceTokens> = {
  light: {
    bgCanvas: '#F6F7FB',
    bgSurface: '#FFFFFF',
    bgElevated: '#F8F9FB',
    bgMuted: '#F3F4F6',
    bgHover: '#E9ECEF',
    borderSubtle: '#E5E7EB',
    borderStrong: '#D1D5DB',
    textPrimary: '#111827',
    textSecondary: '#374151',
    textMuted: '#4B5563',
    statusSuccess: '#047857',
    statusSuccessBg: '#ECFDF5',
    statusWarning: '#B45309',
    statusWarningBg: '#FFFBEB',
    statusDanger: '#BE123C',
    statusDangerBg: '#FFF1F2',
    statusInfo: '#1D4ED8',
    statusInfoBg: '#EFF6FF',
    shadowCard: '0 1px 2px rgba(17, 24, 39, 0.05), 0 1px 3px rgba(17, 24, 39, 0.04)',
  },
  dark: {
    bgCanvas: '#0B0F17',
    bgSurface: '#131A26',
    bgElevated: '#1A2434',
    bgMuted: '#1E293B',
    bgHover: '#263348',
    borderSubtle: '#263244',
    borderStrong: '#384860',
    textPrimary: '#F1F5F9',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    statusSuccess: '#34D399',
    statusSuccessBg: '#064E3B',
    statusWarning: '#FBBF24',
    statusWarningBg: '#451A03',
    statusDanger: '#FB7185',
    statusDangerBg: '#4C0519',
    statusInfo: '#60A5FA',
    statusInfoBg: '#172554',
    shadowCard: '0 4px 12px rgba(2, 6, 23, 0.45)',
  },
};

export const THEME_PALETTE_TOKENS: Record<
  ThemePalette,
  Record<ResolvedThemeMode, ThemePaletteTokens>
> = {
  vermilion: {
    light: {
      primary: '#C83E2B',
      primaryHover: '#A93222',
      primaryForeground: '#FFFFFF',
      primarySoft: '#FEF2F0',
      primaryBorder: '#F5C2B8',
      accent: '#E05A47',
      accentForeground: '#FFFFFF',
      ring: '#C83E2B',
    },
    dark: {
      primary: '#F06449',
      primaryHover: '#F5816A',
      primaryForeground: '#1A0906',
      primarySoft: '#3A1914',
      primaryBorder: '#7A2F22',
      accent: '#FB7A62',
      accentForeground: '#1A0906',
      ring: '#F06449',
    },
  },
  indigo: {
    light: {
      primary: '#4338CA',
      primaryHover: '#3730A3',
      primaryForeground: '#FFFFFF',
      primarySoft: '#EEF2FF',
      primaryBorder: '#C7D2FE',
      accent: '#4F46E5',
      accentForeground: '#FFFFFF',
      ring: '#4338CA',
    },
    dark: {
      primary: '#818CF8',
      primaryHover: '#A5B4FC',
      primaryForeground: '#0F1129',
      primarySoft: '#1E1B4B',
      primaryBorder: '#3730A3',
      accent: '#93A0FA',
      accentForeground: '#0F1129',
      ring: '#818CF8',
    },
  },
  emerald: {
    light: {
      primary: '#047857',
      primaryHover: '#065F46',
      primaryForeground: '#FFFFFF',
      primarySoft: '#ECFDF5',
      primaryBorder: '#A7F3D0',
      accent: '#059669',
      accentForeground: '#FFFFFF',
      ring: '#047857',
    },
    dark: {
      primary: '#34D399',
      primaryHover: '#6EE7B7',
      primaryForeground: '#042419',
      primarySoft: '#064E3B',
      primaryBorder: '#065F46',
      accent: '#4ADE80',
      accentForeground: '#042419',
      ring: '#34D399',
    },
  },
  amber: {
    light: {
      primary: '#B45309',
      primaryHover: '#92400E',
      primaryForeground: '#FFFFFF',
      primarySoft: '#FFFBEB',
      primaryBorder: '#FDE68A',
      accent: '#D97706',
      accentForeground: '#FFFFFF',
      ring: '#B45309',
    },
    dark: {
      primary: '#FBBF24',
      primaryHover: '#FCD34D',
      primaryForeground: '#1F1402',
      primarySoft: '#451A03',
      primaryBorder: '#78350F',
      accent: '#F59E0B',
      accentForeground: '#1F1402',
      ring: '#FBBF24',
    },
  },
};

export function resolveThemeTokens(
  mode: ResolvedThemeMode,
  palette: ThemePalette,
): ResolvedThemeTokens {
  return {
    ...THEME_SURFACE_TOKENS[mode],
    ...THEME_PALETTE_TOKENS[palette][mode],
  };
}

export function toCssVariables(tokens: ResolvedThemeTokens): Record<string, string> {
  return {
    '--ys-bg-canvas': tokens.bgCanvas,
    '--ys-bg-surface': tokens.bgSurface,
    '--ys-bg-elevated': tokens.bgElevated,
    '--ys-bg-muted': tokens.bgMuted,
    '--ys-bg-hover': tokens.bgHover,
    '--ys-border-subtle': tokens.borderSubtle,
    '--ys-border-strong': tokens.borderStrong,
    '--ys-text-primary': tokens.textPrimary,
    '--ys-text-secondary': tokens.textSecondary,
    '--ys-text-muted': tokens.textMuted,
    '--ys-status-success': tokens.statusSuccess,
    '--ys-status-success-bg': tokens.statusSuccessBg,
    '--ys-status-warning': tokens.statusWarning,
    '--ys-status-warning-bg': tokens.statusWarningBg,
    '--ys-status-danger': tokens.statusDanger,
    '--ys-status-danger-bg': tokens.statusDangerBg,
    '--ys-status-info': tokens.statusInfo,
    '--ys-status-info-bg': tokens.statusInfoBg,
    '--ys-shadow-card': tokens.shadowCard,
    '--ys-primary': tokens.primary,
    '--ys-primary-hover': tokens.primaryHover,
    '--ys-primary-foreground': tokens.primaryForeground,
    '--ys-primary-soft': tokens.primarySoft,
    '--ys-primary-border': tokens.primaryBorder,
    '--ys-accent': tokens.accent,
    '--ys-accent-foreground': tokens.accentForeground,
    '--ys-ring': tokens.ring,
  };
}
