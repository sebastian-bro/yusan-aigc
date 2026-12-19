// Zero-config single-command launcher for standalone production API (13101) and Web (13100).
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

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

function buildIsolatedEnv() {
  return {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    HOST: process.env.HOST ?? '127.0.0.1',
    API_PORT: process.env.API_PORT ?? '13101',
    WEB_PORT: process.env.WEB_PORT ?? '13100',
    DATA_DIR: process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data'),
    REDIS_PREFIX: process.env.REDIS_PREFIX ?? 'yusan:',
    BULL_PREFIX: process.env.BULL_PREFIX ?? 'yusan:bull',
    S3_BUCKET: process.env.S3_BUCKET ?? 'yusan-media',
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

function main() {
  const runner = resolvePnpmRunner();
  const env = buildIsolatedEnv();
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
  console.log('[dev:zero] Starting isolated API (:13101) and Web (:13100) in standalone production mode...');
}

main();
