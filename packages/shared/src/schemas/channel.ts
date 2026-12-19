// Global admin-managed 5-capability AI channel schemas and live video model capability aggregator.
import { z } from 'zod';
import {
  AspectRatioSchema,
  AuthHeaderModeSchema,
  ChannelCapabilitySchema,
  ChannelDriverSchema,
  ChannelHealthStatusSchema,
  type AspectRatio,
} from '../enums.js';

const ExtraCapabilityMetaValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
  z.array(z.number()),
]);

const DEFAULT_ASPECT_RATIOS: AspectRatio[] = ['9:16', '16:9', '1:1'];
const DEFAULT_DURATIONS = [5, 8, 10];

export const ChannelCapabilitiesMetaSchema = z
  .object({
    supportedAspectRatios: z
      .array(AspectRatioSchema)
      .min(1)
      .default(DEFAULT_ASPECT_RATIOS),
    supportedDurations: z
      .array(z.number().int().min(2).max(60))
      .min(1)
      .default(DEFAULT_DURATIONS),
    supportsImageToVideo: z.boolean().default(true),
    supportsFirstLastFrame: z.boolean().default(false),
    protocol: z.enum(['openai', 'minimax', 'fish']).optional(),
    authHeaderMode: AuthHeaderModeSchema.optional(),
    anthropicVersion: z.string().trim().max(40).optional(),
    chatPath: z.string().trim().max(120).optional(),
    imagePath: z.string().trim().max(120).optional(),
    submitPath: z.string().trim().max(120).optional(),
    pollPath: z.string().trim().max(120).optional(),
    healthPath: z.string().trim().max(120).optional(),
    ttsPath: z.string().trim().max(120).optional(),
    uploadPath: z.string().trim().max(120).optional(),
    clonePath: z.string().trim().max(120).optional(),
    defaultVoice: z.string().trim().max(80).optional(),
  })
  .catchall(ExtraCapabilityMetaValueSchema);
export type ChannelCapabilitiesMeta = z.infer<typeof ChannelCapabilitiesMetaSchema>;

export const ActiveVideoModelCapabilitySchema = z.object({
  channelId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  modelId: z.string().trim().min(1).max(120),
  aspectRatios: z.array(AspectRatioSchema).min(1),
  durations: z.array(z.number().int().min(2).max(60)).min(1),
  supportsImageToVideo: z.boolean(),
  supportsFirstLastFrame: z.boolean().default(false),
});
export type ActiveVideoModelCapability = z.infer<typeof ActiveVideoModelCapabilitySchema>;

export const VideoModelCapabilitiesSummarySchema = z.object({
  aspectRatios: z.array(AspectRatioSchema).min(1),
  durations: z.array(z.number().int().min(2).max(60)).min(1),
  defaultAspectRatio: AspectRatioSchema,
  defaultDurationSec: z.number().int().min(2).max(60),
  supportsFirstLastFrame: z.boolean().default(false),
  activeModels: z.array(ActiveVideoModelCapabilitySchema),
});
export type VideoModelCapabilitiesSummary = z.infer<
  typeof VideoModelCapabilitiesSummarySchema
>;

export const ChannelSchema = z.object({
  id: z.string().min(1),
  capability: ChannelCapabilitySchema,
  driver: ChannelDriverSchema,
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().url().max(300),
  apiKeyMask: z.string().min(1).max(64),
  modelId: z.string().trim().min(1).max(120),
  extraModels: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  capabilitiesMeta: ChannelCapabilitiesMetaSchema.default({}),
  weight: z.number().int().min(1).max(1000),
  maxConcurrency: z.number().int().min(1).max(200),
  enabled: z.boolean(),
  healthStatus: ChannelHealthStatusSchema,
  lastLatencyMs: z.number().int().min(0).nullable(),
  updatedAt: z.string().datetime(),
});
export type Channel = z.infer<typeof ChannelSchema>;

export const CreateChannelInputSchema = z.object({
  capability: ChannelCapabilitySchema,
  driver: ChannelDriverSchema,
  name: z.string().trim().min(1).max(80),
  baseUrl: z.string().trim().url().max(300),
  apiKey: z.string().trim().min(1).max(512),
  modelId: z.string().trim().min(1).max(120),
  extraModels: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  capabilitiesMeta: ChannelCapabilitiesMetaSchema.default({}),
  weight: z.number().int().min(1).max(1000).default(100),
  maxConcurrency: z.number().int().min(1).max(200).default(5),
  enabled: z.boolean().default(true),
  extraHeaders: z.record(z.string().min(1).max(64), z.string().max(256)).optional(),
});
export type CreateChannelInput = z.infer<typeof CreateChannelInputSchema>;

export const UpdateChannelInputSchema = CreateChannelInputSchema.omit({
  capability: true,
})
  .partial()
  .extend({
    apiKey: z.string().trim().min(1).max(512).optional(),
  });
export type UpdateChannelInput = z.infer<typeof UpdateChannelInputSchema>;

