// Unit tests for SSRF-safe live model list fetching and multi-vendor payload normalization.
import { describe, expect, it } from 'vitest';
import {
  AiHubRouter,
  parseRemoteModelsPayload,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

function jsonRes(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

function makeCh(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-ml',
    name: 'Model List Channel',
    capability: 'LLM',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'fixture-key-ml-0001',
    model: '',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

describe('parseRemoteModelsPayload', () => {
  it('parses OpenAI data, Gemini models with prefix stripping, raw arrays, dedupes, and caps at 500', () => {
    expect(
      parseRemoteModelsPayload({
        data: [
          { id: 'gpt-6.2-sol', owned_by: 'openai' },
          { id: 'gpt-6.2-sol', owned_by: 'dup' },
          { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
        ],
      }),
    ).toEqual([
      { id: 'gpt-6.2-sol', ownedBy: 'openai' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
    ]);

    expect(
      parseRemoteModelsPayload({
        models: [{ name: 'models/gemini-3.6-flash', displayName: 'Gemini 3.6 Flash' }],
      }),
    ).toEqual([{ id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' }]);

    const overCap = Array.from({ length: 520 }, (_, i) => `model-${i}`);
    expect(parseRemoteModelsPayload(overCap)).toHaveLength(500);
  });
});

describe('AiHubRouter.fetchChannelModels across all protocols', () => {
  it('fetches models for OpenAI, Anthropic, Gemini, and DashScope with exact auth headers', async () => {
    const seen: Array<{ url: string; auth: string | null; xApi: string | null; ver: string | null; xGoog: string | null }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const h = new Headers(init?.headers);
      const url = String(input);
      seen.push({
        url,
        auth: h.get('authorization'),
        xApi: h.get('x-api-key'),
        ver: h.get('anthropic-version'),
        xGoog: h.get('x-goog-api-key'),
      });
      if (url.includes('googleapis.com')) {
        return jsonRes({ models: [{ name: 'models/gemini-3.6-flash', displayName: 'Gemini 3.6' }] });
      }
      if (url.includes('anthropic.com')) {
        return jsonRes({ data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude 5.5' }] });
      }
      return jsonRes({ data: [{ id: 'qwen3.8-max', owned_by: 'alibaba' }] });
    };
    const router = new AiHubRouter({ fetchImpl, dnsLookup: publicDns });

    const oa = await router.fetchChannelModels(makeCh({ driver: 'openai-compat', baseUrl: 'https://api.openai.com/v1' }));
    const an = await router.fetchChannelModels(makeCh({ driver: 'anthropic-compat', baseUrl: 'https://api.anthropic.com/v1' }));
    const gm = await router.fetchChannelModels(makeCh({ driver: 'gemini-compat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' }));
    const ds = await router.fetchChannelModels(makeCh({ driver: 'dashscope-compat', capability: 'VIDEO', baseUrl: 'https://dashscope.aliyuncs.com' }));

    expect(oa.ok && oa.supported && oa.models[0]?.id === 'qwen3.8-max').toBe(true);
    expect(an.ok && an.models[0]?.label === 'Claude 5.5').toBe(true);
    expect(gm.ok && gm.models[0]?.id === 'gemini-3.6-flash').toBe(true);
    expect(ds.ok && ds.models[0]?.id === 'qwen3.8-max').toBe(true);
    expect(seen[0]?.url).toBe('https://api.openai.com/v1/models');
    expect(seen[1]?.xApi).toBe('fixture-key-ml-0001');
    expect(seen[1]?.ver).toBe('2023-06-01');
    expect(seen[2]?.url).toBe('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200');
    expect(seen[2]?.xGoog).toBe('fixture-key-ml-0001');
    expect(seen[3]?.url).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/models');
  });

  it('returns graceful unsupported status for native video/Fish endpoints and supports custom healthPath relay', async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      if (String(input).includes('minimaxi.com')) return jsonRes({ error: 'not found' }, 404);
      return jsonRes({ data: [{ id: 'kling-v3-pro' }] });
    };
    const router = new AiHubRouter({ fetchImpl, dnsLookup: publicDns });

    const klingNative = await router.fetchChannelModels(makeCh({ driver: 'kling-compat', capability: 'VIDEO', baseUrl: 'https://api.klingai.com' }));
    const viduNative = await router.fetchChannelModels(makeCh({ driver: 'vidu-compat', capability: 'VIDEO', baseUrl: 'https://api.vidu.cn' }));
    const fishNative = await router.fetchChannelModels(makeCh({ driver: 'tts-compat', capability: 'AUDIO', baseUrl: 'https://api.fish.audio', extraConfig: { protocol: 'fish' } }));
    const mm404 = await router.fetchChannelModels(makeCh({ driver: 'minimax-compat', capability: 'VIDEO', baseUrl: 'https://api.minimaxi.com' }));
    const klingRelay = await router.fetchChannelModels(makeCh({ driver: 'kling-compat', capability: 'VIDEO', baseUrl: 'https://relay.example.test', extraConfig: { healthPath: '/v1/models' } }));

    expect(klingNative.ok && !klingNative.supported).toBe(true);
    expect(viduNative.ok && !viduNative.supported).toBe(true);
    expect(fishNative.ok && !fishNative.supported).toBe(true);
    expect(mm404.ok && !mm404.supported && mm404.statusCode === 404).toBe(true);
    expect(klingRelay.ok && klingRelay.supported && klingRelay.models[0]?.id === 'kling-v3-pro').toBe(true);
    expect(urls).toContain('https://relay.example.test/v1/models');
  });

  it('blocks SSRF loopback endpoints safely and supports mock driver sample list', async () => {
    const router = new AiHubRouter({});
    const blocked = await router.fetchChannelModels(
      makeCh({ driver: 'openai-compat', baseUrl: 'http://127.0.0.1:3000/v1' }),
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain('禁止访问');

    const mockRes = await router.fetchChannelModels(
      makeCh({ driver: 'mock', capability: 'LLM', model: 'mock-llm-demo' }),
    );
    expect(mockRes.ok && mockRes.supported && mockRes.models.length >= 2).toBe(true);
  });
});
