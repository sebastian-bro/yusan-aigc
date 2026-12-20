// Safe storage-key validator, own-S3 URL extractor, and base64 data-URI resolver for external AI drivers.
import { isBlockedHostname, isBlockedIpAddress, isIpLiteral } from '@yusan/ai-hub';
import type { StoragePort } from '../services/storage.service.js';
import { AppError } from './errors.js';

export const MEDIA_PROXY_PREFIX = '/api/v1/media/files/';

const SAFE_STORAGE_KEY_RE =
  /^(?:users\/[a-zA-Z0-9_-]{2,64}\/(?:assets|outputs|uploads)\/[^\s\\]+|branding\/logo-[a-f0-9-]+\.[a-z0-9]+)$/;

export type StorageUrlEnv = {
  S3_PUBLIC_URL?: string;
  S3_ENDPOINT?: string;
  S3_BUCKET: string;
};

export function validateProxyStorageKey(rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    normalized.includes('\0') ||
    normalized.includes('\\') ||
    normalized.toLowerCase().endsWith('.meta.json')
  ) {
    return null;
  }
  return SAFE_STORAGE_KEY_RE.test(normalized) ? normalized : null;
}

function matchBaseUrlStorageKey(
  targetUrl: string,
  rawBaseUrl: string | undefined,
  bucket: string,
): string | null {
  const base = (rawBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (!base) return null;
  let targetParsed: URL;
  let baseParsed: URL;
  try {
    targetParsed = new URL(targetUrl);
    baseParsed = new URL(base);
  } catch {
    return null;
  }
  if (targetParsed.origin.toLowerCase() !== baseParsed.origin.toLowerCase()) return null;
  const basePath = baseParsed.pathname.replace(/\/+$/, '');
  if (basePath && !targetParsed.pathname.startsWith(`${basePath}/`) && targetParsed.pathname !== basePath) {
    return null;
  }
  let remainder = targetParsed.pathname.slice(basePath.length).replace(/^\/+/, '');
  const bucketPrefix = `${bucket}/`;
  while (remainder.startsWith(bucketPrefix)) {
    remainder = remainder.slice(bucketPrefix.length);
  }
  return validateProxyStorageKey(remainder);
}

export function extractOwnStorageKey(targetUrl: string, env?: StorageUrlEnv): string | null {
  if (targetUrl.startsWith(MEDIA_PROXY_PREFIX)) {
    return validateProxyStorageKey(targetUrl.slice(MEDIA_PROXY_PREFIX.length));
  }
  if (!env || !/^https?:\/\//i.test(targetUrl)) return null;
  return (
    matchBaseUrlStorageKey(targetUrl, env.S3_PUBLIC_URL, env.S3_BUCKET) ??
    matchBaseUrlStorageKey(targetUrl, env.S3_ENDPOINT, env.S3_BUCKET)
  );
}

export function assertOwnedMediaUrl(
  targetUrl: string,
  userId: string,
  env?: StorageUrlEnv,
): string {
  const ownKey = extractOwnStorageKey(targetUrl, env);
  if (!ownKey || !ownKey.startsWith(`users/${userId}/`)) {
    throw new AppError('FORBIDDEN', '仅支持使用当前账号已上传或已导入的媒体文件。');
  }
  return targetUrl;
}

function isNonPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return (
      isBlockedHostname(host) ||
      !host.includes('.') ||
      (isIpLiteral(host) && isBlockedIpAddress(host))
    );
  } catch {
    return true;
  }
}

export async function resolveExternalReferenceImageUrl(
  storage: StoragePort,
  rawUrl: string | undefined,
  env?: StorageUrlEnv,
  expectedUserId?: string,
): Promise<string | undefined> {
  if (!rawUrl) return undefined;
  if (rawUrl.startsWith('data:')) {
    if (expectedUserId) {
      throw new AppError('FORBIDDEN', '仅支持使用当前账号已上传或已导入的媒体文件。');
    }
    return rawUrl;
  }
  if (expectedUserId) {
    assertOwnedMediaUrl(rawUrl, expectedUserId, env);
  }
  const ownKey = extractOwnStorageKey(rawUrl, env);
  if (!ownKey) return rawUrl;
  if (/^https?:\/\//i.test(rawUrl) && !isNonPublicHttpUrl(rawUrl)) {
    return rawUrl;
  }
  const { buffer, contentType } = await storage.getObjectWithMeta(ownKey);
  const safeMime = contentType.split(';')[0]?.trim() || 'image/png';
  return `data:${safeMime};base64,${buffer.toString('base64')}`;
}
