// Zod-validated worker environment config with persistent data/.secret zero-config boot.
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import { loadOrCreatePersistedSecrets } from './secret-store.js';

const BooleanFlagSchema = z.preprocess((value: unknown) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return true;
    }
    if (normalized === 'false' || normalized === '0' || normalized === '') {
      return false;
    }
  }
  return value;
}, z.boolean());

const OptionalMasterKeySchema = z.preprocess((value: unknown) => {
  if (typeof value === 'string' && value.trim().length === 0) {
    return undefined;
  }
  return value;
}, z.string().trim().min(32).optional());

const OptionalSecretSchema = z.preprocess((value: unknown) => {
  if (typeof value === 'string' && value.trim().length === 0) {
    return undefined;
  }
  return value;
}, z.string().trim().min(16).optional());

const OptionalNonEmptyStringSchema = z.preprocess((value: unknown) => {
  if (typeof value === 'string' && value.trim().length === 0) {
    return undefined;
  }
  return value;
}, z.string().trim().min(1).optional());

const RawWorkerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATA_DIR: z.string().trim().optional(),
  DATABASE_URL: OptionalNonEmptyStringSchema,
  REDIS_URL: z.string().trim().min(1).default('redis://127.0.0.1:16379'),
  REDIS_PREFIX: z.string().trim().min(1).default('yusan:'),
  BULL_PREFIX: z.string().trim().min(1).default('yusan:bull'),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  ENCRYPTION_MASTER_KEY: OptionalMasterKeySchema,
  S3_ENDPOINT: z.string().trim().url().default('http://127.0.0.1:19000'),
  S3_PUBLIC_URL: z.string().trim().default(''),
  S3_REGION: z.string().trim().min(1).default('us-east-1'),
  S3_BUCKET: z.string().trim().min(1).default('yusan-media'),
  S3_ACCESS_KEY: z.string().trim().min(1).default('yusanadmin'),
  S3_SECRET_KEY: OptionalSecretSchema,
  S3_FORCE_PATH_STYLE: BooleanFlagSchema.default(true),
  FFMPEG_PATH: z.string().trim().min(1).default('ffmpeg'),
  FFPROBE_PATH: z.string().trim().min(1).default('ffprobe'),
  AI_HUB_MOCK_MODE: BooleanFlagSchema.default(false),
  POLL_INTERVAL_MS: z.coerce.number().int().min(50).max(30000).default(2500),
  POLL_TIMEOUT_MS: z.coerce.number().int().min(5000).max(900000).default(300000),
  MEDIA_DOWNLOAD_MAX_BYTES: z.coerce.number().int().min(1024).max(1024 * 1024 * 1024).default(200 * 1024 * 1024),
  MEDIA_DOWNLOAD_TIMEOUT_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  FFMPEG_TIMEOUT_MS: z.coerce.number().int().min(5000).max(600000).default(180000),
});

export interface WorkerS3Config {
  endpoint: string;
  publicUrl: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
}

export interface WorkerConfig {
  nodeEnv: 'development' | 'test' | 'production';
  dataDir: string;
  databaseUrl?: string;
  redisUrl: string;
  redisPrefix: string;
  bullPrefix: string;
  workerConcurrency: number;
  encryptionMasterKey: string;
  masterKeySource: 'env' | 'secret-file';
  s3: WorkerS3Config;
  ffmpegPath: string;
  ffprobePath: string;
  aiHubMockMode: boolean;
  pollIntervalMs: number;
  pollTimeoutMs: number;
  mediaDownloadMaxBytes: number;
  mediaDownloadTimeoutMs: number;
  ffmpegTimeoutMs: number;
}

function normalizeRedisPrefix(prefix: string): string {
  return prefix.endsWith(':') ? prefix : `${prefix}:`;
}

function resolvePublicUrl(rawPublicUrl: string): string {
  return rawPublicUrl.trim().replace(/\/+$/, '');
}

function resolveMasterKey(
  dataDir: string,
  provided?: string,
): { key: string; source: 'env' | 'secret-file' } {
  if (provided) {
    return { key: provided, source: 'env' };
  }
  const persisted = loadOrCreatePersistedSecrets(dataDir);
  return { key: persisted.encryptionMasterKey, source: 'secret-file' };
}

export function parseWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = RawWorkerEnvSchema.parse(env);
  const dataDir = parsed.DATA_DIR && parsed.DATA_DIR.length > 0 ? resolve(parsed.DATA_DIR) : resolve('data');
  const master = resolveMasterKey(dataDir, parsed.ENCRYPTION_MASTER_KEY);
  const s3SecretKey = parsed.S3_SECRET_KEY ?? randomBytes(24).toString('hex');
  return {
    nodeEnv: parsed.NODE_ENV,
    dataDir,
    databaseUrl: parsed.DATABASE_URL,
    redisUrl: parsed.REDIS_URL,
    redisPrefix: normalizeRedisPrefix(parsed.REDIS_PREFIX),
    bullPrefix: parsed.BULL_PREFIX.replace(/:+$/, ''),
    workerConcurrency: parsed.WORKER_CONCURRENCY,
    encryptionMasterKey: master.key,
    masterKeySource: master.source,
    s3: {
      endpoint: parsed.S3_ENDPOINT,
      publicUrl: resolvePublicUrl(parsed.S3_PUBLIC_URL),
      region: parsed.S3_REGION,
      bucket: parsed.S3_BUCKET,
      accessKey: parsed.S3_ACCESS_KEY,
      secretKey: s3SecretKey,
      forcePathStyle: parsed.S3_FORCE_PATH_STYLE,
    },
    ffmpegPath: parsed.FFMPEG_PATH,
    ffprobePath: parsed.FFPROBE_PATH,
    aiHubMockMode: parsed.AI_HUB_MOCK_MODE,
    pollIntervalMs: parsed.POLL_INTERVAL_MS,
    pollTimeoutMs: parsed.POLL_TIMEOUT_MS,
    mediaDownloadMaxBytes: parsed.MEDIA_DOWNLOAD_MAX_BYTES,
    mediaDownloadTimeoutMs: parsed.MEDIA_DOWNLOAD_TIMEOUT_MS,
    ffmpegTimeoutMs: parsed.FFMPEG_TIMEOUT_MS,
  };
}
