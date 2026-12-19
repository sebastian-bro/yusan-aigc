// Offline unit tests for SQLite Prisma adapters: extraHeaders, decrypt resilience, serialized mutex, CANCELLED guard.
import { encryptApiKey } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import {
  createPrismaChannelLoader,
  createPrismaQuotaCallback,
  createPrismaWorkflowStateStore,
  type GenerationJobCreatePayload,
  type PrismaAiChannelRow,
  type PrismaUserQuotaRow,
  type WorkerPrismaLike,
  type WorkflowUpdatePayload,
} from '../src/prisma-adapters.js';

interface MockDbState {
  channels: PrismaAiChannelRow[];
  workflows: Map<string, { status: string; shots: unknown; updates: WorkflowUpdatePayload[] }>;
  jobs: GenerationJobCreatePayload[];
  users: Map<string, PrismaUserQuotaRow>;
  ledgers: Map<string, { action: string; deltaVideos: number; balanceAfter: number; reason: string }>;
  inFlightTx: number;
  maxConcurrentTx: number;
}

function tickDelay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function createMockPrisma(
  initial?: Partial<MockDbState>,
  txDelayMs = 0,
): { prisma: WorkerPrismaLike; state: MockDbState } {
  const state: MockDbState = {
    channels: initial?.channels ?? [],
    workflows: initial?.workflows ?? new Map(),
    jobs: initial?.jobs ?? [],
    users: initial?.users ?? new Map(),
    ledgers: initial?.ledgers ?? new Map(),
    inFlightTx: 0,
    maxConcurrentTx: 0,
  };
  const tx = {
    user: {
      async findUnique({ where }: { where: { id: string } }) {
        await tickDelay(txDelayMs);
        const u = state.users.get(where.id);
        return u ? { ...u } : null;
      },
      async update({ where, data }: { where: { id: string }; data: Partial<PrismaUserQuotaRow> }) {
        await tickDelay(txDelayMs);
        const prev = state.users.get(where.id);
        if (prev) state.users.set(where.id, { ...prev, ...data });
      },
    },
    workflow: {
      async findUnique({ where }: { where: { id: string } }) {
        const wf = state.workflows.get(where.id);
        return wf ? { status: wf.status } : null;
      },
    },
    quotaLedger: {
      async findUnique({ where }: { where: { idempotencyKey: string } }) {
        return state.ledgers.has(where.idempotencyKey) ? { id: where.idempotencyKey } : null;
      },
      async create({ data }: { data: { idempotencyKey: string; action: string; deltaVideos: number; balanceAfter: number; reason: string } }) {
        state.ledgers.set(data.idempotencyKey, {
          action: data.action, deltaVideos: data.deltaVideos, balanceAfter: data.balanceAfter, reason: data.reason,
        });
      },
    },
  };
  const prisma: WorkerPrismaLike = {
    aiChannel: {
      async findMany({ where }) {
        return state.channels.filter((c) => c.enabled === where.enabled).sort((a, b) => b.weight - a.weight);
      },
    },
    workflow: {
      async findUnique({ where }) {
        const wf = state.workflows.get(where.id);
        return wf ? { status: wf.status, shots: wf.shots } : null;
      },
      async updateMany({ where, data }) {
        const wf = state.workflows.get(where.id);
        if (!wf || wf.status === where.status.not) return { count: 0 };
        wf.updates.push(data);
        if (typeof data.status === 'string') wf.status = data.status;
        if (data.shots !== undefined) wf.shots = data.shots;
        return { count: 1 };
      },
    },
    generationJob: {
      async create({ data }) {
        if (!state.workflows.has(data.workflowId)) {
          throw Object.assign(new Error('FK violation'), { code: 'P2003' });
        }
        state.jobs.push(data);
      },
    },
    async $transaction(fn) {
      state.inFlightTx += 1;
      state.maxConcurrentTx = Math.max(state.maxConcurrentTx, state.inFlightTx);
      try {
        return await fn(tx);
      } finally {
        state.inFlightTx -= 1;
      }
    },
    async $disconnect() {},
  };
  return { prisma, state };
}

