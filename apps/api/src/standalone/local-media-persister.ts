// Local-disk @yusan/worker MediaPersister with SSRF protection and magic-byte XSS defense.
import { writeFile } from 'node:fs/promises';
import { safeFetch } from '@yusan/ai-hub';
import {
  assertNotMarkupPayload,
  buildUserOutputKey,
  detectMediaFormat,
  SAME_ORIGIN_MEDIA_PREFIX,
  type MediaBufferResult,
  type MediaPersister,
  type PersistBufferParams,
  type PersistedMedia,
  type PersistUrlParams,
} from '@yusan/worker';
import { validateProxyStorageKey } from '../lib/storage-url.js';
import type { LocalDiskStorageService } from './local-storage.js';

const DEFAULT_MAX_PERSIST_BYTES = 200 * 1024 * 1024;
const DEFAULT_FETCH_TIMEOUT_MS = 60_000;

export interface LocalMediaPersisterOptions {
  maxBytes?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class LocalDiskMediaPersister implements MediaPersister {
  private readonly storage: LocalDiskStorageService;
  private readonly maxBytes: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl?: typeof fetch;

  constructor(storage: LocalDiskStorageService, options: LocalMediaPersisterOptions = {}) {
    this.storage = storage;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_PERSIST_BYTES;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl;
  }

  private buildFetchSignal(signal?: AbortSignal): AbortSignal {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    return signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  }

  async persistFromUrl(params: PersistUrlParams): Promise<PersistedMedia> {
    const response = await safeFetch(params.sourceUrl, {
      ...(params.headers ? { headers: params.headers } : {}),
      signal: this.buildFetchSignal(params.signal),
      maxResponseBytes: this.maxBytes,
      fetchImpl: this.fetchImpl,
    });
    if (!response.ok) {
      throw new Error(`拉取上游媒体失败，状态码 ${response.status}`);
    }
    const buffer = Buffer.from(response.bodyBytes);
    if (buffer.length === 0) {
      throw new Error('上游返回空媒体文件');
    }
    assertNotMarkupPayload(buffer);
    const detected = detectMediaFormat(buffer);
    if (!detected) {
      throw new Error('上游媒体内容签名未通过安全校验');
    }
    const storageKey = buildUserOutputKey(params.userId, params.workflowId, detected.extension);
    const publicUrl = await this.storage.putRawObject(storageKey, buffer, detected.mimeType);
    return {
      storageKey,
      publicUrl,
      contentType: detected.mimeType,
      sizeBytes: buffer.length,
    };
  }

  async persistBuffer(params: PersistBufferParams): Promise<PersistedMedia> {
    if (params.buffer.length === 0) {
      throw new Error('媒体写入内容不能为空');
    }
    if (params.buffer.length > this.maxBytes) {
      throw new Error('媒体文件大小超过安全上限');
    }
    assertNotMarkupPayload(params.buffer);
    const detected = detectMediaFormat(params.buffer);
    const ext = detected ? detected.extension : params.extension.replace(/^\./, '').toLowerCase();
    const contentType = detected ? detected.mimeType : (params.contentType ?? 'application/octet-stream');
    const storageKey = buildUserOutputKey(params.userId, params.workflowId, ext);
    const publicUrl = await this.storage.putRawObject(storageKey, params.buffer, contentType);
    return {
      storageKey,
      publicUrl,
      contentType,
      sizeBytes: params.buffer.length,
    };
  }

  async downloadToFile(
    url: string,
    targetPath: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<void> {
    const resolved = await this.readBuffer(url, signal, expectedUserId);
    if (!resolved) {
      throw new Error('无法读取目标媒体文件');
    }
    await writeFile(targetPath, resolved.buffer);
  }

  async readBuffer(
    url: string,
    signal?: AbortSignal,
    expectedUserId?: string,
  ): Promise<MediaBufferResult | null> {
    if (url.startsWith(SAME_ORIGIN_MEDIA_PREFIX)) {
      const key = validateProxyStorageKey(url.slice(SAME_ORIGIN_MEDIA_PREFIX.length));
      if (!key) return null;
      if (expectedUserId && !key.startsWith(`users/${expectedUserId}/`)) {
        throw new Error('Cross-user storage key access denied');
      }
      const { buffer, contentType } = await this.storage.getObjectWithMeta(key);
      return { buffer, mimeType: contentType };
    }
    if (/^https?:\/\//i.test(url)) {
      const response = await safeFetch(url, {
        signal: this.buildFetchSignal(signal),
        maxResponseBytes: this.maxBytes,
        fetchImpl: this.fetchImpl,
      });
      if (!response.ok || response.bodyBytes.byteLength === 0) return null;
      const buffer = Buffer.from(response.bodyBytes);
      const detected = detectMediaFormat(buffer);
      const headerMime = response.headers.get('content-type')?.split(';')[0]?.trim();
      return {
        buffer,
        mimeType: detected?.mimeType ?? headerMime ?? 'application/octet-stream',
      };
    }
    return null;
  }
}
