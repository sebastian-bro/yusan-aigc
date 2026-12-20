// Prisma SQLite and cache adapters implementing PurgeDatabasePort and PurgeCachePort for 11-table atomic purge.
import type { PrismaClient } from '@prisma/client';
import { runSerializedDbWrite, UserRoleSchema } from '@yusan/shared';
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
    const row = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, passwordHash: true },
    });
    if (!row) return null;
    const role = UserRoleSchema.safeParse(row.role);
    return { id: row.id, role: role.success ? role.data : 'USER', passwordHash: row.passwordHash };
  }

  async purgeUserRecords(userId: string): Promise<number> {
    return runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction(async (tx) => {
        const jobs = await tx.generationJob.deleteMany({ where: { workflow: { userId } } });
        const workflows = await tx.workflow.deleteMany({ where: { userId } });
        const oralProjects = await tx.oralEditProject.deleteMany({ where: { userId } });
        const voices = await tx.userVoiceProfile.deleteMany({ where: { userId } });
        const assets = await tx.mediaAsset.deleteMany({ where: { userId } });
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (user && (user.videoQuotaFrozen > 0 || user.oralEditQuotaFrozen > 0)) {
          await tx.user.update({
            where: { id: userId },
            data: {
              videoQuotaRemaining: user.videoQuotaUnlimited
                ? user.videoQuotaRemaining
                : user.videoQuotaRemaining + user.videoQuotaFrozen,
              videoQuotaFrozen: 0,
              oralEditQuotaRemaining: user.oralEditQuotaUnlimited
                ? user.oralEditQuotaRemaining
                : user.oralEditQuotaRemaining + user.oralEditQuotaFrozen,
              oralEditQuotaFrozen: 0,
            },
          });
        }
        return jobs.count + workflows.count + oralProjects.count + voices.count + assets.count;
      }),
    );
  }

  async truncateBusinessTables(): Promise<number> {
    return runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.generationJob.deleteMany();
          await tx.workflow.deleteMany();
          await tx.oralEditProject.deleteMany();
          await tx.userVoiceProfile.deleteMany();
          await tx.mediaAsset.deleteMany();
          await tx.quotaLedger.deleteMany();
          await tx.user.updateMany({
            where: { role: 'ADMIN' },
            data: { videoQuotaFrozen: 0, oralEditQuotaFrozen: 0 },
          });
          const nonAdminUsers = await tx.user.deleteMany({
            where: { role: { not: 'ADMIN' } },
          });
          return nonAdminUsers.count + 6;
        },
        { timeout: 15000 },
      ),
    );
  }

  async truncateAllTablesAndResetFactory(): Promise<number> {
    return runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction(
        async (tx) => {
          await tx.generationJob.deleteMany();
          await tx.workflow.deleteMany();
          await tx.oralEditProject.deleteMany();
          await tx.oralEditPreset.deleteMany();
          await tx.userVoiceProfile.deleteMany();
          await tx.mediaAsset.deleteMany();
          await tx.aiChannel.deleteMany();
          await tx.quotaLedger.deleteMany();
          await tx.videoTemplate.deleteMany();
          await tx.menuItem.deleteMany();
          await tx.menuGroup.deleteMany();
          await tx.user.deleteMany();
          await tx.siteBranding.deleteMany();
          await runSeed(tx);
          return 13;
        },
        { timeout: 15000 },
      ),
    );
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
