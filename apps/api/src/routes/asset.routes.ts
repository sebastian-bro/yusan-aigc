// User-owned media asset upload, SSRF-safe multi-URL import, roleTag update, listing, and deletion routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createSuccessResponse,
  ImportImageUrlsInputSchema,
  PaginationQuerySchema,
  UpdateAssetInputSchema,
  type Asset,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { mapAssetDto } from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

const MAX_IMPORT_IMAGE_BYTES = 15 * 1024 * 1024;
const IdParamsSchema = z.object({ id: z.string().min(1) });
const AssetListQuerySchema = PaginationQuerySchema.extend({
  kind: z.string().min(1).optional(),
});

function readMultipartField(fields: Record<string, unknown>, key: string): string | null {
  const raw = fields[key];
  const item = Array.isArray(raw) ? raw[0] : raw;
  if (typeof item === 'object' && item !== null && 'value' in item) {
    const val = (item as { value: unknown }).value;
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

async function persistUploadedAssetRecord(
  services: AppServices,
  userId: string,
  fileName: string,
  buffer: Buffer,
  roleTag: string,
  maxBytes?: number,
  onUploaded?: (storageKey: string) => void,
) {
  const uploaded = await services.storage.uploadValidatedAsset(userId, fileName, buffer, maxBytes);
  onUploaded?.(uploaded.storageKey);
  const vlmTags =
    uploaded.kind === 'IMAGE'
      ? await services.creative.analyzeImageAsset(
          { buffer, imageUrl: uploaded.publicUrl, mimeType: uploaded.mimeType },
          roleTag,
        )
      : null;
  return services.prisma.mediaAsset.create({
    data: {
      userId,
      kind: uploaded.kind,
      fileName: uploaded.safeFileName,
      storageKey: uploaded.storageKey,
      publicUrl: uploaded.publicUrl,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes,
      roleTag,
      ...(vlmTags ? { vlmTags: toInputJson(vlmTags) } : {}),
    },
  });
}

async function handleUploadAsset(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const part = await request.file();
  if (!part) throw new AppError('VALIDATION_ERROR', '请选择需要上传的素材文件。');
  const buffer = await part.toBuffer();
  const query = request.query as Record<string, unknown> | undefined;
  const fieldRole = readMultipartField(part.fields as Record<string, unknown>, 'roleTag');
  const queryRole =
    typeof query?.roleTag === 'string' && query.roleTag.trim() ? query.roleTag.trim() : null;
  const roleTag = (fieldRole ?? queryRole ?? 'MATERIAL').slice(0, 40);
  const asset = await persistUploadedAssetRecord(services, user.id, part.filename, buffer, roleTag);
  return reply.status(201).send(createSuccessResponse(mapAssetDto(asset)));
}

async function rollbackImportedAssets(
  services: AppServices,
  uploadedKeys: readonly string[],
  createdIds: readonly string[],
): Promise<void> {
  for (const key of uploadedKeys) {
    await services.storage.deleteKey(key).catch(() => undefined);
  }
  for (const id of createdIds) {
    await services.prisma.mediaAsset.delete({ where: { id } }).catch(() => undefined);
  }
}

async function handleImportImageUrls(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const body = parseBody(ImportImageUrlsInputSchema, request.body);
  const roleTag = (body.roleTag?.trim() || '实拍主图').slice(0, 40);
  const uploadedKeys: string[] = [];
  const createdIds: string[] = [];
  const createdDtos: Asset[] = [];
  try {
    for (let i = 0; i < body.urls.length; i += 1) {
      const downloaded = await services.creative.downloadExternalImage(body.urls[i]!, i + 1);
      const row = await persistUploadedAssetRecord(
        services,
        user.id,
        downloaded.fileName,
        downloaded.buffer,
        roleTag,
        MAX_IMPORT_IMAGE_BYTES,
        (key) => { uploadedKeys.push(key); },
      );
      createdIds.push(row.id);
      createdDtos.push(mapAssetDto(row));
    }
    return reply.status(201).send(createSuccessResponse(createdDtos));
  } catch (err) {
    await rollbackImportedAssets(services, uploadedKeys, createdIds);
    throw err;
  }
}

async function handleUpdateAsset(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const body = parseBody(UpdateAssetInputSchema, request.body);
  const existing = await services.prisma.mediaAsset.findFirst({ where: { id, userId: user.id } });
  if (!existing) throw new AppError('ASSET_NOT_FOUND');
  const updated = await services.prisma.mediaAsset.update({
    where: { id: existing.id },
    data: { roleTag: body.roleTag },
  });
  return createSuccessResponse(mapAssetDto(updated));
}

async function handleListAssets(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const query = parseBody(AssetListQuerySchema, request.query ?? {});
  const where = {
    userId: user.id,
    ...(query.kind ? { kind: query.kind } : {}),
  };
  const [total, rows] = await Promise.all([
    services.prisma.mediaAsset.count({ where }),
    services.prisma.mediaAsset.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return createSuccessResponse(rows.map(mapAssetDto), {
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  });
}

async function handleDeleteAsset(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const asset = await services.prisma.mediaAsset.findFirst({ where: { id, userId: user.id } });
  if (!asset) throw new AppError('ASSET_NOT_FOUND');
  await services.storage.deleteKey(asset.storageKey);
  await services.prisma.mediaAsset.delete({ where: { id: asset.id } });
  return createSuccessResponse({ deleted: true });
}

export function registerAssetRoutes(app: FastifyInstance, services: AppServices): void {
  app.post('/api/v1/assets/upload', (req, rep) => handleUploadAsset(services, req, rep));
  app.post('/api/v1/assets/import-urls', (req, rep) => handleImportImageUrls(services, req, rep));
  app.patch('/api/v1/assets/:id', (req) => handleUpdateAsset(services, req));
  app.get('/api/v1/assets', (req) => handleListAssets(services, req));
  app.delete('/api/v1/assets/:id', (req) => handleDeleteAsset(services, req));
}
