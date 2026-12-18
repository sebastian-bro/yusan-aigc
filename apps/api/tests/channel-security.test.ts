// Offline unit tests proving ChannelService hard-blocks writes when stored ciphertext cannot decrypt.
import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { encryptApiKey, maskApiKey } from '@yusan/ai-hub';
import { describe, expect, it, vi } from 'vitest';
import { ChannelService } from '../src/services/channel.service.js';

function createChannelRow(ciphertext: string) {
  const now = new Date();
  return {
    id: 'ch_1',
    capability: 'VIDEO',
    driver: 'mock',
    name: '主力视频渠道',
    baseUrl: 'https://video.example.com/v1',
    apiKeyEncrypted: ciphertext,
    apiKeyMask: maskApiKey('demo-secret-key-0001'),
    modelId: 'video-v1',
    extraModels: [],
    capabilitiesMeta: {
      supportedAspectRatios: ['9:16'],
      supportedDurations: [5, 8],
      supportsImageToVideo: true,
      supportsFirstLastFrame: false,
    },
    extraHeaders: null,
    weight: 100,
    maxConcurrency: 5,
    enabled: true,
    healthStatus: 'HEALTHY',
    lastLatencyMs: 120,
    lastCheckedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

describe('ChannelService decrypt-failure write blocking', () => {
  it('blocks channel updates without replacement apiKey when ciphertext is corrupted or master key mismatches', async () => {
    const keyA = crypto.randomBytes(32).toString('hex');
    const keyB = crypto.randomBytes(32).toString('hex');
    const validCipherWithA = encryptApiKey('secret-token-value-123456', keyA);
    const storedRow = createChannelRow(validCipherWithA);
    const updateSpy = vi.fn(async () => storedRow);
    const prismaStub = {
      aiChannel: {
        findUnique: vi.fn(async () => storedRow),
        findMany: vi.fn(async () => [storedRow]),
        update: updateSpy,
      },
    } as unknown as PrismaClient;

    const wrongKeyService = new ChannelService(prismaStub, keyB);
    await expect(wrongKeyService.updateChannel('ch_1', { name: '尝试改名' })).rejects.toMatchObject({
      code: 'CONFLICT',
      statusCode: 409,
      details: { reason: 'CRYPTO_DECRYPT_FAILED' },
    });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(storedRow.apiKeyEncrypted).toBe(validCipherWithA);

    await expect(wrongKeyService.testChannelConnectivity('ch_1')).rejects.toMatchObject({
      details: { reason: 'CRYPTO_DECRYPT_FAILED' },
    });
    await expect(wrongKeyService.getActiveHubChannels('VIDEO')).rejects.toMatchObject({
      details: { reason: 'CRYPTO_DECRYPT_FAILED' },
    });

    storedRow.apiKeyEncrypted = 'corrupted:not-valid-gcm';
    const rightKeyService = new ChannelService(prismaStub, keyA);
    await expect(rightKeyService.updateChannel('ch_1', { enabled: false })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'CRYPTO_DECRYPT_FAILED' },
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('allows updates cleanly when stored ciphertext decrypts with matching master key', async () => {
    const keyA = crypto.randomBytes(32).toString('hex');
    const storedRow = createChannelRow(encryptApiKey('secret-token-value-123456', keyA));
    const updateSpy = vi.fn(async () => ({ ...storedRow, name: '更新后名称' }));
    const prismaStub = {
      aiChannel: {
        findUnique: vi.fn(async () => storedRow),
        update: updateSpy,
      },
    } as unknown as PrismaClient;

    const svc = new ChannelService(prismaStub, keyA);
    const result = await svc.updateChannel('ch_1', { name: '更新后名称' });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(result.name).toBe('更新后名称');
  });
});
