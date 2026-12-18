// Repository governance rules for 4-MD whitelist, SemVer parity, tsconfig, SEO, health, and deploy safety.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DESTRUCTIVE_DEPLOY_PATTERNS = [
  { id: 'DESTRUCTIVE_DOWN_V', regex: /\bdown\b[^\n]*(?:-v\b|--volumes\b)/i },
  { id: 'DESTRUCTIVE_MIGRATE_RESET', regex: /\bmigrate\s+reset\b/i },
  { id: 'DESTRUCTIVE_FORCE_RESET', regex: /--force-reset\b/i },
  { id: 'DESTRUCTIVE_ACCEPT_DATA_LOSS', regex: /--accept-data-loss\b/i },
  { id: 'DESTRUCTIVE_DROP_DB', regex: /\bDROP\s+DATABASE\b/i },
];

const WHITELISTED_ROOT_MD = ['ARCHITECTURE.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'README.md'];
const ALLOWED_UNTRACKED_ROOT_MD = new Set(['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']);
const SKIP_MD_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'releases', 'dist-release', '.turbo', 'coverage', 'data', 'backups',
]);
const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

const REQUIRED_GITIGNORE_RULES = [
  'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '_dev/', 'docs/', '*.audit.md', '*.plan.md',
  'data/', 'releases/', 'runtime/', 'vendor/', 'venv/', 'target/',
  '.secret', '*.db*', '.env', '*.zip', '*.tar.gz', '*.map', '.agents/', '/*.html',
];

const WORKSPACE_PACKAGE_PATHS = [
  'packages/shared/package.json',
  'packages/ai-hub/package.json',
  'apps/api/package.json',
  'apps/worker/package.json',
  'apps/web/package.json',
];

const STALE_HEALTH_TOKEN = '/' + 'health' + 'z';
const SKIP_HEALTH_DIRS = new Set(['node_modules', 'dist', 'build', '.turbo', 'coverage']);
const BINARY_HEALTH_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.mp4', '.woff', '.woff2', '.zip']);

function walkForExtraMarkdown(rootDir, currentDir, violations) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_MD_DIRS.has(entry.name)) {
        walkForExtraMarkdown(rootDir, full, violations);
      }
      continue;
    }
    if (!entry.name.toLowerCase().endsWith('.md')) {
      continue;
    }
    const normRel = path.relative(rootDir, full).replace(/\\/g, '/');
    const isAllowedRoot =
      !normRel.includes('/') &&
      (WHITELISTED_ROOT_MD.includes(entry.name) || ALLOWED_UNTRACKED_ROOT_MD.has(entry.name));
    if (!isAllowedRoot) {
      violations.push({
        file: normRel,
        line: 0,
        rule: 'MD_WHITELIST_VIOLATION',
        detail: 'Only 4 root Markdown files are permitted',
      });
    }
  }
}

export function auditMarkdownWhitelist(rootDir, violations) {
  for (const reqMd of WHITELISTED_ROOT_MD) {
    if (!fs.existsSync(path.join(rootDir, reqMd))) {
      violations.push({ file: reqMd, line: 0, rule: 'MD_WHITELIST_VIOLATION', detail: `Required ${reqMd} missing` });
    }
  }
  walkForExtraMarkdown(rootDir, rootDir, violations);
  if (fs.existsSync(path.join(rootDir, '.git'))) {
    try {
      const tracked = execFileSync('git', ['ls-files', '*.md'], { cwd: rootDir, encoding: 'utf8' })
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .sort();
      if (JSON.stringify(tracked) !== JSON.stringify(WHITELISTED_ROOT_MD)) {
        violations.push({
          file: '.git',
          line: 0,
          rule: 'MD_WHITELIST_VIOLATION',
          detail: `Tracked .md [${tracked.join(', ')}] must equal [${WHITELISTED_ROOT_MD.join(', ')}]`,
        });
      }
    } catch {
      return;
    }
  }
}

