// Offline unit tests for DashScope, MiniMax Hailuo, Vidu, and Fish Audio third-party drivers.
import { describe, expect, it } from 'vitest';
import {
  dashScopeCompatDriver,
  miniMaxCompatDriver,
  ttsCompatDriver,
  viduCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const IMG_A = 'https://cdn.example.test/a.jpg';
const IMG_B = 'https://cdn.example.test/b.jpg';

function jsonRes(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
}

function makeCh(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-media-3p',
    name: 'Media 3P Test',
    capability: 'VIDEO',
    driver: 'dashscope-compat',
    baseUrl: 'https://api.example.test',
    apiKey: 'fixture-key-media-0001',
    model: 'demo-model',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

describe('dashscope-compat and minimax-compat drivers', () => {
  it('submits and polls DashScope Wanx IMAGE & VIDEO with X-DashScope-Async header', async () => {
    const asyncHeaders: Array<string | null> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === 'POST') asyncHeaders.push(new Headers(init.headers).get('x-dashscope-async'));
      if (url.endsWith('/image-synthesis')) return jsonRes({ output: { task_id: 'ds-img-1' } });
      if (url.endsWith('/tasks/ds-img-1')) {
        return jsonRes({ output: { task_status: 'SUCCEEDED', results: [{ url: 'https://cdn.example.test/wan.png' }] } });
      }
      if (url.endsWith('/video-synthesis')) return jsonRes({ output: { task_id: 'ds-vid-1', task_status: 'PENDING' } });
      if (url.endsWith('/tasks/ds-vid-1')) {
        return jsonRes({ output: { task_status: 'SUCCEEDED', video_url: 'https://cdn.example.test/wan.mp4' } });
      }
      return jsonRes({ data: [] });
    };
    const ch = makeCh({
      driver: 'dashscope-compat',
      baseUrl: 'https://dashscope.aliyuncs.com',
      model: 'wan2.6-i2v',
      extraConfig: { imagePollIntervalMs: 0 },
    });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const img = await dashScopeCompatDriver.image?.generateImage(ch, { prompt: '海报', aspectRatio: '9:16' }, opts);
    const sub = await dashScopeCompatDriver.video?.submitVideo(ch, { prompt: '运镜', imageUrl: IMG_A, endImageUrl: IMG_B }, opts);
    const poll = await dashScopeCompatDriver.video?.pollVideo(ch, { taskId: sub?.taskId ?? '' }, opts);
    const health = await dashScopeCompatDriver.checkConnectivity(ch, opts);

    expect(asyncHeaders).toEqual(['enable', 'enable']);
    expect(img?.images[0]?.url).toBe('https://cdn.example.test/wan.png');
    expect(poll?.status).toBe('SUCCEEDED');
    expect(poll?.videoUrl).toBe('https://cdn.example.test/wan.mp4');
    expect(health.ok).toBe(true);
  });

  it('submits MiniMax Hailuo video, polls task, and resolves file_id via /v1/files/retrieve', async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/v1/video_generation')) return jsonRes({ base_resp: { status_code: 0 }, task_id: 'mm-t-7' });
      if (url.includes('/v1/query/video_generation')) {
        return jsonRes({ base_resp: { status_code: 0 }, status: 'Success', file_id: 'mm-f-99' });
      }
      return jsonRes({
        base_resp: { status_code: 0 },
        file: { download_url: 'https://cdn.example.test/hailuo-99.mp4' },
      });
    };
    const ch = makeCh({ driver: 'minimax-compat', baseUrl: 'https://api.minimaxi.com', model: 'MiniMax-Hailuo-2.3' });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const sub = await miniMaxCompatDriver.video?.submitVideo(
      ch,
      { prompt: '热气腾腾', imageUrl: IMG_A, endImageUrl: IMG_B, durationSeconds: 6 },
      opts,
    );
    const poll = await miniMaxCompatDriver.video?.pollVideo(ch, { taskId: sub?.taskId ?? '' }, opts);

    expect(sub?.taskId).toBe('mm-t-7');
    expect(poll?.status).toBe('SUCCEEDED');
    expect(poll?.videoUrl).toBe('https://cdn.example.test/hailuo-99.mp4');
    expect(urls).toEqual([
      'https://api.minimaxi.com/v1/video_generation',
      'https://api.minimaxi.com/v1/query/video_generation?task_id=mm-t-7',
      'https://api.minimaxi.com/v1/files/retrieve?file_id=mm-f-99',
    ]);
  });
});

