// Zero-config dev launcher with default-3000 dual-stack localhost and permanent data/port.lock.
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { resolveOrLockPorts } from './port-lock.mjs';

function resolvePnpmRunner() {
  const isWin = process.platform === 'win32';
  const pnpmBin = isWin ? 'pnpm.cmd' : 'pnpm';
  const npxBin = isWin ? 'npx.cmd' : 'npx';
  try {
    execFileSync(pnpmBin, ['--version'], { stdio: 'ignore', shell: isWin });
    return { cmd: pnpmBin, prefix: [], shell: isWin };
  } catch {
    return { cmd: npxBin, prefix: ['--yes', 'pnpm@10'], shell: isWin };
  }
}

function buildApiEnv(dataDir, ports) {
  return {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    HOST: '0.0.0.0',
    PORT: '',
    WEB_PORT: String(ports.port),
    API_PORT: String(ports.apiPort),
    APP_BASE_URL: process.env.APP_BASE_URL || `http://localhost:${ports.port}`,
    DATA_DIR: dataDir,
    SERVE_WEB_DIST: 'false',
    AI_HUB_MOCK_MODE: process.env.AI_HUB_MOCK_MODE ?? 'false',
  };
}

function buildWebEnv(ports) {
  return {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    PORT: String(ports.port),
    WEB_PORT: String(ports.port),
    API_PORT: String(ports.apiPort),
  };
}

function terminateChild(child) {
  if (!child || child.killed || child.exitCode !== null) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      return;
    } catch {
      child.kill('SIGTERM');
      return;
    }
  }
  child.kill('SIGTERM');
}

function formatStartupBanner(ports) {
  const label =
    ports.mode === 'explicit_env'
      ? '显式 PORT 覆盖模式（未改动 port.lock）'
      : ports.mode === 'locked_new'
        ? `首次自动锁定端口（已写入 ${ports.lockFile}）`
        : `已沿用永久锁定端口（${ports.lockFile}）`;
  return `[dev:zero] ${label} -> 访问入口 http://localhost:${ports.port}（开发 API 代理 :${ports.apiPort}）`;
}

async function main() {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  const ports = await resolveOrLockPorts({
    dataDir,
    envPort: process.env.PORT,
    envApiPort: process.env.API_PORT,
  });
  const runner = resolvePnpmRunner();
  const children = [
    spawn(runner.cmd, [...runner.prefix, '--filter', '@yusan/api', 'dev'], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: buildApiEnv(dataDir, ports),
      shell: runner.shell,
    }),
    spawn(runner.cmd, [...runner.prefix, '--filter', '@yusan/web', 'dev'], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: buildWebEnv(ports),
      shell: runner.shell,
    }),
  ];
  let shuttingDown = false;
  const shutdown = (code = 0) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    for (const child of children) {
      terminateChild(child);
    }
    process.exit(code);
  };
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
  for (const child of children) {
    child.on('exit', (code) => {
      if (!shuttingDown) {
        shutdown(code ?? 0);
      }
    });
  }
  console.log(formatStartupBanner(ports));
}

main().catch((err) => {
  console.error(`[dev:zero] 启动失败：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