function auditDocVersionParity(rootDir, rootVersion, violations) {
  const versionTsPath = path.join(rootDir, 'packages/shared/src/version.ts');
  if (fs.existsSync(versionTsPath)) {
    const text = fs.readFileSync(versionTsPath, 'utf8');
    if (!text.includes(`'${rootVersion}'`) && !text.includes(`"${rootVersion}"`)) {
      violations.push({ file: 'packages/shared/src/version.ts', line: 0, rule: 'VERSION_MISMATCH', detail: `APP_VERSION must match ${rootVersion}` });
    }
    const schemaMatch = text.match(/DB_SCHEMA_VERSION\s*=\s*(\d+)/);
    if (!schemaMatch || Number(schemaMatch[1]) < 1) {
      violations.push({ file: 'packages/shared/src/version.ts', line: 0, rule: 'DB_SCHEMA_VERSION_INVALID', detail: 'DB_SCHEMA_VERSION must be integer >= 1' });
    }
  }
  const readmePath = path.join(rootDir, 'README.md');
  if (fs.existsSync(readmePath)) {
    const firstLine = fs.readFileSync(readmePath, 'utf8').split(/\r?\n/)[0] ?? '';
    if (!firstLine.includes(`v${rootVersion}`)) {
      violations.push({ file: 'README.md', line: 1, rule: 'VERSION_MISMATCH', detail: `Top heading must contain v${rootVersion}` });
    }
  }
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');
  if (fs.existsSync(changelogPath) && !fs.readFileSync(changelogPath, 'utf8').includes(`## [${rootVersion}]`)) {
    violations.push({ file: 'CHANGELOG.md', line: 0, rule: 'VERSION_MISMATCH', detail: `Missing ## [${rootVersion}] section` });
  }
}

export function auditVersionParity(rootDir, violations) {
  const rootPkgPath = path.join(rootDir, 'package.json');
  if (!fs.existsSync(rootPkgPath)) {
    return;
  }
  const rootVersion = String(JSON.parse(fs.readFileSync(rootPkgPath, 'utf8')).version ?? '');
  if (!SEMVER_REGEX.test(rootVersion)) {
    violations.push({ file: 'package.json', line: 0, rule: 'VERSION_INVALID_SEMVER', detail: `Invalid SemVer: ${rootVersion}` });
    return;
  }
  for (const rel of WORKSPACE_PACKAGE_PATHS) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      continue;
    }
    const pkgVer = JSON.parse(fs.readFileSync(full, 'utf8')).version;
    if (pkgVer !== rootVersion) {
      violations.push({ file: rel, line: 0, rule: 'VERSION_MISMATCH', detail: `Expected ${rootVersion}, got ${pkgVer}` });
    }
  }
  auditDocVersionParity(rootDir, rootVersion, violations);
}

export function auditTsconfigAndSourcemap(rootDir, violations) {
  const tsBasePath = path.join(rootDir, 'tsconfig.base.json');
  if (fs.existsSync(tsBasePath)) {
    const opts = JSON.parse(fs.readFileSync(tsBasePath, 'utf8')).compilerOptions ?? {};
    if (opts.sourceMap !== false) {
      violations.push({ file: 'tsconfig.base.json', line: 0, rule: 'SOURCEMAP_CONFIG', detail: 'sourceMap must be false' });
    }
    for (const flag of ['noUnusedLocals', 'noUnusedParameters', 'noImplicitReturns']) {
      if (opts[flag] !== true) {
        violations.push({ file: 'tsconfig.base.json', line: 0, rule: 'TSCONFIG_STRICT_FLAG', detail: `${flag} must be true` });
      }
    }
  }
  const viteConfigPath = path.join(rootDir, 'apps/web/vite.config.ts');
  if (fs.existsSync(viteConfigPath) && !/sourcemap\s*:\s*false/.test(fs.readFileSync(viteConfigPath, 'utf8'))) {
    violations.push({ file: 'apps/web/vite.config.ts', line: 0, rule: 'SOURCEMAP_CONFIG', detail: 'build.sourcemap must be false' });
  }
}

export function auditSeoAndRobots(rootDir, violations) {
  const webDir = path.join(rootDir, 'apps/web');
  if (!fs.existsSync(webDir)) {
    return;
  }
  const robotsPath = path.join(webDir, 'public/robots.txt');
  if (!fs.existsSync(robotsPath) || !/Disallow:\s*\//i.test(fs.readFileSync(robotsPath, 'utf8'))) {
    violations.push({ file: 'apps/web/public/robots.txt', line: 0, rule: 'ROBOTS_DISALLOW', detail: 'Must contain Disallow: /' });
  }
  const indexHtmlPath = path.join(webDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    if (!/noindex/i.test(html)) {
      violations.push({ file: 'apps/web/index.html', line: 0, rule: 'HTML_NOINDEX', detail: 'Must contain meta robots noindex' });
    }
    if (html.includes('<!--')) {
      violations.push({ file: 'apps/web/index.html', line: 0, rule: 'HTML_NO_COMMENT', detail: 'HTML comments forbidden in index.html' });
    }
  }
}

