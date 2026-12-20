// Simplified two-role (ADMIN/USER) account profile and admin user provisioning schemas.
import { z } from 'zod';
import { QuotaKindSchema, UserRoleSchema, UserStatusSchema } from '../enums.js';

export const UserProfileSchema = z.object({
  id: z.string().min(1),
  username: z.string().trim().min(2).max(120),
  displayName: z.string().trim().min(1).max(60),
  role: UserRoleSchema,
  status: UserStatusSchema,
  videoQuotaRemaining: z.number().int().min(0),
  videoQuotaFrozen: z.number().int().min(0),
  videoQuotaUsed: z.number().int().min(0),
  videoQuotaUnlimited: z.boolean(),
  oralEditQuotaRemaining: z.number().int().min(0).default(0),
  oralEditQuotaFrozen: z.number().int().min(0).default(0),
  oralEditQuotaUsed: z.number().int().min(0).default(0),
  oralEditQuotaUnlimited: z.boolean().default(false),
  maxConcurrency: z.number().int().min(1).max(50),
  expiresAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const AdminCreateUserInputSchema = z.object({
  username: z.string().trim().min(2).max(120),
  password: z.string().min(6).max(72),
  displayName: z.string().trim().min(1).max(60),
  role: UserRoleSchema.default('USER'),
  videoQuotaInitial: z.number().int().min(0).max(1000000).default(10),
  videoQuotaUnlimited: z.boolean().default(false),
  oralEditQuotaInitial: z.number().int().min(0).max(100000).default(10),
  oralEditQuotaUnlimited: z.boolean().default(false),
  maxConcurrency: z.number().int().min(1).max(50).default(2),
  expiresAt: z.string().datetime().nullable().optional(),
});
export type AdminCreateUserInput = z.infer<typeof AdminCreateUserInputSchema>;

export const AdminUpdateUserInputSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  status: UserStatusSchema.optional(),
  maxConcurrency: z.number().int().min(1).max(50).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  newPassword: z.string().min(6).max(72).optional(),
});
export type AdminUpdateUserInput = z.infer<typeof AdminUpdateUserInputSchema>;

export const VIDEO_QUOTA_ADJUST_MODES = ['SET', 'ADD', 'DEDUCT'] as const;
export const VideoQuotaAdjustModeSchema = z.enum(VIDEO_QUOTA_ADJUST_MODES);
export type VideoQuotaAdjustMode = z.infer<typeof VideoQuotaAdjustModeSchema>;

export const AdminAdjustVideoQuotaInputSchema = z.object({
  quotaKind: QuotaKindSchema.default('VIDEO'),
  mode: VideoQuotaAdjustModeSchema,
  amount: z.number().int().min(0).max(1000000),
  unlimited: z.boolean().optional(),
  reason: z.string().trim().min(1).max(200),
});
export type AdminAdjustVideoQuotaInput = z.infer<typeof AdminAdjustVideoQuotaInputSchema>;
