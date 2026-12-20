// Magic-byte signature validator blocking SVG/HTML payloads and generating safe UUID storage keys.
import crypto from 'node:crypto';
import path from 'node:path';
import type { AssetKind } from '@yusan/shared';
import { AppError } from '../lib/errors.js';

export interface ValidatedMediaFile {
  kind: AssetKind;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  safeFileName: string;
}

interface DetectedSignature {
  kind: AssetKind;
  mimeType: string;
  extensions: readonly string[];
}

const ALLOWED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov', 'webm', 'mp3', 'wav',
]);
const LOGO_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const FORBIDDEN_MARKUP_EXTENSIONS = new Set(['svg', 'svgz', 'html', 'htm', 'xhtml', 'xml']);
const MARKUP_PAYLOAD_PREFIX = /^\s*(?:<\?xml\b|<!doctype\s+html\b|<html\b|<svg\b|<script\b|<iframe\b)/i;

function matchesPrefix(buf: Buffer, bytes: readonly number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function hasMarkupPayload(buf: Buffer): boolean {
  const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8');
  return MARKUP_PAYLOAD_PREFIX.test(head);
}

function detectIsoBmff(buf: Buffer): DetectedSignature | null {
  if (buf.length < 12 || buf.toString('ascii', 4, 8) !== 'ftyp') return null;
  const brand = buf.toString('ascii', 8, 12).trim();
  if (brand === 'qt') return { kind: 'VIDEO', mimeType: 'video/quicktime', extensions: ['mov', 'mp4'] };
  if (/^(isom|iso2|iso5|iso6|mp41|mp42|avc1|M4V|MSNV|f4v|dash|3gp)/i.test(brand)) {
    return { kind: 'VIDEO', mimeType: 'video/mp4', extensions: ['mp4', 'mov'] };
  }
  return null;
}

export function detectMagicSignature(buf: Buffer): DetectedSignature | null {
  if (matchesPrefix(buf, [0xff, 0xd8, 0xff])) return { kind: 'IMAGE', mimeType: 'image/jpeg', extensions: ['jpg', 'jpeg'] };
  if (matchesPrefix(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: 'IMAGE', mimeType: 'image/png', extensions: ['png'] };
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { kind: 'IMAGE', mimeType: 'image/webp', extensions: ['webp'] };
  }
  if (buf.length >= 6 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
    return { kind: 'IMAGE', mimeType: 'image/gif', extensions: ['gif'] };
  }
  if (matchesPrefix(buf, [0x1a, 0x45, 0xdf, 0xa3])) return { kind: 'VIDEO', mimeType: 'video/webm', extensions: ['webm'] };
  const iso = detectIsoBmff(buf);
  if (iso) return iso;
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return { kind: 'AUDIO', mimeType: 'audio/wav', extensions: ['wav'] };
  }
  if (buf.length >= 3 && (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0))) {
    return { kind: 'AUDIO', mimeType: 'audio/mpeg', extensions: ['mp3'] };
  }
  return null;
}

export function sanitizeUploadFileName(rawName: string): { safeFileName: string; extension: string } {
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..') || /[/\\]/.test(trimmed)) {
    throw new AppError('UPLOAD_INVALID_FORMAT', '文件名包含非法路径字符，请重命名后上传。');
  }
  const ext = path.extname(trimmed).replace(/^\./, '').toLowerCase();
  if (FORBIDDEN_MARKUP_EXTENSIONS.has(ext)) {
    throw new AppError('UPLOAD_INVALID_FORMAT', '出于安全限制禁止上传 SVG 或 HTML 文件，请上传 PNG/JPG/WebP/GIF 图片。');
  }
  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) throw new AppError('UPLOAD_INVALID_FORMAT');
  const base = path.basename(trimmed, `.${ext}`).replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
  return { safeFileName: `${(base || 'asset').slice(0, 80)}.${ext}`, extension: ext };
}

export function validateUploadBuffer(buffer: Buffer, fileName: string, maxBytes: number): ValidatedMediaFile {
  if (buffer.length === 0) throw new AppError('UPLOAD_INVALID_FORMAT', '上传文件不能为空。');
  if (buffer.length > maxBytes) throw new AppError('UPLOAD_FILE_TOO_LARGE');
  const { safeFileName, extension } = sanitizeUploadFileName(fileName);
  if (hasMarkupPayload(buffer)) {
    throw new AppError('UPLOAD_MAGIC_MISMATCH', '检测到 SVG/HTML 脚本或标记内容，已拒绝上传。');
  }
  const detected = detectMagicSignature(buffer);
  if (!detected || !detected.extensions.includes(extension)) throw new AppError('UPLOAD_MAGIC_MISMATCH');
  return { kind: detected.kind, extension, mimeType: detected.mimeType, sizeBytes: buffer.length, safeFileName };
}

export function validateLogoBuffer(buffer: Buffer, fileName: string, maxBytes = 2 * 1024 * 1024): ValidatedMediaFile {
  if (buffer.length === 0) throw new AppError('UPLOAD_INVALID_FORMAT', 'Logo 文件不能为空。');
  if (buffer.length > maxBytes) throw new AppError('UPLOAD_FILE_TOO_LARGE', 'Logo 图片不能超过 2MB。');
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..') || /[/\\]/.test(trimmed)) {
    throw new AppError('UPLOAD_INVALID_FORMAT', '文件名不合法。');
  }
  const ext = path.extname(trimmed).replace(/^\./, '').toLowerCase();
  if (FORBIDDEN_MARKUP_EXTENSIONS.has(ext) || !LOGO_EXTENSIONS.has(ext)) {
    throw new AppError('UPLOAD_INVALID_FORMAT', '网站 Logo 仅支持 PNG、JPEG、WebP 或 GIF 位图，禁止上传 SVG/HTML。');
  }
  if (hasMarkupPayload(buffer)) {
    throw new AppError('UPLOAD_MAGIC_MISMATCH', '检测到 SVG/HTML 标记内容，已拒绝 Logo 上传。');
  }
  const detected = detectMagicSignature(buffer);
  if (!detected || detected.kind !== 'IMAGE' || !detected.extensions.includes(ext)) {
    throw new AppError('UPLOAD_MAGIC_MISMATCH');
  }
  return { kind: 'IMAGE', extension: ext, mimeType: detected.mimeType, sizeBytes: buffer.length, safeFileName: `site-logo.${ext}` };
}

export function buildSafeStorageKey(
  userId: string,
  folder: 'assets' | 'outputs' | 'uploads',
  extension: string,
): string {
  const cleanUser = userId.trim();
  const cleanExt = extension.trim().toLowerCase();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(cleanUser)) throw new AppError('VALIDATION_ERROR', '用户标识不合法。');
  if (!ALLOWED_EXTENSIONS.has(cleanExt)) throw new AppError('UPLOAD_INVALID_FORMAT');
  return `users/${cleanUser}/${folder}/${crypto.randomUUID()}.${cleanExt}`;
}
