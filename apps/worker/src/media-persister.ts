// SSRF-protected upstream AI media downloader and user-scoped S3/MinIO persister.
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { safeFetch, type DnsLookupFn } from '@yusan/ai-hub';
import type { WorkerS3Config } from './config.js';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,80}$/;

const EXTENSION_MIME_MAP: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  opus: 'audio/opus',
};

const MIME_EXTENSION_MAP: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/aac': 'aac',
  'audio/opus': 'opus',
};

export interface PersistedMedia {
  storageKey: string;
  publicUrl: string;
  contentType: string;
  sizeBytes: number;
}

export interface PersistUrlParams {
  sourceUrl: string;
  userId: string;
  workflowId: string;
  fallbackExtension: string;
  signal?: AbortSignal;
}

export interface PersistBufferParams {
  buffer: Buffer;
  userId: string;
  workflowId: string;
  extension: string;
  contentType?: string;
}

export interface MediaPersister {
  persistFromUrl(params: PersistUrlParams): Promise<PersistedMedia>;
  persistBuffer(params: PersistBufferParams): Promise<PersistedMedia>;
  downloadToFile(url: string, targetPath: string, signal?: AbortSignal): Promise<void>;
}

const SAME_ORIGIN_MEDIA_PREFIX = '/api/v1/media/files/';

export interface S3PutClient {
  putObject(input: {
    bucket: string;
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<void>;
  getObject?(input: { bucket: string; key: string }): Promise<Buffer>;
}

export interface S3MediaPersisterOptions {
  s3: WorkerS3Config;
  putClient?: S3PutClient;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  maxBytes?: number;
  timeoutMs?: number;
  uuidFactory?: () => string;
}

function assertSafeSegment(value: string, fieldName: string): string {
  if (!SAFE_SEGMENT_RE.test(value)) {
    throw new Error(`Invalid storage key segment for ${fieldName}`);
  }
  return value;
}

function normalizeExtension(rawExt: string): string {
  const cleaned = rawExt.trim().toLowerCase().replace(/^\./, '');
  if (!(cleaned in EXTENSION_MIME_MAP)) {
    throw new Error(`Unsupported media file extension: ${cleaned}`);
  }
  return cleaned;
}

function inferExtension(url: URL, contentTypeHeader: string | null, fallbackExt: string): string {
  const mime = contentTypeHeader?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime.length > 0 && mime in MIME_EXTENSION_MAP) {
    return MIME_EXTENSION_MAP[mime] ?? normalizeExtension(fallbackExt);
  }
  const lastSegment = url.pathname.split('/').pop() ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx > 0) {
    const candidate = lastSegment.slice(dotIdx + 1).toLowerCase();
    if (candidate in EXTENSION_MIME_MAP) {
      return candidate;
    }
  }
  return normalizeExtension(fallbackExt);
}

function createDefaultS3PutClient(config: WorkerS3Config): S3PutClient {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
  });
  return {
    async putObject({ bucket, key, body, contentType }) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },
    async getObject({ bucket, key }) {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) {
        throw new Error(`Object storage returned empty body for key: ${key}`);
      }
      return Buffer.from(await res.Body.transformToByteArray());
    },
  };
}

export function buildUserOutputKey(
  userId: string,
  workflowId: string,
  extension: string,
  id: string = randomUUID(),
): string {
  const safeUser = assertSafeSegment(userId, 'userId');
  const safeWf = assertSafeSegment(workflowId, 'workflowId');
  const safeExt = normalizeExtension(extension);
  return `users/${safeUser}/outputs/${safeWf}/${id}.${safeExt}`;
}

export class S3MediaPersister implements MediaPersister {
  private readonly s3: WorkerS3Config;
  private readonly putClient: S3PutClient;
  private readonly fetchImpl?: typeof fetch;
  private readonly dnsLookup?: DnsLookupFn;
  private readonly maxBytes: number;
  private readonly timeoutMs: number;
  private readonly uuidFactory: () => string;

  constructor(options: S3MediaPersisterOptions) {
    this.s3 = options.s3;
    this.putClient = options.putClient ?? createDefaultS3PutClient(options.s3);
    this.fetchImpl = options.fetchImpl;
    this.dnsLookup = options.dnsLookup;
    this.maxBytes = options.maxBytes ?? 200 * 1024 * 1024;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.uuidFactory = options.uuidFactory ?? randomUUID;
  }

