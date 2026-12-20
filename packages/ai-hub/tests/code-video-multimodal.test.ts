// Unit tests for CODE_VIDEO 6th capability routing, multimodal attachments, and mock OralEditScript.
import { describe, expect, it } from 'vitest';
import {
  AiHubRouter,
  CHANNEL_CAPABILITIES,
  anthropicCompatDriver,
  geminiCompatDriver,
  openAiCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
  type LlmCompleteRequest,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const IMG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64');
const AUDIO_B64 = Buffer.from('ID3_AUDIO_BYTES').toString('base64');

function jsonRes(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

function makeChannel(overrides: Partial<ChannelConfig> & { id: string }): ChannelConfig {
  return {
    name: overrides.id,
    capability: 'CODE_VIDEO',
    driver: 'mock',
    baseUrl: 'https://api.example.test/v1',
    apiKey: 'fixture-key-code-0001',
    model: 'demo-code-model',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

const multimodalRequest: LlmCompleteRequest = {
  messages: [
    { role: 'system', content: '你是口播视频代码剪辑导演' },
    { role: 'user', content: '结合画面和音频生成编程讲解插卡 JSON' },
  ],
  responseFormat: 'json',
  inlineImages: [{ base64: IMG_B64, mimeType: 'image/jpeg' }],
  inlineAudio: { base64: AUDIO_B64, mimeType: 'audio/mpeg' },
};

describe('CODE_VIDEO routing isolation and mock OralEditScript', () => {
  it('routes completeCodeVideo strictly to CODE_VIDEO channels and never leaks into LLM channels', async () => {
    expect(CHANNEL_CAPABILITIES).toContain('CODE_VIDEO');
    const llmOnlyRouter = new AiHubRouter({
      channels: [makeChannel({ id: 'llm-only', capability: 'LLM', driver: 'mock' })],
    });
    await expect(llmOnlyRouter.completeCodeVideo(multimodalRequest)).rejects.toMatchObject({
      code: 'NO_AVAILABLE_CHANNEL',
    });

    const mixedRouter = new AiHubRouter({
      channels: [
        makeChannel({ id: 'llm-main', capability: 'LLM', driver: 'mock', priority: 99 }),
        makeChannel({ id: 'code-main', capability: 'CODE_VIDEO', driver: 'mock', priority: 1 }),
      ],
    });
    const res = await mixedRouter.completeCodeVideo(multimodalRequest);
    expect(res.channelId).toBe('code-main');
    expect(res.data.parsedJson?.styleTheme).toBe('TECH_DARK');
    expect(Array.isArray(res.data.parsedJson?.overlays)).toBe(true);
    expect(Array.isArray(res.data.parsedJson?.subtitles)).toBe(true);
  });
});

describe('Multimodal inlineImages & inlineAudio serialization across CODE_VIDEO drivers', () => {
  it('serializes inlineImages in openai-compat and anthropic-compat and supports listModels + probe', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/models')) return jsonRes({ data: [{ id: 'claude-sonnet-5-5' }] });
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      if (url.includes('anthropic.com')) {
        return jsonRes({ content: [{ type: 'text', text: '{"summaryTitle":"Claude脚本","overlays":[],"subtitles":[]}' }] });
      }
      return jsonRes({ choices: [{ message: { content: '{"summaryTitle":"OpenAI脚本","overlays":[],"subtitles":[]}' } }] });
    };
    const opts = { fetchImpl, dnsLookup: publicDns };
    const oaCh = makeChannel({ id: 'oa-code', driver: 'openai-compat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol' });
    const anCh = makeChannel({ id: 'an-code', driver: 'anthropic-compat', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' });

    const oaRes = await openAiCompatDriver.llm?.complete(oaCh, multimodalRequest, opts);
    const anRes = await anthropicCompatDriver.llm?.complete(anCh, multimodalRequest, opts);
    const anProbe = await anthropicCompatDriver.checkConnectivity(anCh, opts);
    const anModels = await anthropicCompatDriver.listModels?.(anCh, opts);

    expect(oaRes?.parsedJson?.summaryTitle).toBe('OpenAI脚本');
    expect(anRes?.parsedJson?.summaryTitle).toBe('Claude脚本');
    const oaMsgs = capturedBodies[0]?.messages as Array<{ content: unknown }>;
    const oaParts = oaMsgs[1]?.content as Array<{ type: string; image_url?: { url: string } }>;
    expect(oaParts[1]?.type).toBe('image_url');
    expect(oaParts[1]?.image_url?.url).toBe(`data:image/jpeg;base64,${IMG_B64}`);

    const anMsgs = capturedBodies[1]?.messages as Array<{ content: Array<{ type: string; source?: { media_type: string; data: string } }> }>;
    expect(anMsgs[0]?.content[1]?.type).toBe('image');
    expect(anMsgs[0]?.content[1]?.source).toEqual({ type: 'base64', media_type: 'image/jpeg', data: IMG_B64 });
    expect(anProbe.ok && anModels?.ok && anModels.models[0]?.id === 'claude-sonnet-5-5').toBe(true);
  });

  it('serializes BOTH inlineImages and inlineAudio in gemini-compat CODE_VIDEO channel', async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/models?')) return jsonRes({ models: [{ name: 'models/gemini-3.6-flash' }] });
      if (url.endsWith('/models')) return jsonRes({ models: [] });
      body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return jsonRes({
        candidates: [{ content: { parts: [{ text: '{"summaryTitle":"Gemini音视频直解","overlays":[],"subtitles":[]}' }] } }],
      });
    };
    const ch = makeChannel({
      id: 'gm-code',
      driver: 'gemini-compat',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-3.6-flash',
    });
    const router = new AiHubRouter({ channels: [ch], fetchImpl, dnsLookup: publicDns });
    const res = await router.completeCodeVideo(multimodalRequest);
    const probe = await router.testChannelConnectivity(ch);
    const models = await router.fetchChannelModels(ch);

    const contents = body.contents as Array<{ parts: Array<{ inline_data?: { mime_type: string; data: string } }> }>;
    expect(contents[0]?.parts[1]?.inline_data).toEqual({ mime_type: 'image/jpeg', data: IMG_B64 });
    expect(contents[0]?.parts[2]?.inline_data).toEqual({ mime_type: 'audio/mpeg', data: AUDIO_B64 });
    expect(res.data.parsedJson?.summaryTitle).toBe('Gemini音视频直解');
    expect(probe.ok && models.ok && models.models[0]?.id === 'gemini-3.6-flash').toBe(true);
    expect(geminiCompatDriver.supportedCapabilities).toContain('CODE_VIDEO');
  });
});
