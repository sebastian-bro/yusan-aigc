// Shared HTTP transport, SSRF-guarded fetch, timeout control, and upstream error classification.
import { AiHubError, isRetryableHttpStatus } from '../errors.js';
import {
  ResponseSizeExceededError,
  SsrfBlockedError,
  safeFetch,
  type SafeFetchResponse,
} from '../http-guard.js';
import type { ChannelConfig, DriverConnectivityResult } from '../types.js';
import { isRecord, readString } from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

export const DEFAULT_TIMEOUT_MS = 60_000;
const HEALTH_TIMEOUT_MS = 10_000;

export function buildEndpointUrl(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.trim();
  if (trimmedBase.length === 0) {
    throw new AiHubError('INVALID_CONFIG', '渠道缺少有效的 baseUrl 配置');
  }
  const normalizedBase = trimmedBase.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (/\/v1$/i.test(normalizedBase) && /^\/v1(?:\/|$)/i.test(normalizedPath)) {
    return `${normalizedBase}${normalizedPath.slice(3)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

export function buildAuthHeaders(
  channel: ChannelConfig,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  };
  if (channel.apiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${channel.apiKey.trim()}`;
  }
  const customHeaders = channel.extraConfig?.headers;
  if (isRecord(customHeaders)) {
    for (const [key, value] of Object.entries(customHeaders)) {
      if (typeof value === 'string') {
        headers[key] = value;
      }
    }
  }
  return headers;
}

export function createTimeoutController(
  timeoutMs: number,
  parentSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeoutMs);
  const onParentAbort = (): void => controller.abort(parentSignal?.reason);
  if (parentSignal !== undefined) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: (): void => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

export function classifyHttpError(status: number, channelId: string, detail: string): AiHubError {
  const suffix = detail.length > 0 ? `: ${detail.slice(0, 200)}` : '';
  if (status === 429) {
    return new AiHubError('UPSTREAM_RATE_LIMITED', `上游限流(429)${suffix}`, {
      retryable: true,
      statusCode: status,
      channelId,
    });
  }
  if (status === 401 || status === 403) {
    return new AiHubError('UPSTREAM_AUTH_ERROR', `上游鉴权失败(${status})${suffix}`, {
      retryable: false,
      statusCode: status,
      channelId,
    });
  }
  if (status >= 500 || status === 408) {
    return new AiHubError('UPSTREAM_SERVER_ERROR', `上游服务异常(${status})${suffix}`, {
      retryable: isRetryableHttpStatus(status),
      statusCode: status,
      channelId,
    });
  }
  return new AiHubError('UPSTREAM_BAD_REQUEST', `上游请求参数错误(${status})${suffix}`, {
    retryable: false,
    statusCode: status,
    channelId,
  });
}

export async function readErrorDetail(response: SafeFetchResponse): Promise<string> {
  try {
    const text = await response.text();
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed)) {
      const nestedError = parsed.error;
      if (isRecord(nestedError)) {
        return readString(nestedError, 'message') ?? text;
      }
      return readString(parsed, 'message') ?? text;
    }
    return text;
  } catch {
    return response.statusText;
  }
}

export interface JsonRequestParams {
  channel: ChannelConfig;
  path: string;
  method: 'GET' | 'POST';
  body?: unknown;
  options?: DriverExecutionOptions;
}

export function buildGuardOptions(
  signal: AbortSignal,
  options?: DriverExecutionOptions,
): {
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
  maxResponseBytes?: number;
  allowPrivateHosts?: boolean;
  dnsLookup?: DriverExecutionOptions['dnsLookup'];
} {
  return {
    signal,
    fetchImpl: options?.fetchImpl,
    maxResponseBytes: options?.maxResponseBytes,
    allowPrivateHosts: options?.allowPrivateHosts,
    dnsLookup: options?.dnsLookup,
  };
}

export async function requestJson(params: JsonRequestParams): Promise<Record<string, unknown>> {
  const timeoutMs = params.options?.timeoutMs ?? params.channel.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildEndpointUrl(params.channel.baseUrl, params.path);
  const headers = buildAuthHeaders(
    params.channel,
    params.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
  );
  const { signal, cleanup } = createTimeoutController(timeoutMs, params.options?.signal);
  try {
    const response = await safeFetch(url, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      ...buildGuardOptions(signal, params.options),
    });
    if (!response.ok) {
      throw classifyHttpError(response.status, params.channel.id, await readErrorDetail(response));
    }
    const json: unknown = await response.json();
    if (!isRecord(json)) {
      throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '上游返回非对象 JSON 响应', {
        channelId: params.channel.id,
      });
    }
    return json;
  } catch (error) {
    if (error instanceof AiHubError) {
      throw error;
    }
    throw new AiHubError('UPSTREAM_TIMEOUT', '上游网络请求超时或中断', {
      retryable: true,
      channelId: params.channel.id,
      cause: error,
    });
  } finally {
    cleanup();
  }
}

export async function requestBinaryOrJson(params: JsonRequestParams): Promise<{
  contentType: string;
  json?: Record<string, unknown>;
  buffer?: Buffer;
}> {
  const timeoutMs = params.options?.timeoutMs ?? params.channel.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildEndpointUrl(params.channel.baseUrl, params.path);
  const headers = buildAuthHeaders(params.channel, {
    Accept: '*/*',
    'Content-Type': 'application/json',
  });
  const { signal, cleanup } = createTimeoutController(timeoutMs, params.options?.signal);
  try {
    const response = await safeFetch(url, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      ...buildGuardOptions(signal, params.options),
    });
    if (!response.ok) {
      throw classifyHttpError(response.status, params.channel.id, await readErrorDetail(response));
    }
    const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
    if (contentType.includes('application/json')) {
      const parsed: unknown = await response.json();
      if (!isRecord(parsed)) {
        throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', '上游语音返回非法 JSON', {
          channelId: params.channel.id,
        });
      }
      return { contentType, json: parsed };
    }
    return { contentType, buffer: Buffer.from(response.bodyBytes) };
  } catch (error) {
    if (error instanceof AiHubError) {
      throw error;
    }
    throw new AiHubError('UPSTREAM_TIMEOUT', '上游语音请求超时或中断', {
      retryable: true,
      channelId: params.channel.id,
      cause: error,
    });
  } finally {
    cleanup();
  }
}

export async function probeEndpoint(
  channel: ChannelConfig,
  path: string,
  options?: DriverExecutionOptions,
): Promise<DriverConnectivityResult> {
  const startedAt = Date.now();
  const timeoutMs = options?.timeoutMs ?? Math.min(channel.timeoutMs ?? HEALTH_TIMEOUT_MS, HEALTH_TIMEOUT_MS);
  const { signal, cleanup } = createTimeoutController(timeoutMs, options?.signal);
  try {
    const response = await safeFetch(buildEndpointUrl(channel.baseUrl, path), {
      method: 'GET',
      headers: buildAuthHeaders(channel),
      ...buildGuardOptions(signal, options),
    });
    const latencyMs = Date.now() - startedAt;
    return {
      ok: response.ok,
      latencyMs,
      statusCode: response.status,
      model: channel.model,
      message: response.ok ? '渠道连通性校验通过' : `渠道返回状态码 ${response.status}`,
    };
  } catch (error) {
    const isSecurity = error instanceof SsrfBlockedError || error instanceof ResponseSizeExceededError;
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      model: channel.model,
      message: isSecurity ? error.message : '渠道连接超时或网络不可达',
    };
  } finally {
    cleanup();
  }
}
