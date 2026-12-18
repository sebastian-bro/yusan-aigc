// Native Node crypto scrypt password hashing, constant-time verification, and random code utilities.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const HASH_PREFIX = 'scrypt$v1';

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
  return `${HASH_PREFIX}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt' || parts[1] !== 'v1') {
    return false;
  }
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!salt || !expectedHex) {
    return false;
  }
  const expected = Buffer.from(expectedHex, 'hex');
  const derived = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateReadableCode(prefix = 'YS', groups = 3, groupLen = 4): string {
  const bytes = crypto.randomBytes(groups * groupLen);
  const segments: string[] = [];
  let cursor = 0;
  for (let g = 0; g < groups; g += 1) {
    let segment = '';
    for (let i = 0; i < groupLen; i += 1) {
      const byteVal = bytes[cursor] ?? 0;
      cursor += 1;
      segment += CODE_ALPHABET[byteVal % CODE_ALPHABET.length] ?? 'A';
    }
    segments.push(segment);
  }
  return prefix ? `${prefix}-${segments.join('-')}` : segments.join('-');
}
