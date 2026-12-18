// RFC 7233 Range media streaming, MIME inference, and UTF-8 attachment disposition helpers.
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';

const EXT_TO_MIME: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
};

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
};

export const SAFE_INLINE_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/ogg',
  'audio/webm',
]);

export function sanitizeServedMediaContentType(rawContentType: string): {
  contentType: string;
  forceAttachment: boolean;
} {
  const normalized = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (SAFE_INLINE_MEDIA_MIMES.has(normalized)) {
    return { contentType: normalized, forceAttachment: false };
  }
  return { contentType: 'application/octet-stream', forceAttachment: true };
}

export function inferMimeTypeFromPath(filePath: string): string {
  const cleanPath = filePath.split('?')[0] ?? filePath;
  const ext = path.extname(cleanPath).replace(/^\./, '').toLowerCase();
  return EXT_TO_MIME[ext] ?? 'application/octet-stream';
}

export function inferExtensionFromMime(mimeType: string, fallback = 'bin'): string {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_TO_EXT[normalized] ?? fallback;
}

export function parseByteRange(header: string, total: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || total <= 0) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  if (!rawStart && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, total - suffix), end: total - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Math.min(Number(rawEnd), total - 1) : total - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= total) {
    return null;
  }
  return { start, end };
}

export function sendRangeAwareMedia(
  request: FastifyRequest,
  reply: FastifyReply,
  buffer: Buffer,
  mimeType: string,
  cacheControl = 'public, max-age=3600',
) {
  const total = buffer.length;
  const rangeHeader = request.headers.range;
  reply
    .header('Content-Type', mimeType)
    .header('Accept-Ranges', 'bytes')
    .header('Cache-Control', cacheControl);
  if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed) return reply.status(416).header('Content-Range', `bytes */${total}`).send();
    const chunk = buffer.subarray(parsed.start, parsed.end + 1);
    return reply
      .status(206)
      .header('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`)
      .header('Content-Length', String(chunk.length))
      .send(chunk);
  }
  return reply.header('Content-Length', String(total)).send(buffer);
}

export function buildAttachmentDisposition(rawTitle: string, extension: string): string {
  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const cleanedTitle = rawTitle
    .replace(/[\r\n"\\/:*?<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  const utf8Name = `${cleanedTitle || 'yusan-media'}.${safeExt}`;
  return `attachment; filename="yusan-media.${safeExt}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`;
}
