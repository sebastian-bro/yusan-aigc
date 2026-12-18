// Unit tests for AiHubRouter 5-capability routing, filtering, weighted selection, and failover.
import { describe, expect, it } from 'vitest';
import {
  AiHubError,
  AiHubRouter,
  DriverRegistry,
  MemoryCircuitBreaker,
  mockDriver,
  type ChannelConfig,
  type ChannelDriverAdapter,
} from '../src/index.js';

function makeChannel(overrides: Partial<ChannelConfig> & { id: string }): ChannelConfig {
  return {
    name: overrides.id,
    capability: 'VIDEO',
    driver: 'mock',
    baseUrl: 'https://gateway.example.test',
    apiKey: 'fixture-key-router-0001',
    model: 'demo-video-v1',
    enabled: true,
    weight: 100,
    featureTags: ['i2v', '9:16', '5s'],
    ...overrides,
  };
}

function createFlakyVideoDriver(
  shouldFailPrimary: () => boolean,
  calls: string[],
): ChannelDriverAdapter {
  const baseVideo = mockDriver.video;
  if (baseVideo === undefined) {
    throw new Error('mockDriver video capability missing');
  }
  return {
    ...mockDriver,
    video: {
      async submitVideo(channel, request, options) {
        calls.push(channel.id);
        if (channel.id === 'primary' && shouldFailPrimary()) {
          throw new AiHubError('UPSTREAM_RATE_LIMITED', '上游限流(429)', {
            retryable: true,
            statusCode: 429,
            channelId: channel.id,
          });
        }
        return baseVideo.submitVideo(channel, request, options);
      },
      pollVideo: baseVideo.pollVideo,
    },
  };
}

