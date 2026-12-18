// Unit tests for mock and vendor-isolated HTTP drivers using mocked fetch transports.
import { describe, expect, it } from 'vitest';
import {
  AiHubRouter,
  jimengCompatDriver,
  klingCompatDriver,
  mockDriver,
  muse2ApiDriver,
  openAiCompatDriver,
  ttsCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDnsLookup: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

function createChannel(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-test',
    name: 'Test Channel',
    capability: 'VIDEO',
    driver: 'mock',
    baseUrl: 'https://api.example.test',
    apiKey: 'fixture-token-driver-0001',
    model: 'demo-model',
    enabled: true,
    weight: 100,
    featureTags: ['i2v', '9:16'],
    ...overrides,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function assertDefined<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

describe('mockDriver', () => {
  it('returns deterministic Chinese VLM tags, LLM JSON scripts, images, video polls, and AUDIO', async () => {
    const channel = createChannel({ driver: 'mock', extraConfig: { pollSteps: 2 } });
    const vlm = await assertDefined(mockDriver.vlm, 'mock.vlm').analyzeImage(channel, {
      imageUrl: 'https://img.example.test/hotpot.jpg',
      prompt: '火锅招牌菜实拍图',
    });
    expect(vlm.tags.category).toBe('本地美食探店');
    expect(vlm.tags.sellingPoints.length).toBeGreaterThan(0);

    const llm = await assertDefined(mockDriver.llm, 'mock.llm').complete(channel, {
      messages: [{ role: 'user', content: '生成10秒探店脚本' }],
      responseFormat: 'json',
    });
    expect(llm.parsedJson).toBeDefined();
    expect(Array.isArray(llm.parsedJson?.shots)).toBe(true);

    const img = await assertDefined(mockDriver.image, 'mock.image').generateImage(channel, {
      prompt: '门店海报',
      count: 2,
    });
    expect(img.images).toHaveLength(2);

    const videoApi = assertDefined(mockDriver.video, 'mock.video');
    const submitted = await videoApi.submitVideo(channel, { prompt: '镜头推进' });
    const firstPoll = await videoApi.pollVideo(channel, { taskId: submitted.taskId });
    const secondPoll = await videoApi.pollVideo(channel, { taskId: submitted.taskId });
    expect(firstPoll.status).toBe('PROCESSING');
    expect(secondPoll.status).toBe('SUCCEEDED');
    expect(secondPoll.videoUrl).toContain('https://mock.yusan.local/media/videos/');

    const audio = await assertDefined(mockDriver.audio, 'mock.audio').synthesizeAudio(channel, {
      text: '限时到店福利',
    });
    expect(audio.audioBase64).toBeDefined();
    expect(audio.mimeType).toBe('audio/mpeg');
  });
});

describe('openai-compat and muse2api drivers', () => {
  it('parses VLM JSON tags and connectivity in openai-compat', async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.endsWith('/models')) return jsonResponse({ data: [{ id: 'gpt-4o-mini' }] });
      return jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                category: '美妆护肤',
                subjects: ['精华液'],
                colors: ['琥珀金'],
                scene: '桌面柔光',
                mood: '高级精致',
                sellingPoints: ['滴管质地清透'],
                composition: '居中微距',
                summary: '清透精华特写',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      });
    };

    const channel = createChannel({ driver: 'openai-compat', capability: 'VLM', model: 'gpt-4o-mini' });
    const vlm = await assertDefined(openAiCompatDriver.vlm, 'openai.vlm').analyzeImage(
      channel,
      { imageUrl: 'https://img.example.test/serum.jpg', prompt: '识别卖点' },
      { fetchImpl, dnsLookup: publicDnsLookup },
    );
    expect(vlm.tags.category).toBe('美妆护肤');
    expect(vlm.usage?.totalTokens).toBe(150);

    const router = new AiHubRouter({ fetchImpl, dnsLookup: publicDnsLookup });
    const health = await router.testChannelConnectivity(channel);
    expect(health.ok).toBe(true);
    expect(requestedUrls).toContain('https://api.example.test/models');
  });

  it('passes image-to-image reference and mask params in openai-compat', async () => {
    let imageRequestBody: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      imageRequestBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return jsonResponse({ data: [{ url: 'https://cdn.example.test/edited.png' }] });
    };

    const edited = await assertDefined(openAiCompatDriver.image, 'openai.image').generateImage(
      createChannel({ driver: 'openai-compat', capability: 'IMAGE', model: 'gpt-image-1' }),
      {
        prompt: '提亮画面并去杂物',
        referenceImageUrl: 'https://img.example.test/source.jpg',
        maskImageUrl: 'https://img.example.test/mask.png',
        editStrength: 0.7,
      },
      { fetchImpl, dnsLookup: publicDnsLookup },
    );
    expect(edited.images[0]?.url).toBe('https://cdn.example.test/edited.png');
    expect(imageRequestBody.image_url).toBe('https://img.example.test/source.jpg');
    expect(imageRequestBody.mask_url).toBe('https://img.example.test/mask.png');
    expect(imageRequestBody.strength).toBe(0.7);
  });

  function createMuseMockFetch(requested: string[]): typeof fetch {
    return async (input) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith('/healthz')) return jsonResponse({ status: 'ok' });
      if (url.endsWith('/videos')) return jsonResponse({ id: 'vid-9001', status: 'queued' });
      if (url.endsWith('/videos/vid-9001')) {
        return jsonResponse({
          id: 'vid-9001',
          status: 'completed',
          progress: 100,
          video_url: 'https://cdn.example.test/v/9001.mp4',
        });
      }
      if (url.endsWith('/images/generations')) {
        return jsonResponse({ task_id: 'img-7001', status: 'processing' });
      }
      return jsonResponse({ status: 'succeeded', data: [{ url: 'https://cdn.example.test/i/7001.png' }] });
    };
  }

  it('handles muse2api video submit/poll, async image task poll, and /healthz', async () => {
    const requested: string[] = [];
    const fetchImpl = createMuseMockFetch(requested);
    const execOpts = { fetchImpl, dnsLookup: publicDnsLookup };
    const channel = createChannel({
      driver: 'muse2api',
      extraConfig: { imagePollIntervalMs: 0 },
    });
    const health = await muse2ApiDriver.checkConnectivity(channel, execOpts);
    expect(health.ok).toBe(true);

    const videoApi = assertDefined(muse2ApiDriver.video, 'muse2api.video');
    const submitted = await videoApi.submitVideo(
      channel,
      { prompt: '慢镜拉升', aspectRatio: '9:16', durationSeconds: 5 },
      execOpts,
    );
    expect(submitted.taskId).toBe('vid-9001');

    const polled = await videoApi.pollVideo(channel, { taskId: 'vid-9001' }, execOpts);
    expect(polled.status).toBe('SUCCEEDED');
    expect(polled.videoUrl).toBe('https://cdn.example.test/v/9001.mp4');

    const imageRes = await assertDefined(muse2ApiDriver.image, 'muse2api.image').generateImage(
      channel,
      { prompt: '门店门头', referenceImageUrl: 'https://img.example.test/base.png' },
      execOpts,
    );
    expect(imageRes.images[0]?.url).toBe('https://cdn.example.test/i/7001.png');
    expect(requested).toContain('https://api.example.test/images/tasks/img-7001');
  });
});

