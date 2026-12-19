// Offline unit tests for authHeaderMode, multi-prefix URL dedup, OpenAI video, Anthropic, and Gemini drivers.
import { describe, expect, it } from 'vitest';
import { buildAuthHeaders, buildEndpointUrl } from '../src/drivers/http.js';
import {
  CHANNEL_DRIVERS,
  anthropicCompatDriver,
  createDefaultDriverRegistry,
  geminiCompatDriver,
  openAiCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const IMG_DATA_URI = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';

function jsonRes(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

function makeCh(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-3p',
    name: 'Third-Party Test',
    capability: 'LLM',
    driver: 'openai-compat',
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'fixture-key-3p-0001',
    model: 'demo-model',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

describe('HTTP URL prefix dedup, authHeaderMode, and 11-driver registry', () => {
  it('deduplicates /v1, /v1beta, /api/v1, /api/v3, and /api/paas/v4 prefixes cleanly', () => {
    expect(buildEndpointUrl('https://api.anthropic.com/v1', '/v1/messages')).toBe('https://api.anthropic.com/v1/messages');
    expect(buildEndpointUrl('https://generativelanguage.googleapis.com/v1beta', '/v1beta/models')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models',
    );
    expect(buildEndpointUrl('https://dashscope.aliyuncs.com/api/v1/', '/api/v1/tasks/1')).toBe(
      'https://dashscope.aliyuncs.com/api/v1/tasks/1',
    );
    expect(buildEndpointUrl('https://ark.cn-beijing.volces.com/api/v3', '/api/v3/contents/generations/tasks')).toBe(
      'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks',
    );
    expect(buildEndpointUrl('https://open.bigmodel.cn/api/paas/v4', '/api/paas/v4/chat/completions')).toBe(
      'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    );
  });

  it('builds auth headers for bearer, x-api-key, x-goog-api-key, token, and registers all 11 drivers', () => {
    expect(buildAuthHeaders(makeCh({}), undefined, 'bearer').Authorization).toBe('Bearer fixture-key-3p-0001');
    expect(buildAuthHeaders(makeCh({}), undefined, 'x-api-key')['x-api-key']).toBe('fixture-key-3p-0001');
    expect(buildAuthHeaders(makeCh({}), undefined, 'x-goog-api-key')['x-goog-api-key']).toBe('fixture-key-3p-0001');
    expect(buildAuthHeaders(makeCh({}), undefined, 'token').Authorization).toBe('Token fixture-key-3p-0001');
    const override = buildAuthHeaders(makeCh({ extraConfig: { authHeaderMode: 'bearer' } }), undefined, 'token');
    expect(override.Authorization).toBe('Bearer fixture-key-3p-0001');

    const registry = createDefaultDriverRegistry();
    expect(CHANNEL_DRIVERS).toHaveLength(11);
    for (const id of CHANNEL_DRIVERS) {
      expect(registry.has(id), `missing driver ${id}`).toBe(true);
    }
  });
});

describe('openai-compat video and anthropic-compat VLM/LLM drivers', () => {
  it('submits and polls openai-compat VIDEO with custom submitPath and pollPath', async () => {
    const urls: string[] = [];
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (input, init) => {
      urls.push(String(input));
      if (init?.method === 'POST') {
        body = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return jsonRes({ id: 'sora-99', status: 'queued' });
      }
      return jsonRes({ id: 'sora-99', status: 'completed', data: [{ url: 'https://cdn.example.test/sora-99.mp4' }] });
    };
    const ch = makeCh({
      capability: 'VIDEO',
      model: 'sora-2',
      extraConfig: { submitPath: '/v1/videos', pollPath: '/v1/videos/{id}' },
    });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const sub = await openAiCompatDriver.video?.submitVideo(
      ch,
      { prompt: '慢镜特写', imageUrl: 'https://cdn.example.test/a.jpg', durationSeconds: 8, aspectRatio: '9:16' },
      opts,
    );
    const poll = await openAiCompatDriver.video?.pollVideo(ch, { taskId: sub?.taskId ?? '' }, opts);
    expect(urls).toEqual(['https://api.example.test/v1/videos', 'https://api.example.test/v1/videos/sora-99']);
    expect(body.seconds).toBe('8');
    expect(poll?.status).toBe('SUCCEEDED');
    expect(poll?.videoUrl).toBe('https://cdn.example.test/sora-99.mp4');
  });

  it('executes anthropic-compat VLM, LLM, and /v1/models connectivity with x-api-key & anthropic-version', async () => {
    const seenHeaders: Array<Record<string, string>> = [];
    const seenBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      seenHeaders.push(Object.fromEntries(new Headers(init?.headers).entries()));
      if (String(input).endsWith('/models')) return jsonRes({ data: [{ id: 'claude-sonnet-5-5' }] });
      seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return jsonRes({
        content: [{ type: 'text', text: '{"category":"美食","summary":"火锅特写","sellingPoints":["麻辣鲜香"]}' }],
        usage: { input_tokens: 80, output_tokens: 40 },
      });
    };
    const ch = makeCh({
      driver: 'anthropic-compat',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet-5-5',
      extraConfig: { anthropicVersion: '2024-01-01' },
    });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const llm = await anthropicCompatDriver.llm?.complete(
      ch,
      { messages: [{ role: 'system', content: '你是导演' }, { role: 'user', content: '写脚本' }], responseFormat: 'json' },
      opts,
    );
    const vlm = await anthropicCompatDriver.vlm?.analyzeImage(ch, { imageUrl: IMG_DATA_URI, prompt: '识别画面' }, opts);
    const health = await anthropicCompatDriver.checkConnectivity(ch, opts);

    expect(llm?.parsedJson?.category).toBe('美食');
    expect(llm?.usage?.totalTokens).toBe(120);
    expect(seenBodies[0]?.system).toBe('你是导演');
    const vlmMsgs = seenBodies[1]?.messages as Array<{ content: Array<{ source?: { type: string; media_type: string } }> }>;
    expect(vlmMsgs[0]?.content[0]?.source?.type).toBe('base64');
    expect(vlmMsgs[0]?.content[0]?.source?.media_type).toBe('image/jpeg');
    expect(vlm?.tags.category).toBe('美食');
    expect(health.ok).toBe(true);
    expect(seenHeaders[0]?.['x-api-key']).toBe('fixture-key-3p-0001');
    expect(seenHeaders[0]?.['anthropic-version']).toBe('2024-01-01');
  });
});

describe('gemini-compat VLM, LLM, Nano Banana / Imagen, Veo, and probe', () => {
  it('handles Gemini VLM, LLM JSON mode, and /v1beta/models probe with x-goog-api-key', async () => {
    const seenUrls: string[] = [];
    let apiKeyHeader: string | null = null;
    const fetchImpl: typeof fetch = async (input, init) => {
      seenUrls.push(String(input));
      apiKeyHeader = new Headers(init?.headers).get('x-goog-api-key');
      if (String(input).endsWith('/models')) return jsonRes({ models: [] });
      return jsonRes({
        candidates: [{ content: { parts: [{ text: '{"category":"饮品","summary":"鲜果茶"}' }] } }],
        usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 25, totalTokenCount: 75 },
      });
    };
    const ch = makeCh({
      driver: 'gemini-compat',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-3.6-flash',
    });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const llm = await geminiCompatDriver.llm?.complete(
      ch,
      { messages: [{ role: 'user', content: '写口播' }], responseFormat: 'json' },
      opts,
    );
    const vlm = await geminiCompatDriver.vlm?.analyzeImage(ch, { imageUrl: IMG_DATA_URI, prompt: '识图' }, opts);
    const health = await geminiCompatDriver.checkConnectivity(ch, opts);

    expect(apiKeyHeader).toBe('fixture-key-3p-0001');
    expect(llm?.parsedJson?.category).toBe('饮品');
    expect(vlm?.tags.category).toBe('饮品');
    expect(health.ok).toBe(true);
    expect(seenUrls[0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
  });

  it('handles Nano Banana generateContent image, Imagen predict, and Veo predictLongRunning video', async () => {
    const urls: string[] = [];
    const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith(':predict')) return jsonRes({ predictions: [{ bytesBase64Encoded: pngB64, mimeType: 'image/png' }] });
      if (url.endsWith(':generateContent')) {
        return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { data: pngB64, mimeType: 'image/png' } }] } }] });
      }
      if (url.endsWith(':predictLongRunning')) return jsonRes({ name: 'models/veo-3.1/operations/op-123' });
      return jsonRes({
        done: true,
        response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'https://cdn.example.test/veo.mp4' } }] } },
      });
    };
    const base = { driver: 'gemini-compat' as const, baseUrl: 'https://generativelanguage.googleapis.com/v1beta' };
    const opts = { fetchImpl, dnsLookup: publicDns };
    const nano = await geminiCompatDriver.image?.generateImage(
      makeCh({ ...base, capability: 'IMAGE', model: 'gemini-nano-banana-2.1' }),
      { prompt: '主图', referenceImageUrl: IMG_DATA_URI },
      opts,
    );
    const imagen = await geminiCompatDriver.image?.generateImage(
      makeCh({ ...base, capability: 'IMAGE', model: 'imagen-4.0-generate' }),
      { prompt: '海报', aspectRatio: '9:16' },
      opts,
    );
    const veoCh = makeCh({ ...base, capability: 'VIDEO', model: 'veo-3.1-generate-preview' });
    const veoSub = await geminiCompatDriver.video?.submitVideo(veoCh, { prompt: '推进', imageUrl: IMG_DATA_URI, durationSeconds: 8 }, opts);
    const veoPoll = await geminiCompatDriver.video?.pollVideo(veoCh, { taskId: veoSub?.taskId ?? '' }, opts);

    expect(nano?.images[0]?.mimeType).toBe('image/png');
    expect(imagen?.images[0]?.base64).toBe(pngB64);
    expect(veoSub?.taskId).toBe('models/veo-3.1/operations/op-123');
    expect(veoPoll?.status).toBe('SUCCEEDED');
    expect(veoPoll?.videoUrl).toBe('https://cdn.example.test/veo.mp4');
    expect(urls[3]).toBe('https://generativelanguage.googleapis.com/v1beta/models/veo-3.1/operations/op-123');
  });
});
