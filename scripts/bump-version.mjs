// SemVer version bumper synchronizing root/workspace packages, shared version, README, and CHANGELOG.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  assertVersionStrictlyGreaterThanLatestTag,
  compareSemver,
  parseSemver,
} from './release-sanitize.mjs';

const PACKAGE_JSON_PATHS = [
  'package.json',
  'packages/shared/package.json',
  'packages/ai-hub/package.json',
  'apps/api/package.json',
  'apps/worker/package.json',
  'apps/web/package.json',
];

function parseCliArgs(argv) {
  const opts = { target: '', bumpSchema: false, note: '', rootDir: process.cwd(), dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--bump-schema') {
      opts.bumpSchema = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--note' && argv[i + 1]) {
      opts.note = String(argv[i + 1]).trim();
      i += 1;
    } else if (arg.startsWith('--note=')) {
      opts.note = arg.slice('--note='.length).trim();
    } else if (arg.startsWith('--root=')) {
      opts.rootDir = path.resolve(arg.slice('--root='.length).trim());
    } else if (!arg.startsWith('-') && !opts.target) {
      opts.target = arg.trim();
    }
  }
  return opts;
}

function computeNextVersion(currentStr, target) {
  const cur = parseSemver(currentStr);
  if (!cur) {
    throw new Error(`[version:bump] Invalid current package.json version: ${currentStr}`);
  }
  if (target === 'patch') {
    return `${cur.major}.${cur.minor}.${cur.patch + 1}`;
  }
  if (target === 'minor') {
    return `${cur.major}.${cur.minor + 1}.0`;
  }
  if (target === 'major') {
    return `${cur.major + 1}.0.0`;
  }
  if (!parseSemver(target)) {
    throw new Error(`[version:bump] Target must be patch|minor|major|X.Y.Z, got: ${target || '(empty)'}`);
  }
  return target;
}

function updatePackageJsonFiles(rootDir, nextVersion, dryRun) {
  const updated = [];
  for (const rel of PACKAGE_JSON_PATHS) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      continue;
    }
    const raw = fs.readFileSync(full, 'utf8');
    const parsed = JSON.parse(raw);
    parsed.version = nextVersion;
    if (!dryRun) {
      fs.writeFileSync(full, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
    }
    updated.push(rel);
  }
  return updated;
}

function updateSharedVersionTs(rootDir, nextVersion, bumpSchema, dryRun) {
  const rel = 'packages/shared/src/version.ts';
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    return null;
  }
  const raw = fs.readFileSync(full, 'utf8');
  const schemaMatch = raw.match(/DB_SCHEMA_VERSION\s*=\s*(\d+)/);
  const currentSchema = schemaMatch ? Number(schemaMatch[1]) : 1;
  const nextSchema = bumpSchema ? currentSchema + 1 : currentSchema;
  const nextContent = [
    '// Single source of truth for platform semantic version and database schema version.',
    `export const APP_VERSION = '${nextVersion}';`,
    `export const DB_SCHEMA_VERSION = ${nextSchema};`,
    '',
  ].join('\n');
  if (!dryRun) {
    fs.writeFileSync(full, nextContent, 'utf8');
  }
  return { rel, currentSchema, nextSchema };
}

function updateReadmeHeading(rootDir, currentVersion, nextVersion, dryRun) {
  const full = path.join(rootDir, 'README.md');
  if (!fs.existsSync(full)) {
    return false;
  }
  const raw = fs.readFileSync(full, 'utf8');
  const lines = raw.split(/\r?\n/);
  const h1 = lines[0] ?? '';
  const replaced = h1.includes(`v${currentVersion}`)
    ? h1.replace(`v${currentVersion}`, `v${nextVersion}`)
    : h1.replace(/v\d+\.\d+\.\d+/, `v${nextVersion}`);
  if (replaced !== h1) {
    lines[0] = replaced;
    if (!dryRun) {
      fs.writeFileSync(full, lines.join('\n'), 'utf8');
    }
    return true;
  }
  return false;
}

function prependChangelogEntry(rootDir, nextVersion, note, bumpSchema, nextSchema, dryRun) {
  const full = path.join(rootDir, 'CHANGELOG.md');
  if (!fs.existsSync(full)) {
    return false;
  }
  const raw = fs.readFileSync(full, 'utf8');
  if (raw.includes(`## [${nextVersion}]`)) {
    throw new Error(`[version:bump] CHANGELOG.md already contains entry for ${nextVersion}.`);
  }
  const date = new Date().toISOString().slice(0, 10);
  const bullet = note || `Release ${nextVersion} updates.`;
  const schemaLine = bumpSchema ? `\n- Incremented \`DB_SCHEMA_VERSION\` to \`${nextSchema}\` for additive schema migration.` : '';
  const entry = `## [${nextVersion}] - ${date}\n\n### Changed\n\n- ${bullet}${schemaLine}\n\n`;
  const idx = raw.indexOf('## [');
  const nextRaw = idx >= 0 ? `${raw.slice(0, idx)}${entry}${raw.slice(idx)}` : `${raw.trimEnd()}\n\n${entry}`;
  if (!dryRun) {
    fs.writeFileSync(full, nextRaw, 'utf8');
  }
  return true;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const rootPkgPath = path.join(opts.rootDir, 'package.json');
  const currentVersion = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8')).version;
  const nextVersion = computeNextVersion(currentVersion, opts.target);
  if (compareSemver(nextVersion, currentVersion) <= 0) {
    throw new Error(`[version:bump] Target ${nextVersion} must be strictly greater than current ${currentVersion}.`);
  }
  assertVersionStrictlyGreaterThanLatestTag(opts.rootDir, nextVersion);
  const pkgs = updatePackageJsonFiles(opts.rootDir, nextVersion, opts.dryRun);
  const versionInfo = updateSharedVersionTs(opts.rootDir, nextVersion, opts.bumpSchema, opts.dryRun);
  updateReadmeHeading(opts.rootDir, currentVersion, nextVersion, opts.dryRun);
  prependChangelogEntry(
    opts.rootDir,
    nextVersion,
    opts.note,
    opts.bumpSchema,
    versionInfo?.nextSchema ?? 1,
    opts.dryRun,
  );
  const modeLabel = opts.dryRun ? 'dry-run' : 'updated';
  console.log(
    `[version:bump] ${modeLabel}: ${currentVersion} -> ${nextVersion} (${pkgs.length} package.json files, DB_SCHEMA_VERSION=${versionInfo?.nextSchema ?? 1}).`,
  );
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
