// Dual-verified user self-wipe and admin global business/factory purge routes.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AdminPurgeInputSchema,
  createSuccessResponse,
  UserSelfPurgeInputSchema,
} from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import {
  parseBody,
  requireAdminUser,
  requireAuthenticatedUser,
} from '../plugins/auth-guard.js';

async function handleUserSelfPurge(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const rawBody = (
    typeof request.body === 'object' && request.body !== null ? request.body : {}
  ) as Record<string, unknown>;
  const body = parseBody(UserSelfPurgeInputSchema, { ...rawBody, mode: 'USER_SELF' });
  const result = await services.purge.executeAuthenticatedPurge({
    mode: 'USER_SELF',
    actorUserId: user.id,
    password: body.password,
    confirmPhrase: body.confirmPhrase,
  });
  return createSuccessResponse(result);
}

async function handleAdminGlobalPurge(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAdminUser(services, request);
  const body = parseBody(AdminPurgeInputSchema, request.body);
  const result = await services.purge.executeAuthenticatedPurge({
    mode: body.mode,
    actorUserId: user.id,
    password: body.password,
    confirmPhrase: body.confirmPhrase,
  });
  return createSuccessResponse(result);
}

export function registerPurgeRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/purge/self', (req) => handleUserSelfPurge(services, req));
  app.post('/api/v1/admin/purge', (req) => handleAdminGlobalPurge(services, req));
}
