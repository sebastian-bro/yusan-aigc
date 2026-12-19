// Unit tests for worker config, SSRF/XSS-safe S3 persistence, magic bytes, and progress bus.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ResponseSizeExceededError, SsrfBlockedError, type DnsLookupFn } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import { parseWorkerConfig } from '../src/config.js';
import { S3MediaPersister, type S3PutClient } from '../src/media-persister.js';
import { ProgressBus } from '../src/progress-bus.js';

const PUBLIC_DNS_LOOKUP: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const VALID_MP4_BYTES = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
]);
const VALID_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_WEBP_BYTES = Buffer.from('RIFF\x18\x00\x00\x00WEBPVP8 ', 'latin1');

function createTestS3Config() {
  return {
    endpoint: 'http://127.0.0.1:19000',
    publicUrl: 'https://cdn.yusan.local/yusan-media',
    region: 'us-east-1',
    bucket: 'yusan-media',
    accessKey: 'mock-access',
    secretKey: 'mock-secret',
    forcePathStyle: true,
  };
}

describe('Worker config, S3 media persister, and progress bus', () => {
  it('parses worker env booleans and S3 publicUrl blank default accurately', () => {
    const config = parseWorkerConfig({
      ENCRYPTION_MASTER_KEY: 'b'.repeat(64),
      REDIS_URL: 'redis://127.0.0.1:16379/0',
      REDIS_PREFIX: 'yusan',
      BULL_PREFIX: 'yusan:bull:',
      WORKER_CONCURRENCY: '6',
      S3_ENDPOINT: 'http://127.0.0.1:19000',
      S3_PUBLIC_URL: '',
      S3_BUCKET: 'yusan-media',
      S3_FORCE_PATH_STYLE: 'false',
      AI_HUB_MOCK_MODE: 'true',
    });
    expect(config.redisPrefix).toBe('yusan:');
    expect(config.bullPrefix).toBe('yusan:bull');
    expect(config.workerConcurrency).toBe(6);
    expect(config.s3.forcePathStyle).toBe(false);
    expect(config.s3.publicUrl).toBe('');
    expect(config.aiHubMockMode).toBe(true);
    expect(config.masterKeySource).toBe('env');
  });

  it('persists magic-verified upstream media, emits same-origin URLs, and reads via readBuffer', async () => {
    const uploaded: Array<{ bucket: string; key: string; contentType: string; size: number }> = [];
    const putClient: S3PutClient = {
      async putObject({ bucket, key, body, contentType }) {
        uploaded.push({ bucket, key, contentType, size: body.byteLength });
      },
    };
    const fakeFetch: typeof fetch = async () =>
      new Response(new Uint8Array(VALID_MP4_BYTES), {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });

    const persister = new S3MediaPersister({
      s3: createTestS3Config(),
      putClient,
      fetchImpl: fakeFetch,
      dnsLookup: PUBLIC_DNS_LOOKUP,
      maxBytes: 1024,
      uuidFactory: () => 'fixed-uuid-1234',
    });

    const persisted = await persister.persistFromUrl({
      sourceUrl: 'https://upstream.example.com/temp/video.mp4?token=expiring',
      userId: 'usr_01',
      workflowId: 'wf_99',
      fallbackExtension: 'mp4',
    });
    expect(persisted.storageKey).toBe('users/usr_01/outputs/wf_99/fixed-uuid-1234.mp4');
    expect(persisted.contentType).toBe('video/mp4');
    expect(persisted.publicUrl).toBe(
      'https://cdn.yusan.local/yusan-media/users/usr_01/outputs/wf_99/fixed-uuid-1234.mp4',
    );
    expect(uploaded[0]?.contentType).toBe('video/mp4');

    const storedObjects = new Map<string, Buffer>();
    const sameOriginPersister = new S3MediaPersister({
      s3: { ...createTestS3Config(), publicUrl: '' },
      putClient: {
        async putObject({ key, body }) { storedObjects.set(key, body); },
        async getObject({ key }) {
          const hit = storedObjects.get(key);
          if (!hit) throw new Error('missing');
          return hit;
        },
      },
      uuidFactory: () => 'same-origin-01',
    });
    const sameOrigin = await sameOriginPersister.persistBuffer({
      buffer: VALID_WEBP_BYTES,
      userId: 'usr_01',
      workflowId: 'wf_99',
      extension: 'png',
    });
    expect(sameOrigin.publicUrl).toBe('/api/v1/media/files/users/usr_01/outputs/wf_99/same-origin-01.webp');
    expect(sameOrigin.contentType).toBe('image/webp');
    const loaded = await sameOriginPersister.readBuffer(sameOrigin.publicUrl);
    expect(loaded?.mimeType).toBe('image/webp');
    expect(await sameOriginPersister.readBuffer('https://cdn.example.com/public.png')).toBeNull();

    const tmpDir = mkdtempSync(join(tmpdir(), 'yusan-dl-'));
    try {
      const targetFile = join(tmpDir, 'out.webp');
      await sameOriginPersister.downloadToFile(sameOrigin.publicUrl, targetFile);
      expect(readFileSync(targetFile)).toEqual(VALID_WEBP_BYTES);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }

    const originOnlyPersister = new S3MediaPersister({
      s3: { ...createTestS3Config(), publicUrl: 'https://cdn.example.com' },
      putClient,
      uuidFactory: () => 'cdn-base-01',
    });
    const cdnMedia = await originOnlyPersister.persistBuffer({
      buffer: VALID_JPEG_BYTES,
      userId: 'usr_01',
      workflowId: 'wf_99',
      extension: 'png',
    });
    expect(cdnMedia.publicUrl).toBe('https://cdn.example.com/yusan-media/users/usr_01/outputs/wf_99/cdn-base-01.jpg');
    expect(cdnMedia.contentType).toBe('image/jpeg');

    await expect(
      persister.persistBuffer({ buffer: VALID_MP4_BYTES, userId: '../escape', workflowId: 'wf_99', extension: 'mp4' }),
    ).rejects.toThrow(/Invalid storage key segment/);

    await expect(
      persister.persistBuffer({ buffer: Buffer.alloc(2048), userId: 'usr_01', workflowId: 'wf_99', extension: 'mp4' }),
    ).rejects.toThrow(/max size limit/i);
  });

  it('rejects HTML/SVG/XML XSS payloads and unrecognized upstream bytes even with fake Content-Type', async () => {
    const noopPut: S3PutClient = { async putObject() {} };
    const maliciousPayloads = [
      { body: '<!DOCTYPE html><html><script>alert(1)</script></html>', ct: 'text/html' },
      { body: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', ct: 'image/svg+xml' },
      { body: '<?xml version="1.0"?><svg></svg>', ct: 'video/mp4' },
      { body: 'plain-text-not-media-bytes', ct: 'video/mp4' },
    ];
    for (const sample of maliciousPayloads) {
      const persister = new S3MediaPersister({
        s3: createTestS3Config(),
        putClient: noopPut,
        fetchImpl: async () => new Response(sample.body, { status: 200, headers: { 'content-type': sample.ct } }),
        dnsLookup: PUBLIC_DNS_LOOKUP,
      });
      await expect(
        persister.persistFromUrl({
          sourceUrl: 'https://upstream.example.com/payload.mp4',
          userId: 'usr_01',
          workflowId: 'wf_xss',
          fallbackExtension: 'mp4',
        }),
      ).rejects.toThrow(/unsafe HTML|magic-byte/i);
    }
    const bufPersister = new S3MediaPersister({ s3: createTestS3Config(), putClient: noopPut });
    await expect(
      bufPersister.persistBuffer({
        buffer: Buffer.from('<svg onload="alert(1)">'),
        userId: 'usr_01',
        workflowId: 'wf_xss',
        extension: 'png',
      }),
    ).rejects.toThrow(/unsafe HTML/i);
  });

  it('blocks SSRF targets, private redirects, non-HTTP protocols, and oversized upstream streams', async () => {
    let fetchCalled = 0;
    const redirectFetch: typeof fetch = async () => {
      fetchCalled += 1;
      return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:16379/secret' } });
    };
    const noopPut: S3PutClient = { async putObject() {} };
    const persister = new S3MediaPersister({
      s3: createTestS3Config(),
      putClient: noopPut,
      fetchImpl: redirectFetch,
      dnsLookup: PUBLIC_DNS_LOOKUP,
      maxBytes: 128,
    });
    for (const sourceUrl of [
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1:3000/api/v1/health',
      'http://localhost:19000/yusan-media/private.mp4',
      'http://[::1]/secret.mp4',
      'file:///etc/passwd',
    ]) {
      await expect(
        persister.persistFromUrl({ sourceUrl, userId: 'usr_01', workflowId: 'wf_ssrf', fallbackExtension: 'mp4' }),
      ).rejects.toBeInstanceOf(SsrfBlockedError);
    }
    expect(fetchCalled).toBe(0);
    await expect(
      persister.persistFromUrl({
        sourceUrl: 'https://upstream.example.com/redirect',
        userId: 'usr_01',
        workflowId: 'wf_ssrf',
        fallbackExtension: 'mp4',
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
    expect(fetchCalled).toBe(1);

    const oversizedPersister = new S3MediaPersister({
      s3: createTestS3Config(),
      putClient: noopPut,
      fetchImpl: async () => new Response(new Uint8Array(256), { status: 200, headers: { 'content-type': 'video/mp4' } }),
      dnsLookup: PUBLIC_DNS_LOOKUP,
      maxBytes: 128,
    });
    await expect(
      oversizedPersister.persistFromUrl({
        sourceUrl: 'https://upstream.example.com/too-large.mp4',
        userId: 'usr_01',
        workflowId: 'wf_size',
        fallbackExtension: 'mp4',
      }),
    ).rejects.toBeInstanceOf(ResponseSizeExceededError);
  });

  it('publishes validated WorkflowProgressEvent JSON to yusan:wf:{workflowId}', async () => {
    const published: Array<{ channel: string; payload: string }> = [];
    const bus = new ProgressBus(
      {
        async publish(channel, message) {
          published.push({ channel, payload: message });
          return 1;
        },
      },
      { redisPrefix: 'yusan:' },
    );
    const event = await bus.publishStage('wf_abc', 'POST_PRODUCTION', 85);
    expect(published).toHaveLength(1);
    expect(published[0]?.channel).toBe('yusan:wf:wf_abc');
    expect(event.messageZh).toBe('音频字幕与片尾精装合成中');
    expect(event.progress).toBe(85);
  });

  it('forwards optional download headers in persistFromUrl to safeFetch without leaking across calls', async () => {
    const capturedHeaders: Array<Headers> = [];
    const persister = new S3MediaPersister({
      s3: createTestS3Config(),
      putClient: { async putObject() {} },
      fetchImpl: async (_input, init) => {
        capturedHeaders.push(new Headers(init?.headers));
        return new Response(new Uint8Array(VALID_MP4_BYTES), { status: 200, headers: { 'content-type': 'video/mp4' } });
      },
      dnsLookup: PUBLIC_DNS_LOOKUP,
      uuidFactory: () => 'veo-hdr-01',
    });

    await persister.persistFromUrl({
      sourceUrl: 'https://generativelanguage.googleapis.com/v1beta/files/veo123:download?alt=media',
      userId: 'usr_01',
      workflowId: 'wf_veo',
      fallbackExtension: 'mp4',
      headers: { 'x-goog-api-key': 'veo-secret-token', Accept: '*/*' },
    });
    await persister.persistFromUrl({
      sourceUrl: 'https://cdn.example.com/public/clip.mp4',
      userId: 'usr_01',
      workflowId: 'wf_veo',
      fallbackExtension: 'mp4',
    });

    expect(capturedHeaders).toHaveLength(2);
    expect(capturedHeaders[0]?.get('x-goog-api-key')).toBe('veo-secret-token');
    expect(capturedHeaders[0]?.get('accept')).toBe('*/*');
    expect(capturedHeaders[1]?.get('x-goog-api-key')).toBeNull();
  });
});
