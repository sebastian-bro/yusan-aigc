// Unit tests for dynamic video capabilities, spec-agnostic templates, Copy-First workflow, and themes.
import { describe, expect, it } from 'vitest';
import {
  AdminAdjustVideoQuotaInputSchema,
  AdminCreateUserInputSchema,
  AdminOverviewStatsSchema,
  AssetSchema,
  BuildVisualPlanInputSchema,
  ChannelCapabilitiesMetaSchema,
  ChannelSchema,
  CloneVoiceInputSchema,
  createErrorResponse,
  createSuccessResponse,
  DB_SCHEMA_VERSION,
  DEFAULT_API_PORT,
  DEFAULT_APP_PORT,
  DEFAULT_SITE_FOOTER,
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  DEFAULT_SUBTITLE_CONFIG,
  DEFAULT_WEB_PORT,
  ERROR_CODES,
  ERROR_MESSAGES_ZH,
  filterMenuGroupsForTemplate,
  GenerateCopyInputSchema,
  GenerateImagesInputSchema,
  GenerateVideoInputSchema,
  getAnnotationFixMenuItems,
  InitSetupInputSchema,
  isValidPurgePhrase,
  LockedPortSchema,
  LoginInputSchema,
  MAX_PORT_SHIFT_ATTEMPTS,
  MediaUrlSchema,
  MenuCatalogResponseSchema,
  PORT_LOCK_FILENAME,
  PURGE_CONFIRM_PHRASES,
  PurgeRequestInputSchema,
  RefineImageInputSchema,
  RefineVideoShotInputSchema,
  resolveThemeTokens,
  SaveCopyInputSchema,
  SiteBrandingSchema,
  SUBTITLE_PRESET_MARGIN_PCT,
  SubtitleConfigSchema,
  summarizeVideoModelCapabilities,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CATEGORY_LABELS,
  THEME_PALETTE_METAS,
  toCssVariables,
  UserProfileSchema,
  VideoTemplateSchema,
  ViralFissionInputSchema,
  VoiceProfileSchema,
  WorkflowProgressEventSchema,
  type MenuGroup,
} from '../src/index.js';

