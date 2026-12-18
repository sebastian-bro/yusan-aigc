// Public template-scoped menu catalog routes and admin menu/template CRUD routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createSuccessResponse,
  summarizeVideoModelCapabilities,
  UpsertMenuGroupInputSchema,
  UpsertMenuItemInputSchema,
  UpsertVideoTemplateInputSchema,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapChannelDto } from '../lib/mappers-user.js';
import {
  mapMenuGroupDto,
  mapMenuItemDto,
  mapVideoTemplateDto,
} from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { parseBody, requireAdminUser } from '../plugins/auth-guard.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });

async function handleGetCatalog(services: AppServices) {
  const [groups, templates, videoChannels] = await Promise.all([
    services.prisma.menuGroup.findMany({
      where: { enabled: true },
      include: { items: { where: { enabled: true }, orderBy: { sortOrder: 'asc' } } },
      orderBy: { sortOrder: 'asc' },
    }),
    services.prisma.videoTemplate.findMany({
      where: { enabled: true },
      orderBy: { sortOrder: 'asc' },
    }),
    services.prisma.aiChannel.findMany({
      where: { capability: 'VIDEO', enabled: true },
      orderBy: { weight: 'desc' },
    }),
  ]);
  return createSuccessResponse({
    groups: groups.map(mapMenuGroupDto),
    templates: templates.map(mapVideoTemplateDto),
    videoCapabilities: summarizeVideoModelCapabilities(videoChannels.map(mapChannelDto)),
  });
}