describe('vidu-compat and Fish Audio tts-compat drivers', () => {
  it('auto-routes Vidu start-end/reference/i2v/t2v with Token auth and polls creations', async () => {
    const urls: string[] = [];
    const auths: Array<string | null> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      urls.push(String(input));
      auths.push(new Headers(init?.headers).get('authorization'));
      if (String(input).endsWith('/creations')) {
        return jsonRes({ state: 'success', creations: [{ url: 'https://cdn.example.test/vidu.mp4' }] });
      }
      return jsonRes({ task_id: 'vd-1', state: 'created' });
    };
    const ch = makeCh({ driver: 'vidu-compat', baseUrl: 'https://api.vidu.cn', model: 'viduq3-pro' });
    const opts = { fetchImpl, dnsLookup: publicDns };

    await viduCompatDriver.video?.submitVideo(ch, { prompt: '首尾帧', imageUrl: IMG_A, endImageUrl: IMG_B }, opts);
    await viduCompatDriver.video?.submitVideo(ch, { prompt: '多图参考', referenceImageUrls: [IMG_A, IMG_B] }, opts);
    await viduCompatDriver.video?.submitVideo(ch, { prompt: '图生视频', imageUrl: IMG_A }, opts);
    await viduCompatDriver.video?.submitVideo(ch, { prompt: '文生视频' }, opts);
    const poll = await viduCompatDriver.video?.pollVideo(ch, { taskId: 'vd-1' }, opts);

    expect(urls).toEqual([
      'https://api.vidu.cn/ent/v2/start-end2video',
      'https://api.vidu.cn/ent/v2/reference2video',
      'https://api.vidu.cn/ent/v2/img2video',
      'https://api.vidu.cn/ent/v2/text2video',
      'https://api.vidu.cn/ent/v2/tasks/vd-1/creations',
    ]);
    expect(auths[0]).toBe('Token fixture-key-media-0001');
    expect(poll?.status).toBe('SUCCEEDED');
    expect(poll?.videoUrl).toBe('https://cdn.example.test/vidu.mp4');
  });

  it('synthesizes binary audio and clones voices via Fish Audio protocol', async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith('/v1/tts')) {
        return new Response(new Uint8Array([0x49, 0x44, 0x33, 0x03]), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        });
      }
      expect(init?.body).toBeInstanceOf(FormData);
      return jsonRes({ _id: 'fish-model-55' });
    };
    const ch = makeCh({
      capability: 'AUDIO',
      driver: 'tts-compat',
      baseUrl: 'https://api.fish.audio',
      model: 's3-pro',
      extraConfig: { protocol: 'fish', ttsPath: '/v1/tts', clonePath: '/model' },
    });
    const opts = { fetchImpl, dnsLookup: publicDns };
    const tts = await ttsCompatDriver.audio?.synthesizeAudio(ch, { text: '欢迎光临', voice: 'ref-1' }, opts);
    const cloned = await ttsCompatDriver.audio?.cloneVoice?.(
      ch,
      { audioBuffer: Buffer.from('RIFF0000WAVE'), fileName: 'v.wav', mimeType: 'audio/wav', voiceName: '老板原声' },
      opts,
    );

    expect(urls).toEqual(['https://api.fish.audio/v1/tts', 'https://api.fish.audio/model']);
    expect(tts?.mimeType).toBe('audio/mpeg');
    expect(Buffer.from(tts?.audioBase64 ?? '', 'base64')[0]).toBe(0x49);
    expect(cloned?.providerVoiceId).toBe('fish-model-55');
  });
});
