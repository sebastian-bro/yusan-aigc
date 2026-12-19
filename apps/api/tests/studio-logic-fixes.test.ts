// Regression tests for multi-segment billing, SSRF-safe URL image import, per-segment keyframes, and frame binding.
import { describe, expect, it } from 'vitest';
import { CreativeAssistService } from '../src/services/creative.service.js';
import type { WorkflowQueuePayload } from '../src/services/queue-contracts.js';
import { createMinimalValidPngBuffer } from './helpers/png.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

function makeSegment(segmentIndex: number, boundAssetId: string | null = null) {
  return {
    segmentIndex, title: `镜头 #${segmentIndex}`, durationSec: 5,
    narration: `第 ${segmentIndex} 段实拍讲解`, visualPrompt: `第 ${segmentIndex} 段实拍镜头`,
    cameraHint: '平稳推进', imagePrompt: `第 ${segmentIndex} 段首帧画面`,
    boundAssetId, selectedImageUrl: null, endImageUrl: null,
  };
}

async function seedVideoChannel(
  app: Awaited<ReturnType<typeof createTestRuntime>>['app'],
  adminHeaders: { authorization: string },
) {
  const res = await app.inject({
    method: 'POST', url: '/api/v1/admin/channels', headers: adminHeaders,
    payload: {
      capability: 'VIDEO', driver: 'mock', name: '视频测试渠道',
      baseUrl: 'https://video.example.com/v1', apiKey: 'demo-video-billing-token',
      modelId: 'video-v3', extraModels: [], weight: 100, maxConcurrency: 5, enabled: true,
      capabilitiesMeta: {
        supportedAspectRatios: ['9:16'], supportedDurations: [5],
        supportsImageToVideo: true, supportsFirstLastFrame: true,
      },
    },
  });
  expect(res.statusCode).toBe(201);
}

