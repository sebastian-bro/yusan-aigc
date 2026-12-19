// User-owned workflow listing, detail, metadata update, deletion, and Redis Pub/Sub SSE progress routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createSuccessResponse, PaginationQuerySchema, runSerializedDbWrite } from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapWorkflowDetail, mapWorkflowSummary } from '../lib/mappers-workflow.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { registerWorkflowActionRoutes } from './workflow-actions.routes.js';
import { registerWorkflowCreativeRoutes } from './workflow-creative.routes.js';
import { registerWorkflowImageRoutes } from './workflow-images.routes.js';
import { registerWorkflowSubmitRoutes } from './workflow-submit.routes.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const ListWfQuerySchema = PaginationQuerySchema.extend({
  status: z.string().min(1).optional(),
  starred: z.coerce.boolean().optional(),
  unseen: z.coerce.boolean().optional(),
});
const PatchWfSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  unseen: z.boolean().optional(),
  starred: z.boolean().optional(),
});

async function loadWorkflowAssets(services: AppServices, userId: string, rawIds: unknown) {
  const parsed = z.array(z.string()).safeParse(rawIds);
  if (!parsed.success || parsed.data.length === 0) return [];
  return services.prisma.mediaAsset.findMany({ where: { id: { in: parsed.data }, userId } });
}

async function handleListWorkflows(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const query = parseBody(ListWfQuerySchema, request.query ?? {});
  const where = {
    userId: user.id,
    ...(query.status ? { status: query.status } : {}),
    ...(query.starred !== undefined ? { starred: query.starred } : {}),
    ...(query.unseen !== undefined ? { unseen: query.unseen } : {}),
  };
  const [total, rows] = await Promise.all([
    services.prisma.workflow.count({ where }),
    services.prisma.workflow.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return createSuccessResponse(rows.map(mapWorkflowSummary), {
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  });
}

async function handleGetWorkflow(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const workflow = await services.prisma.workflow.findFirst({
    where: { id, userId: user.id },
    include: { jobs: { orderBy: [{ segmentIndex: 'asc' }, { createdAt: 'asc' }] } },
  });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  const assets = await loadWorkflowAssets(services, user.id, workflow.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(workflow, assets));
}

async function handlePatchWorkflow(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(PatchWfSchema, request.body);
  const existing = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!existing) throw new AppError('WORKFLOW_NOT_FOUND');
  const updated = await services.prisma.workflow.update({
    where: { id },
    data: body,
    include: { jobs: { orderBy: [{ segmentIndex: 'asc' }, { createdAt: 'asc' }] } },
  });
  const assets = await loadWorkflowAssets(services, user.id, updated.sourceAssetIds);
  return createSuccessResponse(mapWorkflowDetail(updated, assets));
}

const ACTIVE_DELETE_BLOCKED_STATUSES = ['QUEUED', 'PROCESSING'];

async function handleDeleteWorkflow(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await runSerializedDbWrite(services.prisma, () =>
    services.prisma.$transaction(async (tx) => {
      const existing = await tx.workflow.findFirst({
        where: { id, userId: user.id },
        select: { id: true, status: true },
      });
      if (!existing) throw new AppError('WORKFLOW_NOT_FOUND');
      if (ACTIVE_DELETE_BLOCKED_STATUSES.includes(existing.status)) {
        throw new AppError('WORKFLOW_INVALID_STATE', '任务正在生成中，请先取消任务后再删除。');
      }
      const deleted = await tx.workflow.deleteMany({
        where: { id, userId: user.id, status: { notIn: ACTIVE_DELETE_BLOCKED_STATUSES } },
      });
      if (deleted.count === 0) {
        throw new AppError('WORKFLOW_INVALID_STATE', '任务正在生成中，请先取消任务后再删除。');
      }
    }),
  );
  await services.storage.deletePrefix(`users/${user.id}/outputs/${id}/`).catch(() => 0);
  return createSuccessResponse({ deleted: true });
}

function safeWriteSse(raw: FastifyReply['raw'], chunk: string): boolean {
  if (raw.writableEnded || raw.destroyed) return false;
  try {
    raw.write(chunk);
    return true;
  } catch {
    return false;
  }
}

async function handleWorkflowEventsSse(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const workflow = await services.prisma.workflow.findFirst({ where: { id, userId: user.id } });
  if (!workflow) throw new AppError('WORKFLOW_NOT_FOUND');
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const initial = JSON.stringify({
    workflowId: workflow.id,
    status: workflow.status,
    stage: 'CONNECTED',
    progress: workflow.progress,
    messageZh: '已连接实时进度频道',
    outputUrl: workflow.finalVideoUrl ?? undefined,
    coverUrl: workflow.coverUrl ?? undefined,
    timestamp: new Date().toISOString(),
  });
  safeWriteSse(raw, `data: ${initial}\n\n`);
  const subscriber = services.redis.createSubscriber();
  const channel = `${services.env.REDIS_PREFIX}wf:${workflow.id}`;
  await subscriber.subscribe(channel);
  subscriber.on('message', (_chan, msg) => {
    safeWriteSse(raw, `data: ${msg}\n\n`);
  });
  const heartbeat = setInterval(() => {
    safeWriteSse(raw, ': heartbeat\n\n');
  }, 15000);
  request.raw.on('close', () => {
    clearInterval(heartbeat);
    void subscriber.unsubscribe(channel).finally(() => subscriber.quit());
  });
}

export function registerWorkflowRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/workflows', (req) => handleListWorkflows(services, req));
  app.get('/api/v1/workflows/:id', (req) => handleGetWorkflow(services, req));
  app.patch('/api/v1/workflows/:id', (req) => handlePatchWorkflow(services, req));
  app.delete('/api/v1/workflows/:id', (req) => handleDeleteWorkflow(services, req));
  app.get('/api/v1/workflows/:id/events', (req, rep) => handleWorkflowEventsSse(services, req, rep));
  registerWorkflowCreativeRoutes(app, services);
  registerWorkflowImageRoutes(app, services);
  registerWorkflowSubmitRoutes(app, services);
  registerWorkflowActionRoutes(app, services);
}
