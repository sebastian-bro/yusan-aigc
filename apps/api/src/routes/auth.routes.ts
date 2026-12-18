// Login-only authentication routes: login, logout, current profile, and password change.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  ChangePasswordInputSchema,
  createSuccessResponse,
  LoginInputSchema,
} from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { toPublicUserProfile } from '../services/auth-types.js';

async function handleLogin(services: AppServices, request: FastifyRequest) {
  const body = parseBody(LoginInputSchema, request.body);
  const session = await services.auth.login(body.username, body.password);
  return createSuccessResponse(session);
}

async function handleLogout(services: AppServices, request: FastifyRequest) {
  const { token } = await requireAuthenticatedUser(services, request);
  await services.auth.logout(token);
  return createSuccessResponse({ loggedOut: true });
}

async function handleMe(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  return createSuccessResponse(toPublicUserProfile(user));
}

async function handleChangePassword(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const body = parseBody(ChangePasswordInputSchema, request.body);
  await services.auth.changePassword(user.id, body);
  return createSuccessResponse({ changed: true });
}

const AUTH_LOGIN_RATE_LIMIT = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };

export function registerAuthRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/auth/login', AUTH_LOGIN_RATE_LIMIT, (req) => handleLogin(services, req));
  app.post('/api/v1/auth/logout', (req) => handleLogout(services, req));
  app.get('/api/v1/auth/me', (req) => handleMe(services, req));
  app.post('/api/v1/auth/change-password', (req) => handleChangePassword(services, req));
}
