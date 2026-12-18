// Actionable Chinese error mapper backed by @yusan/shared ERROR_MESSAGES_ZH.
import {
  ERROR_MESSAGES_ZH,
  getErrorMessageZh,
  isErrorCode,
  type ErrorCode,
} from '@yusan/shared';

export class ApiClientError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly messageZh: string;
  public readonly details?: unknown;

  constructor(code: ErrorCode, status: number, messageZh?: string, details?: unknown) {
    const resolved = messageZh || getErrorMessageZh(code);
    super(resolved);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.messageZh = resolved;
    this.details = details;
  }
}

export function mapHttpStatusToErrorCode(status: number): ErrorCode {
  if (status === 400 || status === 422) return 'VALIDATION_ERROR';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 413) return 'UPLOAD_FILE_TOO_LARGE';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 503 || status === 502) return 'SERVICE_UNAVAILABLE';
  if (status === 504) return 'UPSTREAM_TIMEOUT';
  return 'INTERNAL_ERROR';
}

export function extractErrorCode(payload: unknown, fallbackStatus = 500): ErrorCode {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const errObj = (payload as { error?: unknown }).error;
    if (errObj && typeof errObj === 'object' && 'code' in errObj) {
      const candidate = (errObj as { code?: unknown }).code;
      if (isErrorCode(candidate)) {
        return candidate;
      }
    }
  }
  return mapHttpStatusToErrorCode(fallbackStatus);
}

export function resolveFriendlyErrorZh(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.messageZh;
  }
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (isErrorCode(code)) {
      return getErrorMessageZh(code);
    }
  }
  if (error instanceof TypeError) {
    return '网络连接异常，请检查网络或服务状态后重试。';
  }
  return ERROR_MESSAGES_ZH.INTERNAL_ERROR;
}
