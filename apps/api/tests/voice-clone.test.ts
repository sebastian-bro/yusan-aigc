// Integration tests for per-user AI voice cloning, playable WAV previews, tenant isolation, and upload guards.
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { buildPlayableDemoWavBuffer } from '../src/lib/wav-util.js';
import { buildSandboxApp } from '../src/sandbox/server.js';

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

async function login(app: Awaited<ReturnType<typeof buildSandboxApp>>, username: string, password: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password },
  });
  expect(res.statusCode).toBe(200);
  return { authorization: `Bearer ${res.json().data.accessToken as string}` };
}

describe('Per-user AI Voice Cloning API (/api/v1/voices)', () => {
  it('clones WAV sample -> lists -> fetches playable WAV preview -> persists on workflow -> deletes with strict user isolation', async () => {
    const app = await buildSandboxApp();
    try {
      const authA = await login(app, 'laozhao', 'User123456!');
      const authB = await login(app, 'hongda', 'User123456!');

      const meBefore = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authA });
      const quotaBefore = meBefore.json().data.videoQuotaRemaining as number;

      const wavBuf = buildPlayableDemoWavBuffer(1.2, 360);
      const mp = buildVoiceMultipart(
        [
          { name: 'name', value: '老灶掌柜原声' },
          { name: 'previewText', value: '欢迎来到老灶记忆重庆火锅！' },
        ],
        { fieldName: 'file', fileName: 'boss-voice.wav', mimeType: 'audio/wav', buffer: wavBuf },
        true,
      );

      const cloneRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: { ...authA, 'content-type': mp.contentType },
        payload: mp.payload,
      });
      expect(cloneRes.statusCode).toBe(201);
      const voice = cloneRes.json().data as {
        id: string;
        userId: string;
        name: string;
        sampleAssetId: string;
        providerVoiceId: string;
        previewAudioUrl: string;
        sampleDurationSec: number | null;
        status: string;
      };
      expect(voice.name).toBe('老灶掌柜原声');
      expect(voice.status).toBe('READY');
      expect(voice.providerVoiceId).toMatch(/^mock_voice_[a-f0-9]{8}$/);
      expect(voice.previewAudioUrl).toMatch(/^\/api\/v1\/sandbox-media\//);
      expect(voice.sampleDurationSec).toBeCloseTo(1.2, 1);

      const meAfter = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authA });
      expect(meAfter.json().data.videoQuotaRemaining).toBe(quotaBefore);

      const listA = await app.inject({ method: 'GET', url: '/api/v1/voices', headers: authA });
      expect(listA.statusCode).toBe(200);
      expect(listA.json().data).toHaveLength(1);
      expect(listA.json().data[0].id).toBe(voice.id);

      const previewRes = await app.inject({ method: 'GET', url: voice.previewAudioUrl });
      expect(previewRes.statusCode).toBe(200);
      expect(previewRes.headers['content-type']).toBe('audio/wav');
      expect(previewRes.rawPayload.toString('ascii', 0, 4)).toBe('RIFF');
      expect(previewRes.rawPayload.toString('ascii', 8, 12)).toBe('WAVE');
      expect(previewRes.rawPayload.length).toBeGreaterThan(1000);

      const listB = await app.inject({ method: 'GET', url: '/api/v1/voices', headers: authB });
      expect(listB.statusCode).toBe(200);
      expect(listB.json().data).toEqual([]);

      const deleteByB = await app.inject({
        method: 'DELETE',
        url: `/api/v1/voices/${voice.id}`,
        headers: authB,
      });
      expect(deleteByB.statusCode).toBe(404);
      expect(deleteByB.json().error.code).toBe('VOICE_NOT_FOUND');

      const catalog = await app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      const tplId = catalog.json().data.templates[0].id as string;

      const crossUserVideo = await app.inject({
        method: 'POST',
        url: '/api/v1/workflows/video',
        headers: authB,
        payload: {
          templateId: tplId,
          structureMode: 'SINGLE_CLIP',
          aspectRatio: '9:16',
          clipDurationSec: 5,
          voiceProfileId: voice.id,
          idempotencyKey: 'voice-cross-user-001',
        },
      });
      expect(crossUserVideo.statusCode).toBe(404);
      expect(crossUserVideo.json().error.code).toBe('VOICE_NOT_FOUND');

      const ownVideo = await app.inject({
        method: 'POST',
        url: '/api/v1/workflows/video',
        headers: authA,
        payload: {
          templateId: tplId,
          structureMode: 'SINGLE_CLIP',
          aspectRatio: '9:16',
          clipDurationSec: 5,
          voiceProfileId: voice.id,
          subtitleConfig: {
            enabled: true,
            positionPreset: 'LOWER_MID',
            marginBottomPct: 35,
            fontSize: 'LG',
            stylePreset: 'GOLD_HIGHLIGHT',
          },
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
      expect(createdWf.subtitleConfig?.fontSize).toBe('LG');
      expect(createdWf.subtitleConfig?.stylePreset).toBe('GOLD_HIGHLIGHT');

      const deleteByA = await app.inject({
        method: 'DELETE',
        url: `/api/v1/voices/${voice.id}`,
        headers: authA,
      });
      expect(deleteByA.statusCode).toBe(200);
      expect(deleteByA.json().data.deleted).toBe(true);

      const listAfterDelete = await app.inject({ method: 'GET', url: '/api/v1/voices', headers: authA });
      expect(listAfterDelete.json().data).toEqual([]);

      const previewAfterDelete = await app.inject({ method: 'GET', url: voice.previewAudioUrl });
      expect(previewAfterDelete.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('supports JSON clone from user-owned AUDIO asset and rejects SVG, disguised HTML, and non-audio PNG uploads with 400', async () => {
    const app = await buildSandboxApp();
    try {
      const authA = await login(app, 'laozhao', 'User123456!');
      const authB = await login(app, 'hongda', 'User123456!');

      const svgMp = buildVoiceMultipart(
        [{ name: 'name', value: '恶意矢量' }],
        {
          fieldName: 'file',
          fileName: 'evil.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
        },
      );
      const svgRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: { ...authA, 'content-type': svgMp.contentType },
        payload: svgMp.payload,
      });
      expect(svgRes.statusCode).toBe(400);

      const htmlDisguisedMp = buildVoiceMultipart(
        [{ name: 'name', value: '伪装音频' }],
        {
          fieldName: 'file',
          fileName: 'fake.wav',
          mimeType: 'audio/wav',
          buffer: Buffer.from('<!doctype html><html><body>xss</body></html>'),
        },
      );
      const htmlRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: { ...authA, 'content-type': htmlDisguisedMp.contentType },
        payload: htmlDisguisedMp.payload,
      });
      expect(htmlRes.statusCode).toBe(400);

      const pngMp = buildVoiceMultipart(
        [{ name: 'name', value: '图片非音频' }],
        {
          fieldName: 'file',
          fileName: 'photo.png',
          mimeType: 'image/png',
          buffer: createMinimalValidPngBuffer(),
        },
      );
      const pngRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: { ...authA, 'content-type': pngMp.contentType },
        payload: pngMp.payload,
      });
      expect(pngRes.statusCode).toBe(400);

      const assetMp = buildVoiceMultipart(
        [{ name: 'roleTag', value: 'VOICE_SAMPLE' }],
        {
          fieldName: 'file',
          fileName: 'sample.wav',
          mimeType: 'audio/wav',
          buffer: buildPlayableDemoWavBuffer(1, 440),
        },
      );
      const assetRes = await app.inject({
        method: 'POST',
        url: '/api/v1/assets/upload',
        headers: { ...authA, 'content-type': assetMp.contentType },
        payload: assetMp.payload,
      });
      expect(assetRes.statusCode).toBe(201);
      const audioAssetId = assetRes.json().data.id as string;

      const crossCloneRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: authB,
        payload: { name: '偷用他人样本', sampleAssetId: audioAssetId },
      });
      expect(crossCloneRes.statusCode).toBe(404);

      const jsonCloneRes = await app.inject({
        method: 'POST',
        url: '/api/v1/voices/clone',
        headers: authA,
        payload: { name: '素材库声音克隆', sampleAssetId: audioAssetId },
      });
      expect(jsonCloneRes.statusCode).toBe(201);
      expect(jsonCloneRes.json().data.sampleAssetId).toBe(audioAssetId);
      expect(jsonCloneRes.json().data.previewAudioUrl).toMatch(/^\/api\/v1\/sandbox-media\//);
    } finally {
      await app.close();
    }
  });
});
