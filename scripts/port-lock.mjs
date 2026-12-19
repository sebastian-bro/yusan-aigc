// TCP port availability probe, auto-shift allocator, and permanent data/ports.json lock helper.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';

const DEFAULT_START_WEB_PORT = 3000;
const DEFAULT_MAX_PORT = 3999;
const PORTS_FILENAME = 'ports.json';

function probeInterface(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err) => {
      const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
      if (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT') {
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
  for (const host of ['127.0.0.1', '0.0.0.0', '::1']) {
    if (!(await probeInterface(port, host))) {
      return false;
    }
  }
  return true;
}

export async function findNextFreePort(
  startPort,
  maxPort = DEFAULT_MAX_PORT,
  excluded = new Set(),
) {
  for (let port = startPort; port <= maxPort; port += 1) {
    if (!excluded.has(port) && (await isPortAvailable(port))) {
      return port;
    }
  }
  throw new Error(`未在 ${startPort}-${maxPort} 范围内找到可用空闲端口，请释放端口后重试。`);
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

async function assertPortFree(port, lockFilePath) {
  if (await isPortAvailable(port)) {
    return;
  }
  if (lockFilePath) {
    throw new Error(
      `端口 ${port} 已被其他程序占用（已永久锁定于 ${lockFilePath}），请先释放该端口，或删除 ${lockFilePath} 后重启以重新分配空闲端口。`,
    );
  }
  throw new Error(`指定端口 ${port} 已被其他程序占用，请先释放该端口或修改端口配置后重试。`);
}

export function readLockedPorts(portsFile) {
  if (!fs.existsSync(portsFile)) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(portsFile, 'utf8'));
  } catch {
    throw new Error(`端口锁定文件 ${portsFile} 格式损坏，请删除该文件后重启以重新锁定空闲端口。`);
  }
  const webPort = Number(parsed?.webPort);
  const apiPort = Number(parsed?.apiPort);
  const validRange = (p) => Number.isInteger(p) && p >= 1024 && p <= 65535;
  if (!validRange(webPort) || !validRange(apiPort) || webPort === apiPort) {
    throw new Error(`端口锁定文件 ${portsFile} 内容无效，请删除该文件后重启以重新锁定空闲端口。`);
  }
  return { webPort, apiPort, lockedAt: String(parsed?.lockedAt ?? '') };
}

export function writeLockedPorts(portsFile, webPort, apiPort) {
  fs.mkdirSync(path.dirname(portsFile), { recursive: true });
  const payload = `${JSON.stringify({ webPort, apiPort, lockedAt: new Date().toISOString() }, null, 2)}\n`;
  const tempPath = `${portsFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, payload, 'utf8');
  fs.renameSync(tempPath, portsFile);
}

async function resolveExplicitBoth(webPort, apiPort, portsFile) {
  if (webPort === apiPort) {
    throw new Error(`前端端口 WEB_PORT（${webPort}）与后端端口 API_PORT 不能相同。`);
  }
  await assertPortFree(webPort, null);
  await assertPortFree(apiPort, null);
  return { webPort, apiPort, locked: false, freshlyLocked: false, portsFile };
}

async function resolveExistingLock(existing, explicitWeb, explicitApi, portsFile) {
  const webPort = explicitWeb ?? existing.webPort;
  const apiPort = explicitApi ?? existing.apiPort;
  if (webPort === apiPort) {
    throw new Error(`前端端口（${webPort}）与后端端口（${apiPort}）不能相同。`);
  }
  await assertPortFree(webPort, explicitWeb === null ? portsFile : null);
  await assertPortFree(apiPort, explicitApi === null ? portsFile : null);
  return { webPort, apiPort, locked: true, freshlyLocked: false, portsFile };
}

export async function resolveOrLockPorts({
  dataDir,
  envWebPort,
  envApiPort,
  startWebPort = DEFAULT_START_WEB_PORT,
  maxPort = DEFAULT_MAX_PORT,
}) {
  const portsFile = path.join(path.resolve(dataDir), PORTS_FILENAME);
  const explicitWeb = parseOptionalPort(envWebPort, 'WEB_PORT');
  const explicitApi = parseOptionalPort(envApiPort, 'API_PORT');
  if (explicitWeb !== null && explicitApi !== null) {
    return resolveExplicitBoth(explicitWeb, explicitApi, portsFile);
  }
  const existing = readLockedPorts(portsFile);
  if (existing) {
    return resolveExistingLock(existing, explicitWeb, explicitApi, portsFile);
  }
  let webPort;
  if (explicitWeb !== null) {
    await assertPortFree(explicitWeb, null);
    webPort = explicitWeb;
  } else {
    webPort = await findNextFreePort(startWebPort, maxPort);
  }
  let apiPort;
  if (explicitApi !== null) {
    if (explicitApi === webPort) {
      throw new Error(`前端端口（${webPort}）与后端端口（${explicitApi}）不能相同。`);
    }
    await assertPortFree(explicitApi, null);
    apiPort = explicitApi;
  } else {
    apiPort = await findNextFreePort(webPort + 1, maxPort, new Set([webPort]));
  }
  writeLockedPorts(portsFile, webPort, apiPort);
  return { webPort, apiPort, locked: true, freshlyLocked: true, portsFile };
}
