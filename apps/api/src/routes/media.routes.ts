// Same-origin HTTP 206 Range media proxy (/api/v1/media/files/*) and authenticated workflow download routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { safeFetch } from '@yusan/ai-hub';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import {
  buildAttachmentDisposition,
  inferExtensionFromMime,
  inferMimeTypeFromPath,
  sendRangeAwareMedia,
} from '../lib/http-media.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

const MEDIA_PROXY_PREFIX = '/api/v1/media/files/';
const SAFE_STORAGE_KEY_RE =
  /^(?:users\/[a-zA-Z0-9_-]{2,64}\/(?:assets|outputs)\/[^\s\\]+|branding\/logo-[a-f0-9-]+\.[a-z0-9]+)$/;
const IdParamsSchema = z.object({ id: z.string().min(1) });
const DownloadQuerySchema = z.object({
  type: z.enum(['video', 'cover']).default('video'),
});

export function validateProxyStorageKey(rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/^\/+/, '');
  if (!normalized || normalized.includes('..') || normalized.includes('\0') || normalized.includes('\\')) {
    return null;
  }
  return SAFE_STORAGE_KEY_RE.test(normalized) ? normalized : null;
}

async function resolveDownloadPayload(
  services: AppServices,
  targetUrl: string,
  isCover: boolean,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (targetUrl.startsWith(MEDIA_PROXY_PREFIX)) {
    const key = validateProxyStorageKey(targetUrl.slice(MEDIA_PROXY_PREFIX.length));
    if (!key) throw new AppError('ASSET_NOT_FOUND', '媒体资源路径不合法。');
    return services.storage.getObjectWithMeta(key);
  }
  if (/^https?:\/\//i.test(targetUrl)) {
    const res = await safeFetch(targetUrl, {
      maxResponseBytes: isCover ? 20 * 1024 * 1024 : 150 * 1024 * 1024,
    });
    if (!res.ok || res.bodyBytes.byteLength === 0) {
      throw new AppError('ASSET_NOT_FOUND', '无法获取对应媒体文件，请稍后重试。');
    }
    const headerMime = res.headers.get('content-type')?.split(';')[0]?.trim();
    const contentType =
      headerMime && headerMime !== 'application/octet-stream'
        ? headerMime
        : inferMimeTypeFromPath(targetUrl);
    return { buffer: Buffer.from(res.bodyBytes), contentType };
  }
  throw new AppError('ASSET_NOT_FOUND', '媒体资源地址不可用。');
}

async function handleProxyMediaFile(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const wildcard = (request.params as Record<string, unknown>)['*'];
  const key = typeof wildcard === 'string' ? validateProxyStorageKey(wildcard) : null;
  if (!key) throw new AppError('NOT_FOUND', '请求的媒体资源路径无效。');
  const { buffer, contentType } = await services.storage.getObjectWithMeta(key);
  return sendRangeAwareMedia(request, reply, buffer, contentType, 'public, max-age=3600');
}

async function handleDownloadWorkflowMedia(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const { type } = parseBody(DownloadQuerySchema, request.query ?? {});
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const isCover = type === 'cover';
  const targetUrl = isCover ? workflow.coverUrl : workflow.finalVideoUrl;
  if (!targetUrl) {
    throw new AppError(
      'ASSET_NOT_FOUND',
      isCover ? '该作品暂无可下载的封面图。' : '该作品尚未生成可下载的成片视频。',
    );
  }
  const { buffer, contentType } = await resolveDownloadPayload(services, targetUrl, isCover);
  const ext = inferExtensionFromMime(contentType, isCover ? 'png' : 'mp4');
  return reply
    .header('Content-Type', contentType)
    .header('Content-Disposition', buildAttachmentDisposition(workflow.title, ext))
    .header('Content-Length', String(buffer.length))
    .header('Cache-Control', 'private, no-store')
    .send(buffer);
}

export function registerMediaRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/media/files/*', (req, rep) => handleProxyMediaFile(services, req, rep));
  app.get('/api/v1/workflows/:id/download', (req, rep) => handleDownloadWorkflowMedia(services, req, rep));
}
