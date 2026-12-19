// Dynamic zero-literal repository and release-artifact privacy, path-encoding, secret, and binary scanner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.turbo', 'coverage']);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg',
  '.mp4', '.mov', '.webm', '.mp3', '.wav', '.ogg',
  '.woff', '.woff2', '.ttf', '.eot', '.zip', '.tar', '.gz', '.tgz', '.pdf',
  '.node', '.exe', '.dll', '.dylib', '.so',
]);

const GENERIC_TOKENS = new Set([
  'app', 'apps', 'packages', 'src', 'www', 'var', 'opt', 'srv', 'tmp', 'temp',
  'work', 'workspace', 'root', 'home', 'users', 'projects', 'repos',
  'yusan', 'yusan-ai', 'github', 'runner', 'actions', 'code', 'dev', 'public',
  'private', 'mnt', 'data', 'bin', 'usr', 'lib', 'local', 'share', 'dist',
  'build', 'node', 'user', 'localhost', 'docker', 'ubuntu', 'linux', 'windows',
  'system', 'deploy', 'release', 'releases', 'staging', 'tests', 'scripts',
]);

const CLOUD_CI_HOSTNAME_REGEX = /^(?:fv-az|runnervm|pkrvm|github-|actions-)/i;

const FORBIDDEN_RELEASE_COMMON = new Set([
  '.git', '.agents', '.agent', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md',
  '.env', 'data', 'port.lock', 'ports.json', 'releases', 'dist-release', 'backups', 'logs', 'node_modules',
  '_dev', 'docs', 'runtime', 'vendor', 'venv', 'target',
]);

const FORBIDDEN_DEPLOY_ONLY = new Set(['CONTRIBUTING.md', 'tests']);
const FORBIDDEN_RELEASE_EXTS = ['.tar.gz', '.tgz', '.zip', '.db', '.db-wal', '.db-shm', '.db-journal', '.sqlite', '.sqlite3', '.audit.md', '.plan.md'];
const SAFE_PLACEHOLDER_TOKEN = /(?:placeholder|example|dummy|mock|fake|change_me|your_|xxxx|000000)/i;

