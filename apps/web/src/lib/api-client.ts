// Typed HTTP client talking to /api/v1/* with token injection and Chinese error translation.
import {
  getErrorMessageZh,
  type ApiResponse,
} from '@yusan/shared';
import { ApiClientError, extractErrorCode, mapHttpStatusToErrorCode } from './error-mapper';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const TOKEN_STORAGE_KEY = 'yusan_access_token';

export function getStoredToken(): string | null {
  if (typeof localStorage === 'undefined') {
    return null;
  }
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized === API_BASE || normalized.startsWith(`${API_BASE}/`)) {
    return normalized;
  }
  if (normalized.startsWith('/api/')) {
    return `${API_BASE}${normalized.slice(4)}`;
  }
  return `${API_BASE}${normalized}`;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function buildAuthHeaders(extra?: Record<string, string>, isJson = true): Headers {
  const headers = new Headers(extra);
  if (isJson && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

async function parseEnvelope<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const code = extractErrorCode(payload, response.status);
    throw new ApiClientError(code, response.status, getErrorMessageZh(code));
  }
  if (payload && typeof payload === 'object' && 'ok' in payload) {
    const envelope = payload as ApiResponse<T>;
    if (!envelope.ok) {
      const code = envelope.error.code;
      throw new ApiClientError(code, response.status, getErrorMessageZh(code));
    }
    return envelope.data;
  }
  return payload as T;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = buildAuthHeaders(options.headers, options.body !== undefined);
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch {
    throw new ApiClientError(
      'SERVICE_UNAVAILABLE',
      0,
      '无法连接到服务器，请确认后端服务正常运行后重试。',
    );
  }
  return parseEnvelope<T>(response);
}

export async function apiUpload<T>(
  path: string,
  formData: FormData,
  signal?: AbortSignal,
): Promise<T> {
  const headers = buildAuthHeaders(undefined, false);
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'POST',
      headers,
      body: formData,
      signal,
    });
  } catch {
    throw new ApiClientError(
      'SERVICE_UNAVAILABLE',
      0,
      '素材上传连接中断，请检查网络后重新上传。',
    );
  }
  if (!response.ok) {
    const code = mapHttpStatusToErrorCode(response.status);
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const resolvedCode = payload ? extractErrorCode(payload, response.status) : code;
    throw new ApiClientError(resolvedCode, response.status, getErrorMessageZh(resolvedCode));
  }
  return parseEnvelope<T>(response);
}

export function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

const CONTENT_TYPE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/webp': '.webp',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mpeg': '.mp3',
};

export function extensionFromContentType(contentType: string | null): string | null {
  if (!contentType) return null;
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return CONTENT_TYPE_EXTENSIONS[mime] ?? null;
}

export function parseDownloadFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;\s]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try { return decodeURIComponent(utf8Match[1]); } catch { void 0; }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  if (plainMatch?.[1]?.trim()) return plainMatch[1].trim();
  return fallback;
}

export function resolveDownloadFilename(
  disposition: string | null,
  contentType: string | null,
  fallbackFileName: string,
): string {
  const fromHeader = parseDownloadFilename(disposition, '');
  if (fromHeader) return fromHeader;
  const ext = extensionFromContentType(contentType);
  if (!ext) return fallbackFileName;
  const dotIdx = fallbackFileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fallbackFileName.slice(0, dotIdx) : fallbackFileName;
  return `${base}${ext}`;
}

export async function downloadAuthenticatedFile(path: string, fallbackFileName: string): Promise<void> {
  const headers = buildAuthHeaders(undefined, false);
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), { method: 'GET', headers });
  } catch {
    throw new ApiClientError('SERVICE_UNAVAILABLE', 0, '文件下载连接中断，请检查网络后重试。');
  }
  if (!response.ok) {
    let payload: unknown = null;
    try { payload = await response.json(); } catch { payload = null; }
    const code = payload ? extractErrorCode(payload, response.status) : mapHttpStatusToErrorCode(response.status);
    throw new ApiClientError(code, response.status, getErrorMessageZh(code));
  }
  const blob = await response.blob();
  const fileName = resolveDownloadFilename(
    response.headers.get('Content-Disposition'),
    response.headers.get('Content-Type'),
    fallbackFileName,
  );
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
