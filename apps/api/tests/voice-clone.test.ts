// Real production runtime tests for per-user AI voice cloning, WAV previews, tenant isolation, and upload guards.
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { buildPlayableDemoWavBuffer } from '../src/lib/wav-util.js';
import {
  createAndLoginUser,
  createTestRuntime,
  setupAdminSession,
} from './helpers/real-runtime.js';

interface MultipartField {
  name: string;
  value: string;
}

interface MultipartFilePart {
  fieldName: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

function buildVoiceMultipart(
  fields: readonly MultipartField[],
  file: MultipartFilePart,
  fileFirst = false,
) {
  const boundary = '----YusanVoiceBoundary20261219';
  const fieldChunks = fields.map((field) =>
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"\r\n\r\n${field.value}\r\n`,
      'utf8',
    ),
  );
  const fileHead = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.fileName}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
    'utf8',
  );
  const fileChunk = Buffer.concat([fileHead, file.buffer, Buffer.from('\r\n', 'utf8')]);
  const ordered = fileFirst ? [fileChunk, ...fieldChunks] : [...fieldChunks, fileChunk];
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat([...ordered, Buffer.from(`--${boundary}--\r\n`, 'utf8')]),
  };
}

async function seedMockAudioAndVideoChannels(
  app: Awaited<ReturnType<typeof createTestRuntime>>['app'],
  adminHeaders: { authorization: string },
) {
  await app.inject({
    method: 'POST', url: '/api/v1/admin/channels', headers: adminHeaders,
    payload: {
      capability: 'AUDIO', driver: 'mock', name: '音频克隆渠道',
      baseUrl: 'https://audio.example.com/v1', apiKey: 'demo-audio-token-0001',
      modelId: 'tts-v2', extraModels: [], capabilitiesMeta: {},
      weight: 100, maxConcurrency: 5, enabled: true,
    },
  });
  await app.inject({
    method: 'POST', url: '/api/v1/admin/channels', headers: adminHeaders,
    payload: {
      capability: 'VIDEO', driver: 'mock', name: '视频渠道',
      baseUrl: 'https://video.example.com/v1', apiKey: 'demo-video-token-0001',
      modelId: 'video-v3', extraModels: [],
      capabilitiesMeta: { supportedAspectRatios: ['9:16'], supportedDurations: [5, 8], supportsImageToVideo: true, supportsFirstLastFrame: false },
      weight: 100, maxConcurrency: 5, enabled: true,
    },
  });
}

