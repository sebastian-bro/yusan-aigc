// Authenticated SSE stream client with bounded reconnect backoff and terminal-event detection.
import { WorkflowProgressEventSchema, type WorkflowProgressEvent } from '@yusan/shared';
import { buildApiUrl, getStoredToken } from './api-client';

export interface SseSubscriptionOptions {
  workflowId: string;
  onEvent: (event: WorkflowProgressEvent) => void;
  onError?: () => void;
  maxRetries?: number;
}

const DEFAULT_MAX_RETRIES = 3;
const BASE_RETRY_DELAY_MS = 1000;

function isTerminalStatus(status: WorkflowProgressEvent['status']): boolean {
  return status === 'COMPLETED' || status === 'FAILED' || status === 'CANCELLED';
}

function parseSseBlock(block: string): WorkflowProgressEvent | null {
  const dataLines = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim());
  if (dataLines.length === 0) return null;
  const raw = dataLines.join('\n');
  if (!raw || raw === '[DONE]') return null;
  try {
    const validated = WorkflowProgressEventSchema.safeParse(JSON.parse(raw));
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(false); return; }
    const timer = window.setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(true); }, ms);
    const onAbort = () => { window.clearTimeout(timer); resolve(false); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function readEventStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onEvent: (event: WorkflowProgressEvent) => void,
): Promise<{ receivedAny: boolean; terminal: boolean }> {
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedAny = false;
  let terminal = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      const evt = parseSseBlock(part);
      if (evt) {
        receivedAny = true;
        onEvent(evt);
        if (isTerminalStatus(evt.status)) terminal = true;
      }
    }
  }
  return { receivedAny, terminal };
}

async function runSseLoop(
  url: string,
  headers: Headers,
  controller: AbortController,
  options: SseSubscriptionOptions,
): Promise<void> {
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  let attempt = 0;
  while (!controller.signal.aborted) {
    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      if (response.ok && response.body) {
        const res = await readEventStream(response.body.getReader(), options.onEvent);
        if (res.terminal || controller.signal.aborted) return;
        if (res.receivedAny) attempt = 0;
      }
    } catch {
      if (controller.signal.aborted) return;
    }
    if (attempt >= maxRetries) {
      if (!controller.signal.aborted) options.onError?.();
      return;
    }
    const delay = BASE_RETRY_DELAY_MS * Math.pow(2, attempt);
    attempt += 1;
    const ok = await sleepAbortable(delay, controller.signal);
    if (!ok) return;
  }
}

export function subscribeWorkflowProgress(options: SseSubscriptionOptions): () => void {
  const controller = new AbortController();
  const url = buildApiUrl(`/v1/workflows/${options.workflowId}/events`);
  const headers = new Headers({ Accept: 'text/event-stream' });
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  void runSseLoop(url, headers, controller, options);
  return () => controller.abort();
}
