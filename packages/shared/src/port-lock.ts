// Browser-safe default port constants and data/ports.json permanent lock contract.
import { z } from 'zod';

export const DEFAULT_WEB_PORT = 3000;
export const DEFAULT_API_PORT = 3001;
export const MAX_AUTO_PORT = 3999;
export const PORTS_LOCK_FILENAME = 'ports.json';

export const LockedPortsSchema = z
  .object({
    webPort: z.number().int().min(1024).max(65535),
    apiPort: z.number().int().min(1024).max(65535),
    lockedAt: z.string().datetime(),
  })
  .refine((v) => v.webPort !== v.apiPort, { message: '前端与后端端口不能相同' });

export type LockedPorts = z.infer<typeof LockedPortsSchema>;
