// Sandbox admin routes: overview stats, user provisioning & quota adjustment, menus, and templates.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AdminAdjustVideoQuotaInputSchema,
  AdminCreateUserInputSchema,
  AdminUpdateUserInputSchema,
  CHANNEL_CAPABILITIES,
  createSuccessResponse,
  UpsertMenuGroupInputSchema,
  UpsertMenuItemInputSchema,
  UpsertVideoTemplateInputSchema,
  type AdminOverviewStats,
  type ChannelCapability,
  type MenuGroup,
  type MenuItem,
  type VideoTemplate,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { hashPassword } from '../services/password.js';
import { requireSandboxAdmin, toSandboxUserProfile } from './auth-helpers.js';
import { registerSandboxBrandingAndPurgeRoutes } from './routes-purge.js';
import type { SandboxStore, SandboxUser } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });

function handleOverview(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const todayStr = new Date().toISOString().slice(0, 10);
  const workflows = Array.from(store.workflows.values());
  const users = Array.from(store.users.values());
  const enabledChannels = Array.from(store.channels.values()).filter((c) => c.enabled);
  const healthy = enabledChannels.filter((c) => c.healthStatus !== 'CIRCUIT_OPEN');
  const enabledChannelsByCapability = Object.fromEntries(
    CHANNEL_CAPABILITIES.map((cap) => [
      cap,
      enabledChannels.filter((c) => c.capability === cap).length,
    ]),
  ) as Record<ChannelCapability, number>;
  const stats: AdminOverviewStats = {
    todayVideos: workflows.filter((w) => w.createdAt.startsWith(todayStr)).length,
    totalVideos: workflows.length,
    totalUsers: users.length,
    activeUsers: users.filter((u) => u.status === 'ACTIVE').length,
    channelAvailabilityPct:
      enabledChannels.length > 0 ? Math.round((healthy.length / enabledChannels.length) * 1000) / 10 : 100,
    enabledChannelsByCapability,
    totalQuotaRemaining: users.reduce((sum, u) => sum + u.videoQuotaRemaining, 0),
    totalQuotaUsed: users.reduce((sum, u) => sum + u.videoQuotaUsed, 0),
  };
  return createSuccessResponse(stats);
}

