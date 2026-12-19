// Unit tests for multi-image referenceImageUrls and first/last frame serialization across drivers.
import { describe, expect, it } from 'vitest';
import { collectUniqueImageUrls } from '../src/drivers/parsers.js';
import {
  jimengCompatDriver,
  klingCompatDriver,
  muse2ApiDriver,
  openAiCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const IMG_A = 'https://cdn.example.test/a.jpg';
const IMG_B = 'https://cdn.example.test/b.jpg';
const IMG_C = 'https://cdn.example.test/c.jpg';

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeChannel(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-multi',
    name: 'Multi-Image Channel',
    capability: 'VIDEO',
    driver: 'muse2api',
    baseUrl: 'https://api.example.test',
    apiKey: 'fixture-token-multi-001',
    model: 'demo-model',
    enabled: true,
    weight: 100,
    featureTags: ['i2v'],
    ...overrides,
  };
}

describe('collectUniqueImageUrls', () => {
  it('trims, drops empty strings, and deduplicates preserving order', () => {
    expect(collectUniqueImageUrls(` ${IMG_A} `, ['', '  ', IMG_B, IMG_A, ` ${IMG_C} `, IMG_B])).toEqual([
      IMG_A,
      IMG_B,
      IMG_C,
    ]);
    expect(collectUniqueImageUrls(undefined, [' ', ''])).toEqual([]);
  });
});

describe('multi-image reference and first/last frame serialization', () => {
  it('serializes openai-compat image_url and multi-image image_urls cleanly', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return jsonResponse({ data: [{ url: 'https://cdn.example.test/gen.png' }] });
    };
    const ch = makeChannel({ driver: 'openai-compat', capability: 'IMAGE' });
    const opts = { fetchImpl, dnsLookup: publicDns };

    await openAiCompatDriver.image?.generateImage(ch, { prompt: '单参考', referenceImageUrl: IMG_A }, opts);
    await openAiCompatDriver.image?.generateImage(
      ch,
      { prompt: '多参考', referenceImageUrl: IMG_A, referenceImageUrls: [IMG_A, IMG_B, ` ${IMG_C} `] },
      opts,
    );

    expect(bodies[0]?.image_url).toBe(IMG_A);
    expect(bodies[0]?.image_urls).toBeUndefined();
    expect(bodies[1]?.image_url).toBe(IMG_A);
    expect(bodies[1]?.image_urls).toEqual([IMG_A, IMG_B, IMG_C]);
  });

  it('serializes muse2api image and video multi-image reference_image_urls and end_image_url', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      if (String(input).endsWith('/images/generations')) {
        return jsonResponse({ data: [{ url: 'https://cdn.example.test/m-img.png' }] });
      }
      return jsonResponse({ id: 'mv-1', status: 'queued' });
    };
    const ch = makeChannel({ driver: 'muse2api' });
    const opts = { fetchImpl, dnsLookup: publicDns };

    await muse2ApiDriver.image?.generateImage(
      ch,
      { prompt: '精修图', referenceImageUrl: IMG_A, referenceImageUrls: [IMG_B, IMG_A] },
      opts,
    );
    await muse2ApiDriver.video?.submitVideo(
      ch,
      { prompt: '首尾帧运镜', imageUrl: IMG_A, endImageUrl: IMG_B, referenceImageUrls: [IMG_B, IMG_C, ''] },
      opts,
    );

    expect(bodies[0]?.image_url).toBe(IMG_A);
    expect(bodies[0]?.reference_image_urls).toEqual([IMG_A, IMG_B]);
    expect(bodies[1]?.image_url).toBe(IMG_A);
    expect(bodies[1]?.end_image_url).toBe(IMG_B);
    expect(bodies[1]?.reference_image_urls).toEqual([IMG_B, IMG_C]);
  });

  it('serializes jimeng-compat first_frame, last_frame, and deduplicated reference_image items', async () => {
    let capturedBody: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return jsonResponse({ id: 'jm-multi-1', status: 'queued' });
    };
    await jimengCompatDriver.video?.submitVideo(
      makeChannel({ driver: 'jimeng-compat' }),
      {
        prompt: '多图参考运镜',
        imageUrl: ` ${IMG_A} `,
        endImageUrl: IMG_B,
        referenceImageUrls: [IMG_A, IMG_C, IMG_B, IMG_C, '  '],
      },
      { fetchImpl, dnsLookup: publicDns },
    );

    expect(capturedBody.content).toEqual([
      { type: 'text', text: '多图参考运镜' },
      { type: 'image_url', image_url: { url: IMG_A }, role: 'first_frame' },
      { type: 'image_url', image_url: { url: IMG_B }, role: 'last_frame' },
      { type: 'image_url', image_url: { url: IMG_C }, role: 'reference_image' },
    ]);
  });

  it('serializes kling-compat primary fallback from referenceImageUrls, image_tail, and reference_images', async () => {
    const seenUrls: string[] = [];
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      seenUrls.push(String(input));
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return jsonResponse({ code: 0, data: { task_id: 'kl-multi-1', task_status: 'submitted' } });
    };
    const ch = makeChannel({ driver: 'kling-compat' });
    const opts = { fetchImpl, dnsLookup: publicDns };

    const res = await klingCompatDriver.video?.submitVideo(
      ch,
      { prompt: '多图参考', endImageUrl: ` ${IMG_C} `, referenceImageUrls: [' ', IMG_A, IMG_B, IMG_A] },
      opts,
    );

    expect(res?.taskId).toBe('i2v:kl-multi-1');
    expect(seenUrls[0]).toBe('https://api.example.test/v1/videos/image2video');
    expect(bodies[0]?.image).toBe(IMG_A);
    expect(bodies[0]?.image_tail).toBe(IMG_C);
    expect(bodies[0]?.reference_images).toEqual([IMG_A, IMG_B]);
  });
});