describe('Studio multi-segment billing, URL image import, and keyframe binding', () => {
  it('bills exact segment count on multi-segment submit, batch, auto-segmentCount, cancel refund, and fission', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const enqueued: WorkflowQueuePayload[] = [];
    rt.services.queue.enqueueWorkflow = async (payload) => {
      enqueued.push(payload);
      return payload.idempotencyKey;
    };
    try {
      const admin = await setupAdminSession(rt.app);
      await seedVideoChannel(rt.app, admin.headers);
      const merchant = await createAndLoginUser(rt.app, admin.headers, {
        username: 'billingboss', password: 'User123456!', displayName: '计费测试老板', videoQuotaInitial: 30,
      });
      const tplId = (await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' })).json().data.templates[0].id as string;

      const submit3 = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: merchant.headers,
        payload: {
          templateId: tplId, structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          confirmedSegments: [makeSegment(1), makeSegment(2), makeSegment(3)],
          generateKeyframes: true, batchCount: 1, idempotencyKey: 'bill-3seg-001',
        },
      });
      expect(submit3.statusCode).toBe(201);
      const wf3Id = submit3.json().data[0].id as string;
      expect(submit3.json().data[0].videoCostCount).toBe(3);
      expect(enqueued[0]?.jobType).toBe('video_generate');
      if (enqueued[0]?.jobType === 'video_generate') {
        expect(enqueued[0].reservedVideos).toBe(3);
        expect(enqueued[0].generateKeyframes).toBe(true);
      }

      const me3 = (await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers })).json().data;
      expect(me3.videoQuotaRemaining).toBe(27);
      expect(me3.videoQuotaFrozen).toBe(3);

      expect((await rt.app.inject({ method: 'POST', url: `/api/v1/workflows/${wf3Id}/cancel`, headers: merchant.headers })).statusCode).toBe(200);
      const meRefund = (await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers })).json().data;
      expect(meRefund.videoQuotaRemaining).toBe(30);
      expect(meRefund.videoQuotaFrozen).toBe(0);

      const submitBatch = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: merchant.headers,
        payload: {
          templateId: tplId, structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          confirmedSegments: [makeSegment(1), makeSegment(2), makeSegment(3)],
          batchCount: 2, idempotencyKey: 'bill-3x2-001',
        },
      });
      expect(submitBatch.statusCode).toBe(201);
      expect(submitBatch.json().data).toHaveLength(2);
      expect((await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers })).json().data.videoQuotaRemaining).toBe(24);

      const submitAuto4 = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: merchant.headers,
        payload: {
          templateId: tplId, structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16',
          clipDurationSec: 5, segmentCount: 4, idempotencyKey: 'bill-auto4-001',
        },
      });
      expect(submitAuto4.statusCode).toBe(201);
      expect(submitAuto4.json().data[0].visualPlan.segments).toHaveLength(4);
      expect(submitAuto4.json().data[0].videoCostCount).toBe(4);
      expect((await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers })).json().data.videoQuotaRemaining).toBe(20);

      const fission3x2 = await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wf3Id}/fission`, headers: merchant.headers,
        payload: { count: 2, idempotencyKey: 'fis-3x2-001' },
      });
      expect(fission3x2.statusCode).toBe(201);
      expect(fission3x2.json().data).toHaveLength(2);
      expect(fission3x2.json().data[0].videoCostCount).toBe(3);
      expect((await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: merchant.headers })).json().data.videoQuotaRemaining).toBe(14);
      const lastJob = enqueued[enqueued.length - 1];
      expect(lastJob?.jobType).toBe('viral_fission');
      if (lastJob?.jobType === 'viral_fission') {
        expect(lastJob.reservedVideos).toBe(3);
        expect(lastJob.segmentCount).toBe(3);
      }
    } finally {
      await rt.close();
    }
  });

  it('imports validated public image URLs, updates roleTag, removes demo-pack, and blocks SSRF/HTML URLs', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const pngBytes = createMinimalValidPngBuffer();
    const fetchMock: typeof fetch = async (input) => {
      if (String(input).includes('html-trick')) {
        return new Response('<html><body>not an image</body></html>', { status: 200, headers: { 'content-type': 'image/png' } });
      }
      return new Response(new Uint8Array(pngBytes), { status: 200, headers: { 'content-type': 'image/png' } });
    };
    rt.services.creative = new CreativeAssistService(rt.services.channels, rt.services.storage, { fetchImpl: fetchMock });
    try {
      const admin = await setupAdminSession(rt.app);
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'urlimporter', password: 'User123456!', displayName: '链接导入测试',
      });

      expect((await rt.app.inject({ method: 'POST', url: '/api/v1/assets/demo-pack', headers: user.headers, payload: {} })).statusCode).toBe(404);

      const okImport = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/import-urls', headers: user.headers,
        payload: { urls: ['https://93.184.216.34/dish-1.png', 'https://93.184.216.34/dish-2.png'], roleTag: '实拍主菜' },
      });
      expect(okImport.statusCode).toBe(201);
      const imported = okImport.json().data as Array<{ id: string; roleTag: string; publicUrl: string }>;
      expect(imported).toHaveLength(2);
      expect(imported[0]!.roleTag).toBe('实拍主菜');
      expect(imported[0]!.publicUrl).toMatch(/^\/api\/v1\/media\/files\/users\//);

      const patchTag = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/assets/${imported[0]!.id}`, headers: user.headers,
        payload: { roleTag: '门头实景' },
      });
      expect(patchTag.statusCode).toBe(200);
      expect(patchTag.json().data.roleTag).toBe('门头实景');

      const ssrfRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/import-urls', headers: user.headers,
        payload: { urls: ['http://127.0.0.1:3000/internal.png'] },
      });
      expect(ssrfRes.statusCode).toBe(400);

      const htmlRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/assets/import-urls', headers: user.headers,
        payload: { urls: ['https://93.184.216.34/html-trick.png'] },
      });
      expect(htmlRes.statusCode).toBe(400);
    } finally {
      await rt.close();
    }
  });

  it('supports SAVE_DRAFT verbatim copy, per-segment reference keyframe generation, and FIRST/LAST frame binding', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const capturedCalls: Array<{ prompt: string; primary?: string; refs?: readonly string[] }> = [];
    rt.services.creative.generateKeyframeImage = async (_uid, prompt, _ratio, primary, refs) => {
      capturedCalls.push({ prompt, primary, refs });
      return `/api/v1/media/files/users/u1/outputs/wf/gen-${capturedCalls.length}.png`;
    };
    try {
      const admin = await setupAdminSession(rt.app);
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'keyframeboss', password: 'User123456!', displayName: '首帧测试老板',
      });
      const tplId = (await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' })).json().data.templates[0].id as string;

      const png1 = Buffer.concat([createMinimalValidPngBuffer(), Buffer.from('A')]);
      const png2 = Buffer.concat([createMinimalValidPngBuffer(), Buffer.from('B')]);
      const up1 = await rt.services.storage.uploadValidatedAsset(user.user.id, 'shot1.png', png1);
      const up2 = await rt.services.storage.uploadValidatedAsset(user.user.id, 'shot2.png', png2);
      const a1 = await rt.services.prisma.mediaAsset.create({
        data: {
          userId: user.user.id, kind: 'IMAGE', fileName: up1.safeFileName, storageKey: up1.storageKey,
          publicUrl: up1.publicUrl, mimeType: up1.mimeType, sizeBytes: up1.sizeBytes, roleTag: '图1',
        },
      });
      const a2 = await rt.services.prisma.mediaAsset.create({
        data: {
          userId: user.user.id, kind: 'IMAGE', fileName: up2.safeFileName, storageKey: up2.storageKey,
          publicUrl: up2.publicUrl, mimeType: up2.mimeType, sizeBytes: up2.sizeBytes, roleTag: '图2',
        },
      });

      const draftCopy = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/copy', headers: user.headers,
        payload: { templateId: tplId, userIdea: '手写原稿文案绝对不能被覆盖', sourceAssetIds: [a1.id, a2.id], mode: 'SAVE_DRAFT' },
      });
      expect(draftCopy.statusCode).toBe(201);
      expect(draftCopy.json().data.copyText).toBe('手写原稿文案绝对不能被覆盖');
      const wfId = draftCopy.json().data.id as string;

      const imgRes = await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfId}/images`, headers: user.headers,
        payload: {
          aspectRatio: '9:16', countPerSegment: 1, sourceAssetIds: [a1.id, a2.id],
          segments: [makeSegment(1, a1.id), makeSegment(2, a2.id)],
        },
      });
      expect(imgRes.statusCode).toBe(200);
      expect(capturedCalls).toHaveLength(2);
      expect(capturedCalls[0]!.primary).toBe(`data:image/png;base64,${png1.toString('base64')}`);
      expect(capturedCalls[1]!.primary).toBe(`data:image/png;base64,${png2.toString('base64')}`);

      const bindFirst = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfId}/images/bind`, headers: user.headers,
        payload: { segmentIndex: 1, imageUrl: a1.publicUrl, role: 'FIRST_FRAME', boundAssetId: a1.id },
      });
      expect(bindFirst.statusCode).toBe(200);
      expect(bindFirst.json().data.visualPlan.segments[0].selectedImageUrl).toBe(a1.publicUrl);
      expect(bindFirst.json().data.coverUrl).toBe(a1.publicUrl);

      const bindLast = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfId}/images/bind`, headers: user.headers,
        payload: { segmentIndex: 1, imageUrl: a2.publicUrl, role: 'LAST_FRAME' },
      });
      expect(bindLast.statusCode).toBe(200);
      expect(bindLast.json().data.visualPlan.segments[0].endImageUrl).toBe(a2.publicUrl);
    } finally {
      await rt.close();
    }
  });
});
