// Regression tests covering standalone runtime health, queue teardown, persister timeouts, sidecar guards, and backups.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { createMinimalValidPngBuffer } from '../src/lib/demo-pack.js';
import { validateProxyStorageKey } from '../src/lib/storage-url.js';
import { startEmbeddedPostgres } from '../src/standalone/embedded-postgres.js';
import { InProcessQueueService } from '../src/standalone/in-process-queue.js';
import { LocalDiskMediaPersister } from '../src/standalone/local-media-persister.js';
import { LocalEventRedisStore } from '../src/standalone/local-redis.js';
import { LocalDiskStorageService } from '../src/standalone/local-storage.js';
import { loadApiEnv } from '../src/services/env.js';
import type { WorkflowQueuePayload } from '../src/services/queue-contracts.js';
import { createTestRuntime } from './helpers/real-runtime.js';

function makeQueuePayload(id: string, userId: string): WorkflowQueuePayload {
  return {
    jobType: 'video_generate',
    workflowId: `wf-${id}`,
    userId,
    idempotencyKey: `idem-${id}`,
    reservedVideos: 1,
    structureMode: 'SINGLE_CLIP',
    aspectRatio: '9:16',
    clipDurationSec: 5,
    sourceAssets: [],
    template: {
      id: 'tpl-1',
      slug: 'viral-shop',
      name: '门店爆款',
      category: 'RESTAURANT',
      tagline: '门店实拍',
      styleGuideSummary: '写实镜头',
      suggestedStructureMode: 'SINGLE_CLIP',
      videoCostCount: 1,
      shortRule: '突出实拍',
      fullSkillMd: '# skill',
    },
    menuItems: [],
    rescueBlurryPhotos: false,
    selectedSegmentImageUrls: {},
    enableAudio: false,
    enableSubtitle: false,
    generateKeyframes: false,
  };
}

function createAbortAwareFetch(): typeof fetch {
  return ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const sig = init?.signal;
      if (sig?.aborted) {
        reject(sig.reason ?? new Error('aborted'));
        return;
      }
      sig?.addEventListener('abort', () => reject(sig.reason ?? new Error('aborted')), { once: true });
    })) as typeof fetch;
}

