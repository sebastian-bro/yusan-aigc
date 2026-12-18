// Regression tests for MiniMax /v1 URL deduplication, data URI pass-through, and accurate MIME detection.
import { describe, expect, it } from 'vitest';
import { buildEndpointUrl } from '../src/drivers/http.js';
import {
  jimengCompatDriver,
  klingCompatDriver,
  muse2ApiDriver,
  openAiCompatDriver,
  ttsCompatDriver,
  type ChannelConfig,
  type DnsLookupFn,
  type VoiceCloneRequest,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const sampleJpegDataUri = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
const sampleCloneReq: VoiceCloneRequest = {
  audioBuffer: Buffer.from('RIFF0000WAVEfmt ', 'ascii'),
  fileName: 'sample.wav',
  mimeType: 'audio/wav',
  voiceName: '老板原声',
};

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeChannel(overrides: Partial<ChannelConfig>): ChannelConfig {
  return {
    id: 'ch-reg',
    name: 'Regression Channel',
    capability: 'AUDIO',
    driver: 'tts-compat',
    baseUrl: 'https://api.minimaxi.chat',
    apiKey: 'fixture-token-reg-001',
    model: 'speech-02-hd',
    enabled: true,
    weight: 100,
    featureTags: [],
    ...overrides,
  };
}

describe('MiniMax /v1 prefix deduplication and uploadPath override', () => {
  it('deduplicates overlapping /v1 prefixes without corrupting /v10 or /v12 paths', () => {
    expect(buildEndpointUrl('https://api.minimaxi.chat', '/v1/t2a_v2')).toBe('https://api.minimaxi.chat/v1/t2a_v2');
    expect(buildEndpointUrl('https://api.minimaxi.chat/v1', '/v1/t2a_v2')).toBe('https://api.minimaxi.chat/v1/t2a_v2');
    expect(buildEndpointUrl('https://api.minimaxi.chat/v1/', '/v1/files/upload')).toBe(
      'https://api.minimaxi.chat/v1/files/upload',
    );
    expect(buildEndpointUrl('https://api.minimaxi.chat/V1/', '/v1/voice_clone')).toBe(
      'https://api.minimaxi.chat/V1/voice_clone',
    );
    expect(buildEndpointUrl('https://api.example.test/v10', '/v1/t2a_v2')).toBe(
      'https://api.example.test/v10/v1/t2a_v2',
    );
    expect(buildEndpointUrl('https://api.example.test/v1', '/v12/items')).toBe('https://api.example.test/v1/v12/items');
  });

  it('calls identical /v1 endpoints for MiniMax TTS and Voice Clone with or without /v1 in baseUrl', async () => {
    for (const baseUrl of ['https://api.minimaxi.chat', 'https://api.minimaxi.chat/v1']) {
      const seenUrls: string[] = [];
      const fetchImpl: typeof fetch = async (input) => {
        const url = String(input);
        seenUrls.push(url);
        if (url.endsWith('/v1/files/upload')) {
          return jsonResponse({ base_resp: { status_code: 0 }, file: { file_id: 'f-1' } });
        }
        if (url.endsWith('/v1/voice_clone')) {
          return jsonResponse({ base_resp: { status_code: 0 }, voice_id: 'v-1' });
        }
        return jsonResponse({
          base_resp: { status_code: 0 },
          data: { audio: Buffer.from('ID3_MP3').toString('hex') },
        });
      };

      const channel = makeChannel({ baseUrl, extraConfig: { protocol: 'minimax' } });
      await ttsCompatDriver.audio?.synthesizeAudio(channel, { text: '你好' }, { fetchImpl, dnsLookup: publicDns });
      await ttsCompatDriver.audio?.cloneVoice?.(channel, sampleCloneReq, { fetchImpl, dnsLookup: publicDns });
      expect(seenUrls).toEqual([
        'https://api.minimaxi.chat/v1/t2a_v2',
        'https://api.minimaxi.chat/v1/files/upload',
        'https://api.minimaxi.chat/v1/voice_clone',
      ]);
    }
  });

  it('respects extraConfig.uploadPath override during MiniMax voice cloning', async () => {
    const seenUrls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seenUrls.push(url);
      if (url.endsWith('/custom/upload')) {
        return jsonResponse({ base_resp: { status_code: 0 }, file: { file_id: 'f-custom' } });
      }
      return jsonResponse({ base_resp: { status_code: 0 }, voice_id: 'v-custom' });
    };

    const channel = makeChannel({
      baseUrl: 'https://api.minimaxi.chat/v1',
      extraConfig: { protocol: 'minimax', uploadPath: '/v1/custom/upload' },
    });
    const res = await ttsCompatDriver.audio?.cloneVoice?.(channel, sampleCloneReq, { fetchImpl, dnsLookup: publicDns });
    expect(res?.providerVoiceId).toBe('v-custom');
    expect(seenUrls[0]).toBe('https://api.minimaxi.chat/v1/custom/upload');
  });
});

