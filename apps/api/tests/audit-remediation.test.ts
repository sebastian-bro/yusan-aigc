// Regression tests for Wave 2 audit fixes across workflows, channels, and voice cloning.
import { Readable } from 'node:stream';
import type { PrismaClient } from '@prisma/client';
import { encryptApiKey, type AiHubRouter } from '@yusan/ai-hub';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AppServices } from '../src/app-context.js';
import { buildPlayableDemoWavBuffer } from '../src/lib/wav-util.js';
import { registerErrorHandler } from '../src/plugins/error-handler.js';
import { registerWorkflowRoutes } from '../src/routes/workflow.routes.js';
import { ChannelService } from '../src/services/channel.service.js';
import type { StoragePort } from '../src/services/storage.service.js';
import { VoiceService } from '../src/services/voice.service.js';
import {
  createAndLoginUser,
  createTestRuntime,
  setupAdminSession,
} from './helpers/real-runtime.js';

describe('Wave 2 Audit Remediation Regression Suite', () => {
  it('blocks deleting active QUEUED workflows and refuses to overwrite COMPLETED workflows on submit in real runtime', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/channels', headers: admin.headers,
        payload: {
          capability: 'VIDEO', driver: 'mock', name: '主力视频渠道',
          baseUrl: 'https://video.example.com/v1', apiKey: 'demo-video-token-0001',
          modelId: 'video-v3', extraModels: [], capabilitiesMeta: { supportedAspectRatios: ['9:16'], supportedDurations: [5], supportsImageToVideo: true, supportsFirstLastFrame: false },
          weight: 100, maxConcurrency: 5, enabled: true,
        },
      });
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'laozhao', password: 'User123456!', displayName: '老灶老板', videoQuotaInitial: 30,
      });
      const catalog = await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      const tplId = catalog.json().data.templates[0].id as string;

      await rt.services.prisma.workflow.create({
        data: {
          id: 'wf_completed_existing', userId: user.user.id, templateId: tplId, title: '已完成历史成片',
          status: 'COMPLETED', structureMode: 'SINGLE_CLIP', aspectRatio: '9:16',
          clipDurationSec: 5, targetDurationSec: 5, progress: 100, idempotencyKey: 'done-hist-001',
        },
      });

      const submitRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: user.headers,
        payload: {
          workflowId: 'wf_completed_existing', templateId: tplId,
          structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5,
          idempotencyKey: 'no-overwrite-completed-001',
        },
      });
      expect(submitRes.statusCode).toBe(201);
      const createdId = submitRes.json().data[0].id as string;
      expect(createdId).not.toBe('wf_completed_existing');

      const origDetail = await rt.app.inject({ method: 'GET', url: '/api/v1/workflows/wf_completed_existing', headers: user.headers });
      expect(origDetail.json().data.status).toBe('COMPLETED');

      const blockedDel = await rt.app.inject({ method: 'DELETE', url: `/api/v1/workflows/${createdId}`, headers: user.headers });
      expect(blockedDel.statusCode).toBe(409);
      expect(blockedDel.json().error.code).toBe('WORKFLOW_INVALID_STATE');

      const cancelRes = await rt.app.inject({ method: 'POST', url: `/api/v1/workflows/${createdId}/cancel`, headers: user.headers });
      expect(cancelRes.statusCode).toBe(200);
      expect((await rt.app.inject({ method: 'DELETE', url: `/api/v1/workflows/${createdId}`, headers: user.headers })).statusCode).toBe(200);
    } finally {
      await rt.close();
    }
  });

  it('enforces atomic FOR UPDATE cancel (1-video refine refund + SSE publish), refine guard, active delete block, and fission DB-failure refund', async () => {
    const published: Array<{ ch: string; payload: string }> = [];
    const ledgerKeys: string[] = [];
    const refundedCalls: Array<{ idempotencyKey: string; count: number }> = [];
    let userFrozen = 3;
    let userRemaining = 10;
    let createCalls = 0;

    const lockedWf = {
      id: 'wf_ref', status: 'PROCESSING', idempotencyKey: 'refine:rk-1',
      videoCostCount: 3, refundedCount: 0, title: '精修作品',
    };
    const tx = {
      $executeRaw: async () => 1,
      $queryRaw: async () => [lockedWf],
      quotaLedger: {
        findFirst: async () => null,
        create: async ({ data }: { data: { idempotencyKey: string } }) => {
          ledgerKeys.push(data.idempotencyKey);
          return data;
        },
      },
      user: {
        findUnique: async () => ({ id: 'u1', videoQuotaFrozen: userFrozen, videoQuotaRemaining: userRemaining, videoQuotaUnlimited: false }),
        update: async ({ data }: { data: { videoQuotaFrozen: number; videoQuotaRemaining: number } }) => {
          userFrozen = data.videoQuotaFrozen;
          userRemaining = data.videoQuotaRemaining;
          return data;
        },
      },
      workflow: {
        findFirst: async () => ({ id: 'wf_ref', status: 'PROCESSING' }),
        deleteMany: async () => ({ count: 0 }),
        update: async ({ data }: { data: { status: string; refundedCount: number } }) => ({
          id: 'wf_ref', userId: 'u1', title: '精修作品', status: data.status, structureMode: 'SINGLE_CLIP',
          aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5, progress: 25,
          coverUrl: null, finalVideoUrl: null, videoCostCount: 3, refundedCount: data.refundedCount,
          parentWorkflowId: null, unseen: true, starred: false, templateId: null, copyText: null, copyHook: null,
          businessName: null, productHighlights: null, promoHook: null, selectedMenuItemIds: [], sourceAssetIds: [],
          voiceProfileId: null, subtitleConfig: null, vlmTags: null, visualPlan: null, generatedImages: [],
          trafficPack: null, shots: [], jobs: [], errorCode: null, errorMsg: null,
          createdAt: new Date(), updatedAt: new Date(),
        }),
      },
    };
    const services = {
      auth: { verifyAccessToken: async () => ({ user: { id: 'u1', role: 'USER', username: 'u', status: 'ACTIVE' } }) },
      redis: { publish: async (ch: string, payload: string) => { published.push({ ch, payload }); return 1; } },
      quota: {
        reserveVideos: async () => ({}),
        refundVideos: async (input: { idempotencyKey: string; count: number }) => {
          refundedCalls.push({ idempotencyKey: input.idempotencyKey, count: input.count });
          return {};
        },
      },
      queue: { enqueueWorkflow: async () => 'job-1' },
      storage: { deletePrefix: async () => 0 },
      prisma: {
        $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
        workflow: {
          findFirst: async ({ where }: { where: { id: string } }) => ({
            id: where.id, userId: 'u1', title: '源作品', status: where.id === 'wf_proc' ? 'PROCESSING' : 'COMPLETED',
            structureMode: 'SINGLE_CLIP', aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5,
            templateId: null, copyText: '文案', copyHook: null, voiceProfileId: null, subtitleConfig: null,
            businessName: null, productHighlights: null, promoHook: null, sourceAssetIds: [], selectedMenuItemIds: [],
            visualPlan: null, shots: [], jobs: [], videoCostCount: 1,
          }),
          create: async () => {
            createCalls += 1;
            if (createCalls === 2) throw new Error('DB_WRITE_FAIL');
            return {
              id: `wf_c${createCalls}`, userId: 'u1', title: '裂变', status: 'QUEUED', structureMode: 'SINGLE_CLIP',
              aspectRatio: '9:16', clipDurationSec: 5, targetDurationSec: 5, progress: 0, coverUrl: null,
              finalVideoUrl: null, videoCostCount: 1, refundedCount: 0, parentWorkflowId: 'wf_src',
              unseen: true, starred: false, createdAt: new Date(), updatedAt: new Date(),
            };
          },
        },
      },
    } as unknown as AppServices;

    const app = Fastify();
    registerErrorHandler(app);
    registerWorkflowRoutes(app, services);
    try {
      const headers = { authorization: 'Bearer tok' };
      const delActive = await app.inject({ method: 'DELETE', url: '/api/v1/workflows/wf_ref', headers });
      expect(delActive.statusCode).toBe(409);

      const refineActive = await app.inject({
        method: 'POST', url: '/api/v1/workflows/wf_proc/shots/1/refine', headers,
        payload: { boxes: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }], idempotencyKey: 'ref-bad-state-1' },
      });
      expect(refineActive.statusCode).toBe(409);

      const cancelRes = await app.inject({ method: 'POST', url: '/api/v1/workflows/wf_ref/cancel', headers });
      expect(cancelRes.statusCode).toBe(200);
      expect(userFrozen).toBe(2);
      expect(userRemaining).toBe(11);
      expect(ledgerKeys).toEqual(['cancel:refine:rk-1']);
      expect(published[0]?.ch).toBe('wf:wf_ref');
      expect(JSON.parse(published[0]!.payload).status).toBe('CANCELLED');

      const fissionFail = await app.inject({
        method: 'POST', url: '/api/v1/workflows/wf_src/fission', headers,
        payload: { count: 3, idempotencyKey: 'fis-fail-001' },
      });
      expect(fissionFail.statusCode).toBe(500);
      expect(refundedCalls).toEqual([{ idempotencyKey: 'refund:fission:fis-fail-001:uncreated', count: 2 }]);
    } finally {
      await app.close();
    }
  });

  it('forwards extraHeaders & skips corrupted channels in ChannelService, and handles VoiceService rollback + WAV preview S3 persist', async () => {
    const masterKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const goodEnc = encryptApiKey('demo-valid-channel-token-1234', masterKey);
    const channelPrisma = {
      aiChannel: {
        findMany: async () => [
          {
            id: 'ch_bad', name: 'Bad', capability: 'AUDIO', driver: 'tts-compat', baseUrl: 'https://a.example',
            apiKeyEncrypted: 'corrupted-ciphertext', apiKeyMask: '****', modelId: 'm1', extraModels: [],
            capabilitiesMeta: {}, extraHeaders: null, weight: 100, maxConcurrency: 5, enabled: true,
          },
          {
            id: 'ch_good', name: 'Good', capability: 'AUDIO', driver: 'tts-compat', baseUrl: 'https://b.example',
            apiKeyEncrypted: goodEnc, apiKeyMask: 'demo****1234', modelId: 'speech-02', extraModels: [],
            capabilitiesMeta: { protocol: 'minimax' }, extraHeaders: { 'X-Group-Id': 'grp-99' },
            weight: 90, maxConcurrency: 5, enabled: true,
          },
        ],
      },
    } as unknown as PrismaClient;

    const chanSvc = new ChannelService(channelPrisma, masterKey);
    const active = await chanSvc.getActiveHubChannels('AUDIO');
    expect(active).toHaveLength(1);
    expect(active[0]!.id).toBe('ch_good');
    expect(active[0]!.timeoutMs).toBe(60000);
    expect((active[0]!.extraConfig as { headers?: Record<string, string> }).headers).toEqual({ 'X-Group-Id': 'grp-99' });

    const deletedKeys: string[] = [];
    const deletedAssets: string[] = [];
    const uploadedNames: string[] = [];
    const wavBuf = buildPlayableDemoWavBuffer(1, 350);
    const voiceStorage: StoragePort = {
      async uploadValidatedAsset(userId, fileName, buffer) {
        uploadedNames.push(fileName);
        const key = `users/${userId}/assets/${uploadedNames.length}-${fileName}`;
        return { kind: 'AUDIO', storageKey: key, publicUrl: `/api/v1/media/files/${key}`, mimeType: 'audio/wav', sizeBytes: buffer.length, safeFileName: fileName };
      },
      async uploadValidatedLogo() { throw new Error('unused'); },
      async headObject() { return { contentLength: wavBuf.length, contentType: 'audio/wav' }; },
      async getObjectStream() { return { stream: Readable.from(wavBuf), contentLength: wavBuf.length, contentType: 'audio/wav' }; },
      async getObjectBuffer() { return wavBuf; },
      async getObjectWithMeta() { return { buffer: wavBuf, contentType: 'audio/wav' }; },
      async deleteKey(k) { deletedKeys.push(k); },
      async deletePrefix() { return 0; },
    };
    const voicePrisma = {
      mediaAsset: {
        create: async () => ({ id: 'ast_tmp_1' }),
        delete: async ({ where }: { where: { id: string } }) => { deletedAssets.push(where.id); },
      },
      userVoiceProfile: {
        create: async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'vp_1', ...data, createdAt: new Date(), updatedAt: new Date(),
        }),
      },
    } as unknown as PrismaClient;

    const failVoiceSvc = new VoiceService(voicePrisma, voiceStorage, {
      cloneVoice: async () => { throw new Error('upstream boom'); },
    } as unknown as AiHubRouter);
    await expect(
      failVoiceSvc.cloneFromUploadedBuffer('u1', { name: '失败回滚', fileName: 'sample.wav', buffer: wavBuf }),
    ).rejects.toMatchObject({ code: 'VOICE_CLONE_FAILED' });
    expect(deletedKeys).toHaveLength(1);
    expect(deletedAssets).toEqual(['ast_tmp_1']);

    const okVoiceSvc = new VoiceService(
      voicePrisma,
      voiceStorage,
      {
        cloneVoice: async () => ({
          channelId: 'ch_good', driver: 'tts-compat',
          data: { providerVoiceId: 'mm_voice_1', previewAudioUrl: 'https://93.184.216.34/preview.bin' },
        }),
      } as unknown as AiHubRouter,
      { fetchImpl: async () => new Response(new Uint8Array(wavBuf), { status: 200, headers: { 'content-type': 'audio/mpeg' } }) },
    );
    const created = await okVoiceSvc.cloneFromUploadedBuffer('u1', { name: '外链转存', fileName: 'sample.wav', buffer: wavBuf });
    expect(created.previewAudioUrl).toMatch(/^\/api\/v1\/media\/files\/users\/u1\/assets\/.*voice-preview\.wav$/);
    expect(created.previewAudioUrl).not.toContain('93.184.216.34');
  });
});
