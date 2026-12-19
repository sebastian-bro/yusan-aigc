// Regression tests for #384/#385 protocol audit fixes across Gemini, MiniMax, DashScope, HTTP, and TTS.
import { describe, expect, it } from 'vitest';
import { buildAuthHeaders, buildEndpointUrl } from '../src/drivers/http.js';
import {
  AiHubError,
  anthropicCompatDriver,
  dashScopeCompatDriver,
  geminiCompatDriver,
  jimengCompatDriver,
  klingCompatDriver,
  miniMaxCompatDriver,
  muse2ApiDriver,
  safeFetch,
  ttsCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MULTILINE_DATA_URI = `data:image/png;base64,${Buffer.from(PNG_BYTES).toString('base64').slice(0, 6)}\n${Buffer.from(PNG_BYTES).toString('base64').slice(6)}`;

function jsonRes(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

function makeCh(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-fix',
    name: 'Audit Fix Channel',
    capability: 'VIDEO',
    driver: 'gemini-compat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: 'fixture-key-audit-0001',
    model: 'veo-3.1-generate-preview',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

describe('P1 #3 & P2 #8/#9 HTTP security, prefix dedup, and header override hygiene', () => {
  it('strips x-api-key and x-goog-api-key alongside authorization/cookie on cross-origin redirect', async () => {
    const seenHeaders: Array<Record<string, string | null>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const h = new Headers(init?.headers);
      seenHeaders.push({
        auth: h.get('authorization'),
        xApiKey: h.get('x-api-key'),
        xGoog: h.get('x-goog-api-key'),
      });
      if (String(input).startsWith('https://origin-a.example.test')) {
        return new Response(null, { status: 302, headers: { location: 'https://origin-b.example.test/file' } });
      }
      return jsonRes({ ok: true });
    };
    const res = await safeFetch('https://origin-a.example.test/start', {
      headers: { Authorization: 'Bearer tok', 'x-api-key': 'k1', 'x-goog-api-key': 'k2' },
      fetchImpl,
      dnsLookup: publicDns,
    });
    expect(res.ok).toBe(true);
    expect(seenHeaders[0]).toEqual({ auth: 'Bearer tok', xApiKey: 'k1', xGoog: 'k2' });
    expect(seenHeaders[1]).toEqual({ auth: null, xApiKey: null, xGoog: null });
  });

  it('deduplicates /ent/v2 and /compatible-mode/v1 and merges custom headers case-insensitively', () => {
    expect(buildEndpointUrl('https://api.vidu.cn/ent/v2', '/ent/v2/img2video')).toBe('https://api.vidu.cn/ent/v2/img2video');
    expect(buildEndpointUrl('https://dashscope.aliyuncs.com/compatible-mode/v1', '/compatible-mode/v1/models')).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
    );
    const merged = buildAuthHeaders(
      makeCh({ extraConfig: { headers: { authorization: 'Bearer override-token' } } }),
      undefined,
      'bearer',
    );
    expect(Object.keys(merged).filter((k) => k.toLowerCase() === 'authorization')).toEqual(['authorization']);
    expect(merged.authorization).toBe('Bearer override-token');
  });
});

describe('P0 #2 & P2 #10 Gemini/Veo downloadHeaders, inline HTTPS fetch, and multiline data URI', () => {
  it('attaches downloadHeaders only for same-origin Veo video URI and preserves operation slashes in pollPath', async () => {
    const urls: string[] = [];
    let returnSameOrigin = true;
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      const uri = returnSameOrigin
        ? 'https://generativelanguage.googleapis.com/v1beta/files/vid1:download?alt=media'
        : 'https://cdn.example.test/veo-public.mp4';
      return jsonRes({ done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri } }] } } });
    };
    const ch = makeCh({ extraConfig: { pollPath: '/v1beta/{id}' } });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const sameRes = await geminiCompatDriver.video?.pollVideo(ch, { taskId: 'models/veo-3.1/operations/op-9' }, opts);
    returnSameOrigin = false;
    const diffRes = await geminiCompatDriver.video?.pollVideo(ch, { taskId: 'models/veo-3.1/operations/op-9' }, opts);

    expect(urls[0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/veo-3.1/operations/op-9');
    expect(sameRes?.downloadHeaders?.['x-goog-api-key']).toBe('fixture-key-audit-0001');
    expect(diffRes?.downloadHeaders).toBeUndefined();
  });

  it('fetches public HTTPS reference images into inline base64 for Gemini/Veo and handles multiline data URIs', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url === 'https://cdn.example.test/ref.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      if (url.endsWith(':predictLongRunning')) return jsonRes({ name: 'models/veo/operations/1' });
      if (url.includes('anthropic.com')) return jsonRes({ content: [{ type: 'text', text: '{"category":"美食","summary":"ok"}' }] });
      return jsonRes({ candidates: [{ content: { parts: [{ text: '{"category":"美食","summary":"ok"}' }] } }] });
    };
    const opts = { fetchImpl, dnsLookup: publicDns };
    await geminiCompatDriver.vlm?.analyzeImage(
      makeCh({ capability: 'VLM', model: 'gemini-3.6-flash' }),
      { imageUrl: 'https://cdn.example.test/ref.png', prompt: '识图' },
      opts,
    );
    await geminiCompatDriver.video?.submitVideo(
      makeCh({}),
      { prompt: '推进', imageUrl: 'https://cdn.example.test/ref.png' },
      opts,
    );
    await anthropicCompatDriver.vlm?.analyzeImage(
      makeCh({ driver: 'anthropic-compat', capability: 'VLM', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' }),
      { imageUrl: MULTILINE_DATA_URI, prompt: '识别多行base64' },
      opts,
    );

    const gemContents = capturedBodies[0]?.contents as Array<{ parts: Array<{ inline_data?: { mime_type: string; data: string } }> }>;
    expect(gemContents[0]?.parts[0]?.inline_data?.mime_type).toBe('image/png');
    expect(gemContents[0]?.parts[0]?.inline_data?.data).toBe(Buffer.from(PNG_BYTES).toString('base64'));
    const veoInst = (capturedBodies[1]?.instances as Array<{ image?: { bytesBase64Encoded: string; mimeType: string } }>)[0];
    expect(veoInst?.image?.bytesBase64Encoded).toBe(Buffer.from(PNG_BYTES).toString('base64'));
    const anthMsgs = capturedBodies[2]?.messages as Array<{ content: Array<{ source?: { data: string } }> }>;
    expect(anthMsgs[0]?.content[0]?.source?.data).toBe(Buffer.from(PNG_BYTES).toString('base64'));
  });
});

