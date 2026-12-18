// Authenticated SSE stream client subscribing to /api/v1/workflows/:id/events.
import { WorkflowProgressEventSchema, type WorkflowProgressEvent } from '@yusan/shared';
import { buildApiUrl, getStoredToken } from './api-client';

export interface SseSubscriptionOptions {
  workflowId: string;
  onEvent: (event: WorkflowProgressEvent) => void;
  onError?: () => void;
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

async function readEventStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onEvent: (event: WorkflowProgressEvent) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      const evt = parseSseBlock(part);
      if (evt) onEvent(evt);
    }
  }
}

export function subscribeWorkflowProgress(options: SseSubscriptionOptions): () => void {
  const controller = new AbortController();
  const url = buildApiUrl(`/v1/workflows/${options.workflowId}/events`);
  const headers = new Headers({ Accept: 'text/event-stream' });
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  void (async () => {
    try {
      const response = await fetch(url, { headers, signal: controller.signal });
      if (!response.ok || !response.body) {
        options.onError?.();
        return;
      }
      await readEventStream(response.body.getReader(), options.onEvent);
    } catch {
      if (!controller.signal.aborted) options.onError?.();
    }
  })();

  return () => controller.abort();
}
