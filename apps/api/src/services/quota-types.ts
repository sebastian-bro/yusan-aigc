// Domain contracts and repository ports for transactional single video-count quota accounting.
import type { LedgerAction, UserStatus, VideoQuotaAdjustMode } from '@yusan/shared';

export interface UserQuotaSnapshot {
  userId: string;
  username: string;
  status: UserStatus;
  videoQuotaRemaining: number;
  videoQuotaFrozen: number;
  videoQuotaUsed: number;
  videoQuotaUnlimited: boolean;
  maxConcurrency: number;
  activeConcurrency: number;
  expiresAt: Date | null;
}

export interface QuotaLedgerRecord {
  id: string;
  userId: string;
  workflowId: string | null;
  idempotencyKey: string;
  action: LedgerAction;
  deltaVideos: number;
  balanceAfter: number;
  reason: string;
  createdAt: Date;
}

export interface ReserveVideosInput {
  userId: string;
  workflowId?: string | null;
  idempotencyKey: string;
  count: number;
  reason: string;
}

export interface SettleVideosInput {
  userId: string;
  workflowId?: string | null;
  idempotencyKey: string;
  count: number;
  reason: string;
}

export interface AdminAdjustVideosInput {
  userId: string;
  idempotencyKey: string;
  mode: VideoQuotaAdjustMode;
  amount: number;
  unlimited?: boolean;
  reason: string;
}

export interface QuotaOperationResult {
  ledger: QuotaLedgerRecord;
  quota: UserQuotaSnapshot;
  deduplicated: boolean;
}

export interface QuotaTransactionContext {
  findLedgerByKey(idempotencyKey: string): Promise<QuotaLedgerRecord | null>;
  lockUserQuota(userId: string): Promise<UserQuotaSnapshot | null>;
  saveUserQuota(snapshot: UserQuotaSnapshot): Promise<UserQuotaSnapshot>;
  createLedger(entry: Omit<QuotaLedgerRecord, 'id' | 'createdAt'>): Promise<QuotaLedgerRecord>;
}

export interface QuotaRepository {
  runInTransaction<T>(fn: (tx: QuotaTransactionContext) => Promise<T>): Promise<T>;
}