async function handleAdminListMenus(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const groups = await services.prisma.menuGroup.findMany({
    include: { items: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { sortOrder: 'asc' },
  });
  return createSuccessResponse(groups.map(mapMenuGroupDto));
}

async function handleCreateMenuGroup(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  await requireAdminUser(services, request);
  const body = parseBody(UpsertMenuGroupInputSchema, request.body);
  const created = await services.prisma.menuGroup.create({ data: body });
  return reply.status(201).send(createSuccessResponse(mapMenuGroupDto(created)));
}

async function handleUpdateMenuGroup(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(UpsertMenuGroupInputSchema.partial(), request.body);
  const existing = await services.prisma.menuGroup.findUnique({ where: { id } });
  if (!existing) throw new AppError('NOT_FOUND');
  const updated = await services.prisma.menuGroup.update({ where: { id }, data: body });
  return createSuccessResponse(mapMenuGroupDto(updated));
}

async function handleDeleteMenuGroup(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await services.prisma.menuGroup.delete({ where: { id } }).catch(() => {
    throw new AppError('NOT_FOUND');
  });
  return createSuccessResponse({ deleted: true });
}

async function handleCreateMenuItem(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  await requireAdminUser(services, request);
  const body = parseBody(UpsertMenuItemInputSchema, request.body);
  const created = await services.prisma.menuItem.create({
    data: {
      groupId: body.groupId,
      dimension: body.dimension,
      code: body.code,
      label: body.label,
      subtitle: body.subtitle,
      icon: body.icon,
      badge: body.badge,
      promptFragment: body.promptFragment,
      negativeFragment: body.negativeFragment,
      applicableTemplateSlugs: toInputJson(body.applicableTemplateSlugs),
      recommendedParams: toInputJson(body.recommendedParams),
      sortOrder: body.sortOrder,
      enabled: body.enabled,
    },
  });
  return reply.status(201).send(createSuccessResponse(mapMenuItemDto(created)));
}

async function handleUpdateMenuItem(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(UpsertMenuItemInputSchema.partial(), request.body);
  const existing = await services.prisma.menuItem.findUnique({ where: { id } });
  if (!existing) throw new AppError('MENU_ITEM_NOT_FOUND');
  const updated = await services.prisma.menuItem.update({
    where: { id },
    data: {
      ...(body.groupId !== undefined ? { groupId: body.groupId } : {}),
      ...(body.dimension !== undefined ? { dimension: body.dimension } : {}),
      ...(body.code !== undefined ? { code: body.code } : {}),
      ...(body.label !== undefined ? { label: body.label } : {}),
      ...(body.subtitle !== undefined ? { subtitle: body.subtitle } : {}),
      ...(body.icon !== undefined ? { icon: body.icon } : {}),
      ...(body.badge !== undefined ? { badge: body.badge } : {}),
      ...(body.promptFragment !== undefined ? { promptFragment: body.promptFragment } : {}),
      ...(body.negativeFragment !== undefined ? { negativeFragment: body.negativeFragment } : {}),
      ...(body.applicableTemplateSlugs !== undefined
        ? { applicableTemplateSlugs: toInputJson(body.applicableTemplateSlugs) }
        : {}),
      ...(body.recommendedParams !== undefined
        ? { recommendedParams: toInputJson(body.recommendedParams) }
        : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
    },
  });
  return createSuccessResponse(mapMenuItemDto(updated));
}

async function handleDeleteMenuItem(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await services.prisma.menuItem.delete({ where: { id } }).catch(() => {
    throw new AppError('MENU_ITEM_NOT_FOUND');
  });
  return createSuccessResponse({ deleted: true });
}

async function handleAdminListTemplates(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const rows = await services.prisma.videoTemplate.findMany({ orderBy: { sortOrder: 'asc' } });
  return createSuccessResponse(rows.map(mapVideoTemplateDto));
}

async function handleCreateTemplate(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  await requireAdminUser(services, request);
  const body = parseBody(UpsertVideoTemplateInputSchema, request.body);
  const created = await services.prisma.videoTemplate.create({
    data: {
      slug: body.slug,
      name: body.name,
      category: body.category,
      tagline: body.tagline,
      coverTheme: body.coverTheme,
      styleGuideSummary: body.styleGuideSummary,
      suggestedStructureMode: body.suggestedStructureMode,
      videoCostCount: body.videoCostCount,
      defaultBusinessNamePlaceholder: body.defaultBusinessNamePlaceholder,
      defaultProductPlaceholder: body.defaultProductPlaceholder,
      defaultHookPlaceholder: body.defaultHookPlaceholder,
      fullSkillMd: body.fullSkillMd,
      shortRule: body.shortRule,
      enabled: body.enabled,
      sortOrder: body.sortOrder,
    },
  });
  return reply.status(201).send(createSuccessResponse(mapVideoTemplateDto(created)));
}

async function handleUpdateTemplate(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(UpsertVideoTemplateInputSchema.partial(), request.body);
  const existing = await services.prisma.videoTemplate.findUnique({ where: { id } });
  if (!existing) throw new AppError('TEMPLATE_NOT_FOUND');
  const updated = await services.prisma.videoTemplate.update({
    where: { id },
    data: {
      ...(body.slug !== undefined ? { slug: body.slug } : {}),
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.category !== undefined ? { category: body.category } : {}),
      ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
      ...(body.coverTheme !== undefined ? { coverTheme: body.coverTheme } : {}),
      ...(body.styleGuideSummary !== undefined ? { styleGuideSummary: body.styleGuideSummary } : {}),
      ...(body.suggestedStructureMode !== undefined ? { suggestedStructureMode: body.suggestedStructureMode } : {}),
      ...(body.videoCostCount !== undefined ? { videoCostCount: body.videoCostCount } : {}),
      ...(body.defaultBusinessNamePlaceholder !== undefined ? { defaultBusinessNamePlaceholder: body.defaultBusinessNamePlaceholder } : {}),
      ...(body.defaultProductPlaceholder !== undefined ? { defaultProductPlaceholder: body.defaultProductPlaceholder } : {}),
      ...(body.defaultHookPlaceholder !== undefined ? { defaultHookPlaceholder: body.defaultHookPlaceholder } : {}),
      ...(body.fullSkillMd !== undefined ? { fullSkillMd: body.fullSkillMd } : {}),
      ...(body.shortRule !== undefined ? { shortRule: body.shortRule } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
    },
  });
  return createSuccessResponse(mapVideoTemplateDto(updated));
}

async function handleDeleteTemplate(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await services.prisma.videoTemplate.delete({ where: { id } }).catch(() => {
    throw new AppError('TEMPLATE_NOT_FOUND');
  });
  return createSuccessResponse({ deleted: true });
}

export function registerCatalogRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/catalog/menus', () => handleGetCatalog(services));
  app.get('/api/v1/admin/menus/groups', (req) => handleAdminListMenus(services, req));
  app.post('/api/v1/admin/menus/groups', (req, rep) => handleCreateMenuGroup(services, req, rep));
  app.patch('/api/v1/admin/menus/groups/:id', (req) => handleUpdateMenuGroup(services, req));
  app.put('/api/v1/admin/menus/groups/:id', (req) => handleUpdateMenuGroup(services, req));
  app.delete('/api/v1/admin/menus/groups/:id', (req) => handleDeleteMenuGroup(services, req));
  app.post('/api/v1/admin/menus/items', (req, rep) => handleCreateMenuItem(services, req, rep));
  app.patch('/api/v1/admin/menus/items/:id', (req) => handleUpdateMenuItem(services, req));
  app.put('/api/v1/admin/menus/items/:id', (req) => handleUpdateMenuItem(services, req));
  app.delete('/api/v1/admin/menus/items/:id', (req) => handleDeleteMenuItem(services, req));
  app.get('/api/v1/admin/templates', (req) => handleAdminListTemplates(services, req));
  app.post('/api/v1/admin/templates', (req, rep) => handleCreateTemplate(services, req, rep));
  app.patch('/api/v1/admin/templates/:id', (req) => handleUpdateTemplate(services, req));
  app.delete('/api/v1/admin/templates/:id', (req) => handleDeleteTemplate(services, req));
}
