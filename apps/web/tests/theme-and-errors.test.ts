// Unit tests verifying theme tokens, Chinese error translation, spec-agnostic catalog, and dynamic video specs.
import {
  APP_VERSION,
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  ERROR_CODES,
  ERROR_MESSAGES_ZH,
  THEME_PALETTES,
  filterMenuGroupsForTemplate,
  getAnnotationFixMenuItems,
  getErrorMessageZh,
  type VideoModelCapabilitiesSummary,
} from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { resolvePresetFromItem } from '../src/components/storyboard/QuickFixChipPanel';
import {
  createNewSegment,
  extractSelectedSegmentImageMap,
  matchesTemplateCategory,
  reindexSegments,
  resolveSafeVideoSpecs,
} from '../src/components/studio/studio-helpers';
import { DEFAULT_MENU_GROUPS, DEFAULT_TEMPLATES } from '../src/lib/default-catalog';
import { buildApiUrl } from '../src/lib/api-client';
import {
  ApiClientError,
  extractErrorCode,
  mapHttpStatusToErrorCode,
  resolveFriendlyErrorZh,
} from '../src/lib/error-mapper';
import {
  BRAND_PALETTE_OPTIONS,
  buildThemeCssVariables,
  isValidThemeMode,
  isValidThemePalette,
  resolveEffectiveThemeMode,
} from '../src/lib/theme-engine';
import { formatVideoQuotaLabel } from '../src/stores/auth.store';
import { generateStrongPassword } from '../src/pages/SetupWizardPage';

describe('theme-engine CSS variable generation', () => {
  it('resolves light, dark, and system theme modes deterministically', () => {
    expect(resolveEffectiveThemeMode('light', true)).toBe('light');
    expect(resolveEffectiveThemeMode('dark', false)).toBe('dark');
    expect(resolveEffectiveThemeMode('system', true)).toBe('dark');
    expect(resolveEffectiveThemeMode('system', false)).toBe('light');
    expect(isValidThemeMode('system')).toBe(true);
    expect(isValidThemeMode('invalid')).toBe(false);
  });

  it('produces crisp Light and Dark --ys-* variables for all 4 brand palettes', () => {
    expect(BRAND_PALETTE_OPTIONS).toHaveLength(4);
    for (const palette of THEME_PALETTES) {
      expect(isValidThemePalette(palette)).toBe(true);
      const light = buildThemeCssVariables('light', palette, false);
      const dark = buildThemeCssVariables('dark', palette, false);
      expect(light.cssVars['--ys-bg-surface']).toBe('#FFFFFF');
      expect(light.cssVars['--ys-bg-canvas']).not.toBe(dark.cssVars['--ys-bg-canvas']);
      expect(light.cssVars['--ys-primary']).not.toBe(dark.cssVars['--ys-primary']);
      expect(Object.keys(light.cssVars).length).toBeGreaterThanOrEqual(25);
    }
  });
});

describe('error-mapper Chinese translation & quota formatting', () => {
  it('maps every ErrorCode to actionable Chinese text without raw English HTTP errors', () => {
    for (const code of ERROR_CODES) {
      const msg = getErrorMessageZh(code);
      expect(msg.length).toBeGreaterThan(4);
      expect(/[\u4e00-\u9fa5]/.test(msg)).toBe(true);
      expect(resolveFriendlyErrorZh(new ApiClientError(code, 400))).toBe(ERROR_MESSAGES_ZH[code]);
    }
    const quotaCode = extractErrorCode({ ok: false, error: { code: 'QUOTA_INSUFFICIENT' } }, 402);
    expect(quotaCode).toBe('QUOTA_INSUFFICIENT');
    expect(resolveFriendlyErrorZh({ code: 'QUOTA_INSUFFICIENT' })).toContain('可用视频次数不足');
    expect(mapHttpStatusToErrorCode(401)).toBe('UNAUTHORIZED');
    expect(resolveFriendlyErrorZh(new Error('HTTP 500 Internal Server Error'))).toBe(ERROR_MESSAGES_ZH.INTERNAL_ERROR);
    expect(formatVideoQuotaLabel({ videoQuotaRemaining: 12, videoQuotaUnlimited: false })).toBe('剩余 12 次');
    expect(formatVideoQuotaLabel({ videoQuotaRemaining: 0, videoQuotaUnlimited: true })).toBe('不限次数');
  });
});

