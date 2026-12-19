// Zero-config launcher with default-3000 auto-shift and permanent data/ports.json port locking.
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

function buildIsolatedEnv(dataDir, ports) {
  return {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    HOST: process.env.HOST ?? '127.0.0.1',
    WEB_PORT: String(ports.webPort),
    API_PORT: String(ports.apiPort),
    APP_BASE_URL: process.env.APP_BASE_URL || `http://localhost:${ports.webPort}`,
    DATA_DIR: dataDir,
    AI_HUB_MOCK_MODE: process.env.AI_HUB_MOCK_MODE ?? 'false',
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
  const modeLabel = ports.freshlyLocked
    ? `首次自动锁定端口（已写入 ${ports.portsFile}）`
    : ports.locked
      ? `已沿用永久锁定端口（${ports.portsFile}）`
      : '使用环境变量显式端口';
  return `[dev:zero] ${modeLabel} -> 前端 http://localhost:${ports.webPort} | 后端 http://127.0.0.1:${ports.apiPort}`;
}

async function main() {
  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');
  const ports = await resolveOrLockPorts({
    dataDir,
    envWebPort: process.env.WEB_PORT,
    envApiPort: process.env.API_PORT,
  });
  const runner = resolvePnpmRunner();
  const env = buildIsolatedEnv(dataDir, ports);
  const children = [
    spawn(runner.cmd, [...runner.prefix, '--filter', '@yusan/api', 'dev'], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env,
      shell: runner.shell,
    }),
    spawn(runner.cmd, [...runner.prefix, '--filter', '@yusan/web', 'dev'], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env,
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
