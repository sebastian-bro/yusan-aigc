// Unified production API entrypoint powered by SQLite WAL, independent media/secret dirs, and real worker.
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { AiHubRouter } from '@yusan/ai-hub';
import { buildApp } from './app.js';
import type { AppServices } from './app-context.js';
import { createPrismaClient } from './lib/prisma.js';
import { IoRedisStore, type RedisStore } from './lib/redis.js';
import { setActiveRuntimePort } from './plugins/csrf-guard.js';
import { PrismaAuthRepository, RedisRevocationStore } from './repositories/auth.repository.js';
import {
  PrismaPurgeDatabaseAdapter,
  RedisPurgeCacheAdapter,
} from './repositories/purge.repository.js';
import { PrismaQuotaRepository } from './repositories/quota.repository.js';
import { InProcessQueueService } from './standalone/in-process-queue.js';
import { LocalEventRedisStore } from './standalone/local-redis.js';
import { LocalDiskStorageService } from './standalone/local-storage.js';
import { listenDualStack, startAppWithPortLock } from './standalone/port-lock.js';
import {
  initializeSqliteDatabase,
  resolveSqliteDbPath,
  toSqliteFileUrl,
} from './standalone/sqlite-database.js';
import { seedOralEditPresets } from './seed/oral-presets.js';
import { runSeed } from './seed/run-seed.js';
import { AuthService } from './services/auth.service.js';
import { ChannelService } from './services/channel.service.js';
import { CreativeAssistService } from './services/creative.service.js';
import { loadApiEnv, parseDurationToSeconds, type ApiEnv } from './services/env.js';
import { OralEditService } from './services/oral-edit.service.js';
import { PurgeService } from './services/purge.service.js';
import { BullQueueService, type QueuePort } from './services/queue.service.js';
import { QuotaService } from './services/quota.service.js';
import { S3StorageService, type StoragePort } from './services/storage.service.js';
import { VoiceService } from './services/voice.service.js';

export interface RuntimeServicesHandle {
  services: AppServices;
  close: () => Promise<void>;
}

export async function ensureSeeded(prisma: PrismaClient): Promise<void> {
  const branding = await prisma.siteBranding.findUnique({
    where: { id: 'default' },
    select: { id: true },
  });
  if (!branding) {
    await runSeed(prisma);
    return;
  }
  const oralPresetCount = await prisma.oralEditPreset.count();
  if (oralPresetCount === 0) {
    await seedOralEditPresets(prisma);
  }
}

function createStorageAdapter(env: ApiEnv): StoragePort {
  if (env.S3_ENDPOINT) {
    return new S3StorageService({
      endpoint: env.S3_ENDPOINT,
      publicUrl: env.S3_PUBLIC_URL,
      region: env.S3_REGION,
      bucket: env.S3_BUCKET,
      accessKey: env.S3_ACCESS_KEY,
      secretKey: env.S3_SECRET_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      uploadMaxBytes: env.uploadMaxBytes,
    });
  }
  return new LocalDiskStorageService(path.join(env.DATA_DIR, 'media'), env.uploadMaxBytes);
}

function createQueueAdapter(
  env: ApiEnv,
  prisma: PrismaClient,
  redis: RedisStore,
  storage: StoragePort,
): QueuePort {
  if (env.REDIS_URL) {
    return new BullQueueService(env.REDIS_URL, env.BULL_PREFIX);
  }
  return new InProcessQueueService({ prisma, redis, storage, env });
}

