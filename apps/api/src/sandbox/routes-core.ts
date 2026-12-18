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

function parseByteRange(header: string, total: number): { start: number; end: number } | null {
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

function handleMedia(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { id } = parseBody(MediaParamsSchema, request.params);
  const entry = store.media.get(id);
  if (!entry) return reply.status(404).send({ ok: false });
  const total = entry.buffer.length;
  const rangeHeader = request.headers.range;
  reply
    .header('Content-Type', entry.mimeType)
    .header('Accept-Ranges', 'bytes')
    .header('Cache-Control', 'public, max-age=3600')
    .header('Access-Control-Allow-Origin', '*');
  if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed) return reply.status(416).header('Content-Range', `bytes */${total}`).send();
    const chunk = entry.buffer.subarray(parsed.start, parsed.end + 1);
    return reply
      .status(206)
      .header('Content-Range', `bytes ${parsed.start}-${parsed.end}/${total}`)
      .header('Content-Length', String(chunk.length))
      .send(chunk);
  }
  return reply.header('Content-Length', String(total)).send(entry.buffer);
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
