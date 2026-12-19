// Unified vendor-isolated driver interfaces for VLM, LLM, IMAGE, VIDEO, and AUDIO capabilities.
import type { DnsLookupFn } from '../http-guard.js';
import type {
  AudioSynthesizeRequest,
  AudioSynthesizeResult,
  ChannelCapability,
  ChannelConfig,
  ChannelDriverId,
  DriverConnectivityResult,
  DriverModelListResult,
  ImageGenerateRequest,
  ImageGenerateResult,
  LlmCompleteRequest,
  LlmCompleteResult,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
  VoiceCloneRequest,
  VoiceCloneResult,
} from '../types.js';

export interface DriverExecutionOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxResponseBytes?: number;
  allowPrivateHosts?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface VlmDriver {
  analyzeImage(
    channel: ChannelConfig,
    request: VlmAnalyzeRequest,
    options?: DriverExecutionOptions,
  ): Promise<VlmAnalyzeResult>;
}

export interface LlmDriver {
  complete(
    channel: ChannelConfig,
    request: LlmCompleteRequest,
    options?: DriverExecutionOptions,
  ): Promise<LlmCompleteResult>;
}

export interface ImageDriver {
  generateImage(
    channel: ChannelConfig,
    request: ImageGenerateRequest,
    options?: DriverExecutionOptions,
  ): Promise<ImageGenerateResult>;
}

export interface VideoDriver {
  submitVideo(
    channel: ChannelConfig,
    request: VideoSubmitRequest,
    options?: DriverExecutionOptions,
  ): Promise<VideoSubmitResult>;
  pollVideo(
    channel: ChannelConfig,
    request: VideoPollRequest,
    options?: DriverExecutionOptions,
  ): Promise<VideoPollResult>;
}

export interface AudioDriver {
  synthesizeAudio(
    channel: ChannelConfig,
    request: AudioSynthesizeRequest,
    options?: DriverExecutionOptions,
  ): Promise<AudioSynthesizeResult>;
  cloneVoice?(
    channel: ChannelConfig,
    request: VoiceCloneRequest,
    options?: DriverExecutionOptions,
  ): Promise<VoiceCloneResult>;
}

export interface ChannelDriverAdapter {
  readonly id: ChannelDriverId;
  readonly supportedCapabilities: readonly ChannelCapability[];
  readonly vlm?: VlmDriver;
  readonly llm?: LlmDriver;
  readonly image?: ImageDriver;
  readonly video?: VideoDriver;
  readonly audio?: AudioDriver;
  checkConnectivity(
    channel: ChannelConfig,
    options?: DriverExecutionOptions,
  ): Promise<DriverConnectivityResult>;
  listModels?(
    channel: ChannelConfig,
    options?: DriverExecutionOptions,
  ): Promise<DriverModelListResult>;
}
