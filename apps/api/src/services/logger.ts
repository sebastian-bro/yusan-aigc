// Structured Pino logger configuration with strict credential and header redaction.
import pino, { type Logger, type LoggerOptions } from 'pino';

export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  '*.apiKey',
  '*.apiKeyEncrypted',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.token',
  '*.accessToken',
  '*.secret',
  'body.apiKey',
  'body.password',
  'body.token',
];

export function createLoggerOptions(level: string): LoggerOptions {
  return {
    level,
    redact: {
      paths: [...REDACT_PATHS],
      censor: '[REDACTED]',
    },
    serializers: {
      err: pino.stdSerializers.err,
    },
  };
}

export function createLogger(level = 'info'): Logger {
  return pino(createLoggerOptions(level));
}
