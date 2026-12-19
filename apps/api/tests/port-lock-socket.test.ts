// Real-socket tests for dual-stack localhost binding, 127.0.0.1/::1 port shift, data/port.lock, and single-port SPA.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerStaticWebPlugin } from '../src/plugins/static-web.js';
import { isPortAvailableDualStack, startAppWithPortLock } from '../src/standalone/port-lock.js';

function occupyOnHost(port: number, host: string): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ port, host, exclusive: true }, () => resolve(server));
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function findFreeBlock(start: number, count: number): Promise<number> {
  for (let base = start; base < start + 1000; base += count + 1) {
    let allFree = true;
    for (let i = 0; i < count; i += 1) {
      if (!(await isPortAvailableDualStack(base + i))) {
        allFree = false;
        break;
      }
    }
    if (allFree) return base;
  }
  throw new Error('No free port block found for socket test');
}

async function isIpv6LoopbackSupported(): Promise<boolean> {
  try {
    const srv = await occupyOnHost(0, '::1');
    await closeServer(srv);
    return true;
  } catch {
    return false;
  }
}

function createHealthFastify(webDistDir?: string) {
  const app = Fastify({ logger: false });
  app.get('/api/health', async () => ({ ok: true, data: { status: 'ok' } }));
  if (webDistDir) {
    registerStaticWebPlugin(app, webDistDir);
  }
  return app;
}

