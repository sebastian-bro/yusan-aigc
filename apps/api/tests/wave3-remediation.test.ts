// Wave 3B regression tests: full buildApp sandboxed media CSP, fission partial enqueue refund, and refine race guard.
import { Readable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { AppServices } from '../src/app-context.js';
import { registerErrorHandler } from '../src/plugins/error-handler.js';
import { registerWorkflowRoutes } from '../src/routes/workflow.routes.js';
import { loadApiEnv } from '../src/services/env.js';

describe('Wave 3B Audit Follow-up Regressions', () => {
  it('preserves sandboxed default-src none CSP on /api/v1/media/files/* through full buildApp onSend hooks', async () => {
    const objects = new Map<string, { buffer: Buffer; contentType: string }>([
      ['users/u1/outputs/wf1/evil.html', { buffer: Buffer.from('<script>alert(1)</script>'), contentType: 'text/html' }],
      ['users/u1/outputs/wf1/clip.mp4', { buffer: Buffer.from('00000018ftypmp42'), contentType: 'video/mp4' }],
    ]);
    const services = {
      env: loadApiEnv({ LOG_LEVEL: 'silent' }),
      storage: {
        headObject: async (k: string) => {
          const item = objects.get(k);
          if (!item) throw new Error('missing');
          return { contentLength: item.buffer.length, contentType: item.contentType };
        },
        getObjectStream: async (k: string) => {
          const item = objects.get(k);
          if (!item) throw new Error('missing');
          return { stream: Readable.from(item.buffer), contentLength: item.buffer.length, contentType: item.contentType };
        },
      },
    } as unknown as AppServices;

    const app = await buildApp(services);
    try {
      const evilRes = await app.inject({ method: 'GET', url: '/api/v1/media/files/users/u1/outputs/wf1/evil.html' });
      expect(evilRes.statusCode).toBe(200);
      expect(evilRes.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      expect(evilRes.headers['x-content-type-options']).toBe('nosniff');
      expect(evilRes.headers['content-type']).toBe('application/octet-stream');
      expect(evilRes.headers['content-disposition']).toBe('attachment');

      const mp4Res = await app.inject({ method: 'GET', url: '/api/v1/media/files/users/u1/outputs/wf1/clip.mp4' });
      expect(mp4Res.statusCode).toBe(200);
      expect(mp4Res.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
      expect(mp4Res.headers['content-type']).toBe('video/mp4');
    } finally {
      await app.close();
    }
  });

  it('marks failed fission variant FAILED with exact refund keys, blocks cancel double-refund, and guards concurrent refine race', async () => {
    const refunded: Array<{ idempotencyKey: string; count: number }> = [];
    const createdChildren = new Map<string, { id: string; status: string; idempotencyKey: string; videoCostCount: number; refundedCount: number; title: string }>();
    let enqueueAttempt = 0;
    let jobCreateCalls = 0;

    const tx = {
      generationJob: {
        create: async () => { jobCreateCalls += 1; return { id: 'j1' }; },
      },
      workflow: {
        findFirst: async ({ where }: { where: { id: string } }) => createdChildren.get(where.id) ?? null,
        updateMany: async () => ({ count: 0 }),
      },
    };
    const services = {
      auth: { verifyAccessToken: async () => ({ user: { id: 'u1', role: 'USER', username: 'u', status: 'ACTIVE' } }) },
      redis: { publish: async () => 1 },
      quota: {
        reserveVideos: async () => ({}),
        refundVideos: async (input: { idempotencyKey: string; count: number }) => {
          refunded.push({ idempotencyKey: input.idempotencyKey, count: input.count });
          return {};
        },
      },
      queue: {
        enqueueWorkflow: async () => {
          enqueueAttempt += 1;
          if (enqueueAttempt === 2) throw new Error('REDIS_DOWN');
          return `job-${enqueueAttempt}`;
        },
      },
      prisma: {
        $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
        generationJob: {
          create: async () => { jobCreateCalls += 1; return { id: 'j1' }; },
        },
        workflow: {
          findFirst: async ({ where }: { where: { id: string } }) => ({
            id: where.id, userId: 'u1', title: '源作品', status: 'COMPLETED',
            structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5,
            templateId: null, copyText: '文案', copyHook: null, voiceProfileId: null, subtitleConfig: null,
            businessName: null, productHighlights: null, promoHook: null, sourceAssetIds: [], selectedMenuItemIds: [],
            visualPlan: {
              structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5, totalDurationSec: 5,
              summary: 's', segments: [{
                segmentIndex: 1, title: '段1', durationSec: 5, narration: '口播',
                visualPrompt: '画面', cameraHint: '运镜', imagePrompt: '首帧',
              }],
            },
            shots: [], jobs: [], videoCostCount: 1,
          }),
          create: async ({ data }: { data: { idempotencyKey: string; title: string } }) => {
            const id = `wf_child_${createdChildren.size + 1}`;
            createdChildren.set(id, {
              id, status: 'QUEUED', idempotencyKey: data.idempotencyKey,
              videoCostCount: 1, refundedCount: 0, title: data.title,
            });
            return {
              id, userId: 'u1', title: data.title, status: 'QUEUED', structureMode: 'SINGLE_CLIP',
              aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5, progress: 0, coverUrl: null,
              finalVideoUrl: null, videoCostCount: 1, refundedCount: 0, parentWorkflowId: 'wf_src',
              unseen: true, starred: false, createdAt: new Date(), updatedAt: new Date(),
            };
          },
          update: async ({ where, data }: { where: { id: string }; data: { status?: string; refundedCount?: { increment: number } } }) => {
            const row = createdChildren.get(where.id);
            if (row) {
              if (data.status) row.status = data.status;
              if (data.refundedCount?.increment) row.refundedCount += data.refundedCount.increment;
            }
            return row;
          },
          updateMany: async () => ({ count: 0 }),
        },
      },
    } as unknown as AppServices;

    const app = Fastify();
    registerErrorHandler(app);
    registerWorkflowRoutes(app, services);
    try {
      const headers = { authorization: 'Bearer tok' };
      const fissionRes = await app.inject({
        method: 'POST', url: '/api/v1/workflows/wf_src/fission', headers,
        payload: { count: 3, idempotencyKey: 'fis-enq-001' },
      });
      expect(fissionRes.statusCode).toBe(500);
      expect(createdChildren.get('wf_child_1')?.status).toBe('QUEUED');
      expect(createdChildren.get('wf_child_2')?.status).toBe('FAILED');
      expect(createdChildren.get('wf_child_2')?.refundedCount).toBe(1);
      expect(refunded).toEqual([
        { idempotencyKey: 'refund:fis-enq-001:v2', count: 1 },
        { idempotencyKey: 'refund:fission:fis-enq-001:uncreated', count: 1 },
      ]);

      const cancelChild2 = await app.inject({ method: 'POST', url: '/api/v1/workflows/wf_child_2/cancel', headers });
      expect(cancelChild2.statusCode).toBe(409);
      expect(cancelChild2.json().error.code).toBe('WORKFLOW_INVALID_STATE');

      const dupRefine = await app.inject({
        method: 'POST', url: '/api/v1/workflows/wf_done/shots/1/refine', headers,
        payload: { boxes: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }], idempotencyKey: 'dup-click-001' },
      });
      expect(dupRefine.statusCode).toBe(409);
      expect(dupRefine.json().error.code).toBe('WORKFLOW_INVALID_STATE');
      expect(jobCreateCalls).toBe(0);
      expect(refunded[2]).toEqual({ idempotencyKey: 'refund:refine:dup-click-001', count: 1 });
    } finally {
      await app.close();
    }
  });
});
