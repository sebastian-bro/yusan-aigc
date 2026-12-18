// Unit tests for vendor-isolated MiniMax, generic, mock, and routed AI voice cloning.
import { describe, expect, it } from 'vitest';
import {
  AiHubError,
  AiHubRouter,
  DriverRegistry,
  MemoryCircuitBreaker,
  mockDriver,
  ttsCompatDriver,
  type ChannelConfig,
  type ChannelDriverAdapter,
  type DnsLookupFn,
  type VoiceCloneRequest,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

const sampleCloneReq: VoiceCloneRequest = {
  audioBuffer: Buffer.from('RIFF0000WAVEfmt ', 'ascii'),
  fileName: 'boss-voice.wav',
  mimeType: 'audio/wav',
  voiceName: '陈老板原声',
  previewText: '欢迎光临老灶火锅，今天全场九折！',
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeAudioChannel(overrides: Partial<ChannelConfig> & { id: string }): ChannelConfig {
  return {
    name: overrides.id,
    capability: 'AUDIO',
    driver: 'tts-compat',
    baseUrl: 'https://voice.example.test',
    apiKey: 'fixture-token-voice-001',
    model: 'speech-02-hd',
    enabled: true,
    weight: 100,
    featureTags: ['zh', 'clone'],
    ...overrides,
  };
}

describe('voice cloning drivers', () => {
  it('uploads audio and clones voice via MiniMax two-step protocol', async () => {
    const calls: string[] = [];
    let cloneBody: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/v1/files/upload')) {
        expect(init?.body).toBeInstanceOf(FormData);
        return jsonResponse({ base_resp: { status_code: 0 }, file: { file_id: 'mm-file-901' } });
      }
      cloneBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return jsonResponse({
        base_resp: { status_code: 0 },
        voice_id: String(cloneBody.voice_id),
        demo_audio: 'https://cdn.example.test/preview/mm-901.mp3',
      });
    };

    const channel = makeAudioChannel({ id: 'mm-audio', extraConfig: { protocol: 'minimax' } });
    const cloneFn = ttsCompatDriver.audio?.cloneVoice;
    if (cloneFn === undefined) throw new Error('tts-compat cloneVoice missing');

    const res = await cloneFn(channel, sampleCloneReq, { fetchImpl, dnsLookup: publicDns });
    expect(calls).toEqual([
      'https://voice.example.test/v1/files/upload',
      'https://voice.example.test/v1/voice_clone',
    ]);
    expect(cloneBody.file_id).toBe('mm-file-901');
    expect(cloneBody.text).toBe(sampleCloneReq.previewText);
    expect(res.providerVoiceId).toMatch(/^yusan_v_[0-9a-f]{16}$/);
    expect(res.previewAudioUrl).toBe('https://cdn.example.test/preview/mm-901.mp3');
    expect(res.previewMimeType).toBe('audio/mpeg');
  });

  it('clones voice via generic OpenAI/CosyVoice multipart endpoint', async () => {
    let seenUrl = '';
    const fetchImpl: typeof fetch = async (input, init) => {
      seenUrl = String(input);
      expect(init?.body).toBeInstanceOf(FormData);
      return jsonResponse({
        voice_id: 'cosy_voice_7788',
        preview_audio_base64: Buffer.from('FAKE_PREVIEW_MP3').toString('base64'),
        preview_mime_type: 'audio/mpeg',
      });
    };

    const channel = makeAudioChannel({
      id: 'cosy-audio',
      extraConfig: { protocol: 'openai', clonePath: '/v1/audio/voices/clone' },
    });
    const cloneFn = ttsCompatDriver.audio?.cloneVoice;
    if (cloneFn === undefined) throw new Error('tts-compat cloneVoice missing');

    const res = await cloneFn(channel, sampleCloneReq, { fetchImpl, dnsLookup: publicDns });
    expect(seenUrl).toBe('https://voice.example.test/v1/audio/voices/clone');
    expect(res.providerVoiceId).toBe('cosy_voice_7788');
    expect(res.previewAudioBase64).toBe(Buffer.from('FAKE_PREVIEW_MP3').toString('base64'));
    expect(res.previewMimeType).toBe('audio/mpeg');
  });

  it('returns deterministic mock_voice_<hash8> and valid 16kHz mono PCM WAV in mockDriver', async () => {
    const channel = makeAudioChannel({ id: 'mock-audio', driver: 'mock' });
    const cloneFn = mockDriver.audio?.cloneVoice;
    if (cloneFn === undefined) throw new Error('mock cloneVoice missing');

    const first = await cloneFn(channel, sampleCloneReq);
    const second = await cloneFn(channel, sampleCloneReq);
    expect(first.providerVoiceId).toMatch(/^mock_voice_[0-9a-f]{8}$/);
    expect(first.providerVoiceId).toBe(second.providerVoiceId);
    expect(first.previewMimeType).toBe('audio/wav');

    const wav = Buffer.from(first.previewAudioBase64 ?? '', 'base64');
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(16_000);
    expect(wav.length).toBeGreaterThan(44);
  });
});

describe('AiHubRouter cloneVoice filtering and failover', () => {
  it('filters out non-clone AUDIO drivers and fails over across clone-capable channels', async () => {
    const calls: string[] = [];
    const noCloneDriver: ChannelDriverAdapter = {
      id: 'openai-compat',
      supportedCapabilities: ['AUDIO'],
      audio: {
        async synthesizeAudio() {
          return { format: 'mp3', mimeType: 'audio/mpeg', audioBase64: 'QQ==' };
        },
      },
      async checkConnectivity() {
        return { ok: true, latencyMs: 1, message: 'ok' };
      },
    };
    const baseAudio = mockDriver.audio;
    const baseClone = baseAudio?.cloneVoice;
    if (baseAudio === undefined || baseClone === undefined) {
      throw new Error('mockDriver audio.cloneVoice missing');
    }
    const flakyCloneDriver: ChannelDriverAdapter = {
      ...mockDriver,
      id: 'tts-compat',
      audio: {
        synthesizeAudio: baseAudio.synthesizeAudio,
        async cloneVoice(channel, request, options) {
          calls.push(channel.id);
          if (channel.id === 'clone-primary') {
            throw new AiHubError('UPSTREAM_RATE_LIMITED', '上游限流(429)', {
              retryable: true,
              statusCode: 429,
              channelId: channel.id,
            });
          }
          return baseClone(channel, request, options);
        },
      },
    };

    const cb = new MemoryCircuitBreaker({ failureThreshold: 1, cooldownMs: 30_000 });
    const router = new AiHubRouter({
      channels: [
        makeAudioChannel({ id: 'no-clone', driver: 'openai-compat', priority: 99 }),
        makeAudioChannel({ id: 'clone-primary', driver: 'tts-compat', priority: 10 }),
        makeAudioChannel({ id: 'clone-backup', driver: 'tts-compat', priority: 0 }),
      ],
      circuitBreaker: cb,
      driverRegistry: new DriverRegistry([noCloneDriver, flakyCloneDriver]),
    });

    const result = await router.cloneVoice({}, sampleCloneReq);
    expect(calls).toEqual(['clone-primary', 'clone-backup']);
    expect(result.channelId).toBe('clone-backup');
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0]?.ok).toBe(false);
    expect(result.attempts[1]?.ok).toBe(true);
    expect(result.data.providerVoiceId).toMatch(/^mock_voice_[0-9a-f]{8}$/);
    expect(cb.getState('clone-primary').state).toBe('OPEN');
  });
});
