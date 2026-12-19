// Dual-loopback TCP probe, 100-attempt auto-shift, explicit PORT priority, and data/port.lock helper.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';

const DEFAULT_APP_PORT = 3000;
const MAX_PORT_SHIFT_ATTEMPTS = 100;
const PORT_LOCK_FILENAME = 'port.lock';

function probeInterface(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err) => {
      const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      if (host === '::1' && (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT' || code === 'EINVAL')) {
        resolve(true);
        return;
      }
      resolve(false);
    });
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function isPortAvailable(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    return false;
  }
  for (const host of ['127.0.0.1', '::1', '0.0.0.0']) {
    if (!(await probeInterface(port, host))) {
      return false;
    }
  }
  return true;
}

export async function findNextFreePort(
  startPort,
  maxAttempts = MAX_PORT_SHIFT_ATTEMPTS,
  excluded = new Set(),
) {
  const limit = Math.max(1, maxAttempts);
  for (let i = 0; i < limit; i += 1) {
    const candidate = startPort + i;
    if (candidate > 65535) {
      break;
    }
    if (!excluded.has(candidate) && (await isPortAvailable(candidate))) {
      return candidate;
    }
  }
  const endPort = Math.min(65535, startPort + limit - 1);
  throw new Error(
    `已连续顺延尝试 ${limit} 个端口（${startPort}-${endPort}）均被占用，请释放空闲端口后重试。`,
  );
}

function parseOptionalPort(raw, label) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  const value = Number(String(raw).trim());
  if (!Number.isInteger(value) || value < 1024 || value > 65535) {
    throw new Error(`环境变量 ${label} 端口无效（需为 1024-65535 整数）：${String(raw)}`);
  }
  return value;
}

export function readLockedPort(lockFile) {
  if (!fs.existsSync(lockFile)) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  } catch {
    throw new Error(`端口锁定文件 ${lockFile} 格式损坏，请删除该文件后重启或使用 PORT=新端口 覆盖。`);
  }
  const port = Number(parsed?.port);
  const apiPort = parsed?.apiPort !== undefined ? Number(parsed.apiPort) : undefined;
  const valid = (p) => Number.isInteger(p) && p >= 1024 && p <= 65535;
  if (!valid(port) || (apiPort !== undefined && (!valid(apiPort) || apiPort === port))) {
    throw new Error(`端口锁定文件 ${lockFile} 内容无效，请删除该文件后重启或使用 PORT=新端口 覆盖。`);
  }
  return { port, apiPort, lockedAt: String(parsed?.lockedAt ?? '') };
}

export function writeLockedPort(lockFile, record) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const body = {
    port: record.port,
    ...(record.apiPort !== undefined ? { apiPort: record.apiPort } : {}),
    lockedAt: new Date().toISOString(),
  };
  const tempPath = `${lockFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, lockFile);
}

async function resolveCompanionApiPort(port, explicitApi, lockedApi, lockFile, maxAttempts) {
  if (explicitApi !== null) {
    if (explicitApi === port) {
      throw new Error(`开发后端端口 API_PORT（${explicitApi}）不能与服务端口（${port}）相同。`);
    }
    if (!(await isPortAvailable(explicitApi))) {
      throw new Error(`显式指定的开发后端端口 ${explicitApi} 已被占用，服务启动失败（不触发自动顺延）。`);
    }
    return explicitApi;
  }
  if (lockedApi !== undefined) {
    if (!(await isPortAvailable(lockedApi))) {
      throw new Error(
        `开发代理端口 ${lockedApi} 已被其他进程占用（已永久锁定于 ${lockFile}）。请先释放该端口，或使用 PORT=新端口 临时覆盖（禁止自动漂移）。`,
      );
    }
    return lockedApi;
  }
  return findNextFreePort(port + 1, maxAttempts, new Set([port]));
}

async function resolveWithExplicitPort(explicitPort, explicitApi, lockFile, maxAttempts) {
  if (!(await isPortAvailable(explicitPort))) {
    throw new Error(`显式指定的端口 ${explicitPort} 已被占用，服务启动失败（不触发自动顺延）。`);
  }
  const apiPort = await resolveCompanionApiPort(explicitPort, explicitApi, undefined, lockFile, maxAttempts);
  return { port: explicitPort, apiPort, mode: 'explicit_env', lockFile };
}

async function resolveWithExistingLock(existing, explicitApi, lockFile, maxAttempts) {
  if (!(await isPortAvailable(existing.port))) {
    throw new Error(
      `端口 ${existing.port} 已被其他进程占用（已永久锁定于 ${lockFile}）。请先释放该端口，或使用 PORT=新端口 临时覆盖（禁止自动漂移）。`,
    );
  }
  const apiPort = await resolveCompanionApiPort(existing.port, explicitApi, existing.apiPort, lockFile, maxAttempts);
  return { port: existing.port, apiPort, mode: 'locked_existing', lockFile };
}

export async function resolveOrLockPorts({
  dataDir,
  envPort,
  envApiPort,
  startPort = DEFAULT_APP_PORT,
  maxAttempts = MAX_PORT_SHIFT_ATTEMPTS,
}) {
  const lockFile = path.join(path.resolve(dataDir), PORT_LOCK_FILENAME);
  const explicitPort = parseOptionalPort(envPort, 'PORT');
  const explicitApi = parseOptionalPort(envApiPort, 'API_PORT');
  if (explicitPort !== null) {
    return resolveWithExplicitPort(explicitPort, explicitApi, lockFile, maxAttempts);
  }
  const existing = readLockedPort(lockFile);
  if (existing) {
    return resolveWithExistingLock(existing, explicitApi, lockFile, maxAttempts);
  }
  const port = await findNextFreePort(startPort, maxAttempts);
  const apiPort = await resolveCompanionApiPort(port, explicitApi, undefined, lockFile, maxAttempts);
  writeLockedPort(lockFile, { port, apiPort });
  return { port, apiPort, mode: 'locked_new', lockFile };
}
