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
  type FetchChannelModelsInput,
  type FetchChannelModelsResult,
  type ProbeChannelInput,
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
    const configs: ChannelConfig[] = [];
    for (const row of rows) {
      try {
        const plainKey = this.decryptStoredApiKey(row.apiKeyEncrypted);
        configs.push(this.toHubConfig(row, plainKey));
      } catch {
        console.warn(`[yusan-api] Skipping channel with unreadable ciphertext: ${row.id} (${row.name})`);
      }
    }
    return configs;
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
    const healthStatus = probe.ok ? 'HEALTHY' : probe.statusCode === 429 ? 'DEGRADED' : 'CIRCUIT_OPEN';
    await this.prisma.aiChannel.update({
      where: { id: row.id },
      data: { healthStatus, lastLatencyMs: Math.max(0, Math.round(probe.latencyMs)), lastCheckedAt: checkedAt },
    });
    return this.formatProbeResult(probe, checkedAt);
  }

  async probeDraftChannel(input: ProbeChannelInput): Promise<TestChannelConnectivityResult> {
    const config = await this.resolveTransientChannelConfig(
      input,
      '请先填写 API 密钥后再测试连通性。',
      '修改渠道域名/地址时，请重新填写 API 密钥后再测通。',
    );
    return this.formatProbeResult(await this.router.testChannelConnectivity(config), new Date());
  }

  private formatProbeResult(
    probe: { ok: boolean; latencyMs: number; statusCode?: number; message?: string },
    checkedAt: Date,
  ): TestChannelConnectivityResult {
    return {
      ok: probe.ok,
      latencyMs: Math.max(0, Math.round(probe.latencyMs)),
      statusCode: probe.statusCode,
      messageZh: probe.ok ? '通道连通性正常，鉴权与接口响应通过。' : probe.message || '通道连通性测试失败。',
      checkedAt: checkedAt.toISOString(),
    };
  }

  async fetchChannelModels(input: FetchChannelModelsInput): Promise<FetchChannelModelsResult> {
    const config = await this.resolveTransientChannelConfig(
      input,
      '请先填写 API 密钥后再拉取模型列表。',
      '修改渠道域名/地址时，请重新填写 API 密钥后再拉取模型列表。',
    );
    const result = await this.router.fetchChannelModels(config);
    return {
      ok: result.ok,
      supported: result.supported,
      models: result.models,
      latencyMs: Math.max(0, Math.round(result.latencyMs)),
      statusCode: result.statusCode,
      messageZh: result.message,
    };
  }

  private async resolveTransientChannelConfig(
    input: FetchChannelModelsInput,
    missingKeyMessage: string,
    originMismatchMessage: string,
  ): Promise<ChannelConfig> {
    let existingRow: AiChannel | null = null;
    let plainKey = input.apiKey?.trim() ?? '';
    if (!plainKey && input.channelId) {
      existingRow = await this.prisma.aiChannel.findUnique({ where: { id: input.channelId } });
      if (!existingRow) throw new AppError('CHANNEL_NOT_FOUND');
      this.assertSameProbeOrigin(input.baseUrl, existingRow.baseUrl, originMismatchMessage);
      plainKey = this.decryptStoredApiKey(existingRow.apiKeyEncrypted);
    }
    if (!plainKey) {
      throw new AppError('VALIDATION_ERROR', missingKeyMessage);
    }
    const extraConfig = this.buildExtraConfig({
      capabilitiesMeta: input.capabilitiesMeta,
      extraHeaders: input.extraHeaders ?? existingRow?.extraHeaders ?? null,
    });
    return {
      id: input.channelId ?? 'draft-probe',
      name: `draft:${input.driver}`,
      capability: input.capability,
      driver: input.driver,
      baseUrl: input.baseUrl,
      apiKey: plainKey,
      model: input.modelId?.trim() || '',
      enabled: true,
      weight: 100,
      maxConcurrency: 1,
      featureTags: [],
      timeoutMs: 15000,
      ...(extraConfig ? { extraConfig } : {}),
    };
  }

  private assertSameProbeOrigin(
    inputBaseUrl: string,
    storedBaseUrl: string,
    errorMessage: string,
  ): void {
    try {
      const inputOrigin = new URL(inputBaseUrl).origin.toLowerCase();
      const storedOrigin = new URL(storedBaseUrl).origin.toLowerCase();
      if (inputOrigin !== 'null' && inputOrigin === storedOrigin) return;
    } catch {
      throw new AppError('VALIDATION_ERROR', errorMessage);
    }
    throw new AppError('VALIDATION_ERROR', errorMessage);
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

  private extractStringHeaders(raw: unknown): Record<string, string> | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === 'string' && key.trim().length > 0 && value.trim().length > 0) {
        headers[key.trim()] = value.trim();
      }
    }
    return Object.keys(headers).length > 0 ? headers : undefined;
  }

  private buildExtraConfig(source: {
    capabilitiesMeta: unknown;
    extraHeaders: unknown;
  }): Record<string, unknown> | undefined {
    const base =
      typeof source.capabilitiesMeta === 'object' &&
      source.capabilitiesMeta !== null &&
      !Array.isArray(source.capabilitiesMeta)
        ? { ...(source.capabilitiesMeta as Record<string, unknown>) }
        : {};
    const existingHeaders = this.extractStringHeaders(base.headers);
    const rowHeaders = this.extractStringHeaders(source.extraHeaders);
    if (existingHeaders || rowHeaders) {
      base.headers = { ...existingHeaders, ...rowHeaders };
    }
    return Object.keys(base).length > 0 ? base : undefined;
  }

  private toHubConfig(row: AiChannel, apiKey: string): ChannelConfig {
    const cap = ChannelCapabilitySchema.safeParse(row.capability);
    const driver = ChannelDriverSchema.safeParse(row.driver);
    const extraConfig = this.buildExtraConfig(row);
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
      timeoutMs: 60000,
      ...(extraConfig ? { extraConfig } : {}),
    };
  }
}
