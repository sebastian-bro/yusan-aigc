// Monorepo TypeScript AST, comment, version, SEO, health, sourcemap, upgrade-safety, and governance auditor.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  auditDeployAndGovernance,
  auditHealthEndpointStandard,
  auditLegacyPorts,
  auditMarkdownWhitelist,
  auditSeoAndRobots,
  auditTsconfigAndSourcemap,
  auditVersionParity,
} from './boundary-governance.mjs';
import { auditCodeFile, auditCssFile, auditShellFile } from './boundary-rules.mjs';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.turbo', 'coverage', 'releases', 'dist-release', 'backups', 'data', 'logs']);
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.mjs']);

function parseArgs(argv) {
  let rootDir = process.cwd();
  let scopes = null;
  let onlyFiles = false;
  for (const arg of argv) {
    if (arg.startsWith('--root=')) {
      rootDir = path.resolve(arg.slice('--root='.length));
    } else if (arg.startsWith('--scope=')) {
      scopes = arg
        .slice('--scope='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === '--only-files') {
      onlyFiles = true;
    }
  }
  return { rootDir, scopes, onlyFiles };
}

function scanDistForMaps(rootDir, dirPath, violations) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      scanDistForMaps(rootDir, full, violations);
    } else if (entry.name.endsWith('.map')) {
      violations.push({
        file: path.relative(rootDir, full),
        line: 0,
        rule: 'SOURCEMAP_IN_DIST',
        detail: entry.name,
      });
    }
  }
}

function inspectSingleFile(rootDir, fullPath, state) {
  const relPath = path.relative(rootDir, fullPath);
  const normRel = relPath.replace(/\\/g, '/');
  if (normRel.endsWith('.d.ts')) {
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  if (CODE_EXTENSIONS.has(ext)) {
    state.checkedFiles += 1;
    auditCodeFile(fullPath, relPath, state.violations);
  } else if (ext === '.sh') {
    state.checkedFiles += 1;
    auditShellFile(fullPath, relPath, state.violations);
  } else if (ext === '.css' && normRel.startsWith('apps/web/src/styles/')) {
    state.checkedFiles += 1;
    auditCssFile(fullPath, relPath, state.violations);
  }
}

function walkPath(rootDir, targetPath, state) {
  if (!fs.existsSync(targetPath)) {
    return;
  }
  if (fs.statSync(targetPath).isFile()) {
    inspectSingleFile(rootDir, targetPath, state);
    return;
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'dist' || entry.name === 'build') {
        scanDistForMaps(rootDir, full, state.violations);
        continue;
      }
      if (!SKIP_DIRS.has(entry.name)) {
        walkPath(rootDir, full, state);
      }
      continue;
    }
    inspectSingleFile(rootDir, full, state);
  }
}

function main() {
  const { rootDir, scopes, onlyFiles } = parseArgs(process.argv.slice(2));
  const state = { checkedFiles: 0, violations: [] };
  const targets =
    scopes ?? ['packages', 'apps', 'scripts', 'deploy', 'tests', 'eslint.config.mjs', 'vitest.config.ts'];
  for (const rel of targets) {
    walkPath(rootDir, path.join(rootDir, rel), state);
  }
  if (!onlyFiles) {
    auditTsconfigAndSourcemap(rootDir, state.violations);
    auditDeployAndGovernance(rootDir, state.violations);
    if (!scopes) {
      auditMarkdownWhitelist(rootDir, state.violations);
      auditVersionParity(rootDir, state.violations);
      auditSeoAndRobots(rootDir, state.violations);
      auditHealthEndpointStandard(rootDir, state.violations);
      auditLegacyPorts(rootDir, state.violations);
    }
  }
  if (state.violations.length > 0) {
    console.error(
      `[boundary-check] FAILED with ${state.violations.length} violation(s) across ${state.checkedFiles} file(s):`,
    );
    for (const v of state.violations) {
      const loc = v.line > 0 ? `${v.file}:${v.line}` : v.file;
      console.error(`  - ${loc} [${v.rule}] ${v.detail}`);
    }
    process.exit(1);
  }
  console.log(
    `[boundary-check] PASSED (${state.checkedFiles} files audited, 0 violations).`,
  );
}

main();
