// Tests for streaming HTTP 206 Range proxy, XSS neutralization, authenticated downloads, and delete cleanup.
import { Readable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AppServices } from '../src/app-context.js';
import { createMinimalValidPngBuffer } from './helpers/png.js';
import { registerErrorHandler } from '../src/plugins/error-handler.js';
import { registerMediaRoutes, validateProxyStorageKey } from '../src/routes/media.routes.js';
import { registerWorkflowRoutes } from '../src/routes/workflow.routes.js';
import { LocalDiskStorageService } from '../src/standalone/local-storage.js';
import { S3StorageService, type StoragePort } from '../src/services/storage.service.js';
import {
  createAndLoginUser,
  createTestRuntime,
  setupAdminSession,
} from './helpers/real-runtime.js';

function createMemoryStorage() {
  const objects = new Map<string, { buffer: Buffer; contentType: string }>();
  const deletedPrefixes: string[] = [];
  let fullReadCalls = 0;
  const storage: StoragePort = {
    async putRawObject(storageKey, buffer, contentType) {
      objects.set(storageKey, { buffer, contentType });
      return `/api/v1/media/files/${storageKey}`;
    },
    async uploadValidatedAsset(userId, fileName, buffer) {
      const storageKey = `users/${userId}/assets/${fileName}`;
      objects.set(storageKey, { buffer, contentType: 'image/png' });
      return {
        kind: 'IMAGE', storageKey, publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: 'image/png', sizeBytes: buffer.length, safeFileName: fileName,
      };
    },
    async uploadValidatedLogo(fileName, buffer) {
      const storageKey = 'branding/logo-11111111-1111-1111-1111-111111111111.png';
      objects.set(storageKey, { buffer, contentType: 'image/png' });
      return {
        kind: 'IMAGE', storageKey, publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: 'image/png', sizeBytes: buffer.length, safeFileName: fileName,
      };
    },
    async headObject(storageKey) {
      const item = objects.get(storageKey);
      if (!item) throw new Error('missing');
      return { contentLength: item.buffer.length, contentType: item.contentType };
    },
    async getObjectStream(storageKey, range) {
      const item = objects.get(storageKey);
      if (!item) throw new Error('missing');
      const slice = range ? item.buffer.subarray(range.start, range.end + 1) : item.buffer;
      return { stream: Readable.from(slice), contentLength: slice.length, contentType: item.contentType };
    },
    async getObjectWithMeta(storageKey) {
      fullReadCalls += 1;
      const item = objects.get(storageKey);
      if (!item) throw new Error('missing');
      return item;
    },
    async getObjectBuffer(storageKey) {
      const item = objects.get(storageKey);
      if (!item) throw new Error('missing');
      return item.buffer;
    },
    async deleteKey(storageKey) {
      objects.delete(storageKey);
    },
    async deletePrefix(prefix) {
      deletedPrefixes.push(prefix);
      let count = 0;
      for (const key of Array.from(objects.keys())) {
        if (key.startsWith(prefix)) { objects.delete(key); count += 1; }
      }
      return count;
    },
  };
  return { objects, deletedPrefixes, storage, getFullReadCalls: () => fullReadCalls };
}

