// SSRF-protected upstream AI media downloader, magic-byte validator, and S3/MinIO persister.
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { safeFetch, type DnsLookupFn } from '@yusan/ai-hub';
import type { WorkerS3Config } from './config.js';
import {
  detectMediaFormat,
  EXTENSION_MIME_MAP,
  inferMimeFromKeyOrFallback,
  isNonPublicMediaUrl,
  normalizeAllowedExtension,
  SAME_ORIGIN_MEDIA_PREFIX,
} from './media-magic.js';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9_-]{1,80}$/;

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
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface PersistBufferParams {
  buffer: Buffer;
  userId: string;
  workflowId: string;
  extension: string;
  contentType?: string;
}

export interface MediaBufferResult {
  buffer: Buffer;
  mimeType: string;
}

export interface MediaPersister {
  persistFromUrl(params: PersistUrlParams): Promise<PersistedMedia>;
  persistBuffer(params: PersistBufferParams): Promise<PersistedMedia>;
  downloadToFile(
    url: string,
    targetPath: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<void>;
  readBuffer(
    url: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<MediaBufferResult | null>;
}

export interface S3PutClient {
  putObject(input: { bucket: string; key: string; body: Buffer; contentType: string }): Promise<void>;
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

function assertSafeStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/^\/+/, '');
  if (normalized.length === 0 || normalized.includes('..') || normalized.includes('\\')) {
    throw new Error('Invalid same-origin storage key');
  }
  return normalized;
}

function assertKeyOwnedByUser(storageKey: string, expectedUserId?: string): void {
  if (expectedUserId && !storageKey.startsWith(`users/${expectedUserId}/`)) {
    throw new Error('Cross-user storage key access denied');
  }
}

function createDefaultS3PutClient(config: WorkerS3Config): S3PutClient {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
  });
  return {
    async putObject({ bucket, key, body, contentType }) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
    },
    async getObject({ bucket, key }) {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) throw new Error(`Object storage returned empty body for key: ${key}`);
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
  const safeExt = normalizeAllowedExtension(extension);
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
      if (target.origin === new URL(this.s3.endpoint).origin) return true;
      const trimmedPublic = this.s3.publicUrl.trim();
      return trimmedPublic.length > 0 && target.origin === new URL(trimmedPublic).origin;
    } catch {
      return false;
    }
  }

  private extractOwnStorageKey(rawUrl: string): string | null {
    if (rawUrl.startsWith(SAME_ORIGIN_MEDIA_PREFIX)) {
      return assertSafeStorageKey(rawUrl.slice(SAME_ORIGIN_MEDIA_PREFIX.length));
    }
    if (!this.isTrustedOwnStorageUrl(rawUrl)) return null;
    try {
      const pathname = decodeURIComponent(new URL(rawUrl).pathname).replace(/^\/+/, '');
      const bucketPrefix = `${this.s3.bucket}/`;
      if (pathname.startsWith(bucketPrefix)) {
        return assertSafeStorageKey(pathname.slice(bucketPrefix.length));
      }
      return null;
    } catch {
      return null;
    }
  }

  private buildPublicMediaUrl(storageKey: string): string {
    const base = this.s3.publicUrl.trim().replace(/\/+$/, '');
    if (base.length === 0) return `${SAME_ORIGIN_MEDIA_PREFIX}${storageKey}`;
    const bucketSuffix = `/${this.s3.bucket}`;
    return base.endsWith(bucketSuffix) ? `${base}/${storageKey}` : `${base}${bucketSuffix}/${storageKey}`;
  }

  private async fetchBytes(
    rawUrl: string,
    allowTrustedStorage: boolean,
    signal?: AbortSignal,
    headers?: Record<string, string>,
  ): Promise<Buffer> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const response = await safeFetch(rawUrl, {
      method: 'GET',
      ...(headers ? { headers } : {}),
      signal: combinedSignal,
      maxResponseBytes: this.maxBytes,
      allowPrivateHosts: allowTrustedStorage && this.isTrustedOwnStorageUrl(rawUrl),
      dnsLookup: this.dnsLookup,
      fetchImpl: this.fetchImpl,
    });
    if (!response.ok) throw new Error(`Failed to fetch upstream media (HTTP ${response.status})`);
    if (response.bodyBytes.byteLength === 0) throw new Error('Upstream media returned an empty response body');
    return Buffer.from(response.bodyBytes);
  }

  async persistFromUrl(params: PersistUrlParams): Promise<PersistedMedia> {
    const buffer = await this.fetchBytes(params.sourceUrl, false, params.signal, params.headers);
    const detected = detectMediaFormat(buffer);
    if (!detected) {
      throw new Error('Upstream media payload failed magic-byte verification');
    }
    const canonicalMime = EXTENSION_MIME_MAP[detected.extension];
    if (!canonicalMime) {
      throw new Error(`Disallowed upstream media extension: ${detected.extension}`);
    }
    return this.persistBuffer({
      buffer,
      userId: params.userId,
      workflowId: params.workflowId,
      extension: detected.extension,
      contentType: canonicalMime,
    });
  }

  async persistBuffer(params: PersistBufferParams): Promise<PersistedMedia> {
    if (params.buffer.byteLength === 0) throw new Error('Cannot persist an empty media buffer');
    if (params.buffer.byteLength > this.maxBytes) {
      throw new Error(`Media buffer exceeds max size limit (${this.maxBytes} bytes)`);
    }
    const detected = detectMediaFormat(params.buffer);
    const safeExt = detected ? normalizeAllowedExtension(detected.extension) : normalizeAllowedExtension(params.extension);
    const contentType = EXTENSION_MIME_MAP[safeExt] ?? 'application/octet-stream';
    const storageKey = buildUserOutputKey(params.userId, params.workflowId, safeExt, this.uuidFactory());
    await this.putClient.putObject({ bucket: this.s3.bucket, key: storageKey, body: params.buffer, contentType });
    return { storageKey, publicUrl: this.buildPublicMediaUrl(storageKey), contentType, sizeBytes: params.buffer.byteLength };
  }

  async readBuffer(
    url: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<MediaBufferResult | null> {
    const ownKey = this.extractOwnStorageKey(url);
    if (ownKey) {
      assertKeyOwnedByUser(ownKey, expectedUserId);
      if (this.putClient.getObject) {
        const buffer = await this.putClient.getObject({ bucket: this.s3.bucket, key: ownKey });
        const detected = detectMediaFormat(buffer);
        return { buffer, mimeType: detected?.mimeType ?? inferMimeFromKeyOrFallback(ownKey) };
      }
    }
    if (url.startsWith(SAME_ORIGIN_MEDIA_PREFIX)) {
      throw new Error('Storage client does not support reading same-origin media keys');
    }
    if (this.isTrustedOwnStorageUrl(url) && isNonPublicMediaUrl(url)) {
      const buffer = await this.fetchBytes(url, true, signal);
      const detected = detectMediaFormat(buffer);
      return { buffer, mimeType: detected?.mimeType ?? inferMimeFromKeyOrFallback(url) };
    }
    return null;
  }

  async downloadToFile(
    url: string,
    targetPath: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<void> {
    const ownKey = this.extractOwnStorageKey(url);
    if (ownKey) {
      assertKeyOwnedByUser(ownKey, expectedUserId);
    }
    if (url.startsWith(SAME_ORIGIN_MEDIA_PREFIX)) {
      const loaded = await this.readBuffer(url, signal, expectedUserId);
      if (!loaded) throw new Error('Failed to read same-origin media key');
      await writeFile(targetPath, loaded.buffer);
      return;
    }
    const buffer = await this.fetchBytes(url, true, signal);
    await writeFile(targetPath, buffer);
  }
}

export { resolveExternalImageUrl, resolveExternalImageUrlList } from './media-resolve.js';
