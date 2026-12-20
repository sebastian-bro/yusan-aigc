// Real-runtime SQLite + local-disk + real FFmpeg integration tests for standalone talking-head smart-edit.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

const execFileAsync = promisify(execFile);

async function synthesizeTalkingHeadMp4(): Promise<Buffer> {
  const dir = await mkdtemp(path.join(tmpdir(), 'yusan-oral-synth-'));
  const outPath = path.join(dir, 'sample.mp4');
  try {
    await execFileAsync(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=360x640:r=24:d=3',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=1.0',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1.0',
        '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=44100:duration=1.0',
        '-filter_complex', '[1:a][2:a][3:a]concat=n=3:v=0:a=1[aout]',
        '-map', '0:v', '-map', '[aout]',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', outPath,
      ],
      { windowsHide: true, timeout: 30_000 },
    );
    return await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function buildMultipartBody(
  fileName: string,
  mimeType: string,
  content: Buffer,
  fields: Record<string, string> = {},
): { payload: Buffer; contentType: string } {
  const boundary = '----YusanOralTestBoundary77';
  const chunks: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }
  chunks.push(
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
  );
  chunks.push(content);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function pollUntilTerminal(
  inject: (opts: { method: 'GET'; url: string; headers: Record<string, string> }) => Promise<{ json: () => { data: Record<string, unknown> } }>,
  projectId: string,
  headers: Record<string, string>,
): Promise<Record<string, unknown>> {
  for (let i = 0; i < 120; i += 1) {
    const res = await inject({ method: 'GET', url: `/api/v1/oral-edit/projects/${projectId}`, headers });
    const data = res.json().data;
    if (data.status === 'COMPLETED' || data.status === 'FAILED' || data.status === 'CANCELLED') {
      return data;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Oral edit render timed out in test');
}

describe('Standalone Talking-Head Smart-Edit (/api/v1/oral-edit/*) E2E', () => {
  it('runs seeded presets, admin RBAC, upload/analyze, XSS reject, CODE_VIDEO script, dual quota, real FFmpeg render, download, tenant isolation, and delete', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const sampleMp4 = await synthesizeTalkingHeadMp4();
    try {
      const admin = await setupAdminSession(rt.app);
      const createUserRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/users',
        headers: admin.headers,
        payload: {
          username: 'oralcreator',
          password: 'User123456!',
          displayName: '口播创作者',
          role: 'USER',
          videoQuotaInitial: 10,
          oralEditQuotaInitial: 0,
        },
      });
      expect(createUserRes.statusCode).toBe(201);
      const userId = createUserRes.json().data.id as string;
      const loginRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { username: 'oralcreator', password: 'User123456!' },
      });
      const userHeaders = { authorization: `Bearer ${loginRes.json().data.accessToken as string}` };
      const otherUser = await createAndLoginUser(rt.app, admin.headers, {
        username: 'otheroral',
        password: 'User123456!',
        displayName: '其他用户',
      });

      const presetsRes = await rt.app.inject({ method: 'GET', url: '/api/v1/oral-edit/presets', headers: userHeaders });
      expect(presetsRes.statusCode).toBe(200);
      const presets = presetsRes.json().data as Array<{ id: string; slug: string; costCount: number }>;
      expect(presets).toHaveLength(8);
      const techPreset = presets.find((p) => p.slug === 'tech-code-explain')!;

      const forbiddenCreate = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/oral-presets', headers: userHeaders,
        payload: { slug: 'forbidden-preset', name: '越权预设', category: 'TECH_CODE', systemPrompt: '这是一段合法长度的测试系统提示词内容。' },
      });
      expect(forbiddenCreate.statusCode).toBe(403);

      const createdPreset = await rt.app.inject({
        method: 'POST', url: '/api/v1/admin/oral-presets', headers: admin.headers,
        payload: {
          slug: 'custom-vip-code', name: '专属代码精讲', category: 'TECH_CODE', tagline: '自定义定价测试',
          visualStyle: 'TECH_DARK', layoutMode: 'TOP_CARD', costCount: 2,
          systemPrompt: '请输出清晰的暗夜终端代码讲解插卡与商业中文字幕。',
        },
      });
      expect(createdPreset.statusCode).toBe(201);
      const customPresetId = createdPreset.json().data.id as string;
      const patchedPreset = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/admin/oral-presets/${customPresetId}`, headers: admin.headers, payload: { costCount: 1 },
      });
      expect(patchedPreset.statusCode).toBe(200);
      expect(patchedPreset.json().data.costCount).toBe(1);
      expect((await rt.app.inject({ method: 'DELETE', url: `/api/v1/admin/oral-presets/${customPresetId}`, headers: admin.headers })).statusCode).toBe(200);

      const svgUpload = buildMultipartBody('evil.mp4', 'video/mp4', Buffer.from('<svg onload="alert(1)"></svg>'));
      const svgRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/oral-edit/projects/upload',
        headers: { ...userHeaders, 'content-type': svgUpload.contentType }, payload: svgUpload.payload,
      });
      expect(svgRes.statusCode).toBe(400);

      const validUpload = buildMultipartBody('demo-talk.mp4', 'video/mp4', sampleMp4, {
        title: '代码架构口播实测',
        presetId: techPreset.id,
        silenceAggressiveness: 'BALANCED',
      });
      const uploadRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/oral-edit/projects/upload',
        headers: { ...userHeaders, 'content-type': validUpload.contentType },
        payload: validUpload.payload,
      });
      expect(uploadRes.statusCode).toBe(201);
      const project = uploadRes.json().data as {
        id: string; status: string; sourceVideoUrl: string; sourceDurationSec: number;
        silenceRemovedSec: number; keyframeUrls: string[]; finalVideoUrl: string | null;
      };
      expect(project.status).toBe('ANALYZED');
      expect(project.sourceDurationSec).toBeGreaterThan(2.5);
      expect(project.silenceRemovedSec).toBeGreaterThan(0.3);
      expect(project.keyframeUrls.length).toBeGreaterThanOrEqual(1);
      expect((await rt.app.inject({ method: 'GET', url: project.sourceVideoUrl })).statusCode).toBe(200);
      const rean = await rt.app.inject({
        method: 'POST', url: `/api/v1/oral-edit/projects/${project.id}/reanalyze`, headers: userHeaders,
        payload: { cutSilence: true, silenceAggressiveness: 'TIGHT' },
      });
      expect(rean.statusCode).toBe(200);
      expect(rean.json().data.silenceAggressiveness).toBe('TIGHT');

      const noChanRes = await rt.app.inject({
        method: 'POST',
        url: `/api/v1/oral-edit/projects/${project.id}/generate-script`,
        headers: userHeaders,
        payload: { presetId: techPreset.id },
      });
      expect(noChanRes.statusCode).toBe(503);
      expect(noChanRes.json().error.code).toBe('ORAL_CHANNEL_REQUIRED');

      const chRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels',
        headers: admin.headers,
        payload: {
          capability: 'CODE_VIDEO',
          driver: 'mock',
          name: 'Mock 代码剪辑引擎',
          baseUrl: 'https://mock.local/v1',
          apiKey: 'demo-mock-code-video-token',
          modelId: 'mock-code-video',
          extraModels: [],
          capabilitiesMeta: {},
          weight: 100,
          maxConcurrency: 5,
          enabled: true,
        },
      });
      expect(chRes.statusCode).toBe(201);

      const scriptRes = await rt.app.inject({
        method: 'POST',
        url: `/api/v1/oral-edit/projects/${project.id}/generate-script`,
        headers: userHeaders,
        payload: { presetId: techPreset.id, transcriptText: '今天用三行 TypeScript 搞定高并发缓存架构。' },
      });
      expect(scriptRes.statusCode).toBe(200);
      expect(scriptRes.json().data.status).toBe('SCRIPT_READY');
      expect(scriptRes.json().data.editScript.overlays.length).toBeGreaterThanOrEqual(1);

      const shortQuotaRes = await rt.app.inject({
        method: 'POST',
        url: `/api/v1/oral-edit/projects/${project.id}/render`,
        headers: userHeaders,
        payload: { presetId: techPreset.id, idempotencyKey: 'render-short-001' },
      });
      expect(shortQuotaRes.statusCode).toBe(402);
      expect(shortQuotaRes.json().error.code).toBe('ORAL_QUOTA_INSUFFICIENT');

      const grantRes = await rt.app.inject({
        method: 'POST',
        url: `/api/v1/admin/users/${userId}/video-quota`,
        headers: admin.headers,
        payload: { quotaKind: 'ORAL_EDIT', mode: 'ADD', amount: 3, reason: '发放口播测试额度' },
      });
      expect(grantRes.statusCode).toBe(200);
      expect(grantRes.json().data.oralEditQuotaRemaining).toBe(3);
      expect(grantRes.json().data.videoQuotaRemaining).toBe(10);

      const renderRes = await rt.app.inject({
        method: 'POST',
        url: `/api/v1/oral-edit/projects/${project.id}/render`,
        headers: userHeaders,
        payload: { presetId: techPreset.id, idempotencyKey: 'render-real-001' },
      });
      expect(renderRes.statusCode).toBe(200);
      const finished = await pollUntilTerminal(
        (opts) => rt.app.inject(opts),
        project.id,
        userHeaders,
      );
      expect(finished.errorMsg).toBeNull();
      expect(finished.status).toBe('COMPLETED');
      expect(finished.progress).toBe(100);
      expect(typeof finished.finalVideoUrl).toBe('string');
      expect(typeof finished.coverUrl).toBe('string');

      const quotaAfter = await rt.app.inject({ method: 'GET', url: '/api/v1/quota', headers: userHeaders });
      expect(quotaAfter.json().data.summary.oralEditRemaining).toBe(2);
      expect(quotaAfter.json().data.summary.oralEditUsed).toBe(1);
      expect(quotaAfter.json().data.summary.remaining).toBe(10);

      const dlMp4 = await rt.app.inject({
        method: 'GET',
        url: `/api/v1/oral-edit/projects/${project.id}/download`,
        headers: userHeaders,
      });
      expect(dlMp4.statusCode).toBe(200);
      expect(String(dlMp4.headers['content-disposition'])).toContain('attachment');
      expect(dlMp4.rawPayload.subarray(4, 8).toString('ascii')).toBe('ftyp');

      const dlCover = await rt.app.inject({
        method: 'GET',
        url: `/api/v1/oral-edit/projects/${project.id}/download?type=cover`,
        headers: userHeaders,
      });
      expect(dlCover.statusCode).toBe(200);
      expect(dlCover.rawPayload[0]).toBe(0xff);
      expect(dlCover.rawPayload[1]).toBe(0xd8);

      const crossGet = await rt.app.inject({
        method: 'GET',
        url: `/api/v1/oral-edit/projects/${project.id}`,
        headers: otherUser.headers,
      });
      expect(crossGet.statusCode).toBe(404);
      const crossDl = await rt.app.inject({
        method: 'GET',
        url: `/api/v1/oral-edit/projects/${project.id}/download`,
        headers: otherUser.headers,
      });
      expect(crossDl.statusCode).toBe(404);

      const delRes = await rt.app.inject({
        method: 'DELETE',
        url: `/api/v1/oral-edit/projects/${project.id}`,
        headers: userHeaders,
      });
      expect(delRes.statusCode).toBe(200);
      const goneProxy = await rt.app.inject({ method: 'GET', url: String(finished.finalVideoUrl) });
      expect(goneProxy.statusCode).toBe(404);
    } finally {
      await rt.close();
    }
  }, 60_000);
});
