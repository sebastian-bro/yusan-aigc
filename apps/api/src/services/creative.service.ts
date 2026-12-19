// AI VLM tagging, Copy-First drafting, LLM VisualPlan JSON refinement, and SSRF-safe keyframe storage.
import {
  AiHubRouter,
  ResponseSizeExceededError,
  safeFetch,
  SsrfBlockedError,
  type ChannelConfig,
} from '@yusan/ai-hub';
import type {
  AspectRatio,
  CompiledCopyDraft,
  CompiledVisualPlanBundle,
  TrafficPack,
  VisualPlan,
  VlmImageTags,
} from '@yusan/shared';
import { AppError, isAppError } from '../lib/errors.js';
import type { ChannelService } from './channel.service.js';
import {
  buildDefaultTrafficPack,
  extractSafeUrlFileName,
  polishExistingVisualSegments,
} from './creative-helpers.js';
import {
  mapVlmResultToImageTags,
  parseEnhancedVisualPlanResponse,
} from './creative-parsers.js';
import { detectMagicSignature } from './storage-magic.js';
import type { StoragePort } from './storage.service.js';

export { buildDefaultTrafficPack, polishExistingVisualSegments };

const MAX_EXTERNAL_IMAGE_BYTES = 15 * 1024 * 1024;
const EXTERNAL_IMAGE_TIMEOUT_MS = 15_000;

export interface CreativeServiceOptions {
  createRouter?: (channels: readonly ChannelConfig[]) => AiHubRouter;
  fetchImpl?: typeof fetch;
  allowPrivateHosts?: boolean;
}

export class CreativeAssistService {
  private readonly channels: Pick<ChannelService, 'getActiveHubChannels'>;
  private readonly storage: StoragePort;
  private readonly createRouter: (channels: readonly ChannelConfig[]) => AiHubRouter;
  private readonly fetchImpl?: typeof fetch;
  private readonly allowPrivateHosts?: boolean;

  constructor(
    channels: Pick<ChannelService, 'getActiveHubChannels'>,
    storage: StoragePort,
    options: CreativeServiceOptions = {},
  ) {
    this.channels = channels;
    this.storage = storage;
    this.createRouter = options.createRouter ?? ((list) => new AiHubRouter({ channels: list }));
    this.fetchImpl = options.fetchImpl;
    this.allowPrivateHosts = options.allowPrivateHosts;
  }

