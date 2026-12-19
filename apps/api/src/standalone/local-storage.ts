// Local filesystem StoragePort implementation with path-traversal containment and Range streaming.
import crypto from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../lib/errors.js';
import { inferMimeTypeFromPath } from '../lib/http-media.js';
import {
  buildSafeStorageKey,
  validateLogoBuffer,
  validateUploadBuffer,
} from '../services/storage-magic.js';
import type {
  ByteRangeSpec,
  StoragePort,
  StoredObjectHead,
  StoredObjectPayload,
  StoredObjectStream,
  UploadedObjectResult,
} from '../services/storage.service.js';

const META_SUFFIX = '.meta.json';

function parseMetaContentType(raw: string, fallbackKey: string): string {
  try {
    const parsed = JSON.parse(raw) as { contentType?: unknown };
    if (typeof parsed.contentType === 'string' && parsed.contentType.trim().length > 0) {
      return parsed.contentType.trim();
    }
  } catch {
    return inferMimeTypeFromPath(fallbackKey);
  }
  return inferMimeTypeFromPath(fallbackKey);
}

export class LocalDiskStorageService implements StoragePort {
  public readonly rootDir: string;
  private readonly uploadMaxBytes: number;

  constructor(rootDir: string, uploadMaxBytes = 20 * 1024 * 1024) {
    this.rootDir = path.resolve(rootDir);
    this.uploadMaxBytes = uploadMaxBytes;
    mkdirSync(this.rootDir, { recursive: true });
  }

  private resolveContainedPath(storageKey: string): string {
    const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      !normalized ||
      normalized.includes('\0') ||
      normalized.includes('..') ||
      normalized.toLowerCase().endsWith(META_SUFFIX)
    ) {
      throw new AppError('VALIDATION_ERROR', '媒体存储路径不合法。');
    }
    const target = path.resolve(this.rootDir, normalized);
    if (target === this.rootDir || !target.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new AppError('VALIDATION_ERROR', '媒体存储路径超出安全目录范围。');
    }
    return target;
  }

  private async readContentType(filePath: string, storageKey: string): Promise<string> {
    try {
      const raw = await readFile(`${filePath}${META_SUFFIX}`, 'utf8');
      return parseMetaContentType(raw, storageKey);
    } catch {
      return inferMimeTypeFromPath(storageKey);
    }
  }

  public async putRawObject(
    storageKey: string,
    buffer: Buffer,
    contentType: string,
  ): Promise<string> {
    const filePath = this.resolveContainedPath(storageKey);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, buffer);
    await writeFile(`${filePath}${META_SUFFIX}`, JSON.stringify({ contentType }), 'utf8');
    return `/api/v1/media/files/${storageKey.replace(/\\/g, '/').replace(/^\/+/, '')}`;
  }

  async uploadValidatedAsset(
    userId: string,
    fileName: string,
    buffer: Buffer,
    maxBytes?: number,
  ): Promise<UploadedObjectResult> {
    const validated = validateUploadBuffer(buffer, fileName, maxBytes ?? this.uploadMaxBytes);
    const storageKey = buildSafeStorageKey(userId, 'assets', validated.extension);
    const publicUrl = await this.putRawObject(storageKey, buffer, validated.mimeType);
    return {
      kind: validated.kind,
      storageKey,
      publicUrl,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      safeFileName: validated.safeFileName,
    };
  }

  async uploadValidatedLogo(fileName: string, buffer: Buffer): Promise<UploadedObjectResult> {
    const validated = validateLogoBuffer(buffer, fileName);
    const storageKey = `branding/logo-${crypto.randomUUID()}.${validated.extension}`;
    const publicUrl = await this.putRawObject(storageKey, buffer, validated.mimeType);
    return {
      kind: 'IMAGE',
      storageKey,
      publicUrl,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      safeFileName: validated.safeFileName,
    };
  }

  async headObject(storageKey: string): Promise<StoredObjectHead> {
    const filePath = this.resolveContainedPath(storageKey);
    try {
      const info = await stat(filePath);
      if (!info.isFile()) throw new AppError('ASSET_NOT_FOUND', '未找到对应媒体文件。');
      const contentType = await this.readContentType(filePath, storageKey);
      return { contentLength: info.size, contentType };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError('ASSET_NOT_FOUND', '未找到对应媒体文件。');
    }
  }

  async getObjectStream(storageKey: string, range?: ByteRangeSpec): Promise<StoredObjectStream> {
    const head = await this.headObject(storageKey);
    const filePath = this.resolveContainedPath(storageKey);
    const stream = range
      ? createReadStream(filePath, { start: range.start, end: range.end })
      : createReadStream(filePath);
    const contentLength = range ? range.end - range.start + 1 : head.contentLength;
    return {
      stream,
      contentLength,
      contentType: head.contentType,
      ...(range ? { contentRange: `bytes ${range.start}-${range.end}/${head.contentLength}` } : {}),
    };
  }

  async getObjectWithMeta(storageKey: string): Promise<StoredObjectPayload> {
    const filePath = this.resolveContainedPath(storageKey);
    try {
      const buffer = await readFile(filePath);
      const contentType = await this.readContentType(filePath, storageKey);
      return { buffer, contentType };
    } catch {
      throw new AppError('ASSET_NOT_FOUND', '未找到对应媒体文件。');
    }
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const payload = await this.getObjectWithMeta(storageKey);
    return payload.buffer;
  }

  async deleteKey(storageKey: string): Promise<void> {
    const filePath = this.resolveContainedPath(storageKey);
    await rm(filePath, { force: true });
    await rm(`${filePath}${META_SUFFIX}`, { force: true });
  }

  async deletePrefix(prefix: string): Promise<number> {
    const normalized = prefix.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.includes('\0') || normalized.includes('..')) {
      throw new AppError('VALIDATION_ERROR', '媒体清理路径不合法。');
    }
    const targetDir = normalized ? this.resolveContainedPath(normalized) : this.rootDir;
    return this.removeTreeFiles(targetDir, normalized.length === 0);
  }

  private async removeTreeFiles(dirPath: string, keepRoot: boolean): Promise<number> {
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch {
      return 0;
    }
    let removedMedia = 0;
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        removedMedia += await this.removeTreeFiles(fullPath, false);
      } else {
        await rm(fullPath, { force: true });
        if (!entry.name.endsWith(META_SUFFIX)) removedMedia += 1;
      }
    }
    if (!keepRoot) {
      await rm(dirPath, { recursive: true, force: true }).catch(() => undefined);
    }
    return removedMedia;
  }
}
