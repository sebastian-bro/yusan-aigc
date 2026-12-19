// Same-origin CSRF write-route guard and dynamic locked-port CORS origin delegator for Fastify.
import type { FastifyCorsOptions } from '@fastify/cors';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createErrorResponse, DEFAULT_APP_PORT, DEFAULT_WEB_PORT } from '@yusan/shared';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
let activeRuntimePort: number | null = null;

export interface OriginGuardConfig {
  explicitWebPort?: number | null;
  webPort?: number;
  apiPort?: number;
  explicitAppBaseUrl?: string | null;
  appOriginEnv?: string;
}

export function setActiveRuntimePort(port: number | null): void {
  activeRuntimePort = port;
}

function parsePortValue(raw: string | undefined): number | undefined {
  if (!raw || raw.trim().length === 0) return undefined;
  const num = Number(raw.trim());
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : undefined;
}

function addLoopbackPortOrigins(target: Set<string>, port: number): void {
  target.add(`http://localhost:${port}`);
  target.add(`http://127.0.0.1:${port}`);
  target.add(`http://[::1]:${port}`);
}

export function buildLoopbackOrigins(config?: OriginGuardConfig): Set<string> {
  const origins = new Set<string>();
  const hasExplicitWebPort =
    config?.explicitWebPort !== undefined
      ? config.explicitWebPort !== null
      : parsePortValue(process.env.WEB_PORT) !== undefined;
  if (!hasExplicitWebPort && activeRuntimePort !== null) {
    addLoopbackPortOrigins(origins, activeRuntimePort);
    return origins;
  }
  const webPort = config?.webPort ?? parsePortValue(process.env.WEB_PORT) ?? DEFAULT_WEB_PORT;
  const apiPort =
    config?.apiPort ??
    parsePortValue(process.env.API_PORT) ??
    parsePortValue(process.env.PORT) ??
    DEFAULT_APP_PORT;
  addLoopbackPortOrigins(origins, webPort);
  addLoopbackPortOrigins(origins, apiPort);
  if (activeRuntimePort !== null) {
    addLoopbackPortOrigins(origins, activeRuntimePort);
  }
  return origins;
}

function addValidOrigin(target: Set<string>, raw: string): void {
  const trimmed = raw.trim();
  if (!trimmed) return;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      target.add(parsed.origin.toLowerCase());
    }
  } catch {
    return;
  }
}

function parseConfiguredOrigins(config?: OriginGuardConfig): Set<string> {
  const result = new Set<string>();
  const originList = config?.appOriginEnv ?? process.env.APP_ORIGIN ?? '';
  for (const part of originList.split(',')) {
    addValidOrigin(result, part);
  }
  const appBaseUrl =
    config?.explicitAppBaseUrl !== undefined
      ? (config.explicitAppBaseUrl ?? '')
      : (process.env.APP_BASE_URL ?? '');
  addValidOrigin(result, appBaseUrl);
  return result;
}

function readHeaderValue(value: string | string[] | undefined): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first.split(',')[0]?.trim() ?? '' : '';
}

export function isAllowedRequestOrigin(
  rawSource: string,
  headers: FastifyRequest['headers'],
  config?: OriginGuardConfig,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawSource);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  const normalized = parsed.origin.toLowerCase();
  if (buildLoopbackOrigins(config).has(normalized)) return true;
  if (parseConfiguredOrigins(config).has(normalized)) return true;
  const effectiveHost = (
    readHeaderValue(headers['x-forwarded-host']) || readHeaderValue(headers.host)
  ).toLowerCase();
  if (!effectiveHost || parsed.host.toLowerCase() !== effectiveHost) return false;
  const forwardedProto = readHeaderValue(headers['x-forwarded-proto']).toLowerCase();
  return forwardedProto === 'https' ? parsed.protocol === 'https:' : true;
}

export function createCorsDelegator(config?: OriginGuardConfig) {
  return async (req: FastifyRequest): Promise<FastifyCorsOptions> => {
    const rawOrigin = readHeaderValue(req.headers.origin);
    if (!rawOrigin) {
      return { origin: false, credentials: true, exposedHeaders: ['Content-Disposition'] };
    }
    const allowed = isAllowedRequestOrigin(rawOrigin, req.headers, config);
    return { origin: allowed, credentials: allowed, exposedHeaders: ['Content-Disposition'] };
  };
}

export function registerCsrfGuard(app: FastifyInstance, config?: OriginGuardConfig): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;
    const rawOrigin =
      readHeaderValue(request.headers.origin) || readHeaderValue(request.headers.referer);
    if (!rawOrigin) return;
    if (!isAllowedRequestOrigin(rawOrigin, request.headers, config)) {
      await reply.status(403).send(createErrorResponse('CSRF_ORIGIN_FORBIDDEN'));
    }
  });
}
