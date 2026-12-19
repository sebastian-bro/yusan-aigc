// Versioned dual-package Release builder strictly derived from package.json (zero MD in deploy.zip).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  assertPublishGitCleanAndOnMain,
  assertVersionStrictlyGreaterThanLatestTag,
  createZipArchive,
  parseSemver,
  scrubEmbeddedPathsInTree,
  stripUnusedPlatformBinaries,
} from './release-sanitize.mjs';

const COMMON_EXCLUDED_DIRS = new Set([
  '.git', '.agents', '.agent', 'node_modules', 'releases', 'dist-release', 'release',
  'data', 'backups', 'logs', 'coverage', '.turbo',
  '_dev', 'docs', 'runtime', 'vendor', 'venv', 'target',
]);

const DEPLOY_EXCLUDED_DIRS = new Set([...COMMON_EXCLUDED_DIRS, 'tests']);
const SOURCE_EXCLUDED_DIRS = new Set([...COMMON_EXCLUDED_DIRS, 'dist', 'build', '.next']);

const DEPLOY_ROOT_FILES = [
  'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'turbo.json',
  'tsconfig.base.json', '.npmrc', '.env.example',
  'scripts/privacy-scan.mjs', 'scripts/dev-zero.mjs', 'scripts/start-prod.mjs', 'scripts/port-lock.mjs', 'scripts/ops-purge.mjs',
];

const SOURCE_ROOT_FILES = [
  'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'turbo.json',
  'tsconfig.base.json', 'eslint.config.mjs', 'vitest.config.ts', '.npmrc',
  '.env.example', '.gitignore', 'README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'ARCHITECTURE.md',
];

function parseCliArgs(argv) {
  const opts = {
    targetPlatform: 'linux-x64',
    dryRun: false,
    skipGates: false,
    publish: false,
    keepStaging: false,
    outDir: path.resolve(process.cwd(), 'releases'),
  };
  for (const arg of argv) {
    if (arg.startsWith('--version=')) {
      throw new Error('[release] --version override is forbidden. Run `pnpm version:bump` to update package.json.');
    } else if (arg.startsWith('--target-platform=')) {
      opts.targetPlatform = arg.slice('--target-platform='.length).trim();
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--skip-gates') {
      opts.skipGates = true;
    } else if (arg === '--publish') {
      opts.publish = true;
    } else if (arg === '--keep-staging') {
      opts.keepStaging = true;
    } else if (arg.startsWith('--out-dir=')) {
      opts.outDir = path.resolve(arg.slice('--out-dir='.length).trim());
    }
  }
  return opts;
}

function resolveCanonicalVersion(rootDir, pkg) {
  const version = String(pkg.version ?? '').trim();
  if (!parseSemver(version)) {
    throw new Error(`[release] Root package.json version "${version}" must follow strict SemVer X.Y.Z.`);
  }
  const versionTsPath = path.join(rootDir, 'packages/shared/src/version.ts');
  if (fs.existsSync(versionTsPath)) {
    const text = fs.readFileSync(versionTsPath, 'utf8');
    if (!text.includes(`'${version}'`) && !text.includes(`"${version}"`)) {
      throw new Error(`[release] packages/shared/src/version.ts APP_VERSION does not match package.json (${version}).`);
    }
  }
  return version;
}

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

function runGates(rootDir) {
  const runner = resolvePnpmRunner();
  const commands = [
    ['--filter', '@yusan/api', 'prisma:generate'],
    ['typecheck'],
    ['lint'],
    ['boundary:check'],
    ['privacy-scan'],
    ['test'],
    ['boundary:test'],
    ['build'],
  ];
  for (const args of commands) {
    console.log(`[release] Running gate: pnpm ${args.join(' ')}`);
    execFileSync(runner.cmd, [...runner.prefix, ...args], {
      cwd: rootDir,
      stdio: 'inherit',
      shell: runner.shell,
    });
  }
}

function shouldSkipFile(name, kind) {
  if (name === 'AGENTS.md' || name === 'CLAUDE.md' || name === 'GEMINI.md' || name === '.DS_Store' || name === 'Thumbs.db') {
    return true;
  }
  if ((name.startsWith('.env') && name !== '.env.example') || name === '.secret' || name.startsWith('.secret.') || name === 'port.lock' || name === 'ports.json') {
    return true;
  }
  if (name.endsWith('.audit.md') || name.endsWith('.plan.md') || name.endsWith('.map') || name.endsWith('.log') || name.endsWith('.zip') || name.endsWith('.tar.gz') || name.endsWith('.tgz') || name.endsWith('.db') || name.endsWith('.db-wal') || name.endsWith('.db-shm') || name.endsWith('.db-journal') || name.endsWith('.sqlite') || name.endsWith('.sqlite3')) {
    return true;
  }
  if (kind === 'deploy') {
    return (
      name.endsWith('.md') ||
      name === 'vitest.config.ts' ||
      name.endsWith('.test.ts') ||
      name.endsWith('.test.tsx') ||
      name.endsWith('.spec.ts')
    );
  }
  return false;
}

