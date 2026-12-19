// Prisma SQLite transactional QuotaRepository serialized via shared write mutex.
import type { Prisma, PrismaClient } from '@prisma/client';
import { LedgerActionSchema, runSerializedDbWrite, UserStatusSchema } from '@yusan/shared';
import type {
  QuotaLedgerRecord,
  QuotaRepository,
  QuotaTransactionContext,
  UserQuotaSnapshot,
} from '../services/quota-types.js';

const ACTIVE_WORKFLOW_STATUSES = ['QUEUED', 'PROCESSING'];

function mapLedgerRow(row: {
  id: string;
  userId: string;
  workflowId: string | null;
  idempotencyKey: string;
  action: string;
  deltaVideos: number;
  balanceAfter: number;
  reason: string;
  createdAt: Date;
}): QuotaLedgerRecord {
  const parsed = LedgerActionSchema.safeParse(row.action);
  return { ...row, action: parsed.success ? parsed.data : 'RESERVE' };
}

class PrismaQuotaTxContext implements QuotaTransactionContext {
  private readonly tx: Prisma.TransactionClient;

  constructor(tx: Prisma.TransactionClient) {
    this.tx = tx;
  }

  async findLedgerByKey(idempotencyKey: string): Promise<QuotaLedgerRecord | null> {
    const found = await this.tx.quotaLedger.findUnique({ where: { idempotencyKey } });
    return found ? mapLedgerRow(found) : null;
  }

  async lockUserQuota(userId: string): Promise<UserQuotaSnapshot | null> {
    const user = await this.tx.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    const activeConcurrency = await this.tx.workflow.count({
      where: { userId, status: { in: ACTIVE_WORKFLOW_STATUSES } },
    });
    const parsedStatus = UserStatusSchema.safeParse(user.status);
    return {
      userId: user.id,
      username: user.username,
      status: parsedStatus.success ? parsedStatus.data : 'ACTIVE',
      videoQuotaRemaining: user.videoQuotaRemaining,
      videoQuotaFrozen: user.videoQuotaFrozen,
      videoQuotaUsed: user.videoQuotaUsed,
      videoQuotaUnlimited: user.videoQuotaUnlimited,
      maxConcurrency: user.maxConcurrency,
      activeConcurrency,
      expiresAt: user.expiresAt,
    };
  }

  async saveUserQuota(snapshot: UserQuotaSnapshot): Promise<UserQuotaSnapshot> {
    await this.tx.user.update({
      where: { id: snapshot.userId },
      data: {
        videoQuotaRemaining: snapshot.videoQuotaRemaining,
        videoQuotaFrozen: snapshot.videoQuotaFrozen,
        videoQuotaUsed: snapshot.videoQuotaUsed,
        videoQuotaUnlimited: snapshot.videoQuotaUnlimited,
        expiresAt: snapshot.expiresAt,
      },
    });
    return snapshot;
  }

  async createLedger(entry: Omit<QuotaLedgerRecord, 'id' | 'createdAt'>): Promise<QuotaLedgerRecord> {
    const created = await this.tx.quotaLedger.create({ data: entry });
    return mapLedgerRow(created);
  }
}

export class PrismaQuotaRepository implements QuotaRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async runInTransaction<T>(fn: (tx: QuotaTransactionContext) => Promise<T>): Promise<T> {
    return runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction((tx) => fn(new PrismaQuotaTxContext(tx))),
    );
  }
}
