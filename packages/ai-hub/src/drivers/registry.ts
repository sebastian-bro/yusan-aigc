// Driver registry mapping channel driver IDs to vendor-isolated adapter implementations.
import { AiHubError } from '../errors.js';
import type { ChannelDriverId } from '../types.js';
import { jimengCompatDriver } from './jimeng-compat.js';
import { klingCompatDriver } from './kling-compat.js';
import { mockDriver } from './mock.js';
import { muse2ApiDriver } from './muse2api.js';
import { openAiCompatDriver } from './openai-compat.js';
import { ttsCompatDriver } from './tts-compat.js';
import type { ChannelDriverAdapter } from './types.js';

const BUILTIN_DRIVERS: readonly ChannelDriverAdapter[] = [
  openAiCompatDriver,
  muse2ApiDriver,
  klingCompatDriver,
  jimengCompatDriver,
  ttsCompatDriver,
  mockDriver,
];

export class DriverRegistry {
  private readonly adapters = new Map<ChannelDriverId, ChannelDriverAdapter>();

  constructor(initialAdapters: readonly ChannelDriverAdapter[] = BUILTIN_DRIVERS) {
    for (const adapter of initialAdapters) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  register(adapter: ChannelDriverAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  has(driverId: ChannelDriverId): boolean {
    return this.adapters.has(driverId);
  }

  get(driverId: ChannelDriverId): ChannelDriverAdapter {
    const adapter = this.adapters.get(driverId);
    if (adapter === undefined) {
      throw new AiHubError('UNKNOWN_DRIVER', `未注册的模型渠道驱动: ${driverId}`);
    }
    return adapter;
  }

  list(): ChannelDriverAdapter[] {
    return Array.from(this.adapters.values());
  }
}

const defaultRegistry = new DriverRegistry();

export function createDefaultDriverRegistry(): DriverRegistry {
  return new DriverRegistry();
}

export function getDriver(driverId: ChannelDriverId): ChannelDriverAdapter {
  return defaultRegistry.get(driverId);
}
