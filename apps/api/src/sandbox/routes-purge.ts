// Sandbox admin site branding, real multipart Logo upload, and dual-verified 3-tier purge routes.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AdminPurgeInputSchema,
  createSuccessResponse,
  isValidPurgePhrase,
  UpdateSiteBrandingInputSchema,
  UserSelfPurgeInputSchema,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { verifyPassword } from '../services/password.js';
import { validateLogoBuffer } from '../services/storage-magic.js';
import { requireSandboxAdmin, requireSandboxAuth } from './auth-helpers.js';
import type { SandboxStore } from './types.js';

async function handleUploadLogo(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const part = await request.file();
  if (!part) throw new AppError('VALIDATION_ERROR', '请选择需要上传的网站 Logo 图片。');
  const buffer = await part.toBuffer();
  const verified = validateLogoBuffer(buffer, part.filename);
  const mediaId = store.media.saveBuffer(null, verified.safeFileName, verified.mimeType, buffer);
  const logoUrl = store.media.urlFor(mediaId);
  store.branding = { ...store.branding, logoUrl };
  return createSuccessResponse({ logoUrl, branding: store.branding });
}

async function handleSelfPurge(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const rawBody = (typeof request.body === 'object' && request.body !== null ? request.body : {}) as Record<string, unknown>;
  const body = parseBody(UserSelfPurgeInputSchema, { ...rawBody, mode: 'USER_SELF' });
  if (!isValidPurgePhrase('USER_SELF', body.confirmPhrase)) {
    throw new AppError('PURGE_CONFIRMATION_INVALID');
  }
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    throw new AppError('PURGE_CONFIRMATION_INVALID');
  }
  const removedMedia = store.media.deleteByUser(user.id);
  let removedRows = 0;
  for (const [k, v] of store.workflows) if (v.userId === user.id) { store.workflows.delete(k); removedRows += 1; }
  for (const [k, v] of store.voices) if (v.userId === user.id) { store.voices.delete(k); removedRows += 1; }
  for (const [k, v] of store.assets) if (v.userId === user.id) { store.assets.delete(k); removedRows += 1; }
  return createSuccessResponse({
    mode: 'USER_SELF' as const,
    executedAt: new Date().toISOString(),
    durationMs: 12,
    steps: [
      { step: 'STOP_QUEUES' as const, status: 'COMPLETED' as const, removedCount: 0, detailZh: '已停止当前账号排队任务。' },
      { step: 'PURGE_STORAGE' as const, status: 'COMPLETED' as const, removedCount: removedMedia, detailZh: '已清空当前账号媒体存储文件。' },
      { step: 'TRUNCATE_DB' as const, status: 'COMPLETED' as const, removedCount: removedRows, detailZh: '已级联删除名下作品、生成图片与上传素材记录。' },
      { step: 'FLUSH_REDIS' as const, status: 'COMPLETED' as const, removedCount: 1, detailZh: '已清理进度通道缓存。' },
    ],
    summaryZh: '您名下的所有作品、上传素材与生成图片/视频已彻底清空。',
  });
}

async function handleAdminPurge(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAdmin(store, request);
  const body = parseBody(AdminPurgeInputSchema, request.body);
  if (!isValidPurgePhrase(body.mode, body.confirmPhrase)) {
    throw new AppError('PURGE_CONFIRMATION_INVALID');
  }
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    throw new AppError('PURGE_CONFIRMATION_INVALID');
  }
  const removedMedia = store.media.clearAll();
  const removedRows = store.workflows.size + store.voices.size + store.assets.size;
  store.workflows.clear();
  store.voices.clear();
  store.assets.clear();
  store.ledgers.length = 0;
  if (body.mode === 'ADMIN_FACTORY') {
    store.channels.clear();
    store.users.clear();
    store.initialized = false;
    store.branding.logoUrl = null;
  } else {
    for (const [k, u] of store.users) if (u.role !== 'ADMIN') store.users.delete(k);
  }
  store.globalRevokedBefore = Date.now();
  return createSuccessResponse({
    mode: body.mode,
    executedAt: new Date().toISOString(),
    durationMs: 18,
    steps: [
      { step: 'STOP_QUEUES' as const, status: 'COMPLETED' as const, removedCount: 0, detailZh: '已清空全部模拟队列任务。' },
      { step: 'PURGE_STORAGE' as const, status: 'COMPLETED' as const, removedCount: removedMedia, detailZh: '已清空全部业务媒体文件。' },
      { step: 'TRUNCATE_DB' as const, status: 'COMPLETED' as const, removedCount: removedRows, detailZh: '已清理业务数据记录。' },
      { step: 'FLUSH_REDIS' as const, status: 'COMPLETED' as const, removedCount: 1, detailZh: '已吊销全部在线会话令牌。' },
      ...(body.mode === 'ADMIN_FACTORY'
        ? [{ step: 'RESET_INIT' as const, status: 'COMPLETED' as const, detailZh: '已重置为首次安装向导状态。' }]
        : []),
    ],
    summaryZh:
      body.mode === 'ADMIN_FACTORY'
        ? '沙盒已彻底恢复出厂设置，请重新完成首次安装向导。'
        : '全部业务数据已销毁，管理员账号与系统默认模板已保留。',
  });
}

export function registerSandboxBrandingAndPurgeRoutes(
  app: FastifyInstance,
  store: SandboxStore,
): void {
  app.get('/api/v1/admin/branding', async (req) => {
    requireSandboxAdmin(store, req);
    return createSuccessResponse(store.branding);
  });
  app.patch('/api/v1/admin/branding', async (req) => {
    requireSandboxAdmin(store, req);
    const body = parseBody(UpdateSiteBrandingInputSchema, req.body);
    store.branding = { ...store.branding, ...body };
    return createSuccessResponse(store.branding);
  });
  app.post('/api/v1/admin/branding/logo', (req) => handleUploadLogo(store, req));
  app.post('/api/v1/purge/self', (req) => handleSelfPurge(store, req));
  app.post('/api/v1/admin/purge', (req) => handleAdminPurge(store, req));
}
