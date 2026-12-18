// Admin overview statistics, site branding configuration, and multipart Logo upload routes.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  CHANNEL_CAPABILITIES,
  createSuccessResponse,
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  UpdateSiteBrandingInputSchema,
  type AdminOverviewStats,
  type ChannelCapability,
} from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapSiteBrandingDto } from '../lib/mappers-user.js';
import { parseBody, requireAdminUser } from '../plugins/auth-guard.js';

function startOfTodayUtc(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

async function handleAdminOverview(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const todayStart = startOfTodayUtc();
  const [todayVideos, totalVideos, users, channels] = await Promise.all([
    services.prisma.workflow.count({ where: { createdAt: { gte: todayStart } } }),
    services.prisma.workflow.count(),
    services.prisma.user.findMany({
      select: { status: true, videoQuotaRemaining: true, videoQuotaUsed: true },
    }),
    services.prisma.aiChannel.findMany(),
  ]);
  const enabledChannels = channels.filter((c) => c.enabled);
  const healthyChannels = enabledChannels.filter((c) => c.healthStatus !== 'CIRCUIT_OPEN');
  const channelAvailabilityPct =
    enabledChannels.length > 0
      ? Math.round((healthyChannels.length / enabledChannels.length) * 1000) / 10
      : 100;
  const enabledChannelsByCapability = Object.fromEntries(
    CHANNEL_CAPABILITIES.map((cap) => [
      cap,
      enabledChannels.filter((c) => c.capability === cap).length,
    ]),
  ) as Record<ChannelCapability, number>;
  const overview: AdminOverviewStats = {
    todayVideos,
    totalVideos,
    totalUsers: users.length,
    activeUsers: users.filter((u) => u.status === 'ACTIVE').length,
    channelAvailabilityPct,
    enabledChannelsByCapability,
    totalQuotaRemaining: users.reduce((sum, u) => sum + u.videoQuotaRemaining, 0),
    totalQuotaUsed: users.reduce((sum, u) => sum + u.videoQuotaUsed, 0),
  };
  return createSuccessResponse(overview);
}

async function handleGetBranding(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const cfg = await services.prisma.siteBranding.findUnique({ where: { id: 'default' } });
  if (!cfg) throw new AppError('SYSTEM_NOT_INITIALIZED');
  return createSuccessResponse(mapSiteBrandingDto(cfg));
}

async function handleUpdateBranding(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const body = parseBody(UpdateSiteBrandingInputSchema, request.body);
  const updated = await services.prisma.siteBranding.upsert({
    where: { id: 'default' },
    update: {
      ...(body.siteName !== undefined ? { siteName: body.siteName } : {}),
      ...(body.siteSubtitle !== undefined ? { siteSubtitle: body.siteSubtitle } : {}),
      ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
      ...(body.defaultThemeMode !== undefined ? { defaultThemeMode: body.defaultThemeMode } : {}),
      ...(body.defaultThemePalette !== undefined ? { defaultThemePalette: body.defaultThemePalette } : {}),
      ...(body.footerText !== undefined ? { footerText: body.footerText } : {}),
    },
    create: {
      id: 'default',
      initialized: true,
      siteName: body.siteName ?? DEFAULT_SITE_NAME,
      siteSubtitle: body.siteSubtitle ?? DEFAULT_SITE_SUBTITLE,
      logoUrl: body.logoUrl ?? null,
      defaultThemeMode: body.defaultThemeMode ?? 'system',
      defaultThemePalette: body.defaultThemePalette ?? 'vermilion',
      footerText: body.footerText ?? '',
    },
  });
  return createSuccessResponse(mapSiteBrandingDto(updated));
}

async function handleUploadLogo(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const part = await request.file();
  if (!part) throw new AppError('VALIDATION_ERROR', '请选择需要上传的网站 Logo 图片。');
  const buffer = await part.toBuffer();
  const uploaded = await services.storage.uploadValidatedLogo(part.filename, buffer);
  const updated = await services.prisma.siteBranding.upsert({
    where: { id: 'default' },
    update: { logoUrl: uploaded.publicUrl },
    create: { id: 'default', initialized: true, logoUrl: uploaded.publicUrl },
  });
  return createSuccessResponse({
    logoUrl: uploaded.publicUrl,
    branding: mapSiteBrandingDto(updated),
  });
}

export function registerAdminBrandingRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/admin/overview', (req) => handleAdminOverview(services, req));
  app.get('/api/v1/admin/branding', (req) => handleGetBranding(services, req));
  app.patch('/api/v1/admin/branding', (req) => handleUpdateBranding(services, req));
  app.post('/api/v1/admin/branding/logo', (req) => handleUploadLogo(services, req));
}
