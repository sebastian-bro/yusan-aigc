// Unit test for LocalDiskMediaPersister authenticated upstream download header propagation.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalDiskMediaPersister } from '../src/standalone/local-media-persister.js';
import { LocalDiskStorageService } from '../src/standalone/local-storage.js';

describe('LocalDiskMediaPersister.persistFromUrl', () => {
  it('forwards params.headers (e.g. x-goog-api-key) to safeFetch without leaking to subsequent calls', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'yusan-local-persister-'));
    const seenHeaders: Array<Record<string, string>> = [];
    const mp4Bytes = Uint8Array.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      0x00, 0x00, 0x00, 0x01, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x32,
    ]);
    const fetchMock: typeof fetch = async (_input, init) => {
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      seenHeaders.push(headers);
      return new Response(mp4Bytes, { status: 200, headers: { 'content-type': 'video/mp4' } });
    };
    try {
      const storage = new LocalDiskStorageService(dir);
      const persister = new LocalDiskMediaPersister(storage, { fetchImpl: fetchMock });
      const authed = await persister.persistFromUrl({
        sourceUrl: 'https://93.184.216.34/v1beta/files/veo-1:download?alt=media',
        userId: 'u_veo',
        workflowId: 'wf_veo',
        fallbackExtension: 'mp4',
        headers: { 'x-goog-api-key': 'demo-veo-download-token' },
      });
      expect(authed.contentType).toBe('video/mp4');
      expect(seenHeaders[0]?.['x-goog-api-key']).toBe('demo-veo-download-token');

      await persister.persistFromUrl({
        sourceUrl: 'https://93.184.216.34/public/clip.mp4',
        userId: 'u_veo',
        workflowId: 'wf_veo',
        fallbackExtension: 'mp4',
      });
      expect(seenHeaders[1]?.['x-goog-api-key']).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
