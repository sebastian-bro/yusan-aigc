// Unit tests for SSRF outbound URL/IP blocking, redirect guards, and response size caps.
import { describe, expect, it } from 'vitest';
import {
  ResponseSizeExceededError,
  SsrfBlockedError,
  assertSafeOutboundUrl,
  isBlockedIpAddress,
  isIpLiteral,
  openAiCompatDriver,
  safeFetch,
  type ChannelConfig,
  type DnsLookupFn,
} from '../src/index.js';

const publicDns: DnsLookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

describe('isBlockedIpAddress', () => {
  it('blocks private, loopback, link-local, metadata, CGNAT, multicast, and IPv6 special ranges', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.10',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '::ffff:a9fe:a9fe',
      '::ffff:10.0.0.5',
      '0:0:0:0:0:ffff:c0a8:0101',
      '2002:7f00:0001::1',
      '64:ff9b::10.0.0.1',
    ];
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} blocked`).toBe(true);
    }
  });

  it('allows public IPv4 and IPv6 addresses and distinguishes IP literals from hostnames', () => {
    const allowed = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
    for (const ip of allowed) {
      expect(isBlockedIpAddress(ip), `expected ${ip} allowed`).toBe(false);
      expect(isIpLiteral(ip), `expected ${ip} to be IP literal`).toBe(true);
    }
    expect(isIpLiteral('[::1]')).toBe(true);
    expect(isIpLiteral('cdn.example.com')).toBe(false);
    expect(isIpLiteral('localhost')).toBe(false);
  });
});

describe('assertSafeOutboundUrl', () => {
  it('blocks non-HTTP protocols, internal hostnames, cloud metadata, and IPv4-mapped IPv6 URLs', async () => {
    const forbiddenUrls = [
      'file:///etc/passwd',
      'ftp://example.com/file.bin',
      'gopher://127.0.0.1:6379/_INFO',
      'data:text/plain;base64,SGVsbG8=',
      'http://localhost:13101/healthz',
      'http://localhost./healthz',
      'http://api.localhost/v1/models',
      'http://service.local/api',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1:6379/',
      'http://[::1]:13101/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/',
    ];
    for (const url of forbiddenUrls) {
      await expect(assertSafeOutboundUrl(url, { dnsLookup: publicDns }), url).rejects.toBeInstanceOf(SsrfBlockedError);
    }
  });

  it('blocks domains whose DNS lookup resolves to any private IP', async () => {
    const mixedDns: DnsLookupFn = async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.8', family: 4 },
    ];
    await expect(
      assertSafeOutboundUrl('https://rebind.example.test/v1/models', { dnsLookup: mixedDns }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);

    const parsed = await assertSafeOutboundUrl('https://api.example.test/v1/models', { dnsLookup: publicDns });
    expect(parsed.hostname).toBe('api.example.test');
  });

  it('allows private hosts only when allowPrivateHosts is true while still blocking bad protocols', async () => {
    const okUrl = await assertSafeOutboundUrl('http://127.0.0.1:13101/healthz', { allowPrivateHosts: true });
    expect(okUrl.hostname).toBe('127.0.0.1');
    await expect(
      assertSafeOutboundUrl('file:///etc/hosts', { allowPrivateHosts: true }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });
});

describe('safeFetch redirect and response size protections', () => {
  it('blocks redirects targeting loopback/metadata and strips auth headers across origins', async () => {
    const seenAuth: Array<string | null> = [];
    const redirectToLoopback: typeof fetch = async () =>
      new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:13101/secret' } });

    await expect(
      safeFetch('https://api.example.test/start', { fetchImpl: redirectToLoopback, dnsLookup: publicDns }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);

    const crossOriginRedirect: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      seenAuth.push(headers.get('authorization'));
      if (String(input).startsWith('https://origin-a.example.test')) {
        return new Response(null, { status: 302, headers: { location: 'https://origin-b.example.test/final' } });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const res = await safeFetch('https://origin-a.example.test/start', {
      headers: { Authorization: 'Bearer fixture-token-001' },
      fetchImpl: crossOriginRedirect,
      dnsLookup: publicDns,
    });
    expect(res.ok).toBe(true);
    expect(seenAuth).toEqual(['Bearer fixture-token-001', null]);
  });

  it('aborts immediately when Content-Length or streamed body exceeds maxResponseBytes', async () => {
    const largeHeaderFetch: typeof fetch = async () =>
      new Response('tiny', { status: 200, headers: { 'content-length': '2048' } });

    await expect(
      safeFetch('https://api.example.test/big-header', {
        maxResponseBytes: 1024,
        fetchImpl: largeHeaderFetch,
        dnsLookup: publicDns,
      }),
    ).rejects.toBeInstanceOf(ResponseSizeExceededError);

    let chunksRead = 0;
    const streamingFetch: typeof fetch = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksRead += 1;
          if (chunksRead > 10) {
            controller.close();
            return;
          }
          controller.enqueue(new Uint8Array(64));
        },
      });
      return new Response(stream, { status: 200 });
    };

    await expect(
      safeFetch('https://api.example.test/big-stream', {
        maxResponseBytes: 150,
        fetchImpl: streamingFetch,
        dnsLookup: publicDns,
      }),
    ).rejects.toBeInstanceOf(ResponseSizeExceededError);
    expect(chunksRead).toBeLessThanOrEqual(4);
  });

  it('prevents vendor HTTP drivers from reaching metadata or private IPs', async () => {
    const badChannel: ChannelConfig = {
      id: 'ssrf-ch',
      name: 'Blocked Channel',
      capability: 'LLM',
      driver: 'openai-compat',
      baseUrl: 'http://169.254.169.254/latest',
      apiKey: 'fixture-token-002',
      model: 'gpt-4o-mini',
      enabled: true,
      weight: 100,
      featureTags: [],
    };
    const llm = openAiCompatDriver.llm;
    if (llm === undefined) {
      throw new Error('openai-compat llm driver missing');
    }
    await expect(
      llm.complete(badChannel, { messages: [{ role: 'user', content: 'test' }] }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);

    const health = await openAiCompatDriver.checkConnectivity(badChannel);
    expect(health.ok).toBe(false);
    expect(health.message).toContain('禁止访问');
  });
});