function copyTreeFiltered(srcDir, destDir, excludedDirs, kind, counter) {
  if (!fs.existsSync(srcDir)) {
    return;
  }
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      if (!excludedDirs.has(entry.name)) {
        copyTreeFiltered(srcPath, destPath, excludedDirs, kind, counter);
      }
      continue;
    }
    if (!shouldSkipFile(entry.name, kind)) {
      fs.copyFileSync(srcPath, destPath);
      counter.files += 1;
    }
  }
}

function copySelectedFiles(rootDir, stagingDir, relFiles, counter) {
  for (const rel of relFiles) {
    const src = path.join(rootDir, rel);
    if (fs.existsSync(src)) {
      const dst = path.join(stagingDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      counter.files += 1;
    }
  }
}

function stageDeployTree(rootDir, stagingDir, version, targetPlatform, pkg) {
  const counter = { files: 0 };
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  copySelectedFiles(rootDir, stagingDir, DEPLOY_ROOT_FILES, counter);
  for (const dir of ['deploy', 'packages', 'apps']) {
    copyTreeFiltered(path.join(rootDir, dir), path.join(stagingDir, dir), DEPLOY_EXCLUDED_DIRS, 'deploy', counter);
  }
  const scrubbed = scrubEmbeddedPathsInTree(stagingDir, rootDir);
  const strippedBins = stripUnusedPlatformBinaries(stagingDir, targetPlatform);
  const manifest = {
    name: 'yusan-ai',
    version,
    kind: 'deploy',
    targetPlatform,
    builtAt: new Date().toISOString(),
    fileCount: counter.files + 1 - strippedBins,
    scrubbedFiles: scrubbed,
    engines: pkg.engines ?? {},
  };
  fs.writeFileSync(path.join(stagingDir, 'RELEASE_MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function stageSourceTree(rootDir, stagingDir) {
  const counter = { files: 0 };
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  copySelectedFiles(rootDir, stagingDir, SOURCE_ROOT_FILES, counter);
  for (const dir of ['.github', 'deploy', 'scripts', 'tests', 'packages', 'apps']) {
    copyTreeFiltered(path.join(rootDir, dir), path.join(stagingDir, dir), SOURCE_EXCLUDED_DIRS, 'source', counter);
  }
  return counter.files;
}

function runPrivacyHardGate(rootDir, stagingDir, kind, targetPlatform) {
  const args = [path.join(rootDir, 'scripts/privacy-scan.mjs'), `--release-mode=${kind}`, stagingDir];
  if (kind === 'deploy' && targetPlatform) {
    args.push(`--target-platform=${targetPlatform}`);
  }
  execFileSync(process.execPath, args, { stdio: 'inherit' });
}

function publishRelease(rootDir, tag, deployZip, shaSumsPath) {
  assertPublishGitCleanAndOnMain(rootDir, tag);
  execFileSync(
    'gh',
    [
      'release', 'create', tag, deployZip, shaSumsPath,
      '--target', 'main',
      '--title', `yusan-ai ${tag}`,
      '--notes', `Precompiled deployment bundle and SHA256SUMS for yusan-ai ${tag}.`,
    ],
    { cwd: rootDir, stdio: 'inherit' },
  );
}

function main() {
  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const opts = parseCliArgs(process.argv.slice(2));
  const version = resolveCanonicalVersion(rootDir, pkg);
  if (opts.skipGates && !opts.dryRun) {
    throw new Error('[release] --skip-gates is only permitted together with --dry-run.');
  }
  if (!opts.dryRun || opts.publish) {
    assertVersionStrictlyGreaterThanLatestTag(rootDir, version);
  }
  if (!opts.skipGates) {
    runGates(rootDir);
  }
  const tag = `v${version}`;
  const versionOutDir = path.join(opts.outDir, tag);
  fs.mkdirSync(versionOutDir, { recursive: true });
  const deployStaging = path.join(versionOutDir, '.staging-deploy');
  const sourceStaging = path.join(versionOutDir, '.staging-source');
  stageDeployTree(rootDir, deployStaging, version, opts.targetPlatform, pkg);
  stageSourceTree(rootDir, sourceStaging);
  runPrivacyHardGate(rootDir, deployStaging, 'deploy', opts.targetPlatform);
  runPrivacyHardGate(rootDir, sourceStaging, 'source', '');
  const deployName = `yusan-ai-${tag}-deploy.zip`;
  const sourceName = `yusan-ai-${tag}-source.zip`;
  const deployZip = path.join(versionOutDir, deployName);
  const sourceZip = path.join(versionOutDir, sourceName);
  const shaSumsPath = path.join(versionOutDir, 'SHA256SUMS.txt');
  createZipArchive(deployStaging, deployZip);
  createZipArchive(sourceStaging, sourceZip);
  const deployHash = crypto.createHash('sha256').update(fs.readFileSync(deployZip)).digest('hex');
  fs.writeFileSync(shaSumsPath, `${deployHash}  ${deployName}\n`);
  if (!opts.keepStaging) {
    fs.rmSync(deployStaging, { recursive: true, force: true });
    fs.rmSync(sourceStaging, { recursive: true, force: true });
  }
  console.log(`[release] Deploy package: ${deployZip} (${deployHash.slice(0, 12)}...)`);
  console.log(`[release] Source archive: ${sourceZip}`);
  if (opts.publish && !opts.dryRun) {
    publishRelease(rootDir, tag, deployZip, shaSumsPath);
  }
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
