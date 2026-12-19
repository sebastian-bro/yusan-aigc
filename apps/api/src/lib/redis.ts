// Isolated ioredis client wrapper, key prefix utilities, and DI RedisStore interface.
import { Redis } from 'ioredis';

export interface RedisSubscriberLike {
  subscribe(channel: string): Promise<unknown>;
  unsubscribe(channel: string): Promise<unknown>;
  on(event: 'message', listener: (channel: string, message: string) => void): unknown;
  quit(): Promise<unknown>;
}

export interface RedisStore {
  get(key: string): Promise<string | null>;
  setEx(key: string, ttlSeconds: number, value: string): Promise<void>;
  del(...keys: string[]): Promise<number>;
  deleteByPattern(pattern: string): Promise<number>;
  publish(channel: string, payload: string): Promise<number>;
  createSubscriber(): RedisSubscriberLike;
  ping(): Promise<string>;
  quit(): Promise<void>;
}

export class IoRedisStore implements RedisStore {
  public readonly client: Redis;
  private readonly redisUrl: string;
  public readonly prefix: string;

  constructor(redisUrl: string, prefix = 'yusan:') {
    this.redisUrl = redisUrl;
    this.prefix = prefix;
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
  }

  private prefixed(key: string): string {
    return key.startsWith(this.prefix) ? key : `${this.prefix}${key}`;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(this.prefixed(key));
  }

  async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
    await this.client.set(this.prefixed(key), value, 'EX', Math.max(1, ttlSeconds));
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }
    return this.client.del(...keys.map((k) => this.prefixed(k)));
  }

  async deleteByPattern(pattern: string): Promise<number> {
    const matchPattern = this.prefixed(pattern);
    let cursor = '0';
    let removed = 0;
    do {
      const [nextCursor, keys] = await this.client.scan(
        cursor,
        'MATCH',
        matchPattern,
        'COUNT',
        200,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        removed += await this.client.del(...keys);
      }
    } while (cursor !== '0');
    return removed;
  }

  async publish(channel: string, payload: string): Promise<number> {
    return this.client.publish(this.prefixed(channel), payload);
  }

  createSubscriber(): RedisSubscriberLike {
    return new Redis(this.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
    });
  }

  async ping(): Promise<string> {
    return this.client.ping();
  }

  async quit(): Promise<void> {
    await this.client.quit();
  }
}