describe('Per-user AI Voice Cloning API (/api/v1/voices) on real runtime', () => {
  it('clones WAV sample -> lists -> fetches playable WAV preview -> persists on workflow -> deletes with strict user isolation', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      await seedMockAudioAndVideoChannels(rt.app, admin.headers);
      const userA = await createAndLoginUser(rt.app, admin.headers, {
        username: 'laozhao', password: 'User123456!', displayName: '老灶老板', videoQuotaInitial: 30,
      });
      const userB = await createAndLoginUser(rt.app, admin.headers, {
        username: 'hongda', password: 'User123456!', displayName: '宏达厂长', videoQuotaInitial: 30,
      });

      const wavBuf = buildPlayableDemoWavBuffer(1.2, 360);
      const mp = buildVoiceMultipart(
        [
          { name: 'name', value: '老灶掌柜原声' },
          { name: 'previewText', value: '欢迎来到老灶记忆重庆火锅！' },
        ],
        { fieldName: 'file', fileName: 'boss-voice.wav', mimeType: 'audio/wav', buffer: wavBuf },
        true,
      );

      const cloneRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/voices/clone',
        headers: { ...userA.headers, 'content-type': mp.contentType }, payload: mp.payload,
      });
      expect(cloneRes.statusCode).toBe(201);
      const voice = cloneRes.json().data as {
        id: string; name: string; providerVoiceId: string;
        previewAudioUrl: string; sampleDurationSec: number | null; status: string;
      };
      expect(voice.name).toBe('老灶掌柜原声');
      expect(voice.status).toBe('READY');
      expect(voice.providerVoiceId).toMatch(/^mock_voice_[a-f0-9]{8}$/);
      expect(voice.previewAudioUrl).toMatch(/^\/api\/v1\/media\/files\/users\//);
      expect(voice.sampleDurationSec).toBeCloseTo(1.2, 1);

      const meAfter = await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: userA.headers });
      expect(meAfter.json().data.videoQuotaRemaining).toBe(30);

      const listA = await rt.app.inject({ method: 'GET', url: '/api/v1/voices', headers: userA.headers });
      expect(listA.statusCode).toBe(200);
      expect(listA.json().data).toHaveLength(1);

      const previewRes = await rt.app.inject({ method: 'GET', url: voice.previewAudioUrl });
      expect(previewRes.statusCode).toBe(200);
      expect(previewRes.headers['content-type']).toBe('audio/wav');
      expect(previewRes.rawPayload.toString('ascii', 0, 4)).toBe('RIFF');
      expect(previewRes.rawPayload.toString('ascii', 8, 12)).toBe('WAVE');
      expect(previewRes.rawPayload.length).toBeGreaterThan(1000);

      const listB = await rt.app.inject({ method: 'GET', url: '/api/v1/voices', headers: userB.headers });
      expect(listB.json().data).toEqual([]);

      const deleteByB = await rt.app.inject({ method: 'DELETE', url: `/api/v1/voices/${voice.id}`, headers: userB.headers });
      expect(deleteByB.statusCode).toBe(404);
      expect(deleteByB.json().error.code).toBe('VOICE_NOT_FOUND');

      const catalog = await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      const tplId = catalog.json().data.templates[0].id as string;

      const crossUserVideo = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: userB.headers,
        payload: {
          templateId: tplId, structureMode: 'SINGLE_CLIP', aspectRatio: '9:16',
          clipDurationSec: 5, voiceProfileId: voice.id, idempotencyKey: 'voice-cross-user-001',
        },
      });
      expect(crossUserVideo.statusCode).toBe(404);
      expect(crossUserVideo.json().error.code).toBe('VOICE_NOT_FOUND');

      const ownVideo = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: userA.headers,
        payload: {
          templateId: tplId, structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          voiceProfileId: voice.id,
          subtitleConfig: { enabled: true, positionPreset: 'LOWER_MID', marginBottomPct: 35, fontSize: 'LG', stylePreset: 'GOLD_HIGHLIGHT' },
          idempotencyKey: 'voice-own-user-001',
        },
      });
      expect(ownVideo.statusCode).toBe(201);
      const createdWf = ownVideo.json().data[0] as {
        voiceProfileId: string | null;
        subtitleConfig: { marginBottomPct: number; fontSize: string; stylePreset: string } | null;
      };
      expect(createdWf.voiceProfileId).toBe(voice.id);
      expect(createdWf.subtitleConfig?.marginBottomPct).toBe(35);

      const deleteByA = await rt.app.inject({ method: 'DELETE', url: `/api/v1/voices/${voice.id}`, headers: userA.headers });
      expect(deleteByA.statusCode).toBe(200);
      expect((await rt.app.inject({ method: 'GET', url: '/api/v1/voices', headers: userA.headers })).json().data).toEqual([]);
      expect((await rt.app.inject({ method: 'GET', url: voice.previewAudioUrl })).statusCode).toBe(404);
    } finally {
      await rt.close();
    }
  });

  it('supports JSON clone from user-owned AUDIO asset and rejects SVG, disguised HTML, and non-audio PNG uploads with 400', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      await seedMockAudioAndVideoChannels(rt.app, admin.headers);
      const userA = await createAndLoginUser(rt.app, admin.headers, {
        username: 'laozhao', password: 'User123456!', displayName: '老灶老板',
      });
      const userB = await createAndLoginUser(rt.app, admin.headers, {
        username: 'hongda', password: 'User123456!', displayName: '宏达厂长',
      });

      const svgMp = buildVoiceMultipart(
        [{ name: 'name', value: '恶意矢量' }],
        { fieldName: 'file', fileName: 'evil.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') },
      );
      expect((await rt.app.inject({ method: 'POST', url: '/api/v1/voices/clone', headers: { ...userA.headers, 'content-type': svgMp.contentType }, payload: svgMp.payload })).statusCode).toBe(400);

      const htmlMp = buildVoiceMultipart(
        [{ name: 'name', value: '伪装音频' }],
        { fieldName: 'file', fileName: 'fake.wav', mimeType: 'audio/wav', buffer: Buffer.from('<!doctype html><html><body>xss</body></html>') },
      );
      expect((await rt.app.inject({ method: 'POST', url: '/api/v1/voices/clone', headers: { ...userA.headers, 'content-type': htmlMp.contentType }, payload: htmlMp.payload })).statusCode).toBe(400);

      const pngMp = buildVoiceMultipart(
        [{ name: 'name', value: '图片非音频' }],
        { fieldName: 'file', fileName: 'photo.png', mimeType: 'image/png', buffer: createMinimalValidPngBuffer() },
      );
      expect((await rt.app.inject({ method: 'POST', url: '/api/v1/voices/clone', headers: { ...userA.headers, 'content-type': pngMp.contentType }, payload: pngMp.payload })).statusCode).toBe(400);

      const assetMp = buildVoiceMultipart(
        [{ name: 'roleTag', value: 'VOICE_SAMPLE' }],
        { fieldName: 'file', fileName: 'sample.wav', mimeType: 'audio/wav', buffer: buildPlayableDemoWavBuffer(1, 440) },
      );
      const assetRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/upload',
        headers: { ...userA.headers, 'content-type': assetMp.contentType }, payload: assetMp.payload,
      });
      expect(assetRes.statusCode).toBe(201);
      const audioAssetId = assetRes.json().data.id as string;

      const crossCloneRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/voices/clone', headers: userB.headers,
        payload: { name: '偷用他人样本', sampleAssetId: audioAssetId },
      });
      expect(crossCloneRes.statusCode).toBe(404);

      const jsonCloneRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/voices/clone', headers: userA.headers,
        payload: { name: '素材库声音克隆', sampleAssetId: audioAssetId },
      });
      expect(jsonCloneRes.statusCode).toBe(201);
      expect(jsonCloneRes.json().data.sampleAssetId).toBe(audioAssetId);
      expect(jsonCloneRes.json().data.previewAudioUrl).toMatch(/^\/api\/v1\/media\/files\/users\//);
    } finally {
      await rt.close();
    }
  });
});
