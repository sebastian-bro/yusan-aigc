// Single-port production launcher pinning repo-root DATA_DIR and WEB_DIST_DIR for @yusan/api.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

function main() {
  const rootDir = process.cwd();
  const entry = path.resolve(rootDir, 'apps/api/dist/index.js');
  if (!fs.existsSync(entry)) {
    console.error('[start] 未找到编译产物 apps/api/dist/index.js，请先执行 pnpm build 后再启动。');
    process.exit(1);
  }
  const env = {
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? 'production',
    DATA_DIR: process.env.DATA_DIR ?? path.resolve(rootDir, 'data'),
    WEB_DIST_DIR: process.env.WEB_DIST_DIR ?? path.resolve(rootDir, 'apps/web/dist'),
  };
  const child = spawn(process.execPath, [entry], { stdio: 'inherit', env });
  const forwardSignal = (sig) => {
    if (!child.killed && child.exitCode === null) {
      child.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));
  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

main();