  async analyzeImageAsset(
    image: { buffer?: Buffer; imageUrl?: string; mimeType?: string },
    roleTag?: string,
  ): Promise<VlmImageTags | null> {
    const vlmChannels = await this.channels.getActiveHubChannels('VLM');
    if (vlmChannels.length === 0) return null;
    const hasHttpUrl = Boolean(image.imageUrl && /^https?:\/\//i.test(image.imageUrl));
    if (!image.buffer && !hasHttpUrl) return null;
    const router = this.createRouter(vlmChannels);
    try {
      const res = await router.analyzeImage(
        {},
        {
          ...(image.buffer
            ? { imageBase64: image.buffer.toString('base64'), imageMimeType: image.mimeType ?? 'image/png' }
            : { imageUrl: image.imageUrl }),
          prompt: `请用中文 JSON 识别这张商业实拍素材（用途：${roleTag ?? '实拍主图'}）的品类、核心主体、主色调、场景光影、构图与可传播卖点。`,
        },
      );
      return mapVlmResultToImageTags(res.data, roleTag);
    } catch {
      return null;
    }
  }

  async enhanceCopyDraft(
    draft: CompiledCopyDraft,
    mode: 'GENERATE' | 'POLISH' | 'REWRITE',
  ): Promise<{ copyText: string; copyHook: string; trafficPack: TrafficPack }> {
    const llmChannels = await this.channels.getActiveHubChannels('LLM');
    if (llmChannels.length > 0) {
      const router = this.createRouter(llmChannels);
      try {
        const res = await router.completeText(
          {},
          {
            messages: [
              { role: 'system', content: draft.systemPrompt },
              {
                role: 'user',
                content: `${draft.userPrompt}\n请直接输出自然口语化的中文视频完整文案（不要包含分镜编号）。`,
              },
            ],
            temperature: mode === 'REWRITE' ? 0.85 : 0.5,
          },
        );
        const text = res.data.content?.trim();
        if (text && text.length >= 12 && text.length <= 3800 && !text.startsWith('{')) {
          return { copyText: text, copyHook: draft.copyHook, trafficPack: draft.trafficPack };
        }
      } catch {
        return { copyText: draft.copyText, copyHook: draft.copyHook, trafficPack: draft.trafficPack };
      }
    }
    return { copyText: draft.copyText, copyHook: draft.copyHook, trafficPack: draft.trafficPack };
  }

  async enhanceVisualPlan(bundle: CompiledVisualPlanBundle): Promise<VisualPlan> {
    const llmChannels = await this.channels.getActiveHubChannels('LLM');
    if (llmChannels.length === 0) return bundle.visualPlan;
    const router = this.createRouter(llmChannels);
    try {
      const res = await router.completeText(
        {},
        {
          responseFormat: 'json',
          messages: [
            { role: 'system', content: bundle.systemPrompt },
            {
              role: 'user',
              content: `${bundle.directorPrompt}\n请严格返回 JSON：{"segments":[{"segmentIndex":1,"title":"","narration":"","visualPrompt":"","cameraHint":"","imagePrompt":""}]}`,
            },
          ],
          temperature: 0.45,
        },
      );
      return parseEnhancedVisualPlanResponse(res.data.content ?? '', bundle.visualPlan);
    } catch {
      return bundle.visualPlan;
    }
  }

  async generateKeyframeImage(
    userId: string,
    prompt: string,
    aspectRatio: AspectRatio,
    referenceImageUrl?: string,
    referenceImageUrls?: readonly string[],
  ): Promise<string> {
    const imgChannels = await this.channels.getActiveHubChannels('IMAGE');
    if (imgChannels.length === 0) {
      throw new AppError('NO_HEALTHY_CHANNEL', '当前未启用可用的 AI 生图渠道，请先在后台配置图片通道。');
    }
    const router = this.createRouter(imgChannels);
    const cleanedRefs = (referenceImageUrls ?? [])
      .map((u) => u.trim())
      .filter((u) => u.length > 0);
    const primaryRef = referenceImageUrl?.trim() || cleanedRefs[0];
    try {
      const res = await router.generateImage(
        {},
        {
          prompt,
          aspectRatio,
          ...(primaryRef ? { referenceImageUrl: primaryRef } : {}),
          ...(cleanedRefs.length > 0 ? { referenceImageUrls: cleanedRefs } : {}),
          count: 1,
        },
      );
      const persisted = await this.persistGeneratedImage(userId, res.data.images[0]);
      if (!persisted) {
        throw new AppError('UPSTREAM_PROVIDER_ERROR', '上游图像模型未返回有效图片，请重试。');
      }
      return persisted;
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new AppError('UPSTREAM_PROVIDER_ERROR', '首帧生图调用失败，请检查图片渠道配置后重试。');
    }
  }

  async downloadExternalImage(
    rawUrl: string,
    fallbackIndex = 1,
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    let downloaded;
    try {
      downloaded = await safeFetch(rawUrl, {
        signal: AbortSignal.timeout(EXTERNAL_IMAGE_TIMEOUT_MS),
        maxResponseBytes: MAX_EXTERNAL_IMAGE_BYTES,
        allowPrivateHosts: false,
        fetchImpl: this.fetchImpl,
      });
    } catch (err) {
      if (err instanceof SsrfBlockedError) {
        throw new AppError('VALIDATION_ERROR', '图片链接指向受限内网或非法地址，已安全拦截。');
      }
      if (err instanceof ResponseSizeExceededError) {
        throw new AppError('VALIDATION_ERROR', '目标图片体积超过 15MB 安全上限。');
      }
      throw new AppError('VALIDATION_ERROR', '无法下载目标图片链接，请检查地址是否可公网访问。');
    }
    if (!downloaded.ok || downloaded.bodyBytes.byteLength === 0) {
      throw new AppError('VALIDATION_ERROR', `图片链接访问失败（状态码 ${downloaded.status}）或返回空文件。`);
    }
    const buffer = Buffer.from(downloaded.bodyBytes);
    const detected = detectMagicSignature(buffer);
    if (!detected || detected.kind !== 'IMAGE' || detected.extensions.length === 0) {
      throw new AppError('VALIDATION_ERROR', '链接返回的内容不是受支持的真实图片格式（已拦截 HTML/SVG 或伪装文件）。');
    }
    const ext = detected.extensions[0]!;
    return {
      buffer,
      fileName: extractSafeUrlFileName(rawUrl, ext, fallbackIndex),
      mimeType: detected.mimeType,
    };
  }

  private async persistValidatedImageBuffer(userId: string, buffer: Buffer): Promise<string> {
    const detected = detectMagicSignature(buffer);
    if (!detected || detected.kind !== 'IMAGE' || detected.extensions.length === 0) {
      throw new AppError('UPSTREAM_PROVIDER_ERROR', '上游图像模型返回了非图片格式内容，已拦截。');
    }
    const ext = detected.extensions[0]!;
    const saved = await this.storage.uploadValidatedAsset(
      userId,
      `keyframe.${ext}`,
      buffer,
      MAX_EXTERNAL_IMAGE_BYTES,
    );
    return saved.publicUrl;
  }

  private async persistGeneratedImage(
    userId: string,
    first: { url?: string; base64?: string; mimeType?: string } | undefined,
  ): Promise<string | null> {
    if (first?.url) {
      if (first.url.startsWith('/api/v1/media/files/')) return first.url;
      const downloaded = await safeFetch(first.url, {
        maxResponseBytes: MAX_EXTERNAL_IMAGE_BYTES,
        fetchImpl: this.fetchImpl,
        allowPrivateHosts: this.allowPrivateHosts,
      });
      if (!downloaded.ok || downloaded.bodyBytes.byteLength === 0) {
        throw new AppError('UPSTREAM_PROVIDER_ERROR', '拉取上游生成图片失败，请稍后重试。');
      }
      return this.persistValidatedImageBuffer(userId, Buffer.from(downloaded.bodyBytes));
    }
    if (first?.base64) {
      return this.persistValidatedImageBuffer(userId, Buffer.from(first.base64, 'base64'));
    }
    return null;
  }
}