function scanTreeForStaleHealth(rootDir, dirPath, violations) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_HEALTH_DIRS.has(entry.name)) {
        scanTreeForStaleHealth(rootDir, full, violations);
      }
      continue;
    }
    if (BINARY_HEALTH_EXTS.has(path.extname(entry.name).toLowerCase())) {
      continue;
    }
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if ((lines[i] ?? '').includes(STALE_HEALTH_TOKEN)) {
        violations.push({ file: path.relative(rootDir, full), line: i + 1, rule: 'HEALTH_ENDPOINT_STANDARD', detail: 'Use /api/health' });
      }
    }
  }
}

export function auditHealthEndpointStandard(rootDir, violations) {
  const healthRoutePath = path.join(rootDir, 'apps/api/src/routes/health.routes.ts');
  if (fs.existsSync(healthRoutePath)) {
    const text = fs.readFileSync(healthRoutePath, 'utf8');
    if (!text.includes("'/api/health'") && !text.includes('"/api/health"')) {
      violations.push({ file: 'apps/api/src/routes/health.routes.ts', line: 0, rule: 'HEALTH_ENDPOINT_STANDARD', detail: 'Must expose /api/health' });
    }
  }
  scanTreeForStaleHealth(rootDir, path.join(rootDir, 'apps'), violations);
  scanTreeForStaleHealth(rootDir, path.join(rootDir, 'deploy'), violations);
}

function auditDeployScripts(rootDir, violations) {
  for (const scriptRel of ['deploy/upgrade.sh', 'deploy/install.sh']) {
    const full = path.join(rootDir, scriptRel);
    if (!fs.existsSync(full)) {
      continue;
    }
    const text = fs.readFileSync(full, 'utf8');
    for (const rule of DESTRUCTIVE_DEPLOY_PATTERNS) {
      if (rule.regex.test(text)) {
        violations.push({ file: scriptRel, line: 0, rule: rule.id, detail: 'Destructive DB/volume command forbidden' });
      }
    }
    if (scriptRel === 'deploy/upgrade.sh') {
      const dumpIdx = text.indexOf('pg_dump');
      const migrateIdx = Math.min(
        text.includes('migrate') ? text.indexOf('migrate') : Number.MAX_SAFE_INTEGER,
        text.includes('db push') ? text.indexOf('db push') : Number.MAX_SAFE_INTEGER,
      );
      if (dumpIdx < 0 || (migrateIdx < Number.MAX_SAFE_INTEGER && dumpIdx > migrateIdx)) {
        violations.push({ file: scriptRel, line: 0, rule: 'UPGRADE_BACKUP_ORDER', detail: 'pg_dump must run before migration' });
      }
    }
  }
}

export function auditDeployAndGovernance(rootDir, violations) {
  for (const reqFile of [...WHITELISTED_ROOT_MD, '.github/workflows/ci.yml']) {
    if (!fs.existsSync(path.join(rootDir, reqFile))) {
      violations.push({ file: reqFile, line: 0, rule: 'MISSING_GOVERNANCE_FILE', detail: `${reqFile} missing` });
    }
  }
  const readmePath = path.join(rootDir, 'README.md');
  if (fs.existsSync(readmePath)) {
    const readme = fs.readFileSync(readmePath, 'utf8');
    for (const docLink of ['CONTRIBUTING.md', 'ARCHITECTURE.md', 'CHANGELOG.md']) {
      if (!readme.includes(docLink)) {
        violations.push({ file: 'README.md', line: 0, rule: 'README_MISSING_CONTRIBUTING_LINK', detail: `README must link ${docLink}` });
      }
    }
  }
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const rules = fs.readFileSync(gitignorePath, 'utf8').split(/\r?\n/).map((l) => l.trim());
    for (const req of REQUIRED_GITIGNORE_RULES) {
      if (!rules.includes(req)) {
        violations.push({ file: '.gitignore', line: 0, rule: 'GITIGNORE_MISSING_RULE', detail: req });
      }
    }
    for (const trackedMd of WHITELISTED_ROOT_MD) {
      if (rules.includes(trackedMd)) {
        violations.push({ file: '.gitignore', line: 0, rule: 'GITIGNORE_BLOCKS_CONSTRAINT', detail: `${trackedMd} must be tracked` });
      }
    }
  }
  auditDeployScripts(rootDir, violations);
  const composePath = path.join(rootDir, 'deploy/docker-compose.yml');
  if (fs.existsSync(composePath)) {
    const compose = fs.readFileSync(composePath, 'utf8');
    for (const token of ['yusan_pg_data', 'yusan_redis_data', 'yusan_minio_data', 'yusan_net']) {
      if (!compose.includes(token)) {
        violations.push({ file: 'deploy/docker-compose.yml', line: 0, rule: 'COMPOSE_ISOLATION', detail: `Missing ${token}` });
      }
    }
  }
}
