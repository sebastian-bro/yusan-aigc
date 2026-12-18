// Typed error definitions and retryability classification for @yusan/ai-hub.
import type { RoutingAttempt } from './types.js';

export type AiHubErrorCode =
  | 'NO_AVAILABLE_CHANNEL'
  | 'ALL_CHANNELS_UNHEALTHY'
  | 'ALL_ATTEMPTS_FAILED'
  | 'UNSUPPORTED_CAPABILITY'
  | 'UNKNOWN_DRIVER'
  | 'UPSTREAM_RATE_LIMITED'
  | 'UPSTREAM_SERVER_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_AUTH_ERROR'
  | 'UPSTREAM_BAD_REQUEST'
  | 'UPSTREAM_PROTOCOL_ERROR'
  | 'CRYPTO_INVALID_KEY'
  | 'CRYPTO_DECRYPT_FAILED'
  | 'SSRF_BLOCKED'
  | 'RESPONSE_TOO_LARGE'
  | 'INVALID_CONFIG';

export interface AiHubErrorOptions {
  retryable?: boolean;
  statusCode?: number;
  channelId?: string;
  attempts?: RoutingAttempt[];
  cause?: unknown;
}

export class AiHubError extends Error {
  readonly code: AiHubErrorCode;
  readonly retryable: boolean;
  readonly statusCode?: number;
  readonly channelId?: string;
  readonly attempts?: RoutingAttempt[];

  constructor(code: AiHubErrorCode, message: string, options: AiHubErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AiHubError';
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.statusCode = options.statusCode;
    this.channelId = options.channelId;
    this.attempts = options.attempts;
  }
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function isAiHubError(value: unknown): value is AiHubError {
  return value instanceof AiHubError;
}

export function isRetryableError(error: unknown): boolean {
  if (isAiHubError(error)) {
    return error.retryable;
  }
  if (error instanceof Error) {
    return error.name === 'AbortError' || error.name === 'TimeoutError' || error.name === 'TypeError';
  }
  return false;
}

export function normalizeUpstreamError(error: unknown, channelId: string): AiHubError {
  if (isAiHubError(error)) {
    if (error.channelId !== undefined) {
      return error;
    }
    return new AiHubError(error.code, error.message, {
      retryable: error.retryable,
      statusCode: error.statusCode,
      channelId,
      cause: error,
    });
  }
  const message = error instanceof Error ? error.message : '未知上游请求异常';
  const retryable = isRetryableError(error);
  const code: AiHubErrorCode = retryable ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_PROTOCOL_ERROR';
  return new AiHubError(code, message, { retryable, channelId, cause: error });
}
