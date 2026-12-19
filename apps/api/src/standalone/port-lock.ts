// Standalone default-3000 auto-shift port prober and atomic data/ports.json permanent lock.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  DEFAULT_WEB_PORT,
  LockedPortsSchema,
  MAX_AUTO_PORT,
  PORTS_LOCK_FILENAME,
  type LockedPorts,
} from '@yusan/shared';

export interface ResolvePortLockOptions {
  dataDir: string;
  envWebPort?: number;
  envApiPort?: number;
  startWebPort?: number;
  maxPort?: number;
  checkWebPortFree?: boolean;
}

export interface ResolvedPortLock {
  webPort: number;
  apiPort: number;
  locked: boolean;
  freshlyLocked: boolean;
  portsFile: string;
}

function probeInterface(port: number, host: string): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT') {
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

export async function isPortAvailable(port: number): Promise<boolean> {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1']) {
    if (!(await probeInterface(port, host))) {
      return false;
    }
  }
  return true;
}

export async function findNextFreePort(
  startPort: number,
  maxPort = MAX_AUTO_PORT,
  excluded = new Set<number>(),
): Promise<number> {
  for (let port = startPort; port <= maxPort; port += 1) {
    if (excluded.has(port)) continue;
    if (await isPortAvailable(port)) return port;
  }
  throw new Error(`未在端口段 ${startPort}-${maxPort} 内找到空闲端口，请释放端口或显式配置端口环境变量。`);
}

function readLockedPorts(portsFile: string): LockedPorts | null {
  if (!fs.existsSync(portsFile)) return null;
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(fs.readFileSync(portsFile, 'utf8'));
  } catch {
    throw new Error(`端口锁文件 ${portsFile} 已损坏，请检查或删除后重启。`);
  }
  const parsed = LockedPortsSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(`端口锁文件 ${portsFile} 格式无效，请检查或删除后重启。`);
  }
  return parsed.data;
}

function writeLockedPortsAtomically(portsFile: string, payload: LockedPorts): void {
  fs.mkdirSync(path.dirname(portsFile), { recursive: true });
  const tmpFile = `${portsFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpFile, portsFile);
}

async function assertPortFreeOrThrow(port: number, portsFile?: string): Promise<void> {
  if (await isPortAvailable(port)) return;
  if (portsFile) {
    throw new Error(
      `端口 ${port} 已被其他程序占用（已永久锁定于 ${portsFile}），请先释放该端口，或删除 ${portsFile} 后重启以重新分配空闲端口。`,
    );
  }
  throw new Error(`端口 ${port} 已被其他程序占用，请先释放该端口或调整端口环境变量。`);
}

async function resolveExplicitPorts(
  webPort: number,
  apiPort: number,
  checkWeb: boolean,
  portsFile: string,
): Promise<ResolvedPortLock> {
  if (webPort === apiPort) throw new Error('前端与后端端口不能相同。');
  if (checkWeb) await assertPortFreeOrThrow(webPort);
  await assertPortFreeOrThrow(apiPort);
  return { webPort, apiPort, locked: false, freshlyLocked: false, portsFile };
}

async function resolveFromExistingLock(
  existing: LockedPorts,
  options: ResolvePortLockOptions,
  portsFile: string,
): Promise<ResolvedPortLock> {
  const webPort = options.envWebPort ?? existing.webPort;
  const apiPort = options.envApiPort ?? existing.apiPort;
  if (webPort === apiPort) throw new Error('前端与后端端口不能相同。');
  if (options.checkWebPortFree ?? true) await assertPortFreeOrThrow(webPort, portsFile);
  await assertPortFreeOrThrow(apiPort, portsFile);
  return { webPort, apiPort, locked: true, freshlyLocked: false, portsFile };
}

async function allocateAndLockFreshPorts(
  options: ResolvePortLockOptions,
  portsFile: string,
): Promise<ResolvedPortLock> {
  const startWebPort = options.startWebPort ?? DEFAULT_WEB_PORT;
  const maxPort = options.maxPort ?? MAX_AUTO_PORT;
  const checkWeb = options.checkWebPortFree ?? true;
  const webPort = options.envWebPort ?? (await findNextFreePort(startWebPort, maxPort));
  if (options.envWebPort !== undefined && checkWeb) await assertPortFreeOrThrow(webPort);
  const apiPort =
    options.envApiPort ?? (await findNextFreePort(webPort + 1, maxPort, new Set([webPort])));
  if (apiPort === webPort) throw new Error('前端与后端端口不能相同。');
  if (options.envApiPort !== undefined) await assertPortFreeOrThrow(apiPort);
  writeLockedPortsAtomically(portsFile, { webPort, apiPort, lockedAt: new Date().toISOString() });
  return { webPort, apiPort, locked: true, freshlyLocked: true, portsFile };
}

export async function resolveOrLockPorts(
  options: ResolvePortLockOptions,
): Promise<ResolvedPortLock> {
  const portsFile = path.join(path.resolve(options.dataDir), PORTS_LOCK_FILENAME);
  if (options.envWebPort !== undefined && options.envApiPort !== undefined) {
    return resolveExplicitPorts(
      options.envWebPort,
      options.envApiPort,
      options.checkWebPortFree ?? true,
      portsFile,
    );
  }
  const existing = readLockedPorts(portsFile);
  if (existing) {
    return resolveFromExistingLock(existing, options, portsFile);
  }
  return allocateAndLockFreshPorts(options, portsFile);
}
