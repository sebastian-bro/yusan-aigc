// Browser-safe default port constants, 100-attempt cap, and data/port.lock schema contract.
import { z } from 'zod';

export const DEFAULT_APP_PORT = 3000;
export const DEFAULT_WEB_PORT = 3000;
export const DEFAULT_API_PORT = 3001;
export const MAX_PORT_SHIFT_ATTEMPTS = 100;
export const PORT_LOCK_FILENAME = 'port.lock';

export const LockedPortSchema = z
  .object({
    port: z.number().int().min(1024).max(65535),
    apiPort: z.number().int().min(1024).max(65535).optional(),
    lockedAt: z.string().datetime(),
  })
  .refine((v) => v.apiPort === undefined || v.apiPort !== v.port, {
    message: '服务端口与开发代理端口不能相同',
  });

export type LockedPortRecord = z.infer<typeof LockedPortSchema>;
