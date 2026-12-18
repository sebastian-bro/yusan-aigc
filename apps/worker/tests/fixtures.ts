// Reusable offline global channel, spec-agnostic template, menu, and payload builders for tests.
import type { ChannelConfig } from '@yusan/ai-hub';
import type { MenuItem, VisualSegment } from '@yusan/shared';
import type { CompilableTemplateInput, VideoGenerateJobPayload } from '../src/contracts.js';
import { TEST_S3_ORIGIN } from './harness.js';

function makeMockChannel(
  id: string,
  capability: ChannelConfig['capability'],
  extra?: Partial<ChannelConfig>,
): ChannelConfig {
  return {
    id,
    name: `Mock ${capability}`,
    capability,
    driver: 'mock',
    baseUrl: 'https://mock.yusan.local',
    apiKey: `mock-key-${capability.toLowerCase()}`,
    model: `mock-${capability.toLowerCase()}-v1`,
    enabled: true,
    weight: 100,
    featureTags: ['9:16', '16:9', '1:1', 'i2v'],
    ...extra,
  };
}

export function buildMockGlobalChannels(): ChannelConfig[] {
  return [
    makeMockChannel('ch-vlm-1', 'VLM'),
    makeMockChannel('ch-llm-1', 'LLM'),
    makeMockChannel('ch-img-1', 'IMAGE'),
    makeMockChannel('ch-vid-1', 'VIDEO', { extraConfig: { pollSteps: 2 } }),
    makeMockChannel('ch-audio-1', 'AUDIO'),
  ];
}

export function buildSampleTemplate(): CompilableTemplateInput {
  return {
    id: 'tpl-hotpot-1',
    slug: 'smoky-food-real',
    name: '烟火气美食实拍',
    category: 'RESTAURANT',
    tagline: '锅气沸腾与拉丝细节直击食欲',
    styleGuideSummary: '前段热气强冲击 + 现切食材特写 + 门店福利收口',
    suggestedStructureMode: 'SINGLE_CLIP',
    videoCostCount: 1,
    shortRule: '真实暖光烟火气，突出食材新鲜纹理与到店转化引导',
    fullSkillMd: '你是本地生活短视频爆款导演，根据文案与动态规格输出高完播画面方案。',
  };
}

export function buildSampleMenuItems(): MenuItem[] {
  return [
    {
      id: 'menu-style-1',
      groupId: 'grp-style',
      dimension: 'VISUAL_STYLE',
      code: 'smoke-real',
      label: '手机实拍烟火气',
      subtitle: '真实暖色调质感',
      icon: 'flame',
      badge: '热门',
      promptFragment: '真实探店暖光烟火气，自然景深',
      negativeFragment: '塑料假光',
      applicableTemplateSlugs: ['smoky-food-real'],
      recommendedParams: {},
      sortOrder: 1,
      enabled: true,
    },
    {
      id: 'menu-hook-1',
      groupId: 'grp-hook',
      dimension: 'CONVERSION_HOOK',
      code: 'city-deal',
      label: '同城福利钩子',
      subtitle: '前3秒抓人',
      icon: 'zap',
      badge: null,
      promptFragment: '同城刷到先别划走，双人招牌套餐限时特惠',
      negativeFragment: '',
      applicableTemplateSlugs: [],
      recommendedParams: {},
      sortOrder: 1,
      enabled: true,
    },
  ];
}

export function buildSampleVoicePackMenuItem(voiceId = 'warm-boss'): MenuItem {
  return {
    id: 'menu-voice-1',
    groupId: 'grp-voice',
    dimension: 'VOICE_PACK',
    code: 'voice_warm_boss',
    label: '真诚老板聊天腔',
    subtitle: '接地气强信任感',
    icon: 'user-check',
    badge: '推荐',
    promptFragment: '自然亲和的真实老板聊天口吻',
    negativeFragment: '',
    applicableTemplateSlugs: [],
    recommendedParams: { voiceId },
    sortOrder: 1,
    enabled: true,
  };
}

export function buildSampleFixMenuItems(): MenuItem[] {
  return [
    {
      id: 'fix-steam-1',
      groupId: 'grp-fix',
      dimension: 'ANNOTATION_FIX',
      code: 'boost-steam',
      label: '加强热气沸腾',
      subtitle: '增强锅气与蒸汽层次',
      icon: 'flame',
      badge: null,
      promptFragment: '增强热气腾腾的细腻蒸汽与红油高光质感',
      negativeFragment: 'dry cold food',
      applicableTemplateSlugs: [],
      recommendedParams: {},
      sortOrder: 1,
      enabled: true,
    },
  ];
}

export function buildVideoGeneratePayload(
  overrides: Partial<VideoGenerateJobPayload> = {},
): VideoGenerateJobPayload {
  return {
    jobType: 'video_generate',
    workflowId: 'wf_demo_01',
    userId: 'usr_demo',
    idempotencyKey: 'idem_video_0001',
    reservedVideos: 1,
    structureMode: 'SINGLE_CLIP',
    aspectRatio: '9:16',
    clipDurationSec: 8,
    sourceAssets: [
      {
        id: 'asset-1',
        publicUrl: `${TEST_S3_ORIGIN}/users/usr_demo/uploads/hotpot.jpg`,
        storageKey: 'users/usr_demo/uploads/hotpot.jpg',
        kind: 'IMAGE',
        mimeType: 'image/jpeg',
      },
    ],
    template: buildSampleTemplate(),
    menuItems: buildSampleMenuItems(),
    businessName: '山城老味火锅',
    productHighlights: '现炒牛油锅底配鲜切吊龙',
    promoHook: '9.9元抢招牌鲜切吊龙',
    rescueBlurryPhotos: false,
    selectedSegmentImageUrls: {},
    enableAudio: true,
    enableSubtitle: true,
    generateKeyframes: false,
    ...overrides,
  };
}

export function buildSampleSegments(clipDurationSec = 5): VisualSegment[] {
  return [
    {
      segmentIndex: 1,
      title: '开场吸睛',
      durationSec: clipDurationSec,
      narration: '同城吃货先别划走，这口现炒牛油锅底太香了',
      visualPrompt: '招牌火锅沸腾红油与蒸汽特写',
      cameraHint: '急速推进特写',
      imagePrompt: '9:16 招牌火锅沸腾红油特写首帧',
      boundAssetId: null,
      selectedImageUrl: null,
    },
    {
      segmentIndex: 2,
      title: '卖点呈现',
      durationSec: clipDurationSec,
      narration: '每天现切鲜牛肉下锅十秒就弹牙入味',
      visualPrompt: '筷子夹起现切牛肉展现鲜嫩纹理',
      cameraHint: '缓慢环绕微距',
      imagePrompt: '9:16 现切牛肉微距特写首帧',
      boundAssetId: null,
      selectedImageUrl: null,
    },
  ];
}
