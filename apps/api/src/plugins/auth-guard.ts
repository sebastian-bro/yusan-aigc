// Fastify bearer-token extraction, two-role (ADMIN/USER) auth guards, and Zod boundary parser.
import type { FastifyRequest } from 'fastify';
import type { ZodType, ZodTypeDef } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import type { AuthUserRecord } from '../services/auth-types.js';

export function extractBearerToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  const query = request.query as Record<string, unknown> | undefined;
  if (query && typeof query.token === 'string' && query.token.trim().length > 0) {
    return query.token.trim();
  }
  return null;
}

export async function requireAuthenticatedUser(
  services: AppServices,
  request: FastifyRequest,
): Promise<{ user: AuthUserRecord; token: string }> {
  const token = extractBearerToken(request);
  if (!token) throw new AppError('UNAUTHORIZED');
  const session = await services.auth.verifyAccessToken(token);
  return { user: session.user, token };
}

export async function requireAdminUser(
  services: AppServices,
  request: FastifyRequest,
): Promise<{ user: AuthUserRecord; token: string }> {
  const result = await requireAuthenticatedUser(services, request);
  if (result.user.role !== 'ADMIN') {
    throw new AppError('ADMIN_ONLY');
  }
  return result;
}

export function parseBody<TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, unknown>,
  raw: unknown,
): TOutput {
  return schema.parse(raw);
}
