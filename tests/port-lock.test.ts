// Regression tests for TCP port probing, auto-shift on collision, and permanent data/ports.json lock.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findNextFreePort,
  readLockedPorts,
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

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

async function pickFreeBlock(count: number): Promise<number> {
  let cursor = 34000;
  while (cursor < 39000) {
    const first = await findNextFreePort(cursor, 39500);
    let ok = true;
    for (let offset = 1; offset < count; offset += 1) {
      const probed = await findNextFreePort(first + offset, first + offset).catch(() => -1);
      if (probed !== first + offset) {
        ok = false;
        cursor = first + offset + 1;
        break;
      }
    }
    if (ok) {
      return first;
    }
  }
  throw new Error('No free contiguous port block available for test');
}

describe('scripts/port-lock.mjs default auto-shift and permanent data/ports.json lock', () => {
  it('locks startWebPort and startWebPort+1 into data/ports.json on first boot', async () => {
    const tmp = makeTempDir('ys-port-first-');
    try {
      const base = await pickFreeBlock(2);
      const res = await resolveOrLockPorts({ dataDir: tmp, startWebPort: base, maxPort: base + 20 });
      expect(res.webPort).toBe(base);
      expect(res.apiPort).toBe(base + 1);
      expect(res.locked).toBe(true);
      expect(res.freshlyLocked).toBe(true);

      const persisted = readLockedPorts(path.join(tmp, 'ports.json'));
      expect(persisted?.webPort).toBe(base);
      expect(persisted?.apiPort).toBe(base + 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('auto-shifts past occupied start port, stays permanently locked after blocker exits, and fails fast if locked port is busy', async () => {
    const tmp = makeTempDir('ys-port-shift-');
    const base = await pickFreeBlock(4);
    const blocker = await listenOnPort(base);
    try {
      const first = await resolveOrLockPorts({ dataDir: tmp, startWebPort: base, maxPort: base + 20 });
      expect(first.webPort).toBe(base + 1);
      expect(first.apiPort).toBe(base + 2);
      expect(first.freshlyLocked).toBe(true);

      await closeServer(blocker);

      const second = await resolveOrLockPorts({ dataDir: tmp, startWebPort: base, maxPort: base + 20 });
      expect(second.webPort).toBe(base + 1);
      expect(second.apiPort).toBe(base + 2);
      expect(second.locked).toBe(true);
      expect(second.freshlyLocked).toBe(false);

      const lockedBlocker = await listenOnPort(base + 1);
      try {
        await expect(
          resolveOrLockPorts({ dataDir: tmp, startWebPort: base, maxPort: base + 20 }),
        ).rejects.toThrow(/已永久锁定/);
      } finally {
        await closeServer(lockedBlocker);
      }
    } finally {
      await closeServer(blocker).catch(() => undefined);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