describe('P1 #4/#5/#6 & P2 #8 I2V dedup, DashScope abort/empty guard, MiniMax TTS probe, custom paths', () => {
  it('avoids I2V vs R2V conflicts on 1-photo workflows in MiniMax, Veo, and DashScope and maps Wanx size', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      if (String(input) === 'https://cdn.example.test/p1.png') {
        return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return jsonRes({ base_resp: { status_code: 0 }, task_id: 't1', name: 'op/1', output: { task_id: 'd1' } });
    };
    const opts = { fetchImpl, dnsLookup: publicDns };
    const req = { prompt: '单图运镜', imageUrl: 'https://cdn.example.test/p1.png', referenceImageUrls: ['https://cdn.example.test/p1.png'], aspectRatio: '9:16' };

    await miniMaxCompatDriver.video?.submitVideo(makeCh({ driver: 'minimax-compat', baseUrl: 'https://api.minimaxi.com' }), req, opts);
    await geminiCompatDriver.video?.submitVideo(makeCh({}), req, opts);
    await dashScopeCompatDriver.video?.submitVideo(makeCh({ driver: 'dashscope-compat', baseUrl: 'https://dashscope.aliyuncs.com' }), req, opts);

    expect(bodies[0]?.first_frame_image).toBe('https://cdn.example.test/p1.png');
    expect(bodies[0]?.subject_reference).toBeUndefined();
    const veoInst = (bodies[1]?.instances as Array<Record<string, unknown>>)[0];
    expect(veoInst?.image).toBeDefined();
    expect(veoInst?.referenceImages).toBeUndefined();
    const dsInput = bodies[2]?.input as Record<string, unknown>;
    const dsParams = bodies[2]?.parameters as Record<string, unknown>;
    expect(dsInput.img_url).toBe('https://cdn.example.test/p1.png');
    expect(dsInput.ref_images_url).toBeUndefined();
    expect(dsParams.size).toBe('720*1280');
  });

  it('rejects empty SUCCEEDED DashScope image poll, aborts sleep, probes MiniMax /v1/models, and honors custom paths', async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/image-synthesis')) return jsonRes({ output: { task_id: 'ds-empty' } });
      if (url.endsWith('/tasks/ds-empty')) return jsonRes({ output: { task_status: 'SUCCEEDED', results: [] } });
      return jsonRes({ code: 0, id: 'c1', status: 'completed', data: { task_id: 'c1', task_status: 'succeed' } });
    };
    const opts = { fetchImpl, dnsLookup: publicDns };
    const dsCh = makeCh({ driver: 'dashscope-compat', capability: 'IMAGE', baseUrl: 'https://dashscope.aliyuncs.com', extraConfig: { imagePollIntervalMs: 5000 } });
    await expect(dashScopeCompatDriver.image?.generateImage(dsCh, { prompt: '空结果' }, opts)).rejects.toBeInstanceOf(AiHubError);

    const ac = new AbortController();
    ac.abort();
    const pendingFetch: typeof fetch = async (input) =>
      String(input).endsWith('/image-synthesis')
        ? jsonRes({ output: { task_id: 'ds-wait' } })
        : jsonRes({ output: { task_status: 'RUNNING' } });
    await expect(
      dashScopeCompatDriver.image?.generateImage(dsCh, { prompt: '取消测试' }, { fetchImpl: pendingFetch, dnsLookup: publicDns, signal: ac.signal }),
    ).rejects.toBeInstanceOf(AiHubError);

    await ttsCompatDriver.checkConnectivity(makeCh({ driver: 'tts-compat', capability: 'AUDIO', baseUrl: 'https://api.minimaxi.com', extraConfig: { protocol: 'minimax' } }), opts);
    await jimengCompatDriver.video?.pollVideo(makeCh({ driver: 'jimeng-compat', baseUrl: 'https://ark.example.test', extraConfig: { pollPath: '/custom/jm/{id}' } }), { taskId: 'j9' }, opts);
    await klingCompatDriver.video?.submitVideo(makeCh({ driver: 'kling-compat', baseUrl: 'https://kl.example.test', extraConfig: { submitPath: '/custom/kl/sub' } }), { prompt: 'hi' }, opts);
    await muse2ApiDriver.checkConnectivity(makeCh({ driver: 'muse2api', baseUrl: 'https://m.example.test', extraConfig: { healthPath: '/custom/ping' } }), opts);

    expect(urls).toContain('https://api.minimaxi.com/v1/models');
    expect(urls).toContain('https://ark.example.test/custom/jm/j9');
    expect(urls).toContain('https://kl.example.test/custom/kl/sub');
    expect(urls).toContain('https://m.example.test/custom/ping');
  });
});
