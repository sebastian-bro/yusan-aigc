// Offline unit tests for real PostgreSQL Prisma adapters (channels, CANCELLED guard, idempotent quota).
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
}

function createMockPrisma(initial?: Partial<MockDbState>): { prisma: WorkerPrismaLike; state: MockDbState } {
  const state: MockDbState = {
    channels: initial?.channels ?? [],
    workflows: initial?.workflows ?? new Map(),
    jobs: initial?.jobs ?? [],
    users: initial?.users ?? new Map(),
    ledgers: initial?.ledgers ?? new Map(),
  };
  const tx = {
    user: {
      async findUnique({ where }: { where: { id: string } }) {
        const u = state.users.get(where.id);
        return u ? { ...u } : null;
      },
      async update({ where, data }: { where: { id: string }; data: Partial<PrismaUserQuotaRow> }) {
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
        return state.channels
          .filter((c) => c.enabled === where.enabled)
          .sort((a, b) => b.weight - a.weight);
      },
    },
    workflow: {
      async findUnique({ where }) {
        const wf = state.workflows.get(where.id);
        return wf ? { status: wf.status, shots: wf.shots } : null;
      },
      async update({ where, data }) {
        const wf = state.workflows.get(where.id);
        if (!wf) return;
        wf.updates.push(data);
        if (typeof data.status === 'string') wf.status = data.status;
        if (data.shots !== undefined) wf.shots = data.shots;
      },
    },
    generationJob: {
      async create({ data }) {
        state.jobs.push(data);
      },
    },
    async $transaction(fn) {
      return fn(tx);
    },
    async $disconnect() {},
  };
  return { prisma, state };
}

describe('Worker Prisma production adapters', () => {
  it('decrypts enabled AiChannels, forwards capabilitiesMeta as extraConfig, and respects mockMode fallback', async () => {
    const masterKey = 'a'.repeat(64);
    const { prisma } = createMockPrisma({
      channels: [
        {
          id: 'ch_audio_minimax',
          name: 'MiniMax Voice',
          capability: 'AUDIO',
          driver: 'tts-compat',
          baseUrl: 'https://api.minimax.chat',
          apiKeyEncrypted: encryptApiKey('sk-real-minimax-secret', masterKey),
          modelId: 'speech-02-hd',
          capabilitiesMeta: { protocol: 'minimax', clonePath: '/v1/voice_clone', defaultVoice: 'male-qn-qingse' },
          weight: 90,
          maxConcurrency: 4,
          enabled: true,
        },
        {
          id: 'ch_disabled',
          name: 'Disabled Video',
          capability: 'VIDEO',
          driver: 'kling-compat',
          baseUrl: 'https://video.example.com',
          apiKeyEncrypted: encryptApiKey('sk-disabled', masterKey),
          modelId: 'kling-v2',
          capabilitiesMeta: {},
          weight: 100,
          maxConcurrency: 2,
          enabled: false,
        },
      ],
    });
    const channels = await createPrismaChannelLoader(prisma, masterKey, false).loadChannels();
    expect(channels).toHaveLength(1);
    expect(channels[0]?.apiKey).toBe('sk-real-minimax-secret');
    expect(channels[0]?.extraConfig).toEqual({
      protocol: 'minimax',
      clonePath: '/v1/voice_clone',
      defaultVoice: 'male-qn-qingse',
    });

    const emptyDb = createMockPrisma({ channels: [] });
    expect(await createPrismaChannelLoader(emptyDb.prisma, masterKey, false).loadChannels()).toEqual([]);
    expect((await createPrismaChannelLoader(emptyDb.prisma, masterKey, true).loadChannels())).toHaveLength(5);
  });

  it('persists workflow completion and never overwrites an already-CANCELLED workflow', async () => {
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
    expect(state.workflows.get('wf_active')?.updates).toHaveLength(1);
  });

  it('executes idempotent commit and refund transactions while blocking double-refund after cancel', async () => {
    const users = new Map<string, PrismaUserQuotaRow>([
      ['u1', { id: 'u1', videoQuotaRemaining: 5, videoQuotaFrozen: 2, videoQuotaUsed: 1, videoQuotaUnlimited: false }],
    ]);
    const workflows = new Map([
      ['wf_ok', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_fail', { status: 'PROCESSING', shots: [], updates: [] as WorkflowUpdatePayload[] }],
      ['wf_cancelled', { status: 'CANCELLED', shots: [], updates: [] as WorkflowUpdatePayload[] }],
    ]);
    const ledgers = new Map([
      ['cancel:wf_cancelled', { action: 'REFUND', deltaVideos: 1, balanceAfter: 5, reason: '用户主动取消' }],
    ]);
    const { prisma, state } = createMockPrisma({ users, workflows, ledgers });
    const quota = createPrismaQuotaCallback(prisma);

    await quota.commit('u1', 1, 'wf_ok', 'idem_ok_1');
    await quota.commit('u1', 1, 'wf_ok', 'idem_ok_1');
    expect(state.users.get('u1')).toMatchObject({ videoQuotaRemaining: 5, videoQuotaFrozen: 1, videoQuotaUsed: 2 });
    expect(state.ledgers.has('settle:idem_ok_1')).toBe(true);

    await quota.commit('u1', 1, 'wf_cancelled', 'idem_cancel_commit');
    await quota.refund('u1', 1, 'wf_cancelled', '失败退还', 'idem_cancel_refund');
    expect(state.users.get('u1')).toMatchObject({ videoQuotaRemaining: 5, videoQuotaFrozen: 1, videoQuotaUsed: 2 });
    expect(state.ledgers.has('settle:idem_cancel_commit')).toBe(false);
    expect(state.ledgers.has('refund:idem_cancel_refund')).toBe(false);

    await quota.refund('u1', 1, 'wf_fail', '生成失败自动退还', 'idem_fail_1');
    await quota.refund('u1', 1, 'wf_fail', '生成失败自动退还', 'idem_fail_1');
    expect(state.users.get('u1')).toMatchObject({ videoQuotaRemaining: 6, videoQuotaFrozen: 0, videoQuotaUsed: 2 });
    expect(state.ledgers.get('refund:idem_fail_1')?.action).toBe('REFUND');
  });
});
