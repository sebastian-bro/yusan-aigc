// Admin-only global 5-capability AI channel CRUD and connectivity test routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  CreateChannelInputSchema,
  createSuccessResponse,
  FetchChannelModelsInputSchema,
  ProbeChannelInputSchema,
  UpdateChannelInputSchema,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { parseBody, requireAdminUser } from '../plugins/auth-guard.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const CapabilityQuerySchema = z.object({ capability: z.string().min(1).optional() });

async function handleListAdminChannels(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const query = parseBody(CapabilityQuerySchema, request.query ?? {});
  const list = await services.channels.listChannels(query.capability);
  return createSuccessResponse(list);
}

async function handleCreateAdminChannel(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  await requireAdminUser(services, request);
  const body = parseBody(CreateChannelInputSchema, request.body);
  const created = await services.channels.createChannel(body);
  return reply.status(201).send(createSuccessResponse(created));
}

async function handleUpdateAdminChannel(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(UpdateChannelInputSchema, request.body);
  const updated = await services.channels.updateChannel(id, body);
  return createSuccessResponse(updated);
}

async function handleDeleteAdminChannel(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await services.channels.deleteChannel(id);
  return createSuccessResponse({ deleted: true });
}

async function handleTestAdminChannel(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const result = await services.channels.testChannelConnectivity(id);
  return createSuccessResponse(result);
}

async function handleProbeAdminChannel(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const body = parseBody(ProbeChannelInputSchema, request.body);
  const result = await services.channels.probeDraftChannel(body);
  return createSuccessResponse(result);
}

async function handleFetchAdminChannelModels(services: AppServices, request: FastifyRequest) {
  await requireAdminUser(services, request);
  const body = parseBody(FetchChannelModelsInputSchema, request.body);
  const result = await services.channels.fetchChannelModels(body);
  return createSuccessResponse(result);
}

export function registerChannelRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/admin/channels', (req) => handleListAdminChannels(services, req));
  app.post('/api/v1/admin/channels', (req, rep) => handleCreateAdminChannel(services, req, rep));
  app.post('/api/v1/admin/channels/probe', (req) => handleProbeAdminChannel(services, req));
  app.post('/api/v1/admin/channels/models', (req) => handleFetchAdminChannelModels(services, req));
  app.patch('/api/v1/admin/channels/:id', (req) => handleUpdateAdminChannel(services, req));
  app.delete('/api/v1/admin/channels/:id', (req) => handleDeleteAdminChannel(services, req));
  app.post('/api/v1/admin/channels/:id/test', (req) => handleTestAdminChannel(services, req));
}