describe('Worker Prisma SQLite adapters', () => {
  it('merges extraHeaders into extraConfig.headers, sets 60s timeout, and skips bad encrypted keys', async () => {
    const masterKey = 'a'.repeat(64);
    const { prisma } = createMockPrisma({
      channels: [
        {
          id: 'ch_audio_minimax', name: 'MiniMax Voice', capability: 'AUDIO', driver: 'tts-compat',
          baseUrl: 'https://api.minimax.chat', apiKeyEncrypted: encryptApiKey('sk-real-minimax-secret', masterKey),
          modelId: 'speech-02-hd',
          capabilitiesMeta: { protocol: 'minimax', clonePath: '/v1/voice_clone', headers: { 'X-Base': '1' } },
          extraHeaders: { 'X-Tenant-Group': 'grp_01', 'X-Invalid': 123 },
          weight: 90, maxConcurrency: 4, enabled: true,
        },
        {
          id: 'ch_corrupt_key', name: 'Corrupt Channel', capability: 'LLM', driver: 'openai-compat',
          baseUrl: 'https://llm.example.com', apiKeyEncrypted: 'corrupted-ciphertext',
          modelId: 'gpt-4o', capabilitiesMeta: {}, weight: 95, maxConcurrency: 2, enabled: true,
        },
      ],
    });
    const channels = await createPrismaChannelLoader(prisma, masterKey, false).loadChannels();
    expect(channels).toHaveLength(1);
    expect(channels[0]?.id).toBe('ch_audio_minimax');
    expect(channels[0]?.timeoutMs).toBe(60000);
    expect(channels[0]?.extraConfig).toEqual({
      protocol: 'minimax',
      clonePath: '/v1/voice_clone',
      headers: { 'X-Base': '1', 'X-Tenant-Group': 'grp_01' },
    });

    const emptyDb = createMockPrisma({ channels: [] });
    expect(await createPrismaChannelLoader(emptyDb.prisma, masterKey, false).loadChannels()).toEqual([]);
    expect((await createPrismaChannelLoader(emptyDb.prisma, masterKey, true).loadChannels())).toHaveLength(5);
  });

  it('uses atomic updateMany not-CANCELLED and ignores P2003 on deleted workflows in recordJob', async () => {
    const workflows = new Map([
      ['wf_active', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_cancelled', { status: 'CANCELLED', shots: [], updates: [] as WorkflowUpdatePayload[] }],
    ]);
    const { prisma, state } = createMockPrisma({ workflows });
    const store = createPrismaWorkflowStateStore(prisma);

    await store.markStatus('wf_cancelled', 'PROCESSING', 50);
    await store.markCompleted('wf_cancelled', {
      finalVideoUrl: '/api/v1/media/files/users/u1/outputs/wf_cancelled/final.mp4',
      coverUrl: '/api/v1/media/files/users/u1/outputs/wf_cancelled/cover.webp',
      segmentVideos: [],
    });
    await store.markFailed('wf_cancelled', { errorCode: 'UPSTREAM_TIMEOUT', errorMessage: '超时', refundedVideos: 1 });
    expect(state.workflows.get('wf_cancelled')?.status).toBe('CANCELLED');
    expect(state.workflows.get('wf_cancelled')?.updates).toHaveLength(0);

    await expect(
      store.recordJob({
        workflowId: 'wf_deleted', segmentIndex: 1, kind: 'VIDEO', status: 'COMPLETED', progress: 100, durationMs: 100,
      }),
    ).resolves.toBeUndefined();

    await store.recordJob({
      workflowId: 'wf_active', segmentIndex: 1, kind: 'VIDEO', status: 'COMPLETED',
      progress: 100, channelId: 'mock-global-video', modelUsed: 'mock-v1', durationMs: 420,
    });
    expect(state.jobs[0]?.channelId).toBeNull();
    await store.markCompleted('wf_active', {
      finalVideoUrl: '/api/v1/media/files/users/u1/outputs/wf_active/final.mp4',
      coverUrl: '/api/v1/media/files/users/u1/outputs/wf_active/cover.webp',
      segmentVideos: [{ segmentIndex: 1, videoUrl: '/api/v1/media/files/seg1.mp4', durationSec: 5, subtitleText: '测试' }],
    });
    expect(state.workflows.get('wf_active')?.status).toBe('COMPLETED');
  });

  it('serializes concurrent commit/refund without lost updates, skips deleted/cancelled commits, and enforces 3 opKey ledgers', async () => {
    const users = new Map<string, PrismaUserQuotaRow>([
      ['u1', { id: 'u1', videoQuotaRemaining: 5, videoQuotaFrozen: 4, videoQuotaUsed: 1, videoQuotaUnlimited: false }],
    ]);
    const workflows = new Map([
      ['wf_ok_1', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_ok_2', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_fail', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_cancelled', { status: 'CANCELLED', shots: [], updates: [] as WorkflowUpdatePayload[] }],
    ]);
    const ledgers = new Map([
      ['cancel:idem_cancel_1', { action: 'REFUND', deltaVideos: 1, balanceAfter: 5, reason: '用户主动取消' }],
    ]);
    const { prisma, state } = createMockPrisma({ users, workflows, ledgers }, 12);
    const quota = createPrismaQuotaCallback(prisma);

    await Promise.all([
      quota.commit('u1', 1, 'wf_deleted', 'idem_deleted_1'),
      quota.commit('u1', 1, 'wf_ok_1', 'idem_ok_1'),
      quota.commit('u1', 1, 'wf_ok_1', 'idem_ok_1'),
      quota.refund('u1', 1, 'wf_ok_1', '竞态退还应被跳过', 'idem_ok_1'),
      quota.commit('u1', 1, 'wf_ok_2', 'idem_ok_2'),
      quota.commit('u1', 1, 'wf_cancelled', 'idem_cancel_1'),
      quota.refund('u1', 1, 'wf_cancelled', '取消后重复退还应被跳过', 'idem_cancel_1'),
      quota.refund('u1', 1, 'wf_fail', '生成失败自动退还', 'idem_fail_1'),
      quota.refund('u1', 1, 'wf_fail', '重复退还', 'idem_fail_1'),
    ]);

    expect(state.maxConcurrentTx).toBe(1);
    expect(state.ledgers.has('settle:idem_deleted_1')).toBe(false);
    expect(state.ledgers.has('settle:idem_ok_1')).toBe(true);
    expect(state.ledgers.has('refund:idem_ok_1')).toBe(false);
    expect(state.ledgers.has('settle:idem_ok_2')).toBe(true);
    expect(state.ledgers.has('settle:idem_cancel_1')).toBe(false);
    expect(state.ledgers.has('refund:idem_cancel_1')).toBe(false);
    expect(state.ledgers.get('refund:idem_fail_1')?.action).toBe('REFUND');
    expect(state.users.get('u1')).toMatchObject({ videoQuotaRemaining: 6, videoQuotaFrozen: 1, videoQuotaUsed: 3 });
  });
});
