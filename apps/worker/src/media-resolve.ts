// Helpers converting non-public or relative storage URLs into data URIs with tenant checks.
import { isNonPublicMediaUrl } from './media-magic.js';
import type { MediaPersister } from './media-persister.js';

export async function resolveExternalImageUrl(
  rawUrl: string | undefined,
  mediaPersister: MediaPersister,
  signal?: AbortSignal,
  expectedUserId?: string,
): Promise<string | undefined> {
  if (!rawUrl || rawUrl.startsWith('data:') || !isNonPublicMediaUrl(rawUrl)) {
    return rawUrl;
  }
  const loaded = await mediaPersister.readBuffer(rawUrl, signal, expectedUserId);
  if (!loaded) {
    return rawUrl;
  }
  return `data:${loaded.mimeType};base64,${loaded.buffer.toString('base64')}`;
}

export async function resolveExternalImageUrlList(
  urls: readonly string[] | undefined,
  mediaPersister: MediaPersister,
  signal?: AbortSignal,
  expectedUserId?: string,
): Promise<string[] | undefined> {
  if (!urls || urls.length === 0) return undefined;
  const resolved: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    const next = await resolveExternalImageUrl(trimmed, mediaPersister, signal, expectedUserId);
    if (next && !seen.has(next)) {
      seen.add(next);
      resolved.push(next);
    }
  }
  return resolved.length > 0 ? resolved : undefined;
}