describe('kling-compat, jimeng-compat, and tts-compat drivers', () => {
  it('routes kling image2video submit and poll with i2v prefix', async () => {
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input));
      if (String(input).endsWith('/v1/videos/image2video')) {
        return jsonResponse({ code: 0, data: { task_id: 'kl-88', task_status: 'submitted' } });
      }
      return jsonResponse({
        code: 0,
        data: {
          task_status: 'succeed',
          task_result: { videos: [{ url: 'https://cdn.example.test/kl-88.mp4', duration: '5' }] },
        },
      });
    };

    const execOpts = { fetchImpl, dnsLookup: publicDnsLookup };
    const channel = createChannel({ driver: 'kling-compat', model: 'kling-v1' });
    const klingVideo = assertDefined(klingCompatDriver.video, 'kling.video');
    const submitted = await klingVideo.submitVideo(
      channel,
      { prompt: '推进镜头', imageUrl: 'https://img.example.test/frame.png' },
      execOpts,
    );
    expect(submitted.taskId).toBe('i2v:kl-88');

    const polled = await klingVideo.pollVideo(channel, { taskId: submitted.taskId }, execOpts);
    expect(polled.status).toBe('SUCCEEDED');
    expect(polled.videoUrl).toBe('https://cdn.example.test/kl-88.mp4');
    expect(urls[1]).toBe('https://api.example.test/v1/videos/image2video/kl-88');
  });

  it('submits and polls jimeng/seedance tasks and synthesizes MiniMax hex AUDIO', async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/contents/generations/tasks')) {
        return jsonResponse({ id: 'jm-42', status: 'queued' });
      }
      if (url.endsWith('/contents/generations/tasks/jm-42')) {
        return jsonResponse({
          id: 'jm-42',
          status: 'succeeded',
          content: { video_url: 'https://cdn.example.test/jm-42.mp4' },
        });
      }
      return jsonResponse({
        base_resp: { status_code: 0, status_msg: 'success' },
        data: { audio: Buffer.from('FAKE_MP3_BYTES').toString('hex') },
        extra_info: { audio_length: 2400 },
      });
    };

    const execOpts = { fetchImpl, dnsLookup: publicDnsLookup };
    const jimengChannel = createChannel({ driver: 'jimeng-compat', model: 'seedance-pro' });
    const jimengVideo = assertDefined(jimengCompatDriver.video, 'jimeng.video');
    const submitted = await jimengVideo.submitVideo(
      jimengChannel,
      { prompt: '美食慢动作', durationSeconds: 5 },
      execOpts,
    );
    const polled = await jimengVideo.pollVideo(
      jimengChannel,
      { taskId: submitted.taskId },
      execOpts,
    );
    expect(polled.status).toBe('SUCCEEDED');
    expect(polled.videoUrl).toBe('https://cdn.example.test/jm-42.mp4');

    const audioChannel = createChannel({
      driver: 'tts-compat',
      capability: 'AUDIO',
      extraConfig: { protocol: 'minimax' },
    });
    const audio = await assertDefined(ttsCompatDriver.audio, 'tts.audio').synthesizeAudio(
      audioChannel,
      { text: '欢迎光临门店' },
      execOpts,
    );
    expect(Buffer.from(audio.audioBase64 ?? '', 'base64').toString('utf8')).toBe('FAKE_MP3_BYTES');
    expect(audio.durationMs).toBe(2400);
  });
});
