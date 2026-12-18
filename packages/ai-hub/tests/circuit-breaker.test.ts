// Unit tests for in-memory and Redis-backed circuit breaker state transitions.
import { describe, expect, it } from 'vitest';
import {
  MemoryCircuitBreaker,
  RedisCircuitBreaker,
  type RedisLikeClient,
} from '../src/index.js';

function createFakeRedis(): { client: RedisLikeClient; store: Map<string, string> } {
  const store = new Map<string, string>();
  const client: RedisLikeClient = {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
    async del(key) {
      store.delete(key);
    },
  };
  return { client, store };
}

describe('MemoryCircuitBreaker', () => {
  it('opens after threshold failures, cools down, and recovers through half-open', () => {
    let clock = 1_000;
    const cb = new MemoryCircuitBreaker({
      failureThreshold: 3,
      cooldownMs: 10_000,
      halfOpenMaxProbes: 1,
      now: () => clock,
    });

    expect(cb.canExecute('ch-1')).toBe(true);
    cb.recordFailure('ch-1', '502');
    cb.recordFailure('ch-1', '503');
    expect(cb.getState('ch-1').state).toBe('CLOSED');
    expect(cb.canExecute('ch-1')).toBe(true);

    cb.recordFailure('ch-1', '429');
    expect(cb.getState('ch-1').state).toBe('OPEN');
    expect(cb.canExecute('ch-1')).toBe(false);

    clock += 9_999;
    expect(cb.canExecute('ch-1')).toBe(false);

    clock += 1;
    expect(cb.getState('ch-1').state).toBe('HALF_OPEN');
    expect(cb.canExecute('ch-1')).toBe(true);
    expect(cb.canExecute('ch-1')).toBe(false);

    cb.recordSuccess('ch-1');
    const recovered = cb.getState('ch-1');
    expect(recovered.state).toBe('CLOSED');
    expect(recovered.consecutiveFailures).toBe(0);
    expect(cb.canExecute('ch-1')).toBe(true);
  });

  it('re-opens immediately if a half-open probe fails', () => {
    let clock = 5_000;
    const cb = new MemoryCircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 5_000,
      now: () => clock,
    });

    cb.recordFailure('ch-2', 'timeout');
    cb.recordFailure('ch-2', 'timeout');
    expect(cb.getState('ch-2').state).toBe('OPEN');

    clock += 5_000;
    expect(cb.canExecute('ch-2')).toBe(true);
    cb.recordFailure('ch-2', 'still failing');

    const reopened = cb.getState('ch-2');
    expect(reopened.state).toBe('OPEN');
    expect(reopened.nextAttemptAt).toBe(15_000);
    expect(cb.canExecute('ch-2')).toBe(false);
  });

  it('resets consecutive failure counter after a successful execution', () => {
    const cb = new MemoryCircuitBreaker({ failureThreshold: 2, cooldownMs: 5_000 });
    cb.recordFailure('ch-3', '500');
    cb.recordSuccess('ch-3');
    cb.recordFailure('ch-3', '500');
    expect(cb.getState('ch-3').state).toBe('CLOSED');
    expect(cb.getState('ch-3').consecutiveFailures).toBe(1);
  });
});

describe('RedisCircuitBreaker', () => {
  it('persists state with yusan:cb: prefix and handles open to recovery transitions', async () => {
    let clock = 10_000;
    const { client, store } = createFakeRedis();
    const cb = new RedisCircuitBreaker(client, {
      failureThreshold: 2,
      cooldownMs: 8_000,
      now: () => clock,
    });

    await cb.recordFailure('video-a', '429');
    await cb.recordFailure('video-a', '503');
    expect(store.has('yusan:cb:video-a')).toBe(true);
    expect(await cb.canExecute('video-a')).toBe(false);

    clock += 8_000;
    expect(await cb.canExecute('video-a')).toBe(true);
    expect(await cb.canExecute('video-a')).toBe(false);

    await cb.recordSuccess('video-a');
    expect(store.has('yusan:cb:video-a')).toBe(false);
    expect((await cb.getState('video-a')).state).toBe('CLOSED');
  });
});
