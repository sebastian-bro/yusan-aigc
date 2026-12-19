// Minimal valid 1x1 PNG buffer fixture shared exclusively by API unit and integration tests.
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export function createMinimalValidPngBuffer(): Buffer {
  return Buffer.from(VALID_PNG_BASE64, 'base64');
}
