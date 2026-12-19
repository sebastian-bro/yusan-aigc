// Isolated real production runtime helper (embedded PGlite + local disk + real buildApp) for tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_SITE_NAME } from '@yusan/shared';
import { buildApp } from '../../src/app.js';
import type { AppServices } from '../../src/app-context.js';
import { createRuntimeServices } from '../../src/index.js';
import type { QueuePort } from '../../src/services/queue.service.js';

export interface TestRuntimeOptions {
  persistentDataDir?: string;
  envOverrides?: Record<string, string | undefined>;
  stubQueue?: boolean;
}

export interface TestRuntimeHandle {
  app: FastifyInstance;
  services: AppServices;
  dataDir: string;
  close(): Promise<void>;
}

function createNoopQueue(): QueuePort {
  return {
    enqueueWorkflow: async (payload) => payload.idempotencyKey,
    removeUserJobs: async () => 0,
    drainAndObliterate: async () => 0,
    close: async () => undefined,
  };
}

export async function createTestRuntime(
  options: TestRuntimeOptions = {},
): Promise<TestRuntimeHandle> {
  const ownsDir = !options.persistentDataDir;
  const dataDir =
    options.persistentDataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-api-rt-'));
  const runtime = await createRuntimeServices(
    {
      DATA_DIR: dataDir,
      LOG_LEVEL: 'silent',
      AI_HUB_MOCK_MODE: 'false',
      ...options.envOverrides,
    },
    { memoryDb: !options.persistentDataDir },
  );
  if (options.stubQueue) {
    await runtime.services.queue.close();
    runtime.services.queue = createNoopQueue();
  }
  const app = await buildApp(runtime.services);
  return {
    app,
    services: runtime.services,
    dataDir,
    async close(): Promise<void> {
      await app.close().catch(() => undefined);
      await runtime.close().catch(() => undefined);
      if (ownsDir) {
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    },
  };
}

export async function setupAdminSession(
  app: FastifyInstance,
  creds?: { username?: string; password?: string; displayName?: string },
) {
  const username = creds?.username ?? 'admin';
  const password = creds?.password ?? 'StrongInit#2026!';
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/setup/init',
    payload: {
      adminUsername: username,
      adminPassword: password,
      adminDisplayName: creds?.displayName ?? '站点超管',
      siteName: DEFAULT_SITE_NAME,
    },
  });
  if (res.statusCode !== 201) {
    throw new Error(`setup/init failed with status ${res.statusCode}: ${res.body}`);
  }
  const token = res.json().data.accessToken as string;
  return {
    accessToken: token,
    headers: { authorization: `Bearer ${token}` },
    user: res.json().data.user as { id: string; username: string; role: string },
  };
}

export async function createAndLoginUser(
  app: FastifyInstance,
  adminHeaders: { authorization: string },
  spec: { username: string; password: string; displayName: string; videoQuotaInitial?: number },
) {
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/users',
    headers: adminHeaders,
    payload: {
      username: spec.username,
      password: spec.password,
      displayName: spec.displayName,
      role: 'USER',
      videoQuotaInitial: spec.videoQuotaInitial ?? 30,
      videoQuotaUnlimited: false,
      maxConcurrency: 4,
    },
  });
  if (createRes.statusCode !== 201) {
    throw new Error(`create user failed: ${createRes.statusCode} ${createRes.body}`);
  }
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username: spec.username, password: spec.password },
  });
  if (loginRes.statusCode !== 200) {
    throw new Error(`login user failed: ${loginRes.statusCode} ${loginRes.body}`);
  }
  const token = loginRes.json().data.accessToken as string;
  return {
    accessToken: token,
    headers: { authorization: `Bearer ${token}` },
    user: loginRes.json().data.user as { id: string; username: string; videoQuotaRemaining: number },
  };
}