describe('spec-agnostic catalog & dynamic model capabilities', () => {
  it('isolates industry chips, excludes ANNOTATION_FIX, and keeps templates free of fixed duration/ratio', () => {
    expect(DEFAULT_TEMPLATES).toHaveLength(10);
    expect(DEFAULT_TEMPLATES.every((t) => t.styleGuideSummary.length > 4)).toBe(true);
    expect(DEFAULT_TEMPLATES.filter((t) => matchesTemplateCategory(t, 'RESTAURANT')).length).toBe(4);
    expect(DEFAULT_TEMPLATES.filter((t) => matchesTemplateCategory(t, 'FREE_CREATE')).length).toBe(1);

    const restaurantLabels = filterMenuGroupsForTemplate(DEFAULT_MENU_GROUPS, 'short-drama-restaurant')
      .flatMap((g) => g.items.map((i) => i.label));
    const factoryLabels = filterMenuGroupsForTemplate(DEFAULT_MENU_GROUPS, 'factory-strength')
      .flatMap((g) => g.items.map((i) => i.label));
    expect(restaurantLabels).toContain('顾客吐槽反转');
    expect(restaurantLabels).not.toContain('老板带你验车间');
    expect(factoryLabels).toContain('老板带你验车间');
    expect(factoryLabels).not.toContain('顾客吐槽反转');

    const fixItems = getAnnotationFixMenuItems(DEFAULT_MENU_GROUPS);
    expect(fixItems.length).toBeGreaterThanOrEqual(6);
    expect(resolvePresetFromItem(fixItems[0]!)).toBe('REMOVE_EXTRA_HAND');
  });

  it('snaps unsupported ratios/durations to live videoCapabilities and reindexes dynamic segments', () => {
    const caps: VideoModelCapabilitiesSummary = {
      aspectRatios: ['16:9', '1:1'],
      durations: [6, 10],
      defaultAspectRatio: '16:9',
      defaultDurationSec: 6,
      activeModels: [],
    };
    expect(resolveSafeVideoSpecs(caps, '9:16', 15)).toEqual({ aspectRatio: '16:9', clipDurationSec: 6 });
    expect(resolveSafeVideoSpecs(caps, '1:1', 10)).toEqual({ aspectRatio: '1:1', clipDurationSec: 10 });

    const mapped = extractSelectedSegmentImageMap([
      { id: 'i1', segmentIndex: 1, imageUrl: '/api/v1/sandbox-media/a.png', prompt: 'p1', selected: false, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'i2', segmentIndex: 1, imageUrl: '/api/v1/sandbox-media/b.png', prompt: 'p2', selected: true, createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(mapped['1']).toBe('/api/v1/sandbox-media/b.png');

    const segs = reindexSegments([createNewSegment(1, 6), createNewSegment(3, 10)]);
    expect(segs.map((s) => s.segmentIndex)).toEqual([1, 2]);
  });

  it('generates distinct CSPRNG strong passwords with all character classes and aligns APP_VERSION', () => {
    expect(APP_VERSION).toBe('0.1.0');
    expect(DEFAULT_SITE_NAME).toBe('御三万象');
    expect(DEFAULT_SITE_SUBTITLE).toBe('多模态 AIGC 商业影像引擎');
    const p1 = generateStrongPassword(16);
    const p2 = generateStrongPassword(16);
    expect(p1).toHaveLength(16);
    expect(p2).toHaveLength(16);
    expect(p1).not.toBe(p2);
    expect(/[A-Z]/.test(p1) && /[a-z]/.test(p1) && /[0-9]/.test(p1) && /[^A-Za-z0-9]/.test(p1)).toBe(true);
    expect(buildApiUrl('/api/health')).toBe('/api/health');
    expect(buildApiUrl('/v1/bootstrap')).toBe('/api/v1/bootstrap');
  });
});
