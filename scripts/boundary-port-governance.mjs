// Governance checks for default-3000 port lock hard constraints and zero obsolete port literals.
import fs from 'node:fs';
import path from 'node:path';

const DISALLOWED_PORT_REGEX = new RegExp('\\b(?:' + '131' + '00|' + '131' + '01)\\b');
const DEV_PROXY_PORT_TOKEN = '300' + '1';
const SKIP_SCAN_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', '.turbo', 'coverage', 'releases', 'dist-release', 'data', 'backups',
]);
const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.mp4', '.woff', '.woff2', '.zip', '.db',
]);
const PORT_SCAN_TARGETS = [
  'apps', 'packages', 'deploy', 'scripts', '.env.example',
  'README.md', 'CONTRIBUTING.md', 'ARCHITECTURE.md', 'CHANGELOG.md',
];

function scanPathForOldPorts(rootDir, fullPath, violations) {
  if (!fs.existsSync(fullPath)) {
    return;
  }
  const stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(fullPath, { withFileTypes: true })) {
      if (entry.isDirectory() && SKIP_SCAN_DIRS.has(entry.name)) {
        continue;
      }
      scanPathForOldPorts(rootDir, path.join(fullPath, entry.name), violations);
    }
    return;
  }
  if (BINARY_EXTS.has(path.extname(fullPath).toLowerCase())) {
    return;
  }
  const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const match = (lines[i] ?? '').match(DISALLOWED_PORT_REGEX);
    if (match) {
      violations.push({
        file: path.relative(rootDir, fullPath),
        line: i + 1,
        rule: 'FORBIDDEN_OLD_PORT',
        detail: `Obsolete port ${match[0]} forbidden; use default 3000 with data/port.lock`,
      });
    }
  }
}

export function auditLegacyPorts(rootDir, violations) {
  for (const rel of PORT_SCAN_TARGETS) {
    scanPathForOldPorts(rootDir, path.join(rootDir, rel), violations);
  }
}

export function auditPortHardConstraints(rootDir, violations) {
  const envExamplePath = path.join(rootDir, '.env.example');
  if (fs.existsSync(envExamplePath)) {
    const text = fs.readFileSync(envExamplePath, 'utf8');
    if (!text.includes('# PORT=3000')) {
      violations.push({
        file: '.env.example',
        line: 0,
        rule: 'ENV_EXAMPLE_PORT_COMMENT',
        detail: 'Must keep # PORT=3000 commented out by default',
      });
    }
  }
  const contributingPath = path.join(rootDir, 'CONTRIBUTING.md');
  if (fs.existsSync(contributingPath)) {
    const text = fs.readFileSync(contributingPath, 'utf8');
    if (!text.includes('data/port.lock') || !text.includes('localhost')) {
      violations.push({
        file: 'CONTRIBUTING.md',
        line: 0,
        rule: 'CONTRIBUTING_PORT_LOCK_SECTION',
        detail: 'Must document data/port.lock and dual-stack localhost hard constraint',
      });
    }
  }
  const composePath = path.join(rootDir, 'deploy/docker-compose.yml');
  if (fs.existsSync(composePath)) {
    const compose = fs.readFileSync(composePath, 'utf8');
    for (const token of ['yusan_net', '/app/data', '3000']) {
      if (!compose.includes(token)) {
        violations.push({ file: 'deploy/docker-compose.yml', line: 0, rule: 'COMPOSE_ISOLATION', detail: `Missing ${token}` });
      }
    }
    if (compose.includes(DEV_PROXY_PORT_TOKEN)) {
      violations.push({ file: 'deploy/docker-compose.yml', line: 0, rule: 'COMPOSE_SINGLE_PORT', detail: 'Production compose must run unified single port 3000' });
    }
  }
}