describe('Standalone runtime audit remediations', () => {
  it('reports real services map in /api/health for standalone embedded/local and degraded down states', async () => {
    const rt = await createTestRuntime();
    try {
      const okRes = await rt.app.inject({ method: 'GET', url: '/api/health' });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().data.services).toEqual({
        api: 'up',
        database: 'embedded',
        redis: 'local',
        storage: 'local',
      });

      const origPing = rt.services.redis.ping.bind(rt.services.redis);
      rt.services.redis.ping = async () => {
        throw new Error('redis unreachable');
      };
      const degradedRes = await rt.app.inject({ method: 'GET', url: '/api/health' });
      rt.services.redis.ping = origPing;
      expect(degradedRes.statusCode).toBe(503);
      expect(degradedRes.json().data.status).toBe('degraded');
      expect(degradedRes.json().data.services).toEqual({
        api: 'up',
        database: 'embedded',
        redis: 'down',
        storage: 'local',
      });
    } finally {
      await rt.close();
    }
  });

  it('blocks .meta.json sidecar access and prevents deletePrefix(.) from removing rootDir', async () => {
    expect(validateProxyStorageKey('users/u1/assets/dish.png.meta.json')).toBeNull();
    expect(validateProxyStorageKey('users/u1/assets/dish.png.META.JSON')).toBeNull();

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-local-storage-'));
    try {
      const storage = new LocalDiskStorageService(tmpRoot);
      const saved = await storage.uploadValidatedAsset('user1', 'dish.png', createMinimalValidPngBuffer());
      await expect(storage.headObject(`${saved.storageKey}.meta.json`)).rejects.toThrow(/不合法/);
      await expect(storage.getObjectWithMeta(`${saved.storageKey}.meta.json`)).rejects.toThrow(/不合法/);
      await expect(storage.deletePrefix('.')).rejects.toThrow(/超出安全目录范围/);
      await expect(storage.deletePrefix('./')).rejects.toThrow(/超出安全目录范围/);
      expect(fs.existsSync(tmpRoot)).toBe(true);
      expect((await storage.headObject(saved.storageKey)).contentLength).toBeGreaterThan(0);

      const cleared = await storage.deletePrefix('');
      expect(cleared).toBe(1);
      expect(fs.existsSync(tmpRoot)).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('awaits aborted running job teardown before drainAndObliterate resolves', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-queue-drain-'));
    try {
      const storage = new LocalDiskStorageService(path.join(tmpDir, 'media'));
      const redis = new LocalEventRedisStore('yusan:');
      const env = loadApiEnv({ DATA_DIR: tmpDir });
      let startedResolve!: () => void;
      const started = new Promise<void>((resolve) => {
        startedResolve = resolve;
      });
      let unwound = false;
      const queue = new InProcessQueueService({
        prisma: {} as PrismaClient,
        redis,
        storage,
        env,
        orchestrator: {
          async execute(_rawPayload, signal) {
            startedResolve();
            await new Promise<void>((resolve) => {
              signal?.addEventListener('abort', () => {
                setTimeout(() => {
                  unwound = true;
                  resolve();
                }, 40);
              }, { once: true });
            });
          },
        },
      });
      await queue.enqueueWorkflow(makeQueuePayload('active', 'u-1'), 50);
      await queue.enqueueWorkflow(makeQueuePayload('queued', 'u-1'), 10);
      await started;
      const drained = await queue.drainAndObliterate();
      expect(drained).toBe(2);
      expect(unwound).toBe(true);
      await queue.close();
      await redis.quit();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('awaits matching user job teardown in removeUserJobs and executes remaining priorities ascending', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-queue-prio-'));
    try {
      const storage = new LocalDiskStorageService(path.join(tmpDir, 'media'));
      const redis = new LocalEventRedisStore('yusan:');
      const env = loadApiEnv({ DATA_DIR: tmpDir });
      let userStartedResolve!: () => void;
      const userStarted = new Promise<void>((resolve) => {
        userStartedResolve = resolve;
      });
      let userUnwound = false;
      const order: string[] = [];
      const queue = new InProcessQueueService({
        prisma: {} as PrismaClient,
        redis,
        storage,
        env,
        orchestrator: {
          async execute(rawPayload, signal) {
            const p = rawPayload as WorkflowQueuePayload;
            order.push(p.idempotencyKey);
            if (p.idempotencyKey === 'idem-block') {
              userStartedResolve();
              await new Promise<void>((resolve) => {
                signal?.addEventListener('abort', () => {
                  setTimeout(() => {
                    userUnwound = true;
                    resolve();
                  }, 30);
                }, { once: true });
              });
            }
          },
        },
      });
      await queue.enqueueWorkflow(makeQueuePayload('block', 'u-del'), 50);
      await userStarted;
      await queue.enqueueWorkflow(makeQueuePayload('low', 'u-keep'), 50);
      await queue.enqueueWorkflow(makeQueuePayload('high', 'u-keep'), 1);
      await queue.enqueueWorkflow(makeQueuePayload('mid', 'u-keep'), 10);
      const removed = await queue.removeUserJobs('u-del');
      expect(removed).toBe(1);
      expect(userUnwound).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(order).toEqual(['idem-block', 'idem-high', 'idem-mid', 'idem-low']);
      await queue.close();
      await redis.quit();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('aborts hung upstream fetches in LocalDiskMediaPersister using configured timeoutMs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-persister-timeout-'));
    try {
      const storage = new LocalDiskStorageService(tmpDir);
      const persister = new LocalDiskMediaPersister(storage, {
        timeoutMs: 60,
        fetchImpl: createAbortAwareFetch(),
      });
      const startedAt = Date.now();
      await expect(
        persister.persistFromUrl({
          sourceUrl: 'https://93.184.216.34/clip.mp4',
          userId: 'u1',
          workflowId: 'wf1',
          fallbackExtension: 'mp4',
        }),
      ).rejects.toThrow();
      await expect(persister.readBuffer('https://93.184.216.34/clip.mp4')).rejects.toThrow();
      expect(Date.now() - startedAt).toBeLessThan(3000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('isolates synchronous throwing SSE listeners in LocalEventRedisStore.publish', async () => {
    const redis = new LocalEventRedisStore('yusan:');
    const sub = redis.createSubscriber();
    const received: string[] = [];
    sub.on('message', () => {
      throw new Error('disconnected socket write');
    });
    sub.on('message', (_chan, msg) => {
      received.push(msg);
    });
    await sub.subscribe('wf:test-1');
    await expect(redis.publish('wf:test-1', '{"progress":88}')).resolves.toBe(1);
    expect(received).toEqual(['{"progress":88}']);
    await sub.quit();
    await redis.quit();
  });

  it('excludes postmaster.pid from PGlite schema upgrade backups', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yusan-pg-upgrade-'));
    try {
      const first = await startEmbeddedPostgres({ dataDir: tmpDir });
      await first.close();

      const pgDataDir = path.join(tmpDir, 'pgdata');
      const rawDb = await PGlite.create(pgDataDir);
      await rawDb.query('UPDATE "_yusan_schema_meta" SET "version" = 1 WHERE "id" = 1');
      await rawDb.close();

      const upgraded = await startEmbeddedPostgres({ dataDir: tmpDir });
      await upgraded.close();

      const backupsRoot = path.join(tmpDir, 'backups');
      const entries = fs.readdirSync(backupsRoot);
      const upgradeDir = entries.find((name) => name.startsWith('pgdata-v1-to-v2-'));
      expect(upgradeDir).toBeDefined();
      const fullBackupDir = path.join(backupsRoot, upgradeDir!);
      expect(fs.existsSync(path.join(fullBackupDir, 'PG_VERSION'))).toBe(true);
      expect(fs.existsSync(path.join(fullBackupDir, 'postmaster.pid'))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
