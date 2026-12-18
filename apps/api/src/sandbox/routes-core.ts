// Sandbox core routes: /api/health, HTTP 206 media streaming, bootstrap, setup init, auth, and catalog.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ChangePasswordInputSchema,
  createSuccessResponse,
  InitSetupInputSchema,
  LoginInputSchema,
  summarizeVideoModelCapabilities,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { sendRangeAwareMedia } from '../lib/http-media.js';
import { toPublicBootstrapDto, toPublicHealthDto } from '../lib/public-projections.js';
import { parseBody } from '../plugins/auth-guard.js';
import { verifyAccessTokenRaw } from '../services/jwt.js';
import { hashPassword, verifyPassword } from '../services/password.js';
import {
  createSandboxSession,
  requireSandboxAuth,
  toSandboxUserProfile,
} from './auth-helpers.js';
import type { SandboxStore, SandboxUser } from './types.js';

const MediaParamsSchema = z.object({ id: z.string().min(1) });

function handleMedia(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { id } = parseBody(MediaParamsSchema, request.params);
  const entry = store.media.get(id);
  if (!entry) return reply.status(404).send({ ok: false });
  reply.header('Access-Control-Allow-Origin', '*');
  return sendRangeAwareMedia(request, reply, entry.buffer, entry.mimeType, 'public, max-age=3600');
}

async function handleInitSetup(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  if (store.initialized) throw new AppError('SYSTEM_ALREADY_INITIALIZED');
  const body = parseBody(InitSetupInputSchema, request.body);
  const username = body.adminUsername.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const admin: SandboxUser = {
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    username,
    displayName: body.adminDisplayName.trim(),
    passwordHash: await hashPassword(body.adminPassword),
    role: 'ADMIN',
    status: 'ACTIVE',
    sessionVersion: 1,
    videoQuotaRemaining: 0,
    videoQuotaFrozen: 0,
    videoQuotaUsed: 0,
    videoQuotaUnlimited: true,
    maxConcurrency: 10,
    expiresAt: null,
    createdAt: nowIso,
  };
  store.users.set(admin.id, admin);
  store.initialized = true;
  store.branding.siteName = body.siteName;
  if (body.logoUrl !== undefined) store.branding.logoUrl = body.logoUrl;
  return reply.status(201).send(createSuccessResponse(createSandboxSession(store, admin)));
}

async function handleLogin(store: SandboxStore, request: FastifyRequest) {
  const body = parseBody(LoginInputSchema, request.body);
  const id = body.username.trim().toLowerCase();
  const user = Array.from(store.users.values()).find((u) => u.username === id);
  if (!user) throw new AppError('INVALID_CREDENTIALS');
  if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
  if (!(await verifyPassword(body.password, user.passwordHash))) {
    throw new AppError('INVALID_CREDENTIALS');
  }
  return createSuccessResponse(createSandboxSession(store, user));
}

async function handleChangePassword(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const body = parseBody(ChangePasswordInputSchema, request.body);
  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw new AppError('PASSWORD_MISMATCH');
  }
  user.passwordHash = await hashPassword(body.newPassword);
  user.sessionVersion += 1;
  return createSuccessResponse({ changed: true });
}

export function registerSandboxCoreRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/health', async () =>
    createSuccessResponse(
      toPublicHealthDto({
        ok: true,
        service: 'yusan-api-sandbox',
        mode: 'local-sandbox',
        database: true,
        redis: true,
      }),
    ),
  );
  app.get('/api/v1/sandbox-media/:id', (req, rep) => handleMedia(store, req, rep));
  app.get('/api/v1/bootstrap', async () =>
    createSuccessResponse(toPublicBootstrapDto(store.initialized, store.branding)),
  );
  app.post('/api/v1/setup/init', (req, rep) => handleInitSetup(store, req, rep));
  app.post('/api/v1/auth/login', (req) => handleLogin(store, req));
  app.post('/api/v1/auth/logout', async (req) => {
    const { user, token } = requireSandboxAuth(store, req);
    store.revokedTokens.add(verifyAccessTokenRaw(token, store.jwtSecret).jti);
    user.sessionVersion += 1;
    return createSuccessResponse({ loggedOut: true });
  });
  app.get('/api/v1/auth/me', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    return createSuccessResponse(toSandboxUserProfile(user));
  });
  app.post('/api/v1/auth/change-password', (req) => handleChangePassword(store, req));
  app.get('/api/v1/catalog/menus', async () =>
    createSuccessResponse({
      groups: store.menuGroups
        .filter((g) => g.enabled)
        .map((g) => ({ ...g, items: g.items.filter((i) => i.enabled) })),
      templates: store.templates.filter((t) => t.enabled),
      videoCapabilities: summarizeVideoModelCapabilities(Array.from(store.channels.values())),
    }),
  );
}
