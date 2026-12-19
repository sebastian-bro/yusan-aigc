// Maps AI-hub, FFmpeg, and worker runtime errors to canonical @yusan/shared Chinese error codes.
import { isAiHubError, type AiHubErrorCode } from '@yusan/ai-hub';
import { getErrorMessageZh, type ErrorCode } from '@yusan/shared';

export interface ClassifiedWorkerError {
  errorCode: ErrorCode;
  messageZh: string;
  detail: string;
}

const AI_HUB_ERROR_MAP: Readonly<Record<AiHubErrorCode, ErrorCode>> = {
  NO_AVAILABLE_CHANNEL: 'CHANNEL_UNAVAILABLE',
  ALL_CHANNELS_UNHEALTHY: 'NO_HEALTHY_CHANNEL',
  ALL_ATTEMPTS_FAILED: 'UPSTREAM_PROVIDER_ERROR',
  UNSUPPORTED_CAPABILITY: 'CHANNEL_UNAVAILABLE',
  UNKNOWN_DRIVER: 'CHANNEL_NOT_FOUND',
  UPSTREAM_RATE_LIMITED: 'UPSTREAM_PROVIDER_ERROR',
  UPSTREAM_SERVER_ERROR: 'UPSTREAM_PROVIDER_ERROR',
  UPSTREAM_TIMEOUT: 'UPSTREAM_TIMEOUT',
  UPSTREAM_AUTH_ERROR: 'UPSTREAM_PROVIDER_ERROR',
  UPSTREAM_BAD_REQUEST: 'UPSTREAM_PROVIDER_ERROR',
  UPSTREAM_PROTOCOL_ERROR: 'UPSTREAM_PROVIDER_ERROR',
  CRYPTO_INVALID_KEY: 'INTERNAL_ERROR',
  CRYPTO_DECRYPT_FAILED: 'INTERNAL_ERROR',
  SSRF_BLOCKED: 'VALIDATION_ERROR',
  RESPONSE_TOO_LARGE: 'UPSTREAM_PROVIDER_ERROR',
  INVALID_CONFIG: 'VALIDATION_ERROR',
};

export function isAuxiliaryChannelUnavailable(error: unknown): boolean {
  return (
    isAiHubError(error) &&
    (error.code === 'NO_AVAILABLE_CHANNEL' || error.code === 'ALL_CHANNELS_UNHEALTHY')
  );
}

export function classifyWorkerError(error: unknown): ClassifiedWorkerError {
  if (isAiHubError(error)) {
    const errorCode = AI_HUB_ERROR_MAP[error.code] ?? 'INTERNAL_ERROR';
    return {
      errorCode,
      messageZh: getErrorMessageZh(errorCode),
      detail: error.message,
    };
  }
  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (lower.includes('timeout') || lower.includes('timed out')) {
      return {
        errorCode: 'UPSTREAM_TIMEOUT',
        messageZh: getErrorMessageZh('UPSTREAM_TIMEOUT'),
        detail: error.message,
      };
    }
    return {
      errorCode: 'INTERNAL_ERROR',
      messageZh: getErrorMessageZh('INTERNAL_ERROR'),
      detail: error.message,
    };
  }
  return {
    errorCode: 'INTERNAL_ERROR',
    messageZh: getErrorMessageZh('INTERNAL_ERROR'),
    detail: '未知任务执行异常',
  };
}
