// Real production E2E tests: setup wizard, channel gating, Copy-First pipeline, restart persistence, and reset.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PURGE_CONFIRM_PHRASES } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from './helpers/png.js';
import {
  createAndLoginUser,
  createTestRuntime,
  setupAdminSession,
} from './helpers/real-runtime.js';

function buildMultipartPng(fieldName: string, fileName: string, buf: Buffer) {
  const boundary = '----YusanAppE2EBoundary01';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: image/png\r\n\r\n`,
    'utf8',
  );
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat([head, buf, Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')]),
  };
}

describe('Real Production API E2E (SQLite WAL + Local Disk + Real buildApp)', () => {
  it('runs Setup Wizard -> empty-channel 503 guard -> channel config -> Copy/Plan/Submit/Cancel -> Factory Reset', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const catInit = await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      expect(catInit.statusCode).toBe(200);
      const initCatalog = catInit.json().data as {
        templates: { id: string; category: string }[];
        videoCapabilities: { activeModels: unknown[] };
      };
      expect(initCatalog.templates).toHaveLength(32);
      expect(new Set(initCatalog.templates.map((t) => t.category)).size).toBe(10);
      expect(initCatalog.videoCapabilities.activeModels).toHaveLength(0);

      const admin = await setupAdminSession(rt.app);
      const merchant = await createAndLoginUser(rt.app, admin.headers, {
        username: 'laozhao',
        password: 'User123456!',
        displayName: '老灶火锅老板',
        videoQuotaInitial: 30,
      });

      const noChannelSubmit = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: merchant.headers,
        payload: {
          templateId: initCatalog.templates[0]!.id, structureMode: 'SINGLE_CLIP',
          aspectRatio: '9:16', clipDurationSec: 5, idempotencyKey: 'no-chan-submit-001',
        },
      });
      expect(noChannelSubmit.statusCode).toBe(503);
      expect(noChannelSubmit.json().error.code).toBe('CHANNEL_UNAVAILABLE');

      const meAfterBlocked = await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers });
      expect(meAfterBlocked.json().data.videoQuotaRemaining).toBe(30);

      const chRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/channels', headers: admin.headers,
        payload: {
          capability: 'VIDEO', driver: 'mock', name: '主力视频渠道',
          baseUrl: 'https://video.example.com/v1', apiKey: 'demo-video-token-0001',
          modelId: 'cinema-v3', extraModels: [],
          capabilitiesMeta: {
            supportedAspectRatios: ['9:16', '16:9'],
            supportedDurations: [5, 8],
            supportsImageToVideo: true,
            supportsFirstLastFrame: false,
          },
          weight: 100, maxConcurrency: 5, enabled: true,
        },
      });
      expect(chRes.statusCode).toBe(201);

      const catLive = await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      expect(catLive.json().data.videoCapabilities.activeModels).toHaveLength(1);
      expect(catLive.json().data.videoCapabilities.durations).toEqual([5, 8]);

      const mp = buildMultipartPng('file', 'dish.png', createMinimalValidPngBuffer());
      const upRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/upload',
        headers: { ...merchant.headers, 'content-type': mp.contentType }, payload: mp.payload,
      });
      expect(upRes.statusCode).toBe(201);
      const asset = upRes.json().data as { id: string; publicUrl: string };
      expect(asset.publicUrl).toMatch(/^\/api\/v1\/media\/files\/users\//);

      const copyRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/copy', headers: merchant.headers,
        payload: {
          templateId: initCatalog.templates[0]!.id, businessName: '老灶记忆重庆火锅',
          productHighlights: '现炒老牛油、鲜切吊龙', promoHook: '9.9元抢锅底',
          sourceAssetIds: [asset.id], mode: 'GENERATE',
        },
      });
      expect(copyRes.statusCode).toBe(201);
      const wfId = copyRes.json().data.id as string;

      const planRes = await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfId}/visual-plan`, headers: merchant.headers,
        payload: {
          copyText: copyRes.json().data.copyText, structureMode: 'MULTI_SEGMENT',
          aspectRatio: '9:16', clipDurationSec: 5, segmentCount: 2,
        },
      });
      expect(planRes.statusCode).toBe(200);
      expect(planRes.json().data.visualPlan.segments).toHaveLength(2);

      const videoRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: merchant.headers,
        payload: {
          workflowId: wfId, templateId: initCatalog.templates[0]!.id,
          structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          confirmedSegments: planRes.json().data.visualPlan.segments,
          sourceAssetIds: [asset.id], batchCount: 1, idempotencyKey: 'real-e2e-vid-001',
        },
      });
      expect(videoRes.statusCode).toBe(201);
      const createdId = videoRes.json().data[0].id as string;
      expect(createdId).toBe(wfId);
      expect(videoRes.json().data[0].videoCostCount).toBe(2);

      const meFrozen = await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers });
      expect(meFrozen.json().data.videoQuotaRemaining).toBe(28);
      expect(meFrozen.json().data.videoQuotaFrozen).toBe(2);

      const cancelRes = await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${createdId}/cancel`, headers: merchant.headers,
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json().data.status).toBe('CANCELLED');

      const meRefunded = await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers });
      expect(meRefunded.json().data.videoQuotaRemaining).toBe(30);
      expect(meRefunded.json().data.videoQuotaFrozen).toBe(0);

      const resetRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/purge', headers: admin.headers,
        payload: {
          mode: 'ADMIN_FACTORY', password: 'StrongInit#2026!',
          confirmPhrase: PURGE_CONFIRM_PHRASES.ADMIN_FACTORY,
        },
      });
      expect(resetRes.statusCode).toBe(200);

      const bootAfterReset = await rt.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
      expect(bootAfterReset.json().data.initialized).toBe(false);
    } finally {
      await rt.close();
    }
  });

  it('persists SQLite DB, independent .secret/media/backups dirs, and encrypted channels across restarts', async () => {
    const persistentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-sqlite-persist-'));
    try {
      const rt1 = await createTestRuntime({ persistentDataDir: persistentDir });
      try {
        const admin = await setupAdminSession(rt1.app, {
          username: 'bossadmin',
          password: 'PersistPass#2026!',
        });
        const chRes = await rt1.app.inject({
          method: 'POST', url: '/api/v1/admin/channels', headers: admin.headers,
          payload: {
            capability: 'AUDIO', driver: 'mock', name: '持久化音色渠道',
            baseUrl: 'https://audio.example.com/v1', apiKey: 'demo-persist-audio-token',
            modelId: 'tts-v1', extraModels: [], capabilitiesMeta: {},
            weight: 100, maxConcurrency: 5, enabled: true,
          },
        });
        expect(chRes.statusCode).toBe(201);
        expect(fs.existsSync(path.join(persistentDir, 'yusan.db'))).toBe(true);
        expect(fs.existsSync(path.join(persistentDir, '.secret'))).toBe(true);
        expect(fs.existsSync(path.join(persistentDir, 'media'))).toBe(true);
        expect(fs.existsSync(path.join(persistentDir, 'backups'))).toBe(true);
      } finally {
        await rt1.close();
      }

      const rt2 = await createTestRuntime({ persistentDataDir: persistentDir });
      try {
        const boot = await rt2.app.inject({ method: 'GET', url: '/api/v1/bootstrap' });
        expect(boot.json().data.initialized).toBe(true);

        const login = await rt2.app.inject({
          method: 'POST', url: '/api/v1/auth/login',
          payload: { username: 'bossadmin', password: 'PersistPass#2026!' },
        });
        expect(login.statusCode).toBe(200);
        const headers = { authorization: `Bearer ${login.json().data.accessToken as string}` };

        const channels = await rt2.app.inject({ method: 'GET', url: '/api/v1/admin/channels', headers });
        expect(channels.statusCode).toBe(200);
        expect(channels.json().data).toHaveLength(1);
        expect(channels.json().data[0].name).toBe('持久化音色渠道');

        const active = await rt2.services.channels.getActiveHubChannels('AUDIO');
        expect(active).toHaveLength(1);
        expect(active[0]!.apiKey).toBe('demo-persist-audio-token');
      } finally {
        await rt2.close();
      }
    } finally {
      fs.rmSync(persistentDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});
