// Regression tests for P0/P1/P2 audit fixes: SINGLE_CLIP clamp, IDOR guards, billing parity, and atomic batches.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveExternalReferenceImageUrl } from '../src/lib/storage-url.js';
import { LocalDiskMediaPersister } from '../src/standalone/local-media-persister.js';
import { LocalDiskStorageService } from '../src/standalone/local-storage.js';
import type { WorkflowQueuePayload } from '../src/services/queue-contracts.js';
import { createMinimalValidPngBuffer } from './helpers/png.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

function makeSeg(idx: number, overrides: Record<string, unknown> = {}) {
  return {
    segmentIndex: idx, title: `镜 #${idx}`, durationSec: 5,
    narration: `讲解 ${idx}`, visualPrompt: `画面 ${idx}`, cameraHint: '推进',
    imagePrompt: `首帧 ${idx}`, boundAssetId: null, selectedImageUrl: null, endImageUrl: null,
    ...overrides,
  };
}

async function createAsset(rt: Awaited<ReturnType<typeof createTestRuntime>>, userId: string, name: string) {
  const up = await rt.services.storage.uploadValidatedAsset(userId, name, createMinimalValidPngBuffer());
  return rt.services.prisma.mediaAsset.create({
    data: {
      userId, kind: 'IMAGE', fileName: up.safeFileName, storageKey: up.storageKey,
      publicUrl: up.publicUrl, mimeType: up.mimeType, sizeBytes: up.sizeBytes, roleTag: '实拍',
    },
  });
}

async function addVideoChannel(rt: Awaited<ReturnType<typeof createTestRuntime>>, adminHeaders: { authorization: string }) {
  const res = await rt.app.inject({
    method: 'POST', url: '/api/v1/admin/channels', headers: adminHeaders,
    payload: {
      capability: 'VIDEO', driver: 'mock', name: '视频通道',
      baseUrl: 'https://video.example.com/v1', apiKey: 'demo-audit-video-token',
      modelId: 'vid-v1', extraModels: [], weight: 100, maxConcurrency: 5, enabled: true,
      capabilitiesMeta: { supportedAspectRatios: ['9:16'], supportedDurations: [5], supportsImageToVideo: true, supportsFirstLastFrame: true },
    },
  });
  expect(res.statusCode).toBe(201);
}

