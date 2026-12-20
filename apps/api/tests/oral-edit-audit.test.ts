// Regression tests for oral-edit audit fixes (P0-1/2/3 active guards, atomicity, purge/recovery, P1-2, P2-1).
import { PURGE_CONFIRM_PHRASES } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { parseOralEditScriptOutput } from '../src/services/oral-edit-prompt.js';
import { queueOralRenderWithRefund } from '../src/services/oral-edit-store.js';
import { createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

async function seedOralUserAndProject(rt: Awaited<ReturnType<typeof createTestRuntime>>, username: string) {
  const admin = await setupAdminSession(rt.app).catch(() => null);
  const adminLogin =
    admin ??
    (await (async () => {
      const res = await rt.app.inject({
        method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'StrongInit#2026!' },
      });
      return { headers: { authorization: `Bearer ${res.json().data.accessToken as string}` } };
    })());
  const created = await rt.app.inject({
    method: 'POST', url: '/api/v1/admin/users', headers: adminLogin.headers,
    payload: { username, password: 'User123456!', displayName: username, role: 'USER', videoQuotaInitial: 5, oralEditQuotaInitial: 4 },
  });
  const userId = created.json().data.id as string;
  const login = await rt.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: 'User123456!' } });
  const headers = { authorization: `Bearer ${login.json().data.accessToken as string}` };
  const presets = (await rt.app.inject({ method: 'GET', url: '/api/v1/oral-edit/presets', headers })).json().data as Array<{ id: string }>;
  const presetId = presets[0]!.id;
  const sourceKey = `users/${userId}/uploads/stub-${username}.mp4`;
  const sourceVideoUrl = await rt.services.storage.putRawObject(sourceKey, Buffer.from('0000ftypisom'), 'video/mp4');
  const asset = await rt.services.prisma.mediaAsset.create({
    data: { userId, kind: 'VIDEO', fileName: 'stub.mp4', storageKey: sourceKey, publicUrl: sourceVideoUrl, mimeType: 'video/mp4', sizeBytes: 12 },
  });
  const project = await rt.services.prisma.oralEditProject.create({
    data: {
      userId, presetId, sourceAssetId: asset.id, sourceVideoUrl, title: '审计回归项目',
      status: 'SCRIPT_READY', sourceDurationSec: 10, trimmedDurationSec: 8, width: 720, height: 1280,
      idempotencyKey: `seed-oral-${username}`,
    },
  });
  return { userId, headers, presetId, project, adminHeaders: adminLogin.headers };
}

