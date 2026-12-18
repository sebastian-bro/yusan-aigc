// RFC 7519 HS256 JWT signer and constant-time verifier using Node native crypto.
import crypto from 'node:crypto';
import type { UserRole } from '@yusan/shared';
import { AppError } from '../lib/errors.js';

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  sv: number;
  jti: string;
  iat: number;
  exp: number;
}

export interface SignedTokenResult {
  token: string;
  jti: string;
  expiresAt: Date;
}

function encodeBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function decodeBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const rem = padded.length % 4;
  const suffix = rem === 0 ? '' : '='.repeat(4 - rem);
  return Buffer.from(padded + suffix, 'base64').toString('utf8');
}

function computeSignature(signingInput: string, secret: string): string {
  const digest = crypto.createHmac('sha256', secret).update(signingInput).digest();
  return encodeBase64Url(digest);
}

export function signAccessToken(
  payload: { userId: string; role: UserRole; sessionVersion: number },
  secret: string,
  expiresInSeconds: number,
  nowMs = Date.now(),
): SignedTokenResult {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.max(60, expiresInSeconds);
  const jti = crypto.randomUUID();
  const header = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = encodeBase64Url(
    JSON.stringify({
      sub: payload.userId,
      role: payload.role,
      sv: payload.sessionVersion,
      jti,
      iat,
      exp,
    }),
  );
  const signingInput = `${header}.${body}`;
  const signature = computeSignature(signingInput, secret);
  return {
    token: `${signingInput}.${signature}`,
    jti,
    expiresAt: new Date(exp * 1000),
  };
}

function parseClaimsJson(raw: string): AccessTokenClaims {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) throw new AppError('UNAUTHORIZED');
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.sub !== 'string' ||
    (obj.role !== 'ADMIN' && obj.role !== 'USER') ||
    typeof obj.sv !== 'number' ||
    !Number.isInteger(obj.sv) ||
    obj.sv < 1 ||
    typeof obj.jti !== 'string' ||
    typeof obj.iat !== 'number' ||
    typeof obj.exp !== 'number'
  ) {
    throw new AppError('UNAUTHORIZED');
  }
  return { sub: obj.sub, role: obj.role, sv: obj.sv, jti: obj.jti, iat: obj.iat, exp: obj.exp };
}

export function verifyAccessTokenRaw(
  token: string,
  secret: string,
  nowMs = Date.now(),
): AccessTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AppError('UNAUTHORIZED');
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) throw new AppError('UNAUTHORIZED');
  const expectedSig = computeSignature(`${headerPart}.${payloadPart}`, secret);
  const actualBuf = Buffer.from(sigPart);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    throw new AppError('UNAUTHORIZED');
  }
  let claims: AccessTokenClaims;
  try {
    claims = parseClaimsJson(decodeBase64Url(payloadPart));
  } catch {
    throw new AppError('UNAUTHORIZED');
  }
  if (claims.exp <= Math.floor(nowMs / 1000)) throw new AppError('TOKEN_EXPIRED');
  return claims;
}
