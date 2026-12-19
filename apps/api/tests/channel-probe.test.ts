// Integration tests for POST /api/v1/admin/channels/probe and multi-protocol channel CRUD persistence.
import { AiHubRouter } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import { ChannelService } from '../src/services/channel.service.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

describe('Admin channel pre-save probe and 10-protocol channel persistence', () => {
  it('probes draft channels (anthropic/gemini), reuses stored channelId key, blocks SSRF, and enforces admin RBAC', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const capturedRequests: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const headersObj: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headersObj[k.toLowerCase()] = v;
      });
      capturedRequests.push({ url: String(input), headers: headersObj });
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const router = new AiHubRouter({ fetchImpl: fetchMock });
    rt.services.channels = new ChannelService(
      rt.services.prisma,
      rt.services.env.ENCRYPTION_MASTER_KEY,
      router,
    );
    try {
      const admin = await setupAdminSession(rt.app);
      const user = await createAndLoginUser(rt.app, admin.headers, {
        username: 'normaluser',
        password: 'User123456!',
        displayName: '普通商家',
      });

      const forbiddenRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: user.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-anthropic-token-001',
          modelId: 'claude-sonnet-5-5',
        },
      });
      expect(forbiddenRes.statusCode).toBe(403);

      const missingKeyRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1',
          modelId: 'claude-sonnet-5-5',
        },
      });
      expect(missingKeyRes.statusCode).toBe(400);
      expect(missingKeyRes.json().error.code).toBe('VALIDATION_ERROR');

      const anthropicProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-anthropic-token-001',
          modelId: 'claude-sonnet-5-5',
          capabilitiesMeta: { anthropicVersion: '2023-06-01' },
        },
      });
      expect(anthropicProbe.statusCode).toBe(200);
      expect(anthropicProbe.json().data.ok).toBe(true);
      expect(capturedRequests[0]?.headers['x-api-key']).toBe('demo-anthropic-token-001');
      expect(capturedRequests[0]?.headers['anthropic-version']).toBe('2023-06-01');
      expect(await rt.services.prisma.aiChannel.count()).toBe(0);

      const geminiProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          capability: 'VLM',
          driver: 'gemini-compat',
          baseUrl: 'https://93.184.216.34/v1beta',
          apiKey: 'demo-gemini-token-002',
          modelId: 'gemini-3.6-flash',
        },
      });
      expect(geminiProbe.statusCode).toBe(200);
      expect(geminiProbe.json().data.ok).toBe(true);
      expect(capturedRequests[1]?.headers['x-goog-api-key']).toBe('demo-gemini-token-002');

      const ssrfProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'openai-compat',
          baseUrl: 'http://127.0.0.1:3000/v1',
          apiKey: 'demo-ssrf-token-003',
          modelId: 'gpt-6.2-sol',
        },
      });
      expect(ssrfProbe.statusCode).toBe(200);
      expect(ssrfProbe.json().data.ok).toBe(false);
      expect(String(ssrfProbe.json().data.messageZh)).toMatch(/内网|私有|保留|禁止/);

      const created = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          name: 'Claude 主力文案',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-stored-claude-token',
          modelId: 'claude-sonnet-5-5',
          extraModels: [],
          capabilitiesMeta: { anthropicVersion: '2023-06-01' },
          weight: 100,
          maxConcurrency: 5,
          enabled: true,
        },
      });
      expect(created.statusCode).toBe(201);
      const savedId = created.json().data.id as string;

      const reuseProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          channelId: savedId,
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1/custom',
          modelId: 'claude-sonnet-5-5',
          capabilitiesMeta: { anthropicVersion: '2023-06-01' },
        },
      });
      expect(reuseProbe.statusCode).toBe(200);
      expect(reuseProbe.json().data.ok).toBe(true);
      expect(capturedRequests[2]?.headers['x-api-key']).toBe('demo-stored-claude-token');

      const foreignHostProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          channelId: savedId,
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://1.1.1.1/v1',
          modelId: 'claude-sonnet-5-5',
        },
      });
      expect(foreignHostProbe.statusCode).toBe(400);
      expect(foreignHostProbe.json().error.code).toBe('VALIDATION_ERROR');
      expect(String(foreignHostProbe.json().error.message)).toContain('修改渠道域名/地址时');

      const schemeDowngradeProbe = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/probe',
        headers: admin.headers,
        payload: {
          channelId: savedId,
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'http://93.184.216.34/v1',
          modelId: 'claude-sonnet-5-5',
        },
      });
      expect(schemeDowngradeProbe.statusCode).toBe(400);
      expect(schemeDowngradeProbe.json().error.code).toBe('VALIDATION_ERROR');
      expect(capturedRequests).toHaveLength(3);
    } finally {
      await rt.close();
    }
  });

  it('creates and lists anthropic, gemini, dashscope, minimax, and vidu channels preserving capabilitiesMeta', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    try {
      const admin = await setupAdminSession(rt.app);
      const specs = [
        {
          capability: 'LLM',
          driver: 'anthropic-compat',
          name: 'Claude 5.5',
          baseUrl: 'https://api.anthropic.com/v1',
          modelId: 'claude-sonnet-5-5',
          capabilitiesMeta: { authHeaderMode: 'x-api-key', anthropicVersion: '2023-06-01', chatPath: '/v1/messages', healthPath: '/v1/models' },
        },
        {
          capability: 'IMAGE',
          driver: 'gemini-compat',
          name: 'Nano Banana 2.1',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          modelId: 'gemini-nano-banana-2.1',
          capabilitiesMeta: { authHeaderMode: 'x-goog-api-key', healthPath: '/v1beta/models' },
        },
        {
          capability: 'VIDEO',
          driver: 'dashscope-compat',
          name: 'Wan2.6 视频',
          baseUrl: 'https://dashscope.aliyuncs.com',
          modelId: 'wan2.6-i2v',
          capabilitiesMeta: {
            supportedAspectRatios: ['9:16', '16:9'],
            supportedDurations: [5, 10],
            supportsImageToVideo: true,
            supportsFirstLastFrame: true,
            submitPath: '/api/v1/services/aigc/video-generation/video-synthesis',
            pollPath: '/api/v1/tasks/{id}',
          },
        },
        {
          capability: 'VIDEO',
          driver: 'minimax-compat',
          name: 'MiniMax 海螺 2.3',
          baseUrl: 'https://api.minimaxi.com',
          modelId: 'MiniMax-Hailuo-2.3',
          capabilitiesMeta: { supportedAspectRatios: ['9:16', '16:9'], supportedDurations: [6, 10], supportsImageToVideo: true, supportsFirstLastFrame: true },
        },
        {
          capability: 'VIDEO',
          driver: 'vidu-compat',
          name: '生数 Vidu Q3 Pro',
          baseUrl: 'https://api.vidu.cn',
          modelId: 'viduq3-pro',
          capabilitiesMeta: { authHeaderMode: 'token', supportedAspectRatios: ['9:16', '16:9', '1:1'], supportedDurations: [4, 5, 8], supportsImageToVideo: true, supportsFirstLastFrame: true },
        },
      ];
      for (let i = 0; i < specs.length; i += 1) {
        const res = await rt.app.inject({
          method: 'POST',
          url: '/api/v1/admin/channels',
          headers: admin.headers,
          payload: {
            ...specs[i],
            apiKey: `demo-multi-proto-token-00${i + 1}`,
            extraModels: [],
            weight: 100,
            maxConcurrency: 5,
            enabled: true,
          },
        });
        expect(res.statusCode).toBe(201);
      }

      const listed = await rt.app.inject({
        method: 'GET',
        url: '/api/v1/admin/channels',
        headers: admin.headers,
      });
      expect(listed.statusCode).toBe(200);
      const rows = listed.json().data as Array<{
        driver: string;
        capabilitiesMeta: Record<string, unknown>;
      }>;
      expect(rows).toHaveLength(5);
      const byDriver = new Map(rows.map((r) => [r.driver, r]));
      expect(byDriver.get('anthropic-compat')?.capabilitiesMeta.authHeaderMode).toBe('x-api-key');
      expect(byDriver.get('anthropic-compat')?.capabilitiesMeta.chatPath).toBe('/v1/messages');
      expect(byDriver.get('gemini-compat')?.capabilitiesMeta.authHeaderMode).toBe('x-goog-api-key');
      expect(byDriver.get('dashscope-compat')?.capabilitiesMeta.supportsFirstLastFrame).toBe(true);
      expect(byDriver.get('dashscope-compat')?.capabilitiesMeta.pollPath).toBe('/api/v1/tasks/{id}');
      expect(byDriver.get('minimax-compat')?.capabilitiesMeta.supportsFirstLastFrame).toBe(true);
      expect(byDriver.get('vidu-compat')?.capabilitiesMeta.authHeaderMode).toBe('token');
      expect(byDriver.get('vidu-compat')?.capabilitiesMeta.supportsFirstLastFrame).toBe(true);

      const catalog = await rt.app.inject({ method: 'GET', url: '/api/v1/catalog/menus' });
      expect(catalog.json().data.videoCapabilities.supportsFirstLastFrame).toBe(true);
    } finally {
      await rt.close();
    }
  });
});
