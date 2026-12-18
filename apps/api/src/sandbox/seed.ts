// In-memory sandbox seeder: 3 accounts, 6 channels (incl. 2 VIDEO), 10 templates, menus, single & multi demos.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { encryptApiKey, maskApiKey } from '@yusan/ai-hub';
import {
  ChannelCapabilitiesMetaSchema,
  DEFAULT_SITE_FOOTER,
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  type MenuGroup,
  type VideoTemplate,
} from '@yusan/shared';
import { SEED_MENU_GROUPS } from '../seed/menus.js';
import { SEED_TEMPLATES } from '../seed/templates-more.js';
import { hashPassword } from '../services/password.js';
import { SandboxMediaStore } from './media.js';
import {
  createMultiSegmentDemoWorkflow,
  createSingleClipDemoWorkflow,
} from './seed-workflow.js';
import type { SandboxChannel, SandboxStore, SandboxUser } from './types.js';

function buildSeedMenuGroups(): MenuGroup[] {
  return SEED_MENU_GROUPS.map((g, gIdx) => {
    const groupId = `mg_${gIdx + 1}`;
    return {
      id: groupId, dimension: g.dimension, usage: g.usage, code: g.code,
      title: g.title, description: g.description, multiSelect: g.multiSelect,
      maxSelections: g.maxSelections, required: g.required, sortOrder: g.sortOrder, enabled: true,
      items: g.items.map((item, iIdx) => ({
        id: `mi_${gIdx + 1}_${iIdx + 1}`, groupId, dimension: item.dimension, code: item.code,
        label: item.label, subtitle: item.subtitle, icon: item.icon, badge: item.badge,
        promptFragment: item.promptFragment, negativeFragment: item.negativeFragment,
        applicableTemplateSlugs: [...item.applicableTemplateSlugs],
        recommendedParams: { ...item.recommendedParams }, sortOrder: item.sortOrder, enabled: true,
      })),
    };
  });
}

function buildSeedTemplates(nowIso: string): VideoTemplate[] {
  return SEED_TEMPLATES.map((tpl, idx) => ({
    id: `tpl_${idx + 1}`,
    slug: tpl.slug,
    name: tpl.name,
    category: tpl.category,
    tagline: tpl.tagline,
    coverTheme: tpl.coverTheme,
    styleGuideSummary: tpl.styleGuideSummary,
    suggestedStructureMode: tpl.suggestedStructureMode,
    videoCostCount: tpl.videoCostCount,
    defaultBusinessNamePlaceholder: tpl.defaultBusinessNamePlaceholder,
    defaultProductPlaceholder: tpl.defaultProductPlaceholder,
    defaultHookPlaceholder: tpl.defaultHookPlaceholder,
    fullSkillMd: tpl.fullSkillMd,
    shortRule: tpl.shortRule,
    enabled: true,
    sortOrder: tpl.sortOrder,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
}

function makeChannel(
  enc: string,
  mask: string,
  nowIso: string,
  spec: Pick<SandboxChannel, 'id' | 'capability' | 'name' | 'baseUrl' | 'modelId' | 'extraModels' | 'weight' | 'maxConcurrency' | 'lastLatencyMs'> & {
    meta: Record<string, unknown>;
  },
): SandboxChannel {
  return {
    id: spec.id, capability: spec.capability, driver: 'mock', name: spec.name, baseUrl: spec.baseUrl,
    apiKeyEncrypted: enc, apiKeyMask: mask, modelId: spec.modelId, extraModels: spec.extraModels,
    capabilitiesMeta: ChannelCapabilitiesMetaSchema.parse(spec.meta),
    weight: spec.weight, maxConcurrency: spec.maxConcurrency, enabled: true,
    healthStatus: 'HEALTHY', lastLatencyMs: spec.lastLatencyMs, updatedAt: nowIso,
  };
}

function buildSeedChannels(masterKey: string, nowIso: string): SandboxChannel[] {
  const placeholder = 'demo-sandbox-placeholder-token-0001';
  const enc = encryptApiKey(placeholder, masterKey);
  const mask = maskApiKey(placeholder);
  return [
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_vlm', capability: 'VLM', name: 'AI 视觉识图主力通道', baseUrl: 'https://vlm.sandbox.local/v1',
      modelId: 'yusan-vlm-vision-pro', extraModels: ['yusan-vlm-fast'], weight: 100, maxConcurrency: 20, lastLatencyMs: 210, meta: { maxImages: 8 },
    }),
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_llm', capability: 'LLM', name: 'AI 爆款文案与编剧通道', baseUrl: 'https://llm.sandbox.local/v1',
      modelId: 'yusan-director-llm-v4', extraModels: ['yusan-copy-fast'], weight: 100, maxConcurrency: 30, lastLatencyMs: 185, meta: { jsonMode: true },
    }),
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_image', capability: 'IMAGE', name: 'AI 首帧生图与改图通道', baseUrl: 'https://img.sandbox.local/v1',
      modelId: 'yusan-image-studio-hd', extraModels: ['yusan-image-inpaint'], weight: 100, maxConcurrency: 15, lastLatencyMs: 640, meta: { inpaint: true },
    }),
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_video', capability: 'VIDEO', name: 'AI 主力视频渲染通道', baseUrl: 'https://video.sandbox.local/v1',
      modelId: 'cinema-video-v3', extraModels: ['cinema-video-pro'], weight: 120, maxConcurrency: 10, lastLatencyMs: 1120,
      meta: { supportedAspectRatios: ['9:16', '16:9', '1:1'], supportedDurations: [5, 8, 10], supportsImageToVideo: true, supportsFirstLastFrame: true },
    }),
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_video_backup', capability: 'VIDEO', name: 'AI 备用高速视频通道', baseUrl: 'https://video-fast.sandbox.local/v1',
      modelId: 'cinema-video-fast', extraModels: [], weight: 80, maxConcurrency: 15, lastLatencyMs: 780,
      meta: { supportedAspectRatios: ['9:16', '16:9'], supportedDurations: [5, 10], supportsImageToVideo: true, supportsFirstLastFrame: false },
    }),
    makeChannel(enc, mask, nowIso, {
      id: 'ch_global_audio', capability: 'AUDIO', name: 'AI 爆款口播配音通道', baseUrl: 'https://audio.sandbox.local/v1',
      modelId: 'yusan-voice-natural-v2', extraModels: ['yusan-voice-energetic'], weight: 100, maxConcurrency: 25, lastLatencyMs: 160, meta: { voices: ['warm-boss', 'energetic-host'] },
    }),
  ];
}

