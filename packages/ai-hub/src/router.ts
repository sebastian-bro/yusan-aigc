// Global 5-capability multi-model fusion router with weighted selection and circuit failover.
import { MemoryCircuitBreaker, type CircuitBreakerStore } from './circuit-breaker.js';
import { unsupportedModelList } from './drivers/model-list.js';
import { createDefaultDriverRegistry, type DriverRegistry } from './drivers/registry.js';
import type { ChannelDriverAdapter, DriverExecutionOptions } from './drivers/types.js';
import { AiHubError, normalizeUpstreamError } from './errors.js';
import type { DnsLookupFn } from './http-guard.js';
import { buildOrderedCandidates } from './router-selection.js';
import type {
  AudioSynthesizeRequest,
  AudioSynthesizeResult,
  CapabilityRoutingContext,
  ChannelConfig,
  DriverConnectivityResult,
  DriverModelListResult,
  ImageGenerateRequest,
  ImageGenerateResult,
  LlmCompleteRequest,
  LlmCompleteResult,
  RoutedResult,
  RoutingAttempt,
  RoutingContext,
  VideoPollRequest,
  VideoPollResult,
  VideoSubmitRequest,
  VideoSubmitResult,
  VlmAnalyzeRequest,
  VlmAnalyzeResult,
  VoiceCloneRequest,
  VoiceCloneResult,
} from './types.js';

export type ChannelProvider = () => Promise<readonly ChannelConfig[]> | readonly ChannelConfig[];

export interface AiHubRouterOptions {
  channels?: readonly ChannelConfig[];
  channelProvider?: ChannelProvider;
  circuitBreaker?: CircuitBreakerStore;
  driverRegistry?: DriverRegistry;
  random?: () => number;
  fetchImpl?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  maxResponseBytes?: number;
  allowPrivateHosts?: boolean;
  now?: () => number;
}

type DriverInvoker<T> = (
  adapter: ChannelDriverAdapter,
  channel: ChannelConfig,
  options: DriverExecutionOptions,
) => Promise<T>;

type AttemptOutcome<T> =
  | { ok: true; data: T; attempt: RoutingAttempt }
  | { ok: false; error: AiHubError; attempt: RoutingAttempt };

function requireSubDriver<T>(subDriver: T | undefined, driverId: string, label: string, channelId: string): T {
  if (subDriver === undefined) {
    throw new AiHubError('UNSUPPORTED_CAPABILITY', `驱动 ${driverId} 不支持 ${label} 能力`, { channelId });
  }
  return subDriver;
}

function toRoutedResult<T>(channel: ChannelConfig, data: T, attempts: RoutingAttempt[], latencyMs: number): RoutedResult<T> {
  return {
    data,
    channelId: channel.id,
    driver: channel.driver,
    model: channel.model,
    latencyMs,
    attempts,
  };
}

export class AiHubRouter {
  private readonly channelProvider: ChannelProvider;
  private readonly circuitBreaker: CircuitBreakerStore;
  private readonly driverRegistry: DriverRegistry;
  private readonly random: () => number;
  private readonly fetchImpl?: typeof fetch;
  private readonly dnsLookup?: DnsLookupFn;
  private readonly maxResponseBytes?: number;
  private readonly allowPrivateHosts?: boolean;
  private readonly now: () => number;

  constructor(options: AiHubRouterOptions = {}) {
    this.channelProvider = options.channelProvider ?? (() => options.channels ?? []);
    this.circuitBreaker = options.circuitBreaker ?? new MemoryCircuitBreaker();
    this.driverRegistry = options.driverRegistry ?? createDefaultDriverRegistry();
    this.random = options.random ?? Math.random;
    this.fetchImpl = options.fetchImpl;
    this.dnsLookup = options.dnsLookup;
    this.maxResponseBytes = options.maxResponseBytes;
    this.allowPrivateHosts = options.allowPrivateHosts;
    this.now = options.now ?? (() => Date.now());
  }

  async selectCandidates(context: RoutingContext): Promise<ChannelConfig[]> {
    const allChannels = await this.channelProvider();
    const ordered = buildOrderedCandidates(allChannels, context, { random: this.random });
    const healthy: ChannelConfig[] = [];
    for (const channel of ordered) {
      if ((await this.circuitBreaker.getState(channel.id)).state !== 'OPEN') {
        healthy.push(channel);
      }
    }
    if (healthy.length === 0) {
      throw new AiHubError('ALL_CHANNELS_UNHEALTHY', `满足条件(${context.capability})的渠道当前均处于熔断冷却中`);
    }
    return healthy;
  }

