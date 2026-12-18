// Per-user AI voice cloning service with orphan rollback, magic-byte preview detection, and S3 persistence.
import type { PrismaClient } from '@prisma/client';
import { safeFetch, type AiHubRouter } from '@yusan/ai-hub';
import type { CloneVoiceInput, VoiceProfile } from '@yusan/shared';
import { AppError, isAppError } from '../lib/errors.js';
import { mapVoiceProfileDto } from '../lib/mappers-workflow.js';
import { estimateAudioDurationSec } from '../lib/wav-util.js';
import { detectMagicSignature, validateUploadBuffer } from './storage-magic.js';
import type { StoragePort } from './storage.service.js';

export const VOICE_SAMPLE_MAX_BYTES = 15 * 1024 * 1024;

export interface VoiceServiceOptions {
  fetchImpl?: typeof fetch;
  allowPrivateHosts?: boolean;
}

function extractUserStorageKey(userId: string, url: string | null): string | null {
  if (!url) return null;
  const marker = `/users/${userId}/`;
  const idx = url.indexOf(marker);
  if (idx < 0) return null;
  const rawKey = url.slice(idx + 1).split('?')[0] ?? '';
  return rawKey.startsWith(`users/${userId}/`) ? rawKey : null;
}

export class VoiceService {
  private readonly prisma: PrismaClient;
  private readonly storage: StoragePort;
  private readonly aiHub: AiHubRouter;
  private readonly fetchImpl?: typeof fetch;
  private readonly allowPrivateHosts?: boolean;

  constructor(
    prisma: PrismaClient,
    storage: StoragePort,
    aiHub: AiHubRouter,
    options: VoiceServiceOptions = {},
  ) {
    this.prisma = prisma;
    this.storage = storage;
    this.aiHub = aiHub;
    this.fetchImpl = options.fetchImpl;
    this.allowPrivateHosts = options.allowPrivateHosts;
  }

