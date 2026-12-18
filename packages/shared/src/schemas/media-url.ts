// Safe media URL validator accepting http(s) URLs and same-origin relative paths.
import { z } from 'zod';

const SAFE_RELATIVE_MEDIA_PATH = /^\/(?!\/)[^\s\\]*$/;

export function isSafeMediaUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2048) {
    return false;
  }
  if (SAFE_RELATIVE_MEDIA_PATH.test(value)) {
    return !value.includes('..');
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const MediaUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isSafeMediaUrl, {
    message: 'Media URL must be an http(s) URL or a safe same-origin relative path',
  });
export type MediaUrl = z.infer<typeof MediaUrlSchema>;
