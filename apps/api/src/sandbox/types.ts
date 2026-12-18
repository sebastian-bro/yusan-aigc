// In-memory domain store interfaces for the simplified standalone local sandbox API server.
import type { EventEmitter } from 'node:events';
import type {
  Asset,
  Channel,
  MenuGroup,
  QuotaLedgerEntry,
  SiteBranding,
  UserProfile,
  VideoTemplate,
  VoiceProfile,
  WorkflowDetail,
} from '@yusan/shared';
import type { SandboxMediaStore } from './media.js';

export interface SandboxUser extends UserProfile {
  passwordHash: string;
  sessionVersion: number;
}

export interface SandboxChannel extends Channel {
  apiKeyEncrypted: string;
}

export interface SandboxWorkflow extends WorkflowDetail {
  idempotencyKey: string;
}

export interface SandboxStore {
  jwtSecret: string;
  masterKey: string;
  revokedTokens: Set<string>;
  globalRevokedBefore: number;
  initialized: boolean;
  branding: SiteBranding;
  users: Map<string, SandboxUser>;
  menuGroups: MenuGroup[];
  templates: VideoTemplate[];
  channels: Map<string, SandboxChannel>;
  assets: Map<string, Asset>;
  voices: Map<string, VoiceProfile>;
  workflows: Map<string, SandboxWorkflow>;
  ledgers: QuotaLedgerEntry[];
  events: EventEmitter;
  media: SandboxMediaStore;
}
