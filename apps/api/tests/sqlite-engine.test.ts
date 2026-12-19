// Real SQLite WAL engine, VACUUM INTO upgrade snapshot, and concurrent write serialization tests.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DB_SCHEMA_VERSION } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createPrismaClient } from '../src/lib/prisma.js';
import { findNextFreePort, resolveOrLockPorts } from '../src/standalone/port-lock.js';
import {
  initializeSqliteDatabase,
  resolveSqliteDbPath,
  toSqliteFileUrl,
} from '../src/standalone/sqlite-database.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

function occupyPort(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => resolve(server));
  });
}

function releaseServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('SQLite WAL engine, VACUUM INTO snapshots, and serialized writes', () => {
  it('rejects non-file DATABASE_URL schemes with an actionable Chinese error while accepting file: URLs', () => {
    expect(() =>
      resolveSqliteDbPath('/tmp/yusan', 'postgresql://user:pass@127.0.0.1:5432/yusan'),
    ).toThrow(/仅支持 SQLite 数据库/);
    expect(() => resolveSqliteDbPath('/tmp/yusan', 'mysql://root@127.0.0.1:3306/yusan')).toThrow(
      /仅支持 SQLite 数据库/,
    );
    expect(resolveSqliteDbPath('/tmp/yusan', 'file:./custom.db')).toBe(path.resolve('./custom.db'));
    expect(resolveSqliteDbPath('/tmp/yusan', undefined)).toBe(
      path.join(path.resolve('/tmp/yusan'), 'yusan.db'),
    );
  });

  it('enables SQLite WAL mode and creates valid VACUUM INTO backup snapshots on schema v1 -> v2 upgrade', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-sqlite-vacuum-'));
    try {
      const rt = await createTestRuntime({ persistentDataDir: tmpDir });
      try {
        await setupAdminSession(rt.app, { username: 'vacadmin', password: 'StrongInit#2026!' });
      } finally {
        await rt.close();
      }
      const dbFilePath = resolveSqliteDbPath(tmpDir);
      const backupsDir = path.join(tmpDir, 'backups');
      const prisma = createPrismaClient(toSqliteFileUrl(dbFilePath));
      try {
        await prisma.$executeRawUnsafe('UPDATE "_yusan_schema_meta" SET "version" = 1 WHERE "id" = 1');
        const initRes = await initializeSqliteDatabase(prisma, { dbFilePath, backupsDir });
        expect(initRes.journalMode).toBe('wal');
        expect(initRes.backupPath).not.toBeNull();
        expect(path.basename(initRes.backupPath!)).toMatch(/^yusan-v1-to-v2-.*\.db$/);
        expect(fs.statSync(initRes.backupPath!).size).toBeGreaterThan(4096);

        const backupPrisma = createPrismaClient(toSqliteFileUrl(initRes.backupPath!));
        try {
          const backedUpAdmin = await backupPrisma.user.findUnique({ where: { username: 'vacadmin' } });
          expect(backedUpAdmin?.role).toBe('ADMIN');
        } finally {
          await backupPrisma.$disconnect();
        }
        const metaRows = await prisma.$queryRawUnsafe<Array<{ version: number | bigint }>>(
          'SELECT "version" FROM "_yusan_schema_meta" WHERE "id" = 1',
        );
        expect(Number(metaRows[0]?.version)).toBe(DB_SCHEMA_VERSION);
      } finally {
        await prisma.$disconnect();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  it('serializes concurrent quota reservations and cancels on real SQLite with zero SQLITE_BUSY or overdraw', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'concurrentuser',
        password: 'User123456!',
        displayName: '并发压测商家',
        videoQuotaInitial: 5,
      });
      const results = await Promise.allSettled(
        Array.from({ length: 7 }, (_, i) =>
          rt.services.quota.reserveVideos({
            userId: user.user.id,
            idempotencyKey: `conc-res-${i}`,
            count: 1,
            reason: `并发预扣 #${i}`,
          }),
        ),
      );
      const okCount = results.filter((r) => r.status === 'fulfilled').length;
      const failCount = results.filter((r) => r.status === 'rejected').length;
      expect(okCount).toBe(5);
      expect(failCount).toBe(2);

      const dbUser = await rt.services.prisma.user.findUnique({ where: { id: user.user.id } });
      expect(dbUser?.videoQuotaRemaining).toBe(0);
      expect(dbUser?.videoQuotaFrozen).toBe(5);

      const wf = await rt.services.prisma.workflow.create({
        data: {
          userId: user.user.id,
          title: '并发取消测试作品',
          status: 'QUEUED',
          structureMode: 'SINGLE_CLIP',
          aspectRatio: '9:16',
          clipDurationSec: 5,
          targetDurationSec: 5,
          videoCostCount: 1,
          idempotencyKey: 'conc-res-0',
        },
      });
      const [c1, c2] = await Promise.all([
        rt.app.inject({ method: 'POST', url: `/api/v1/workflows/${wf.id}/cancel`, headers: user.headers }),
        rt.app.inject({ method: 'POST', url: `/api/v1/workflows/${wf.id}/cancel`, headers: user.headers }),
      ]);
      expect([c1.statusCode, c2.statusCode].sort()).toEqual([200, 409]);
      const afterCancel = await rt.services.prisma.user.findUnique({ where: { id: user.user.id } });
      expect(afterCancel?.videoQuotaRemaining).toBe(1);
      expect(afterCancel?.videoQuotaFrozen).toBe(4);
    } finally {
      await rt.close();
    }
  });

  it('auto-shifts occupied ports on first boot, permanently locks data/ports.json, and fails fast if locked port is busy', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-port-lock-'));
    let blocker: net.Server | null = null;
    let lockedBlocker: net.Server | null = null;
    try {
      const basePort = await findNextFreePort(35100, 35900);
      blocker = await occupyPort(basePort);
      const first = await resolveOrLockPorts({
        dataDir: tmpDir,
        startWebPort: basePort,
        maxPort: basePort + 30,
      });
      expect(first.freshlyLocked).toBe(true);
      expect(first.webPort).toBeGreaterThan(basePort);
      expect(first.apiPort).toBeGreaterThan(first.webPort);
      expect(fs.existsSync(first.portsFile)).toBe(true);

      await releaseServer(blocker);
      blocker = null;

      const second = await resolveOrLockPorts({
        dataDir: tmpDir,
        startWebPort: basePort,
        maxPort: basePort + 30,
      });
      expect(second.freshlyLocked).toBe(false);
      expect(second.webPort).toBe(first.webPort);
      expect(second.apiPort).toBe(first.apiPort);

      lockedBlocker = await occupyPort(first.apiPort);
      await expect(
        resolveOrLockPorts({
          dataDir: tmpDir,
          startWebPort: basePort,
          maxPort: basePort + 30,
        }),
      ).rejects.toThrow(/已永久锁定/);
    } finally {
      if (blocker) await releaseServer(blocker);
      if (lockedBlocker) await releaseServer(lockedBlocker);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