  private isTrustedOwnStorageUrl(rawUrl: string): boolean {
    try {
      const target = new URL(rawUrl);
      const endpointOrigin = new URL(this.s3.endpoint).origin;
      if (target.origin === endpointOrigin) {
        return true;
      }
      const trimmedPublic = this.s3.publicUrl.trim();
      return trimmedPublic.length > 0 && target.origin === new URL(trimmedPublic).origin;
    } catch {
      return false;
    }
  }

  private buildPublicMediaUrl(storageKey: string): string {
    const base = this.s3.publicUrl.trim().replace(/\/+$/, '');
    if (base.length === 0) {
      return `${SAME_ORIGIN_MEDIA_PREFIX}${storageKey}`;
    }
    const bucketSuffix = `/${this.s3.bucket}`;
    return base.endsWith(bucketSuffix) ? `${base}/${storageKey}` : `${base}${bucketSuffix}/${storageKey}`;
  }

  private async fetchBytes(
    rawUrl: string,
    allowTrustedStorage: boolean,
    signal?: AbortSignal,
  ): Promise<{ buffer: Buffer; contentType: string | null; parsedUrl: URL }> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const response = await safeFetch(rawUrl, {
      method: 'GET',
      signal: combinedSignal,
      maxResponseBytes: this.maxBytes,
      allowPrivateHosts: allowTrustedStorage && this.isTrustedOwnStorageUrl(rawUrl),
      dnsLookup: this.dnsLookup,
      fetchImpl: this.fetchImpl,
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch upstream media (HTTP ${response.status})`);
    }
    if (response.bodyBytes.byteLength === 0) {
      throw new Error('Upstream media returned an empty response body');
    }
    return {
      buffer: Buffer.from(response.bodyBytes),
      contentType: response.headers.get('content-type'),
      parsedUrl: new URL(response.url),
    };
  }

  async persistFromUrl(params: PersistUrlParams): Promise<PersistedMedia> {
    const { buffer, contentType, parsedUrl } = await this.fetchBytes(
      params.sourceUrl,
      false,
      params.signal,
    );
    const ext = inferExtension(parsedUrl, contentType, params.fallbackExtension);
    const resolvedMime =
      contentType?.split(';')[0]?.trim() || EXTENSION_MIME_MAP[ext] || 'application/octet-stream';
    return this.persistBuffer({
      buffer,
      userId: params.userId,
      workflowId: params.workflowId,
      extension: ext,
      contentType: resolvedMime,
    });
  }

  async persistBuffer(params: PersistBufferParams): Promise<PersistedMedia> {
    if (params.buffer.byteLength === 0) {
      throw new Error('Cannot persist an empty media buffer');
    }
    if (params.buffer.byteLength > this.maxBytes) {
      throw new Error(`Media buffer exceeds max size limit (${this.maxBytes} bytes)`);
    }
    const safeExt = normalizeExtension(params.extension);
    const storageKey = buildUserOutputKey(
      params.userId,
      params.workflowId,
      safeExt,
      this.uuidFactory(),
    );
    const contentType =
      params.contentType ?? EXTENSION_MIME_MAP[safeExt] ?? 'application/octet-stream';
    await this.putClient.putObject({
      bucket: this.s3.bucket,
      key: storageKey,
      body: params.buffer,
      contentType,
    });
    return {
      storageKey,
      publicUrl: this.buildPublicMediaUrl(storageKey),
      contentType,
      sizeBytes: params.buffer.byteLength,
    };
  }

  async downloadToFile(url: string, targetPath: string, signal?: AbortSignal): Promise<void> {
    if (url.startsWith(SAME_ORIGIN_MEDIA_PREFIX)) {
      const storageKey = url.slice(SAME_ORIGIN_MEDIA_PREFIX.length).replace(/^\/+/, '');
      if (storageKey.length === 0 || storageKey.includes('..') || storageKey.includes('\\')) {
        throw new Error('Invalid same-origin storage key');
      }
      if (!this.putClient.getObject) {
        throw new Error('Storage client does not support reading same-origin media keys');
      }
      const buffer = await this.putClient.getObject({ bucket: this.s3.bucket, key: storageKey });
      await writeFile(targetPath, buffer);
      return;
    }
    const { buffer } = await this.fetchBytes(url, true, signal);
    await writeFile(targetPath, buffer);
  }
}
