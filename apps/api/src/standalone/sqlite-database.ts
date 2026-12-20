// SQLite file-URL resolver, WAL/pragma bootstrapper, VACUUM INTO upgrade snapshots, and DDL applicator.
import fs from 'node:fs';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { DB_SCHEMA_VERSION } from '@yusan/shared';
import {
  SQLITE_COLUMN_MIGRATIONS,
  SQLITE_INDEX_STATEMENTS,
  SQLITE_TABLE_STATEMENTS,
  type SqliteColumnMigration,
} from './schema-ddl.js';

export interface SqliteInitOptions {
  dbFilePath: string;
  backupsDir: string;
}

export interface SqliteInitResult {
  dbFilePath: string;
  journalMode: string;
  backupPath: string | null;
}

const NON_FILE_SCHEME_RE = /^(?!file:)[a-z][a-z0-9+.-]*:\/\//i;

function stripFileUrlPrefix(rawUrl: string): string {
  const withoutPrefix = rawUrl.trim().replace(/^file:/i, '');
  const withoutQuery = withoutPrefix.split('?')[0] ?? '';
  const strippedHost = withoutQuery.startsWith('//')
    ? withoutQuery.replace(/^\/\/(?:localhost)?/i, '')
    : withoutQuery;
  return /^\/[A-Za-z]:\//.test(strippedHost) ? strippedHost.slice(1) : strippedHost;
}

export function resolveSqliteDbPath(dataDir: string, explicitDatabaseUrl?: string): string {
  const trimmed = explicitDatabaseUrl?.trim();
  if (trimmed) {
    if (NON_FILE_SCHEME_RE.test(trimmed)) {
      throw new Error('当前版本仅支持 SQLite 数据库，请将 DATABASE_URL 留空或设置为 file: 路径。');
    }
    const rawPath = stripFileUrlPrefix(trimmed);
    if (rawPath === ':memory:') return ':memory:';
    if (rawPath.length > 0) return path.resolve(rawPath);
  }
  return path.join(path.resolve(dataDir), 'yusan.db');
}

export function toSqliteFileUrl(filePath: string): string {
  if (filePath === ':memory:') return 'file::memory:?connection_limit=1';
  const normalized = path.resolve(filePath).replace(/\\/g, '/');
  return `file:${normalized}?connection_limit=1`;
}

async function applySqlitePragmas(prisma: PrismaClient): Promise<string> {
  const modeRows = await prisma.$queryRawUnsafe<Array<{ journal_mode?: string }>>(
    'PRAGMA journal_mode = WAL',
  );
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000');
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON');
  await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL');
  return String(modeRows[0]?.journal_mode ?? 'wal').toLowerCase();
}

async function listExistingTableNames(prisma: PrismaClient): Promise<Set<string>> {
  const rows = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  return new Set(rows.map((row) => row.name));
}

async function readStoredSchemaVersion(prisma: PrismaClient, tables: Set<string>): Promise<number | null> {
  if (!tables.has('_yusan_schema_meta')) return null;
  const rows = await prisma.$queryRawUnsafe<Array<{ version: number | bigint }>>(
    'SELECT "version" FROM "_yusan_schema_meta" WHERE "id" = 1',
  );
  const raw = rows[0]?.version;
  const num = typeof raw === 'bigint' ? Number(raw) : raw;
  return typeof num === 'number' && Number.isFinite(num) ? num : null;
}

async function createVacuumUpgradeBackup(
  prisma: PrismaClient,
  backupsDir: string,
  prevVersion: number,
): Promise<string> {
  const resolvedBackupsDir = path.resolve(backupsDir);
  fs.mkdirSync(resolvedBackupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(
    resolvedBackupsDir,
    `yusan-v${prevVersion}-to-v${DB_SCHEMA_VERSION}-${stamp}.db`,
  );
  const escaped = backupPath.replace(/\\/g, '/').replace(/'/g, "''");
  await prisma.$executeRawUnsafe(`VACUUM INTO '${escaped}'`);
  return backupPath;
}

async function ensureColumnsExist(
  prisma: PrismaClient,
  migrations: readonly SqliteColumnMigration[],
): Promise<void> {
  const checked = new Map<string, Set<string>>();
  for (const item of migrations) {
    let cols = checked.get(item.table);
    if (!cols) {
      const info = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
        `PRAGMA table_info("${item.table}")`,
      );
      cols = new Set(info.map((row) => row.name));
      checked.set(item.table, cols);
    }
    if (!cols.has(item.column)) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "${item.table}" ADD COLUMN "${item.column}" ${item.definition}`,
      );
      cols.add(item.column);
    }
  }
}

export async function initializeSqliteDatabase(
  prisma: PrismaClient,
  options: SqliteInitOptions,
): Promise<SqliteInitResult> {
  if (options.dbFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(options.dbFilePath)), { recursive: true });
  }
  fs.mkdirSync(path.resolve(options.backupsDir), { recursive: true });
  const journalMode = await applySqlitePragmas(prisma);
  const existingTables = await listExistingTableNames(prisma);
  const hasDomainTables = Array.from(existingTables).some((name) => name !== '_yusan_schema_meta');
  const prevVersion = await readStoredSchemaVersion(prisma, existingTables);
  let backupPath: string | null = null;
  if (hasDomainTables && prevVersion !== null && prevVersion < DB_SCHEMA_VERSION) {
    backupPath = await createVacuumUpgradeBackup(prisma, options.backupsDir, prevVersion);
  }
  for (const statement of SQLITE_TABLE_STATEMENTS) {
    await prisma.$executeRawUnsafe(statement);
  }
  await ensureColumnsExist(prisma, SQLITE_COLUMN_MIGRATIONS);
  for (const statement of SQLITE_INDEX_STATEMENTS) {
    await prisma.$executeRawUnsafe(statement);
  }
  if (prevVersion !== null && prevVersion < 3) {
    await prisma.$executeRawUnsafe(
      `UPDATE "User" SET "oralEditQuotaUnlimited" = 1 WHERE "role" = 'ADMIN' AND "oralEditQuotaUnlimited" = 0`,
    );
  }
  const nowIso = new Date().toISOString();
  await prisma.$executeRaw`
    INSERT INTO "_yusan_schema_meta" ("id", "version", "updated_at")
    VALUES (1, ${DB_SCHEMA_VERSION}, ${nowIso})
    ON CONFLICT ("id") DO UPDATE SET
      "version" = excluded."version",
      "updated_at" = excluded."updated_at"
  `;
  return { dbFilePath: options.dbFilePath, journalMode, backupPath };
}
