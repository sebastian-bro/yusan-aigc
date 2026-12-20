// Offline unit tests for simplified single video-count QuotaService (Reserve, Commit, Refund, AdminAdjust).
import { describe, expect, it } from 'vitest';
import type {
  QuotaLedgerRecord,
  QuotaRepository,
  QuotaTransactionContext,
  UserQuotaSnapshot,
} from '../src/services/quota-types.js';
import { QuotaService } from '../src/services/quota.service.js';

class InMemoryQuotaRepo implements QuotaRepository {
  public readonly users = new Map<string, UserQuotaSnapshot>();
  public readonly ledgers = new Map<string, QuotaLedgerRecord>();
  private lockChain: Promise<void> = Promise.resolve();
  private seq = 1;

  seedUser(snapshot: UserQuotaSnapshot): void {
    this.users.set(snapshot.userId, { ...snapshot });
  }

  async runInTransaction<T>(fn: (tx: QuotaTransactionContext) => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.lockChain;
    this.lockChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const userDraft = new Map(Array.from(this.users.entries()).map(([k, v]) => [k, { ...v }]));
      const ledgerDraft = new Map(this.ledgers);
      const tx: QuotaTransactionContext = {
        findLedgerByKey: async (key) => ledgerDraft.get(key) ?? null,
        lockUserQuota: async (userId) => {
          const found = userDraft.get(userId);
          return found ? { ...found } : null;
        },
        saveUserQuota: async (next) => {
          userDraft.set(next.userId, { ...next });
          return { ...next };
        },
        createLedger: async (entry) => {
          const rec: QuotaLedgerRecord = { ...entry, id: `led_${this.seq++}`, createdAt: new Date() };
          ledgerDraft.set(rec.idempotencyKey, rec);
          return rec;
        },
      };
      const result = await fn(tx);
      this.users.clear();
      userDraft.forEach((v, k) => this.users.set(k, v));
      this.ledgers.clear();
      ledgerDraft.forEach((v, k) => this.ledgers.set(k, v));
      return result;
    } finally {
      release();
    }
  }
}

function makeUser(overrides: Partial<UserQuotaSnapshot> = {}): UserQuotaSnapshot {
  return {
    userId: 'usr_1',
    username: 'laozhao',
    status: 'ACTIVE',
    videoQuotaRemaining: 10,
    videoQuotaFrozen: 0,
    videoQuotaUsed: 0,
    videoQuotaUnlimited: false,
    oralEditQuotaRemaining: 5,
    oralEditQuotaFrozen: 0,
    oralEditQuotaUsed: 0,
    oralEditQuotaUnlimited: false,
    maxConcurrency: 3,
    activeConcurrency: 0,
    expiresAt: null,
    ...overrides,
  };
}

describe('QuotaService (Single Video-Count)', () => {
  it('executes Reserve -> Commit with idempotency deduplication and Refund restoration', async () => {
    const repo = new InMemoryQuotaRepo();
    repo.seedUser(makeUser({ videoQuotaRemaining: 5 }));
    const service = new QuotaService(repo);

    const r1 = await service.reserveVideos({ userId: 'usr_1', idempotencyKey: 'res-1', count: 2, reason: '生成视频' });
    expect(r1.deduplicated).toBe(false);
    expect(r1.quota.videoQuotaRemaining).toBe(3);
    expect(r1.quota.videoQuotaFrozen).toBe(2);

    const dup = await service.reserveVideos({ userId: 'usr_1', idempotencyKey: 'res-1', count: 2, reason: '防连点' });
    expect(dup.deduplicated).toBe(true);
    expect(dup.quota.videoQuotaRemaining).toBe(3);

    const settled = await service.commitVideos({ userId: 'usr_1', idempotencyKey: 'settle-1', count: 1, reason: '成功结算' });
    expect(settled.quota.videoQuotaFrozen).toBe(1);
    expect(settled.quota.videoQuotaUsed).toBe(1);

    const refunded = await service.refundVideos({ userId: 'usr_1', idempotencyKey: 'refund-1', count: 1, reason: '失败退还' });
    expect(refunded.quota.videoQuotaRemaining).toBe(4);
    expect(refunded.quota.videoQuotaFrozen).toBe(0);
  });

  it('prevents concurrent overdraw and rejects expired or suspended accounts', async () => {
    const repo = new InMemoryQuotaRepo();
    repo.seedUser(makeUser({ videoQuotaRemaining: 1 }));
    const service = new QuotaService(repo);

    const results = await Promise.allSettled([
      service.reserveVideos({ userId: 'usr_1', idempotencyKey: 'c-1', count: 1, reason: '并发1' }),
      service.reserveVideos({ userId: 'usr_1', idempotencyKey: 'c-2', count: 1, reason: '并发2' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(repo.users.get('usr_1')?.videoQuotaRemaining).toBe(0);

    repo.seedUser(makeUser({ userId: 'usr_exp', expiresAt: new Date(Date.now() - 1000), videoQuotaRemaining: 99 }));
    await expect(
      service.reserveVideos({ userId: 'usr_exp', idempotencyKey: 'exp-1', count: 1, reason: '过期测试' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_EXPIRED' });

    repo.seedUser(makeUser({ userId: 'usr_sus', status: 'SUSPENDED', videoQuotaRemaining: 99 }));
    await expect(
      service.reserveVideos({ userId: 'usr_sus', idempotencyKey: 'sus-1', count: 1, reason: '停用测试' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
  });

  it('supports admin SET/ADD/DEDUCT/unlimited adjustment and prevents negative balances', async () => {
    const repo = new InMemoryQuotaRepo();
    repo.seedUser(makeUser({ videoQuotaRemaining: 10 }));
    const service = new QuotaService(repo);

    const added = await service.adminAdjustVideos({ userId: 'usr_1', idempotencyKey: 'a-1', mode: 'ADD', amount: 20, reason: '人工增加' });
    expect(added.quota.videoQuotaRemaining).toBe(30);
    expect(added.ledger.deltaVideos).toBe(20);

    const setRes = await service.adminAdjustVideos({ userId: 'usr_1', idempotencyKey: 'a-2', mode: 'SET', amount: 5, unlimited: true, reason: '设为不限' });
    expect(setRes.quota.videoQuotaRemaining).toBe(5);
    expect(setRes.quota.videoQuotaUnlimited).toBe(true);

    await expect(
      service.adminAdjustVideos({ userId: 'usr_1', idempotencyKey: 'a-3', mode: 'DEDUCT', amount: 9, reason: '超额扣减' }),
    ).rejects.toMatchObject({ code: 'QUOTA_INSUFFICIENT' });

    const oralRes = await service.reserveVideos({
      userId: 'usr_1',
      quotaKind: 'ORAL_EDIT',
      oralProjectId: 'oral_1',
      idempotencyKey: 'oral-res-1',
      count: 3,
      reason: '口播剪辑渲染',
    });
    expect(oralRes.quota.oralEditQuotaRemaining).toBe(2);
    expect(oralRes.quota.oralEditQuotaFrozen).toBe(3);
    expect(oralRes.quota.videoQuotaRemaining).toBe(5);
    expect(oralRes.ledger.quotaKind).toBe('ORAL_EDIT');

    await expect(
      service.reserveVideos({
        userId: 'usr_1',
        quotaKind: 'ORAL_EDIT',
        oralProjectId: 'oral_2',
        idempotencyKey: 'oral-res-2',
        count: 5,
        reason: '口播余额不足',
      }),
    ).rejects.toMatchObject({ code: 'ORAL_QUOTA_INSUFFICIENT' });
  });
});
