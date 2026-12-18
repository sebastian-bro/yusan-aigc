// SemVer tag guards, path scrubbing to /app, binary stripping, Git publish guard, and zip helpers.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const SCRUB_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.css', '.json', '.html', '.txt']);
const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)$/;

export function parseSemver(version) {
  const match = String(version ?? '').trim().match(SEMVER_REGEX);
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`[semver] Invalid SemVer comparison: "${a}" vs "${b}"`);
  }
  if (pa.major !== pb.major) {
    return pa.major - pb.major;
  }
  if (pa.minor !== pb.minor) {
    return pa.minor - pb.minor;
  }
  return pa.patch - pb.patch;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildVariantsForPath(rawPath) {
  const normalized = path.resolve(rawPath);
  const forward = normalized.replace(/\\/g, '/');
  const singleBack = forward.replace(/\//g, '\\');
  const doubleBack = forward.replace(/\//g, '\\\\');
  const quadBack = forward.replace(/\//g, '\\\\\\\\');
  const urlBack = encodeURIComponent(singleBack);
  const urlForward = encodeURIComponent(forward);
  const urlBackKeepColon = singleBack.replace(/\\/g, '%5C');
  const urlForwardKeepColon = forward.replace(/\//g, '%2F');
  return [quadBack, doubleBack, singleBack, forward, urlBack, urlForward, urlBackKeepColon, urlForwardKeepColon]
    .filter((v) => v.length >= 6);
}

export function buildPathScrubRegexes(repoRoot) {
  const targets = [path.resolve(repoRoot), path.dirname(path.resolve(repoRoot))];
  const seen = new Set();
  const variants = [];
  for (const target of targets) {
    for (const v of buildVariantsForPath(target)) {
      const key = v.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        variants.push(v);
      }
    }
  }
  variants.sort((a, b) => b.length - a.length);
  return variants.map((v) => new RegExp(escapeRegex(v), 'gi'));
}

export function scrubEmbeddedPathsInTree(rootDir, repoRoot) {
  const regexes = buildPathScrubRegexes(repoRoot);
  let scrubbedFiles = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!SCRUB_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }
      const original = fs.readFileSync(full, 'utf8');
      let updated = original;
      for (const regex of regexes) {
        updated = updated.replace(regex, '/app');
      }
      if (updated !== original) {
        fs.writeFileSync(full, updated, 'utf8');
        scrubbedFiles += 1;
      }
    }
  };
  walk(rootDir);
  return scrubbedFiles;
}

function isDisallowedNativeBinary(name, targetPlatform) {
  const lower = name.toLowerCase();
  const isNative =
    lower.endsWith('.exe') ||
    lower.endsWith('.dll') ||
    lower.endsWith('.dylib') ||
    lower.endsWith('.node') ||
    lower.endsWith('.so');
  if (!isNative) {
    return false;
  }
  const plat = targetPlatform.toLowerCase();
  if (plat.startsWith('linux')) {
    const wrongOs =
      lower.endsWith('.exe') ||
      lower.endsWith('.dll') ||
      lower.endsWith('.dylib') ||
      /(?:win32|windows|darwin|macos)/.test(lower);
    const wrongArch = plat.includes('x64') && /(?:arm64|aarch64)/.test(lower);
    return wrongOs || wrongArch;
  }
  if (plat.startsWith('win')) {
    return lower.endsWith('.dylib') || lower.endsWith('.so') || /(?:darwin|macos|linux)/.test(lower);
  }
  return false;
}

export function stripUnusedPlatformBinaries(rootDir, targetPlatform) {
  let removed = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (isDisallowedNativeBinary(entry.name, targetPlatform)) {
        fs.rmSync(full, { force: true });
        removed += 1;
      }
    }
  };
  walk(rootDir);
  return removed;
}

export function createZipArchive(sourceDir, outZipPath) {
  fs.rmSync(outZipPath, { force: true });
  if (process.platform === 'win32') {
    execFileSync('tar', ['-a', '-cf', outZipPath, '-C', sourceDir, '.'], { stdio: 'inherit' });
    return;
  }
  try {
    execFileSync('zip', ['-qr', outZipPath, '.'], { cwd: sourceDir, stdio: 'inherit' });
  } catch {
    execFileSync('tar', ['-a', '-cf', outZipPath, '-C', sourceDir, '.'], { stdio: 'inherit' });
  }
}

function runGitTrim(rootDir, args) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export function getLatestGitSemverTag(rootDir) {
  if (!fs.existsSync(path.join(rootDir, '.git'))) {
    return null;
  }
  try {
    const raw = runGitTrim(rootDir, ['tag', '--list', 'v*']);
    const versions = raw
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/^v/, ''))
      .filter((v) => parseSemver(v) !== null);
    if (versions.length === 0) {
      return null;
    }
    versions.sort(compareSemver);
    return versions[versions.length - 1] ?? null;
  } catch {
    return null;
  }
}

export function assertVersionStrictlyGreaterThanLatestTag(rootDir, version) {
  if (!parseSemver(version)) {
    throw new Error(`[release] Version "${version}" must follow strict SemVer X.Y.Z.`);
  }
  const latest = getLatestGitSemverTag(rootDir);
  if (latest && compareSemver(version, latest) <= 0) {
    throw new Error(
      `[release] Version ${version} must be strictly greater than highest Git tag v${latest} (no downgrade or tag overwrite).`,
    );
  }
}

export function assertPublishGitCleanAndOnMain(rootDir, tag) {
  const status = runGitTrim(rootDir, ['status', '--porcelain']);
  if (status.length > 0) {
    throw new Error('[release] Refusing --publish on dirty Git working tree. Commit or stash changes first.');
  }
  const branch = runGitTrim(rootDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch !== 'main') {
    throw new Error(`[release] Refusing --publish from branch "${branch}". Switch to "main" first.`);
  }
  const headSha = runGitTrim(rootDir, ['rev-parse', 'HEAD']);
  try {
    const originSha = runGitTrim(rootDir, ['rev-parse', '--verify', 'refs/remotes/origin/main']);
    if (originSha !== headSha) {
      throw new Error('[release] Local main HEAD does not match origin/main. Push or pull main before publishing.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('[release]')) {
      throw err;
    }
  }
  try {
    const tagSha = runGitTrim(rootDir, ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`]);
    if (tagSha !== headSha) {
      throw new Error(`[release] Existing tag ${tag} does not point to current main HEAD.`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('[release]')) {
      throw err;
    }
  }
}
