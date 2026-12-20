// Dependency injection container wiring all core domain services for @yusan/api routes.
import type { PrismaClient } from '@prisma/client';
import type { AiHubRouter } from '@yusan/ai-hub';
import type { RedisStore } from './lib/redis.js';
import type { AuthService } from './services/auth.service.js';
import type { ChannelService } from './services/channel.service.js';
import type { CreativeAssistService } from './services/creative.service.js';
import type { ApiEnv } from './services/env.js';
import type { OralEditService } from './services/oral-edit.service.js';
import type { PurgeService } from './services/purge.service.js';
import type { QueuePort } from './services/queue.service.js';
import type { QuotaService } from './services/quota.service.js';
import type { StoragePort } from './services/storage.service.js';
import type { VoiceService } from './services/voice.service.js';

export interface AppServices {
  env: ApiEnv;
  prisma: PrismaClient;
  redis: RedisStore;
  auth: AuthService;
  quota: QuotaService;
  storage: StoragePort;
  queue: QueuePort;
  channels: ChannelService;
  aiHub: AiHubRouter;
  voices: VoiceService;
  creative: CreativeAssistService;
  oralEdit: OralEditService;
  purge: PurgeService;
}