const STATIC_CONTENT_RULES = [
  { id: 'ABS_PATH_WINDOWS', regex: /\b[A-Za-z]:(?:\\{1,4}|\/)(?:Users|Documents|Desktop|Downloads|Program Files|Windows|home|root|[A-Za-z0-9._-]+(?:\\{1,4}|\/)[A-Za-z0-9._-]+)/gi },
  { id: 'ABS_PATH_UNIX', regex: /(?:^|[\s"'`(=:])\/(?:Users|home)\/[A-Za-z0-9._-]+\//g },
  { id: 'ABS_PATH_URL_ENCODED', regex: /(?:\b[A-Za-z](?:%3A|:)(?:%5C|%2F)[A-Za-z0-9._%-]+(?:%5C|%2F)|(?:%2F|\/)(?:Users|home)%2F[A-Za-z0-9._-]+%2F)/gi },
  { id: 'PERSONAL_EMAIL', regex: /\b[A-Za-z0-9._%+-]+@(?!example\.com\b|example\.org\b|yusan\.local\b|localhost\b|test\.local\b|users\.noreply\.github\.com\b)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi },
  { id: 'PERSONAL_CONTACT_LEAK', regex: /(?:手机号|微信号|WeChat)\s*[:：=]\s*(?!example|placeholder|xxx|000)[A-Za-z0-9_-]{5,}/gi },
  { id: 'SECRET_OPENAI_STYLE', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'SECRET_M2A_STYLE', regex: /\bm2a_[A-Za-z0-9_-]{12,}\b/g },
  { id: 'SECRET_GOOGLE_API_KEY', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'SECRET_GITHUB_TOKEN', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { id: 'SECRET_AWS_KEY', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'SECRET_PRIVATE_KEY', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deriveDynamicRules(cwd) {
  const rules = [];
  const seen = new Set();
  const isCloudCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  const parts = path.resolve(cwd).split(path.sep).filter((p) => p && !/^[A-Za-z]:$/.test(p));
  const currentDirName = (parts[parts.length - 1] ?? '').toLowerCase();
  const ghRepoName = ((process.env.GITHUB_REPOSITORY ?? '').split('/').pop() ?? '').toLowerCase();
  const addToken = (id, raw, minLen) => {
    const token = (raw ?? '').trim();
    const lower = token.toLowerCase();
    if (token.length < minLen || GENERIC_TOKENS.has(lower) || seen.has(lower)) {
      return;
    }
    seen.add(lower);
    rules.push({
      id,
      regex: new RegExp(`(?:^|[\\s"'\`(=\\\\/:%])${escapeRegex(token)}(?=[\\s"'\`\\\\/:%,.;)]|$)`, 'gi'),
    });
  };
  try {
    addToken('DYNAMIC_OS_USER', os.userInfo().username, 3);
  } catch {
    addToken('DYNAMIC_OS_USER', process.env.USER ?? process.env.USERNAME ?? '', 3);
  }
  const host = os.hostname();
  if (!(isCloudCi && CLOUD_CI_HOSTNAME_REGEX.test(host))) {
    addToken('DYNAMIC_HOSTNAME', host, 4);
  }
  for (const part of parts.slice(0, -1)) {
    const lower = part.toLowerCase();
    if (lower !== currentDirName && lower !== ghRepoName) {
      addToken('DYNAMIC_PARENT_DIR', part, 3);
    }
  }
  return rules;
}

function parseCliArgs(argv) {
  const opts = { targetDir: process.cwd(), releaseMode: false, releaseKind: 'deploy', targetPlatform: '' };
  for (const arg of argv) {
    if (arg === '--release') {
      opts.releaseMode = true;
    } else if (arg.startsWith('--release-mode=')) {
      opts.releaseMode = true;
      opts.releaseKind = arg.slice('--release-mode='.length).trim();
    } else if (arg.startsWith('--target-platform=')) {
      opts.targetPlatform = arg.slice('--target-platform='.length).trim().toLowerCase();
    } else if (!arg.startsWith('-')) {
      opts.targetDir = path.resolve(arg);
    }
  }
  return opts;
}

function isUnusedPlatformBinary(name, targetPlatform) {
  if (!targetPlatform) {
    return false;
  }
  const lower = name.toLowerCase();
  const isNative = lower.endsWith('.exe') || lower.endsWith('.dll') || lower.endsWith('.dylib') || lower.endsWith('.node') || lower.endsWith('.so');
  if (!isNative) {
    return false;
  }
  if (targetPlatform.startsWith('linux')) {
    return lower.endsWith('.exe') || lower.endsWith('.dll') || lower.endsWith('.dylib') || /(?:win32|windows|darwin|macos)/.test(lower);
  }
  if (targetPlatform.startsWith('win')) {
    return lower.endsWith('.dylib') || lower.endsWith('.so') || /(?:darwin|macos|linux)/.test(lower);
  }
  return false;
}

function isForbiddenReleaseEntry(entryName, isRootLevel, releaseKind, targetPlatform) {
  const isForbiddenEnv = entryName.startsWith('.env') && entryName !== '.env.example';
  const isForbiddenSecret = entryName === '.secret' || entryName.startsWith('.secret.');
  const isRootHtml = isRootLevel && entryName.endsWith('.html');
  const isBadExt = FORBIDDEN_RELEASE_EXTS.some((ext) => entryName.endsWith(ext));
  const isDeployOnlyForbidden =
    releaseKind === 'deploy' &&
    (FORBIDDEN_DEPLOY_ONLY.has(entryName) ||
      entryName.endsWith('.md') ||
      entryName.endsWith('.test.ts') ||
      entryName.endsWith('.test.tsx') ||
      entryName.endsWith('.spec.ts'));
  return (
    FORBIDDEN_RELEASE_COMMON.has(entryName) ||
    isForbiddenEnv ||
    isForbiddenSecret ||
    isRootHtml ||
    isBadExt ||
    isDeployOnlyForbidden ||
    isUnusedPlatformBinary(entryName, targetPlatform)
  );
}

function isInsideOutputDir(relPath) {
  const parts = relPath.split(path.sep);
  return parts.includes('dist') || parts.includes('build') || parts.includes('dist-release') || parts.includes('releases');
}

function isSkippedDevFile(relPath, baseName, releaseMode) {
  if (baseName === 'pnpm-lock.yaml' || baseName === 'SHA256SUMS.txt') {
    return true;
  }
  if (releaseMode) {
    return false;
  }
  const isRootLevel = !relPath.includes(path.sep);
  return isRootLevel && (baseName.endsWith('.html') || baseName === '.env' || baseName === '.secret');
}

function scanTextFile(filePath, relPath, rules, violations) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    for (const rule of rules) {
      rule.regex.lastIndex = 0;
      let match = rule.regex.exec(line);
      while (match !== null) {
        if (!SAFE_PLACEHOLDER_TOKEN.test(match[0])) {
          violations.push({ file: relPath, line: i + 1, rule: rule.id, detail: match[0].trim().slice(0, 48) });
        }
        match = rule.regex.exec(line);
      }
    }
  }
}

function walkDirectory(rootDir, currentDir, opts, rules, state) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath);
    const isRootLevel = !relPath.includes(path.sep);
    if (opts.releaseMode && isForbiddenReleaseEntry(entry.name, isRootLevel, opts.releaseKind, opts.targetPlatform)) {
      state.violations.push({ file: relPath, line: 0, rule: 'FORBIDDEN_RELEASE_ARTIFACT', detail: entry.name });
      continue;
    }
    if (entry.isDirectory()) {
      const skipInDev = !opts.releaseMode && (SKIP_DIRS.has(entry.name) || entry.name === 'releases' || entry.name === 'dist-release' || entry.name === 'data');
      if (!skipInDev) {
        walkDirectory(rootDir, fullPath, opts, rules, state);
      }
      continue;
    }
    if (isSkippedDevFile(relPath, entry.name, opts.releaseMode)) {
      continue;
    }
    if (entry.name.endsWith('.map') && (opts.releaseMode || isInsideOutputDir(relPath))) {
      state.violations.push({ file: relPath, line: 0, rule: 'SOURCEMAP_LEAK', detail: entry.name });
      continue;
    }
    if (!BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      state.scannedFiles += 1;
      scanTextFile(fullPath, relPath, rules, state.violations);
    }
  }
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.targetDir)) {
    console.error(`[privacy-scan] Target path does not exist: ${opts.targetDir}`);
    process.exit(1);
  }
  const rules = [...STATIC_CONTENT_RULES, ...deriveDynamicRules(process.cwd())];
  const state = { scannedFiles: 0, violations: [] };
  walkDirectory(opts.targetDir, opts.targetDir, opts, rules, state);
  if (state.violations.length > 0) {
    console.error(`[privacy-scan] FAILED with ${state.violations.length} violation(s) across ${state.scannedFiles} file(s):`);
    for (const v of state.violations) {
      console.error(`  - ${v.line > 0 ? `${v.file}:${v.line}` : v.file} [${v.rule}] ${v.detail}`);
    }
    process.exit(1);
  }
  const label = opts.releaseMode ? `release:${opts.releaseKind}` : 'repository';
  console.log(`[privacy-scan] PASSED (${label} mode, ${state.scannedFiles} files scanned, 0 violations).`);
}

main();
