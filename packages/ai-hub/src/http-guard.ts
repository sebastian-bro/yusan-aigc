// Outbound HTTP SSRF guard, manual redirect validation, and streaming response byte limiter.
import { lookup } from 'node:dns/promises';
import { AiHubError } from './errors.js';
import {
  isBlockedHostname,
  isBlockedIpAddress,
  isIpLiteral,
  stripHostDecorations,
} from './ip-guard.js';

export const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_REDIRECTS = 3;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<readonly DnsAddressRecord[]>;

export interface AssertSafeOutboundUrlOptions {
  allowPrivateHosts?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface SafeFetchOptions extends AssertSafeOutboundUrlOptions {
  method?: string;
  headers?: RequestInit['headers'];
  body?: RequestInit['body'];
  signal?: AbortSignal;
  maxResponseBytes?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
}

export interface SafeFetchResponse {
  readonly status: number;
  readonly statusText: string;
  readonly ok: boolean;
  readonly url: string;
  readonly headers: Headers;
  readonly bodyBytes: Uint8Array;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export class SsrfBlockedError extends AiHubError {
  constructor(message: string, cause?: unknown) {
    super('SSRF_BLOCKED', message, { retryable: false, cause });
    this.name = 'SsrfBlockedError';
  }
}

export class ResponseSizeExceededError extends AiHubError {
  readonly maxBytes: number;
  readonly actualBytes: number;

  constructor(maxBytes: number, actualBytes: number) {
    super('RESPONSE_TOO_LARGE', `上游响应体超过安全上限 (${maxBytes} 字节)`, { retryable: false });
    this.name = 'ResponseSizeExceededError';
    this.maxBytes = maxBytes;
    this.actualBytes = actualBytes;
  }
}

async function defaultDnsLookup(hostname: string): Promise<readonly DnsAddressRecord[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

export async function assertSafeOutboundUrl(
  rawUrl: string,
  options?: AssertSafeOutboundUrlOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (error) {
    throw new SsrfBlockedError('出站请求地址格式无效', error);
  }
  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new SsrfBlockedError(`禁止使用非 HTTP/HTTPS 协议: ${parsed.protocol}`);
  }
  if (options?.allowPrivateHosts === true) {
    return parsed;
  }
  const hostname = stripHostDecorations(parsed.hostname);
  if (isBlockedHostname(hostname)) {
    throw new SsrfBlockedError(`禁止访问受限内网主机: ${hostname}`);
  }
  if (isIpLiteral(hostname)) {
    if (isBlockedIpAddress(hostname)) {
      throw new SsrfBlockedError(`禁止访问私有或保留 IP 地址: ${hostname}`);
    }
    return parsed;
  }
  const resolveHost = options?.dnsLookup ?? defaultDnsLookup;
  let records: readonly DnsAddressRecord[];
  try {
    records = await resolveHost(hostname);
  } catch (error) {
    throw new SsrfBlockedError(`目标域名解析失败: ${hostname}`, error);
  }
  if (records.length === 0) {
    throw new SsrfBlockedError(`目标域名未解析到有效地址: ${hostname}`);
  }
  for (const record of records) {
    if (isBlockedIpAddress(record.address)) {
      throw new SsrfBlockedError(`目标域名解析到受限内网地址: ${hostname}`);
    }
  }
  return parsed;
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const lengthHeader = response.headers.get('content-length');
  if (lengthHeader !== null && /^\d+$/.test(lengthHeader.trim())) {
    const declaredBytes = Number(lengthHeader.trim());
    if (declaredBytes > maxBytes) {
      await response.body?.cancel();
      throw new ResponseSizeExceededError(maxBytes, declaredBytes);
    }
  }
  if (response.body === null) {
    const raw = new Uint8Array(await response.arrayBuffer());
    if (raw.byteLength > maxBytes) {
      throw new ResponseSizeExceededError(maxBytes, raw.byteLength);
    }
    return raw;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value !== undefined) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new ResponseSizeExceededError(maxBytes, totalBytes);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return concatChunks(chunks, totalBytes);
}

function stripCrossOriginHeaders(headers: RequestInit['headers'] | undefined): Headers | undefined {
  if (headers === undefined) {
    return undefined;
  }
  const next = new Headers(headers);
  next.delete('authorization');
  next.delete('cookie');
  next.delete('x-api-key');
  next.delete('x-goog-api-key');
  return next;
}

function wrapBufferedResponse(response: Response, url: string, bodyBytes: Uint8Array): SafeFetchResponse {
  const textDecoder = new TextDecoder();
  return {
    status: response.status,
    statusText: response.statusText,
    ok: response.ok,
    url,
    headers: response.headers,
    bodyBytes,
    async arrayBuffer(): Promise<ArrayBuffer> {
      const copy = new Uint8Array(bodyBytes.byteLength);
      copy.set(bodyBytes);
      return copy.buffer;
    },
    async text(): Promise<string> {
      return textDecoder.decode(bodyBytes);
    },
    async json(): Promise<unknown> {
      return JSON.parse(textDecoder.decode(bodyBytes)) as unknown;
    },
  };
}

export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResponse> {
  const fetchFn = options.fetchImpl ?? fetch;
  const maxBytes = Math.max(1, options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES);
  const maxRedirects = Math.max(0, options.maxRedirects ?? DEFAULT_MAX_REDIRECTS);
  let currentUrl = rawUrl;
  let currentMethod = options.method ?? 'GET';
  let currentBody = options.body;
  let currentHeaders = options.headers;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validatedUrl = await assertSafeOutboundUrl(currentUrl, {
      allowPrivateHosts: options.allowPrivateHosts,
      dnsLookup: options.dnsLookup,
    });
    const response = await fetchFn(validatedUrl.toString(), {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      signal: options.signal,
      redirect: 'manual',
    });
    const location = response.headers.get('location');
    if (REDIRECT_STATUSES.has(response.status) && location !== null && location.trim().length > 0) {
      await response.body?.cancel();
      if (hop >= maxRedirects) {
        throw new SsrfBlockedError(`出站重定向超过最大允许次数 (${maxRedirects})`);
      }
      const nextUrl = new URL(location, validatedUrl);
      if (nextUrl.origin !== validatedUrl.origin) {
        currentHeaders = stripCrossOriginHeaders(currentHeaders);
      }
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = undefined;
      }
      currentUrl = nextUrl.toString();
      continue;
    }
    const bodyBytes = await readBoundedBody(response, maxBytes);
    return wrapBufferedResponse(response, validatedUrl.toString(), bodyBytes);
  }
  throw new SsrfBlockedError('出站重定向终止异常');
}
