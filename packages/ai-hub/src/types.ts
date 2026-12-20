// Core domain types, global channel configuration, and unified 5-capability model contracts.
import type { AiHubErrorCode } from './errors.js';

export const CHANNEL_CAPABILITIES = ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO', 'CODE_VIDEO'] as const;
export type ChannelCapability = (typeof CHANNEL_CAPABILITIES)[number];

export const AUTH_HEADER_MODES = ['bearer', 'x-api-key', 'x-goog-api-key', 'token'] as const;
export type AuthHeaderMode = (typeof AUTH_HEADER_MODES)[number];

export const CHANNEL_DRIVERS = [
  'openai-compat',
  'anthropic-compat',
  'gemini-compat',
  'dashscope-compat',
  'kling-compat',
  'jimeng-compat',
  'minimax-compat',
  'vidu-compat',
  'muse2api',
  'tts-compat',
  'mock',
] as const;
export type ChannelDriverId = (typeof CHANNEL_DRIVERS)[number];
export type ChannelDriver = ChannelDriverId;

export interface ChannelConfig {
  id: string;
  name: string;
  capability: ChannelCapability;
  driver: ChannelDriverId;
  baseUrl: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  weight: number;
  priority?: number;
  maxConcurrency?: number;
  featureTags: string[];
  timeoutMs?: number;
  extraConfig?: Record<string, unknown>;
}

export interface RoutingContext {
  capability: ChannelCapability;
  requiredFeatureTags?: string[];
  preferredChannelIds?: string[];
  maxAttempts?: number;
  signal?: AbortSignal;
}

export type CapabilityRoutingContext = Omit<RoutingContext, 'capability'>;

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface VlmAnalyzeRequest {
  imageUrl?: string;
  imageBase64?: string;
  imageMimeType?: string;
  prompt: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
}

export interface VlmAnalysisTags {
  category: string;
  subjects: string[];
  colors: string[];
  scene: string;
  mood: string;
  sellingPoints: string[];
  composition: string;
}

export interface VlmAnalyzeResult {
  tags: VlmAnalysisTags;
  summary: string;
  rawContent: string;
  usage?: TokenUsage;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface InlineMediaAttachment {
  base64: string;
  mimeType: string;
}

export interface LlmCompleteRequest {
  messages: LlmMessage[];
  responseFormat?: 'text' | 'json';
  maxTokens?: number;
  temperature?: number;
  inlineImages?: readonly InlineMediaAttachment[];
  inlineAudio?: InlineMediaAttachment;
}

export interface LlmCompleteResult {
  content: string;
  parsedJson?: Record<string, unknown>;
  usage?: TokenUsage;
}

export interface ImageGenerateRequest {
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  size?: string;
  referenceImageUrl?: string;
  referenceImageUrls?: string[];
  maskImageUrl?: string;
  editStrength?: number;
  count?: number;
  style?: string;
}

export interface ImageAsset {
  url?: string;
  base64?: string;
  mimeType?: string;
  revisedPrompt?: string;
}

export interface ImageGenerateResult {
  images: ImageAsset[];
  taskId?: string;
}

export type VideoTaskStatus = 'QUEUED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';

export interface VideoSubmitRequest {
  prompt: string;
  negativePrompt?: string;
  imageUrl?: string;
  endImageUrl?: string;
  referenceImageUrls?: string[];
  aspectRatio?: string;
  durationSeconds?: number;
  resolution?: string;
  seed?: number;
  mode?: string;
}

export interface VideoSubmitResult {
  taskId: string;
  status: VideoTaskStatus;
  videoUrl?: string;
  coverUrl?: string;
  downloadHeaders?: Record<string, string>;
  rawStatus?: string;
}

export interface VideoPollRequest {
  taskId: string;
}

export interface VideoPollResult {
  taskId: string;
  status: VideoTaskStatus;
  progress?: number;
  videoUrl?: string;
  coverUrl?: string;
  downloadHeaders?: Record<string, string>;
  durationSeconds?: number;
  errorMessage?: string;
  rawStatus?: string;
}

export type AudioFormat = 'mp3' | 'wav' | 'aac' | 'opus';

export interface AudioSynthesizeRequest {
  text: string;
  voice?: string;
  speed?: number;
  format?: AudioFormat;
  language?: string;
}

export interface AudioSynthesizeResult {
  audioUrl?: string;
  audioBase64?: string;
  format: AudioFormat;
  durationMs?: number;
  mimeType: string;
}

export interface VoiceCloneRequest {
  audioBuffer: Buffer;
  fileName: string;
  mimeType: string;
  voiceName: string;
  previewText?: string;
}

export interface VoiceCloneResult {
  providerVoiceId: string;
  previewAudioBase64?: string;
  previewAudioUrl?: string;
  previewMimeType?: string;
}

export interface DriverConnectivityResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  statusCode?: number;
  model?: string;
}

export interface RemoteModelItem {
  id: string;
  label?: string;
  ownedBy?: string;
}

export interface DriverModelListResult {
  ok: boolean;
  supported: boolean;
  models: RemoteModelItem[];
  latencyMs: number;
  statusCode?: number;
  message: string;
}

export interface RoutingAttempt {
  channelId: string;
  driver: ChannelDriverId;
  model: string;
  latencyMs: number;
  ok: boolean;
  errorCode?: AiHubErrorCode;
  errorMessage?: string;
  retryable?: boolean;
}

export interface RoutedResult<T> {
  data: T;
  channelId: string;
  driver: ChannelDriverId;
  model: string;
  latencyMs: number;
  attempts: RoutingAttempt[];
}
