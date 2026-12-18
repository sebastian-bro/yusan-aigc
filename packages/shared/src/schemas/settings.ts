// Site branding (name/logo/theme), first-boot admin setup, bootstrap, and admin overview stats schemas.
import { z } from 'zod';
import {
  ChannelCapabilitySchema,
  ThemeModeSchema,
  ThemePaletteSchema,
} from '../enums.js';
import { MediaUrlSchema } from './media-url.js';

export const SiteBrandingSchema = z.object({
  siteName: z.string().trim().min(1).max(40).default('御三智能'),
  siteSubtitle: z.string().trim().max(80).default('一站式 AI 爆款视频创作平台'),
  logoUrl: MediaUrlSchema.nullable().default(null),
  defaultThemeMode: ThemeModeSchema.default('system'),
  defaultThemePalette: ThemePaletteSchema.default('vermilion'),
  footerText: z.string().trim().max(120).default(''),
});
export type SiteBranding = z.infer<typeof SiteBrandingSchema>;

export const UpdateSiteBrandingInputSchema = SiteBrandingSchema.partial();
export type UpdateSiteBrandingInput = z.infer<typeof UpdateSiteBrandingInputSchema>;

export const InitSetupInputSchema = z.object({
  adminUsername: z.string().trim().min(2).max(40).default('admin'),
  adminPassword: z.string().min(6).max(72),
  adminDisplayName: z.string().trim().min(1).max(60).default('系统管理员'),
  siteName: z.string().trim().min(1).max(40).default('御三智能'),
  logoUrl: MediaUrlSchema.nullable().optional(),
});
export type InitSetupInput = z.infer<typeof InitSetupInputSchema>;

export const PublicBootstrapConfigSchema = z.object({
  initialized: z.boolean(),
  version: z.string().min(1),
  branding: SiteBrandingSchema,
});
export type PublicBootstrapConfig = z.infer<typeof PublicBootstrapConfigSchema>;

export const AdminOverviewStatsSchema = z.object({
  todayVideos: z.number().int().min(0),
  totalVideos: z.number().int().min(0),
  totalUsers: z.number().int().min(0),
  activeUsers: z.number().int().min(0),
  channelAvailabilityPct: z.number().min(0).max(100),
  enabledChannelsByCapability: z.record(ChannelCapabilitySchema, z.number().int().min(0)),
  totalQuotaRemaining: z.number().int().min(0),
  totalQuotaUsed: z.number().int().min(0),
});
export type AdminOverviewStats = z.infer<typeof AdminOverviewStatsSchema>;