describe('Dual-stack port-lock and single-port SPA serving (real sockets)', () => {
  it('auto-shifts occupied port on first boot, persists data/port.lock, strictly reuses on restart, and fails fast if locked port is busy', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-portlock-real-'));
    const basePort = await findFreeBlock(36100, 4);
    let blocker: net.Server | null = null;
    let app1: ReturnType<typeof Fastify> | null = null;
    let app2: ReturnType<typeof Fastify> | null = null;
    let app3: ReturnType<typeof Fastify> | null = null;
    try {
      blocker = await occupyOnHost(basePort, '127.0.0.1');
      app1 = createHealthFastify();
      const first = await startAppWithPortLock(app1, {
        dataDir: tmpDir,
        host: '0.0.0.0',
        explicitPort: null,
        startPort: basePort,
        maxAttempts: 10,
      });
      expect(first.mode).toBe('locked_new');
      expect(first.port).toBe(basePort + 1);
      expect(path.basename(first.lockFile)).toBe('port.lock');
      const lockContent = JSON.parse(fs.readFileSync(first.lockFile, 'utf8')) as { port: number };
      expect(lockContent.port).toBe(basePort + 1);
      await app1.close();
      app1 = null;
      await closeServer(blocker);
      blocker = null;

      app2 = createHealthFastify();
      const second = await startAppWithPortLock(app2, {
        dataDir: tmpDir,
        host: '0.0.0.0',
        explicitPort: null,
        startPort: basePort,
        maxAttempts: 10,
      });
      expect(second.mode).toBe('locked_existing');
      expect(second.port).toBe(basePort + 1);
      await app2.close();
      app2 = null;

      blocker = await occupyOnHost(basePort + 1, '127.0.0.1');
      const beforeRaw = fs.readFileSync(first.lockFile, 'utf8');
      app3 = createHealthFastify();
      await expect(
        startAppWithPortLock(app3, {
          dataDir: tmpDir,
          host: '0.0.0.0',
          explicitPort: null,
          startPort: basePort,
          maxAttempts: 10,
        }),
      ).rejects.toThrow(/已永久锁定.*PORT=/);
      expect(fs.readFileSync(first.lockFile, 'utf8')).toBe(beforeRaw);
    } finally {
      if (app1) await app1.close().catch(() => undefined);
      if (app2) await app2.close().catch(() => undefined);
      if (app3) await app3.close().catch(() => undefined);
      if (blocker) await closeServer(blocker);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects busy explicit PORT without shifting or writing data/port.lock, and enforces maxAttempts cap', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-portlock-explicit-'));
    const basePort = await findFreeBlock(36300, 3);
    const b1 = await occupyOnHost(basePort, '127.0.0.1');
    const b2 = await occupyOnHost(basePort + 1, '127.0.0.1');
    const app1 = createHealthFastify();
    const app2 = createHealthFastify();
    try {
      await expect(
        startAppWithPortLock(app1, {
          dataDir: tmpDir,
          host: '0.0.0.0',
          explicitPort: basePort,
        }),
      ).rejects.toThrow(/显式指定的端口.*已被占用/);
      expect(fs.existsSync(path.join(tmpDir, 'port.lock'))).toBe(false);

      await expect(
        startAppWithPortLock(app2, {
          dataDir: tmpDir,
          host: '0.0.0.0',
          explicitPort: null,
          startPort: basePort,
          maxAttempts: 2,
        }),
      ).rejects.toThrow(/已连续尝试 2 个端口/);
      expect(fs.existsSync(path.join(tmpDir, 'port.lock'))).toBe(false);
    } finally {
      await app1.close().catch(() => undefined);
      await app2.close().catch(() => undefined);
      await closeServer(b1);
      await closeServer(b2);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves API and static SPA on both IPv4 127.0.0.1 and IPv6 ::1 when dual-stack is supported, blocks symlinks, and detects ::1 blockers', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-dualstack-spa-'));
    const webDist = path.join(tmpDir, 'web-dist');
    const outsideDir = path.join(tmpDir, 'outside-secret');
    fs.mkdirSync(path.join(webDist, 'assets'), { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(webDist, 'index.html'), '<!doctype html><html><body>YusanSPA</body></html>');
    fs.writeFileSync(path.join(webDist, 'assets', 'main.js'), 'console.log("ok");');
    fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'SENSITIVE_OUTSIDE_DATA');
    fs.symlinkSync(outsideDir, path.join(webDist, 'ext-link'), process.platform === 'win32' ? 'junction' : 'dir');

    const basePort = await findFreeBlock(36500, 3);
    const ipv6Ok = await isIpv6LoopbackSupported();
    let v6Blocker: net.Server | null = null;
    const app = createHealthFastify(webDist);
    try {
      if (ipv6Ok) {
        v6Blocker = await occupyOnHost(basePort, '::1');
        expect(await isPortAvailableDualStack(basePort)).toBe(false);
      }
      const bound = await startAppWithPortLock(app, {
        dataDir: tmpDir,
        host: '0.0.0.0',
        explicitPort: null,
        startPort: basePort,
        maxAttempts: 10,
      });
      if (ipv6Ok) {
        expect(bound.port).toBe(basePort + 1);
      }
      const v4Health = await fetch(`http://127.0.0.1:${bound.port}/api/health`);
      expect(v4Health.status).toBe(200);
      if (ipv6Ok && bound.dualStack) {
        const v6Health = await fetch(`http://[::1]:${bound.port}/api/health`);
        expect(v6Health.status).toBe(200);
      }
      const spaRoute = await fetch(`http://127.0.0.1:${bound.port}/studio`);
      expect(spaRoute.status).toBe(200);
      expect(spaRoute.headers.get('cache-control')).toBe('no-cache');
      expect(await spaRoute.text()).toContain('YusanSPA');

      const assetRes = await fetch(`http://127.0.0.1:${bound.port}/assets/main.js`);
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get('content-type')).toContain('application/javascript');
      expect(assetRes.headers.get('cache-control')).toContain('immutable');

      const symlinkRes = await fetch(`http://127.0.0.1:${bound.port}/ext-link/secret.txt`);
      expect(symlinkRes.status).toBe(404);
      expect(await symlinkRes.text()).not.toContain('SENSITIVE_OUTSIDE_DATA');

      const missingApi = await fetch(`http://127.0.0.1:${bound.port}/api/v1/not-exists`);
      expect(missingApi.status).toBe(404);
      const missingJson = (await missingApi.json()) as { ok: boolean; error: { code: string } };
      expect(missingJson.ok).toBe(false);
      expect(missingJson.error.code).toBe('NOT_FOUND');
    } finally {
      await app.close().catch(() => undefined);
      if (v6Blocker) await closeServer(v6Blocker);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
