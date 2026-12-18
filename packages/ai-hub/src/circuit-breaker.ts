// Pluggable channel circuit breaker with in-memory and Redis-backed implementations.

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitSnapshot {
  state: CircuitState;
  consecutiveFailures: number;
  openedAt: number | null;
  nextAttemptAt: number | null;
  lastFailureAt: number | null;
  lastErrorMessage?: string;
}

export interface CircuitBreakerOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  halfOpenMaxProbes?: number;
  now?: () => number;
}

export interface CircuitBreakerStore {
  canExecute(channelId: string): Promise<boolean> | boolean;
  recordSuccess(channelId: string): Promise<void> | void;
  recordFailure(channelId: string, reason?: string): Promise<void> | void;
  getState(channelId: string): Promise<CircuitSnapshot> | CircuitSnapshot;
  reset(channelId: string): Promise<void> | void;
}

export interface RedisLikeClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs?: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface RedisCircuitBreakerOptions extends CircuitBreakerOptions {
  keyPrefix?: string;
}

interface CircuitRecord extends CircuitSnapshot {
  halfOpenInFlight: number;
}

const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_COOLDOWN_MS = 60_000;
const DEFAULT_HALF_OPEN_PROBES = 1;
const DEFAULT_REDIS_PREFIX = 'yusan:cb:';

function createInitialRecord(): CircuitRecord {
  return {
    state: 'CLOSED',
    consecutiveFailures: 0,
    openedAt: null,
    nextAttemptAt: null,
    lastFailureAt: null,
    halfOpenInFlight: 0,
  };
}

function toSnapshot(record: CircuitRecord, nowMs: number): CircuitSnapshot {
  const effectiveState: CircuitState =
    record.state === 'OPEN' && record.nextAttemptAt !== null && nowMs >= record.nextAttemptAt
      ? 'HALF_OPEN'
      : record.state;
  return {
    state: effectiveState,
    consecutiveFailures: record.consecutiveFailures,
    openedAt: record.openedAt,
    nextAttemptAt: record.nextAttemptAt,
    lastFailureAt: record.lastFailureAt,
    lastErrorMessage: record.lastErrorMessage,
  };
}

function evaluateCanExecute(
  record: CircuitRecord,
  nowMs: number,
  halfOpenMaxProbes: number,
): { allowed: boolean; updated: CircuitRecord } {
  if (record.state === 'CLOSED') {
    return { allowed: true, updated: record };
  }
  if (record.state === 'OPEN') {
    if (record.nextAttemptAt !== null && nowMs >= record.nextAttemptAt) {
      return {
        allowed: true,
        updated: { ...record, state: 'HALF_OPEN', halfOpenInFlight: 1 },
      };
    }
    return { allowed: false, updated: record };
  }
  if (record.halfOpenInFlight < halfOpenMaxProbes) {
    return {
      allowed: true,
      updated: { ...record, halfOpenInFlight: record.halfOpenInFlight + 1 },
    };
  }
  return { allowed: false, updated: record };
}

function applyFailure(
  record: CircuitRecord,
  nowMs: number,
  failureThreshold: number,
  cooldownMs: number,
  reason?: string,
): CircuitRecord {
  const consecutiveFailures = record.consecutiveFailures + 1;
  const shouldOpen = record.state === 'HALF_OPEN' || consecutiveFailures >= failureThreshold;
  if (shouldOpen) {
    return {
      state: 'OPEN',
      consecutiveFailures,
      openedAt: nowMs,
      nextAttemptAt: nowMs + cooldownMs,
      lastFailureAt: nowMs,
      lastErrorMessage: reason,
      halfOpenInFlight: 0,
    };
  }
  return {
    ...record,
    state: 'CLOSED',
    consecutiveFailures,
    lastFailureAt: nowMs,
    lastErrorMessage: reason,
    halfOpenInFlight: 0,
  };
}

export class MemoryCircuitBreaker implements CircuitBreakerStore {
  private readonly records = new Map<string, CircuitRecord>();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly now: () => number;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = Math.max(1, options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
    this.cooldownMs = Math.max(1, options.cooldownMs ?? DEFAULT_COOLDOWN_MS);
    this.halfOpenMaxProbes = Math.max(1, options.halfOpenMaxProbes ?? DEFAULT_HALF_OPEN_PROBES);
    this.now = options.now ?? (() => Date.now());
  }

