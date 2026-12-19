// Unified one-command 8-gate audit runner for Git hygiene, governance, privacy, types, lint, tests, and build.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const EXPECTED_ROOT_MDS = ['ARCHITECTURE.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'README.md'];
const FORBIDDEN_TRACKED_NAMES = new Set([
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.env', '.secret', 'port.lock', 'ports.json',
]);
const FORBIDDEN_TRACKED_EXTS = ['.db', '.db-wal', '.db-shm', '.db-journal', '.sqlite', '.sqlite3', '.secret'];
const FORBIDDEN_TRACKED_PREFIXES = ['data/', 'releases/', 'dist-release/'];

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

function runCommandGate(cmd, args, shell = false) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', shell });
  if (res.status !== 0) {
    throw new Error(`Command exited with code ${res.status ?? 1}: ${cmd} ${args.join(' ')}`);
  }
}

function isForbiddenTrackedFile(rawRel) {
  const rel = rawRel.replace(/\\/g, '/');
  const base = path.posix.basename(rel);
  if (FORBIDDEN_TRACKED_NAMES.has(base)) {
    return true;
  }
  if (base.startsWith('.env.') && base !== '.env.example') {
    return true;
  }
  if (FORBIDDEN_TRACKED_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
    return true;
  }
  return FORBIDDEN_TRACKED_EXTS.some((ext) => base.toLowerCase().endsWith(ext));
}

function runGitHygieneCheck(rootDir) {
  if (!fs.existsSync(path.join(rootDir, '.git'))) {
    for (const md of EXPECTED_ROOT_MDS) {
      if (!fs.existsSync(path.join(rootDir, md))) {
        throw new Error(`Missing required root Markdown file: ${md}`);
      }
    }
    return;
  }
  const trackedMds = execFileSync('git', ['ls-files', '*.md'], { cwd: rootDir, encoding: 'utf8' })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
  if (JSON.stringify(trackedMds) !== JSON.stringify(EXPECTED_ROOT_MDS)) {
    throw new Error(
      `Tracked Markdown mismatch: got [${trackedMds.join(', ')}], expected [${EXPECTED_ROOT_MDS.join(', ')}]`,
    );
  }
  const allTracked = execFileSync('git', ['ls-files'], { cwd: rootDir, encoding: 'utf8' })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const badFiles = allTracked.filter(isForbiddenTrackedFile);
  if (badFiles.length > 0) {
    throw new Error(`Forbidden tracked files detected: ${badFiles.slice(0, 10).join(', ')}`);
  }
  console.log(`[check:audit] git-hygiene: 4 root MDs verified, 0 forbidden tracked files (${allTracked.length} tracked).`);
}

function collectMapFiles(dirPath, found) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectMapFiles(full, found);
    } else if (entry.name.endsWith('.map')) {
      found.push(full);
    }
  }
}

function runProdBuildAndMapCheck(rootDir, runner) {
  runCommandGate(runner.cmd, [...runner.prefix, 'build'], runner.shell);
  const maps = [];
  for (const parent of ['apps', 'packages']) {
    const parentDir = path.join(rootDir, parent);
    if (!fs.existsSync(parentDir)) {
      continue;
    }
    for (const entry of fs.readdirSync(parentDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        collectMapFiles(path.join(parentDir, entry.name, 'dist'), maps);
      }
    }
  }
  if (maps.length > 0) {
    throw new Error(`Forbidden .map sourcemap files found in dist/: ${maps.slice(0, 5).join(', ')}`);
  }
  console.log('[check:audit] prod-build: verified 0 .map sourcemap files across apps/*/dist & packages/*/dist.');
}

function printSummaryTable(results, totalMs) {
  console.log('\n============================================================');
  console.log('  Unified Audit Summary (check:audit)');
  console.log('============================================================');
  for (const item of results) {
    const status = item.status.padEnd(7);
    const name = item.name.padEnd(18);
    const elapsed = `${(item.ms / 1000).toFixed(2)}s`.padStart(8);
    const suffix = item.error ? `  ${item.error}` : '';
    console.log(`  [${status}] ${name} ${elapsed}${suffix}`);
  }
  const passed = results.filter((r) => r.status === 'PASS').length;
  const skipped = results.filter((r) => r.status === 'SKIP').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log('------------------------------------------------------------');
  console.log(
    `  Total: ${passed} PASS, ${skipped} SKIP, ${failed} FAIL (${(totalMs / 1000).toFixed(2)}s)`,
  );
  console.log('============================================================');
}

function main() {
  const skipBuild = process.argv.includes('--skip-build');
  const rootDir = process.cwd();
  const runner = resolvePnpmRunner();
  const gates = [
    { name: 'git-hygiene', run: () => runGitHygieneCheck(rootDir) },
    { name: 'boundary-check', run: () => runCommandGate(process.execPath, [path.join(rootDir, 'scripts/boundary-check.mjs')]) },
    { name: 'privacy-scan', run: () => runCommandGate(process.execPath, [path.join(rootDir, 'scripts/privacy-scan.mjs')]) },
    { name: 'typecheck', run: () => runCommandGate(runner.cmd, [...runner.prefix, 'typecheck'], runner.shell) },
    { name: 'lint', run: () => runCommandGate(runner.cmd, [...runner.prefix, 'lint'], runner.shell) },
    { name: 'unit-tests', run: () => runCommandGate(runner.cmd, [...runner.prefix, 'test'], runner.shell) },
    { name: 'governance-tests', run: () => runCommandGate(runner.cmd, [...runner.prefix, 'boundary:test'], runner.shell) },
    { name: 'prod-build', skip: skipBuild, run: () => runProdBuildAndMapCheck(rootDir, runner) },
  ];
  const startedAt = Date.now();
  const results = [];
  for (const gate of gates) {
    if (gate.skip) {
      results.push({ name: gate.name, status: 'SKIP', ms: 0, error: '--skip-build' });
      continue;
    }
    console.log(`\n[check:audit] >>> Running ${gate.name}...`);
    const t0 = Date.now();
    try {
      gate.run();
      results.push({ name: gate.name, status: 'PASS', ms: Date.now() - t0 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ name: gate.name, status: 'FAIL', ms: Date.now() - t0, error: msg });
    }
  }
  printSummaryTable(results, Date.now() - startedAt);
  if (results.some((r) => r.status === 'FAIL')) {
    process.exit(1);
  }
}

main();
