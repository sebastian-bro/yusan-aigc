// Real-runtime integration tests for POST /api/v1/admin/channels/models live remote model fetching.
import { AiHubRouter } from '@yusan/ai-hub';
import { describe, expect, it } from 'vitest';
import { ChannelService } from '../src/services/channel.service.js';
import { createAndLoginUser, createTestRuntime, setupAdminSession } from './helpers/real-runtime.js';

describe('Admin channel live remote model fetching (POST /api/v1/admin/channels/models)', () => {
  it('fetches OpenAI/Anthropic/Gemini draft models without modelId, enforces origin lock, handles unsupported/SSRF, and guards RBAC', async () => {
    const rt = await createTestRuntime({ stubQueue: true });
    const capturedRequests: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      capturedRequests.push({ url, headers });
      if (url.includes('/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.6-flash', displayName: 'Gemini 3.6 Flash' },
              { name: 'models/veo-3.1-generate-preview', displayName: 'Veo 3.1' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (headers['x-api-key']) {
        return new Response(
          JSON.stringify({
            data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            { id: 'gpt-6.2-sol', owned_by: 'openai' },
            { id: 'deepseek-v3.2', owned_by: 'deepseek' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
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
        username: 'modelsuser',
        password: 'User123456!',
        displayName: '普通商家',
      });

      const forbiddenRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: user.headers,
        payload: {
          capability: 'LLM',
          driver: 'openai-compat',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-openai-models-token',
        },
      });
      expect(forbiddenRes.statusCode).toBe(403);

      const missingKeyRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'openai-compat',
          baseUrl: 'https://93.184.216.34/v1',
        },
      });
      expect(missingKeyRes.statusCode).toBe(400);
      expect(missingKeyRes.json().error.code).toBe('VALIDATION_ERROR');

      const openaiRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'openai-compat',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-openai-models-token',
        },
      });
      expect(openaiRes.statusCode).toBe(200);
      expect(openaiRes.json().data.ok).toBe(true);
      expect(openaiRes.json().data.supported).toBe(true);
      expect(openaiRes.json().data.models.map((m: { id: string }) => m.id)).toEqual([
        'gpt-6.2-sol',
        'deepseek-v3.2',
      ]);
      expect(capturedRequests[0]?.headers.authorization).toBe('Bearer demo-openai-models-token');

      const anthropicRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-anthropic-models-token',
          capabilitiesMeta: { anthropicVersion: '2023-06-01' },
        },
      });
      expect(anthropicRes.statusCode).toBe(200);
      expect(anthropicRes.json().data.models[0]).toEqual({
        id: 'claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
      });
      expect(capturedRequests[1]?.headers['x-api-key']).toBe('demo-anthropic-models-token');
      expect(capturedRequests[1]?.headers['anthropic-version']).toBe('2023-06-01');

      const geminiRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'VLM',
          driver: 'gemini-compat',
          baseUrl: 'https://93.184.216.34/v1beta',
          apiKey: 'demo-gemini-models-token',
        },
      });
      expect(geminiRes.statusCode).toBe(200);
      expect(geminiRes.json().data.models.map((m: { id: string }) => m.id)).toEqual([
        'gemini-3.6-flash',
        'veo-3.1-generate-preview',
      ]);
      expect(capturedRequests[2]?.headers['x-goog-api-key']).toBe('demo-gemini-models-token');
      expect(await rt.services.prisma.aiChannel.count()).toBe(0);

      const klingRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'VIDEO',
          driver: 'kling-compat',
          baseUrl: 'https://93.184.216.34',
          apiKey: 'demo-kling-models-token',
        },
      });
      expect(klingRes.statusCode).toBe(200);
      expect(klingRes.json().data.ok).toBe(true);
      expect(klingRes.json().data.supported).toBe(false);
      expect(klingRes.json().data.models).toEqual([]);
      expect(String(klingRes.json().data.messageZh).length).toBeGreaterThan(0);

      const ssrfRes = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'openai-compat',
          baseUrl: 'http://127.0.0.1:3000/v1',
          apiKey: 'demo-ssrf-models-token',
        },
      });
      expect(ssrfRes.statusCode).toBe(200);
      expect(ssrfRes.json().data.ok).toBe(false);
      expect(capturedRequests).toHaveLength(3);

      const created = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels',
        headers: admin.headers,
        payload: {
          capability: 'LLM',
          driver: 'anthropic-compat',
          name: '已保存 Claude 渠道',
          baseUrl: 'https://93.184.216.34/v1',
          apiKey: 'demo-stored-models-key',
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

      const sameOriginReuse = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          channelId: savedId,
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://93.184.216.34/v1/custom',
          capabilitiesMeta: { anthropicVersion: '2023-06-01' },
        },
      });
      expect(sameOriginReuse.statusCode).toBe(200);
      expect(sameOriginReuse.json().data.ok).toBe(true);
      expect(capturedRequests[3]?.headers['x-api-key']).toBe('demo-stored-models-key');

      const foreignOriginReuse = await rt.app.inject({
        method: 'POST',
        url: '/api/v1/admin/channels/models',
        headers: admin.headers,
        payload: {
          channelId: savedId,
          capability: 'LLM',
          driver: 'anthropic-compat',
          baseUrl: 'https://1.1.1.1/v1',
        },
      });
      expect(foreignOriginReuse.statusCode).toBe(400);
      expect(foreignOriginReuse.json().error.code).toBe('VALIDATION_ERROR');
      expect(capturedRequests).toHaveLength(4);
    } finally {
      await rt.close();
    }
  });
});
