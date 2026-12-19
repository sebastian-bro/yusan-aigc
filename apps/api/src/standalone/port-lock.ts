// Dual-stack localhost listener, 127.0.0.1/::1 conflict prober, 100-attempt shift, and post-bind data/port.lock.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  DEFAULT_APP_PORT,
  LockedPortSchema,
  MAX_PORT_SHIFT_ATTEMPTS,
  PORT_LOCK_FILENAME,
  type LockedPortRecord,
} from '@yusan/shared';

export interface StartAppWithPortLockOptions {
  dataDir: string;
  host: string;
  explicitPort: number | null;
  startPort?: number;
  maxAttempts?: number;
}

export interface StartedAppPortResult {
  port: number;
  lockFile: string;
  mode: 'explicit' | 'locked_existing' | 'locked_new';
  dualStack: boolean;
}

const IPV6_UNSUPPORTED_CODES = new Set(['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EINVAL']);

function getErrorCode(err: unknown): string | undefined {
  return err && typeof err === 'object' && 'code' in err
    ? String((err as NodeJS.ErrnoException).code)
    : undefined;
}

function probeInterface(port: number, host: string, ignoreUnsupported: boolean): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (ignoreUnsupported && err.code && IPV6_UNSUPPORTED_CODES.has(err.code)) {
        resolve(true);
        return;
      }
      resolve(false);
    });
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen({ port, host, exclusive: true });
  });
}

export async function isPortAvailableDualStack(port: number): Promise<boolean> {
  if (!(await probeInterface(port, '127.0.0.1', false))) return false;
  if (!(await probeInterface(port, '::1', true))) return false;
  if (!(await probeInterface(port, '0.0.0.0', false))) return false;
  return true;
}

export async function listenDualStack(
  app: FastifyInstance,
  options: { host: string; port: number },
): Promise<{ dualStack: boolean }> {
  const listenTextResolver = () => `Server listening at http://localhost:${options.port}`;
  if (options.host === '0.0.0.0' || options.host === '::') {
    try {
      await app.listen({
        host: '::',
        port: options.port,
        ipv6Only: false,
        listenTextResolver,
      });
      return { dualStack: true };
    } catch (err) {
      const code = getErrorCode(err);
      if (code && IPV6_UNSUPPORTED_CODES.has(code)) {
        await app.listen({ host: '0.0.0.0', port: options.port, listenTextResolver });
        return { dualStack: false };
      }
      throw err;
    }
  }
  await app.listen({ host: options.host, port: options.port, listenTextResolver });
  return { dualStack: false };
}

function readLockedPort(lockFile: string): LockedPortRecord | null {
  if (!fs.existsSync(lockFile)) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  } catch {
    throw new Error(`端口锁文件 ${lockFile} 已损坏，请检查或删除后重启。`);
  }
  const parsed = LockedPortSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(`端口锁文件 ${lockFile} 格式无效，请检查或删除后重启。`);
  }
  return parsed.data;
}

function writeLockedPortAtomically(lockFile: string, record: LockedPortRecord): void {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const tmpFile = `${lockFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpFile, lockFile);
}

async function bindStrictPort(
  app: FastifyInstance,
  host: string,
  port: number,
  busyMessage: string,
): Promise<{ dualStack: boolean }> {
  if (!(await isPortAvailableDualStack(port))) {
    throw new Error(busyMessage);
  }
  try {
    return await listenDualStack(app, { host, port });
  } catch (err) {
    if (getErrorCode(err) === 'EADDRINUSE') {
      throw new Error(busyMessage);
    }
    throw err;
  }
}

async function bindFirstFreeAndLock(
  app: FastifyInstance,
  host: string,
  lockFile: string,
  startPort: number,
  maxAttempts: number,
): Promise<StartedAppPortResult> {
  const upperPort = Math.min(65535, startPort + maxAttempts - 1);
  for (let offset = 0; offset < maxAttempts; offset += 1) {
    const candidate = startPort + offset;
    if (candidate > 65535) break;
    if (!(await isPortAvailableDualStack(candidate))) continue;
    try {
      const { dualStack } = await listenDualStack(app, { host, port: candidate });
      writeLockedPortAtomically(lockFile, {
        port: candidate,
        lockedAt: new Date().toISOString(),
      });
      return { port: candidate, lockFile, mode: 'locked_new', dualStack };
    } catch (err) {
      if (getErrorCode(err) === 'EADDRINUSE') continue;
      throw err;
    }
  }
  throw new Error(
    `已连续尝试 ${maxAttempts} 个端口（${startPort}-${upperPort}）均被占用，服务启动失败。请释放空闲端口或使用 PORT=新端口 指定可用端口。`,
  );
}

export async function startAppWithPortLock(
  app: FastifyInstance,
  options: StartAppWithPortLockOptions,
): Promise<StartedAppPortResult> {
  const lockFile = path.join(path.resolve(options.dataDir), PORT_LOCK_FILENAME);
  if (options.explicitPort !== null) {
    const busyMsg = `显式指定的端口 ${options.explicitPort} 已被占用，服务启动失败（不触发自动顺延）。`;
    const { dualStack } = await bindStrictPort(app, options.host, options.explicitPort, busyMsg);
    return { port: options.explicitPort, lockFile, mode: 'explicit', dualStack };
  }
  const existing = readLockedPort(lockFile);
  if (existing) {
    const busyMsg = `端口 ${existing.port} 已被其他进程占用（已永久锁定于 ${lockFile}）。请先释放该端口，或使用 PORT=新端口 临时覆盖（禁止自动漂移）。`;
    const { dualStack } = await bindStrictPort(app, options.host, existing.port, busyMsg);
    return { port: existing.port, lockFile, mode: 'locked_existing', dualStack };
  }
  return bindFirstFreeAndLock(
    app,
    options.host,
    lockFile,
    options.startPort ?? DEFAULT_APP_PORT,
    options.maxAttempts ?? MAX_PORT_SHIFT_ATTEMPTS,
  );
}
