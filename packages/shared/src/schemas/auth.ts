// Username-based login, password update, and authenticated session schemas.
import { z } from 'zod';
import { UserProfileSchema } from './user.js';

export const LoginInputSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(72),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const ChangePasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(6).max(72),
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInputSchema>;

export const AuthSessionSchema = z.object({
  accessToken: z.string().min(1),
  expiresAt: z.string().datetime(),
  user: UserProfileSchema,
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;