describe('errors, auth, users, and dynamic video model capabilities', () => {
  it('provides actionable Chinese messages and typed API envelopes', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_MESSAGES_ZH[code].length).toBeGreaterThan(4);
    }
    expect(ERROR_MESSAGES_ZH.QUOTA_INSUFFICIENT).toContain('可用视频次数不足');
    expect(createSuccessResponse({ id: 'wf_1' }).ok).toBe(true);
    expect(createErrorResponse('ADMIN_ONLY').error.message).toContain('管理员');
  });

  it('validates login, user profiles, quota adjustment, and overview stats', () => {
    expect(LoginInputSchema.parse({ username: 'laozhao', password: 'secret' }).username).toBe(
      'laozhao',
    );
    expect(
      AdminCreateUserInputSchema.parse({
        username: 'merchant01', password: 'Password123', displayName: '川味老灶老板',
      }).role,
    ).toBe('USER');
    expect(
      UserProfileSchema.parse({
        id: 'u_1', username: 'laozhao', displayName: '老灶老板', role: 'USER', status: 'ACTIVE',
        videoQuotaRemaining: 30, videoQuotaFrozen: 0, videoQuotaUsed: 5, videoQuotaUnlimited: false,
        maxConcurrency: 2, expiresAt: null, createdAt: '2026-01-01T00:00:00.000Z',
      }).videoQuotaRemaining,
    ).toBe(30);
    expect(
      AdminAdjustVideoQuotaInputSchema.parse({ mode: 'ADD', amount: 20, reason: '补充次数' }).mode,
    ).toBe('ADD');
    expect(
      AdminOverviewStatsSchema.parse({
        todayVideos: 12, totalVideos: 200, totalUsers: 25, activeUsers: 24,
        channelAvailabilityPct: 100,
        enabledChannelsByCapability: { VLM: 1, LLM: 1, IMAGE: 1, VIDEO: 2, AUDIO: 1, CODE_VIDEO: 1 },
        totalQuotaRemaining: 500, totalQuotaUsed: 200,
      }).enabledChannelsByCapability.VIDEO,
    ).toBe(2);
  });

  it('aggregates live enabled VIDEO channel aspect ratios and durations dynamically', () => {
    const ch1 = ChannelSchema.parse({
      id: 'ch_vid_1', capability: 'VIDEO', driver: 'kling-compat', name: 'Kling 主通道',
      baseUrl: 'https://api.example.com/v1', apiKeyMask: 'sk-****1111', modelId: 'kling-v2',
      capabilitiesMeta: {
        supportedAspectRatios: ['9:16', '16:9'], supportedDurations: [5, 10], supportsImageToVideo: true,
      },
      weight: 100, maxConcurrency: 5, enabled: true, healthStatus: 'HEALTHY',
      lastLatencyMs: 180, updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const ch2 = ChannelSchema.parse({
      id: 'ch_vid_2', capability: 'VIDEO', driver: 'jimeng-compat', name: '即梦通道',
      baseUrl: 'https://api.example.com/v2', apiKeyMask: 'sk-****2222', modelId: 'seedance-pro',
      capabilitiesMeta: {
        supportedAspectRatios: ['9:16', '1:1'], supportedDurations: [5, 8], supportsImageToVideo: true,
      },
      weight: 80, maxConcurrency: 5, enabled: true, healthStatus: 'HEALTHY',
      lastLatencyMs: 220, updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const summary = summarizeVideoModelCapabilities([ch1, ch2]);
    expect(summary.aspectRatios).toEqual(['9:16', '16:9', '1:1']);
    expect(summary.durations).toEqual([5, 8, 10]);
    expect(summary.defaultAspectRatio).toBe('9:16');
    expect(summary.defaultDurationSec).toBe(5);
    expect(summary.activeModels).toHaveLength(2);
    const audioMeta = ChannelCapabilitiesMetaSchema.parse({
      protocol: 'minimax',
      ttsPath: '/v1/t2a_v2',
      uploadPath: '/v1/files/upload',
      clonePath: '/v1/voice_clone',
      defaultVoice: 'male-qn-qingse',
    });
    expect(audioMeta.protocol).toBe('minimax');
    expect(audioMeta.uploadPath).toBe('/v1/files/upload');
    expect(audioMeta.clonePath).toBe('/v1/voice_clone');
  });
});

describe('Copy-First -> Dynamic VisualPlan -> Images -> Video & Refine schemas', () => {
  it('validates spec-agnostic template catalog and 4-step workflow inputs', () => {
    expect(TEMPLATE_CATEGORIES).toHaveLength(10);
    for (const cat of TEMPLATE_CATEGORIES) {
      expect(TEMPLATE_CATEGORY_LABELS[cat].length).toBeGreaterThanOrEqual(2);
    }
    const tpl = VideoTemplateSchema.parse({
      id: 'tpl_hotpot', slug: 'short-drama-restaurant', name: '短剧反转餐厅引流',
      category: 'RESTAURANT', styleGuideSummary: '反转留人 + 痛点/菜品实拍收口',
      fullSkillMd: '# 餐饮引流规范', shortRule: '前3秒反差吸引，实拍质感',
    });
    expect(tpl.suggestedStructureMode).toBe('SINGLE_CLIP');

    const catalog = MenuCatalogResponseSchema.parse({
      groups: [],
      templates: [tpl],
      videoCapabilities: summarizeVideoModelCapabilities([]),
    });
    expect(catalog.videoCapabilities.durations).toEqual([5, 8, 10]);

    expect(
      GenerateCopyInputSchema.parse({
        templateId: 'tpl_hotpot', userIdea: '顾客嫌贵结果一尝惊艳', mode: 'POLISH',
      }).mode,
    ).toBe('POLISH');
    expect(SaveCopyInputSchema.parse({ copyText: '完整口播文案内容。' }).copyText).toContain('完整');
    expect(
      BuildVisualPlanInputSchema.parse({
        copyText: '开场抓住眼球。中段展示鲜切吊龙。结尾团购下单。',
        structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5, segmentCount: 3,
      }).clipDurationSec,
    ).toBe(5);
    expect(
      GenerateImagesInputSchema.parse({ countPerSegment: 2, aspectRatio: '9:16' }).countPerSegment,
    ).toBe(2);
    expect(
      RefineImageInputSchema.parse({
        segmentIndex: 1, sourceImageUrl: '/api/v1/media/files/users/u1/assets/img_1.png',
        boxes: [{ x: 0.1, y: 0.1, width: 0.25, height: 0.25 }],
      }).segmentIndex,
    ).toBe(1);
    const videoInput = GenerateVideoInputSchema.parse({
      templateId: 'tpl_hotpot', structureMode: 'SINGLE_CLIP', aspectRatio: '16:9',
      clipDurationSec: 10, selectedSegmentImageUrls: { '1': '/api/v1/media/files/users/u1/assets/img_1.png' },
      bgmUrl: '/api/v1/media/files/users/u1/assets/bgm.mp3', endingCardText: '到店立减 30 元',
      batchCount: 2, idempotencyKey: 'idem_vid_0001',
    });
    expect(videoInput.structureMode).toBe('SINGLE_CLIP');
    expect(videoInput.bgmUrl).toContain('bgm.mp3');
    expect(videoInput.endingCardText).toBe('到店立减 30 元');
    expect(
      RefineVideoShotInputSchema.safeParse({
        segmentIndex: 1, boxes: [{ x: 0.85, y: 0.2, width: 0.3, height: 0.2 }],
        idempotencyKey: 'idem_bad_box',
      }).success,
    ).toBe(false);
    expect(
      ViralFissionInputSchema.safeParse({ count: 5, idempotencyKey: 'idem_bad_fis' }).success,
    ).toBe(false);
  });

  it('filters template-scoped menu items and validates safe relative media URLs', () => {
    const base = { subtitle: '', icon: '', badge: null, negativeFragment: '', recommendedParams: {}, enabled: true };
    const groups: MenuGroup[] = [
      {
        id: 'g_1', dimension: 'STORY_HOOK', usage: 'CREATE_MENU', code: 'story', title: '剧情',
        description: '', multiSelect: false, maxSelections: 1, required: false, sortOrder: 1, enabled: true,
        items: [
          { ...base, id: 'i_all', groupId: 'g_1', dimension: 'STORY_HOOK', code: 'rev', label: '反转', promptFragment: '反转', applicableTemplateSlugs: [], sortOrder: 1 },
          { ...base, id: 'i_fac', groupId: 'g_1', dimension: 'STORY_HOOK', code: 'fac', label: '产线', promptFragment: '产线', applicableTemplateSlugs: ['factory-strength'], sortOrder: 2 },
        ],
      },
      {
        id: 'g_fix', dimension: 'ANNOTATION_FIX', usage: 'ANNOTATION_FIX', code: 'fix', title: '微调',
        description: '', multiSelect: true, maxSelections: 4, required: false, sortOrder: 9, enabled: true,
        items: [
          { ...base, id: 'i_fix', groupId: 'g_fix', dimension: 'ANNOTATION_FIX', code: 'steam', label: '热气', promptFragment: '加强热气', applicableTemplateSlugs: [], sortOrder: 1 },
        ],
      },
    ];
    expect(filterMenuGroupsForTemplate(groups, 'short-drama-restaurant')[0]?.items.map((i) => i.id)).toEqual(['i_all']);
    expect(getAnnotationFixMenuItems(groups).map((i) => i.id)).toEqual(['i_fix']);

    expect(
      WorkflowProgressEventSchema.parse({
        workflowId: 'wf_1', status: 'COMPLETED', stage: 'COMPLETED', progress: 100,
        messageZh: '成片已就绪', outputUrl: '/api/v1/media/files/users/u1/outputs/wf_1/final.mp4', timestamp: '2026-01-01T00:00:00.000Z',
      }).outputUrl,
    ).toBe('/api/v1/media/files/users/u1/outputs/wf_1/final.mp4');
    expect(
      AssetSchema.parse({
        id: 'a1', userId: 'u1', kind: 'IMAGE', fileName: 'a.png', mimeType: 'image/png',
        sizeBytes: 1024, storageKey: 'users/u1/assets/a.png', publicUrl: '/api/v1/media/files/users/u1/assets/a.png',
        createdAt: '2026-01-01T00:00:00.000Z',
      }).publicUrl,
    ).toBe('/api/v1/media/files/users/u1/assets/a.png');
    const defaultBrand = SiteBrandingSchema.parse({ logoUrl: '/media/logo.png' });
    expect(defaultBrand.logoUrl).toBe('/media/logo.png');
    expect(defaultBrand.siteName).toBe(DEFAULT_SITE_NAME);
    expect(defaultBrand.siteSubtitle).toBe(DEFAULT_SITE_SUBTITLE);
    expect(DEFAULT_SITE_FOOTER).toBe(`${DEFAULT_SITE_NAME} · ${DEFAULT_SITE_SUBTITLE}`);
    expect(InitSetupInputSchema.parse({ adminPassword: 'Password123' }).siteName).toBe(DEFAULT_SITE_NAME);
    for (const bad of ['javascript:alert(1)', '//evil.com/x.mp4', '/api/../secret']) {
      expect(MediaUrlSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('purge confirmation and light/dark theme tokens', () => {
  it('validates purge modes and all 4 light/dark theme palettes', () => {
    expect(
      PurgeRequestInputSchema.parse({
        mode: 'USER_SELF', password: 'pw', confirmPhrase: PURGE_CONFIRM_PHRASES.USER_SELF,
      }).mode,
    ).toBe('USER_SELF');
    expect(isValidPurgePhrase('ADMIN_FACTORY', PURGE_CONFIRM_PHRASES.ADMIN_FACTORY)).toBe(true);
    expect(THEME_PALETTE_METAS).toHaveLength(4);
    for (const palette of THEME_PALETTE_METAS) {
      for (const mode of ['light', 'dark'] as const) {
        expect(toCssVariables(resolveThemeTokens(mode, palette.id))['--ys-primary']).toMatch(
          /^#[0-9A-Fa-f]{6}$/,
        );
      }
    }
  });

  it('validates VoiceProfile, SubtitleConfig, LockedPortSchema, and DB_SCHEMA_VERSION=3', () => {
    expect(DB_SCHEMA_VERSION).toBe(3);
    expect(SUBTITLE_PRESET_MARGIN_PCT).toEqual({ BOTTOM_SAFE: 22, LOWER_MID: 35, CENTER: 50, TOP_SAFE: 74 });
    expect(SubtitleConfigSchema.parse({})).toEqual(DEFAULT_SUBTITLE_CONFIG);
    expect(SubtitleConfigSchema.safeParse({ marginBottomPct: 5 }).success).toBe(false);
    expect(SubtitleConfigSchema.safeParse({ marginBottomPct: 90 }).success).toBe(false);
    expect(
      SubtitleConfigSchema.parse({
        positionPreset: 'CUSTOM', marginBottomPct: 42, fontSize: 'LG', stylePreset: 'GOLD_HIGHLIGHT', maxCharsPerLine: 14,
      }).stylePreset,
    ).toBe('GOLD_HIGHLIGHT');

    const voice = VoiceProfileSchema.parse({
      id: 'vp_1', userId: 'u_1', name: '陈老板原声', sampleAssetId: 'a_1', providerVoiceId: 'mock_voice_1234',
      previewAudioUrl: '/api/v1/media/files/users/u1/assets/voice_1.wav', sampleDurationSec: 15.5,
      createdAt: '2026-12-19T00:00:00.000Z', updatedAt: '2026-12-19T00:00:00.000Z',
    });
    expect(voice.status).toBe('READY');
    expect(voice.driver).toBe('mock');
    expect(CloneVoiceInputSchema.parse({ name: '陈老板原声', sampleAssetId: 'a_1' }).name).toBe('陈老板原声');
    expect(ERROR_MESSAGES_ZH.VOICE_CLONE_FAILED).toContain('声音克隆失败');
    expect(ERROR_MESSAGES_ZH.VOICE_NOT_FOUND).toContain('克隆音色');

    expect([DEFAULT_APP_PORT, DEFAULT_WEB_PORT, DEFAULT_API_PORT, MAX_PORT_SHIFT_ATTEMPTS, PORT_LOCK_FILENAME]).toEqual([3000, 3000, 3001, 100, 'port.lock']);
    expect(LockedPortSchema.parse({ port: 3000, lockedAt: '2026-12-20T00:00:00.000Z' }).port).toBe(3000);
    expect(LockedPortSchema.parse({ port: 3000, apiPort: 3001, lockedAt: '2026-12-20T00:00:00.000Z' }).apiPort).toBe(3001);
    expect(LockedPortSchema.safeParse({ port: 3000, apiPort: 3000, lockedAt: '2026-12-20T00:00:00.000Z' }).success).toBe(false);
  });
});
