// Self-contained local sandbox Fastify server running on 127.0.0.1:13101 without Docker.
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { createCorsDelegator, registerCsrfGuard } from '../plugins/csrf-guard.js';
import { registerErrorHandler } from '../plugins/error-handler.js';
import { registerSecurityHeaders } from '../plugins/security-headers.js';
import { createLoggerOptions } from '../services/logger.js';
import { registerSandboxAdminAndPurgeRoutes } from './routes-admin-purge.js';
import { registerSandboxAssetRoutes } from './routes-assets.js';
import { registerSandboxCoreRoutes } from './routes-core.js';
import { registerSandboxQuotaAndChannelRoutes } from './routes-quota-channel.js';
import { registerSandboxVoiceRoutes } from './routes-voices.js';
import { registerSandboxWorkflowRoutes } from './routes-workflow.js';
import { createSeededSandboxStore } from './seed.js';

export async function buildSandboxApp(
  publicBaseUrl = '',
  options?: { uninitialized?: boolean },
): Promise<FastifyInstance> {
  const store = await createSeededSandboxStore(publicBaseUrl, options);
  const app = Fastify({
    logger: createLoggerOptions(process.env.LOG_LEVEL ?? 'info'),
    bodyLimit: 4 * 1024 * 1024,
  });

  await app.register(cors, { delegator: createCorsDelegator() });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(multipart, { limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

  registerSecurityHeaders(app);
  registerCsrfGuard(app);
  registerErrorHandler(app);
  registerSandboxCoreRoutes(app, store);
  registerSandboxAssetRoutes(app, store);
  registerSandboxVoiceRoutes(app, store);
  registerSandboxWorkflowRoutes(app, store);
  registerSandboxQuotaAndChannelRoutes(app, store);
  registerSandboxAdminAndPurgeRoutes(app, store);
  return app;
}

async function startSandboxServer(): Promise<void> {
  const host = process.env.HOST ?? '127.0.0.1';
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? 13101);
  const displayUrl = `http://${host}:${port}`;
  const app = await buildSandboxApp('');
  const shutdown = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
  await app.listen({ host, port });
  console.log(`[yusan-sandbox] API ready at ${displayUrl}`);
  console.log('[yusan-sandbox] Admin: admin / Admin123456!');
  console.log('[yusan-sandbox] User1: laozhao / User123456! (30 videos)');
  console.log('[yusan-sandbox] User2: hongda / User123456! (50 videos)');
}

const isDirectEntry =
  process.argv[1] !== undefined && /sandbox[/\\]server\.(ts|js)$/.test(process.argv[1]);

if (isDirectEntry) {
  startSandboxServer().catch((err: unknown) => {
    console.error('[yusan-sandbox] Startup failed:', err);
    process.exit(1);
  });
}
