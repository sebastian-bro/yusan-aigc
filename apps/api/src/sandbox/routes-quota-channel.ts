// Sandbox user video-count quota summary, admin quota ledger, and admin 5-category AI channel routes.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { decryptApiKey, encryptApiKey, maskApiKey } from '@yusan/ai-hub';
import {
  CreateChannelInputSchema,
  createSuccessResponse,
  UpdateChannelInputSchema,
  type Channel,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { requireSandboxAdmin, requireSandboxAuth } from './auth-helpers.js';
import type { SandboxChannel, SandboxStore } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const CapQuerySchema = z.object({ capability: z.string().optional() });

function stripChannelSecret(ch: SandboxChannel): Channel {
  const { apiKeyEncrypted: _ignored, ...pub } = ch;
  return pub;
}

function handleGetQuota(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  return createSuccessResponse({
    summary: {
      remaining: user.videoQuotaRemaining,
      frozen: user.videoQuotaFrozen,
      used: user.videoQuotaUsed,
      unlimited: user.videoQuotaUnlimited,
      expiresAt: user.expiresAt,
    },
    ledgers: store.ledgers.filter((l) => l.userId === user.id).slice(0, 50),
  });
}

function handleCreateChannel(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  requireSandboxAdmin(store, request);
  const body = parseBody(CreateChannelInputSchema, request.body);
  const nowIso = new Date().toISOString();
  const ch: SandboxChannel = {
    id: `ch_${crypto.randomUUID().slice(0, 8)}`,
    capability: body.capability,
    driver: body.driver,
    name: body.name,
    baseUrl: body.baseUrl,
    apiKeyEncrypted: encryptApiKey(body.apiKey, store.masterKey),
    apiKeyMask: maskApiKey(body.apiKey),
    modelId: body.modelId,
    extraModels: body.extraModels,
    capabilitiesMeta: body.capabilitiesMeta,
    weight: body.weight,
    maxConcurrency: body.maxConcurrency,
    enabled: body.enabled,
    healthStatus: 'HEALTHY',
    lastLatencyMs: 180,
    updatedAt: nowIso,
  };
  store.channels.set(ch.id, ch);
  return reply.status(201).send(createSuccessResponse(stripChannelSecret(ch)));
}

function assertSandboxChannelDecryptable(ciphertext: string, masterKey: string): void {
  try {
    decryptApiKey(ciphertext, masterKey);
  } catch {
    throw new AppError(
      'CONFLICT',
      '密文密钥解密失败，已阻断写入以防覆盖既有密钥，请核对主密钥配置。',
      { reason: 'CRYPTO_DECRYPT_FAILED' },
    );
  }
}

function handleUpdateChannel(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const existing = store.channels.get(id);
  if (!existing) throw new AppError('CHANNEL_NOT_FOUND');
  const body = parseBody(UpdateChannelInputSchema, request.body);
  if (!body.apiKey) {
    assertSandboxChannelDecryptable(existing.apiKeyEncrypted, store.masterKey);
  }
  const updated: SandboxChannel = {
    ...existing,
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.driver !== undefined ? { driver: body.driver } : {}),
    ...(body.baseUrl !== undefined ? { baseUrl: body.baseUrl } : {}),
    ...(body.apiKey
      ? {
          apiKeyEncrypted: encryptApiKey(body.apiKey, store.masterKey),
          apiKeyMask: maskApiKey(body.apiKey),
        }
      : {}),
    ...(body.modelId !== undefined ? { modelId: body.modelId } : {}),
    ...(body.extraModels !== undefined ? { extraModels: body.extraModels } : {}),
    ...(body.capabilitiesMeta !== undefined ? { capabilitiesMeta: body.capabilitiesMeta } : {}),
    ...(body.weight !== undefined ? { weight: body.weight } : {}),
    ...(body.maxConcurrency !== undefined ? { maxConcurrency: body.maxConcurrency } : {}),
    ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
    updatedAt: new Date().toISOString(),
  };
  store.channels.set(id, updated);
  return createSuccessResponse(stripChannelSecret(updated));
}

function handleTestChannel(store: SandboxStore, request: FastifyRequest) {
  requireSandboxAdmin(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const ch = store.channels.get(id);
  if (!ch) throw new AppError('CHANNEL_NOT_FOUND');
  assertSandboxChannelDecryptable(ch.apiKeyEncrypted, store.masterKey);
  const latencyMs = 120 + Math.floor(Math.random() * 140);
  ch.healthStatus = 'HEALTHY';
  ch.lastLatencyMs = latencyMs;
  ch.updatedAt = new Date().toISOString();
  return createSuccessResponse({
    ok: true,
    latencyMs,
    statusCode: 200,
    messageZh: '沙盒通道连通性测试通过，鉴权与接口响应正常。',
    checkedAt: ch.updatedAt,
  });
}

export function registerSandboxQuotaAndChannelRoutes(
  app: FastifyInstance,
  store: SandboxStore,
): void {
  app.get('/api/v1/quota', (req) => handleGetQuota(store, req));
  app.get('/api/v1/admin/quota/ledger', async (req) => {
    requireSandboxAdmin(store, req);
    return createSuccessResponse(store.ledgers.slice(0, 100));
  });
  app.get('/api/v1/admin/channels', async (req) => {
    requireSandboxAdmin(store, req);
    const { capability } = parseBody(CapQuerySchema, req.query ?? {});
    const list = Array.from(store.channels.values())
      .filter((c) => !capability || c.capability === capability)
      .map(stripChannelSecret);
    return createSuccessResponse(list);
  });
  app.post('/api/v1/admin/channels', (req, rep) => handleCreateChannel(store, req, rep));
  app.patch('/api/v1/admin/channels/:id', (req) => handleUpdateChannel(store, req));
  app.delete('/api/v1/admin/channels/:id', async (req) => {
    requireSandboxAdmin(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    if (!store.channels.delete(id)) throw new AppError('CHANNEL_NOT_FOUND');
    return createSuccessResponse({ deleted: true });
  });
  app.post('/api/v1/admin/channels/:id/test', (req) => handleTestChannel(store, req));
}