async function buildSeedUsers(nowIso: string): Promise<SandboxUser[]> {
  const [adminHash, userHash] = await Promise.all([
    hashPassword('Admin123456!'),
    hashPassword('User123456!'),
  ]);
  return [
    { id: 'usr_admin', username: 'admin', displayName: '系统管理员', passwordHash: adminHash, role: 'ADMIN', status: 'ACTIVE', sessionVersion: 1, videoQuotaRemaining: 0, videoQuotaFrozen: 0, videoQuotaUsed: 2, videoQuotaUnlimited: true, maxConcurrency: 10, expiresAt: null, createdAt: nowIso },
    { id: 'usr_laozhao', username: 'laozhao', displayName: '老灶火锅老板', passwordHash: userHash, role: 'USER', status: 'ACTIVE', sessionVersion: 1, videoQuotaRemaining: 30, videoQuotaFrozen: 0, videoQuotaUsed: 2, videoQuotaUnlimited: false, maxConcurrency: 4, expiresAt: null, createdAt: nowIso },
    { id: 'usr_hongda', username: 'hongda', displayName: '宏达五金厂长', passwordHash: userHash, role: 'USER', status: 'ACTIVE', sessionVersion: 1, videoQuotaRemaining: 50, videoQuotaFrozen: 0, videoQuotaUsed: 0, videoQuotaUnlimited: false, maxConcurrency: 4, expiresAt: null, createdAt: nowIso },
  ];
}

function buildSeedLedgers(nowIso: string) {
  return [
    { id: 'led_seed_1', userId: 'usr_laozhao', username: 'laozhao', workflowId: null, action: 'ADMIN_ADJUST' as const, deltaVideos: 32, balanceAfter: 32, reason: '管理员开户初始视频次数', createdAt: nowIso },
    { id: 'led_seed_2', userId: 'usr_laozhao', username: 'laozhao', workflowId: 'wf_demo_laozhao_single', action: 'SETTLE' as const, deltaVideos: 0, balanceAfter: 31, reason: '完成单镜视频结算：老灶记忆·单镜8秒门店引流', createdAt: nowIso },
    { id: 'led_seed_3', userId: 'usr_laozhao', username: 'laozhao', workflowId: 'wf_demo_laozhao_multi', action: 'SETTLE' as const, deltaVideos: 0, balanceAfter: 30, reason: '完成多段视频结算：宏达源头厂·双段10秒实力背书', createdAt: nowIso },
  ];
}

export async function createSeededSandboxStore(
  publicBaseUrl = '',
  options?: { uninitialized?: boolean },
): Promise<SandboxStore> {
  const nowIso = new Date().toISOString();
  const masterKey = crypto.randomBytes(32).toString('hex');
  const uninitialized =
    options?.uninitialized ??
    ['1', 'true', 'yes'].includes((process.env.SANDBOX_UNINITIALIZED ?? '').trim().toLowerCase());
  const users = uninitialized ? [] : await buildSeedUsers(nowIso);
  const media = new SandboxMediaStore(publicBaseUrl);
  const templates = buildSeedTemplates(nowIso);
  const foodTplId =
    templates.find((t) => t.slug === 'short-drama-restaurant')?.id ?? templates[0]?.id ?? 'tpl_1';
  const factoryTplId =
    templates.find((t) => t.slug === 'factory-strength')?.id ?? templates[0]?.id ?? 'tpl_1';
  const demos = uninitialized
    ? []
    : [
        createSingleClipDemoWorkflow(media, 'usr_laozhao', 'wf_demo_laozhao_single', foodTplId, nowIso),
        createMultiSegmentDemoWorkflow(media, 'usr_laozhao', 'wf_demo_laozhao_multi', factoryTplId, nowIso),
        createSingleClipDemoWorkflow(media, 'usr_admin', 'wf_demo_admin_single', foodTplId, nowIso),
        createMultiSegmentDemoWorkflow(media, 'usr_admin', 'wf_demo_admin_multi', factoryTplId, nowIso),
      ];
  return {
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    masterKey,
    revokedTokens: new Set(),
    globalRevokedBefore: 0,
    initialized: !uninitialized,
    branding: {
      siteName: DEFAULT_SITE_NAME, siteSubtitle: DEFAULT_SITE_SUBTITLE, logoUrl: null,
      defaultThemeMode: 'system', defaultThemePalette: 'vermilion',
      footerText: DEFAULT_SITE_FOOTER,
    },
    users: new Map(users.map((u) => [u.id, u])),
    menuGroups: buildSeedMenuGroups(),
    templates,
    channels: new Map(buildSeedChannels(masterKey, nowIso).map((c) => [c.id, c])),
    assets: new Map(demos.map((d) => [d.asset.id, d.asset])),
    voices: new Map(),
    workflows: new Map(demos.map((d) => [d.workflow.id, d.workflow])),
    ledgers: uninitialized ? [] : buildSeedLedgers(nowIso),
    events: new EventEmitter(),
    media,
  };
}
