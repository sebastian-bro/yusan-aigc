// Unit tests verifying theme tokens, Chinese errors, 10-category catalog, URL routing, and dynamic video specs.
import {
  APP_VERSION,
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  DEFAULT_SUBTITLE_CONFIG,
  ERROR_CODES,
  ERROR_MESSAGES_ZH,
  SUBTITLE_PRESET_MARGIN_PCT,
  TEMPLATE_CATEGORIES,
  THEME_PALETTES,
  filterMenuGroupsForTemplate,
  getAnnotationFixMenuItems,
  getDriversForCapability,
  getErrorMessageZh,
  type VideoModelCapabilitiesSummary,
} from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { defaultDriverForCapability } from '../src/components/admin/ChannelCapabilitySections';
import { resolvePresetFromItem } from '../src/components/storyboard/QuickFixChipPanel';
import {
  TEMPLATE_CATEGORY_TABS,
  TEMPLATE_CATEGORY_ZH,
  createNewSegment,
  estimateCopyDuration,
  extractSelectedSegmentImageMap,
  isReusableWorkflowStatus,
  matchesTemplateCategory,
  reconcileLiveMenuIds,
  reindexSegments,
  resolveSafeVideoSpecs,
} from '../src/components/studio/studio-helpers';
import { buildStudioDraftKey, clearStudioDraft, loadStudioDraft, saveStudioDraft } from '../src/components/studio/studio-draft-storage';
import { shouldRunWorkflowRecovery } from '../src/components/studio/useWorkflowTracking';
import { DEFAULT_MENU_GROUPS, DEFAULT_TEMPLATES } from '../src/lib/default-catalog';
import { buildApiUrl, parseDownloadFilename, resolveDownloadFilename } from '../src/lib/api-client';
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
import { buildAppPath, parseAppLocation } from '../src/lib/url-nav';
import { downsampleTo16k, encodePcm16Wav } from '../src/lib/wav-recorder';
import { formatVideoQuotaLabel } from '../src/stores/auth.store';
import { generateStrongPassword } from '../src/pages/SetupWizardPage';
import { formatHealthBadge, resolveHealthEntries } from '../src/pages/admin/AdminSecurityPurgeTab';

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
  it('isolates industry chips, covers all 10 template categories, and excludes ANNOTATION_FIX', () => {
    expect(TEMPLATE_CATEGORIES).toHaveLength(10);
    expect(TEMPLATE_CATEGORY_TABS).toHaveLength(11);
    expect(DEFAULT_TEMPLATES).toHaveLength(10);
    expect(DEFAULT_TEMPLATES.every((t) => t.styleGuideSummary.length > 4)).toBe(true);
    for (const category of TEMPLATE_CATEGORIES) {
      expect(TEMPLATE_CATEGORY_ZH[category].length).toBeGreaterThanOrEqual(2);
      expect(DEFAULT_TEMPLATES.filter((t) => matchesTemplateCategory(t, category)).length).toBe(1);
    }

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
      supportsFirstLastFrame: false,
      activeModels: [],
    };
    expect(resolveSafeVideoSpecs(caps, '9:16', 15)).toEqual({ aspectRatio: '16:9', clipDurationSec: 6 });
    expect(resolveSafeVideoSpecs(caps, '1:1', 10)).toEqual({ aspectRatio: '1:1', clipDurationSec: 10 });

    const mapped = extractSelectedSegmentImageMap([
      { id: 'i1', segmentIndex: 1, imageUrl: '/api/v1/media/files/a.png', prompt: 'p1', selected: false, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'i2', segmentIndex: 1, imageUrl: '/api/v1/media/files/b.png', prompt: 'p2', selected: true, createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(mapped['1']).toBe('/api/v1/media/files/b.png');

    const segs = reindexSegments([createNewSegment(1, 6), createNewSegment(3, 10)]);
    expect(segs.map((s) => s.segmentIndex)).toEqual([1, 2]);
  });

  it('generates distinct CSPRNG strong passwords with all character classes and aligns APP_VERSION', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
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

describe('url-nav SPA pathname & query routing', () => {
  it('parses root, 5-step studio routes, works filters, and admin sub-tabs with safe fallbacks', () => {
    expect(parseAppLocation('/')).toEqual({ tab: 'studio', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio')).toEqual({ tab: 'studio', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/template')).toEqual({ tab: 'studio', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/materials')).toEqual({ tab: 'studio', studioStep: 'materials', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/copy')).toEqual({ tab: 'studio', studioStep: 'copy', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/visual')).toEqual({ tab: 'studio', studioStep: 'visual', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/render/')).toEqual({ tab: 'studio', studioStep: 'render', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/studio/unknown')).toEqual({ tab: 'studio', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/unknown/path')).toEqual({ tab: 'studio', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/oral-edit')).toEqual({ tab: 'oral-edit', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/works')).toEqual({ tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/works', '?filter=STARRED')).toEqual({ tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter: 'STARRED' });
    expect(parseAppLocation('/works/', '?filter=unseen')).toEqual({ tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter: 'UNSEEN' });
    expect(parseAppLocation('/works', '?filter=INVALID')).toEqual({ tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/admin')).toEqual({ tab: 'admin', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
    expect(parseAppLocation('/admin/users')).toEqual({ tab: 'admin', studioStep: 'template', adminTab: 'users', worksFilter: 'ALL' });
    expect(parseAppLocation('/admin/security/')).toEqual({ tab: 'admin', studioStep: 'template', adminTab: 'security', worksFilter: 'ALL' });
    expect(parseAppLocation('/admin/unknown')).toEqual({ tab: 'admin', studioStep: 'template', adminTab: 'channels', worksFilter: 'ALL' });
  });

  it('builds canonical paths round-tripping all 5 studio steps, tabs, and filters cleanly', () => {
    expect(buildAppPath({ tab: 'studio', studioStep: 'template', adminTab: 'users', worksFilter: 'STARRED' })).toBe('/studio');
    expect(buildAppPath({ tab: 'studio', studioStep: 'materials', adminTab: 'channels', worksFilter: 'ALL' })).toBe('/studio/materials');
    expect(buildAppPath({ tab: 'studio', studioStep: 'copy', adminTab: 'channels', worksFilter: 'ALL' })).toBe('/studio/copy');
    expect(buildAppPath({ tab: 'studio', studioStep: 'visual', adminTab: 'channels', worksFilter: 'ALL' })).toBe('/studio/visual');
    expect(buildAppPath({ tab: 'studio', studioStep: 'render', adminTab: 'channels', worksFilter: 'ALL' })).toBe('/studio/render');
    expect(buildAppPath({ tab: 'oral-edit', studioStep: 'render', adminTab: 'users', worksFilter: 'ALL' })).toBe('/oral-edit');
    expect(buildAppPath({ tab: 'works', studioStep: 'copy', adminTab: 'channels', worksFilter: 'ALL' })).toBe('/works');
    expect(buildAppPath({ tab: 'works', studioStep: 'template', adminTab: 'channels', worksFilter: 'PROCESSING' })).toBe('/works?filter=PROCESSING');
    expect(buildAppPath({ tab: 'admin', studioStep: 'render', adminTab: 'branding', worksFilter: 'ALL' })).toBe('/admin/branding');
    expect(buildAppPath({ tab: 'admin', studioStep: 'template', adminTab: 'menus', worksFilter: 'ALL' })).toBe('/admin/menus');
  });
});

describe('wav-recorder PCM encoding & subtitle presets', () => {
  it('encodes downsampled audio into valid 16kHz mono 16-bit RIFF/WAVE bytes', () => {
    const chunk = new Float32Array(4800);
    for (let i = 0; i < chunk.length; i += 1) chunk[i] = Math.sin(i * 0.08) * 0.5;
    const pcm = downsampleTo16k([chunk], 48000);
    expect(pcm.length).toBe(1600);
    const wav = encodePcm16Wav(pcm, 16000);
    const view = new DataView(wav);
    const tag = (offset: number) =>
      String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
    expect(tag(0)).toBe('RIFF');
    expect(tag(8)).toBe('WAVE');
    expect(tag(12)).toBe('fmt ');
    expect(tag(36)).toBe('data');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(wav.byteLength).toBe(44 + pcm.length * 2);
  });

  it('aligns subtitle margin presets and default config with Douyin safe zone', () => {
    expect(DEFAULT_SUBTITLE_CONFIG.marginBottomPct).toBe(22);
    expect(SUBTITLE_PRESET_MARGIN_PCT).toEqual({ BOTTOM_SAFE: 22, LOWER_MID: 35, CENTER: 50, TOP_SAFE: 74 });
    expect(getErrorMessageZh('VOICE_CLONE_FAILED')).toContain('声音克隆失败');
    expect(getErrorMessageZh('VOICE_NOT_FOUND')).toContain('克隆音色');
  });
});

describe('copy duration gauge, download filename parser, and draft storage', () => {
  it('estimates spoken duration accurately and flags over-length copy', () => {
    const ok = estimateCopyDuration('现切鲜毛肚，九块九限时团购！', 5, 'SINGLE_CLIP');
    expect(ok.charCount).toBe(14);
    expect(ok.estimatedSec).toBe(3);
    expect(ok.overTarget).toBe(false);
    expect(ok.hintZh).toBe('节奏匹配');

    const longCopy = '今天来我们春熙路老灶火锅，手切鲜毛肚和现炒牛油锅底全部新鲜现做，现在点击左下角九块九团购券，到店直接核销，超值划算欢迎品尝！';
    const warn = estimateCopyDuration(longCopy, 5, 'SINGLE_CLIP');
    expect(warn.overTarget).toBe(true);
    expect(warn.hintZh).toContain('切多段拆镜');
  });

  it('parses UTF-8 Content-Disposition filenames and persists per-user drafts safely', () => {
    expect(parseDownloadFilename("attachment; filename=\"clip.mp4\"; filename*=UTF-8''%E7%81%AB%E9%94%85%E6%88%90%E7%89%87.mp4", 'fallback.mp4')).toBe('火锅成片.mp4');
    expect(parseDownloadFilename('attachment; filename="demo-cover.png"', 'fallback.png')).toBe('demo-cover.png');
    expect(parseDownloadFilename(null, 'fallback.mp4')).toBe('fallback.mp4');

    const bag = new Map<string, string>();
    const stubStorage = {
      getItem: (k: string) => bag.get(k) ?? null,
      setItem: (k: string, v: string) => { bag.set(k, v); },
      removeItem: (k: string) => { bag.delete(k); },
    };
    Object.defineProperty(globalThis, 'localStorage', { value: stubStorage, configurable: true });
    expect(buildStudioDraftKey('u-1')).toBe('yusan_studio_draft:u-1');
    saveStudioDraft('u-1', { copyText: '草稿文案', enableEndingCard: true, endingCardText: '限时福利' });
    expect(loadStudioDraft('u-1')?.copyText).toBe('草稿文案');
    expect(loadStudioDraft('u-2')).toBeNull();
    clearStudioDraft('u-1');
    expect(loadStudioDraft('u-1')).toBeNull();
  });

  it('derives download extension from Content-Type, guards non-draft workflows, and reconciles live menu IDs', () => {
    expect(resolveDownloadFilename(null, 'image/webp', 'demo-cover.png')).toBe('demo-cover.webp');
    expect(resolveDownloadFilename(null, 'image/jpeg; charset=binary', 'demo-cover.png')).toBe('demo-cover.jpg');
    expect(resolveDownloadFilename('attachment; filename="exact.mp4"', 'video/mp4', 'fallback.mp4')).toBe('exact.mp4');

    expect(isReusableWorkflowStatus('DRAFT')).toBe(true);
    expect(isReusableWorkflowStatus('IMAGES_READY')).toBe(true);
    expect(isReusableWorkflowStatus('COMPLETED')).toBe(false);
    expect(isReusableWorkflowStatus('PROCESSING')).toBe(false);
    expect(isReusableWorkflowStatus('CANCELLED')).toBe(false);

    expect(defaultDriverForCapability('AUDIO')).toBe('tts-compat');
    expect(getDriversForCapability('AUDIO').map((d) => d.driver)).toEqual(['tts-compat']);
    expect(getDriversForCapability('IMAGE').map((d) => d.driver)).not.toContain('jimeng-compat');
    expect(getDriversForCapability('VIDEO').map((d) => d.driver)).toContain('jimeng-compat');
    expect(getDriversForCapability('VIDEO').map((d) => d.driver)).not.toContain('mock');

    expect(shouldRunWorkflowRecovery(false, false, false)).toBe(true);
    expect(shouldRunWorkflowRecovery(false, false, true)).toBe(false);
    expect(shouldRunWorkflowRecovery(true, false, false)).toBe(false);

    const reconciled = reconcileLiveMenuIds(['stale-fake-id'], DEFAULT_MENU_GROUPS, 'short-drama-restaurant');
    expect(reconciled.length).toBeGreaterThan(0);
    expect(reconciled).not.toContain('stale-fake-id');

    expect(resolveHealthEntries(true, false, undefined).every(([, st]) => st === 'checking')).toBe(true);
    expect(resolveHealthEntries(false, true, undefined).every(([, st]) => st === 'down')).toBe(true);
    expect(formatHealthBadge('checking')).toEqual({ tone: 'neutral', label: '检测中' });
    expect(formatHealthBadge('sqlite')).toEqual({ tone: 'success', label: 'SQLite 内置' });
    expect(formatHealthBadge('embedded')).toEqual({ tone: 'success', label: '内置运行' });
    expect(formatHealthBadge('local')).toEqual({ tone: 'success', label: '本地运行' });
    expect(formatHealthBadge('up')).toEqual({ tone: 'success', label: '正常' });
    expect(formatHealthBadge('down')).toEqual({ tone: 'danger', label: '异常' });
  });
});
