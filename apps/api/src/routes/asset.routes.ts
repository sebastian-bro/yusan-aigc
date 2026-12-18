// User-owned media asset upload (Magic Bytes validated), demo-pack generator, listing, and deletion routes.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createSuccessResponse, PaginationQuerySchema } from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { createMinimalValidPngBuffer, getDemoPackSpecs } from '../lib/demo-pack.js';
import { AppError } from '../lib/errors.js';
import { mapAssetDto } from '../lib/mappers-workflow.js';
import { toInputJson } from '../lib/prisma.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const AssetListQuerySchema = PaginationQuerySchema.extend({
  kind: z.string().min(1).optional(),
});
const DemoPackBodySchema = z.object({
  templateSlug: z.string().trim().max(60).optional(),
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

async function handleUploadAsset(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const part = await request.file();
  if (!part) throw new AppError('VALIDATION_ERROR', '请选择需要上传的素材文件。');
  const buffer = await part.toBuffer();
  const uploaded = await services.storage.uploadValidatedAsset(user.id, part.filename, buffer);
  const query = request.query as Record<string, unknown> | undefined;
  const fieldRole = readMultipartField(part.fields as Record<string, unknown>, 'roleTag');
  const queryRole =
    typeof query?.roleTag === 'string' && query.roleTag.trim() ? query.roleTag.trim() : null;
  const roleTag = (fieldRole ?? queryRole ?? 'MATERIAL').slice(0, 40);
  const vlmTags =
    uploaded.kind === 'IMAGE'
      ? await services.creative.analyzeImageAsset(
          { buffer, imageUrl: uploaded.publicUrl, mimeType: uploaded.mimeType },
          roleTag,
        )
      : null;
  const asset = await services.prisma.mediaAsset.create({
    data: {
      userId: user.id,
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
  return reply.status(201).send(createSuccessResponse(mapAssetDto(asset)));
}

async function handleLoadDemoPack(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  const body = parseBody(DemoPackBodySchema, request.body ?? {});
  const specs = getDemoPackSpecs(body.templateSlug);
  const pngBuffer = createMinimalValidPngBuffer();
  const created = [];
  for (const spec of specs) {
    const uploaded = await services.storage.uploadValidatedAsset(user.id, spec.fileName, pngBuffer);
    const asset = await services.prisma.mediaAsset.create({
      data: {
        userId: user.id,
        kind: 'IMAGE',
        fileName: spec.fileName,
        storageKey: uploaded.storageKey,
        publicUrl: uploaded.publicUrl,
        mimeType: uploaded.mimeType,
        sizeBytes: uploaded.sizeBytes,
        roleTag: spec.roleTag,
        vlmTags: toInputJson(spec.vlmTags),
      },
    });
    created.push(mapAssetDto(asset));
  }
  return reply.status(201).send(createSuccessResponse(created));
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
  app.post('/api/v1/assets/demo-pack', (req, rep) => handleLoadDemoPack(services, req, rep));
  app.get('/api/v1/assets', (req) => handleListAssets(services, req));
  app.delete('/api/v1/assets/:id', (req) => handleDeleteAsset(services, req));
}
