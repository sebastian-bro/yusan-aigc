// Prisma CLI seed entrypoint invoking the idempotent @yusan/api seeder.
import { PrismaClient } from '@prisma/client';
import { runSeed } from '../src/seed/run-seed.js';

const prisma = new PrismaClient();

runSeed(prisma)
  .then(() => {
    console.log('[seed] Site branding, template-scoped menus, and 32 built-in templates seeded.');
  })
  .catch((err: unknown) => {
    console.error('[seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
