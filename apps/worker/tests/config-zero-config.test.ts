// Unit tests verifying zero-config worker boot and persistent data/.secret key reload.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseWorkerConfig } from '../src/config.js';

describe('parseWorkerConfig zero-config boot', () => {
  it('persists and reloads the identical 64-hex master key across boots via DATA_DIR/.secret', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'yusan-worker-cfg-'));
    try {
      const first = parseWorkerConfig({ DATA_DIR: tempDir });
      const second = parseWorkerConfig({ DATA_DIR: tempDir, NODE_ENV: 'production' });

      expect(first.nodeEnv).toBe('development');
      expect(first.dataDir).toBe(tempDir);
      expect(first.redisUrl).toBe('redis://127.0.0.1:16379');
      expect(first.redisPrefix).toBe('yusan:');
      expect(first.bullPrefix).toBe('yusan:bull');
      expect(first.s3.endpoint).toBe('http://127.0.0.1:19000');
      expect(first.s3.bucket).toBe('yusan-media');
      expect(first.s3.publicUrl).toBe('');
      expect(first.databaseUrl).toBeUndefined();
      expect(first.ffmpegPath).toBe('ffmpeg');
      expect(first.ffprobePath).toBe('ffprobe');

      expect(first.masterKeySource).toBe('secret-file');
      expect(first.encryptionMasterKey).toMatch(/^[0-9a-f]{64}$/);
      expect(second.masterKeySource).toBe('secret-file');
      expect(second.encryptionMasterKey).toBe(first.encryptionMasterKey);

      const persisted = JSON.parse(readFileSync(join(tempDir, '.secret'), 'utf8')) as {
        jwtSecret?: string;
        encryptionMasterKey?: string;
      };
      expect(persisted.jwtSecret).toMatch(/^[0-9a-f]{64}$/);
      expect(persisted.encryptionMasterKey).toBe(first.encryptionMasterKey);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prefers explicit ENCRYPTION_MASTER_KEY over data/.secret and rejects short keys', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'yusan-worker-explicit-'));
    try {
      const explicitKey = 'a'.repeat(64);
      const prod = parseWorkerConfig({
        NODE_ENV: 'production',
        DATA_DIR: tempDir,
        ENCRYPTION_MASTER_KEY: explicitKey,
        DATABASE_URL: 'postgresql://yusan:secret@postgres:5432/yusan_ai',
        S3_SECRET_KEY: 'mock-prod-storage-secret-value',
      });
      expect(prod.masterKeySource).toBe('env');
      expect(prod.encryptionMasterKey).toBe(explicitKey);
      expect(prod.databaseUrl).toBe('postgresql://yusan:secret@postgres:5432/yusan_ai');
      expect(prod.s3.secretKey).toBe('mock-prod-storage-secret-value');

      expect(() =>
        parseWorkerConfig({
          DATA_DIR: tempDir,
          ENCRYPTION_MASTER_KEY: 'a'.repeat(24),
        }),
      ).toThrow();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
