// Zod-validated zero-config environment loader with persistent data/.secret fallback and isolated defaults.
import crypto from 'node:crypto';
import path from 'node:path';
import { DEFAULT_SITE_NAME } from '@yusan/shared';
import { z } from 'zod';
import { loadOrCreatePersistedSecrets } from './secret-store.js';

const BooleanFlagSchema = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return ['1', 'true', 'yes', 'on'].includes(val.trim().toLowerCase());
  });

const OptionalTrimmedString = z.preprocess(
  (v) => (typeof v === 'string' && v.trim().length === 0 ? undefined : v),
  z.string().trim().min(1).optional(),
);

const OptionalSecretSchema = (minLen: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim().length === 0 ? undefined : v),
    z.string().trim().min(minLen).optional(),
  );

export const ApiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(13101),
  DATA_DIR: z.string().trim().min(1).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  BRAND_NAME: z.string().trim().min(1).default(DEFAULT_SITE_NAME),
  DEPLOYMENT_MODE: z.enum(['SAAS', 'PRIVATE_PURE']).default('SAAS'),
  APP_BASE_URL: z.string().trim().default('http://127.0.0.1:13100'),
  DATABASE_URL: OptionalTrimmedString,
  REDIS_URL: OptionalTrimmedString,
  REDIS_PREFIX: z.string().trim().min(1).default('yusan:'),
  BULL_PREFIX: z.string().trim().min(1).default('yusan:bull'),
  JWT_SECRET: OptionalSecretSchema(16),
  JWT_EXPIRES_IN: z.string().trim().min(2).default('7d'),
  ENCRYPTION_MASTER_KEY: OptionalSecretSchema(32),
  S3_ENDPOINT: OptionalTrimmedString,
  S3_PUBLIC_URL: z.string().trim().default(''),
  S3_REGION: z.string().trim().default('us-east-1'),
  S3_BUCKET: z.string().trim().min(1).default('yusan-media'),
  S3_ACCESS_KEY: z.string().trim().default('yusan-local-access'),
  S3_SECRET_KEY: z.string().trim().default('yusan-local-secret'),
  S3_FORCE_PATH_STYLE: BooleanFlagSchema.default(true),
  UPLOAD_MAX_SIZE_MB: z.coerce.number().int().min(1).max(200).default(20),
  AI_HUB_MOCK_MODE: BooleanFlagSchema.default(false),
  FFMPEG_PATH: z.preprocess(
    (v) => (typeof v === 'string' && v.trim().length === 0 ? undefined : v),
    z.string().trim().min(1).default('ffmpeg'),
  ),
});

export type ApiEnv = Omit<
  z.infer<typeof ApiEnvSchema>,
  'DATA_DIR' | 'JWT_SECRET' | 'ENCRYPTION_MASTER_KEY'
> & {
  DATA_DIR: string;
  JWT_SECRET: string;
  ENCRYPTION_MASTER_KEY: string;
  ephemeralSecrets: boolean;
  secretFilePath: string | null;
  resolvedPort: number;
  uploadMaxBytes: number;
  runtimeMode: 'standalone' | 'clustered';
};

let vitestMemorySecrets: { jwtSecret: string; encryptionMasterKey: string } | null = null;

function resolveSecrets(
  explicitDataDir: string | undefined,
  resolvedDataDir: string,
  jwtInput: string | undefined,
  masterInput: string | undefined,
): { jwtSecret: string; masterKey: string; ephemeralSecrets: boolean; secretFilePath: string | null } {
  if (jwtInput && masterInput) {
    return { jwtSecret: jwtInput, masterKey: masterInput, ephemeralSecrets: false, secretFilePath: null };
  }
  if (!explicitDataDir && process.env.VITEST === 'true') {
    if (!vitestMemorySecrets) {
      vitestMemorySecrets = {
        jwtSecret: crypto.randomBytes(32).toString('hex'),
        encryptionMasterKey: crypto.randomBytes(32).toString('hex'),
      };
    }
    return {
      jwtSecret: jwtInput ?? vitestMemorySecrets.jwtSecret,
      masterKey: masterInput ?? vitestMemorySecrets.encryptionMasterKey,
      ephemeralSecrets: true,
      secretFilePath: null,
    };
  }
  const persisted = loadOrCreatePersistedSecrets(resolvedDataDir);
  return {
    jwtSecret: jwtInput ?? persisted.jwtSecret,
    masterKey: masterInput ?? persisted.encryptionMasterKey,
    ephemeralSecrets: true,
    secretFilePath: persisted.secretFilePath,
  };
}

export function loadApiEnv(rawEnv: Record<string, string | undefined> = process.env): ApiEnv {
  const parsed = ApiEnvSchema.parse(rawEnv);
  const resolvedDataDir = path.resolve(parsed.DATA_DIR ?? 'data');
  const secrets = resolveSecrets(
    parsed.DATA_DIR,
    resolvedDataDir,
    parsed.JWT_SECRET,
    parsed.ENCRYPTION_MASTER_KEY,
  );
  return {
    ...parsed,
    DATA_DIR: resolvedDataDir,
    JWT_SECRET: secrets.jwtSecret,
    ENCRYPTION_MASTER_KEY: secrets.masterKey,
    ephemeralSecrets: secrets.ephemeralSecrets,
    secretFilePath: secrets.secretFilePath,
    resolvedPort: parsed.PORT ?? parsed.API_PORT,
    uploadMaxBytes: parsed.UPLOAD_MAX_SIZE_MB * 1024 * 1024,
    runtimeMode: parsed.DATABASE_URL && parsed.REDIS_URL && parsed.S3_ENDPOINT ? 'clustered' : 'standalone',
  };
}

export function parseDurationToSeconds(spec: string, fallbackSeconds = 604800): number {
  const trimmed = spec.trim();
  const match = /^(\d+)([smhd]?)$/i.exec(trimmed);
  if (!match) return fallbackSeconds;
  const value = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  if (unit === 'd') return value * 86400;
  if (unit === 'h') return value * 3600;
  if (unit === 'm') return value * 60;
  return value;
}
