// Socket regression tests for dual-loopback port probe, 100-cap auto-shift, explicit PORT, and data/port.lock.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findNextFreePort,
  isPortAvailable,
  readLockedPort,
  resolveOrLockPorts,
} from '../scripts/port-lock.mjs';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listenOnPort(port: number, host = '127.0.0.1'): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ port, host, exclusive: true }, () => resolve(server));
  });
}

function tryListenIpv6Loopback(port: number): Promise<net.Server | null> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(null));
    server.listen({ port, host: '::1', exclusive: true }, () => resolve(server));
  });
}

function closeServer(server: net.Server | null): Promise<void> {
  if (!server) {
    return Promise.resolve();
  }
  return new Promise((resolve) => server.close(() => resolve()));
}

async function pickFreeBlock(count: number): Promise<number> {
  let cursor = 34000;
  while (cursor < 39000) {
    const first = await findNextFreePort(cursor, 100);
    let ok = true;
    for (let offset = 1; offset < count; offset += 1) {
      if (!(await isPortAvailable(first + offset))) {
        ok = false;
        cursor = first + offset + 1;
        break;
      }
    }
    if (ok) {
      return first;
    }
  }
  throw new Error('No free contiguous port block available');
}

describe('scripts/port-lock.mjs hard constraints', () => {
  it('auto-shifts past occupied 127.0.0.1 and ::1 ports, enforces attempt cap, and writes data/port.lock', async () => {
    const tmp = makeTempDir('ys-pl-shift-');
    const base = await pickFreeBlock(5);
    const v4Blocker = await listenOnPort(base, '127.0.0.1');
    const v6Blocker = await tryListenIpv6Loopback(base + 1);
    const expectedPort = v6Blocker ? base + 2 : base + 1;
    try {
      await expect(
        findNextFreePort(base, v6Blocker ? 2 : 1),
      ).rejects.toThrow(/已连续顺延尝试/);

      const res = await resolveOrLockPorts({ dataDir: tmp, startPort: base, maxAttempts: 100 });
      expect(res.port).toBe(expectedPort);
      expect(res.apiPort).toBe(expectedPort + 1);
      expect(res.mode).toBe('locked_new');

      const lockFile = path.join(tmp, 'port.lock');
      expect(fs.existsSync(lockFile)).toBe(true);
      const persisted = readLockedPort(lockFile);
      expect(persisted?.port).toBe(expectedPort);
      expect(persisted?.apiPort).toBe(expectedPort + 1);
    } finally {
      await closeServer(v6Blocker);
      await closeServer(v4Blocker);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('reuses permanently locked data/port.lock on restart without drifting back', async () => {
    const tmp = makeTempDir('ys-pl-reuse-');
    const base = await pickFreeBlock(4);
    const blocker = await listenOnPort(base, '127.0.0.1');
    try {
      const first = await resolveOrLockPorts({ dataDir: tmp, startPort: base, maxAttempts: 100 });
      expect(first.port).toBe(base + 1);
      await closeServer(blocker);

      const second = await resolveOrLockPorts({ dataDir: tmp, startPort: base, maxAttempts: 100 });
      expect(second.port).toBe(base + 1);
      expect(second.apiPort).toBe(base + 2);
      expect(second.mode).toBe('locked_existing');
    } finally {
      await closeServer(blocker).catch(() => undefined);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('fails fast with PORT= override hint when locked port is occupied and never drifts', async () => {
    const tmp = makeTempDir('ys-pl-locked-busy-');
    const base = await pickFreeBlock(3);
    try {
      const first = await resolveOrLockPorts({ dataDir: tmp, startPort: base, maxAttempts: 100 });
      const lockFile = path.join(tmp, 'port.lock');
      const beforeContent = fs.readFileSync(lockFile, 'utf8');
      const blocker = await listenOnPort(first.port, '127.0.0.1');
      try {
        await expect(
          resolveOrLockPorts({ dataDir: tmp, startPort: base, maxAttempts: 100 }),
        ).rejects.toThrow(/PORT=新端口/);
        expect(fs.readFileSync(lockFile, 'utf8')).toBe(beforeContent);
      } finally {
        await closeServer(blocker);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('gives explicit PORT highest priority, fails fast when occupied, and never touches data/port.lock', async () => {
    const tmp = makeTempDir('ys-pl-explicit-');
    const base = await pickFreeBlock(3);
    const lockFile = path.join(tmp, 'port.lock');
    const blocker = await listenOnPort(base, '127.0.0.1');
    try {
      await expect(
        resolveOrLockPorts({ dataDir: tmp, envPort: String(base), startPort: base, maxAttempts: 100 }),
      ).rejects.toThrow(/显式指定的端口/);
      expect(fs.existsSync(lockFile)).toBe(false);

      const ok = await resolveOrLockPorts({
        dataDir: tmp,
        envPort: String(base + 1),
        startPort: base,
        maxAttempts: 100,
      });
      expect(ok.port).toBe(base + 1);
      expect(ok.mode).toBe('explicit_env');
      expect(fs.existsSync(lockFile)).toBe(false);
    } finally {
      await closeServer(blocker);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
