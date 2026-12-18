// AES-256-GCM encryption, decryption, and masking utilities for channel API keys.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AiHubError } from './errors.js';

const CIPHER_ALGORITHM = 'aes-256-gcm';
const CIPHER_VERSION = 'v1';
const KEY_BYTE_LENGTH = 32;
const IV_BYTE_LENGTH = 12;
const AUTH_TAG_BYTE_LENGTH = 16;
const HEX_KEY_PATTERN = /^[0-9a-fA-F]{64}$/;
const BASE64_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/;
const BASE64_SEGMENT_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function resolveMasterKey(masterKey: string | Buffer): Buffer {
  if (Buffer.isBuffer(masterKey)) {
    if (masterKey.length !== KEY_BYTE_LENGTH) {
      throw new AiHubError('CRYPTO_INVALID_KEY', '加密主密钥必须严格为 32 字节');
    }
    return masterKey;
  }
  if (typeof masterKey !== 'string' || masterKey.length === 0) {
    throw new AiHubError('CRYPTO_INVALID_KEY', '加密主密钥不能为空');
  }
  if (HEX_KEY_PATTERN.test(masterKey)) {
    return Buffer.from(masterKey, 'hex');
  }
  if (BASE64_KEY_PATTERN.test(masterKey)) {
    const decoded = Buffer.from(masterKey, 'base64');
    if (decoded.length === KEY_BYTE_LENGTH && decoded.toString('base64') === masterKey) {
      return decoded;
    }
  }
  throw new AiHubError(
    'CRYPTO_INVALID_KEY',
    '加密主密钥格式无效，需为 64 位十六进制或 32 字节标准 Base64 密钥',
  );
}

function decodeStrictBase64(segment: string): Buffer {
  if (!BASE64_SEGMENT_PATTERN.test(segment)) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文格式已损坏');
  }
  const buffer = Buffer.from(segment, 'base64');
  if (buffer.toString('base64') !== segment) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文编码校验失败');
  }
  return buffer;
}

export function generateMasterKey(): string {
  return randomBytes(KEY_BYTE_LENGTH).toString('hex');
}

export function encryptApiKey(plain: string, masterKey: string | Buffer): string {
  if (typeof plain !== 'string' || plain.length === 0) {
    throw new AiHubError('INVALID_CONFIG', '待加密的 API 密钥不能为空');
  }
  const keyBuffer = resolveMasterKey(masterKey);
  const iv = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(CIPHER_ALGORITHM, keyBuffer, iv, {
    authTagLength: AUTH_TAG_BYTE_LENGTH,
  });
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    CIPHER_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

export function decryptApiKey(cipherText: string, masterKey: string | Buffer): string {
  if (typeof cipherText !== 'string' || cipherText.length === 0) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文不能为空');
  }
  const keyBuffer = resolveMasterKey(masterKey);
  const parts = cipherText.split(':');
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文版本或分段格式无效');
  }
  const [, ivPart, tagPart, payloadPart] = parts;
  if (ivPart === undefined || tagPart === undefined || payloadPart === undefined) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文分段缺失');
  }
  const iv = decodeStrictBase64(ivPart);
  const authTag = decodeStrictBase64(tagPart);
  const payload = decodeStrictBase64(payloadPart);
  if (iv.length !== IV_BYTE_LENGTH || authTag.length !== AUTH_TAG_BYTE_LENGTH || payload.length === 0) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', '密文参数长度非法');
  }
  try {
    const decipher = createDecipheriv(CIPHER_ALGORITHM, keyBuffer, iv, {
      authTagLength: AUTH_TAG_BYTE_LENGTH,
    });
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(payload), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (error) {
    throw new AiHubError('CRYPTO_DECRYPT_FAILED', 'API 密钥解密失败或数据已被篡改', {
      cause: error,
    });
  }
}

export function maskApiKey(plain: string): string {
  const trimmed = plain.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length <= 4) {
    return '*'.repeat(trimmed.length);
  }
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}
