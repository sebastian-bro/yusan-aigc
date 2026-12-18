// Login-only authentication, first-boot setup, JWT verification/revocation, and password change service.
import type {
  AuthSession,
  ChangePasswordInput,
  InitSetupInput,
  PublicBootstrapConfig,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { toPublicBootstrapDto } from '../lib/public-projections.js';
import {
  toPublicUserProfile,
  type AuthRepository,
  type AuthUserRecord,
  type TokenRevocationStore,
} from './auth-types.js';
import { signAccessToken, verifyAccessTokenRaw } from './jwt.js';
import { hashPassword, verifyPassword } from './password.js';

export interface AuthServiceOptions {
  jwtSecret: string;
  jwtExpiresInSeconds: number;
  now?: () => number;
}

export interface VerifiedSession {
  user: AuthUserRecord;
  jti: string;
  exp: number;
}

export class AuthService {
  private readonly repo: AuthRepository;
  private readonly revocationStore: TokenRevocationStore;
  private readonly jwtSecret: string;
  private readonly jwtExpiresInSeconds: number;
  private readonly now: () => number;

  constructor(
    repo: AuthRepository,
    revocationStore: TokenRevocationStore,
    options: AuthServiceOptions,
  ) {
    this.repo = repo;
    this.revocationStore = revocationStore;
    this.jwtSecret = options.jwtSecret;
    this.jwtExpiresInSeconds = options.jwtExpiresInSeconds;
    this.now = options.now ?? (() => Date.now());
  }

  async getBootstrapConfig(): Promise<PublicBootstrapConfig> {
    const cfg = await this.repo.getSiteBranding();
    return toPublicBootstrapDto(cfg.initialized, cfg);
  }

  async initializeSystem(input: InitSetupInput): Promise<AuthSession> {
    const cfg = await this.repo.getSiteBranding();
    if (cfg.initialized) throw new AppError('SYSTEM_ALREADY_INITIALIZED');
    const username = input.adminUsername.trim().toLowerCase();
    if (await this.repo.findUserByUsername(username)) {
      throw new AppError('USERNAME_TAKEN');
    }
    const passwordHash = await hashPassword(input.adminPassword);
    const created = await this.repo.initializeAdminAccount({
      username,
      displayName: input.adminDisplayName.trim(),
      passwordHash,
      siteName: input.siteName.trim(),
      logoUrl: input.logoUrl ?? null,
    });
    return this.buildSession(created);
  }

  async login(username: string, password: string): Promise<AuthSession> {
    const user = await this.repo.findUserByUsername(username.trim().toLowerCase());
    if (!user) throw new AppError('INVALID_CREDENTIALS');
    if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw new AppError('INVALID_CREDENTIALS');
    }
    return this.buildSession(user);
  }

  async logout(token: string): Promise<void> {
    const claims = verifyAccessTokenRaw(token, this.jwtSecret, this.now());
    const remainingSeconds = Math.max(1, claims.exp - Math.floor(this.now() / 1000));
    await Promise.all([
      this.revocationStore.revoke(claims.jti, remainingSeconds),
      this.repo.incrementSessionVersion(claims.sub),
    ]);
  }

  async verifyAccessToken(token: string): Promise<VerifiedSession> {
    const claims = verifyAccessTokenRaw(token, this.jwtSecret, this.now());
    if (await this.revocationStore.isRevoked(claims.jti, claims.iat)) {
      throw new AppError('TOKEN_EXPIRED', '登录会话已失效，请重新登录。');
    }
    const user = await this.repo.findUserById(claims.sub);
    if (!user) throw new AppError('UNAUTHORIZED');
    if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
    if (claims.sv !== user.sessionVersion) {
      throw new AppError('TOKEN_EXPIRED', '登录会话已失效，请重新登录。');
    }
    return { user, jti: claims.jti, exp: claims.exp };
  }

  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new AppError('UNAUTHORIZED');
    if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
      throw new AppError('PASSWORD_MISMATCH');
    }
    await this.repo.updateUserPassword(userId, await hashPassword(input.newPassword));
  }

  private buildSession(user: AuthUserRecord): AuthSession {
    const signed = signAccessToken(
      { userId: user.id, role: user.role, sessionVersion: user.sessionVersion },
      this.jwtSecret,
      this.jwtExpiresInSeconds,
      this.now(),
    );
    return {
      accessToken: signed.token,
      expiresAt: signed.expiresAt.toISOString(),
      user: toPublicUserProfile(user),
    };
  }
}
