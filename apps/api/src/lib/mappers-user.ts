// Pure DTO mappers converting Prisma User, AiChannel, QuotaLedger, and SiteBranding rows to @yusan/shared types.
import type {
  AiChannel,
  QuotaLedger as PrismaQuotaLedger,
  SiteBranding as PrismaSiteBranding,
  User as PrismaUser,
} from '@prisma/client';
import {
  ChannelCapabilitiesMetaSchema,
  ChannelCapabilitySchema,
  ChannelDriverSchema,
  ChannelHealthStatusSchema,
  LedgerActionSchema,
  QuotaKindSchema,
  ThemeModeSchema,
  ThemePaletteSchema,
  UserRoleSchema,
  UserStatusSchema,
  type Channel,
  type QuotaLedgerEntry,
  type SiteBranding,
  type UserProfile,
} from '@yusan/shared';
import { z } from 'zod';

const StringArraySchema = z.array(z.string());

export function mapUserProfile(user: PrismaUser): UserProfile {
  const role = UserRoleSchema.safeParse(user.role);
  const status = UserStatusSchema.safeParse(user.status);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: role.success ? role.data : 'USER',
    status: status.success ? status.data : 'ACTIVE',
    videoQuotaRemaining: user.videoQuotaRemaining,
    videoQuotaFrozen: user.videoQuotaFrozen,
    videoQuotaUsed: user.videoQuotaUsed,
    videoQuotaUnlimited: user.videoQuotaUnlimited,
    oralEditQuotaRemaining: user.oralEditQuotaRemaining,
    oralEditQuotaFrozen: user.oralEditQuotaFrozen,
    oralEditQuotaUsed: user.oralEditQuotaUsed,
    oralEditQuotaUnlimited: user.oralEditQuotaUnlimited,
    maxConcurrency: user.maxConcurrency,
    expiresAt: user.expiresAt ? user.expiresAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export function mapChannelDto(row: AiChannel): Channel {
  const capability = ChannelCapabilitySchema.safeParse(row.capability);
  const driver = ChannelDriverSchema.safeParse(row.driver);
  const health = ChannelHealthStatusSchema.safeParse(row.healthStatus);
  const extraModels = StringArraySchema.safeParse(row.extraModels);
  const meta = ChannelCapabilitiesMetaSchema.safeParse(row.capabilitiesMeta);
  return {
    id: row.id,
    capability: capability.success ? capability.data : 'LLM',
    driver: driver.success ? driver.data : 'openai-compat',
    name: row.name,
    baseUrl: row.baseUrl,
    apiKeyMask: row.apiKeyMask,
    modelId: row.modelId,
    extraModels: extraModels.success ? extraModels.data : [],
    capabilitiesMeta: meta.success ? meta.data : ChannelCapabilitiesMetaSchema.parse({}),
    weight: row.weight,
    maxConcurrency: row.maxConcurrency,
    enabled: row.enabled,
    healthStatus: health.success ? health.data : 'UNKNOWN',
    lastLatencyMs: row.lastLatencyMs,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapLedgerDto(
  row: PrismaQuotaLedger & { user?: { username: string } | null },
): QuotaLedgerEntry {
  const action = LedgerActionSchema.safeParse(row.action);
  const quotaKind = QuotaKindSchema.safeParse(row.quotaKind);
  return {
    id: row.id,
    userId: row.userId,
    ...(row.user?.username ? { username: row.user.username } : {}),
    quotaKind: quotaKind.success ? quotaKind.data : 'VIDEO',
    workflowId: row.workflowId,
    oralProjectId: row.oralProjectId,
    action: action.success ? action.data : 'RESERVE',
    deltaVideos: row.deltaVideos,
    balanceAfter: row.balanceAfter,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapSiteBrandingDto(row: PrismaSiteBranding): SiteBranding {
  const themeMode = ThemeModeSchema.safeParse(row.defaultThemeMode);
  const themePalette = ThemePaletteSchema.safeParse(row.defaultThemePalette);
  return {
    siteName: row.siteName,
    siteSubtitle: row.siteSubtitle,
    logoUrl: row.logoUrl,
    defaultThemeMode: themeMode.success ? themeMode.data : 'system',
    defaultThemePalette: themePalette.success ? themePalette.data : 'vermilion',
    footerText: row.footerText,
  };
}
