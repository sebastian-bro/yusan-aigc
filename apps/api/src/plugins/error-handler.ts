// Global Fastify error handler mapping AppError, ZodError, and AiHubError to Chinese API envelopes.
import type { FastifyError, FastifyInstance } from 'fastify';
import { isAiHubError } from '@yusan/ai-hub';
import { createErrorResponse, type ErrorCode } from '@yusan/shared';
import { ZodError } from 'zod';
import { isAppError } from '../lib/errors.js';

function mapAiHubErrorCode(code: string): { errorCode: ErrorCode; status: number } {
  if (code === 'NO_AVAILABLE_CHANNEL') {
    return { errorCode: 'CHANNEL_UNAVAILABLE', status: 503 };
  }
  if (code === 'ALL_CHANNELS_UNHEALTHY') {
    return { errorCode: 'NO_HEALTHY_CHANNEL', status: 503 };
  }
  if (code === 'UPSTREAM_TIMEOUT') {
    return { errorCode: 'UPSTREAM_TIMEOUT', status: 504 };
  }
  return { errorCode: 'UPSTREAM_PROVIDER_ERROR', status: 502 };
}

function mapFastifyCode(err: FastifyError): { errorCode: ErrorCode; status: number } | null {
  if (err.code === 'FST_REQ_FILE_TOO_LARGE') {
    return { errorCode: 'UPLOAD_FILE_TOO_LARGE', status: 413 };
  }
  if (err.statusCode === 429) {
    return { errorCode: 'RATE_LIMITED', status: 429 };
  }
  if (err.statusCode === 400) {
    return { errorCode: 'VALIDATION_ERROR', status: 400 };
  }
  return null;
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const meta = { requestId: request.id };
    if (isAppError(error)) {
      return reply
        .status(error.statusCode)
        .send(createErrorResponse(error.code, error.message, error.details, meta));
    }
    if (error instanceof ZodError) {
      const issues = error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return reply
        .status(400)
        .send(createErrorResponse('VALIDATION_ERROR', undefined, issues, meta));
    }
    if (isAiHubError(error)) {
      const mapped = mapAiHubErrorCode(error.code);
      return reply
        .status(mapped.status)
        .send(createErrorResponse(mapped.errorCode, undefined, undefined, meta));
    }
    const fastifyErr = error as FastifyError;
    const mappedFastify = mapFastifyCode(fastifyErr);
    if (mappedFastify) {
      return reply
        .status(mappedFastify.status)
        .send(createErrorResponse(mappedFastify.errorCode, undefined, undefined, meta));
    }
    request.log.error({ err: error }, 'Unhandled API error');
    return reply.status(500).send(createErrorResponse('INTERNAL_ERROR', undefined, undefined, meta));
  });
}
