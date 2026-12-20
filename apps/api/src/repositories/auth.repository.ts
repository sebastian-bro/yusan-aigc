// Prisma and Redis implementations of AuthRepository and TokenRevocationStore.
import type { PrismaClient, User as PrismaUser } from '@prisma/client';
import {
  DEFAULT_SITE_NAME,
  DEFAULT_SITE_SUBTITLE,
  runSerializedDbWrite,
  ThemeModeSchema,
  ThemePaletteSchema,
  UserRoleSchema,
  UserStatusSchema,
} from '@yusan/shared';
import type { RedisStore } from '../lib/redis.js';
import type {
  AuthRepository,
  AuthUserRecord,
  InitializeAdminParams,
  SiteBrandingRecord,
  TokenRevocationStore,
} from '../services/auth-types.js';

function mapUserRecord(user: PrismaUser): AuthUserRecord {
  const role = UserRoleSchema.safeParse(user.role);
  const status = UserStatusSchema.safeParse(user.status);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    passwordHash: user.passwordHash,
    role: role.success ? role.data : 'USER',
    status: status.success ? status.data : 'ACTIVE',
    sessionVersion: user.sessionVersion,
    videoQuotaRemaining: user.videoQuotaRemaining,
    videoQuotaFrozen: user.videoQuotaFrozen,
    videoQuotaUsed: user.videoQuotaUsed,
    videoQuotaUnlimited: user.videoQuotaUnlimited,
    oralEditQuotaRemaining: user.oralEditQuotaRemaining,
    oralEditQuotaFrozen: user.oralEditQuotaFrozen,
    oralEditQuotaUsed: user.oralEditQuotaUsed,
    oralEditQuotaUnlimited: user.oralEditQuotaUnlimited,
    maxConcurrency: user.maxConcurrency,
    expiresAt: user.expiresAt,
    createdAt: user.createdAt,
  };
}

export class PrismaAuthRepository implements AuthRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async getSiteBranding(): Promise<SiteBrandingRecord> {
    const row = await this.prisma.siteBranding.findUnique({ where: { id: 'default' } });
    if (!row) {
      return {
        initialized: false,
        siteName: DEFAULT_SITE_NAME,
        siteSubtitle: DEFAULT_SITE_SUBTITLE,
        logoUrl: null,
        defaultThemeMode: 'system',
        defaultThemePalette: 'vermilion',
        footerText: '',
      };
    }
    const mode = ThemeModeSchema.safeParse(row.defaultThemeMode);
    const palette = ThemePaletteSchema.safeParse(row.defaultThemePalette);
    return {
      initialized: row.initialized,
      siteName: row.siteName,
      siteSubtitle: row.siteSubtitle,
      logoUrl: row.logoUrl,
      defaultThemeMode: mode.success ? mode.data : 'system',
      defaultThemePalette: palette.success ? palette.data : 'vermilion',
      footerText: row.footerText,
    };
  }

  async findUserByUsername(username: string): Promise<AuthUserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { username } });
    return user ? mapUserRecord(user) : null;
  }

  async findUserById(userId: string): Promise<AuthUserRecord | null> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    return user ? mapUserRecord(user) : null;
  }

  async initializeAdminAccount(params: InitializeAdminParams): Promise<AuthUserRecord> {
    const created = await runSerializedDbWrite(this.prisma, () =>
      this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            username: params.username,
            displayName: params.displayName,
            passwordHash: params.passwordHash,
            role: 'ADMIN',
            status: 'ACTIVE',
            videoQuotaRemaining: 0,
            videoQuotaUnlimited: true,
            oralEditQuotaRemaining: 0,
            oralEditQuotaUnlimited: true,
            maxConcurrency: 10,
          },
        });
        await tx.siteBranding.upsert({
          where: { id: 'default' },
          update: {
            initialized: true,
            siteName: params.siteName,
            ...(params.logoUrl !== null ? { logoUrl: params.logoUrl } : {}),
          },
          create: {
            id: 'default',
            initialized: true,
            siteName: params.siteName,
            siteSubtitle: DEFAULT_SITE_SUBTITLE,
            logoUrl: params.logoUrl,
            defaultThemeMode: 'system',
            defaultThemePalette: 'vermilion',
            footerText: `${params.siteName} · ${DEFAULT_SITE_SUBTITLE}`,
          },
        });
        return user;
      }),
    );
    return mapUserRecord(created);
  }

  async updateUserPassword(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
  }

  async incrementSessionVersion(userId: string): Promise<number> {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
      select: { sessionVersion: true },
    });
    return updated.sessionVersion;
  }
}

export class RedisRevocationStore implements TokenRevocationStore {
  private readonly redis: RedisStore;

  constructor(redis: RedisStore) {
    this.redis = redis;
  }

  async isRevoked(jti: string, issuedAtSec?: number): Promise<boolean> {
    if ((await this.redis.get(`revoked:${jti}`)) !== null) return true;
    const globalBefore = await this.redis.get('auth:global_revoked_before');
    if (globalBefore && issuedAtSec !== undefined) {
      const cutoff = Number(globalBefore);
      if (Number.isFinite(cutoff) && issuedAtSec * 1000 < cutoff) return true;
    }
    return false;
  }

  async revoke(jti: string, ttlSeconds: number): Promise<void> {
    await this.redis.setEx(`revoked:${jti}`, Math.max(1, ttlSeconds), '1');
  }
}
