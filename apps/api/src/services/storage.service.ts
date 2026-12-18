// S3/MinIO object storage service enforcing Magic Bytes validation, safe Logo upload, and prefix purge.
import crypto from 'node:crypto';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { AssetKind } from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import {
  buildSafeStorageKey,
  validateLogoBuffer,
  validateUploadBuffer,
} from './storage-magic.js';

export interface UploadedObjectResult {
  kind: AssetKind;
  storageKey: string;
  publicUrl: string;
  mimeType: string;
  sizeBytes: number;
  safeFileName: string;
}

export interface StoragePort {
  uploadValidatedAsset(
    userId: string,
    fileName: string,
    buffer: Buffer,
    maxBytes?: number,
  ): Promise<UploadedObjectResult>;
  uploadValidatedLogo(fileName: string, buffer: Buffer): Promise<UploadedObjectResult>;
  getObjectBuffer(storageKey: string): Promise<Buffer>;
  deleteKey(storageKey: string): Promise<void>;
  deletePrefix(prefix: string): Promise<number>;
}

export interface S3StorageConfig {
  endpoint: string;
  publicUrl: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
  uploadMaxBytes: number;
}

export class S3StorageService implements StoragePort {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly uploadMaxBytes: number;

  constructor(config: S3StorageConfig) {
    this.bucket = config.bucket;
    this.publicBaseUrl = config.publicUrl.replace(/\/+$/, '');
    this.uploadMaxBytes = config.uploadMaxBytes;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    });
  }

  async uploadValidatedAsset(
    userId: string,
    fileName: string,
    buffer: Buffer,
    maxBytes?: number,
  ): Promise<UploadedObjectResult> {
    const validated = validateUploadBuffer(buffer, fileName, maxBytes ?? this.uploadMaxBytes);
    const storageKey = buildSafeStorageKey(userId, 'assets', validated.extension);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: storageKey, Body: buffer, ContentType: validated.mimeType }),
    );
    return {
      kind: validated.kind,
      storageKey,
      publicUrl: `${this.publicBaseUrl}/${this.bucket}/${storageKey}`,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      safeFileName: validated.safeFileName,
    };
  }

  async uploadValidatedLogo(fileName: string, buffer: Buffer): Promise<UploadedObjectResult> {
    const validated = validateLogoBuffer(buffer, fileName);
    const storageKey = `branding/logo-${crypto.randomUUID()}.${validated.extension}`;
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: storageKey, Body: buffer, ContentType: validated.mimeType }),
    );
    return {
      kind: 'IMAGE',
      storageKey,
      publicUrl: `${this.publicBaseUrl}/${this.bucket}/${storageKey}`,
      mimeType: validated.mimeType,
      sizeBytes: validated.sizeBytes,
      safeFileName: validated.safeFileName,
    };
  }

  async getObjectBuffer(storageKey: string): Promise<Buffer> {
    const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: storageKey }));
    if (!result.Body) {
      throw new AppError('ASSET_NOT_FOUND', '对象存储中未找到对应媒体文件。');
    }
    const bytes = await result.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteKey(storageKey: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }));
  }

  async deletePrefix(prefix: string): Promise<number> {
    let deletedTotal = 0;
    let continuationToken: string | undefined;
    do {
      const listed = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: continuationToken }),
      );
      const objects = (listed.Contents ?? [])
        .map((item) => item.Key)
        .filter((key): key is string => typeof key === 'string' && key.length > 0)
        .map((Key) => ({ Key }));
      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: objects, Quiet: true } }),
        );
        deletedTotal += objects.length;
      }
      continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
    } while (continuationToken);
    return deletedTotal;
  }
}
