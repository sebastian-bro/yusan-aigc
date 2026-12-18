// Production runtime entrypoint constructing services, starting Fastify, and handling graceful shutdown.
import { AiHubRouter } from '@yusan/ai-hub';
import { buildApp } from './app.js';
import type { AppServices } from './app-context.js';
import { createPrismaClient } from './lib/prisma.js';
import { IoRedisStore } from './lib/redis.js';
import { PrismaAuthRepository, RedisRevocationStore } from './repositories/auth.repository.js';
import {
  PrismaPurgeDatabaseAdapter,
  RedisPurgeCacheAdapter,
} from './repositories/purge.repository.js';
import { PrismaQuotaRepository } from './repositories/quota.repository.js';
import { AuthService } from './services/auth.service.js';
import { ChannelService } from './services/channel.service.js';
import { CreativeAssistService } from './services/creative.service.js';
import { loadApiEnv, parseDurationToSeconds } from './services/env.js';
import { PurgeService } from './services/purge.service.js';
import { BullQueueService } from './services/queue.service.js';
import { QuotaService } from './services/quota.service.js';
import { S3StorageService } from './services/storage.service.js';
import { VoiceService } from './services/voice.service.js';

export function createRuntimeServices(): AppServices {
  const env = loadApiEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = new IoRedisStore(env.REDIS_URL, env.REDIS_PREFIX);
  const storage = new S3StorageService({
    endpoint: env.S3_ENDPOINT,
    publicUrl: env.S3_PUBLIC_URL,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKey: env.S3_ACCESS_KEY,
    secretKey: env.S3_SECRET_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    uploadMaxBytes: env.uploadMaxBytes,
  });
  const queue = new BullQueueService(env.REDIS_URL, env.BULL_PREFIX);
  const auth = new AuthService(new PrismaAuthRepository(prisma), new RedisRevocationStore(redis), {
    jwtSecret: env.JWT_SECRET,
    jwtExpiresInSeconds: parseDurationToSeconds(env.JWT_EXPIRES_IN),
  });
  const quota = new QuotaService(new PrismaQuotaRepository(prisma));
  const channels = new ChannelService(prisma, env.ENCRYPTION_MASTER_KEY);
  const aiHub = new AiHubRouter({ channelProvider: () => channels.getActiveHubChannels() });
  const voices = new VoiceService(prisma, storage, aiHub);
  const creative = new CreativeAssistService(channels, storage);
  const purge = new PurgeService({
    db: new PrismaPurgeDatabaseAdapter(prisma),
    queue,
    storage,
    cache: new RedisPurgeCacheAdapter(redis),
  });
  return { env, prisma, redis, auth, quota, storage, queue, channels, aiHub, voices, creative, purge };
}

async function startServer(): Promise<void> {
  const services = createRuntimeServices();
  const app = await buildApp(services);
  if (services.env.ephemeralSecrets) {
    app.log.warn(
      { secretFilePath: services.env.secretFilePath },
      '未在环境变量中显式提供全部密钥，已自动加载或持久化独立数据目录中的加密主密钥。',
    );
  }
  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Shutting down yusan-api');
    await app.close();
    await services.queue.close();
    await services.redis.quit();
    await services.prisma.$disconnect();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  await app.listen({ host: services.env.HOST, port: services.env.resolvedPort });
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