describe('Phase 2 audit remediation regression tests', () => {
  it('enforces SINGLE_CLIP clamp, empty-copy multi-image parity, clear-frame preservation, and atomic batch pre-reserve', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const queued: WorkflowQueuePayload[] = [];
    rt.services.queue.enqueueWorkflow = async (p) => { queued.push(p); return p.idempotencyKey; };
    try {
      const admin = await setupAdminSession(rt.app);
      await addVideoChannel(rt, admin.headers);
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'clampboss', password: 'User123456!', displayName: '扣次校验', videoQuotaInitial: 10,
      });
      const tplId = (await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' })).json().data.templates[0].id as string;
      const a1 = await createAsset(rt, user.user.id, 'p1.png');
      const a2 = await createAsset(rt, user.user.id, 'p2.png');
      const a3 = await createAsset(rt, user.user.id, 'p3.png');

      const singleClamp = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: user.headers,
        payload: {
          templateId: tplId, structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          confirmedSegments: [makeSeg(1, { selectedImageUrl: null }), makeSeg(2), makeSeg(3)],
          selectedSegmentImageUrls: { '1': a1.publicUrl },
          idempotencyKey: 'clamp-single-1',
        },
      });
      expect(singleClamp.statusCode).toBe(201);
      expect(singleClamp.json().data[0].videoCostCount).toBe(1);
      expect(singleClamp.json().data[0].visualPlan.segments).toHaveLength(1);
      expect(singleClamp.json().data[0].visualPlan.segments[0].selectedImageUrl).toBeNull();
      const firstJob = queued[0];
      expect(firstJob?.jobType === 'video_generate' && firstJob.confirmedSegments?.length).toBe(1);

      const emptyCopy3 = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: user.headers,
        payload: {
          templateId: tplId, structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          sourceAssetIds: [a1.id, a2.id, a3.id],
          businessName: '老灶火锅旗舰店', productHighlights: '现炒牛油底料与鲜切毛肚', promoHook: '限量团购',
          idempotencyKey: 'empty-copy-3imgs',
        },
      });
      expect(emptyCopy3.statusCode).toBe(201);
      expect(emptyCopy3.json().data[0].visualPlan.segments).toHaveLength(3);
      expect(emptyCopy3.json().data[0].videoCostCount).toBe(3);

      const remainingAfter4 = (await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: user.headers })).json().data.videoQuotaRemaining;
      expect(remainingAfter4).toBe(6);

      const overBatch = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: user.headers,
        payload: {
          templateId: tplId, structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          confirmedSegments: [makeSeg(1), makeSeg(2), makeSeg(3)], batchCount: 3, idempotencyKey: 'atomic-batch-fail',
        },
      });
      expect(overBatch.statusCode).toBe(402);
      const afterFail = (await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: user.headers })).json().data;
      expect(afterFail.videoQuotaRemaining).toBe(6);
      expect(afterFail.videoQuotaFrozen).toBe(4);
      expect(await rt.services.prisma.workflow.count({ where: { userId: user.user.id } })).toBe(2);
    } finally {
      await rt.close();
    }
  });

  it('blocks cross-user storage URL IDOR, raw external URLs, foreign boundAssetId, non-draft Step 3 edits, and no-channel fission', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      const userA = await createAndLoginUser(rt.app, admin.headers, {
        username: 'ownera', password: 'User123456!', displayName: '用户A', videoQuotaInitial: 10,
      });
      const userB = await createAndLoginUser(rt.app, admin.headers, {
        username: 'ownerb', password: 'User123456!', displayName: '用户B', videoQuotaInitial: 10,
      });
      const tplId = (await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' })).json().data.templates[0].id as string;
      const assetA = await createAsset(rt, userA.user.id, 'secret-a.png');
      const assetB = await createAsset(rt, userB.user.id, 'own-b.png');

      const draftB = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/copy', headers: userB.headers,
        payload: { templateId: tplId, userIdea: '用户B草稿', sourceAssetIds: [assetB.id], mode: 'SAVE_DRAFT' },
      });
      const wfB = draftB.json().data.id as string;

      expect((await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfB}/images/bind`, headers: userB.headers,
        payload: { segmentIndex: 1, imageUrl: assetA.publicUrl, role: 'FIRST_FRAME' },
      })).statusCode).toBe(403);

      expect((await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfB}/images/bind`, headers: userB.headers,
        payload: { segmentIndex: 1, imageUrl: 'https://evil.example/a.png', role: 'FIRST_FRAME' },
      })).statusCode).toBe(403);

      expect((await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfB}/images/bind`, headers: userB.headers,
        payload: { segmentIndex: 1, imageUrl: assetB.publicUrl, role: 'FIRST_FRAME', boundAssetId: assetA.id },
      })).statusCode).toBe(403);

      expect((await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfB}/visual-plan`, headers: userB.headers,
        payload: {
          copyText: '润色分镜', structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          polishExistingSegments: [makeSeg(1, { selectedImageUrl: assetA.publicUrl })],
        },
      })).statusCode).toBe(403);

      expect((await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfB}/visual-plan`, headers: userB.headers,
        payload: {
          copyText: '润色分镜', structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          polishExistingSegments: [makeSeg(1, { referenceImageUrls: ['https://evil.example/x.png'] })],
        },
      })).statusCode).toBe(403);

      const bindSeg2 = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfB}/images/bind`, headers: userB.headers,
        payload: {
          segmentIndex: 2, imageUrl: assetB.publicUrl, role: 'LAST_FRAME',
          segments: [makeSeg(1, { boundAssetId: assetB.id }), makeSeg(2, { boundAssetId: assetB.id })],
        },
      });
      expect(bindSeg2.statusCode).toBe(200);
      expect(bindSeg2.json().data.structureMode).toBe('MULTI_SEGMENT');
      expect(bindSeg2.json().data.visualPlan.segments[1].endImageUrl).toBe(assetB.publicUrl);

      const noChanFis = await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfB}/fission`, headers: userB.headers,
        payload: { count: 2, idempotencyKey: 'no-chan-fis-1' },
      });
      expect(noChanFis.statusCode).toBe(503);
      expect(noChanFis.json().error.code).toBe('CHANNEL_UNAVAILABLE');
      expect((await rt.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: userB.headers })).json().data.videoQuotaRemaining).toBe(10);

      await addVideoChannel(rt, admin.headers);
      expect((await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: userB.headers,
        payload: {
          templateId: tplId, structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          selectedSegmentImageUrls: { '1': assetA.publicUrl }, idempotencyKey: 'idor-vid-1',
        },
      })).statusCode).toBe(403);

      await rt.services.prisma.workflow.update({ where: { id: wfB }, data: { status: 'QUEUED' } });
      expect((await rt.app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wfB}/images/bind`, headers: userB.headers,
        payload: { segmentIndex: 1, imageUrl: assetB.publicUrl, role: 'FIRST_FRAME' },
      })).statusCode).toBe(409);
      expect((await rt.app.inject({
        method: 'POST', url: `/api/v1/workflows/${wfB}/images`, headers: userB.headers,
        payload: { aspectRatio: '9:16', countPerSegment: 1 },
      })).statusCode).toBe(409);
    } finally {
      await rt.close();
    }
  });

  it('blocks cross-user storage reads in LocalDiskMediaPersister when expectedUserId mismatches', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-persister-idor-'));
    try {
      const storage = new LocalDiskStorageService(tmpDir);
      const uploaded = await storage.uploadValidatedAsset('userA', 'pic.png', createMinimalValidPngBuffer());
      const persister = new LocalDiskMediaPersister(storage);
      await expect(persister.readBuffer(uploaded.publicUrl, undefined, 'userB')).rejects.toThrow(/Cross-user/);
      await expect(
        resolveExternalReferenceImageUrl(storage, uploaded.publicUrl, undefined, 'userB'),
      ).rejects.toThrow(/仅支持使用当前账号/);
      await expect(
        resolveExternalReferenceImageUrl(storage, 'https://evil.example/a.png', undefined, 'userB'),
      ).rejects.toThrow(/仅支持使用当前账号/);
      const ok = await persister.readBuffer(uploaded.publicUrl, undefined, 'userA');
      expect(ok?.buffer.length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
