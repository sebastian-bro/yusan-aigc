// Atomic persistent secret store saving auto-generated 64-hex secrets into <DATA_DIR>/.secret (0600).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

function readExistingSecretFile(secretPath: string): { jwtSecret: string; encryptionMasterKey: string } {
  let rawText: string;
  try {
    rawText = fs.readFileSync(secretPath, 'utf8');
  } catch {
    throw new Error(`无法读取持久化密钥文件 ${secretPath}，已阻断启动以防覆盖既有加密主密钥。`);
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(`密钥文件 ${secretPath} JSON 已损坏，已阻断启动以防静默覆盖既有主密钥。`);
  }
  const validated = PersistedSecretFileSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(`密钥文件 ${secretPath} 字段不合法，已阻断启动以防覆盖既有主密钥。`);
  }
  return validated.data;
}

function writeSecretFileAtomically(
  secretPath: string,
  payload: { jwtSecret: string; encryptionMasterKey: string },
): void {
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  try {
    fs.writeFileSync(secretPath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try {
      fs.chmodSync(secretPath, 0o600);
    } catch {
      return;
    }
  } catch (err) {
    const code = err instanceof Error && 'code' in err ? String(err.code) : '';
    if (code === 'EEXIST') return;
    throw err;
  }
}

export function loadOrCreatePersistedSecrets(dataDir: string): PersistedSecrets {
  const resolvedDir = path.resolve(dataDir);
  const secretPath = path.join(resolvedDir, '.secret');
  if (fs.existsSync(secretPath)) {
    const existing = readExistingSecretFile(secretPath);
    return { ...existing, secretFilePath: secretPath, created: false };
  }
  fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
  const generated = {
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    encryptionMasterKey: crypto.randomBytes(32).toString('hex'),
  };
  writeSecretFileAtomically(secretPath, generated);
  const stored = readExistingSecretFile(secretPath);
  return { ...stored, secretFilePath: secretPath, created: true };
}