describe('AiHubRouter 5-capability routing', () => {
  it('routes VLM, LLM, IMAGE (incl. reference edit), VIDEO, and AUDIO across global channels', async () => {
    const channels: ChannelConfig[] = [
      makeChannel({ id: 'g-vlm', capability: 'VLM', featureTags: ['vision'] }),
      makeChannel({ id: 'g-llm', capability: 'LLM', featureTags: ['script'] }),
      makeChannel({ id: 'g-img', capability: 'IMAGE', featureTags: ['9:16', 'inpaint'] }),
      makeChannel({ id: 'g-vid', capability: 'VIDEO', featureTags: ['i2v', '9:16'] }),
      makeChannel({ id: 'g-aud', capability: 'AUDIO', featureTags: ['zh'] }),
    ];
    const router = new AiHubRouter({ channels });

    const vlm = await router.analyzeImage({}, { imageUrl: 'https://img.example.test/dish.jpg', prompt: '美食卖点' });
    const llm = await router.completeText({}, { messages: [{ role: 'user', content: '润色分镜文案' }], responseFormat: 'json' });
    const img = await router.generateImage(
      { requiredFeatureTags: ['inpaint'] },
      { prompt: '去掉多余杂物', referenceImageUrl: 'https://img.example.test/raw.png', editStrength: 0.65 },
    );
    const vid = await router.submitVideo({ requiredFeatureTags: ['i2v'] }, { prompt: '推进镜头' });
    const aud = await router.synthesizeAudio({}, { text: '限时到店福利' });

    expect(vlm.channelId).toBe('g-vlm');
    expect(llm.channelId).toBe('g-llm');
    expect(img.channelId).toBe('g-img');
    expect(img.data.images[0]?.url).toContain('/images/edit-');
    expect(vid.channelId).toBe('g-vid');
    expect(aud.channelId).toBe('g-aud');
  });

  it('throws NO_AVAILABLE_CHANNEL when no enabled channel matches capability or tags', async () => {
    const channels: ChannelConfig[] = [
      makeChannel({ id: 'vid-disabled', capability: 'VIDEO', enabled: false }),
      makeChannel({ id: 'vlm-only', capability: 'VLM' }),
    ];
    const router = new AiHubRouter({ channels });

    await expect(
      router.submitVideo({}, { prompt: '无可用视频渠道' }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABLE_CHANNEL' });

    await expect(
      router.selectCandidates({ capability: 'VLM', requiredFeatureTags: ['nonexistent-tag'] }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABLE_CHANNEL' });
  });
});

describe('AiHubRouter filtering, priority, and weighted routing', () => {
  it('filters by capability, enabled state, feature tags, and honors preferredChannelIds', async () => {
    const channels: ChannelConfig[] = [
      makeChannel({ id: 'disabled-10s', enabled: false, featureTags: ['i2v', '9:16', '10s'] }),
      makeChannel({ id: 'video-10s-high', priority: 10, featureTags: ['i2v', '9:16', '10s'] }),
      makeChannel({ id: 'video-10s-std', priority: 0, featureTags: ['i2v', '9:16', '10s'] }),
      makeChannel({ id: 'video-5s-only', featureTags: ['i2v', '9:16', '5s'] }),
    ];
    const router = new AiHubRouter({ channels });

    const ranked = await router.selectCandidates({
      capability: 'VIDEO',
      requiredFeatureTags: ['i2v', '9:16', '10s'],
    });
    expect(ranked.map((c) => c.id)).toEqual(['video-10s-high', 'video-10s-std']);

    const pinned = await router.selectCandidates({
      capability: 'VIDEO',
      requiredFeatureTags: ['i2v', '9:16', '10s'],
      preferredChannelIds: ['video-10s-std'],
    });
    expect(pinned.map((c) => c.id)).toEqual(['video-10s-std', 'video-10s-high']);
  });

  it('distributes equal-priority candidates proportionally to weights', async () => {
    const channels: ChannelConfig[] = [
      makeChannel({ id: 'heavy', weight: 80 }),
      makeChannel({ id: 'light', weight: 20 }),
    ];
    let heavyFirstCount = 0;
    const totalSamples = 100;
    for (let i = 0; i < totalSamples; i += 1) {
      const samplePoint = (i + 0.5) / totalSamples;
      const router = new AiHubRouter({ channels, random: () => samplePoint });
      const selected = await router.selectCandidates({ capability: 'VIDEO' });
      if (selected[0]?.id === 'heavy') {
        heavyFirstCount += 1;
      }
    }
    expect(heavyFirstCount).toBe(80);
  });
});

describe('AiHubRouter failover and circuit breaker integration', () => {
  it('fails over transparently on 429/5xx/timeout, opens circuit, and recovers after cooldown', async () => {
    let clock = 100_000;
    let primaryShouldFail = true;
    const calls: string[] = [];
    const cb = new MemoryCircuitBreaker({ failureThreshold: 2, cooldownMs: 10_000, now: () => clock });
    const router = new AiHubRouter({
      channels: [
        makeChannel({ id: 'primary', priority: 10 }),
        makeChannel({ id: 'backup', priority: 0 }),
      ],
      circuitBreaker: cb,
      driverRegistry: new DriverRegistry([createFlakyVideoDriver(() => primaryShouldFail, calls)]),
      now: () => clock,
    });

    const first = await router.submitVideo({}, { prompt: '第一次请求' });
    expect(first.channelId).toBe('backup');
    expect(first.attempts).toHaveLength(2);
    expect(first.attempts[0]?.ok).toBe(false);
    expect(first.attempts[1]?.ok).toBe(true);

    const second = await router.submitVideo({}, { prompt: '第二次触发熔断' });
    expect(second.channelId).toBe('backup');
    expect(cb.getState('primary').state).toBe('OPEN');

    calls.length = 0;
    const third = await router.submitVideo({}, { prompt: '熔断期间跳过主渠道' });
    expect(third.channelId).toBe('backup');
    expect(calls).toEqual(['backup']);

    clock += 10_000;
    primaryShouldFail = false;
    calls.length = 0;
    const recovered = await router.submitVideo({}, { prompt: '半开探针恢复' });
    expect(recovered.channelId).toBe('primary');
    expect(calls).toEqual(['primary']);
    expect(cb.getState('primary').state).toBe('CLOSED');
  });

  it('throws ALL_CHANNELS_UNHEALTHY when every matching channel circuit is open', async () => {
    const cb = new MemoryCircuitBreaker({ failureThreshold: 1, cooldownMs: 60_000 });
    const router = new AiHubRouter({
      channels: [makeChannel({ id: 'only-vid' })],
      circuitBreaker: cb,
    });
    cb.recordFailure('only-vid', '503');

    await expect(router.submitVideo({}, { prompt: '全熔断测试' })).rejects.toMatchObject({
      code: 'ALL_CHANNELS_UNHEALTHY',
    });
  });

  it('does not fail over or trip circuit on non-retryable 400 errors', async () => {
    const calls: string[] = [];
    const badReqDriver: ChannelDriverAdapter = {
      ...mockDriver,
      llm: {
        async complete(channel) {
          calls.push(channel.id);
          throw new AiHubError('UPSTREAM_BAD_REQUEST', '参数非法(400)', {
            retryable: false,
            statusCode: 400,
            channelId: channel.id,
          });
        },
      },
    };
    const cb = new MemoryCircuitBreaker({ failureThreshold: 1, cooldownMs: 10_000 });
    const router = new AiHubRouter({
      channels: [
        makeChannel({ id: 'llm-1', capability: 'LLM', priority: 10 }),
        makeChannel({ id: 'llm-2', capability: 'LLM', priority: 0 }),
      ],
      circuitBreaker: cb,
      driverRegistry: new DriverRegistry([badReqDriver]),
    });

    await expect(
      router.completeText({}, { messages: [{ role: 'user', content: '测试' }] }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_BAD_REQUEST' });

    expect(calls).toEqual(['llm-1']);
    expect(cb.getState('llm-1').state).toBe('CLOSED');
  });
});
