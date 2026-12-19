// Single-port production SPA static file server with realpath symlink containment and /api isolation.
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createErrorResponse } from '@yusan/shared';

const STATIC_MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function hasIndexHtml(dirPath: string): boolean {
  try {
    return existsSync(path.join(dirPath, 'index.html'));
  } catch {
    return false;
  }
}

export function resolveWebDistDir(explicitDir?: string): string | null {
  if (explicitDir) {
    const resolved = path.resolve(explicitDir);
    return hasIndexHtml(resolved) ? resolved : null;
  }
  if (process.env.SERVE_WEB_DIST === 'false') return null;
  if (process.env.VITEST === 'true' && !process.env.WEB_DIST_DIR?.trim()) return null;
  const candidates = [
    process.env.WEB_DIST_DIR?.trim(),
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(process.cwd(), 'apps/web/dist'),
  ].filter((item): item is string => Boolean(item));
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (hasIndexHtml(resolved)) return resolved;
  }
  return null;
}

type ResolvedStaticTarget =
  | { kind: 'file'; filePath: string }
  | { kind: 'forbidden' }
  | { kind: 'missing' };

function resolveContainedFile(realRoot: string, relativePath: string): ResolvedStaticTarget {
  if (!relativePath || relativePath.includes('\0') || relativePath.includes('\\')) {
    return { kind: 'missing' };
  }
  if (relativePath.split('/').some((seg) => seg === '..')) return { kind: 'forbidden' };
  const target = path.resolve(realRoot, relativePath);
  if (!target.startsWith(`${realRoot}${path.sep}`)) return { kind: 'forbidden' };
  let realTarget: string;
  try {
    realTarget = realpathSync(target);
  } catch {
    return { kind: 'missing' };
  }
  if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`)) {
    return { kind: 'forbidden' };
  }
  try {
    return statSync(realTarget).isFile() ? { kind: 'file', filePath: realTarget } : { kind: 'missing' };
  } catch {
    return { kind: 'missing' };
  }
}

function sendStaticFile(
  request: FastifyRequest,
  reply: FastifyReply,
  filePath: string,
  cacheControl: string,
) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = STATIC_MIME_MAP[ext] ?? 'application/octet-stream';
  const size = statSync(filePath).size;
  reply
    .header('Content-Type', mime)
    .header('Cache-Control', cacheControl)
    .header('Content-Length', String(size));
  if (request.method === 'HEAD') {
    return reply.status(200).send();
  }
  return reply.status(200).send(createReadStream(filePath));
}

async function handleStaticFallback(
  request: FastifyRequest,
  reply: FastifyReply,
  realRoot: string,
  indexHtmlPath: string,
) {
  const rawPathname = request.url.split('?')[0] ?? '/';
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return reply.status(400).send(createErrorResponse('VALIDATION_ERROR', '请求路径格式无效。'));
  }
  if (decoded === '/api' || decoded.startsWith('/api/')) {
    return reply.status(404).send(createErrorResponse('NOT_FOUND', '请求的接口不存在。'));
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return reply.status(404).send(createErrorResponse('NOT_FOUND', '请求的资源不存在。'));
  }
  const relative = decoded.replace(/^\/+/, '');
  if (relative.includes('\0') || relative.includes('\\') || relative.split('/').some((s) => s === '..')) {
    return reply.status(404).send(createErrorResponse('NOT_FOUND', '请求的资源路径无效。'));
  }
  const resolved = resolveContainedFile(realRoot, relative);
  if (resolved.kind === 'forbidden') {
    return reply.status(404).send(createErrorResponse('NOT_FOUND', '请求的资源路径无效。'));
  }
  if (resolved.kind === 'file') {
    const cache = relative.startsWith('assets/')
      ? 'public, max-age=31536000, immutable'
      : path.basename(resolved.filePath) === 'index.html'
        ? 'no-cache'
        : 'public, max-age=3600';
    return sendStaticFile(request, reply, resolved.filePath, cache);
  }
  if (relative.startsWith('assets/') || path.extname(relative).length > 0) {
    return reply.status(404).send(createErrorResponse('NOT_FOUND', '静态资源不存在。'));
  }
  return sendStaticFile(request, reply, indexHtmlPath, 'no-cache');
}

export function registerStaticWebPlugin(app: FastifyInstance, explicitDir?: string): boolean {
  const webDistDir = resolveWebDistDir(explicitDir);
  if (!webDistDir) return false;
  const realRoot = realpathSync(webDistDir);
  const indexHtmlPath = path.join(realRoot, 'index.html');
  app.setNotFoundHandler((request, reply) =>
    handleStaticFallback(request, reply, realRoot, indexHtmlPath),
  );
  return true;
}
