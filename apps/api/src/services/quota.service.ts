// Transactional dual-pool (VIDEO & ORAL_EDIT) quota state machine (Reserve, Commit, Refund, AdminAdjust).
import type { QuotaKind } from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import type {
  AdminAdjustVideosInput,
  QuotaOperationResult,
  QuotaRepository,
  QuotaTransactionContext,
  ReserveVideosInput,
  SettleVideosInput,
  UserQuotaSnapshot,
} from './quota-types.js';

interface PoolSlice {
  remaining: number;
  frozen: number;
  used: number;
  unlimited: boolean;
}

function readPool(snapshot: UserQuotaSnapshot, kind: QuotaKind): PoolSlice {
  if (kind === 'ORAL_EDIT') {
    return {
      remaining: snapshot.oralEditQuotaRemaining,
      frozen: snapshot.oralEditQuotaFrozen,
      used: snapshot.oralEditQuotaUsed,
      unlimited: snapshot.oralEditQuotaUnlimited,
    };
  }
  return {
    remaining: snapshot.videoQuotaRemaining,
    frozen: snapshot.videoQuotaFrozen,
    used: snapshot.videoQuotaUsed,
    unlimited: snapshot.videoQuotaUnlimited,
  };
}

function writePool(
  snapshot: UserQuotaSnapshot,
  kind: QuotaKind,
  next: PoolSlice,
): UserQuotaSnapshot {
  if (kind === 'ORAL_EDIT') {
    return {
      ...snapshot,
      oralEditQuotaRemaining: next.remaining,
      oralEditQuotaFrozen: next.frozen,
      oralEditQuotaUsed: next.used,
      oralEditQuotaUnlimited: next.unlimited,
    };
  }
  return {
    ...snapshot,
    videoQuotaRemaining: next.remaining,
    videoQuotaFrozen: next.frozen,
    videoQuotaUsed: next.used,
    videoQuotaUnlimited: next.unlimited,
  };
}

function assertAccountEligible(snapshot: UserQuotaSnapshot, now: Date): void {
  if (snapshot.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
  if (snapshot.expiresAt && snapshot.expiresAt.getTime() <= now.getTime()) {
    throw new AppError('ACCOUNT_EXPIRED');
  }
}

function computeAdjustedRemaining(
  current: number,
  mode: AdminAdjustVideosInput['mode'],
  amount: number,
  kind: QuotaKind,
): number {
  const safeAmount = Math.max(0, Math.trunc(amount));
  if (mode === 'SET') return safeAmount;
  if (mode === 'ADD') return current + safeAmount;
  const next = current - safeAmount;
  if (next < 0) {
    throw new AppError(
      kind === 'ORAL_EDIT' ? 'ORAL_QUOTA_INSUFFICIENT' : 'QUOTA_INSUFFICIENT',
      kind === 'ORAL_EDIT' ? '扣减后可用口播剪辑次数不能为负数。' : '扣减后可用视频次数不能为负数。',
    );
  }
  return next;
}

export class QuotaService {
  private readonly repo: QuotaRepository;
  private readonly now: () => Date;

  constructor(repo: QuotaRepository, now: () => Date = () => new Date()) {
    this.repo = repo;
    this.now = now;
  }

  private async loadLockedUser(
    tx: QuotaTransactionContext,
    userId: string,
  ): Promise<UserQuotaSnapshot> {
    const quota = await tx.lockUserQuota(userId);
    if (!quota) throw new AppError('USER_NOT_FOUND');
    return quota;
  }

  async reserveVideos(input: ReserveVideosInput): Promise<QuotaOperationResult> {
    const kind: QuotaKind = input.quotaKind ?? 'VIDEO';
    const count = Math.max(1, Math.trunc(input.count));
    const now = this.now();
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      assertAccountEligible(current, now);
      if (current.activeConcurrency >= current.maxConcurrency) {
        throw new AppError('CONCURRENCY_LIMIT_REACHED');
      }
      const pool = readPool(current, kind);
      if (!pool.unlimited && pool.remaining < count) {
        throw new AppError(kind === 'ORAL_EDIT' ? 'ORAL_QUOTA_INSUFFICIENT' : 'QUOTA_INSUFFICIENT');
      }
      const nextRemaining = pool.unlimited ? pool.remaining : pool.remaining - count;
      const saved = await tx.saveUserQuota(
        writePool(current, kind, { ...pool, remaining: nextRemaining, frozen: pool.frozen + count }),
      );
      const ledger = await tx.createLedger({
        userId: input.userId,
        quotaKind: kind,
        workflowId: input.workflowId ?? null,
        oralProjectId: input.oralProjectId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'RESERVE',
        deltaVideos: pool.unlimited ? 0 : -count,
        balanceAfter: nextRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async commitVideos(input: SettleVideosInput): Promise<QuotaOperationResult> {
    const kind: QuotaKind = input.quotaKind ?? 'VIDEO';
    const count = Math.max(0, Math.trunc(input.count));
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const pool = readPool(current, kind);
      const settled = Math.min(pool.frozen, count);
      const saved = await tx.saveUserQuota(
        writePool(current, kind, { ...pool, frozen: pool.frozen - settled, used: pool.used + settled }),
      );
      const ledger = await tx.createLedger({
        userId: input.userId,
        quotaKind: kind,
        workflowId: input.workflowId ?? null,
        oralProjectId: input.oralProjectId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'SETTLE',
        deltaVideos: 0,
        balanceAfter: pool.remaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async refundVideos(input: SettleVideosInput): Promise<QuotaOperationResult> {
    const kind: QuotaKind = input.quotaKind ?? 'VIDEO';
    const count = Math.max(0, Math.trunc(input.count));
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const pool = readPool(current, kind);
      const refunded = Math.min(pool.frozen, count);
      const nextRemaining = pool.unlimited ? pool.remaining : pool.remaining + refunded;
      const saved = await tx.saveUserQuota(
        writePool(current, kind, { ...pool, remaining: nextRemaining, frozen: pool.frozen - refunded }),
      );
      const ledger = await tx.createLedger({
        userId: input.userId,
        quotaKind: kind,
        workflowId: input.workflowId ?? null,
        oralProjectId: input.oralProjectId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'REFUND',
        deltaVideos: pool.unlimited ? 0 : refunded,
        balanceAfter: nextRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async adminAdjustVideos(input: AdminAdjustVideosInput): Promise<QuotaOperationResult> {
    const kind: QuotaKind = input.quotaKind ?? 'VIDEO';
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const pool = readPool(current, kind);
      const nextRemaining = computeAdjustedRemaining(pool.remaining, input.mode, input.amount, kind);
      const nextUnlimited = input.unlimited !== undefined ? input.unlimited : pool.unlimited;
      const saved = await tx.saveUserQuota(
        writePool(current, kind, { ...pool, remaining: nextRemaining, unlimited: nextUnlimited }),
      );
      const ledger = await tx.createLedger({
        userId: input.userId,
        quotaKind: kind,
        workflowId: null,
        oralProjectId: null,
        idempotencyKey: input.idempotencyKey,
        action: 'ADMIN_ADJUST',
        deltaVideos: nextRemaining - pool.remaining,
        balanceAfter: nextRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }
}
