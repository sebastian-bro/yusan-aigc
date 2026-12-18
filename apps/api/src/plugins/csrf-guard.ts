// Same-origin CSRF write-route guard and strict CORS origin delegator for Fastify.
import type { FastifyCorsOptions } from '@fastify/cors';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createErrorResponse } from '@yusan/shared';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LOOPBACK_DEV_ORIGINS = new Set([
  'http://127.0.0.1:13100',
  'http://localhost:13100',
  'http://127.0.0.1:13101',
  'http://localhost:13101',
]);

function parseConfiguredOrigins(rawEnv?: string): Set<string> {
  const result = new Set<string>();
  const source = rawEnv ?? process.env.APP_ORIGIN ?? '';
  for (const part of source.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        result.add(parsed.origin.toLowerCase());
      }
    } catch {
      continue;
    }
  }
  return result;
}

function readHeaderValue(value: string | string[] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first.split(',')[0]?.trim() ?? '' : '';
}

export function isAllowedRequestOrigin(
  rawSource: string,
  headers: FastifyRequest['headers'],
  appOriginEnv?: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawSource);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const normalized = parsed.origin.toLowerCase();
  if (LOOPBACK_DEV_ORIGINS.has(normalized)) return true;
  if (parseConfiguredOrigins(appOriginEnv).has(normalized)) return true;
  const effectiveHost = (
    readHeaderValue(headers['x-forwarded-host']) || readHeaderValue(headers.host)
  ).toLowerCase();
  if (!effectiveHost || parsed.host.toLowerCase() !== effectiveHost) return false;
  const forwardedProto = readHeaderValue(headers['x-forwarded-proto']).toLowerCase();
  return forwardedProto === 'https' ? parsed.protocol === 'https:' : true;
}

export function createCorsDelegator(appOriginEnv?: string) {
  return async (req: FastifyRequest): Promise<FastifyCorsOptions> => {
    const rawOrigin = readHeaderValue(req.headers.origin);
    if (!rawOrigin) {
      return { origin: false, credentials: true, exposedHeaders: ['Content-Disposition'] };
    }
    const allowed = isAllowedRequestOrigin(rawOrigin, req.headers, appOriginEnv);
    return { origin: allowed, credentials: allowed, exposedHeaders: ['Content-Disposition'] };
  };
}

export function registerCsrfGuard(app: FastifyInstance, appOriginEnv?: string): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;
    const rawOrigin =
      readHeaderValue(request.headers.origin) || readHeaderValue(request.headers.referer);
    if (!rawOrigin) return;
    if (!isAllowedRequestOrigin(rawOrigin, request.headers, appOriginEnv)) {
      await reply.status(403).send(createErrorResponse('CSRF_ORIGIN_FORBIDDEN'));
    }
  });
}
