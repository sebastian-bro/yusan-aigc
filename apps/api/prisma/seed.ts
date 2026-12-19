// Prisma CLI seed entrypoint initializing SQLite DDL and running the idempotent @yusan/api seeder.
import path from 'node:path';
import { createPrismaClient } from '../src/lib/prisma.js';
import { runSeed } from '../src/seed/run-seed.js';
import { loadApiEnv } from '../src/services/env.js';
import {
  initializeSqliteDatabase,
  resolveSqliteDbPath,
  toSqliteFileUrl,
} from '../src/standalone/sqlite-database.js';

async function main(): Promise<void> {
  const env = loadApiEnv();
  const dbFilePath = resolveSqliteDbPath(env.DATA_DIR, env.DATABASE_URL);
  const prisma = createPrismaClient(toSqliteFileUrl(dbFilePath));
  try {
    await initializeSqliteDatabase(prisma, {
      dbFilePath,
      backupsDir: path.join(env.DATA_DIR, 'backups'),
    });
    await runSeed(prisma);
    console.log('[seed] Site branding, template-scoped menus, and 32 built-in templates seeded.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('[seed] Failed:', err);
  process.exitCode = 1;
});
