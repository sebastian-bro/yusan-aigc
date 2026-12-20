// User talking-head smart-edit routes (/api/v1/oral-edit/*) and admin preset CRUD (/api/v1/admin/oral-presets).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  CreateOralEditPresetInputSchema,
  createSuccessResponse,
  GenerateOralEditScriptInputSchema,
  OralSilenceModeSchema,
  ReanalyzeOralSilenceInputSchema,
  RenderOralEditInputSchema,
  UpdateOralEditPresetInputSchema,
  UpdateOralEditScriptInputSchema,
} from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { buildAttachmentDisposition, inferExtensionFromMime } from '../lib/http-media.js';
import { parseBody, requireAdminUser, requireAuthenticatedUser } from '../plugins/auth-guard.js';
import { ORAL_MAX_VIDEO_BYTES } from '../services/oral-edit-helpers.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const DownloadQuerySchema = z.object({ type: z.enum(['video', 'cover']).default('video') });

function readFieldString(fields: Record<string, unknown>, key: string): string | undefined {
  const raw = fields[key];
  const item = Array.isArray(raw) ? raw[0] : raw;
  if (typeof item === 'object' && item !== null && 'value' in item) {
    const val = (item as { value: unknown }).value;
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return undefined;
}

async function handleUploadOralProject(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  const { user } = await requireAuthenticatedUser(services, request);
  const part = await request.file({ limits: { fileSize: ORAL_MAX_VIDEO_BYTES, files: 1 } });
  if (!part) throw new AppError('VALIDATION_ERROR', '请先选择需要上传的口播视频文件。');
  const buffer = await part.toBuffer();
  const fields = part.fields as Record<string, unknown>;
  const cutRaw = readFieldString(fields, 'cutSilence');
  const silenceRaw = readFieldString(fields, 'silenceAggressiveness');
  const silenceParsed = silenceRaw ? OralSilenceModeSchema.safeParse(silenceRaw) : null;
  const created = await services.oralEdit.uploadAndAnalyze(user.id, {
    fileName: part.filename,
    buffer,
    title: readFieldString(fields, 'title'),
    presetId: readFieldString(fields, 'presetId'),
    cutSilence: cutRaw === undefined ? undefined : cutRaw !== 'false' && cutRaw !== '0',
    silenceAggressiveness: silenceParsed?.success ? silenceParsed.data : undefined,
  });
  return reply.status(201).send(createSuccessResponse(created));
}

async function handleDownloadOralProject(services: AppServices, request: FastifyRequest, reply: FastifyReply) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  const { type } = parseBody(DownloadQuerySchema, request.query ?? {});
  const { buffer, contentType, title } = await services.oralEdit.resolveDownload(user.id, id, type);
  const ext = inferExtensionFromMime(contentType, type === 'cover' ? 'jpg' : 'mp4');
  return reply
    .header('Content-Type', contentType)
    .header('Content-Disposition', buildAttachmentDisposition(title, ext))
    .header('Content-Length', String(buffer.length))
    .header('Cache-Control', 'private, no-store')
    .send(buffer);
}

function registerOralUserRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/oral-edit/presets', async (req) => {
    await requireAuthenticatedUser(services, req);
    return createSuccessResponse(await services.oralEdit.listPresets(false));
  });
  app.get('/api/v1/oral-edit/projects', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    return createSuccessResponse(await services.oralEdit.listProjects(user.id));
  });
  app.post('/api/v1/oral-edit/projects/upload', (req, rep) => handleUploadOralProject(services, req, rep));
  app.get('/api/v1/oral-edit/projects/:id', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    return createSuccessResponse(await services.oralEdit.getProject(user.id, parseBody(IdParamsSchema, req.params).id));
  });
  app.post('/api/v1/oral-edit/projects/:id/reanalyze', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    return createSuccessResponse(await services.oralEdit.reanalyzeSilence(user.id, id, parseBody(ReanalyzeOralSilenceInputSchema, req.body ?? {})));
  });
  app.post('/api/v1/oral-edit/projects/:id/generate-script', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    return createSuccessResponse(await services.oralEdit.generateScript(user.id, id, parseBody(GenerateOralEditScriptInputSchema, req.body)));
  });
  app.patch('/api/v1/oral-edit/projects/:id/script', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    return createSuccessResponse(await services.oralEdit.updateScript(user.id, id, parseBody(UpdateOralEditScriptInputSchema, req.body)));
  });
  app.post('/api/v1/oral-edit/projects/:id/render', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    return createSuccessResponse(await services.oralEdit.startRender(user.id, id, parseBody(RenderOralEditInputSchema, req.body)));
  });
  app.post('/api/v1/oral-edit/projects/:id/cancel', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    return createSuccessResponse(await services.oralEdit.cancelProject(user.id, parseBody(IdParamsSchema, req.params).id));
  });
  app.get('/api/v1/oral-edit/projects/:id/download', (req, rep) => handleDownloadOralProject(services, req, rep));
  app.delete('/api/v1/oral-edit/projects/:id', async (req) => {
    const { user } = await requireAuthenticatedUser(services, req);
    await services.oralEdit.deleteProject(user.id, parseBody(IdParamsSchema, req.params).id);
    return createSuccessResponse({ deleted: true });
  });
}

function registerOralAdminPresetRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/admin/oral-presets', async (req) => {
    await requireAdminUser(services, req);
    return createSuccessResponse(await services.oralEdit.listPresets(true));
  });
  app.post('/api/v1/admin/oral-presets', async (req, rep) => {
    await requireAdminUser(services, req);
    const created = await services.oralEdit.createPreset(parseBody(CreateOralEditPresetInputSchema, req.body));
    return rep.status(201).send(createSuccessResponse(created));
  });
  app.patch('/api/v1/admin/oral-presets/:id', async (req) => {
    await requireAdminUser(services, req);
    const { id } = parseBody(IdParamsSchema, req.params);
    return createSuccessResponse(await services.oralEdit.updatePreset(id, parseBody(UpdateOralEditPresetInputSchema, req.body)));
  });
  app.delete('/api/v1/admin/oral-presets/:id', async (req) => {
    await requireAdminUser(services, req);
    await services.oralEdit.deletePreset(parseBody(IdParamsSchema, req.params).id);
    return createSuccessResponse({ deleted: true });
  });
}

export function registerOralEditRoutes(app: FastifyInstance, services: AppServices): void {
  registerOralUserRoutes(app, services);
  registerOralAdminPresetRoutes(app, services);
}
