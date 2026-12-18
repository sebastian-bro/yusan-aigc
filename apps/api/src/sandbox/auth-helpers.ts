// Sandbox authentication, two-role (ADMIN/USER) guards, and single video-count quota helpers.
import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { AuthSession, UserProfile, WorkflowSummary } from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { extractBearerToken } from '../plugins/auth-guard.js';
import { signAccessToken, verifyAccessTokenRaw } from '../services/jwt.js';
import type { SandboxStore, SandboxUser, SandboxWorkflow } from './types.js';

export function toSandboxUserProfile(user: SandboxUser): UserProfile {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    videoQuotaRemaining: user.videoQuotaRemaining,
    videoQuotaFrozen: user.videoQuotaFrozen,
    videoQuotaUsed: user.videoQuotaUsed,
    videoQuotaUnlimited: user.videoQuotaUnlimited,
    maxConcurrency: user.maxConcurrency,
    expiresAt: user.expiresAt,
    createdAt: user.createdAt,
  };
}

export function toSandboxWorkflowSummary(wf: SandboxWorkflow): WorkflowSummary {
  return {
    id: wf.id,
    userId: wf.userId,
    title: wf.title,
    status: wf.status,
    structureMode: wf.structureMode,
    aspectRatio: wf.aspectRatio,
    clipDurationSec: wf.clipDurationSec,
    targetDurationSec: wf.targetDurationSec,
    progress: wf.progress,
    coverUrl: wf.coverUrl,
    finalVideoUrl: wf.finalVideoUrl,
    videoCostCount: wf.videoCostCount,
    refundedCount: wf.refundedCount,
    parentWorkflowId: wf.parentWorkflowId,
    unseen: wf.unseen,
    starred: wf.starred,
    createdAt: wf.createdAt,
    updatedAt: wf.updatedAt,
  };
}

export function createSandboxSession(store: SandboxStore, user: SandboxUser): AuthSession {
  const signed = signAccessToken(
    { userId: user.id, role: user.role, sessionVersion: user.sessionVersion },
    store.jwtSecret,
    86400 * 7,
  );
  return {
    accessToken: signed.token,
    expiresAt: signed.expiresAt.toISOString(),
    user: toSandboxUserProfile(user),
  };
}

export function requireSandboxAuth(
  store: SandboxStore,
  request: FastifyRequest,
): { user: SandboxUser; token: string } {
  const token = extractBearerToken(request);
  if (!token) throw new AppError('UNAUTHORIZED');
  const claims = verifyAccessTokenRaw(token, store.jwtSecret);
  if (store.revokedTokens.has(claims.jti) || claims.iat * 1000 < store.globalRevokedBefore) {
    throw new AppError('TOKEN_EXPIRED', '登录会话已失效，请重新登录。');
  }
  const user = store.users.get(claims.sub);
  if (!user) throw new AppError('UNAUTHORIZED');
  if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
  if (claims.sv !== user.sessionVersion) {
    throw new AppError('TOKEN_EXPIRED', '登录会话已失效，请重新登录。');
  }
  return { user, token };
}

export function requireSandboxAdmin(
  store: SandboxStore,
  request: FastifyRequest,
): { user: SandboxUser; token: string } {
  const ctx = requireSandboxAuth(store, request);
  if (ctx.user.role !== 'ADMIN') throw new AppError('ADMIN_ONLY');
  return ctx;
}

export function reserveSandboxVideos(
  store: SandboxStore,
  user: SandboxUser,
  count: number,
  reason: string,
  workflowId: string | null = null,
): void {
  const safeCount = Math.max(1, Math.trunc(count));
  if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_SUSPENDED');
  if (user.expiresAt && new Date(user.expiresAt).getTime() <= Date.now()) {
    throw new AppError('ACCOUNT_EXPIRED');
  }
  const activeCount = Array.from(store.workflows.values()).filter(
    (w) => w.userId === user.id && (w.status === 'QUEUED' || w.status === 'PROCESSING'),
  ).length;
  if (activeCount >= user.maxConcurrency) throw new AppError('CONCURRENCY_LIMIT_REACHED');
  if (!user.videoQuotaUnlimited && user.videoQuotaRemaining < safeCount) {
    throw new AppError('QUOTA_INSUFFICIENT');
  }
  if (!user.videoQuotaUnlimited) user.videoQuotaRemaining -= safeCount;
  user.videoQuotaFrozen += safeCount;
  store.ledgers.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    username: user.username,
    workflowId,
    action: 'RESERVE',
    deltaVideos: user.videoQuotaUnlimited ? 0 : -safeCount,
    balanceAfter: user.videoQuotaRemaining,
    reason,
    createdAt: new Date().toISOString(),
  });
}

export function commitSandboxVideos(
  store: SandboxStore,
  user: SandboxUser,
  count: number,
  reason: string,
  workflowId: string | null = null,
): void {
  const settled = Math.min(user.videoQuotaFrozen, Math.max(0, Math.trunc(count)));
  user.videoQuotaFrozen -= settled;
  user.videoQuotaUsed += settled;
  store.ledgers.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    username: user.username,
    workflowId,
    action: 'SETTLE',
    deltaVideos: 0,
    balanceAfter: user.videoQuotaRemaining,
    reason,
    createdAt: new Date().toISOString(),
  });
}

export function refundSandboxVideos(
  store: SandboxStore,
  user: SandboxUser,
  count: number,
  reason: string,
  workflowId: string | null = null,
): void {
  const refunded = Math.min(user.videoQuotaFrozen, Math.max(0, Math.trunc(count)));
  user.videoQuotaFrozen -= refunded;
  if (!user.videoQuotaUnlimited) user.videoQuotaRemaining += refunded;
  store.ledgers.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    userId: user.id,
    username: user.username,
    workflowId,
    action: 'REFUND',
    deltaVideos: user.videoQuotaUnlimited ? 0 : refunded,
    balanceAfter: user.videoQuotaRemaining,
    reason,
    createdAt: new Date().toISOString(),
  });
}
