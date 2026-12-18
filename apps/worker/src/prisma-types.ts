// Structural Prisma interfaces allowing real PrismaClient and offline mocks in worker adapters.
import type { Prisma } from '@prisma/client';

export interface PrismaAiChannelRow {
  id: string;
  name: string;
  capability: string;
  driver: string;
  baseUrl: string;
  apiKeyEncrypted: string;
  modelId: string;
  capabilitiesMeta: unknown;
  extraHeaders?: unknown;
  weight: number;
  maxConcurrency: number;
  enabled: boolean;
}

export interface PrismaUserQuotaRow {
  id: string;
  videoQuotaRemaining: number;
  videoQuotaFrozen: number;
  videoQuotaUsed: number;
  videoQuotaUnlimited: boolean;
}

export interface WorkflowUpdatePayload {
  status?: string;
  progress?: number;
  vlmTags?: Prisma.InputJsonValue;
  copyText?: string;
  visualPlan?: Prisma.InputJsonValue;
  trafficPack?: Prisma.InputJsonValue;
  shots?: Prisma.InputJsonValue;
  finalVideoUrl?: string;
  coverUrl?: string;
  unseen?: boolean;
  errorCode?: string | null;
  errorMsg?: string | null;
  refundedCount?: number;
}

export interface GenerationJobCreatePayload {
  workflowId: string;
  segmentIndex: number | null;
  kind: string;
  status: string;
  progress: number;
  channelId: string | null;
  modelUsed: string | null;
  promptFinal: string | null;
  upstreamTaskId: string | null;
  resultUrl: string | null;
  errorMsg: string | null;
  durationMs: number;
}

export interface WorkerPrismaTxLike {
  $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<number>;
  user: {
    findUnique(args: {
      where: { id: string };
      select: {
        id: true;
        videoQuotaRemaining: true;
        videoQuotaFrozen: true;
        videoQuotaUsed: true;
        videoQuotaUnlimited: true;
      };
    }): Promise<PrismaUserQuotaRow | null>;
    update(args: {
      where: { id: string };
      data: { videoQuotaRemaining?: number; videoQuotaFrozen?: number; videoQuotaUsed?: number };
    }): Promise<unknown>;
  };
  workflow: {
    findUnique(args: {
      where: { id: string };
      select: { status: true };
    }): Promise<{ status: string } | null>;
  };
  quotaLedger: {
    findUnique(args: {
      where: { idempotencyKey: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
    create(args: {
      data: {
        userId: string;
        workflowId: string | null;
        idempotencyKey: string;
        action: string;
        deltaVideos: number;
        balanceAfter: number;
        reason: string;
      };
    }): Promise<unknown>;
  };
}

export interface WorkerPrismaLike {
  aiChannel: {
    findMany(args: {
      where: { enabled: boolean };
      orderBy: { weight: 'desc' };
    }): Promise<PrismaAiChannelRow[]>;
  };
  workflow: {
    findUnique(args: {
      where: { id: string };
      select: { status: true; shots: true };
    }): Promise<{ status: string; shots: unknown } | null>;
    updateMany(args: {
      where: { id: string; status: { not: string } };
      data: WorkflowUpdatePayload;
    }): Promise<{ count: number }>;
  };
  generationJob: {
    create(args: { data: GenerationJobCreatePayload }): Promise<unknown>;
  };
  $transaction<T>(fn: (tx: WorkerPrismaTxLike) => Promise<T>): Promise<T>;
  $disconnect(): Promise<void>;
}
