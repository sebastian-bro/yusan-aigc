// Dual-pool (VIDEO & ORAL_EDIT) quota summary and transactional quota ledger schemas.
import { z } from 'zod';
import { LedgerActionSchema, QuotaKindSchema } from '../enums.js';

export const VideoQuotaSummarySchema = z.object({
  remaining: z.number().int().min(0),
  frozen: z.number().int().min(0),
  used: z.number().int().min(0),
  unlimited: z.boolean(),
  oralEditRemaining: z.number().int().min(0).default(0),
  oralEditFrozen: z.number().int().min(0).default(0),
  oralEditUsed: z.number().int().min(0).default(0),
  oralEditUnlimited: z.boolean().default(false),
  expiresAt: z.string().datetime().nullable(),
});
export type VideoQuotaSummary = z.infer<typeof VideoQuotaSummarySchema>;

export const QuotaLedgerEntrySchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  username: z.string().trim().min(1).max(120).optional(),
  quotaKind: QuotaKindSchema.default('VIDEO'),
  workflowId: z.string().min(1).nullable(),
  oralProjectId: z.string().min(1).nullable().optional(),
  action: LedgerActionSchema,
  deltaVideos: z.number().int(),
  balanceAfter: z.number().int().min(0),
  reason: z.string().max(240),
  createdAt: z.string().datetime(),
});
export type QuotaLedgerEntry = z.infer<typeof QuotaLedgerEntrySchema>;
