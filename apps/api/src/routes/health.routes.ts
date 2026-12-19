// Health check, sanitized public bootstrap config, and one-time first-boot setup routes.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { createSuccessResponse, InitSetupInputSchema } from '@yusan/shared';
import type { AppServices } from '../app-context.js';
import { toPublicHealthDto, type PublicHealthServices } from '../lib/public-projections.js';
import { parseBody } from '../plugins/auth-guard.js';

function resolveHealthServices(
  services: AppServices,
  dbOk: boolean,
  redisOk: boolean,
): PublicHealthServices {
  const isEmbeddedDb = !services.env.DATABASE_URL;
  const isLocalRedis = !services.env.REDIS_URL;
  const isLocalStorage = !services.env.S3_ENDPOINT;
  return {
    api: 'up',
    database: dbOk ? (isEmbeddedDb ? 'embedded' : 'up') : 'down',
    redis: redisOk ? (isLocalRedis ? 'local' : 'up') : 'down',
    storage: isLocalStorage ? 'local' : 'up',
  };
}

async function handleHealthCheck(services: AppServices, reply: FastifyReply) {
  let dbOk = true;
  let redisOk = true;
  try {
    await services.prisma.$queryRaw`SELECT 1`;
  } catch {
    dbOk = false;
  }
  try {
    await services.redis.ping();
  } catch {
    redisOk = false;
  }
  const ok = dbOk && redisOk;
  return reply.status(ok ? 200 : 503).send(
    createSuccessResponse(
      toPublicHealthDto({
        ok,
        service: 'yusan-api',
        mode: services.env.runtimeMode,
        database: dbOk,
        redis: redisOk,
        services: resolveHealthServices(services, dbOk, redisOk),
      }),
    ),
  );
}

export function registerHealthRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/health', async (_request, reply) => handleHealthCheck(services, reply));

  app.get('/api/v1/bootstrap', async () => {
    const config = await services.auth.getBootstrapConfig();
    return createSuccessResponse(config);
  });

  app.post(
    '/api/v1/setup/init',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = parseBody(InitSetupInputSchema, request.body);
      const session = await services.auth.initializeSystem(body);
      return reply.status(201).send(createSuccessResponse(session));
    },
  );
}
