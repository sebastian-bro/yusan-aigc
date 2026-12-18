// Offline unit tests verifying Magic Bytes validation, no-SVG/HTML policy, and UUID path safety.
import { describe, expect, it } from 'vitest';
import {
  buildSafeStorageKey,
  sanitizeUploadFileName,
  validateLogoBuffer,
  validateUploadBuffer,
} from '../src/services/storage-magic.js';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const WEBP_HEADER = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const MP4_HEADER = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
]);
const WEBM_HEADER = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);

describe('storage-magic validation', () => {
  it('accepts authentic JPEG, PNG, WebP, MP4, and WebM payloads', () => {
    expect(validateUploadBuffer(PNG_HEADER, 'dish-hero.png', 1024 * 1024).mimeType).toBe('image/png');
    expect(validateUploadBuffer(JPEG_HEADER, 'store.jpg', 1024 * 1024).mimeType).toBe('image/jpeg');
    expect(validateUploadBuffer(WEBP_HEADER, 'cover.webp', 1024 * 1024).mimeType).toBe('image/webp');
    expect(validateUploadBuffer(MP4_HEADER, 'clip.mp4', 1024 * 1024).kind).toBe('VIDEO');
    expect(validateUploadBuffer(WEBM_HEADER, 'clip.webm', 1024 * 1024).mimeType).toBe('video/webm');
  });

  it('rejects spoofed extensions, SVG, and HTML payloads with UPLOAD_INVALID_FORMAT or UPLOAD_MAGIC_MISMATCH', () => {
    const fakeHtml = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>', 'utf8');
    const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="32" height="32"/></svg>');
    expect(() => validateUploadBuffer(fakeHtml, 'evil.png', 1024 * 1024)).toThrowError();
    expect(() => validateUploadBuffer(cleanSvg, 'icon.svg', 1024 * 1024)).toThrowError();
    expect(() => validateUploadBuffer(cleanSvg, 'disguised.png', 1024 * 1024)).toThrowError();
    expect(() => validateUploadBuffer(fakeHtml, 'page.html', 1024 * 1024)).toThrowError();
    try {
      validateUploadBuffer(PNG_HEADER, 'mismatch.jpg', 1024 * 1024);
    } catch (err) {
      expect(err).toMatchObject({ code: 'UPLOAD_MAGIC_MISMATCH' });
    }
  });

  it('validates authentic raster PNG/JPEG/WebP site logos and unconditionally blocks SVG/HTML logos', () => {
    expect(validateLogoBuffer(PNG_HEADER, 'brand.png').mimeType).toBe('image/png');
    expect(validateLogoBuffer(JPEG_HEADER, 'brand.jpg').mimeType).toBe('image/jpeg');
    expect(validateLogoBuffer(WEBP_HEADER, 'brand.webp').mimeType).toBe('image/webp');
    const cleanSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"/></svg>');
    const htmlBuf = Buffer.from('<html><body>logo</body></html>');
    expect(() => validateLogoBuffer(cleanSvg, 'brand.svg')).toThrowError();
    expect(() => validateLogoBuffer(cleanSvg, 'brand.png')).toThrowError();
    expect(() => validateLogoBuffer(htmlBuf, 'brand.html')).toThrowError();
  });

  it('rejects path traversal and enforces UUID user-scoped storage keys', () => {
    expect(() => sanitizeUploadFileName('../secret.png')).toThrowError();
    expect(() => sanitizeUploadFileName('nested/file.jpg')).toThrowError();
    expect(() => sanitizeUploadFileName('shell.sh')).toThrowError();
    const key = buildSafeStorageKey('usr_demo_01', 'assets', 'png');
    expect(key).toMatch(/^users\/usr_demo_01\/assets\/[0-9a-f-]{36}\.png$/);
    expect(() => buildSafeStorageKey('../escape', 'assets', 'png')).toThrowError();
  });
});
