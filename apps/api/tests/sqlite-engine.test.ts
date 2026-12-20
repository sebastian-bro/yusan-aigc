// Real SQLite WAL engine, VACUUM INTO upgrade snapshot, and concurrent write serialization tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DB_SCHEMA_VERSION } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import { createPrismaClient } from '../src/lib/prisma.js';
import {
  initializeSqliteDatabase,
  resolveSqliteDbPath,
  toSqliteFileUrl,
} from '../src/standalone/sqlite-database.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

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
    expect(toSqliteFileUrl('/tmp/yusan/yusan.db')).toMatch(/^file:.*\?connection_limit=1$/);
    expect(toSqliteFileUrl(':memory:')).toBe('file::memory:?connection_limit=1');
  });

  it('enables SQLite WAL mode and creates valid VACUUM INTO backup snapshots on schema v2 -> v3 upgrade', async () => {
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
        await prisma.$executeRawUnsafe('UPDATE "_yusan_schema_meta" SET "version" = 2 WHERE "id" = 1');
        await prisma.$executeRawUnsafe('UPDATE "User" SET "oralEditQuotaUnlimited" = 0 WHERE "username" = \'vacadmin\'');
        const initRes = await initializeSqliteDatabase(prisma, { dbFilePath, backupsDir });
        expect(initRes.journalMode).toBe('wal');
        expect(initRes.backupPath).not.toBeNull();
        expect(path.basename(initRes.backupPath!)).toMatch(
          new RegExp(`^yusan-v2-to-v${DB_SCHEMA_VERSION}-.*\\.db$`),
        );
        expect(fs.statSync(initRes.backupPath!).size).toBeGreaterThan(4096);

        const backupPrisma = createPrismaClient(toSqliteFileUrl(initRes.backupPath!));
        try {
          const backedUpAdmin = await backupPrisma.user.findUnique({ where: { username: 'vacadmin' } });
          expect(backedUpAdmin?.role).toBe('ADMIN');
        } finally {
          await backupPrisma.$disconnect();
        }
        const upgradedAdmin = await prisma.user.findUnique({ where: { username: 'vacadmin' } });
        expect(upgradedAdmin?.oralEditQuotaUnlimited).toBe(true);
        const tables = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
          "SELECT name FROM sqlite_master WHERE type = 'table'",
        );
        const tableNames = new Set(tables.map((t) => t.name));
        expect(tableNames.has('OralEditPreset')).toBe(true);
        expect(tableNames.has('OralEditProject')).toBe(true);
        const metaRows = await prisma.$queryRawUnsafe<Array<{ version: number | bigint }>>(
          'SELECT "version" FROM "_yusan_schema_meta" WHERE "id" = 1',
        );
        expect(Number(metaRows[0]?.version)).toBe(DB_SCHEMA_VERSION);
        const fkRows = await prisma.$queryRawUnsafe<Array<{ foreign_keys: number | bigint }>>(
          'PRAGMA foreign_keys',
        );
        expect(Number(fkRows[0]?.foreign_keys)).toBe(1);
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
});
