// Zero-config embedded PostgreSQL runtime using PGlite, safe upgrade backups, and loopback TCP socket.
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { DB_SCHEMA_VERSION } from '@yusan/shared';
import { EMBEDDED_SCHEMA_DDL } from './schema-ddl.js';

export interface EmbeddedPostgresOptions {
  dataDir: string | ':memory:';
}

export interface EmbeddedPostgresHandle {
  databaseUrl: string;
  close(): Promise<void>;
}

async function readCurrentSchemaVersion(db: PGlite): Promise<number | null> {
  try {
    const res = await db.query<{ version: number }>(
      'SELECT "version" FROM "_yusan_schema_meta" WHERE "id" = 1',
    );
    const val = res.rows[0]?.version;
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  } catch {
    return null;
  }
}

async function backupPgDataBeforeUpgrade(
  db: PGlite,
  resolvedDataDir: string,
  pgDataDir: string,
  prevVersion: number,
): Promise<void> {
  await db.exec('CHECKPOINT;');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(
    resolvedDataDir,
    'backups',
    `pgdata-v${prevVersion}-to-v${DB_SCHEMA_VERSION}-${stamp}`,
  );
  fs.mkdirSync(path.dirname(backupDir), { recursive: true });
  fs.cpSync(pgDataDir, backupDir, {
    recursive: true,
    filter: (src) => path.basename(src) !== 'postmaster.pid',
  });
}

export async function startEmbeddedPostgres(
  options: EmbeddedPostgresOptions,
): Promise<EmbeddedPostgresHandle> {
  const isMemory = options.dataDir === ':memory:';
  const resolvedDataDir = isMemory ? null : path.resolve(options.dataDir);
  const pgDataDir = resolvedDataDir ? path.join(resolvedDataDir, 'pgdata') : null;
  if (pgDataDir) {
    fs.mkdirSync(pgDataDir, { recursive: true });
  }
  const db = await PGlite.create(pgDataDir ?? undefined);
  try {
    const prevVersion = await readCurrentSchemaVersion(db);
    if (resolvedDataDir && pgDataDir && prevVersion !== null && prevVersion < DB_SCHEMA_VERSION) {
      await backupPgDataBeforeUpgrade(db, resolvedDataDir, pgDataDir, prevVersion);
    }
    await db.exec(EMBEDDED_SCHEMA_DDL);
    await db.query(
      'INSERT INTO "_yusan_schema_meta" ("id", "version", "updated_at") VALUES (1, $1, NOW()) ON CONFLICT ("id") DO UPDATE SET "version" = EXCLUDED."version", "updated_at" = NOW()',
      [DB_SCHEMA_VERSION],
    );
    const server = new PGLiteSocketServer({
      db,
      host: '127.0.0.1',
      port: 0,
      maxConnections: 10,
    });
    await server.start();
    const conn = server.getServerConn();
    const databaseUrl = `postgresql://postgres:postgres@${conn}/postgres?schema=public&connection_limit=1`;
    let closed = false;
    return {
      databaseUrl,
      async close(): Promise<void> {
        if (closed) return;
        closed = true;
        await server.stop();
        await db.close();
      },
    };
  } catch (err) {
    await db.close().catch(() => undefined);
    throw err;
  }
}
