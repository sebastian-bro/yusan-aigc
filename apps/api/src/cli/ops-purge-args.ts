// Pure CLI argument parser for emergency server data purge command flags.
export interface ParsedOpsPurgeFlags {
  mode: 'ADMIN_BUSINESS' | 'ADMIN_FACTORY';
  confirmToken: string;
}

export function parseOpsPurgeArgs(argv: readonly string[]): ParsedOpsPurgeFlags {
  let rawMode = '';
  let confirmToken = '';
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      rawMode = arg.slice(7).trim().toLowerCase();
    } else if (arg.startsWith('--confirm=')) {
      confirmToken = arg.slice(10).trim();
    }
  }
  if (rawMode !== 'business' && rawMode !== 'factory') {
    throw new Error('用法：pnpm ops:purge --mode=business|factory --confirm=DESTROY_ALL');
  }
  return {
    mode: rawMode === 'factory' ? 'ADMIN_FACTORY' : 'ADMIN_BUSINESS',
    confirmToken,
  };
}
