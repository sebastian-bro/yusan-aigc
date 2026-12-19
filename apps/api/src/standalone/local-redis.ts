// In-process RedisStore implementation with TTL Map and EventEmitter pub/sub for standalone mode.
import { EventEmitter } from 'node:events';
import type { RedisStore, RedisSubscriberLike } from '../lib/redis.js';

interface CacheEntry {
  value: string;
  expiresAt: number;
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function safeInvokeListener(
  listener: (chan: string, msg: string) => void,
  chan: string,
  msg: string,
): void {
  try {
    listener(chan, msg);
  } catch {
    return;
  }
}

export class LocalEventRedisStore implements RedisStore {
  public readonly prefix: string;
  private readonly kv = new Map<string, CacheEntry>();
  private readonly bus = new EventEmitter();

  constructor(prefix = 'yusan:') {
    this.prefix = prefix;
    this.bus.setMaxListeners(200);
  }

  private prefixed(key: string): string {
    return key.startsWith(this.prefix) ? key : `${this.prefix}${key}`;
  }

  async get(key: string): Promise<string | null> {
    const full = this.prefixed(key);
    const entry = this.kv.get(full);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.kv.delete(full);
      return null;
    }
    return entry.value;
  }

  async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
    const ttlMs = Math.max(1, ttlSeconds) * 1000;
    this.kv.set(this.prefixed(key), { value, expiresAt: Date.now() + ttlMs });
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.kv.delete(this.prefixed(key))) removed += 1;
    }
    return removed;
  }

  async deleteByPattern(pattern: string): Promise<number> {
    const matcher = globToRegex(this.prefixed(pattern));
    let removed = 0;
    for (const key of Array.from(this.kv.keys())) {
      if (matcher.test(key)) {
        this.kv.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  async publish(channel: string, payload: string): Promise<number> {
    const target = this.prefixed(channel);
    const count = this.bus.listenerCount(target);
    this.bus.emit(target, target, payload);
    return count;
  }

  createSubscriber(): RedisSubscriberLike {
    const subscriptions = new Map<string, (chan: string, msg: string) => void>();
    const messageListeners = new Set<(chan: string, msg: string) => void>();
    const bus = this.bus;
    const prefixKey = (ch: string) => this.prefixed(ch);

    return {
      async subscribe(channel: string): Promise<number> {
        const target = prefixKey(channel);
        if (!subscriptions.has(target)) {
          const forward = (chan: string, msg: string) => {
            for (const listener of Array.from(messageListeners)) {
              safeInvokeListener(listener, chan, msg);
            }
          };
          subscriptions.set(target, forward);
          bus.on(target, forward);
        }
        return subscriptions.size;
      },
      async unsubscribe(channel: string): Promise<number> {
        const target = prefixKey(channel);
        const forward = subscriptions.get(target);
        if (forward) {
          bus.off(target, forward);
          subscriptions.delete(target);
        }
        return subscriptions.size;
      },
      on(_event: 'message', listener: (channel: string, message: string) => void) {
        messageListeners.add(listener);
      },
      async quit(): Promise<string> {
        for (const [target, forward] of subscriptions.entries()) {
          bus.off(target, forward);
        }
        subscriptions.clear();
        messageListeners.clear();
        return 'OK';
      },
    };
  }

  async ping(): Promise<string> {
    return 'PONG';
  }

  async quit(): Promise<void> {
    this.kv.clear();
    this.bus.removeAllListeners();
  }
}
