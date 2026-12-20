// Prisma SQLite transactional QuotaRepository serialized via shared write mutex.
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  LedgerActionSchema,
  QuotaKindSchema,
  runSerializedDbWrite,
  UserStatusSchema,
} from '@yusan/shared';
import type {
  QuotaLedgerRecord,
  QuotaRepository,
  QuotaTransactionContext,
  UserQuotaSnapshot,
} from '../services/quota-types.js';

const ACTIVE_JOB_STATUSES = ['QUEUED', 'PROCESSING'];

function mapLedgerRow(row: {
  id: string;
  userId: string;
  quotaKind: string;
  workflowId: string | null;
  oralProjectId: string | null;
  idempotencyKey: string;
  action: string;
  deltaVideos: number;
  balanceAfter: number;
  reason: string;
  createdAt: Date;
}): QuotaLedgerRecord {
  const parsedAction = LedgerActionSchema.safeParse(row.action);
  const parsedKind = QuotaKindSchema.safeParse(row.quotaKind);
  return {
    ...row,
    quotaKind: parsedKind.success ? parsedKind.data : 'VIDEO',
    action: parsedAction.success ? parsedAction.data : 'RESERVE',
  };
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
    const [activeWorkflows, activeOralProjects] = await Promise.all([
      this.tx.workflow.count({ where: { userId, status: { in: ACTIVE_JOB_STATUSES } } }),
      this.tx.oralEditProject.count({ where: { userId, status: { in: ACTIVE_JOB_STATUSES } } }),
    ]);
    const parsedStatus = UserStatusSchema.safeParse(user.status);
    return {
      userId: user.id,
      username: user.username,
      status: parsedStatus.success ? parsedStatus.data : 'ACTIVE',
      videoQuotaRemaining: user.videoQuotaRemaining,
      videoQuotaFrozen: user.videoQuotaFrozen,
      videoQuotaUsed: user.videoQuotaUsed,
      videoQuotaUnlimited: user.videoQuotaUnlimited,
      oralEditQuotaRemaining: user.oralEditQuotaRemaining,
      oralEditQuotaFrozen: user.oralEditQuotaFrozen,
      oralEditQuotaUsed: user.oralEditQuotaUsed,
      oralEditQuotaUnlimited: user.oralEditQuotaUnlimited,
      maxConcurrency: user.maxConcurrency,
      activeConcurrency: activeWorkflows + activeOralProjects,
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
        oralEditQuotaRemaining: snapshot.oralEditQuotaRemaining,
        oralEditQuotaFrozen: snapshot.oralEditQuotaFrozen,
        oralEditQuotaUsed: snapshot.oralEditQuotaUsed,
        oralEditQuotaUnlimited: snapshot.oralEditQuotaUnlimited,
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
