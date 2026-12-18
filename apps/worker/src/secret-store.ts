// Persistent zero-config secret loader sharing data/.secret across API and Worker restarts.
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const PersistedSecretFileSchema = z.object({
  jwtSecret: z.string().trim().min(32),
  encryptionMasterKey: z.string().trim().min(32),
});

export interface PersistedSecrets {
  jwtSecret: string;
  encryptionMasterKey: string;
  secretFilePath: string;
  created: boolean;
}

function readExistingSecrets(secretFilePath: string): { jwtSecret: string; encryptionMasterKey: string } | null {
  try {
    const raw = readFileSync(secretFilePath, 'utf8');
    const parsed = PersistedSecretFileSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function enforceOwnerOnlyPermissions(secretFilePath: string): void {
  try {
    chmodSync(secretFilePath, 0o600);
  } catch {
    return;
  }
}

function isFileExistsError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'EEXIST'
  );
}

export function loadOrCreatePersistedSecrets(dataDir: string): PersistedSecrets {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const secretFilePath = join(dataDir, '.secret');
  const existing = readExistingSecrets(secretFilePath);
  if (existing) {
    enforceOwnerOnlyPermissions(secretFilePath);
    return { ...existing, secretFilePath, created: false };
  }
  const generated = {
    jwtSecret: randomBytes(32).toString('hex'),
    encryptionMasterKey: randomBytes(32).toString('hex'),
  };
  const payload = `${JSON.stringify(generated, null, 2)}\n`;
  try {
    writeFileSync(secretFilePath, payload, { flag: 'wx', mode: 0o600 });
    enforceOwnerOnlyPermissions(secretFilePath);
    return { ...generated, secretFilePath, created: true };
  } catch (error) {
    if (isFileExistsError(error)) {
      const raced = readExistingSecrets(secretFilePath);
      if (raced) {
        return { ...raced, secretFilePath, created: false };
      }
    }
    throw error;
  }
}
