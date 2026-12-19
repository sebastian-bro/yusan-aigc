// Server emergency CLI executing atomic business purge or factory reset via PurgeService.
import process from 'node:process';
import { createRuntimeServices } from '../index.js';
import { parseOpsPurgeArgs } from './ops-purge-args.js';

export { parseOpsPurgeArgs } from './ops-purge-args.js';

async function runCli(): Promise<void> {
  const { mode, confirmToken } = parseOpsPurgeArgs(process.argv.slice(2));
  const { services, close } = await createRuntimeServices();
  try {
    const result = await services.purge.executeCliPurge({ mode, confirmToken });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await close();
  }
}

const isDirectCli =
  process.argv[1] !== undefined &&
  /ops-purge\.(ts|js)$/.test(process.argv[1]);

if (isDirectCli) {
  runCli().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : '执行失败';
    console.error(`[ops:purge] ${message}`);
    process.exit(1);
  });
}
