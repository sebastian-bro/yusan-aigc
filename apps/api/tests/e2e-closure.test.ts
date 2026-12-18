// Tests for HTTP 206 Range media proxy, authenticated workflow downloads, and delete storage cleanup.
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AppServices } from '../src/app-context.js';
import { registerErrorHandler } from '../src/plugins/error-handler.js';
import { registerMediaRoutes, validateProxyStorageKey } from '../src/routes/media.routes.js';
import { registerWorkflowRoutes } from '../src/routes/workflow.routes.js';
import { buildSandboxApp } from '../src/sandbox/server.js';
import type { StoragePort } from '../src/services/storage.service.js';

function createMemoryStorage() {
  const objects = new Map<string, { buffer: Buffer; contentType: string }>();
  const deletedPrefixes: string[] = [];
  const storage: StoragePort = {
    async uploadValidatedAsset(userId, fileName, buffer) {
      const storageKey = `users/${userId}/assets/${fileName}`;
      objects.set(storageKey, { buffer, contentType: 'image/png' });
      return {
        kind: 'IMAGE',
        storageKey,
        publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: 'image/png',
        sizeBytes: buffer.length,
        safeFileName: fileName,
      };
    },
    async uploadValidatedLogo(fileName, buffer) {
      const storageKey = 'branding/logo-11111111-1111-1111-1111-111111111111.png';
      objects.set(storageKey, { buffer, contentType: 'image/png' });
      return {
        kind: 'IMAGE',
        storageKey,
        publicUrl: `/api/v1/media/files/${storageKey}`,
        mimeType: 'image/png',
        sizeBytes: buffer.length,
        safeFileName: fileName,
      };
    },
    async getObjectWithMeta(storageKey) {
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
        if (key.startsWith(prefix)) {
          objects.delete(key);
          count += 1;
        }
      }
      return count;
    },
  };
  return { objects, deletedPrefixes, storage };
}

describe('HTTP 206 Range proxy, workflow downloads, and storage delete cleanup', () => {
  it('serves authenticated MP4 & cover downloads in sandbox with cross-user 404 isolation and delete media cleanup', async () => {
    const app = await buildSandboxApp();
    try {
      const loginA = await app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        payload: { username: 'laozhao', password: 'User123456!' },
      });
      const loginB = await app.inject({
        method: 'POST', url: '/api/v1/auth/login',
        payload: { username: 'hongda', password: 'User123456!' },
      });
      const authA = { authorization: `Bearer ${loginA.json().data.accessToken as string}` };
      const authB = { authorization: `Bearer ${loginB.json().data.accessToken as string}` };

      const wfId = 'wf_demo_laozhao_single';
      const detail = await app.inject({ method: 'GET', url: `/api/v1/workflows/${wfId}`, headers: authA });
      const finalVideoUrl = detail.json().data.finalVideoUrl as string;

      const unauth = await app.inject({ method: 'GET', url: `/api/v1/workflows/${wfId}/download` });
      expect(unauth.statusCode).toBe(401);

      const crossUser = await app.inject({
        method: 'GET', url: `/api/v1/workflows/${wfId}/download`, headers: authB,
      });
      expect(crossUser.statusCode).toBe(404);

      const mp4Res = await app.inject({
        method: 'GET', url: `/api/v1/workflows/${wfId}/download`, headers: authA,
      });
      expect(mp4Res.statusCode).toBe(200);
      expect(mp4Res.headers['content-type']).toBe('video/mp4');
      expect(String(mp4Res.headers['content-disposition'])).toContain('attachment; filename="yusan-media.mp4"');
      expect(String(mp4Res.headers['content-disposition'])).toContain("filename*=UTF-8''");
      expect(mp4Res.rawPayload.length).toBeGreaterThan(100);

      const coverRes = await app.inject({
        method: 'GET', url: `/api/v1/workflows/${wfId}/download?type=cover`, headers: authA,
      });
      expect(coverRes.statusCode).toBe(200);
      expect(coverRes.headers['content-type']).toBe('image/svg+xml');
      expect(String(coverRes.headers['content-disposition'])).toContain('attachment; filename="yusan-media.svg"');

      const delRes = await app.inject({
        method: 'DELETE', url: `/api/v1/workflows/${wfId}`, headers: authA,
      });
      expect(delRes.statusCode).toBe(200);

      const videoAfterDelete = await app.inject({ method: 'GET', url: finalVideoUrl });
      expect(videoAfterDelete.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('serves production HTTP 206 Range media proxy, rejects path traversal, and cleans up S3 prefix on workflow delete', async () => {
    expect(validateProxyStorageKey('users/usr_1/outputs/wf_1/final.mp4')).toBe('users/usr_1/outputs/wf_1/final.mp4');
    expect(validateProxyStorageKey('users/usr_1/assets/../../etc/passwd')).toBeNull();
    expect(validateProxyStorageKey('secrets/master.key')).toBeNull();

    const mem = createMemoryStorage();
    const mp4Key = 'users/usr_1/outputs/wf_1/final.mp4';
    const mp4Bytes = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
    mem.objects.set(mp4Key, { buffer: mp4Bytes, contentType: 'video/mp4' });

    const services = {
      storage: mem.storage,
      auth: {
        verifyAccessToken: async () => ({
          user: { id: 'usr_1', role: 'USER', username: 'tester', status: 'ACTIVE' },
        }),
      },
      prisma: {
        workflow: {
          findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
            where.id === 'wf_1' && where.userId === 'usr_1'
              ? {
                  id: 'wf_1',
                  userId: 'usr_1',
                  title: '火锅引流成片',
                  finalVideoUrl: `/api/v1/media/files/${mp4Key}`,
                  coverUrl: null,
                }
              : null,
          deleteMany: async ({ where }: { where: { id: string; userId: string } }) => ({
            count: where.id === 'wf_1' && where.userId === 'usr_1' ? 1 : 0,
          }),
        },
      },
    } as unknown as AppServices;

    const app = Fastify();
    registerErrorHandler(app);
    registerMediaRoutes(app, services);
    registerWorkflowRoutes(app, services);
    try {
      const rangeRes = await app.inject({
        method: 'GET',
        url: `/api/v1/media/files/${mp4Key}`,
        headers: { range: 'bytes=0-9' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.headers['content-type']).toBe('video/mp4');
      expect(rangeRes.headers['content-range']).toBe(`bytes 0-9/${mp4Bytes.length}`);
      expect(rangeRes.rawPayload.toString('utf8')).toBe('0123456789');

      const badRes = await app.inject({ method: 'GET', url: '/api/v1/media/files/secrets/master.key' });
      expect(badRes.statusCode).toBe(404);

      const dlRes = await app.inject({
        method: 'GET',
        url: '/api/v1/workflows/wf_1/download',
        headers: { authorization: 'Bearer test-token' },
      });
      expect(dlRes.statusCode).toBe(200);
      expect(String(dlRes.headers['content-disposition'])).toContain(encodeURIComponent('火锅引流成片.mp4'));
      expect(dlRes.rawPayload.equals(mp4Bytes)).toBe(true);

      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/workflows/wf_1',
        headers: { authorization: 'Bearer test-token' },
      });
      expect(delRes.statusCode).toBe(200);
      expect(mem.deletedPrefixes).toEqual(['users/usr_1/outputs/wf_1/']);
      expect(mem.objects.has(mp4Key)).toBe(false);
    } finally {
      await app.close();
    }
  });
});
