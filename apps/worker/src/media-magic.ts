// Magic-byte media format detection, markup rejection, and safe allowlist MIME mapping.
import { isBlockedHostname, isBlockedIpAddress, isIpLiteral } from '@yusan/ai-hub';

export type DetectedMediaKind = 'IMAGE' | 'VIDEO' | 'AUDIO';

export interface DetectedMediaFormat {
  extension: string;
  mimeType: string;
  kind: DetectedMediaKind;
}

export const SAME_ORIGIN_MEDIA_PREFIX = '/api/v1/media/files/';

export const EXTENSION_MIME_MAP: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  opus: 'audio/opus',
};

const UNSAFE_MARKUP_RE = /^\s*(?:<!doctype|<html|<svg|<script|<\?xml)/i;

export function assertNotMarkupPayload(buffer: Buffer): void {
  const head = buffer.subarray(0, 256).toString('utf8').replace(/^\uFEFF/, '');
  if (UNSAFE_MARKUP_RE.test(head) || /<script[\s>]|<svg[\s>]/i.test(head)) {
    throw new Error('Rejected unsafe HTML, SVG, or XML markup payload');
  }
}

function detectImageMagic(buf: Buffer): DetectedMediaFormat | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { extension: 'png', mimeType: 'image/png', kind: 'IMAGE' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { extension: 'jpg', mimeType: 'image/jpeg', kind: 'IMAGE' };
  }
  if (buf.length >= 6) {
    const gifHead = buf.subarray(0, 6).toString('ascii');
    if (gifHead === 'GIF87a' || gifHead === 'GIF89a') {
      return { extension: 'gif', mimeType: 'image/gif', kind: 'IMAGE' };
    }
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { extension: 'webp', mimeType: 'image/webp', kind: 'IMAGE' };
  }
  return null;
}

function detectContainerOrAudioMagic(buf: Buffer): DetectedMediaFormat | null {
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return { extension: 'wav', mimeType: 'audio/wav', kind: 'AUDIO' };
  }
  if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { extension: 'ogg', mimeType: 'audio/ogg', kind: 'AUDIO' };
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { extension: 'webm', mimeType: 'video/webm', kind: 'VIDEO' };
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') return { extension: 'mov', mimeType: 'video/quicktime', kind: 'VIDEO' };
    if (brand === 'M4A ' || brand === 'M4B ') return { extension: 'm4a', mimeType: 'audio/mp4', kind: 'AUDIO' };
    return { extension: 'mp4', mimeType: 'video/mp4', kind: 'VIDEO' };
  }
  if (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') {
    return { extension: 'mp3', mimeType: 'audio/mpeg', kind: 'AUDIO' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] === 0xf1 || buf[1] === 0xf9)) {
    return { extension: 'aac', mimeType: 'audio/aac', kind: 'AUDIO' };
  }
  if (buf.length >= 2 && buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0 && ((buf[1] ?? 0) & 0x06) !== 0) {
    return { extension: 'mp3', mimeType: 'audio/mpeg', kind: 'AUDIO' };
  }
  return null;
}

export function detectMediaFormat(buffer: Buffer): DetectedMediaFormat | null {
  assertNotMarkupPayload(buffer);
  return detectImageMagic(buffer) ?? detectContainerOrAudioMagic(buffer);
}

export function normalizeAllowedExtension(rawExt: string): string {
  const cleaned = rawExt.trim().toLowerCase().replace(/^\./, '');
  if (!(cleaned in EXTENSION_MIME_MAP)) {
    throw new Error(`Unsupported media file extension: ${cleaned}`);
  }
  return cleaned;
}

export function inferMimeFromKeyOrFallback(storageKey: string, fallback = 'application/octet-stream'): string {
  const lastSegment = storageKey.split('/').pop() ?? '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = lastSegment.slice(dotIdx + 1).toLowerCase();
    if (ext in EXTENSION_MIME_MAP) {
      return EXTENSION_MIME_MAP[ext] ?? fallback;
    }
  }
  return fallback;
}

export function isNonPublicMediaUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/')) {
    return true;
  }
  if (trimmed.startsWith('data:')) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (isIpLiteral(host)) {
      return isBlockedIpAddress(host);
    }
    return isBlockedHostname(host) || !host.includes('.');
  } catch {
    return false;
  }
}
