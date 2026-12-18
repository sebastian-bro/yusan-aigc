// Server emergency CLI executing atomic business purge or factory reset via PurgeService.
import process from 'node:process';
import { createPrismaClient } from '../lib/prisma.js';
import { IoRedisStore } from '../lib/redis.js';
import {
  PrismaPurgeDatabaseAdapter,
  RedisPurgeCacheAdapter,
} from '../repositories/purge.repository.js';
import { loadApiEnv } from '../services/env.js';
import { PurgeService } from '../services/purge.service.js';
import { BullQueueService } from '../services/queue.service.js';
import { S3StorageService } from '../services/storage.service.js';
import { parseOpsPurgeArgs } from './ops-purge-args.js';

export { parseOpsPurgeArgs } from './ops-purge-args.js';

async function runCli(): Promise<void> {
  const { mode, confirmToken } = parseOpsPurgeArgs(process.argv.slice(2));
  const env = loadApiEnv();
  const prisma = createPrismaClient(env.DATABASE_URL);
  const redis = new IoRedisStore(env.REDIS_URL, env.REDIS_PREFIX);
  const queue = new BullQueueService(env.REDIS_URL, env.BULL_PREFIX);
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
  const purgeService = new PurgeService({
    db: new PrismaPurgeDatabaseAdapter(prisma),
    queue,
    storage,
    cache: new RedisPurgeCacheAdapter(redis),
  });
  try {
    const result = await purgeService.executeCliPurge({ mode, confirmToken });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await queue.close();
    await redis.quit();
    await prisma.$disconnect();
  }
}

const isDirectCli =
  process.argv[1] !== undefined &&
  /ops-purge\.(ts|js)$/.test(process.argv[1]);

if (isDirectCli) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : '执行失败';
    console.error(`[ops:purge] ${message}`);
    process.exit(1);
  });
}
