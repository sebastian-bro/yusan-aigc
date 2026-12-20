// Offline unit tests for AuthService, v0.1.0 bootstrap, and sessionVersion immediate revocation.
import { APP_VERSION, DEFAULT_SITE_NAME, DEFAULT_SITE_SUBTITLE } from '@yusan/shared';
import { describe, expect, it } from 'vitest';
import type {
  AuthRepository,
  AuthUserRecord,
  InitializeAdminParams,
  SiteBrandingRecord,
  TokenRevocationStore,
} from '../src/services/auth-types.js';
import { AuthService } from '../src/services/auth.service.js';

class InMemoryAuthHarness {
  public branding: SiteBrandingRecord = {
    initialized: false,
    siteName: DEFAULT_SITE_NAME,
    siteSubtitle: DEFAULT_SITE_SUBTITLE,
    logoUrl: null,
    defaultThemeMode: 'system',
    defaultThemePalette: 'vermilion',
    footerText: '',
  };
  public readonly users = new Map<string, AuthUserRecord>();
  public readonly revoked = new Set<string>();
  private seq = 1;

  createService(): AuthService {
    const repo: AuthRepository = {
      getSiteBranding: async () => ({ ...this.branding }),
      findUserByUsername: async (username) => {
        for (const u of this.users.values()) {
          if (u.username === username) return { ...u };
        }
        return null;
      },
      findUserById: async (id) => {
        const u = this.users.get(id);
        return u ? { ...u } : null;
      },
      initializeAdminAccount: async (params: InitializeAdminParams) => {
        const id = `usr_${this.seq++}`;
        const user: AuthUserRecord = {
          id,
          username: params.username,
          displayName: params.displayName,
          passwordHash: params.passwordHash,
          role: 'ADMIN',
          status: 'ACTIVE',
          sessionVersion: 1,
          videoQuotaRemaining: 0,
          videoQuotaFrozen: 0,
          videoQuotaUsed: 0,
          videoQuotaUnlimited: true,
          oralEditQuotaRemaining: 0,
          oralEditQuotaFrozen: 0,
          oralEditQuotaUsed: 0,
          oralEditQuotaUnlimited: true,
          maxConcurrency: 10,
          expiresAt: null,
          createdAt: new Date(),
        };
        this.users.set(id, user);
        this.branding.initialized = true;
        this.branding.siteName = params.siteName;
        this.branding.logoUrl = params.logoUrl;
        return user;
      },
      updateUserPassword: async (id, hash) => {
        const u = this.users.get(id);
        if (u) {
          u.passwordHash = hash;
          u.sessionVersion += 1;
        }
      },
      incrementSessionVersion: async (id) => {
        const u = this.users.get(id);
        if (!u) return 1;
        u.sessionVersion += 1;
        return u.sessionVersion;
      },
    };
    const revStore: TokenRevocationStore = {
      isRevoked: async (jti) => this.revoked.has(jti),
      revoke: async (jti) => {
        this.revoked.add(jti);
      },
    };
    return new AuthService(repo, revStore, {
      jwtSecret: 'test_placeholder_jwt_secret_key_for_unit_tests',
      jwtExpiresInSeconds: 3600,
    });
  }
}

describe('AuthService (Login-Only ADMIN/USER + sessionVersion revocation)', () => {
  it('initializes admin once, returns version 0.1.0 on bootstrap, and rejects duplicate setup', async () => {
    const harness = new InMemoryAuthHarness();
    const auth = harness.createService();

    const before = await auth.getBootstrapConfig();
    expect(before.initialized).toBe(false);
    expect(before.version).toBe(APP_VERSION);

    const session = await auth.initializeSystem({
      adminUsername: 'admin',
      adminPassword: 'AdminPassword123',
      adminDisplayName: '系统管理员',
      siteName: '星辰智造 AI',
      logoUrl: '/api/v1/media/files/branding/logo-11111111-1111-1111-1111-111111111111.png',
    });
    expect(session.user.role).toBe('ADMIN');
    expect(session.user.videoQuotaUnlimited).toBe(true);

    const after = await auth.getBootstrapConfig();
    expect(after.initialized).toBe(true);
    expect(after.version).toBe(APP_VERSION);
    expect(after.branding.siteName).toBe('星辰智造 AI');

    await expect(
      auth.initializeSystem({
        adminUsername: 'admin2',
        adminPassword: 'AdminPassword123',
        adminDisplayName: '重复初始化',
        siteName: DEFAULT_SITE_NAME,
      }),
    ).rejects.toMatchObject({ code: 'SYSTEM_ALREADY_INITIALIZED' });
  });

  it('immediately revokes old JWTs on password change and logout via server-side sessionVersion', async () => {
    const harness = new InMemoryAuthHarness();
    const auth = harness.createService();
    const init = await auth.initializeSystem({
      adminUsername: 'admin',
      adminPassword: 'OldPassword123',
      adminDisplayName: '系统管理员',
      siteName: DEFAULT_SITE_NAME,
    });

    const verifiedBefore = await auth.verifyAccessToken(init.accessToken);
    expect(verifiedBefore.user.sessionVersion).toBe(1);

    await auth.changePassword(init.user.id, {
      currentPassword: 'OldPassword123',
      newPassword: 'NewPassword456',
    });
    await expect(auth.verifyAccessToken(init.accessToken)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });

    const sessionA = await auth.login('admin', 'NewPassword456');
    const sessionB = await auth.login('admin', 'NewPassword456');
    await auth.logout(sessionA.accessToken);
    await expect(auth.verifyAccessToken(sessionA.accessToken)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
    await expect(auth.verifyAccessToken(sessionB.accessToken)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    });
  });
});
