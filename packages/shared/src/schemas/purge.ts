// Dual-verified user self-wipe and super-admin atomic business/factory purge schemas.
import { z } from 'zod';
import { PurgeModeSchema } from '../enums.js';
import type { PurgeMode } from '../enums.js';

export const PURGE_CONFIRM_PHRASES: Record<PurgeMode, string> = {
  USER_SELF: '确认清空我的全部数据',
  ADMIN_BUSINESS: '确认销毁全部业务数据',
  ADMIN_FACTORY: '确认彻底恢复出厂设置',
};

export const UserSelfPurgeInputSchema = z.object({
  mode: z.literal('USER_SELF'),
  password: z.string().min(1).max(72),
  confirmPhrase: z.string().trim().min(1),
});
export type UserSelfPurgeInput = z.infer<typeof UserSelfPurgeInputSchema>;

export const AdminPurgeInputSchema = z.object({
  mode: z.enum(['ADMIN_BUSINESS', 'ADMIN_FACTORY']),
  password: z.string().min(1).max(72),
  confirmPhrase: z.string().trim().min(1),
});
export type AdminPurgeInput = z.infer<typeof AdminPurgeInputSchema>;

export const PurgeRequestInputSchema = z.discriminatedUnion('mode', [
  UserSelfPurgeInputSchema,
  z.object({
    mode: z.literal('ADMIN_BUSINESS'),
    password: z.string().min(1).max(72),
    confirmPhrase: z.string().trim().min(1),
  }),
  z.object({
    mode: z.literal('ADMIN_FACTORY'),
    password: z.string().min(1).max(72),
    confirmPhrase: z.string().trim().min(1),
  }),
]);
export type PurgeRequestInput = z.infer<typeof PurgeRequestInputSchema>;

export const PurgeExecutionStepSchema = z.object({
  step: z.enum([
    'STOP_QUEUES',
    'PURGE_STORAGE',
    'TRUNCATE_DB',
    'FLUSH_REDIS',
    'RESET_INIT',
  ]),
  status: z.enum(['COMPLETED', 'SKIPPED', 'FAILED']),
  removedCount: z.number().int().min(0).optional(),
  detailZh: z.string().min(1).max(240),
});
export type PurgeExecutionStep = z.infer<typeof PurgeExecutionStepSchema>;

export const PurgeResultSchema = z.object({
  mode: PurgeModeSchema,
  executedAt: z.string().datetime(),
  durationMs: z.number().int().min(0),
  steps: z.array(PurgeExecutionStepSchema).min(1),
  summaryZh: z.string().min(1).max(300),
});
export type PurgeResult = z.infer<typeof PurgeResultSchema>;

export function isValidPurgePhrase(mode: PurgeMode, phrase: string): boolean {
  return phrase.trim() === PURGE_CONFIRM_PHRASES[mode];
}
