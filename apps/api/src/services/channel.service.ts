// AES-256-GCM encrypted global 5-capability AI channel CRUD and connectivity probe service.
import type { AiChannel, PrismaClient } from '@prisma/client';
import {
  AiHubRouter,
  decryptApiKey,
  encryptApiKey,
  maskApiKey,
  type ChannelCapability,
  type ChannelConfig,
} from '@yusan/ai-hub';
import {
  ChannelCapabilitySchema,
  ChannelDriverSchema,
  type Channel,
  type CreateChannelInput,
  type TestChannelConnectivityResult,
  type UpdateChannelInput,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { mapChannelDto } from '../lib/mappers-user.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';

export class ChannelService {
  private readonly prisma: PrismaClient;
  private readonly masterKey: string;
  private readonly router: AiHubRouter;

  constructor(prisma: PrismaClient, masterKey: string, router = new AiHubRouter()) {
    this.prisma = prisma;
    this.masterKey = masterKey;
    this.router = router;
  }

  async listChannels(capability?: string): Promise<Channel[]> {
    const rows = await this.prisma.aiChannel.findMany({
      where: capability ? { capability } : undefined,
      orderBy: [{ capability: 'asc' }, { weight: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapChannelDto);
  }

  async getActiveHubChannels(capability?: ChannelCapability): Promise<ChannelConfig[]> {
    const rows = await this.prisma.aiChannel.findMany({
      where: { enabled: true, ...(capability ? { capability } : {}) },
      orderBy: { weight: 'desc' },
    });
    return rows.map((row) => this.toHubConfig(row, this.decryptStoredApiKey(row.apiKeyEncrypted)));
  }

  async createChannel(input: CreateChannelInput): Promise<Channel> {
    const row = await this.prisma.aiChannel.create({
      data: {
        name: input.name,
        capability: input.capability,
        driver: input.driver,
        baseUrl: input.baseUrl,
        apiKeyEncrypted: encryptApiKey(input.apiKey, this.masterKey),
        apiKeyMask: maskApiKey(input.apiKey),
        modelId: input.modelId,
        extraModels: toInputJson(input.extraModels),
        capabilitiesMeta: toInputJson(input.capabilitiesMeta),
        extraHeaders: toNullableInputJson(input.extraHeaders ?? null),
        weight: input.weight,
        maxConcurrency: input.maxConcurrency,
        enabled: input.enabled,
        healthStatus: 'HEALTHY',
      },
    });
    return mapChannelDto(row);
  }

  async updateChannel(channelId: string, input: UpdateChannelInput): Promise<Channel> {
    const existing = await this.prisma.aiChannel.findUnique({ where: { id: channelId } });
    if (!existing) throw new AppError('CHANNEL_NOT_FOUND');
    if (!input.apiKey) {
      this.decryptStoredApiKey(existing.apiKeyEncrypted);
    }
    const updated = await this.prisma.aiChannel.update({
      where: { id: channelId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.driver !== undefined ? { driver: input.driver } : {}),
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.apiKey
          ? {
              apiKeyEncrypted: encryptApiKey(input.apiKey, this.masterKey),
              apiKeyMask: maskApiKey(input.apiKey),
            }
          : {}),
        ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
        ...(input.extraModels !== undefined ? { extraModels: toInputJson(input.extraModels) } : {}),
        ...(input.capabilitiesMeta !== undefined
          ? { capabilitiesMeta: toInputJson(input.capabilitiesMeta) }
          : {}),
        ...(input.extraHeaders !== undefined
          ? { extraHeaders: toNullableInputJson(input.extraHeaders) }
          : {}),
        ...(input.weight !== undefined ? { weight: input.weight } : {}),
        ...(input.maxConcurrency !== undefined ? { maxConcurrency: input.maxConcurrency } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      },
    });
    return mapChannelDto(updated);
  }

  async deleteChannel(channelId: string): Promise<void> {
    const existing = await this.prisma.aiChannel.findUnique({ where: { id: channelId } });
    if (!existing) throw new AppError('CHANNEL_NOT_FOUND');
    await this.prisma.aiChannel.delete({ where: { id: channelId } });
  }

  async testChannelConnectivity(channelId: string): Promise<TestChannelConnectivityResult> {
    const row = await this.prisma.aiChannel.findUnique({ where: { id: channelId } });
    if (!row) throw new AppError('CHANNEL_NOT_FOUND');
    const plainKey = this.decryptStoredApiKey(row.apiKeyEncrypted);
    const probe = await this.router.testChannelConnectivity(this.toHubConfig(row, plainKey));
    const checkedAt = new Date();
    const healthStatus = probe.ok
      ? 'HEALTHY'
      : probe.statusCode === 429
        ? 'DEGRADED'
        : 'CIRCUIT_OPEN';
    await this.prisma.aiChannel.update({
      where: { id: row.id },
      data: {
        healthStatus,
        lastLatencyMs: Math.max(0, Math.round(probe.latencyMs)),
        lastCheckedAt: checkedAt,
      },
    });
    return {
      ok: probe.ok,
      latencyMs: Math.max(0, Math.round(probe.latencyMs)),
      statusCode: probe.statusCode,
      messageZh: probe.ok
        ? '通道连通性正常，鉴权与接口响应通过。'
        : probe.message || '通道连通性测试失败。',
      checkedAt: checkedAt.toISOString(),
    };
  }

  private decryptStoredApiKey(ciphertext: string): string {
    try {
      return decryptApiKey(ciphertext, this.masterKey);
    } catch {
      throw new AppError(
        'CONFLICT',
        '密文密钥解密失败，已阻断写入以防覆盖既有密钥，请核对主密钥配置。',
        { reason: 'CRYPTO_DECRYPT_FAILED' },
      );
    }
  }

  private toHubConfig(row: AiChannel, apiKey: string): ChannelConfig {
    const cap = ChannelCapabilitySchema.safeParse(row.capability);
    const driver = ChannelDriverSchema.safeParse(row.driver);
    const extraConfig =
      typeof row.capabilitiesMeta === 'object' &&
      row.capabilitiesMeta !== null &&
      !Array.isArray(row.capabilitiesMeta)
        ? (row.capabilitiesMeta as Record<string, unknown>)
        : undefined;
    return {
      id: row.id,
      name: row.name,
      capability: cap.success ? cap.data : 'LLM',
      driver: driver.success ? driver.data : 'openai-compat',
      baseUrl: row.baseUrl,
      apiKey,
      model: row.modelId,
      enabled: row.enabled,
      weight: row.weight,
      maxConcurrency: row.maxConcurrency,
      featureTags: [],
      timeoutMs: 30000,
      ...(extraConfig ? { extraConfig } : {}),
    };
  }
}
