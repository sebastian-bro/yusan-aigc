// User video-count quota summary and admin global quota ledger routes.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createSuccessResponse, PaginationQuerySchema } from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import { mapLedgerDto } from '../lib/mappers-user.js';
import {
  parseBody,
  requireAdminUser,
  requireAuthenticatedUser,
} from '../plugins/auth-guard.js';

async function handleGetQuota(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const ledgers = await services.prisma.quotaLedger.findMany({
    where: { userId: user.id },
    include: { user: { select: { username: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return createSuccessResponse({
    summary: {
      remaining: user.videoQuotaRemaining,
      frozen: user.videoQuotaFrozen,
      used: user.videoQuotaUsed,
      unlimited: user.videoQuotaUnlimited,
      oralEditRemaining: user.oralEditQuotaRemaining,
      oralEditFrozen: user.oralEditQuotaFrozen,
      oralEditUsed: user.oralEditQuotaUsed,
      oralEditUnlimited: user.oralEditQuotaUnlimited,
      expiresAt: user.expiresAt ? user.expiresAt.toISOString() : null,
    },
    ledgers: ledgers.map(mapLedgerDto),
  });
}

async function handleAdminListLedgers(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const query = parseBody(PaginationQuerySchema, request.query ?? {});
  const [total, rows] = await Promise.all([
    services.prisma.quotaLedger.count(),
    services.prisma.quotaLedger.findMany({
      include: { user: { select: { username: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return createSuccessResponse(rows.map(mapLedgerDto), {
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  });
}

export function registerQuotaRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/quota', (req) => handleGetQuota(services, req));
  app.get('/api/v1/admin/quota/ledger', (req) => handleAdminListLedgers(services, req));
}