  private buildDriverOptions(
    context?: Pick<RoutingContext, 'signal'>,
    override?: DriverExecutionOptions,
  ): DriverExecutionOptions {
    return {
      signal: override?.signal ?? context?.signal,
      fetchImpl: override?.fetchImpl ?? this.fetchImpl,
      timeoutMs: override?.timeoutMs,
      maxResponseBytes: override?.maxResponseBytes ?? this.maxResponseBytes,
      allowPrivateHosts: override?.allowPrivateHosts ?? this.allowPrivateHosts,
      dnsLookup: override?.dnsLookup ?? this.dnsLookup,
    };
  }

  private async attemptCandidate<T>(
    channel: ChannelConfig,
    driverOptions: DriverExecutionOptions,
    invoke: DriverInvoker<T>,
  ): Promise<AttemptOutcome<T>> {
    const startedAt = this.now();
    const base = { channelId: channel.id, driver: channel.driver, model: channel.model };
    try {
      const adapter = this.driverRegistry.get(channel.driver);
      const data = await invoke(adapter, channel, driverOptions);
      await this.circuitBreaker.recordSuccess(channel.id);
      return { ok: true, data, attempt: { ...base, latencyMs: Math.max(0, this.now() - startedAt), ok: true } };
    } catch (error) {
      const normalized = normalizeUpstreamError(error, channel.id);
      return {
        ok: false,
        error: normalized,
        attempt: {
          ...base,
          latencyMs: Math.max(0, this.now() - startedAt),
          ok: false,
          errorCode: normalized.code,
          errorMessage: normalized.message,
          retryable: normalized.retryable,
        },
      };
    }
  }

  private async executeRouted<T>(
    context: RoutingContext,
    invoke: DriverInvoker<T>,
    candidateFilter?: (adapter: ChannelDriverAdapter, channel: ChannelConfig) => boolean,
    optionsOverride?: DriverExecutionOptions,
  ): Promise<RoutedResult<T>> {
    const rawChannels = await this.channelProvider();
    const scopedChannels =
      candidateFilter === undefined
        ? rawChannels
        : rawChannels.filter((ch) => {
            if (!this.driverRegistry.has(ch.driver)) return false;
            return candidateFilter(this.driverRegistry.get(ch.driver), ch);
          });
    const candidates = buildOrderedCandidates(scopedChannels, context, { random: this.random });
    const maxAttempts = Math.max(1, context.maxAttempts ?? candidates.length);
    const attempts: RoutingAttempt[] = [];
    const driverOptions = this.buildDriverOptions(context, optionsOverride);
    for (const channel of candidates) {
      if (attempts.length >= maxAttempts) {
        break;
      }
      if (!(await this.circuitBreaker.canExecute(channel.id))) {
        continue;
      }
      const outcome = await this.attemptCandidate(channel, driverOptions, invoke);
      attempts.push(outcome.attempt);
      if (outcome.ok) {
        return toRoutedResult(channel, outcome.data, attempts, outcome.attempt.latencyMs);
      }
      if (!outcome.error.retryable) {
        throw new AiHubError(outcome.error.code, outcome.error.message, {
          retryable: false,
          statusCode: outcome.error.statusCode,
          channelId: channel.id,
          attempts,
          cause: outcome.error,
        });
      }
      await this.circuitBreaker.recordFailure(channel.id, outcome.error.message);
    }
    if (attempts.length === 0) {
      throw new AiHubError('ALL_CHANNELS_UNHEALTHY', `满足条件(${context.capability})的渠道当前均处于熔断冷却中`);
    }
    throw new AiHubError('ALL_ATTEMPTS_FAILED', `全部 ${attempts.length} 个候选渠道均调用失败`, { retryable: true, attempts });
  }

  analyzeImage(context: CapabilityRoutingContext, request: VlmAnalyzeRequest): Promise<RoutedResult<VlmAnalyzeResult>> {
    return this.executeRouted({ ...context, capability: 'VLM' }, (adapter, channel, options) =>
      requireSubDriver(adapter.vlm, adapter.id, 'VLM', channel.id).analyzeImage(channel, request, options),
    );
  }

