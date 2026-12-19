// Root ops:purge launcher pinning DATA_DIR to repository-root data/ before invoking @yusan/api CLI.
import { execFileSync, spawnSync } from 'node:child_process';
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

function main() {
  const runner = resolvePnpmRunner();
  const env = {
    ...process.env,
    DATA_DIR: process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data'),
  };
  const res = spawnSync(
    runner.cmd,
    [...runner.prefix, '--filter', '@yusan/api', 'ops:purge', ...process.argv.slice(2)],
    { stdio: 'inherit', env, shell: runner.shell },
  );
  process.exit(res.status ?? 1);
}

main();
