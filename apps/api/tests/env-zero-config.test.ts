// Offline unit tests verifying zero-config defaults and persistent <DATA_DIR>/.secret reloading.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadApiEnv } from '../src/services/env.js';

const HEX_64_REGEX = /^[0-9a-f]{64}$/;

describe('loadApiEnv zero-config defaults and persistent data/.secret store', () => {
  it('persists and reloads identical 64-hex secrets across restarts in isolated DATA_DIR (dev & prod)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-api-secret-'));
    try {
      const first = loadApiEnv({
        DATA_DIR: tmpDir,
        NODE_ENV: 'production',
        PORT: '',
        WEB_PORT: '',
        API_PORT: '',
        APP_BASE_URL: '',
      });
      expect(first.HOST).toBe('0.0.0.0');
      expect(first.explicitPort).toBeNull();
      expect(first.explicitApiPort).toBeNull();
      expect(first.WEB_PORT).toBe(3000);
      expect(first.resolvedPort).toBe(3000);
      expect(first.APP_BASE_URL).toBe('http://localhost:3000');
      expect(first.REDIS_PREFIX).toBe('yusan:');
      expect(first.BULL_PREFIX).toBe('yusan:bull');
      expect(first.S3_BUCKET).toBe('yusan-media');
      expect(first.DATABASE_URL).toBeUndefined();
      expect(first.REDIS_URL).toBeUndefined();
      expect(first.S3_ENDPOINT).toBeUndefined();
      expect(first.AI_HUB_MOCK_MODE).toBe(false);
      expect(first.FFMPEG_PATH).toBe('ffmpeg');
      expect(first.runtimeMode).toBe('standalone');
      expect(first.JWT_SECRET).toMatch(HEX_64_REGEX);
      expect(first.ENCRYPTION_MASTER_KEY).toMatch(HEX_64_REGEX);
      expect(first.JWT_SECRET).not.toBe(first.ENCRYPTION_MASTER_KEY);
      expect(fs.existsSync(path.join(tmpDir, '.secret'))).toBe(true);

      const second = loadApiEnv({ DATA_DIR: tmpDir, NODE_ENV: 'production' });
      expect(second.JWT_SECRET).toBe(first.JWT_SECRET);
      expect(second.ENCRYPTION_MASTER_KEY).toBe(first.ENCRYPTION_MASTER_KEY);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prefers explicit env secrets, rejects short invalid explicit secrets, and blocks corrupted .secret files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-api-corrupt-'));
    try {
      const explicit = loadApiEnv({
        DATA_DIR: tmpDir,
        PORT: '4050',
        FFMPEG_PATH: '/opt/bin/ffmpeg',
        JWT_SECRET: 'explicit-strong-jwt-secret-value-0001',
        ENCRYPTION_MASTER_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      });
      expect(explicit.explicitPort).toBe(4050);
      expect(explicit.resolvedPort).toBe(4050);
      expect(explicit.APP_BASE_URL).toBe('http://localhost:4050');
      expect(explicit.FFMPEG_PATH).toBe('/opt/bin/ffmpeg');
      expect(explicit.ephemeralSecrets).toBe(false);
      expect(explicit.secretFilePath).toBeNull();
      expect(fs.existsSync(path.join(tmpDir, '.secret'))).toBe(false);

      expect(() => loadApiEnv({ DATA_DIR: tmpDir, JWT_SECRET: 'short' })).toThrow();
      expect(() => loadApiEnv({ DATA_DIR: tmpDir, ENCRYPTION_MASTER_KEY: 'too-short' })).toThrow();

      fs.writeFileSync(path.join(tmpDir, '.secret'), '{corrupted-json', 'utf8');
      expect(() => loadApiEnv({ DATA_DIR: tmpDir })).toThrow(/已损坏/);
      expect(fs.readFileSync(path.join(tmpDir, '.secret'), 'utf8')).toBe('{corrupted-json');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