describe('Oral-Edit Audit Remediation Regression Suite (P0-1/2/3, P1-2, P2-1)', () => {
  it('P0-1 & P0-2: blocks Step 1-3 edits during active render and ensures cancelProject vs finalizeSuccess atomicity', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const { userId, headers, presetId, project } = await seedOralUserAndProject(rt, 'oralp01');
      const opKey = `oral-render:${project.id}:race-001`;
      await rt.services.quota.reserveVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: project.id, idempotencyKey: opKey, count: 1, reason: '预扣',
      });
      await rt.services.prisma.oralEditProject.update({
        where: { id: project.id },
        data: { status: 'PROCESSING', costCount: 1, refundedCount: 0, idempotencyKey: opKey },
      });

      const rean = await rt.app.inject({
        method: 'POST', url: `/api/v1/oral-edit/projects/${project.id}/reanalyze`, headers,
        payload: { cutSilence: true, silenceAggressiveness: 'TIGHT' },
      });
      expect(rean.statusCode).toBe(409);

      const gen = await rt.app.inject({
        method: 'POST', url: `/api/v1/oral-edit/projects/${project.id}/generate-script`, headers,
        payload: { presetId },
      });
      expect(gen.statusCode).toBe(409);

      const patch = await rt.app.inject({
        method: 'PATCH', url: `/api/v1/oral-edit/projects/${project.id}/script`, headers,
        payload: { editScript: { summaryTitle: '覆盖', styleTheme: 'TECH_DARK', overlays: [], subtitles: [] } },
      });
      expect(patch.statusCode).toBe(409);

      const finalKey = `users/${userId}/outputs/oral-${project.id}/final.mp4`;
      const coverKey = `users/${userId}/outputs/oral-${project.id}/cover.jpg`;
      const finalUrl = await rt.services.storage.putRawObject(finalKey, Buffer.from('mp4'), 'video/mp4');
      const coverUrl = await rt.services.storage.putRawObject(coverKey, Buffer.from('jpg'), 'image/jpeg');

      const cancelRes = await rt.services.oralEdit.cancelProject(userId, project.id);
      expect(cancelRes.status).toBe('CANCELLED');
      const claimedAfterCancel = await rt.services.oralEdit.runner.finalizeSuccess(
        {
          projectId: project.id, userId, opKey, sourceVideoUrl: project.sourceVideoUrl, sourceDurationSec: 10,
          width: 720, height: 1280, cutSilence: true, keepSegments: [],
          editScript: { summaryTitle: 't', styleTheme: 'TECH_DARK', overlays: [], subtitles: [] },
          enableSubtitle: false, subtitleConfig: null, costCount: 1,
        },
        finalKey, coverKey, finalUrl, coverUrl, 8,
      );
      expect(claimedAfterCancel).toBe(false);
      await expect(rt.services.storage.headObject(finalKey)).rejects.toThrow();
      const userAfterCancel = await rt.services.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(userAfterCancel.oralEditQuotaRemaining).toBe(4);
      expect(userAfterCancel.oralEditQuotaFrozen).toBe(0);
      expect(userAfterCancel.oralEditQuotaUsed).toBe(0);

      const opKey2 = `oral-render:${project.id}:race-002`;
      await rt.services.quota.reserveVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: project.id, idempotencyKey: opKey2, count: 1, reason: '预扣2',
      });
      await rt.services.prisma.oralEditProject.update({
        where: { id: project.id },
        data: { status: 'PROCESSING', costCount: 1, refundedCount: 0, idempotencyKey: opKey2 },
      });
      const finalUrl2 = await rt.services.storage.putRawObject(finalKey, Buffer.from('mp4'), 'video/mp4');
      const coverUrl2 = await rt.services.storage.putRawObject(coverKey, Buffer.from('jpg'), 'image/jpeg');
      const claimedWin = await rt.services.oralEdit.runner.finalizeSuccess(
        {
          projectId: project.id, userId, opKey: opKey2, sourceVideoUrl: project.sourceVideoUrl, sourceDurationSec: 10,
          width: 720, height: 1280, cutSilence: true, keepSegments: [],
          editScript: { summaryTitle: 't', styleTheme: 'TECH_DARK', overlays: [], subtitles: [] },
          enableSubtitle: false, subtitleConfig: null, costCount: 1,
        },
        finalKey, coverKey, finalUrl2, coverUrl2, 8,
      );
      expect(claimedWin).toBe(true);
      const lateCancel = await rt.services.oralEdit.cancelProject(userId, project.id);
      expect(lateCancel.status).toBe('COMPLETED');
      const userAfterWin = await rt.services.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(userAfterWin.oralEditQuotaRemaining).toBe(3);
      expect(userAfterWin.oralEditQuotaFrozen).toBe(0);
      expect(userAfterWin.oralEditQuotaUsed).toBe(1);
    } finally {
      await rt.close();
    }
  });

  it('P0-3 & P1-2: recovers stale oral projects, unfreezes quota on USER_SELF purge, and scopes idempotencyKey safely', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const { userId, headers, project } = await seedOralUserAndProject(rt, 'oralp03');
      const opKey = `oral-render:${project.id}:stale-key-001`;
      await rt.services.quota.reserveVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: project.id, idempotencyKey: opKey, count: 2, reason: '预扣2次',
      });
      await rt.services.prisma.oralEditProject.update({
        where: { id: project.id },
        data: { status: 'PROCESSING', costCount: 2, refundedCount: 0, idempotencyKey: opKey },
      });

      await expect(
        queueOralRenderWithRefund({
          prisma: rt.services.prisma, quota: rt.services.quota, userId, projectId: project.id, presetId: project.presetId,
          opKey, costCount: 2, shouldRefundOnFailure: false, visualStyle: 'TECH_DARK', layoutMode: 'TOP_CARD',
          cutSilence: true, silenceAggressiveness: 'BALANCED', enableSubtitle: false, subtitleConfig: null,
          editScript: { summaryTitle: 't', styleTheme: 'TECH_DARK', overlays: [], subtitles: [] },
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect((await rt.services.prisma.user.findUniqueOrThrow({ where: { id: userId } })).oralEditQuotaFrozen).toBe(2);

      const recovered = await rt.services.oralEdit.recoverStaleProjects();
      expect(recovered).toBe(1);
      const afterRecover = await rt.services.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(afterRecover.oralEditQuotaRemaining).toBe(4);
      expect(afterRecover.oralEditQuotaFrozen).toBe(0);
      const staleRow = await rt.services.prisma.oralEditProject.findUniqueOrThrow({ where: { id: project.id } });
      expect(staleRow.status).toBe('FAILED');

      await rt.services.quota.reserveVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: project.id, idempotencyKey: 'purge-frozen-oral', count: 1, reason: '冻结口播',
      });
      await rt.services.quota.reserveVideos({
        userId, quotaKind: 'VIDEO', idempotencyKey: 'purge-frozen-video', count: 1, reason: '冻结视频',
      });
      const purgeRes = await rt.app.inject({
        method: 'POST', url: '/api/v1/purge/self', headers,
        payload: { password: 'User123456!', confirmPhrase: PURGE_CONFIRM_PHRASES.USER_SELF },
      });
      expect(purgeRes.statusCode).toBe(200);
      const afterPurge = await rt.services.prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(afterPurge.oralEditQuotaFrozen).toBe(0);
      expect(afterPurge.oralEditQuotaRemaining).toBe(4);
      expect(afterPurge.videoQuotaFrozen).toBe(0);
      expect(afterPurge.videoQuotaRemaining).toBe(5);
    } finally {
      await rt.close();
    }
  });

  it('P2-1: parseOralEditScriptOutput sanitizes LLM quirks (null codeLines, out-of-range highlightLines, empty nodes, overlong caption)', () => {
    const raw = JSON.stringify({
      summaryTitle: '架构优化实战',
      styleTheme: 'TECH_DARK',
      overlays: [
        {
          id: 'ov-code', startSec: 0.5, endSec: 5.5, kind: 'CODE_BLOCK', placement: 'TOP_CARD',
          title: '核心代码', language: 'ts',
          codeLines: ['const a = 1;', 123, 'return a;'],
          highlightLines: [0, 1, 99, 2, 2],
          nodes: null, metrics: null, bullets: null,
          caption: '超长脚标'.repeat(45),
          unknownField: { evil: true },
        },
        {
          startSec: 6.0, endSec: 9.5, kind: 'FLOW_DIAGRAM', placement: 'BOTTOM_CARD',
          title: '链路', codeLines: null, highlightLines: [0],
          nodes: [{ label: '' }, { label: '网关校验', sub: '限流鉴权' }],
        },
      ],
      subtitles: [{ startSec: 0, endSec: 4, text: '看这段精简代码。' }],
    });
    const parsed = parseOralEditScriptOutput(raw, 'TECH_DARK', 'BOTTOM_CARD', 10, 'fallback');
    expect(parsed.overlays).toHaveLength(2);
    expect(parsed.overlays[0]?.codeLines).toEqual(['const a = 1;', 'return a;']);
    expect(parsed.overlays[0]?.highlightLines).toEqual([1, 2]);
    expect((parsed.overlays[0]?.caption ?? '').length).toBeLessThanOrEqual(120);
    expect(parsed.overlays[1]?.nodes).toEqual([{ label: '网关校验', sub: '限流鉴权' }]);
    expect(parsed.overlays[1]?.codeLines).toBeUndefined();
  });
});