export const ProbeChannelInputSchema = z.object({
  capability: ChannelCapabilitySchema,
  driver: ChannelDriverSchema,
  baseUrl: z.string().trim().url().max(300),
  apiKey: z.string().trim().min(1).max(512).optional(),
  channelId: z.string().min(1).optional(),
  modelId: z.string().trim().min(1).max(120),
  capabilitiesMeta: ChannelCapabilitiesMetaSchema.default({}),
  extraHeaders: z.record(z.string().min(1).max(64), z.string().max(256)).optional(),
});
export type ProbeChannelInput = z.infer<typeof ProbeChannelInputSchema>;

export const RemoteModelItemSchema = z.object({
  id: z.string().trim().min(1).max(200),
  label: z.string().trim().min(1).max(200).optional(),
  ownedBy: z.string().trim().min(1).max(120).optional(),
});
export type RemoteModelItem = z.infer<typeof RemoteModelItemSchema>;

export const FetchChannelModelsInputSchema = z.object({
  channelId: z.string().trim().min(1).max(64).optional(),
  capability: ChannelCapabilitySchema,
  driver: ChannelDriverSchema,
  baseUrl: z.string().trim().url().max(300),
  apiKey: z.string().trim().min(1).max(512).optional(),
  modelId: z.string().trim().max(120).optional(),
  capabilitiesMeta: ChannelCapabilitiesMetaSchema.default({}),
  extraHeaders: z.record(z.string().max(80), z.string().max(400)).optional(),
});
export type FetchChannelModelsInput = z.infer<typeof FetchChannelModelsInputSchema>;

export const FetchChannelModelsResultSchema = z.object({
  ok: z.boolean(),
  supported: z.boolean(),
  models: z.array(RemoteModelItemSchema).max(500),
  latencyMs: z.number().int().min(0),
  statusCode: z.number().int().optional(),
  messageZh: z.string(),
});
export type FetchChannelModelsResult = z.infer<typeof FetchChannelModelsResultSchema>;

export const TestChannelConnectivityResultSchema = z.object({
  ok: z.boolean(),
  latencyMs: z.number().int().min(0),
  statusCode: z.number().int().min(100).max(599).optional(),
  messageZh: z.string().min(1).max(300),
  checkedAt: z.string().datetime(),
});
export type TestChannelConnectivityResult = z.infer<
  typeof TestChannelConnectivityResultSchema
>;

export const RoutingTraceSchema = z.object({
  channelId: z.string().min(1),
  channelName: z.string().min(1),
  driver: ChannelDriverSchema,
  modelId: z.string().min(1),
  capability: ChannelCapabilitySchema,
  latencyMs: z.number().int().min(0),
  attempts: z.number().int().min(1),
});
export type RoutingTrace = z.infer<typeof RoutingTraceSchema>;

function collectRatiosAndDurations(activeModels: readonly ActiveVideoModelCapability[]) {
  const ratioSet = new Set<AspectRatio>();
  const durationSet = new Set<number>();
  for (const model of activeModels) {
    for (const ratio of model.aspectRatios) {
      ratioSet.add(ratio);
    }
    for (const duration of model.durations) {
      durationSet.add(duration);
    }
  }
  const aspectRatios =
    ratioSet.size > 0 ? Array.from(ratioSet) : [...DEFAULT_ASPECT_RATIOS];
  const durations =
    durationSet.size > 0
      ? Array.from(durationSet).sort((a, b) => a - b)
      : [...DEFAULT_DURATIONS];
  return { aspectRatios, durations };
}

export function summarizeVideoModelCapabilities(
  channels: readonly Pick<
    Channel,
    'id' | 'name' | 'capability' | 'modelId' | 'enabled' | 'capabilitiesMeta'
  >[],
): VideoModelCapabilitiesSummary {
  const activeVideoChannels = channels.filter(
    (ch) => ch.capability === 'VIDEO' && ch.enabled,
  );
  const activeModels: ActiveVideoModelCapability[] = activeVideoChannels.map((ch) => {
    const meta = ChannelCapabilitiesMetaSchema.parse(ch.capabilitiesMeta ?? {});
    return {
      channelId: ch.id,
      name: ch.name,
      modelId: ch.modelId,
      aspectRatios: meta.supportedAspectRatios,
      durations: [...meta.supportedDurations].sort((a, b) => a - b),
      supportsImageToVideo: meta.supportsImageToVideo,
      supportsFirstLastFrame: meta.supportsFirstLastFrame,
    };
  });
  const { aspectRatios, durations } = collectRatiosAndDurations(activeModels);
  const defaultAspectRatio: AspectRatio = aspectRatios.includes('9:16')
    ? '9:16'
    : (aspectRatios[0] ?? '9:16');
  const defaultDurationSec = durations.includes(5)
    ? 5
    : (durations[0] ?? 5);
  return {
    aspectRatios,
    durations,
    defaultAspectRatio,
    defaultDurationSec,
    supportsFirstLastFrame: activeModels.some((m) => m.supportsFirstLastFrame),
    activeModels,
  };
}
