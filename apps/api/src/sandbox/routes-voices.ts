// Sandbox per-user AI voice cloning routes (/api/v1/voices) with Magic-Byte validation and WAV preview.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  CloneVoiceInputSchema,
  createSuccessResponse,
  type Asset,
  type VoiceProfile,
} from '@yusan/shared';
import { z } from 'zod';
import { AppError } from '../lib/errors.js';
import { estimateAudioDurationSec } from '../lib/wav-util.js';
import { parseBody } from '../plugins/auth-guard.js';
import { parseVoiceCloneMultipart } from '../routes/voice.routes.js';
import { validateUploadBuffer } from '../services/storage-magic.js';
import { VOICE_SAMPLE_MAX_BYTES } from '../services/voice.service.js';
import { requireSandboxAuth } from './auth-helpers.js';
import type { SandboxStore } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });

function extractSandboxMediaId(url: string | null): string | null {
  if (!url) return null;
  const match = /\/api\/v1\/sandbox-media\/([a-zA-Z0-9_-]+)/.exec(url);
  return match?.[1] ?? null;
}

function buildSandboxVoiceProfile(
  store: SandboxStore,
  params: {
    userId: string;
    name: string;
    sampleAssetId: string;
    sampleDurationSec: number | null;
    seedData: Buffer | string;
  },
): VoiceProfile {
  const audioChannel = Array.from(store.channels.values()).find(
    (c) => c.capability === 'AUDIO' && c.enabled,
  );
  const hash = crypto
    .createHash('sha256')
    .update(params.userId)
    .update(params.name)
    .update(params.seedData)
    .digest('hex')
    .slice(0, 8);
  const previewMediaId = store.media.saveDemoWav(params.userId, `voice-preview-${hash}`);
  const nowIso = new Date().toISOString();
  const profile: VoiceProfile = {
    id: `vp_${crypto.randomUUID().slice(0, 8)}`,
    userId: params.userId,
    name: params.name,
    sampleAssetId: params.sampleAssetId,
    channelId: audioChannel?.id ?? null,
    driver: audioChannel?.driver ?? 'mock',
    providerVoiceId: `mock_voice_${hash}`,
    previewAudioUrl: store.media.urlFor(previewMediaId),
    sampleDurationSec: params.sampleDurationSec,
    status: 'READY',
    errorMessage: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.voices.set(profile.id, profile);
  return profile;
}

async function handleCloneMultipart(
  store: SandboxStore,
  userId: string,
  request: FastifyRequest,
): Promise<VoiceProfile> {
  const parsed = await parseVoiceCloneMultipart(request);
  const verified = validateUploadBuffer(parsed.buffer, parsed.fileName, VOICE_SAMPLE_MAX_BYTES);
  if (verified.kind !== 'AUDIO') {
    throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持上传 MP3 或 WAV 音频文件（15MB 以内）。');
  }
  const mediaId = store.media.saveBuffer(userId, verified.safeFileName, verified.mimeType, parsed.buffer);
  const sampleDurationSec = estimateAudioDurationSec(parsed.buffer, verified.mimeType);
  const asset: Asset = {
    id: `ast_${crypto.randomUUID().slice(0, 8)}`,
    userId,
    kind: 'AUDIO',
    fileName: verified.safeFileName,
    mimeType: verified.mimeType,
    sizeBytes: parsed.buffer.length,
    storageKey: `users/${userId}/assets/${mediaId}.${verified.extension}`,
    publicUrl: store.media.urlFor(mediaId),
    roleTag: 'VOICE_SAMPLE',
    vlmTags: null,
    width: null,
    height: null,
    durationSec: sampleDurationSec,
    createdAt: new Date().toISOString(),
  };
  store.assets.set(asset.id, asset);
  return buildSandboxVoiceProfile(store, {
    userId,
    name: parsed.name,
    sampleAssetId: asset.id,
    sampleDurationSec,
    seedData: parsed.buffer,
  });
}

function handleCloneFromAsset(
  store: SandboxStore,
  userId: string,
  request: FastifyRequest,
): VoiceProfile {
  const body = parseBody(CloneVoiceInputSchema, request.body);
  const asset = store.assets.get(body.sampleAssetId);
  if (!asset || asset.userId !== userId) {
    throw new AppError('ASSET_NOT_FOUND', '未找到指定的音频素材文件。');
  }
  if (asset.kind !== 'AUDIO') {
    throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持 MP3 或 WAV 音频素材。');
  }
  const mediaId = extractSandboxMediaId(asset.publicUrl);
  const entry = mediaId ? store.media.get(mediaId) : null;
  if (entry) {
    const verified = validateUploadBuffer(entry.buffer, asset.fileName, VOICE_SAMPLE_MAX_BYTES);
    if (verified.kind !== 'AUDIO') {
      throw new AppError('UPLOAD_INVALID_FORMAT', '声音克隆仅支持 MP3 或 WAV 音频素材。');
    }
  }
  return buildSandboxVoiceProfile(store, {
    userId,
    name: body.name,
    sampleAssetId: asset.id,
    sampleDurationSec: asset.durationSec,
    seedData: entry?.buffer ?? asset.id,
  });
}

function handleDeleteVoice(store: SandboxStore, request: FastifyRequest) {
  const { user } = requireSandboxAuth(store, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const voice = store.voices.get(id);
  if (!voice || voice.userId !== user.id) throw new AppError('VOICE_NOT_FOUND');
  store.voices.delete(id);
  const previewMediaId = extractSandboxMediaId(voice.previewAudioUrl);
  if (previewMediaId) store.media.delete(previewMediaId);
  const stillReferenced = Array.from(store.voices.values()).some(
    (item) => item.userId === user.id && item.sampleAssetId === voice.sampleAssetId,
  );
  if (!stillReferenced) {
    const sample = store.assets.get(voice.sampleAssetId);
    if (sample && sample.userId === user.id && sample.roleTag === 'VOICE_SAMPLE') {
      const sampleMediaId = extractSandboxMediaId(sample.publicUrl);
      if (sampleMediaId) store.media.delete(sampleMediaId);
      store.assets.delete(sample.id);
    }
  }
  return createSuccessResponse({ deleted: true });
}

export function registerSandboxVoiceRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/voices', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const list = Array.from(store.voices.values())
      .filter((v) => v.userId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return createSuccessResponse(list);
  });
  app.post('/api/v1/voices/clone', async (req, rep: FastifyReply) => {
    const { user } = requireSandboxAuth(store, req);
    const profile = req.isMultipart()
      ? await handleCloneMultipart(store, user.id, req)
      : handleCloneFromAsset(store, user.id, req);
    return rep.status(201).send(createSuccessResponse(profile));
  });
  app.delete('/api/v1/voices/:id', (req) => handleDeleteVoice(store, req));
}
