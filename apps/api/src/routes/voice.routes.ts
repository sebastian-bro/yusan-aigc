// Per-user AI voice cloning routes (/api/v1/voices) supporting multipart MP3/WAV and JSON asset clone.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { CloneVoiceInputSchema, createSuccessResponse } from '@yusan/shared';
import { z } from 'zod';
import type { AppServices } from '../app-context.js';
import { AppError } from '../lib/errors.js';
import { parseBody, requireAuthenticatedUser } from '../plugins/auth-guard.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });
const MultipartVoiceMetaSchema = z.object({
  name: z.string().trim().min(1).max(40),
  previewText: z.string().trim().max(120).optional(),
});

export interface ParsedVoiceMultipart {
  name: string;
  previewText?: string;
  fileName: string;
  buffer: Buffer;
}

export async function parseVoiceCloneMultipart(
  request: FastifyRequest,
): Promise<ParsedVoiceMultipart> {
  let fileBuffer: Buffer | null = null;
  let fileName = '';
  let rawName = '';
  let rawPreviewText: string | undefined;
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      fileName = part.filename;
      fileBuffer = await part.toBuffer();
    } else if (part.fieldname === 'name' && typeof part.value === 'string') {
      rawName = part.value;
    } else if (part.fieldname === 'previewText' && typeof part.value === 'string') {
      rawPreviewText = part.value;
    }
  }
  if (!fileBuffer || !fileName) {
    throw new AppError('VALIDATION_ERROR', '请上传 MP3 或 WAV 格式的人声音频样本。');
  }
  const meta = parseBody(MultipartVoiceMetaSchema, {
    name: rawName,
    ...(rawPreviewText && rawPreviewText.trim().length > 0
      ? { previewText: rawPreviewText }
      : {}),
  });
  return {
    name: meta.name,
    previewText: meta.previewText,
    fileName,
    buffer: fileBuffer,
  };
}

async function handleListVoices(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const voices = await services.voices.listUserVoices(user.id);
  return createSuccessResponse(voices);
}

async function handleCloneVoice(
  services: AppServices,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const { user } = await requireAuthenticatedUser(services, request);
  if (request.isMultipart()) {
    const parsed = await parseVoiceCloneMultipart(request);
    const profile = await services.voices.cloneFromUploadedBuffer(user.id, parsed);
    return reply.status(201).send(createSuccessResponse(profile));
  }
  const body = parseBody(CloneVoiceInputSchema, request.body);
  const profile = await services.voices.cloneFromExistingAsset(user.id, body);
  return reply.status(201).send(createSuccessResponse(profile));
}

async function handleDeleteVoice(services: AppServices, request: FastifyRequest) {
  const { user } = await requireAuthenticatedUser(services, request);
  const { id } = parseBody(IdParamsSchema, request.params);
  await services.voices.deleteUserVoice(user.id, id);
  return createSuccessResponse({ deleted: true });
}

export function registerVoiceRoutes(app: FastifyInstance, services: AppServices): void {
  app.get('/api/v1/voices', (req) => handleListVoices(services, req));
  app.post('/api/v1/voices/clone', (req, rep) => handleCloneVoice(services, req, rep));
  app.delete('/api/v1/voices/:id', (req) => handleDeleteVoice(services, req));
}
