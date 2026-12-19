// Regression tests for privacy scan, 4-MD whitelist, SemVer bump, zero-config, and dual-zip release.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, DB_SCHEMA_VERSION } from '../packages/shared/src/version.js';

const REPO_ROOT = process.cwd();

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNode(scriptRel: string, args: string[], cwd = REPO_ROOT, extraEnv: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [path.join(REPO_ROOT, scriptRel), ...args], {
    cwd,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
  });
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=TestBot', '-c', 'user.email=bot@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('CI-safe dynamic zero-literal privacy scanner', () => {
  it('passes current repository and handles GitHub Actions same-name runner workdir cleanly', () => {
    const repoRes = runNode('scripts/privacy-scan.mjs', []);
    expect(repoRes.status, repoRes.stderr).toBe(0);
    expect(repoRes.stdout).toContain('PASSED');

    const tmp = makeTempDir('ys-ci-');
    try {
      const workdir = path.join(tmp, 'runner', 'work', 'customvidapp', 'customvidapp');
      fs.mkdirSync(workdir, { recursive: true });
      fs.writeFileSync(path.join(workdir, 'index.ts'), `// Sample module.\nexport const appSlug = 'customvidapp';\n`);
      const ciRes = runNode('scripts/privacy-scan.mjs', [workdir], workdir, {
        CI: 'true',
        GITHUB_ACTIONS: 'true',
        GITHUB_REPOSITORY: 'org/customvidapp',
      });
      expect(ciRes.status, ciRes.stderr).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('catches runtime OS user/host, URL-encoded paths, contacts, secrets, MD in deploy, and artifacts', () => {
    const tmp = makeTempDir('ys-priv-');
    try {
      fs.mkdirSync(path.join(tmp, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'AGENTS.md'), 'internal');
      fs.writeFileSync(path.join(tmp, 'CLAUDE.md'), 'internal');
      fs.writeFileSync(path.join(tmp, 'README.md'), '# deploy must forbid md\n');
      fs.writeFileSync(path.join(tmp, '.env'), 'JWT_SECRET=demo');
      fs.writeFileSync(path.join(tmp, '.secret'), 'masterkey');
      fs.writeFileSync(path.join(tmp, 'native-win32.exe'), 'bin');
      fs.writeFileSync(path.join(tmp, 'dist', 'app.js.map'), '{}');
      const syntheticKey = ['sk', 'proj', 'A'.repeat(24)].join('-');
      const urlWinPath = ['C%3A', 'Users', 'alice', 'repo'].join('%5C') + '%5C';
      const urlUnixPath = ['', 'Users', 'alice', 'repo'].join('%2F');
      const badEmail = ['devperson', 'privatecorp.io'].join('@');
      const badWechat = ['WeChat', 'alice_dev99'].join(': ');
      const runtimeUser = os.userInfo().username;
      const runtimeHost = os.hostname();
      fs.writeFileSync(
        path.join(tmp, 'leak.ts'),
        `export const x = ['${urlWinPath}', '${urlUnixPath}', '${badEmail}', '${badWechat}', '${syntheticKey}', '${runtimeUser}', '${runtimeHost}'];\n`,
      );

      const res = runNode('scripts/privacy-scan.mjs', ['--release-mode=deploy', '--target-platform=linux-x64', tmp]);
      expect(res.status).toBe(1);
      for (const code of ['FORBIDDEN_RELEASE_ARTIFACT', 'SOURCEMAP_LEAK', 'ABS_PATH_URL_ENCODED', 'PERSONAL_EMAIL', 'PERSONAL_CONTACT_LEAK', 'SECRET_OPENAI_STYLE']) {
        expect(res.stderr).toContain(code);
      }
      expect(res.stderr).toContain('README.md');
      const genericUsers = new Set(['runner', 'root', 'user', 'ubuntu', 'node', 'system']);
      const isCloudHost = /^(?:fv-az|runnervm|pkrvm|github-|actions-)/i.test(runtimeHost);
      if (runtimeUser.length >= 3 && !genericUsers.has(runtimeUser.toLowerCase())) {
        expect(res.stderr).toContain('DYNAMIC_OS_USER');
      }
      if (runtimeHost.length >= 4 && !isCloudHost) {
        expect(res.stderr).toContain('DYNAMIC_HOSTNAME');
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('governance, 4-MD whitelist, directive comments, Ad-Law, HTML, and /api/health checks', () => {
  it('passes full repository governance checks and verifies version + schema v2 parity', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    expect(APP_VERSION).toBe(rootPkg.version);
    expect(DB_SCHEMA_VERSION).toBe(2);
    const sharedPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'packages/shared/package.json'), 'utf8'));
    expect(rootPkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(sharedPkg.version).toBe(rootPkg.version);

    const res = runNode('scripts/boundary-check.mjs', []);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain('PASSED');
  });

  it('enforces 4-MD whitelist, directive headers, permanent-promise Ad-Law, HTML, and /api/health rules', () => {
    const tmp = makeTempDir('ys-bound-');
    try {
      const uiDir = path.join(tmp, 'apps', 'web', 'src', 'components');
      const apiRouteDir = path.join(tmp, 'apps', 'api', 'src', 'routes');
      const deployDir = path.join(tmp, 'deploy');
      fs.mkdirSync(uiDir, { recursive: true });
      fs.mkdirSync(apiRouteDir, { recursive: true });
      fs.mkdirSync(deployDir, { recursive: true });
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ version: '0.1.0' }));
      fs.writeFileSync(path.join(tmp, 'apps', 'web', 'package.json'), JSON.stringify({ version: '9.9.9' }));
      fs.writeFileSync(path.join(tmp, 'apps', 'web', 'index.html'), '<html><!-- note --><head></head></html>');
      fs.writeFileSync(path.join(tmp, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: { sourceMap: true } }));
      fs.writeFileSync(path.join(tmp, 'CONTRIBUTING.md'), '# ok\n');
      fs.writeFileSync(path.join(tmp, 'README.md'), '# missing version and links\n');
      fs.writeFileSync(path.join(tmp, 'CHANGELOG.md'), '# Changelog\n');
      fs.writeFileSync(path.join(deployDir, 'README.md'), '# forbidden sub-md\n');
      fs.writeFileSync(path.join(tmp, '.gitignore'), '.env\n');
      fs.writeFileSync(path.join(uiDir, 'ValidClient.tsx'), `'use client';\n// Valid header.\nexport function ValidClient() { return 'ok'; }\n`);
      const anyType = 'a' + 'ny';
      const todoWord = 'TO' + 'DO';
      const permAdCopy = '\u6c38\u4e45' + '\u514d\u8d39';
      fs.writeFileSync(path.join(uiDir, 'BadCard.tsx'), `// ${todoWord} bad\nexport function Demo(x: ${anyType}) {\n  return '${permAdCopy} #ff00aa ' + String(x);\n}\n`);
      const staleProbe = '/' + 'health' + 'z';
      fs.writeFileSync(path.join(apiRouteDir, 'health.routes.ts'), `// Health probe route.\nexport const probePath = '${staleProbe}';\n`);
      fs.writeFileSync(path.join(deployDir, 'upgrade.sh'), '#!/usr/bin/env bash\n# Bad.\ndocker compose down -v\nprisma migrate reset\n');

      const res = runNode('scripts/boundary-check.mjs', [`--root=${tmp}`]);
      expect(res.status).toBe(1);
      expect(res.stderr).not.toContain('ValidClient.tsx');
      for (const code of ['MD_WHITELIST_VIOLATION', 'NO_TODO_COMMENT', 'NO_EXPLICIT_ANY', 'NO_HARDCODED_HEX', 'NO_PROHIBITED_AD_COPY', 'HTML_NO_COMMENT', 'HEALTH_ENDPOINT_STANDARD', 'VERSION_MISMATCH', 'DESTRUCTIVE_DOWN_V', 'GITIGNORE_MISSING_RULE']) {
        expect(res.stderr).toContain(code);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('SemVer version:bump and Git tag monotonicity guards', () => {
  it('blocks downgrades/existing tags and atomically bumps packages, version.ts, README, and CHANGELOG', async () => {
    const sanitizeMod = (await import('../scripts/release-sanitize.mjs')) as {
      assertVersionStrictlyGreaterThanLatestTag: (rootDir: string, version: string) => void;
    };
    const tmp = makeTempDir('ys-ver-');
    try {
      fs.mkdirSync(path.join(tmp, 'packages', 'shared', 'src'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'demo', version: '0.1.0' }, null, 2));
      fs.writeFileSync(path.join(tmp, 'packages', 'shared', 'package.json'), JSON.stringify({ name: '@demo/shared', version: '0.1.0' }, null, 2));
      fs.writeFileSync(path.join(tmp, 'packages', 'shared', 'src', 'version.ts'), `// Version.\nexport const APP_VERSION = '0.1.0';\nexport const DB_SCHEMA_VERSION = 1;\n`);
      fs.writeFileSync(path.join(tmp, 'README.md'), '# Demo Platform v0.1.0\n\n[CONTRIBUTING.md](./CONTRIBUTING.md) [ARCHITECTURE.md](./ARCHITECTURE.md) [CHANGELOG.md](./CHANGELOG.md)\n');
      fs.writeFileSync(path.join(tmp, 'CHANGELOG.md'), '# Changelog\n\n## [0.1.0] - 2026-01-01\n\n### Added\n\n- Initial release.\n');
      fs.writeFileSync(path.join(tmp, 'CONTRIBUTING.md'), '# Contributing\n');
      fs.writeFileSync(path.join(tmp, 'ARCHITECTURE.md'), '# Architecture\n');
      runGit(tmp, ['init']);
      runGit(tmp, ['add', '-A']);
      runGit(tmp, ['commit', '-m', 'chore: init v0.1.0']);
      runGit(tmp, ['tag', 'v0.1.0']);

      expect(() => sanitizeMod.assertVersionStrictlyGreaterThanLatestTag(tmp, '0.1.0')).toThrow();
      expect(() => sanitizeMod.assertVersionStrictlyGreaterThanLatestTag(tmp, '0.0.9')).toThrow();
      expect(() => sanitizeMod.assertVersionStrictlyGreaterThanLatestTag(tmp, '0.1.1')).not.toThrow();

      expect(runNode('scripts/bump-version.mjs', ['0.1.0', `--root=${tmp}`]).status).toBe(1);
      expect(runNode('scripts/bump-version.mjs', ['0.0.9', `--root=${tmp}`]).status).toBe(1);

      const ok = runNode('scripts/bump-version.mjs', ['minor', '--bump-schema', '--note', 'Add workflow filters', `--root=${tmp}`]);
      expect(ok.status, ok.stderr).toBe(0);
      expect(JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8')).version).toBe('0.2.0');
      expect(JSON.parse(fs.readFileSync(path.join(tmp, 'packages', 'shared', 'package.json'), 'utf8')).version).toBe('0.2.0');
      const verTs = fs.readFileSync(path.join(tmp, 'packages', 'shared', 'src', 'version.ts'), 'utf8');
      expect(verTs).toContain("APP_VERSION = '0.2.0'");
      expect(verTs).toContain('DB_SCHEMA_VERSION = 2');
      expect(fs.readFileSync(path.join(tmp, 'README.md'), 'utf8').split(/\r?\n/)[0]).toContain('v0.2.0');
      expect(fs.readFileSync(path.join(tmp, 'CHANGELOG.md'), 'utf8')).toContain('## [0.2.0]');

      fs.mkdirSync(path.join(tmp, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'docs', 'extra.md'), '# forbidden\n');
      runGit(tmp, ['add', 'docs/extra.md']);
      const mdCheck = runNode('scripts/boundary-check.mjs', [`--root=${tmp}`]);
      expect(mdCheck.status).toBe(1);
      expect(mdCheck.stderr).toContain('MD_WHITELIST_VIOLATION');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('zero-config environment defaults', () => {
  it('loads isolated defaults with shared persistent data/.secret across API and Worker', async () => {
    const tmpData = makeTempDir('ys-data-');
    try {
      const apiEnvMod = (await import('../apps/api/src/services/env.js')) as {
        loadApiEnv: (raw?: NodeJS.ProcessEnv) => { HOST: string; resolvedPort: number; REDIS_PREFIX: string; BULL_PREFIX: string; S3_BUCKET: string; ENCRYPTION_MASTER_KEY: string };
      };
      const apiDev = apiEnvMod.loadApiEnv({ DATA_DIR: tmpData });
      expect(apiDev.HOST).toBe('0.0.0.0');
      expect(apiDev.resolvedPort).toBe(3000);
      expect(apiDev.REDIS_PREFIX).toBe('yusan:');
      expect(apiDev.BULL_PREFIX).toBe('yusan:bull');
      expect(apiDev.S3_BUCKET).toBe('yusan-media');
      expect(apiDev.ENCRYPTION_MASTER_KEY).toMatch(/^[0-9a-f]{64}$/i);

      const workerCfgMod = (await import('../apps/worker/src/config.js')) as {
        parseWorkerConfig: (raw?: NodeJS.ProcessEnv) => { redisPrefix: string; bullPrefix: string; s3: { bucket: string }; encryptionMasterKey: string };
      };
      const workerDev = workerCfgMod.parseWorkerConfig({ DATA_DIR: tmpData });
      expect(workerDev.redisPrefix).toBe('yusan:');
      expect(workerDev.bullPrefix).toBe('yusan:bull');
      expect(workerDev.s3.bucket).toBe('yusan-media');
      expect(workerDev.encryptionMasterKey).toBe(apiDev.ENCRYPTION_MASTER_KEY);
      expect(fs.existsSync(path.join(tmpData, '.secret'))).toBe(true);
    } finally {
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });
});

describe('versioned dual-package sanitized release builder', () => {
  it('forbids --version override, scrubs paths to /app, omits all MD from deploy.zip, and verifies SHA256SUMS', async () => {
    expect(runNode('scripts/release.mjs', ['--skip-gates']).status).toBe(1);
    const badVer = runNode('scripts/release.mjs', ['--dry-run', '--skip-gates', '--version=9.9.9']);
    expect(badVer.status).toBe(1);
    expect(badVer.stderr).toContain('version:bump');

    const sanitizeMod = (await import('../scripts/release-sanitize.mjs')) as {
      scrubEmbeddedPathsInTree: (rootDir: string, repoRoot: string) => number;
    };
    const scrubTmp = makeTempDir('ys-scrub-');
    const outDir = makeTempDir('ys-rel-');
    try {
      const fwd = REPO_ROOT.replace(/\\/g, '/');
      const dbl = fwd.replace(/\//g, '\\\\');
      const enc = encodeURIComponent(REPO_ROOT);
      const bundleFile = path.join(scrubTmp, 'bundle.js');
      fs.writeFileSync(bundleFile, `export const paths = ["${dbl}", "${fwd}", "${enc}"];\n`);
      expect(sanitizeMod.scrubEmbeddedPathsInTree(scrubTmp, REPO_ROOT)).toBe(1);
      const scrubbed = fs.readFileSync(bundleFile, 'utf8');
      expect(scrubbed).not.toContain(fwd);
      expect(scrubbed).toContain('/app');

      const res = runNode('scripts/release.mjs', ['--dry-run', '--skip-gates', `--out-dir=${outDir}`]);
      expect(res.status, res.stderr).toBe(0);

      const rootPkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
      const versionTag = `v${rootPkg.version}`;
      const versionDir = path.join(outDir, versionTag);
      const deployZip = path.join(versionDir, `yusan-ai-${versionTag}-deploy.zip`);
      const sourceZip = path.join(versionDir, `yusan-ai-${versionTag}-source.zip`);
      const shaSums = path.join(versionDir, 'SHA256SUMS.txt');
      expect(fs.existsSync(deployZip)).toBe(true);
      expect(fs.existsSync(sourceZip)).toBe(true);
      const deployDigest = crypto.createHash('sha256').update(fs.readFileSync(deployZip)).digest('hex');
      expect(fs.readFileSync(shaSums, 'utf8').trim()).toBe(`${deployDigest}  yusan-ai-${versionTag}-deploy.zip`);

      const listEntries = (zipFile: string) => {
        const raw =
          process.platform === 'win32'
            ? execFileSync('tar', ['-tf', zipFile], { encoding: 'utf8' })
            : execFileSync('unzip', ['-Z1', zipFile], { encoding: 'utf8' });
        return raw
          .split(/\r?\n/)
          .map((line) => line.replace(/^\.\//, '').trim())
          .filter(Boolean);
      };

      const deployEntries = listEntries(deployZip);
      expect(deployEntries).toContain('RELEASE_MANIFEST.json');
      expect(deployEntries).toContain('.env.example');
      expect(deployEntries).toContain('deploy/install.sh');
      expect(deployEntries.filter((e) => e.toLowerCase().endsWith('.md'))).toEqual([]);
      expect(deployEntries.filter((e) => e === '.env' || e === '.secret' || e.startsWith('data/') || e.endsWith('.test.ts') || e.endsWith('.map'))).toEqual([]);

      const sourceEntries = listEntries(sourceZip);
      for (const reqMd of ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'ARCHITECTURE.md', '.github/workflows/ci.yml']) {
        expect(sourceEntries).toContain(reqMd);
      }
      expect(sourceEntries.filter((e) => e === 'AGENTS.md' || e === '.env' || e.startsWith('data/') || e.startsWith('dist/'))).toEqual([]);
    } finally {
      fs.rmSync(scrubTmp, { recursive: true, force: true });
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});