  async listUserVoices(userId: string): Promise<VoiceProfile[]> {
    const rows = await this.prisma.userVoiceProfile.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapVoiceProfileDto);
  }

  async cloneFromUploadedBuffer(
    userId: string,
    params: { name: string; fileName: string; buffer: Buffer; previewText?: string },
  ): Promise<VoiceProfile> {
    const validated = validateUploadBuffer(params.buffer, params.fileName, VOICE_SAMPLE_MAX_BYTES);
    if (validated.kind !== 'AUDIO') {
      throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持上传 MP3 或 WAV 音频文件（15MB 以内）。');
    }
    const uploaded = await this.storage.uploadValidatedAsset(
      userId,
      params.fileName,
      params.buffer,
      VOICE_SAMPLE_MAX_BYTES,
    );
    const sampleDurationSec = estimateAudioDurationSec(params.buffer, uploaded.mimeType);
    let assetId: string | null = null;
    try {
      const asset = await this.prisma.mediaAsset.create({
        data: {
          userId,
          kind: 'AUDIO',
          fileName: uploaded.safeFileName,
          storageKey: uploaded.storageKey,
          publicUrl: uploaded.publicUrl,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          roleTag: 'VOICE_SAMPLE',
          durationSec: sampleDurationSec,
        },
      });
      assetId = asset.id;
      return await this.cloneAndPersist(userId, {
        name: params.name,
        sampleAssetId: asset.id,
        fileName: uploaded.safeFileName,
        mimeType: uploaded.mimeType,
        buffer: params.buffer,
        sampleDurationSec,
        previewText: params.previewText,
      });
    } catch (error) {
      await this.storage.deleteKey(uploaded.storageKey).catch(() => undefined);
      if (assetId) {
        await this.prisma.mediaAsset.delete({ where: { id: assetId } }).catch(() => undefined);
      }
      throw error;
    }
  }

  async cloneFromExistingAsset(userId: string, input: CloneVoiceInput): Promise<VoiceProfile> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: input.sampleAssetId, userId },
    });
    if (!asset) throw new AppError('ASSET_NOT_FOUND', '未找到指定的音频素材文件。');
    if (asset.kind !== 'AUDIO') {
      throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持 MP3 或 WAV 音频素材。');
    }
    const buffer = await this.storage.getObjectBuffer(asset.storageKey);
    const validated = validateUploadBuffer(buffer, asset.fileName, VOICE_SAMPLE_MAX_BYTES);
    if (validated.kind !== 'AUDIO') {
      throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持 MP3 或 WAV 音频素材。');
    }
    return this.cloneAndPersist(userId, {
      name: input.name,
      sampleAssetId: asset.id,
      fileName: asset.fileName,
      mimeType: validated.mimeType,
      buffer,
      sampleDurationSec: asset.durationSec ?? estimateAudioDurationSec(buffer, validated.mimeType),
      previewText: input.previewText,
    });
  }

  async deleteUserVoice(userId: string, voiceId: string): Promise<void> {
    const voice = await this.prisma.userVoiceProfile.findFirst({
      where: { id: voiceId, userId },
    });
    if (!voice) throw new AppError('VOICE_NOT_FOUND');
    await this.prisma.userVoiceProfile.delete({ where: { id: voice.id } });
    const previewKey = extractUserStorageKey(userId, voice.previewAudioUrl);
    if (previewKey) {
      await this.storage.deleteKey(previewKey).catch(() => undefined);
    }
    const remainingRefs = await this.prisma.userVoiceProfile.count({
      where: { sampleAssetId: voice.sampleAssetId, userId },
    });
    if (remainingRefs === 0) {
      const sample = await this.prisma.mediaAsset.findFirst({
        where: { id: voice.sampleAssetId, userId, roleTag: 'VOICE_SAMPLE' },
      });
      if (sample) {
        await this.storage.deleteKey(sample.storageKey).catch(() => undefined);
        await this.prisma.mediaAsset.delete({ where: { id: sample.id } }).catch(() => undefined);
      }
    }
  }

  private async cloneAndPersist(
    userId: string,
    params: {
      name: string;
      sampleAssetId: string;
      fileName: string;
      mimeType: string;
      buffer: Buffer;
      sampleDurationSec: number | null;
      previewText?: string;
    },
  ): Promise<VoiceProfile> {
    const routed = await this.invokeCloneRouter(params);
    const previewAudioUrl = await this.persistPreviewAudio(
      userId,
      routed.data.previewAudioBase64,
      routed.data.previewAudioUrl,
    );
    const created = await this.prisma.userVoiceProfile.create({
      data: {
        userId,
        name: params.name,
        sampleAssetId: params.sampleAssetId,
        channelId: routed.channelId,
        driver: routed.driver,
        providerVoiceId: routed.data.providerVoiceId,
        previewAudioUrl,
        sampleDurationSec: params.sampleDurationSec,
        status: 'READY',
        errorMessage: null,
      },
    });
    return mapVoiceProfileDto(created);
  }

  private async invokeCloneRouter(params: {
    name: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
    previewText?: string;
  }) {
    try {
      return await this.aiHub.cloneVoice(
        {},
        {
          audioBuffer: params.buffer,
          fileName: params.fileName,
          mimeType: params.mimeType,
          voiceName: params.name,
          ...(params.previewText ? { previewText: params.previewText } : {}),
        },
      );
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError('VOICE_CLONE_FAILED');
    }
  }

  private async persistValidatedPreviewBuffer(userId: string, buffer: Buffer): Promise<string | null> {
    const detected = detectMagicSignature(buffer);
    if (!detected || detected.kind !== 'AUDIO' || detected.extensions.length === 0) {
      return null;
    }
    const ext = detected.extensions[0]!;
    const uploaded = await this.storage.uploadValidatedAsset(
      userId,
      `voice-preview.${ext}`,
      buffer,
      VOICE_SAMPLE_MAX_BYTES,
    );
    return uploaded.publicUrl;
  }

  private async persistPreviewAudio(
    userId: string,
    previewBase64?: string,
    previewUrl?: string,
  ): Promise<string | null> {
    if (previewBase64) {
      return this.persistValidatedPreviewBuffer(userId, Buffer.from(previewBase64, 'base64'));
    }
    if (previewUrl) {
      if (previewUrl.startsWith('/api/v1/media/files/')) return previewUrl;
      if (!/^https?:\/\//i.test(previewUrl)) return null;
      const downloaded = await safeFetch(previewUrl, {
        maxResponseBytes: VOICE_SAMPLE_MAX_BYTES,
        fetchImpl: this.fetchImpl,
        allowPrivateHosts: this.allowPrivateHosts,
      }).catch(() => null);
      if (!downloaded || !downloaded.ok || downloaded.bodyBytes.byteLength === 0) return null;
      return this.persistValidatedPreviewBuffer(userId, Buffer.from(downloaded.bodyBytes));
    }
    return null;
  }
}