describe('HTTP 206 streaming Range proxy, XSS guards, downloads, and storage cleanup', () => {
  it('serves authenticated MP4 & cover downloads via real local-disk runtime, exposes CORS header, and cleans files on delete', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      const userA = await createAndLoginUser(rt.app, admin.headers, {
        username: 'laozhao', password: 'User123456!', displayName: '老灶老板',
      });
      const userB = await createAndLoginUser(rt.app, admin.headers, {
        username: 'hongda', password: 'User123456!', displayName: '宏达厂长',
      });

      const wfId = 'wf_real_dl_1';
      const localStorage = rt.services.storage as LocalDiskStorageService;
      const mp4Bytes = Buffer.from('00000018ftypmp4200000000mp42isom0123456789abcdef');
      const pngBytes = createMinimalValidPngBuffer();
      const videoUrl = await localStorage.putRawObject(`users/${userA.user.id}/outputs/${wfId}/final.mp4`, mp4Bytes, 'video/mp4');
      const coverUrl = await localStorage.putRawObject(`users/${userA.user.id}/outputs/${wfId}/cover.png`, pngBytes, 'image/png');

      await rt.services.prisma.workflow.create({
        data: {
          id: wfId, userId: userA.user.id, title: '老灶火锅成片', status: 'COMPLETED',
          structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5,
          progress: 100, finalVideoUrl: videoUrl, coverUrl, idempotencyKey: 'dl-idem-001',
        },
      });

      expect((await rt.app.inject({ method: 'GET', url: `/api/v1/workflows/${wfId}/download` })).statusCode).toBe(401);
      expect((await rt.app.inject({ method: 'GET', url: `/api/v1/workflows/${wfId}/download`, headers: userB.headers })).statusCode).toBe(404);

      const mp4Res = await rt.app.inject({
        method: 'GET', url: `/api/v1/workflows/${wfId}/download`,
        headers: { ...userA.headers, origin: 'http://localhost:3000' },
      });
      expect(mp4Res.statusCode).toBe(200);
      expect(mp4Res.headers['content-type']).toBe('video/mp4');
      expect(String(mp4Res.headers['content-disposition'])).toContain('attachment; filename="yusan-media.mp4"');
      expect(String(mp4Res.headers['access-control-expose-headers'])).toContain('Content-Disposition');
      expect(mp4Res.rawPayload.equals(mp4Bytes)).toBe(true);

      const rangeRes = await rt.app.inject({ method: 'GET', url: videoUrl, headers: { range: 'bytes=0-15' } });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.rawPayload.length).toBe(16);

      const coverRes = await rt.app.inject({
        method: 'GET', url: `/api/v1/workflows/${wfId}/download?type=cover`, headers: userA.headers,
      });
      expect(coverRes.statusCode).toBe(200);
      expect(coverRes.headers['content-type']).toBe('image/png');

      const delRes = await rt.app.inject({ method: 'DELETE', url: `/api/v1/workflows/${wfId}`, headers: userA.headers });
      expect(delRes.statusCode).toBe(200);
      expect((await rt.app.inject({ method: 'GET', url: videoUrl })).statusCode).toBe(404);
    } finally {
      await rt.close();
    }
  });

  it('streams 206 Range without full buffering, neutralizes stored XSS MIME, deduplicates bucket URL, and handles LAN S3 download + delete', async () => {
    expect(validateProxyStorageKey('users/usr_1/outputs/wf_1/final.mp4')).toBe('users/usr_1/outputs/wf_1/final.mp4');
    expect(validateProxyStorageKey('users/usr_1/assets/../../etc/passwd')).toBeNull();

    const s3Dedup = new S3StorageService({
      endpoint: 'http://192.168.1.10:19000', publicUrl: 'http://192.168.1.10:19000/yusan-media/',
      region: 'us-east-1', bucket: 'yusan-media', accessKey: 'k', secretKey: 's',
      forcePathStyle: true, uploadMaxBytes: 1024 * 1024,
    });
    expect(s3Dedup.buildPublicUrl('users/u1/assets/a.png')).toBe(
      'http://192.168.1.10:19000/yusan-media/users/u1/assets/a.png',
    );

    const mem = createMemoryStorage();
    const mp4Key = 'users/usr_1/outputs/wf_1/final.mp4';
    const xssKey = 'users/usr_1/outputs/wf_1/evil.html';
    const mp4Bytes = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
    mem.objects.set(mp4Key, { buffer: mp4Bytes, contentType: 'video/mp4' });
    mem.objects.set(xssKey, { buffer: Buffer.from('<script>alert(1)</script>'), contentType: 'text/html' });

    const workflowRow = {
      id: 'wf_1', userId: 'usr_1', status: 'COMPLETED', title: '火锅引流成片',
      finalVideoUrl: `http://192.168.1.10:19000/yusan-media/${mp4Key}`, coverUrl: null,
    };
    const txClient = {
      workflow: {
        findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
          where.id === 'wf_1' && where.userId === 'usr_1' ? workflowRow : null,
        deleteMany: async ({ where }: { where: { id: string; userId: string } }) => ({
          count: where.id === 'wf_1' && where.userId === 'usr_1' ? 1 : 0,
        }),
      },
    };
    const services = {
      env: { S3_PUBLIC_URL: 'http://192.168.1.10:19000/yusan-media', S3_ENDPOINT: 'http://192.168.1.10:19000', S3_BUCKET: 'yusan-media' },
      storage: mem.storage,
      auth: { verifyAccessToken: async () => ({ user: { id: 'usr_1', role: 'USER', username: 't', status: 'ACTIVE' } }) },
      prisma: { ...txClient, $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>) => fn(txClient) },
    } as unknown as AppServices;

    const app = Fastify();
    registerErrorHandler(app);
    registerMediaRoutes(app, services);
    registerWorkflowRoutes(app, services);
    try {
      const rangeRes = await app.inject({
        method: 'GET', url: `/api/v1/media/files/${mp4Key}`, headers: { range: 'bytes=0-9' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.headers['content-type']).toBe('video/mp4');
      expect(rangeRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      expect(rangeRes.headers['x-content-type-options']).toBe('nosniff');
      expect(rangeRes.rawPayload.toString('utf8')).toBe('0123456789');
      expect(mem.getFullReadCalls()).toBe(0);

      const xssRes = await app.inject({ method: 'GET', url: `/api/v1/media/files/${xssKey}` });
      expect(xssRes.statusCode).toBe(200);
      expect(xssRes.headers['content-type']).toBe('application/octet-stream');
      expect(xssRes.headers['content-disposition']).toBe('attachment');
      expect(xssRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");

      const dlRes = await app.inject({
        method: 'GET', url: '/api/v1/workflows/wf_1/download', headers: { authorization: 'Bearer test-token' },
      });
      expect(dlRes.statusCode).toBe(200);
      expect(String(dlRes.headers['content-disposition'])).toContain(encodeURIComponent('火锅引流成片.mp4'));
      expect(dlRes.rawPayload.equals(mp4Bytes)).toBe(true);

      const delRes = await app.inject({
        method: 'DELETE', url: '/api/v1/workflows/wf_1', headers: { authorization: 'Bearer test-token' },
      });
      expect(delRes.statusCode).toBe(200);
      expect(mem.deletedPrefixes).toEqual(['users/usr_1/outputs/wf_1/']);
    } finally {
      await app.close();
    }
  });
});