  completeText(context: CapabilityRoutingContext, request: LlmCompleteRequest): Promise<RoutedResult<LlmCompleteResult>> {
    return this.executeRouted({ ...context, capability: 'LLM' }, (adapter, channel, options) =>
      requireSubDriver(adapter.llm, adapter.id, 'LLM', channel.id).complete(channel, request, options),
    );
  }

  completeCodeVideo(
    request: LlmCompleteRequest,
    context: CapabilityRoutingContext = {},
    options?: DriverExecutionOptions,
  ): Promise<RoutedResult<LlmCompleteResult>> {
    return this.executeRouted(
      { ...context, capability: 'CODE_VIDEO' },
      (adapter, channel, execOptions) =>
        requireSubDriver(adapter.llm, adapter.id, 'CODE_VIDEO', channel.id).complete(channel, request, execOptions),
      (adapter) => adapter.supportedCapabilities.includes('CODE_VIDEO') && adapter.llm !== undefined,
      options,
    );
  }

  generateImage(context: CapabilityRoutingContext, request: ImageGenerateRequest): Promise<RoutedResult<ImageGenerateResult>> {
    return this.executeRouted({ ...context, capability: 'IMAGE' }, (adapter, channel, options) =>
      requireSubDriver(adapter.image, adapter.id, 'IMAGE', channel.id).generateImage(channel, request, options),
    );
  }

  submitVideo(context: CapabilityRoutingContext, request: VideoSubmitRequest): Promise<RoutedResult<VideoSubmitResult>> {
    return this.executeRouted({ ...context, capability: 'VIDEO' }, (adapter, channel, options) =>
      requireSubDriver(adapter.video, adapter.id, 'VIDEO', channel.id).submitVideo(channel, request, options),
    );
  }

  pollVideo(channel: ChannelConfig, request: VideoPollRequest, options?: DriverExecutionOptions): Promise<VideoPollResult> {
    const adapter = this.driverRegistry.get(channel.driver);
    return requireSubDriver(adapter.video, adapter.id, 'VIDEO', channel.id).pollVideo(
      channel,
      request,
      this.buildDriverOptions(undefined, options),
    );
  }

  async pollVideoByChannelId(
    channelId: string,
    request: VideoPollRequest,
    options?: DriverExecutionOptions,
  ): Promise<VideoPollResult> {
    const channel = (await this.channelProvider()).find((item) => item.id === channelId);
    if (channel === undefined) throw new AiHubError('NO_AVAILABLE_CHANNEL', `未找到编号为 ${channelId} 的视频渠道`);
    return this.pollVideo(channel, request, options);
  }

  synthesizeAudio(context: CapabilityRoutingContext, request: AudioSynthesizeRequest): Promise<RoutedResult<AudioSynthesizeResult>> {
    return this.executeRouted({ ...context, capability: 'AUDIO' }, (adapter, channel, options) =>
      requireSubDriver(adapter.audio, adapter.id, 'AUDIO', channel.id).synthesizeAudio(channel, request, options),
    );
  }

  cloneVoice(context: CapabilityRoutingContext, request: VoiceCloneRequest): Promise<RoutedResult<VoiceCloneResult>> {
    return this.executeRouted(
      { ...context, capability: 'AUDIO' },
      (adapter, channel, options) => {
        const cloneFn = requireSubDriver(adapter.audio, adapter.id, 'AUDIO', channel.id).cloneVoice;
        return requireSubDriver(cloneFn, adapter.id, 'VOICE_CLONE', channel.id)(channel, request, options);
      },
      (adapter) => adapter.audio?.cloneVoice !== undefined,
    );
  }

  testChannelConnectivity(channel: ChannelConfig, options?: DriverExecutionOptions): Promise<DriverConnectivityResult> {
    return this.driverRegistry.get(channel.driver).checkConnectivity(channel, this.buildDriverOptions(undefined, options));
  }

  async fetchChannelModels(channel: ChannelConfig, options?: DriverExecutionOptions): Promise<DriverModelListResult> {
    const adapter = this.driverRegistry.get(channel.driver);
    if (adapter.listModels === undefined) {
      return unsupportedModelList('当前协议驱动暂不提供在线模型列表，请使用预设或手动填写模型 ID。');
    }
    return adapter.listModels(channel, this.buildDriverOptions(undefined, options));
  }
}
