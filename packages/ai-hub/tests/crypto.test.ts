// Unit tests for AES-256-GCM API key encryption, tamper detection, and masking.
import { describe, expect, it } from 'vitest';
import {
  AiHubError,
  decryptApiKey,
  encryptApiKey,
  generateMasterKey,
  maskApiKey,
} from '../src/index.js';

describe('crypto utilities', () => {
  it('round-trips API keys using 64-char hex, base64, and 32-byte Buffer master keys', () => {
    const hexKey = generateMasterKey();
    const bufferKey = Buffer.from(hexKey, 'hex');
    const base64Key = bufferKey.toString('base64');
    const secret = 'demo-credential-alpha-9876543210';

    const c1 = encryptApiKey(secret, hexKey);
    const c2 = encryptApiKey(secret, base64Key);
    const c3 = encryptApiKey(secret, bufferKey);

    expect(decryptApiKey(c1, hexKey)).toBe(secret);
    expect(decryptApiKey(c2, base64Key)).toBe(secret);
    expect(decryptApiKey(c3, bufferKey)).toBe(secret);
    expect(decryptApiKey(c1, bufferKey)).toBe(secret);
  });

  it('produces unique ciphertexts with random 12-byte IVs for identical inputs', () => {
    const masterKey = generateMasterKey();
    const secret = 'fixture-token-repeat-check-0001';

    const first = encryptApiKey(secret, masterKey);
    const second = encryptApiKey(secret, masterKey);

    expect(first).not.toBe(second);
    const [, ivBase64, tagBase64] = first.split(':');
    expect(Buffer.from(ivBase64 ?? '', 'base64')).toHaveLength(12);
    expect(Buffer.from(tagBase64 ?? '', 'base64')).toHaveLength(16);
  });

  it('strictly validates master key length and format', () => {
    const secret = 'fixture-token-valid-0002';
    const invalidKeys: Array<string | Buffer> = [
      '',
      'short-key',
      'a'.repeat(32),
      '0'.repeat(63),
      '0'.repeat(65),
      'g'.repeat(64),
      Buffer.alloc(16),
      Buffer.alloc(31),
      Buffer.alloc(33),
    ];

    for (const badKey of invalidKeys) {
      expect(() => encryptApiKey(secret, badKey)).toThrow(AiHubError);
      try {
        encryptApiKey(secret, badKey);
      } catch (error) {
        expect(error).toBeInstanceOf(AiHubError);
        expect((error as AiHubError).code).toBe('CRYPTO_INVALID_KEY');
      }
    }
  });

  it('rejects tampered IV, auth tag, payload, version, and wrong master key', () => {
    const masterKey = generateMasterKey();
    const wrongKey = generateMasterKey();
    const cipher = encryptApiKey('fixture-secret-tamper-9999', masterKey);
    const [version, iv, tag, payload] = cipher.split(':');

    const flipFirstByte = (segment: string): string => {
      const buf = Buffer.from(segment, 'base64');
      buf[0] = (buf[0] ?? 0) ^ 0xff;
      return buf.toString('base64');
    };

    const tamperedVariants = [
      `v2:${iv}:${tag}:${payload}`,
      `${version}:${flipFirstByte(iv ?? '')}:${tag}:${payload}`,
      `${version}:${iv}:${flipFirstByte(tag ?? '')}:${payload}`,
      `${version}:${iv}:${tag}:${flipFirstByte(payload ?? '')}`,
      'malformed-cipher-string',
    ];

    for (const variant of tamperedVariants) {
      expect(() => decryptApiKey(variant, masterKey)).toThrow(AiHubError);
      try {
        decryptApiKey(variant, masterKey);
      } catch (error) {
        expect((error as AiHubError).code).toBe('CRYPTO_DECRYPT_FAILED');
      }
    }

    expect(() => decryptApiKey(cipher, wrongKey)).toThrow(AiHubError);
  });

  it('masks API keys safely across length tiers without leaking middle bytes', () => {
    expect(maskApiKey('')).toBe('');
    expect(maskApiKey('   ')).toBe('');
    expect(maskApiKey('abcd')).toBe('****');
    expect(maskApiKey('abcdef')).toBe('ab****ef');
    expect(maskApiKey('abcdefgh')).toBe('ab****gh');
    expect(maskApiKey('demo-token-1234567890')).toBe('demo****7890');
  });
});