  canExecute(channelId: string): boolean {
    const existing = this.records.get(channelId);
    if (existing === undefined) {
      return true;
    }
    const { allowed, updated } = evaluateCanExecute(existing, this.now(), this.halfOpenMaxProbes);
    if (updated !== existing) {
      this.records.set(channelId, updated);
    }
    return allowed;
  }

  recordSuccess(channelId: string): void {
    this.records.set(channelId, createInitialRecord());
  }

  recordFailure(channelId: string, reason?: string): void {
    const existing = this.records.get(channelId) ?? createInitialRecord();
    const updated = applyFailure(
      existing,
      this.now(),
      this.failureThreshold,
      this.cooldownMs,
      reason,
    );
    this.records.set(channelId, updated);
  }

  getState(channelId: string): CircuitSnapshot {
    const existing = this.records.get(channelId) ?? createInitialRecord();
    return toSnapshot(existing, this.now());
  }

  reset(channelId: string): void {
    this.records.delete(channelId);
  }
}

function parseStoredRecord(raw: string | null): CircuitRecord {
  if (raw === null) {
    return createInitialRecord();
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return createInitialRecord();
    }
    const rec = parsed as Partial<CircuitRecord>;
    const state: CircuitState =
      rec.state === 'OPEN' || rec.state === 'HALF_OPEN' || rec.state === 'CLOSED'
        ? rec.state
        : 'CLOSED';
    return {
      state,
      consecutiveFailures: typeof rec.consecutiveFailures === 'number' ? rec.consecutiveFailures : 0,
      openedAt: typeof rec.openedAt === 'number' ? rec.openedAt : null,
      nextAttemptAt: typeof rec.nextAttemptAt === 'number' ? rec.nextAttemptAt : null,
      lastFailureAt: typeof rec.lastFailureAt === 'number' ? rec.lastFailureAt : null,
      lastErrorMessage: typeof rec.lastErrorMessage === 'string' ? rec.lastErrorMessage : undefined,
      halfOpenInFlight: typeof rec.halfOpenInFlight === 'number' ? rec.halfOpenInFlight : 0,
    };
  } catch {
    return createInitialRecord();
  }
}

export class RedisCircuitBreaker implements CircuitBreakerStore {
  private readonly client: RedisLikeClient;
  private readonly keyPrefix: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly now: () => number;

  constructor(client: RedisLikeClient, options: RedisCircuitBreakerOptions = {}) {
    this.client = client;
    this.keyPrefix = options.keyPrefix ?? DEFAULT_REDIS_PREFIX;
    this.failureThreshold = Math.max(1, options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD);
    this.cooldownMs = Math.max(1, options.cooldownMs ?? DEFAULT_COOLDOWN_MS);
    this.halfOpenMaxProbes = Math.max(1, options.halfOpenMaxProbes ?? DEFAULT_HALF_OPEN_PROBES);
    this.now = options.now ?? (() => Date.now());
  }

  private key(channelId: string): string {
    return `${this.keyPrefix}${channelId}`;
  }

  private ttlMs(): number {
    return Math.max(this.cooldownMs * 4, 300_000);
  }

  async canExecute(channelId: string): Promise<boolean> {
    const existing = parseStoredRecord(await this.client.get(this.key(channelId)));
    const { allowed, updated } = evaluateCanExecute(existing, this.now(), this.halfOpenMaxProbes);
    if (updated !== existing) {
      await this.client.set(this.key(channelId), JSON.stringify(updated), this.ttlMs());
    }
    return allowed;
  }

  async recordSuccess(channelId: string): Promise<void> {
    await this.client.del(this.key(channelId));
  }

  async recordFailure(channelId: string, reason?: string): Promise<void> {
    const existing = parseStoredRecord(await this.client.get(this.key(channelId)));
    const updated = applyFailure(
      existing,
      this.now(),
      this.failureThreshold,
      this.cooldownMs,
      reason,
    );
    await this.client.set(this.key(channelId), JSON.stringify(updated), this.ttlMs());
  }

  async getState(channelId: string): Promise<CircuitSnapshot> {
    const existing = parseStoredRecord(await this.client.get(this.key(channelId)));
    return toSnapshot(existing, this.now());
  }

  async reset(channelId: string): Promise<void> {
    await this.client.del(this.key(channelId));
  }
}
