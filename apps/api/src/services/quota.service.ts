// Transactional single video-count quota state machine (Reserve, Commit, Refund, AdminAdjust).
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
): number {
  const safeAmount = Math.max(0, Math.trunc(amount));
  if (mode === 'SET') return safeAmount;
  if (mode === 'ADD') return current + safeAmount;
  const next = current - safeAmount;
  if (next < 0) throw new AppError('QUOTA_INSUFFICIENT', '扣减后可用视频次数不能为负数。');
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
      if (!current.videoQuotaUnlimited && current.videoQuotaRemaining < count) {
        throw new AppError('QUOTA_INSUFFICIENT');
      }
      const nextRemaining = current.videoQuotaUnlimited
        ? current.videoQuotaRemaining
        : current.videoQuotaRemaining - count;
      const saved = await tx.saveUserQuota({
        ...current,
        videoQuotaRemaining: nextRemaining,
        videoQuotaFrozen: current.videoQuotaFrozen + count,
      });
      const ledger = await tx.createLedger({
        userId: input.userId,
        workflowId: input.workflowId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'RESERVE',
        deltaVideos: current.videoQuotaUnlimited ? 0 : -count,
        balanceAfter: saved.videoQuotaRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async commitVideos(input: SettleVideosInput): Promise<QuotaOperationResult> {
    const count = Math.max(0, Math.trunc(input.count));
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const settled = Math.min(current.videoQuotaFrozen, count);
      const saved = await tx.saveUserQuota({
        ...current,
        videoQuotaFrozen: current.videoQuotaFrozen - settled,
        videoQuotaUsed: current.videoQuotaUsed + settled,
      });
      const ledger = await tx.createLedger({
        userId: input.userId,
        workflowId: input.workflowId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'SETTLE',
        deltaVideos: 0,
        balanceAfter: saved.videoQuotaRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async refundVideos(input: SettleVideosInput): Promise<QuotaOperationResult> {
    const count = Math.max(0, Math.trunc(input.count));
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const refunded = Math.min(current.videoQuotaFrozen, count);
      const nextRemaining = current.videoQuotaUnlimited
        ? current.videoQuotaRemaining
        : current.videoQuotaRemaining + refunded;
      const saved = await tx.saveUserQuota({
        ...current,
        videoQuotaRemaining: nextRemaining,
        videoQuotaFrozen: current.videoQuotaFrozen - refunded,
      });
      const ledger = await tx.createLedger({
        userId: input.userId,
        workflowId: input.workflowId ?? null,
        idempotencyKey: input.idempotencyKey,
        action: 'REFUND',
        deltaVideos: current.videoQuotaUnlimited ? 0 : refunded,
        balanceAfter: saved.videoQuotaRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }

  async adminAdjustVideos(input: AdminAdjustVideosInput): Promise<QuotaOperationResult> {
    return this.repo.runInTransaction(async (tx) => {
      const existing = await tx.findLedgerByKey(input.idempotencyKey);
      const current = await this.loadLockedUser(tx, input.userId);
      if (existing) return { ledger: existing, quota: current, deduplicated: true };
      const nextRemaining = computeAdjustedRemaining(
        current.videoQuotaRemaining,
        input.mode,
        input.amount,
      );
      const saved = await tx.saveUserQuota({
        ...current,
        videoQuotaRemaining: nextRemaining,
        videoQuotaUnlimited:
          input.unlimited !== undefined ? input.unlimited : current.videoQuotaUnlimited,
      });
      const ledger = await tx.createLedger({
        userId: input.userId,
        workflowId: null,
        idempotencyKey: input.idempotencyKey,
        action: 'ADMIN_ADJUST',
        deltaVideos: nextRemaining - current.videoQuotaRemaining,
        balanceAfter: saved.videoQuotaRemaining,
        reason: input.reason,
      });
      return { ledger, quota: saved, deduplicated: false };
    });
  }
}
