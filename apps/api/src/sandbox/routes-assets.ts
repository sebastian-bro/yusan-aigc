// Sandbox user-owned MediaAsset upload (Magic Bytes validated), demo-pack, listing, and delete routes.
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createSuccessResponse, type Asset } from '@yusan/shared';
import { z } from 'zod';
import { getDemoPackSpecs } from '../lib/demo-pack.js';
import { AppError } from '../lib/errors.js';
import { parseBody } from '../plugins/auth-guard.js';
import { validateUploadBuffer } from '../services/storage-magic.js';
import { requireSandboxAuth } from './auth-helpers.js';
import type { SandboxStore } from './types.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const DemoPackBodySchema = z.object({ templateSlug: z.string().trim().max(60).optional() });

function readMultipartRoleTag(fields: Record<string, unknown>): string | null {
  const raw = fields.roleTag;
  const item = Array.isArray(raw) ? raw[0] : raw;
  if (typeof item === 'object' && item !== null && 'value' in item) {
    const val = (item as { value: unknown }).value;
    if (typeof val === 'string' && val.trim().length > 0) return val.trim().slice(0, 40);
  }
  return null;
}

async function handleUploadAsset(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const part = await request.file();
  if (!part) throw new AppError('VALIDATION_ERROR', '请选择需要上传的素材文件。');
  const buffer = await part.toBuffer();
  const verified = validateUploadBuffer(buffer, part.filename, 20 * 1024 * 1024);
  const mediaId = store.media.saveBuffer(user.id, verified.safeFileName, verified.mimeType, buffer);
  const roleTag = readMultipartRoleTag(part.fields as Record<string, unknown>) ?? '实拍素材';
  const asset: Asset = {
    id: `ast_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    kind: verified.kind,
    fileName: verified.safeFileName,
    mimeType: verified.mimeType,
    sizeBytes: buffer.length,
    storageKey: `users/${user.id}/uploads/${mediaId}.${verified.extension}`,
    publicUrl: store.media.urlFor(mediaId),
    roleTag,
    vlmTags: {
      subject: verified.safeFileName,
      category: '实拍素材',
      colors: ['自然光'],
      lighting: '柔和自然光',
      composition: '主体清晰居中',
      textures: ['高清细节'],
      mood: '真实有吸引力',
      suggestedSellingPoints: ['高清实拍质感', '突出核心卖点'],
      qualityScore: 90,
      rawSummary: '已上传实拍素材，可直接用于多镜头编排。',
    },
    width: null,
    height: null,
    durationSec: null,
    createdAt: new Date().toISOString(),
  };
  store.assets.set(asset.id, asset);
  return reply.status(201).send(createSuccessResponse(asset));
}

function handleDemoPack(store: SandboxStore, request: FastifyRequest, reply: FastifyReply) {
  const { user } = requireSandboxAuth(store, request);
  const body = parseBody(DemoPackBodySchema, request.body ?? {});
  const specs = getDemoPackSpecs(body.templateSlug);
  const nowIso = new Date().toISOString();
  const created: Asset[] = specs.map((spec) => {
    const mediaId = store.media.savePoster(
      user.id,
      spec.title,
      spec.subtitle,
      spec.roleTag,
      spec.accentFrom,
      spec.accentTo,
    );
    const asset: Asset = {
      id: `ast_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      kind: 'IMAGE',
      fileName: spec.fileName,
      mimeType: 'image/svg+xml',
      sizeBytes: 2400,
      storageKey: `users/${user.id}/demo/${spec.key}.svg`,
      publicUrl: store.media.urlFor(mediaId),
      roleTag: spec.roleTag,
      vlmTags: spec.vlmTags,
      width: 540,
      height: 960,
      durationSec: null,
      createdAt: nowIso,
    };
    store.assets.set(asset.id, asset);
    return asset;
  });
  return reply.status(201).send(createSuccessResponse(created));
}

export function registerSandboxAssetRoutes(app: FastifyInstance, store: SandboxStore): void {
  app.get('/api/v1/assets', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const list = Array.from(store.assets.values())
      .filter((a) => a.userId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return createSuccessResponse(list);
  });
  app.post('/api/v1/assets/upload', (req, rep) => handleUploadAsset(store, req, rep));
  app.post('/api/v1/assets/demo-pack', (req, rep) => handleDemoPack(store, req, rep));
  app.delete('/api/v1/assets/:id', async (req) => {
    const { user } = requireSandboxAuth(store, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    const existing = store.assets.get(id);
    if (!existing || existing.userId !== user.id) throw new AppError('ASSET_NOT_FOUND');
    store.assets.delete(id);
    return createSuccessResponse({ deleted: true });
  });
}