function assembleDomainServices(
  env: ApiEnv,
  prisma: PrismaClient,
  redis: RedisStore,
  storage: StoragePort,
  queue: QueuePort,
): AppServices {
  const auth = new AuthService(new PrismaAuthRepository(prisma), new RedisRevocationStore(redis), {
    jwtSecret: env.JWT_SECRET,
    jwtExpiresInSeconds: parseDurationToSeconds(env.JWT_EXPIRES_IN),
  });
  const quota = new QuotaService(new PrismaQuotaRepository(prisma));
  const channels = new ChannelService(prisma, env.ENCRYPTION_MASTER_KEY);
  const aiHub = new AiHubRouter({ channelProvider: () => channels.getActiveHubChannels() });
  const voices = new VoiceService(prisma, storage, aiHub);
  const creative = new CreativeAssistService(channels, storage);
  const oralEdit = new OralEditService({ prisma, storage, quota, channels, aiHub, env });
  const purgeQueue = {
    removeUserJobs: async (userId: string) =>
      oralEdit.cancelUserRenders(userId) + (await queue.removeUserJobs(userId)),
    drainAndObliterate: async () =>
      oralEdit.cancelAllRenders() + (await queue.drainAndObliterate()),
  };
  const purge = new PurgeService({
    db: new PrismaPurgeDatabaseAdapter(prisma),
    queue: purgeQueue,
    storage,
    cache: new RedisPurgeCacheAdapter(redis),
  });
  return { env, prisma, redis, auth, quota, storage, queue, channels, aiHub, voices, creative, oralEdit, purge };
}

export async function createRuntimeServices(
  rawEnv: Record<string, string | undefined> = process.env,
): Promise<RuntimeServicesHandle> {
  const env = loadApiEnv(rawEnv);
  const dbFilePath = resolveSqliteDbPath(env.DATA_DIR, env.DATABASE_URL);
  const prisma = createPrismaClient(toSqliteFileUrl(dbFilePath));
  try {
    await initializeSqliteDatabase(prisma, {
      dbFilePath,
      backupsDir: path.join(env.DATA_DIR, 'backups'),
    });
    await ensureSeeded(prisma);
    const redis: RedisStore = env.REDIS_URL
      ? new IoRedisStore(env.REDIS_URL, env.REDIS_PREFIX)
      : new LocalEventRedisStore(env.REDIS_PREFIX);
    const storage = createStorageAdapter(env);
    const queue = createQueueAdapter(env, prisma, redis, storage);
    const services = assembleDomainServices(env, prisma, redis, storage, queue);
    await services.oralEdit.recoverStaleProjects();
    const close = async (): Promise<void> => {
      await services.oralEdit.close().catch(() => undefined);
      await queue.close().catch(() => undefined);
      await redis.quit().catch(() => undefined);
      await prisma.$disconnect().catch(() => undefined);
    };
    return { services, close };
  } catch (err) {
    await prisma.$disconnect().catch(() => undefined);
    throw err;
  }
}

async function startServer(): Promise<void> {
  const { services, close } = await createRuntimeServices();
  const app = await buildApp(services);
  if (services.env.ephemeralSecrets) {
    app.log.warn(
      { secretFilePath: services.env.secretFilePath },
      '未在环境变量中显式提供全部密钥，已自动加载或持久化独立数据目录中的加密主密钥。',
    );
  }
  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Shutting down yusan-api');
    setActiveRuntimePort(null);
    await app.close();
    await close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  if (services.env.explicitApiPort !== null && services.env.explicitPort === null) {
    await listenDualStack(app, {
      host: services.env.HOST,
      port: services.env.explicitApiPort,
    });
    setActiveRuntimePort(services.env.explicitApiPort);
    app.log.info(`API listening at http://localhost:${services.env.explicitApiPort}`);
    return;
  }
  const bound = await startAppWithPortLock(app, {
    dataDir: services.env.DATA_DIR,
    host: services.env.HOST,
    explicitPort: services.env.explicitPort,
  });
  setActiveRuntimePort(bound.port);
  app.log.info(
    { port: bound.port, mode: bound.mode, dualStack: bound.dualStack, lockFile: bound.lockFile },
    `Service listening at http://localhost:${bound.port}`,
  );
}

const isEntry =
  process.argv[1] !== undefined &&
  /src[/\\]index\.ts$|dist[/\\]index\.js$/.test(process.argv[1]);

if (isEntry) {
  startServer().catch((err: unknown) => {
    console.error('[yusan-api] Fatal startup error:', err);
    process.exit(1);
  });
}
