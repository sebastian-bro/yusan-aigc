// Fastify 5 application factory wiring security plugins, error handling, and all v1 routes.
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppServices } from './app-context.js';
import { createCorsDelegator, registerCsrfGuard } from './plugins/csrf-guard.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerSecurityHeaders } from './plugins/security-headers.js';
import { registerAdminRoutes } from './routes/admin.routes.js';
import { registerAssetRoutes } from './routes/asset.routes.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import { registerCatalogRoutes } from './routes/catalog.routes.js';
import { registerChannelRoutes } from './routes/channel.routes.js';
import { registerHealthRoutes } from './routes/health.routes.js';
import { registerMediaRoutes } from './routes/media.routes.js';
import { registerPurgeRoutes } from './routes/purge.routes.js';
import { registerQuotaRoutes } from './routes/quota.routes.js';
import { registerVoiceRoutes } from './routes/voice.routes.js';
import { registerWorkflowRoutes } from './routes/workflow.routes.js';
import { createLoggerOptions } from './services/logger.js';

export async function buildApp(services: AppServices): Promise<FastifyInstance> {
  const app = Fastify({
    logger: createLoggerOptions(services.env.LOG_LEVEL),
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  const originConfig = {
    webPort: services.env.WEB_PORT,
    apiPort: services.env.resolvedPort,
    appBaseUrl: services.env.APP_BASE_URL,
  };
  await app.register(cors, { delegator: createCorsDelegator(originConfig) });
  await app.register(rateLimit, { max: 180, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: services.env.uploadMaxBytes, files: 1 } });

  registerSecurityHeaders(app);
  registerCsrfGuard(app, originConfig);
  registerErrorHandler(app);
  registerHealthRoutes(app, services);
  registerAuthRoutes(app, services);
  registerCatalogRoutes(app, services);
  registerAssetRoutes(app, services);
  registerMediaRoutes(app, services);
  registerVoiceRoutes(app, services);
  registerWorkflowRoutes(app, services);
  registerQuotaRoutes(app, services);
  registerChannelRoutes(app, services);
  registerAdminRoutes(app, services);
  registerPurgeRoutes(app, services);

  return app;
}
