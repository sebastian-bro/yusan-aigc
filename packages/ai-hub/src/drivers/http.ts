// Shared HTTP transport, SSRF-guarded fetch, multi-auth headers, and endpoint normalization.
import { AiHubError, isRetryableHttpStatus } from '../errors.js';
import {
  ResponseSizeExceededError,
  SsrfBlockedError,
  safeFetch,
  type SafeFetchResponse,
} from '../http-guard.js';
import type { AuthHeaderMode, ChannelConfig, DriverConnectivityResult } from '../types.js';
import { isRecord, readExtraString, readString } from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

export const DEFAULT_TIMEOUT_MS = 60_000;
const HEALTH_TIMEOUT_MS = 10_000;
const DEDUP_PREFIXES = [
  '/compatible-mode/v1',
  '/api/paas/v4',
  '/api/v3',
  '/api/v1',
  '/v1beta',
  '/ent/v2',
  '/v1',
] as const;

export function buildEndpointUrl(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.trim();
  if (trimmedBase.length === 0) {
    throw new AiHubError('INVALID_CONFIG', '渠道缺少有效的 baseUrl 配置');
  }
  const normalizedBase = trimmedBase.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const lowerBase = normalizedBase.toLowerCase();
  const lowerPath = normalizedPath.toLowerCase();
  for (const prefix of DEDUP_PREFIXES) {
    if (lowerBase.endsWith(prefix) && (lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))) {
      return `${normalizedBase}${normalizedPath.slice(prefix.length)}`;
    }
  }
  return `${normalizedBase}${normalizedPath}`;
}

export function resolveTemplatePath(
  template: string,
  taskId: string,
  preserveSlashes = false,
): string {
  const encoded = preserveSlashes
    ? taskId.split('/').map((seg) => encodeURIComponent(seg)).join('/')
    : encodeURIComponent(taskId);
  if (template.includes('{id}')) return template.replace(/\{id\}/g, encoded);
  if (template.includes(':id')) return template.replace(/:id\b/g, encoded);
  return `${template.replace(/\/+$/, '')}/${encoded}`;
}

function resolveAuthMode(channel: ChannelConfig, defaultAuthMode?: AuthHeaderMode): AuthHeaderMode {
  const configured = readExtraString(channel, 'authHeaderMode');
  if (
    configured === 'bearer' ||
    configured === 'x-api-key' ||
    configured === 'x-goog-api-key' ||
    configured === 'token'
  ) {
    return configured;
  }
  return defaultAuthMode ?? 'bearer';
}

export function buildAuthHeaders(
  channel: ChannelConfig,
  extra?: Record<string, string>,
  defaultAuthMode?: AuthHeaderMode,
): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json', ...extra };
  const key = channel.apiKey.trim();
  if (key.length > 0) {
    const mode = resolveAuthMode(channel, defaultAuthMode);
    if (mode === 'x-api-key') headers['x-api-key'] = key;
    else if (mode === 'x-goog-api-key') headers['x-goog-api-key'] = key;
    else if (mode === 'token') headers.Authorization = `Token ${key}`;
    else headers.Authorization = `Bearer ${key}`;
  }
  const customHeaders = channel.extraConfig?.headers;
  if (isRecord(customHeaders)) {
    for (const [headerKey, value] of Object.entries(customHeaders)) {
      if (typeof value !== 'string') continue;
      for (const existingKey of Object.keys(headers)) {
        if (existingKey.toLowerCase() === headerKey.toLowerCase()) delete headers[existingKey];
      }
      headers[headerKey] = value;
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
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort', onParentAbort, { once: true });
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
      if (isRecord(nestedError)) return readString(nestedError, 'message') ?? text;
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
  extraHeaders?: Record<string, string>;
  defaultAuthMode?: AuthHeaderMode;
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

async function executeSafeRequest(
  params: JsonRequestParams,
  baseHeaders: Record<string, string>,
  timeoutMessage: string,
): Promise<SafeFetchResponse> {
  const timeoutMs = params.options?.timeoutMs ?? params.channel.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = buildEndpointUrl(params.channel.baseUrl, params.path);
  const headers = buildAuthHeaders(params.channel, { ...baseHeaders, ...params.extraHeaders }, params.defaultAuthMode);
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
    return response;
  } catch (error) {
    if (error instanceof AiHubError) throw error;
    throw new AiHubError('UPSTREAM_TIMEOUT', timeoutMessage, {
      retryable: true,
      channelId: params.channel.id,
      cause: error,
    });
  } finally {
    cleanup();
  }
}

async function parseJsonObject(
  response: SafeFetchResponse,
  channelId: string,
  errorMessage: string,
): Promise<Record<string, unknown>> {
  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', errorMessage, { channelId, cause: error });
  }
  if (!isRecord(json)) {
    throw new AiHubError('UPSTREAM_PROTOCOL_ERROR', errorMessage, { channelId });
  }
  return json;
}

export async function requestJson(params: JsonRequestParams): Promise<Record<string, unknown>> {
  const baseHeaders: Record<string, string> =
    params.body !== undefined ? { 'Content-Type': 'application/json' } : {};
  const response = await executeSafeRequest(params, baseHeaders, '上游网络请求超时或中断');
  return parseJsonObject(response, params.channel.id, '上游返回非对象 JSON 响应');
}

export async function requestBinaryOrJson(params: JsonRequestParams): Promise<{
  contentType: string;
  json?: Record<string, unknown>;
  buffer?: Buffer;
}> {
  const response = await executeSafeRequest(
    params,
    { Accept: '*/*', 'Content-Type': 'application/json' },
    '上游语音请求超时或中断',
  );
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
  if (contentType.includes('application/json')) {
    return { contentType, json: await parseJsonObject(response, params.channel.id, '上游语音返回非法 JSON') };
  }
  return { contentType, buffer: Buffer.from(response.bodyBytes) };
}

export async function probeEndpoint(
  channel: ChannelConfig,
  path: string,
  options?: DriverExecutionOptions,
  extraHeaders?: Record<string, string>,
  defaultAuthMode?: AuthHeaderMode,
): Promise<DriverConnectivityResult> {
  const startedAt = Date.now();
  const timeoutMs = options?.timeoutMs ?? Math.min(channel.timeoutMs ?? HEALTH_TIMEOUT_MS, HEALTH_TIMEOUT_MS);
  const { signal, cleanup } = createTimeoutController(timeoutMs, options?.signal);
  try {
    const response = await safeFetch(buildEndpointUrl(channel.baseUrl, path), {
      method: 'GET',
      headers: buildAuthHeaders(channel, extraHeaders, defaultAuthMode),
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
