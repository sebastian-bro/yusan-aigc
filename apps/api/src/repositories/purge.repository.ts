// Prisma and Redis adapters implementing PurgeDatabasePort and PurgeCachePort for 11-table atomic purge.
import type { PrismaClient } from '@prisma/client';
import type { RedisStore } from '../lib/redis.js';
import { runSeed } from '../seed/run-seed.js';
import type {
  PurgeCachePort,
  PurgeDatabasePort,
  PurgeUserCredential,
} from '../services/purge.service.js';

export class PrismaPurgeDatabaseAdapter implements PurgeDatabasePort {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async findUserCredential(userId: string): Promise<PurgeUserCredential | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, passwordHash: true },
    });
  }

  async purgeUserRecords(userId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const jobs = await tx.generationJob.deleteMany({ where: { workflow: { userId } } });
      const workflows = await tx.workflow.deleteMany({ where: { userId } });
      const voices = await tx.userVoiceProfile.deleteMany({ where: { userId } });
      const assets = await tx.mediaAsset.deleteMany({ where: { userId } });
      return jobs.count + workflows.count + voices.count + assets.count;
    });
  }

  async truncateBusinessTables(): Promise<number> {
    await this.prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "GenerationJob", "Workflow", "UserVoiceProfile", "MediaAsset", "QuotaLedger" RESTART IDENTITY CASCADE`,
    );
    const nonAdminUsers = await this.prisma.user.deleteMany({
      where: { role: { not: 'ADMIN' } },
    });
    return nonAdminUsers.count + 5;
  }

  async truncateAllTablesAndResetFactory(): Promise<number> {
    await this.prisma.$executeRawUnsafe(
      `TRUNCATE TABLE "GenerationJob", "Workflow", "UserVoiceProfile", "MediaAsset", "AiChannel", "QuotaLedger", "VideoTemplate", "MenuItem", "MenuGroup", "User", "SiteBranding" RESTART IDENTITY CASCADE`,
    );
    await runSeed(this.prisma);
    return 11;
  }
}

export class RedisPurgeCacheAdapter implements PurgeCachePort {
  private readonly redis: RedisStore;

  constructor(redis: RedisStore) {
    this.redis = redis;
  }

  async flushUserCache(userId: string): Promise<number> {
    const a = await this.redis.deleteByPattern(`user:${userId}:*`);
    const b = await this.redis.deleteByPattern(`wf:*`);
    return a + b;
  }

  async flushAllNamespaceAndSessions(): Promise<number> {
    const removed = await this.redis.deleteByPattern('*');
    await this.redis.setEx('auth:global_revoked_before', 60 * 60 * 24 * 30, String(Date.now()));
    return removed;
  }
}
