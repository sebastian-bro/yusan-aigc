// Unit tests for 11 AI protocol drivers, Dec 2026 provider presets, draft probing, and first/last frame aggregation.
import { describe, expect, it } from 'vitest';
import {
  AUTH_HEADER_MODES,
  CHANNEL_CAPABILITIES,
  CHANNEL_DRIVER_CATALOG,
  CHANNEL_DRIVERS,
  ChannelSchema,
  CreateChannelInputSchema,
  FetchChannelModelsInputSchema,
  FetchChannelModelsResultSchema,
  getChannelDriverLabel,
  getDriversForCapability,
  getPresetsForCapability,
  ProbeChannelInputSchema,
  PROVIDER_PRESETS,
  RemoteModelItemSchema,
  summarizeVideoModelCapabilities,
} from '../src/index.js';

describe('AI protocol driver catalog and Dec 2026 provider presets', () => {
  it('covers all 11 drivers, hides mock in UI by default, and exposes all 4 auth header modes', () => {
    expect(CHANNEL_DRIVERS).toHaveLength(11);
    expect(CHANNEL_DRIVER_CATALOG).toHaveLength(11);
    expect(AUTH_HEADER_MODES).toEqual(['bearer', 'x-api-key', 'x-goog-api-key', 'token']);

    for (const driver of CHANNEL_DRIVERS) {
      expect(getChannelDriverLabel(driver).length).toBeGreaterThan(2);
    }

    const llmDrivers = getDriversForCapability('LLM').map((d) => d.driver);
    expect(llmDrivers).toContain('openai-compat');
    expect(llmDrivers).toContain('anthropic-compat');
    expect(llmDrivers).toContain('gemini-compat');
    expect(llmDrivers).not.toContain('mock');
    expect(getDriversForCapability('LLM', true).map((d) => d.driver)).toContain('mock');

    const videoDrivers = getDriversForCapability('VIDEO').map((d) => d.driver);
    for (const drv of [
      'openai-compat',
      'gemini-compat',
      'dashscope-compat',
      'jimeng-compat',
      'kling-compat',
      'minimax-compat',
      'vidu-compat',
      'muse2api',
    ]) {
      expect(videoDrivers).toContain(drv);
    }
    expect(getDriversForCapability('AUDIO').map((d) => d.driver)).toEqual(['tts-compat']);
    const codeVideoDrivers = getDriversForCapability('CODE_VIDEO').map((d) => d.driver);
    expect(codeVideoDrivers).toEqual(['openai-compat', 'anthropic-compat', 'gemini-compat']);
    expect(getDriversForCapability('CODE_VIDEO', true).map((d) => d.driver)).toContain('mock');
  });

  it('validates every preset against CreateChannelInputSchema and ProbeChannelInputSchema', () => {
    expect(PROVIDER_PRESETS.length).toBe(43);
    expect(getPresetsForCapability('CODE_VIDEO')).toHaveLength(7);
    for (const cap of CHANNEL_CAPABILITIES) {
      expect(getPresetsForCapability(cap).length).toBeGreaterThanOrEqual(4);
    }
    const ids = new Set<string>();
    for (const preset of PROVIDER_PRESETS) {
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      const allowedDrivers = getDriversForCapability(preset.capability).map((d) => d.driver);
      expect(allowedDrivers).toContain(preset.driver);

      const created = CreateChannelInputSchema.parse({
        capability: preset.capability,
        driver: preset.driver,
        name: preset.name,
        baseUrl: preset.baseUrl,
        apiKey: 'placeholder-test-key',
        modelId: preset.modelId,
        capabilitiesMeta: preset.capabilitiesMeta ?? {},
      });
      expect(created.driver).toBe(preset.driver);

      const probed = ProbeChannelInputSchema.parse({
        capability: preset.capability,
        driver: preset.driver,
        baseUrl: preset.baseUrl,
        apiKey: 'placeholder-test-key',
        modelId: preset.modelId,
        capabilitiesMeta: preset.capabilitiesMeta ?? {},
      });
      expect(probed.modelId).toBe(preset.modelId);
    }
  });

  it('aggregates supportsFirstLastFrame across active enabled VIDEO channels', () => {
    const chNoEnd = ChannelSchema.parse({
      id: 'ch_1',
      capability: 'VIDEO',
      driver: 'openai-compat',
      name: 'Sora Relay',
      baseUrl: 'https://api.example.com/v1',
      apiKeyMask: '****1111',
      modelId: 'sora-2',
      capabilitiesMeta: {
        supportedAspectRatios: ['9:16'],
        supportedDurations: [5],
        supportsImageToVideo: true,
        supportsFirstLastFrame: false,
      },
      weight: 100,
      maxConcurrency: 5,
      enabled: true,
      healthStatus: 'HEALTHY',
      lastLatencyMs: 120,
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
    expect(summarizeVideoModelCapabilities([chNoEnd]).supportsFirstLastFrame).toBe(false);

    const chWithEnd = ChannelSchema.parse({
      ...chNoEnd,
      id: 'ch_2',
      driver: 'vidu-compat',
      name: 'Vidu Q3 Pro',
      modelId: 'viduq3-pro',
      capabilitiesMeta: {
        supportedAspectRatios: ['9:16', '16:9'],
        supportedDurations: [4, 5, 8],
        supportsImageToVideo: true,
        supportsFirstLastFrame: true,
        authHeaderMode: 'token',
        submitPath: '/ent/v2/img2video',
        pollPath: '/ent/v2/tasks/{id}/creations',
        healthPath: '/ent/v2/models',
      },
    });
    const summary = summarizeVideoModelCapabilities([chNoEnd, chWithEnd]);
    expect(summary.supportsFirstLastFrame).toBe(true);
    expect(summary.activeModels[1]?.supportsFirstLastFrame).toBe(true);
  });

  it('validates FetchChannelModelsInputSchema (without modelId) and FetchChannelModelsResultSchema', () => {
    const draftFetch = FetchChannelModelsInputSchema.parse({
      capability: 'LLM',
      driver: 'openai-compat',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'placeholder-test-key',
    });
    expect(draftFetch.modelId).toBeUndefined();
    expect(draftFetch.capabilitiesMeta.supportsImageToVideo).toBe(true);

    const savedFetch = FetchChannelModelsInputSchema.parse({
      channelId: 'ch_saved_1',
      capability: 'VLM',
      driver: 'gemini-compat',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    });
    expect(savedFetch.channelId).toBe('ch_saved_1');
    expect(savedFetch.apiKey).toBeUndefined();

    const item = RemoteModelItemSchema.parse({
      id: 'gpt-6.2-sol',
      label: 'GPT-6.2 Sol',
      ownedBy: 'openai',
    });
    const res = FetchChannelModelsResultSchema.parse({
      ok: true,
      supported: true,
      models: [item],
      latencyMs: 145,
      statusCode: 200,
      messageZh: '成功拉取 1 个可用模型',
    });
    expect(res.models[0]?.id).toBe('gpt-6.2-sol');
    expect(res.supported).toBe(true);
  });
});