async function handleCreateUser(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  requireSandboxAdmin(store, request);
  const body = parseBody(AdminCreateUserInputSchema, request.body);
  const username = body.username.trim().toLowerCase();
  if (Array.from(store.users.values()).some((u) => u.username === username)) {
    throw new AppError('USERNAME_TAKEN');
  }
  const nowIso = new Date().toISOString();
  const user: SandboxUser = {
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    username,
    displayName: body.displayName.trim(),
    passwordHash: await hashPassword(body.password),
    role: body.role,
    status: 'ACTIVE',
    sessionVersion: 1,
    videoQuotaRemaining: body.videoQuotaInitial,
    videoQuotaFrozen: 0,
    videoQuotaUsed: 0,
    videoQuotaUnlimited: body.videoQuotaUnlimited,
    maxConcurrency: body.maxConcurrency,
    expiresAt: body.expiresAt ?? null,
    createdAt: nowIso,
  };
  store.users.set(user.id, user);
  if (body.videoQuotaInitial > 0) {
    store.ledgers.unshift({
      id: `led_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      username: user.username,
      workflowId: null,
      action: 'ADMIN_ADJUST',
      deltaVideos: body.videoQuotaInitial,
      balanceAfter: body.videoQuotaInitial,
      reason: '管理员开户初始视频次数',
      createdAt: nowIso,
    });
  }
  return reply.status(201).send(createSuccessResponse(toSandboxUserProfile(user)));
}

async function handlePatchUser(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const user = store.users.get(id);
  if (!user) throw new AppError('USER_NOT_FOUND');
  const body = parseBody(AdminUpdateUserInputSchema, request.body);
  if (body.displayName !== undefined) user.displayName = body.displayName.trim();
  if (body.status !== undefined) user.status = body.status;
  if (body.maxConcurrency !== undefined) user.maxConcurrency = body.maxConcurrency;
  if (body.expiresAt !== undefined) user.expiresAt = body.expiresAt;
  if (body.newPassword) {
    user.passwordHash = await hashPassword(body.newPassword);
    user.sessionVersion += 1;
  }
  if (body.status === 'SUSPENDED') {
    user.sessionVersion += 1;
  }
  return createSuccessResponse(toSandboxUserProfile(user));
}

function handleAdjustQuota(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const user = store.users.get(id);
  if (!user) throw new AppError('USER_NOT_FOUND');
  const body = parseBody(AdminAdjustVideoQuotaInputSchema, request.body);
  const prev = user.videoQuotaRemaining;
  const next = body.mode === 'SET' ? body.amount : body.mode === 'ADD' ? prev + body.amount : prev - body.amount;
  if (next < 0) throw new AppError('QUOTA_INSUFFICIENT', '扣减后可用视频次数不能为负数。');
  user.videoQuotaRemaining = next;
  if (body.unlimited !== undefined) user.videoQuotaUnlimited = body.unlimited;
  store.ledgers.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    username: user.username,
    workflowId: null,
    action: 'ADMIN_ADJUST',
    deltaVideos: next - prev,
    balanceAfter: next,
    reason: body.reason,
    createdAt: new Date().toISOString(),
  });
  return createSuccessResponse(toSandboxUserProfile(user));
}

function registerSandboxMenuAdminRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/admin/menus/groups', async (req) => {
    requireSandboxAdmin(store, req);
    return createSuccessResponse(store.menuGroups);
  });
  app.post('/api/v1/admin/menus/groups', async (req, rep) => {
    requireSandboxAdmin(store, req);
    const body = parseBody(UpsertMenuGroupInputSchema, req.body);
    const group: MenuGroup = { id: `mg_${crypto.randomUUID().slice(0, 8)}`, ...body, items: [] };
    store.menuGroups.push(group);
    return rep.status(201).send(createSuccessResponse(group));
  });
  app.patch('/api/v1/admin/menus/groups/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const group = store.menuGroups.find((g) => g.id === id);
    if (!group) throw new AppError('NOT_FOUND');
    Object.assign(group, parseBody(UpsertMenuGroupInputSchema.partial(), req.body));
    return createSuccessResponse(group);
  });
  app.delete('/api/v1/admin/menus/groups/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    store.menuGroups = store.menuGroups.filter((g) => g.id !== id);
    return createSuccessResponse({ deleted: true });
  });
  app.post('/api/v1/admin/menus/items', async (req, rep) => {
    requireSandboxAdmin(store, req);
    const body = parseBody(UpsertMenuItemInputSchema, req.body);
    const group = store.menuGroups.find((g) => g.id === body.groupId);
    if (!group) throw new AppError('NOT_FOUND');
    const item: MenuItem = { id: `mi_${crypto.randomUUID().slice(0, 8)}`, ...body };
    group.items.push(item);
    return rep.status(201).send(createSuccessResponse(item));
  });
  app.patch('/api/v1/admin/menus/items/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const item = store.menuGroups.flatMap((g) => g.items).find((i) => i.id === id);
    if (!item) throw new AppError('MENU_ITEM_NOT_FOUND');
    Object.assign(item, parseBody(UpsertMenuItemInputSchema.partial(), req.body));
    return createSuccessResponse(item);
  });
  app.delete('/api/v1/admin/menus/items/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    for (const g of store.menuGroups) g.items = g.items.filter((i) => i.id !== id);
    return createSuccessResponse({ deleted: true });
  });
}

function registerSandboxTemplateAdminRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/admin/templates', async (req) => {
    requireSandboxAdmin(store, req);
    return createSuccessResponse(store.templates);
  });
  app.post('/api/v1/admin/templates', async (req, rep) => {
    requireSandboxAdmin(store, req);
    const body = parseBody(UpsertVideoTemplateInputSchema, req.body);
    const nowIso = new Date().toISOString();
    const tpl: VideoTemplate = { id: `tpl_${crypto.randomUUID().slice(0, 8)}`, ...body, createdAt: nowIso, updatedAt: nowIso };
    store.templates.push(tpl);
    return rep.status(201).send(createSuccessResponse(tpl));
  });
  app.patch('/api/v1/admin/templates/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const idx = store.templates.findIndex((t) => t.id === id);
    if (idx < 0) throw new AppError('TEMPLATE_NOT_FOUND');
    const updated: VideoTemplate = {
      ...store.templates[idx]!,
      ...parseBody(UpsertVideoTemplateInputSchema.partial(), req.body),
      updatedAt: new Date().toISOString(),
    };
    store.templates[idx] = updated;
    return createSuccessResponse(updated);
  });
  app.delete('/api/v1/admin/templates/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    store.templates = store.templates.filter((t) => t.id !== id);
    return createSuccessResponse({ deleted: true });
  });
}

function registerSandboxCatalogAdminRoutes(app: FastifyInstance, store: SandboxStore): void {
  registerSandboxMenuAdminRoutes(app, store);
  registerSandboxTemplateAdminRoutes(app, store);
}

export function registerSandboxAdminAndPurgeRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/admin/overview', (req) => handleOverview(store, req));
  app.get('/api/v1/admin/users', async (req) => {
    requireSandboxAdmin(store, req);
    return createSuccessResponse(Array.from(store.users.values()).map(toSandboxUserProfile));
  });
  app.post('/api/v1/admin/users', (req, rep) => handleCreateUser(store, req, rep));
  app.patch('/api/v1/admin/users/:id', (req) => handlePatchUser(store, req));
  app.delete('/api/v1/admin/users/:id', async (req) => {
    const { user: actor } = requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    if (id === actor.id) throw new AppError('FORBIDDEN', '不能删除当前登录的管理员账号。');
    if (!store.users.delete(id)) throw new AppError('USER_NOT_FOUND');
    for (const [voiceId, voice] of store.voices) {
      if (voice.userId === id) store.voices.delete(voiceId);
    }
    return createSuccessResponse({ deleted: true });
  });
  app.post('/api/v1/admin/users/:id/video-quota', (req) => handleAdjustQuota(store, req));
  registerSandboxCatalogAdminRoutes(app, store);
  registerSandboxBrandingAndPurgeRoutes(app, store);
}
