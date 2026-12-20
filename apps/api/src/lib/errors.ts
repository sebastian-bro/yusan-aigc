// Typed domain application error mapping @yusan/shared ErrorCode values to HTTP status codes.
import { getErrorMessageZh, type ErrorCode } from '@yusan/shared';

const ERROR_STATUS_MAP: Record<ErrorCode, number> = {
  INTERNAL_ERROR: 500,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  SERVICE_UNAVAILABLE: 503,
  UNAUTHORIZED: 401,
  TOKEN_EXPIRED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  CSRF_ORIGIN_FORBIDDEN: 403,
  ADMIN_ONLY: 403,
  ACCOUNT_SUSPENDED: 403,
  ACCOUNT_EXPIRED: 403,
  PASSWORD_MISMATCH: 400,
  USER_NOT_FOUND: 404,
  USERNAME_TAKEN: 409,
  QUOTA_INSUFFICIENT: 402,
  QUOTA_RESERVATION_CONFLICT: 409,
  CONCURRENCY_LIMIT_REACHED: 429,
  CHANNEL_NOT_FOUND: 404,
  CHANNEL_UNAVAILABLE: 503,
  NO_HEALTHY_CHANNEL: 503,
  UPSTREAM_PROVIDER_ERROR: 502,
  UPSTREAM_TIMEOUT: 504,
  CHANNEL_CONNECTIVITY_FAILED: 502,
  UPLOAD_FILE_TOO_LARGE: 413,
  UPLOAD_INVALID_FORMAT: 400,
  UPLOAD_MAGIC_MISMATCH: 400,
  ASSET_NOT_FOUND: 404,
  VOICE_CLONE_FAILED: 502,
  VOICE_NOT_FOUND: 404,
  WORKFLOW_NOT_FOUND: 404,
  WORKFLOW_INVALID_STATE: 409,
  JOB_NOT_FOUND: 404,
  TEMPLATE_NOT_FOUND: 404,
  MENU_ITEM_NOT_FOUND: 404,
  COMPILATION_FAILED: 422,
  PURGE_CONFIRMATION_INVALID: 400,
  PURGE_IN_PROGRESS: 409,
  SYSTEM_ALREADY_INITIALIZED: 409,
  SYSTEM_NOT_INITIALIZED: 503,
  ORAL_QUOTA_INSUFFICIENT: 402,
  ORAL_PRESET_NOT_FOUND: 404,
  ORAL_PROJECT_NOT_FOUND: 404,
  ORAL_CHANNEL_REQUIRED: 503,
  VIDEO_ANALYZE_FAILED: 422,
};

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(message ?? getErrorMessageZh(code));
    this.name = 'AppError';
    this.code = code;
    this.statusCode = ERROR_STATUS_MAP[code] ?? 500;
    this.details = details;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