describe('Data URI reference image pass-through and accurate MIME detection', () => {
  it('passes data:image/jpeg;base64 and VLM imageBase64 cleanly across VLM, IMAGE, and VIDEO drivers', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedBodies.push(body);
      if (url.endsWith('/chat/completions')) {
        return jsonResponse({ choices: [{ message: { content: '{"category":"美食","summary":"ok"}' } }] });
      }
      if (url.endsWith('/images/generations')) {
        return jsonResponse({ data: [{ url: 'https://cdn.example.test/out.jpg' }] });
      }
      return jsonResponse({ code: 0, id: 'task-1', status: 'queued', data: { task_id: 'k-1', id: 'j-1' } });
    };

    const opts = { fetchImpl, dnsLookup: publicDns };
    await openAiCompatDriver.vlm?.analyzeImage(
      makeChannel({ driver: 'openai-compat', capability: 'VLM', baseUrl: 'https://api.example.test/v1' }),
      { imageBase64: '/9j/4AAQSkZJRg==', imageMimeType: 'image/jpeg', prompt: '识图' },
      opts,
    );
    await openAiCompatDriver.image?.generateImage(
      makeChannel({ driver: 'openai-compat', capability: 'IMAGE', baseUrl: 'https://api.example.test/v1' }),
      { prompt: '精修', referenceImageUrl: sampleJpegDataUri },
      opts,
    );
    await muse2ApiDriver.video?.submitVideo(
      makeChannel({ driver: 'muse2api', capability: 'VIDEO', baseUrl: 'https://api.example.test' }),
      { prompt: '镜头推进', imageUrl: sampleJpegDataUri },
      opts,
    );
    await klingCompatDriver.video?.submitVideo(
      makeChannel({ driver: 'kling-compat', capability: 'VIDEO', baseUrl: 'https://api.example.test/v1' }),
      { prompt: '镜头推进', imageUrl: sampleJpegDataUri },
      opts,
    );
    await jimengCompatDriver.video?.submitVideo(
      makeChannel({ driver: 'jimeng-compat', capability: 'VIDEO', baseUrl: 'https://api.example.test' }),
      { prompt: '镜头推进', imageUrl: sampleJpegDataUri },
      opts,
    );

    const vlmMessages = capturedBodies[0]?.messages as Array<{ content: unknown }>;
    const vlmParts = vlmMessages[1]?.content as Array<{ image_url?: { url: string } }>;
    expect(vlmParts[1]?.image_url?.url).toBe('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    expect(capturedBodies[1]?.image_url).toBe(sampleJpegDataUri);
    expect(capturedBodies[2]?.image_url).toBe(sampleJpegDataUri);
    expect(capturedBodies[3]?.image).toBe(sampleJpegDataUri);
    const jimengContent = capturedBodies[4]?.content as Array<{ image_url?: { url: string } }>;
    expect(jimengContent[1]?.image_url?.url).toBe(sampleJpegDataUri);
  });

  it('detects accurate image and preview audio MIME types without fabricating wrong defaults', async () => {
    const jpegBase64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64');
    const wavHeaderHex = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'binary').toString('hex');
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/images/generations')) {
        return jsonResponse({
          data: [
            { b64_json: jpegBase64 },
            { url: 'https://cdn.example.test/render.webp' },
            { url: 'https://cdn.example.test/asset?id=opaque99' },
          ],
        });
      }
      if (url.endsWith('/v1/files/upload')) {
        return jsonResponse({ base_resp: { status_code: 0 }, file: { file_id: 'f-wav' } });
      }
      if (url.endsWith('/v1/voice_clone')) {
        return jsonResponse({ base_resp: { status_code: 0 }, voice_id: 'v-wav', data: { audio: wavHeaderHex } });
      }
      return jsonResponse({ voice_id: 'v-opaque', preview_audio_url: 'https://cdn.example.test/audio?id=opaque1' });
    };

    const opts = { fetchImpl, dnsLookup: publicDns };
    const imgRes = await openAiCompatDriver.image?.generateImage(
      makeChannel({ driver: 'openai-compat', capability: 'IMAGE', baseUrl: 'https://api.example.test' }),
      { prompt: '测试MIME', count: 3 },
      opts,
    );
    expect(imgRes?.images[0]?.mimeType).toBe('image/jpeg');
    expect(imgRes?.images[1]?.mimeType).toBe('image/webp');
    expect(imgRes?.images[2]?.mimeType).toBeUndefined();

    const mmClone = await ttsCompatDriver.audio?.cloneVoice?.(
      makeChannel({ baseUrl: 'https://api.minimaxi.chat', extraConfig: { protocol: 'minimax' } }),
      sampleCloneReq,
      opts,
    );
    expect(mmClone?.previewMimeType).toBe('audio/wav');

    const genericClone = await ttsCompatDriver.audio?.cloneVoice?.(
      makeChannel({ baseUrl: 'https://api.example.test', extraConfig: { protocol: 'openai' } }),
      sampleCloneReq,
      opts,
    );
    expect(genericClone?.previewMimeType).toBeUndefined();
  });
});
