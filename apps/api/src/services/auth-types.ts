// Simplified two-role (ADMIN/USER) authentication repository ports and token revocation store.
import type { SiteBranding, UserProfile, UserRole, UserStatus } from '@yusan/shared';

export interface AuthUserRecord {
  id: string;
  username: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  sessionVersion: number;
  videoQuotaRemaining: number;
  videoQuotaFrozen: number;
  videoQuotaUsed: number;
  videoQuotaUnlimited: boolean;
  oralEditQuotaRemaining: number;
  oralEditQuotaFrozen: number;
  oralEditQuotaUsed: number;
  oralEditQuotaUnlimited: boolean;
  maxConcurrency: number;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface SiteBrandingRecord extends SiteBranding {
  initialized: boolean;
}

export interface InitializeAdminParams {
  username: string;
  displayName: string;
  passwordHash: string;
  siteName: string;
  logoUrl: string | null;
}

export interface AuthRepository {
  getSiteBranding(): Promise<SiteBrandingRecord>;
  findUserByUsername(username: string): Promise<AuthUserRecord | null>;
  findUserById(userId: string): Promise<AuthUserRecord | null>;
  initializeAdminAccount(params: InitializeAdminParams): Promise<AuthUserRecord>;
  updateUserPassword(userId: string, passwordHash: string): Promise<void>;
  incrementSessionVersion(userId: string): Promise<number>;
}

export interface TokenRevocationStore {
  isRevoked(jti: string, issuedAtSec?: number): Promise<boolean>;
  revoke(jti: string, ttlSeconds: number): Promise<void>;
}

export function toPublicUserProfile(record: AuthUserRecord): UserProfile {
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    role: record.role,
    status: record.status,
    videoQuotaRemaining: record.videoQuotaRemaining,
    videoQuotaFrozen: record.videoQuotaFrozen,
    videoQuotaUsed: record.videoQuotaUsed,
    videoQuotaUnlimited: record.videoQuotaUnlimited,
    oralEditQuotaRemaining: record.oralEditQuotaRemaining,
    oralEditQuotaFrozen: record.oralEditQuotaFrozen,
    oralEditQuotaUsed: record.oralEditQuotaUsed,
    oralEditQuotaUnlimited: record.oralEditQuotaUnlimited,
    maxConcurrency: record.maxConcurrency,
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
  };
}
