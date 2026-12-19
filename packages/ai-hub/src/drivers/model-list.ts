// SSRF-safe remote model list fetcher and multi-vendor payload normalizer.
import { ResponseSizeExceededError, SsrfBlockedError, safeFetch } from '../http-guard.js';
import type {
  AuthHeaderMode,
  ChannelConfig,
  DriverModelListResult,
  RemoteModelItem,
} from '../types.js';
import {
  buildAuthHeaders,
  buildEndpointUrl,
  buildGuardOptions,
  createTimeoutController,
} from './http.js';
import { isRecord, readString } from './parsers.js';
import type { DriverExecutionOptions } from './types.js';

const MAX_REMOTE_MODELS = 500;
const MODEL_LIST_TIMEOUT_MS = 15_000;

function extractModelArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.models)) return payload.models;
  if (Array.isArray(payload.items)) return payload.items;
  return [];
}

function normalizeModelEntry(entry: unknown): RemoteModelItem | undefined {
  if (typeof entry === 'string') {
    const cleaned = entry.trim().replace(/^models\//i, '').trim().slice(0, 200);
    return cleaned.length > 0 ? { id: cleaned } : undefined;
  }
  if (!isRecord(entry)) return undefined;
  const rawId = readString(entry, 'id') ?? readString(entry, 'name') ?? readString(entry, 'model');
  if (rawId === undefined) return undefined;
  const id = rawId.trim().replace(/^models\//i, '').trim().slice(0, 200);
  if (id.length === 0) return undefined;
  const rawLabel =
    readString(entry, 'display_name') ??
    readString(entry, 'displayName') ??
    (entry.id !== undefined ? readString(entry, 'name') : undefined);
  const label = rawLabel !== undefined && rawLabel.trim() !== id ? rawLabel.trim().slice(0, 200) : undefined;
  const rawOwner = readString(entry, 'owned_by') ?? readString(entry, 'ownedBy') ?? readString(entry, 'provider');
  const ownedBy = rawOwner !== undefined ? rawOwner.trim().slice(0, 120) : undefined;
  return {
    id,
    ...(label !== undefined && label.length > 0 ? { label } : {}),
    ...(ownedBy !== undefined && ownedBy.length > 0 ? { ownedBy } : {}),
  };
}

export function parseRemoteModelsPayload(payload: unknown): RemoteModelItem[] {
  const seen = new Set<string>();
  const items: RemoteModelItem[] = [];
  for (const entry of extractModelArray(payload)) {
    const normalized = normalizeModelEntry(entry);
    if (normalized === undefined || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    items.push(normalized);
    if (items.length >= MAX_REMOTE_MODELS) break;
  }
  return items;
}

export function unsupportedModelList(message: string): DriverModelListResult {
  return { ok: true, supported: false, models: [], latencyMs: 0, message };
}

export interface FetchModelsEndpointParams {
  channel: ChannelConfig;
  path: string;
  options?: DriverExecutionOptions;
  extraHeaders?: Record<string, string>;
  defaultAuthMode?: AuthHeaderMode;
  unsupportedOn404Message?: string;
}

async function handleModelListResponse(
  response: { ok: boolean; status: number; json(): Promise<unknown> },
  latencyMs: number,
  unsupportedOn404Message?: string,
): Promise<DriverModelListResult> {
  if (response.status === 404 && unsupportedOn404Message !== undefined) {
    return { ...unsupportedModelList(unsupportedOn404Message), latencyMs, statusCode: 404 };
  }
  if (!response.ok) {
    const message =
      response.status === 401 || response.status === 403
        ? `API 密钥无效或无权限（HTTP ${response.status}），请检查密钥与鉴权方式。`
        : `拉取模型列表失败（HTTP ${response.status}），请确认接口地址是否支持模型列表。`;
    return { ok: false, supported: true, models: [], latencyMs, statusCode: response.status, message };
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return {
      ok: false,
      supported: true,
      models: [],
      latencyMs,
      statusCode: response.status,
      message: '接口返回非 JSON 内容，请确认 Base URL 或模型列表路径是否正确。',
    };
  }
  const models = parseRemoteModelsPayload(parsed);
  const message =
    models.length > 0
      ? `已拉取 ${models.length} 个可用模型`
      : '接口已连通，但未返回可用模型列表，可手动填写模型 ID。';
  return { ok: true, supported: true, models, latencyMs, statusCode: response.status, message };
}

export async function fetchModelsEndpoint(params: FetchModelsEndpointParams): Promise<DriverModelListResult> {
  const startedAt = Date.now();
  const timeoutMs =
    params.options?.timeoutMs ?? Math.min(params.channel.timeoutMs ?? MODEL_LIST_TIMEOUT_MS, MODEL_LIST_TIMEOUT_MS);
  const { signal, cleanup } = createTimeoutController(timeoutMs, params.options?.signal);
  try {
    const response = await safeFetch(buildEndpointUrl(params.channel.baseUrl, params.path), {
      method: 'GET',
      headers: buildAuthHeaders(params.channel, params.extraHeaders, params.defaultAuthMode),
      ...buildGuardOptions(signal, params.options),
    });
    return await handleModelListResponse(response, Math.max(0, Date.now() - startedAt), params.unsupportedOn404Message);
  } catch (error) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isSecurity = error instanceof SsrfBlockedError || error instanceof ResponseSizeExceededError;
    return {
      ok: false,
      supported: true,
      models: [],
      latencyMs,
      message: isSecurity ? error.message : '拉取模型列表超时或网络不可达，请检查 Base URL。',
    };
  } finally {
    cleanup();
  }
}
