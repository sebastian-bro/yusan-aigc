// Offline E2E Fastify inject tests for Copy-First pipeline, dynamic videoCapabilities, and HTTP 206 MP4.
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { buildSandboxApp } from '../src/sandbox/server.js';

async function loginAs(
  app: Awaited<ReturnType<typeof buildSandboxApp>>,
  username: string,
  password: string,
): Promise<{ token: string; user: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json() as { ok: true; data: { accessToken: string; user: Record<string, unknown> } };
  return { token: body.data.accessToken, user: body.data.user };
}

function buildMultipartPng(fieldName: string, fileName: string, buf: Buffer) {
  const boundary = '----YusanTestBoundary7MA4YWxkTrZu0gW';
  const head = Buffer.from(
    [
      `--${boundary}`,
      `Content-Disposition: form-data; name="${fieldName}"; filename="${fileName}"`,
      'Content-Type: image/png',
      '',
      '',
    ].join('\r\n'),
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    payload: Buffer.concat([head, buf, tail]),
  };
}

describe('Copy-First + Dynamic VisualPlan + Images + Video Sandbox E2E', () => {
  it('runs Copy -> SaveCopy -> VisualPlan (SINGLE & MULTI) -> Images -> Box-Refine -> Video -> Cancel-Refund', async () => {
    const app = await buildSandboxApp();
    try {
      const catalog = await app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      expect(catalog.statusCode).toBe(200);
      const catData = catalog.json().data as {
        templates: { id: string; slug: string; category: string; styleGuideSummary: string }[];
        videoCapabilities: { aspectRatios: string[]; durations: number[]; activeModels: unknown[] };
      };
      expect(catData.templates).toHaveLength(32);
      expect(new Set(catData.templates.map((t) => t.category)).size).toBe(10);
      expect(catData.templates[0]!.styleGuideSummary.length).toBeGreaterThan(5);
      expect(catData.videoCapabilities.activeModels).toHaveLength(2);
      expect(catData.videoCapabilities.durations).toEqual([5, 8, 10]);

      const user = await loginAs(app, 'laozhao', 'User123456!');
      const auth = { authorization: `Bearer ${user.token}` };

      const packRes = await app.inject({
        method: 'POST', url: '/api/v1/assets/demo-pack', headers: auth,
        payload: { templateSlug: 'short-drama-restaurant' },
      });
      expect(packRes.statusCode).toBe(201);
      const demoAssets = packRes.json().data as { id: string; publicUrl: string }[];

      const copyRes = await app.inject({
        method: 'POST', url: '/api/v1/workflows/copy', headers: auth,
        payload: {
          templateId: catData.templates[0]!.id,
          businessName: '老灶记忆重庆火锅',
          productHighlights: '现炒老牛油、鲜切吊龙',
          promoHook: '9.9元抢锅底',
          sourceAssetIds: demoAssets.map((a) => a.id),
          mode: 'GENERATE',
        },
      });
      expect(copyRes.statusCode).toBe(201);
      const wf = copyRes.json().data as { id: string; status: string; copyText: string };
      expect(wf.status).toBe('COPY_READY');
      expect(wf.copyText.length).toBeGreaterThan(15);

      const saveRes = await app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wf.id}/copy`, headers: auth,
        payload: { copyText: '老灶火锅今日 9.9 元锅底实拍！现炒老牛油配鲜切吊龙，点左下角直接抢券！' },
      });
      expect(saveRes.statusCode).toBe(200);
      expect(saveRes.json().data.copyText).toContain('9.9 元锅底实拍');

      const singlePlanRes = await app.inject({
        method: 'POST', url: `/api/v1/workflows/${wf.id}/visual-plan`, headers: auth,
        payload: {
          copyText: saveRes.json().data.copyText,
          structureMode: 'SINGLE_CLIP',
          aspectRatio: '16:9',
          clipDurationSec: 8,
        },
      });
      expect(singlePlanRes.statusCode).toBe(200);
      expect(singlePlanRes.json().data.status).toBe('VISUAL_READY');
      expect(singlePlanRes.json().data.visualPlan.segments).toHaveLength(1);
      expect(singlePlanRes.json().data.targetDurationSec).toBe(8);

      const multiPlanRes = await app.inject({
        method: 'POST', url: `/api/v1/workflows/${wf.id}/visual-plan`, headers: auth,
        payload: {
          copyText: saveRes.json().data.copyText,
          structureMode: 'MULTI_SEGMENT',
          aspectRatio: '9:16',
          clipDurationSec: 5,
          segmentCount: 2,
        },
      });
      expect(multiPlanRes.statusCode).toBe(200);
      const multiWf = multiPlanRes.json().data as { visualPlan: { segments: unknown[]; totalDurationSec: number } };
      expect(multiWf.visualPlan.segments).toHaveLength(2);
      expect(multiWf.visualPlan.totalDurationSec).toBe(10);

      const imgRes = await app.inject({
        method: 'POST', url: `/api/v1/workflows/${wf.id}/images`, headers: auth,
        payload: { countPerSegment: 2, aspectRatio: '9:16' },
      });
      expect(imgRes.statusCode).toBe(200);
      const imgWf = imgRes.json().data as { status: string; generatedImages: { id: string; segmentIndex: number; imageUrl: string }[] };
      expect(imgWf.status).toBe('IMAGES_READY');
      expect(imgWf.generatedImages).toHaveLength(4);

      const refineImgRes = await app.inject({
        method: 'POST', url: `/api/v1/workflows/${wf.id}/images/refine`, headers: auth,
        payload: {
          segmentIndex: 1, sourceImageUrl: imgWf.generatedImages[0]!.imageUrl,
          boxes: [{ x: 0.2, y: 0.2, width: 0.4, height: 0.4 }], menuItemIds: [], instruction: '热气更浓',
        },
      });
      expect(refineImgRes.statusCode).toBe(200);

      const secondImg = imgWf.generatedImages[1]!;
      const selectRes = await app.inject({
        method: 'PATCH', url: `/api/v1/workflows/${wf.id}/images/${secondImg.id}/select`, headers: auth,
      });
      expect(selectRes.statusCode).toBe(200);

      const meBeforeVideo = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth });
      expect(meBeforeVideo.json().data.videoQuotaRemaining).toBe(30);

      const videoRes = await app.inject({
        method: 'POST', url: '/api/v1/workflows/video', headers: auth,
        payload: {
          workflowId: wf.id, templateId: catData.templates[0]!.id,
          structureMode: 'MULTI_SEGMENT', aspectRatio: '9:16', clipDurationSec: 5,
          sourceAssetIds: demoAssets.map((a) => a.id), batchCount: 1,
          selectedSegmentImageUrls: { '1': secondImg.imageUrl },
          idempotencyKey: 'e2e-video-gen-001',
        },
      });
      expect(videoRes.statusCode).toBe(201);
      const createdList = videoRes.json().data as { id: string }[];
      expect(createdList).toHaveLength(1);

      const cancelRes = await app.inject({
        method: 'POST', url: `/api/v1/workflows/${createdList[0]!.id}/cancel`, headers: auth,
      });
      expect(cancelRes.statusCode).toBe(200);
      expect(cancelRes.json().data.status).toBe('CANCELLED');

      const meAfterCancel = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth });
      expect(meAfterCancel.json().data.videoQuotaRemaining).toBe(30);
    } finally {
      await app.close();
    }
  });

  it('dynamically reflects live admin VIDEO channel capabilities, branding/logo, and single+multi demo works', async () => {
    const app = await buildSandboxApp();
    try {
      const admin = await loginAs(app, 'admin', 'Admin123456!');
      const auth = { authorization: `Bearer ${admin.token}` };

      const overview = await app.inject({ method: 'GET', url: '/api/v1/admin/overview', headers: auth });
      expect(overview.statusCode).toBe(200);
      expect(overview.json().data.enabledChannelsByCapability.VIDEO).toBe(2);

      const patchPrimary = await app.inject({
        method: 'PATCH', url: '/api/v1/admin/channels/ch_global_video', headers: auth,
        payload: {
          capabilitiesMeta: {
            supportedAspectRatios: ['9:16', '3:4'],
            supportedDurations: [4, 6],
            supportsImageToVideo: true,
            supportsFirstLastFrame: false,
          },
        },
      });
      expect(patchPrimary.statusCode).toBe(200);
      await app.inject({
        method: 'PATCH', url: '/api/v1/admin/channels/ch_global_video_backup', headers: auth,
        payload: { enabled: false },
      });

      const updatedCatalog = await app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      const caps = updatedCatalog.json().data.videoCapabilities as {
        aspectRatios: string[];
        durations: number[];
        activeModels: { channelId: string }[];
      };
      expect(caps.aspectRatios).toEqual(['9:16', '3:4']);
      expect(caps.durations).toEqual([4, 6]);
      expect(caps.activeModels).toHaveLength(1);

      const mp = buildMultipartPng('file', 'logo.png', createMinimalValidPngBuffer());
      const logoRes = await app.inject({
        method: 'POST', url: '/api/v1/admin/branding/logo',
        headers: { ...auth, 'content-type': mp.contentType },
        payload: mp.payload,
      });
      expect(logoRes.statusCode).toBe(200);
      expect(logoRes.json().data.logoUrl).toMatch(/^\/api\/v1\/sandbox-media\//);

      const listRes = await app.inject({ method: 'GET', url: '/api/v1/workflows', headers: auth });
      const works = listRes.json().data as { structureMode: string; targetDurationSec: number; finalVideoUrl: string }[];
      expect(works.some((w) => w.structureMode === 'SINGLE_CLIP' && w.targetDurationSec === 8)).toBe(true);
      expect(works.some((w) => w.structureMode === 'MULTI_SEGMENT' && w.targetDurationSec === 10)).toBe(true);

      const rangeRes = await app.inject({
        method: 'GET', url: works[0]!.finalVideoUrl, headers: { range: 'bytes=0-255' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.rawPayload.length).toBe(256);
    } finally {
      await app.close();
    }
  });
});
