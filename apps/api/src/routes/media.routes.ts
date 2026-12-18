// Sandboxed HTTP 206 streaming Range media proxy (/api/v1/media/files/*) and workflow download routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { safeFetch } from '@yusan/ai-hub';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import {
  buildAttachmentDisposition,
  inferExtensionFromMime,
  inferMimeTypeFromPath,
  parseByteRange,
  sanitizeServedMediaContentType,
} from '../lib/http-media.js';
import { extractOwnStorageKey, validateProxyStorageKey } from '../lib/storage-url.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

export { validateProxyStorageKey };

const SANDBOX_MEDIA_CSP = "default-src 'none'; sandbox";
const IdParamsSchema = z.object({ id: z.string().min(1) });
const DownloadQuerySchema = z.object({
  type: z.enum(['video', 'cover']).default('video'),
});

async function resolveDownloadPayload(
  services: AppServices,
  targetUrl: string,
  isCover: boolean,
): Promise<{ buffer: Buffer; contentType: string }> {
  const ownKey = extractOwnStorageKey(targetUrl, services.env);
  if (ownKey) {
    return services.storage.getObjectWithMeta(ownKey);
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
  const head = await services.storage.headObject(key);
  const { contentType, forceAttachment } = sanitizeServedMediaContentType(head.contentType);
  reply
    .header('Content-Type', contentType)
    .header('Content-Security-Policy', SANDBOX_MEDIA_CSP)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Accept-Ranges', 'bytes')
    .header('Cache-Control', 'public, max-age=3600');
  if (forceAttachment) {
    reply.header('Content-Disposition', 'attachment');
  }
  const rangeHeader = request.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
    const parsed = parseByteRange(rangeHeader, head.contentLength);
    if (!parsed) {
      return reply.status(416).header('Content-Range', `bytes */${head.contentLength}`).send();
    }
    const ranged = await services.storage.getObjectStream(key, parsed);
    const chunkLen = parsed.end - parsed.start + 1;
    return reply
      .status(206)
      .header('Content-Range', `bytes ${parsed.start}-${parsed.end}/${head.contentLength}`)
      .header('Content-Length', String(chunkLen))
      .send(ranged.stream);
  }
  const full = await services.storage.getObjectStream(key);
  return reply.header('Content-Length', String(head.contentLength)).send(full.stream);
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
