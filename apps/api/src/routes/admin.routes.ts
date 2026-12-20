// Admin user provisioning, update, deletion, and single video-count quota adjustment routes.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AdminAdjustVideoQuotaInputSchema,
  AdminCreateUserInputSchema,
  AdminUpdateUserInputSchema,
  createSuccessResponse,
  PaginationQuerySchema,
  runSerializedDbWrite,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapUserProfile } from '../lib/mappers-user.js';
import { parseBody, requireAdminUser } from '../plugins/auth-guard.js';
import { hashPassword } from '../services/password.js';
import { registerAdminBrandingRoutes } from './admin-branding.routes.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });

async function handleListUsers(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const query = parseBody(PaginationQuerySchema, request.query ?? {});
  const [total, users] = await Promise.all([
    services.prisma.user.count(),
    services.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return createSuccessResponse(users.map(mapUserProfile), {
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  });
}

async function createInitialQuotaLedgers(
  tx: Parameters<Parameters<AppServices['prisma']['$transaction']>[0]>[0],
  userId: string,
  videoInit: number,
  oralInit: number,
): Promise<void> {
  if (videoInit > 0) {
    await tx.quotaLedger.create({
      data: {
        userId, quotaKind: 'VIDEO', idempotencyKey: `admin-init:${userId}`,
        action: 'ADMIN_ADJUST', deltaVideos: videoInit, balanceAfter: videoInit, reason: '管理员开户初始视频次数',
      },
    });
  }
  if (oralInit > 0) {
    await tx.quotaLedger.create({
      data: {
        userId, quotaKind: 'ORAL_EDIT', idempotencyKey: `admin-init-oral:${userId}`,
        action: 'ADMIN_ADJUST', deltaVideos: oralInit, balanceAfter: oralInit, reason: '管理员开户初始口播剪辑次数',
      },
    });
  }
}

async function handleAdminCreateUser(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  await requireAdminUser(services, request);
  const body = parseBody(AdminCreateUserInputSchema, request.body);
  const username = body.username.trim().toLowerCase();
  if (await services.prisma.user.findUnique({ where: { username } })) {
    throw new AppError('USERNAME_TAKEN');
  }
  const passwordHash = await hashPassword(body.password);
  const created = await runSerializedDbWrite(services.prisma, () =>
    services.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username,
          displayName: body.displayName.trim(),
          passwordHash,
          role: body.role,
          status: 'ACTIVE',
          videoQuotaRemaining: body.videoQuotaInitial,
          videoQuotaUnlimited: body.videoQuotaUnlimited,
          oralEditQuotaRemaining: body.oralEditQuotaInitial,
          oralEditQuotaUnlimited: body.oralEditQuotaUnlimited,
          maxConcurrency: body.maxConcurrency,
          expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        },
      });
      await createInitialQuotaLedgers(tx, user.id, body.videoQuotaInitial, body.oralEditQuotaInitial);
      return user;
    }),
  );
  return reply.status(201).send(createSuccessResponse(mapUserProfile(created)));
}

async function handlePatchUser(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(AdminUpdateUserInputSchema, request.body);
  const existing = await services.prisma.user.findUnique({ where: { id } });
  if (!existing) throw new AppError('USER_NOT_FOUND');
  const newHash = body.newPassword ? await hashPassword(body.newPassword) : undefined;
  const shouldBumpSession = newHash !== undefined || body.status === 'SUSPENDED';
  const updated = await services.prisma.user.update({
    where: { id },
    data: {
      ...(body.displayName !== undefined ? { displayName: body.displayName.trim() } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.maxConcurrency !== undefined ? { maxConcurrency: body.maxConcurrency } : {}),
      ...(body.expiresAt !== undefined
        ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
        : {}),
      ...(newHash !== undefined ? { passwordHash: newHash } : {}),
      ...(shouldBumpSession ? { sessionVersion: { increment: 1 } } : {}),
    },
  });
  return createSuccessResponse(mapUserProfile(updated));
}

async function handleDeleteUser(services: AppServices, request: FastifyRequest) {
  const { user: actor } = await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  if (id === actor.id) throw new AppError('FORBIDDEN', '不能删除当前登录的管理员账号。');
  const existing = await services.prisma.user.findUnique({ where: { id } });
  if (!existing) throw new AppError('USER_NOT_FOUND');
  await services.prisma.user.delete({ where: { id } });
  return createSuccessResponse({ deleted: true });
}

async function handleAdjustVideoQuota(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(AdminAdjustVideoQuotaInputSchema, request.body);
  await services.quota.adminAdjustVideos({
    userId: id,
    quotaKind: body.quotaKind,
    idempotencyKey: `admin-adjust:${id}:${crypto.randomUUID()}`,
    mode: body.mode,
    amount: body.amount,
    unlimited: body.unlimited,
    reason: body.reason,
  });
  const updated = await services.prisma.user.findUnique({ where: { id } });
  if (!updated) throw new AppError('USER_NOT_FOUND');
  return createSuccessResponse(mapUserProfile(updated));
}

export function registerAdminRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/admin/users', (req) => handleListUsers(services, req));
  app.post('/api/v1/admin/users', (req, rep) => handleAdminCreateUser(services, req, rep));
  app.patch('/api/v1/admin/users/:id', (req) => handlePatchUser(services, req));
  app.delete('/api/v1/admin/users/:id', (req) => handleDeleteUser(services, req));
  app.post('/api/v1/admin/users/:id/video-quota', (req) => handleAdjustVideoQuota(services, req));
  registerAdminBrandingRoutes(app, services);
}
