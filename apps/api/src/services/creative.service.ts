// AI VLM tagging, Copy-First drafting, LLM VisualPlan JSON refinement, and SSRF-safe keyframe storage.
import { AiHubRouter, safeFetch, type ChannelConfig } from '@yusan/ai-hub';
import type {
  AspectRatio,
  CompiledCopyDraft,
  CompiledVisualPlanBundle,
  TrafficPack,
  VideoStructureMode,
  VisualPlan,
  VisualSegment,
  VlmImageTags,
} from '@yusan/shared';
import { AppError, isAppError } from '../lib/errors.js';
import type { ChannelService } from './channel.service.js';
import {
  mapVlmResultToImageTags,
  parseEnhancedVisualPlanResponse,
} from './creative-parsers.js';
import { detectMagicSignature } from './storage-magic.js';
import type { StoragePort } from './storage.service.js';

const MAX_EXTERNAL_IMAGE_BYTES = 15 * 1024 * 1024;

export interface CreativeServiceOptions {
  createRouter?: (channels: readonly ChannelConfig[]) => AiHubRouter;
  fetchImpl?: typeof fetch;
  allowPrivateHosts?: boolean;
}

export function buildDefaultTrafficPack(
  title: string,
  businessName?: string | null,
  promoHook?: string | null,
): TrafficPack {
  const brand = businessName?.trim() || '实力好店';
  const hook = promoHook?.trim() || '点击下方立即锁定今日限时福利';
  return {
    viralTitles: [
      `【同城必看】${title}，看完直接种草！`,
      `${brand}这波实拍细节太狠了，刷到就是赚到`,
      `行家亲荐：${title}（附今日专属福利攻略）`,
    ],
    cityHashtags: ['#同城爆款', `#${brand.slice(0, 10)}`, '#实体引流', '#AI短视频创作'],
    pinnedCommentHook: `${hook}，评论区留言或私信立即获取详情！`,
  };
}

export function polishExistingVisualSegments(params: {
  segments: readonly VisualSegment[];
  structureMode: VideoStructureMode;
  aspectRatio: AspectRatio;
  clipDurationSec: number;
  templateName: string;
  instruction?: string;
}): VisualPlan {
  const hint = params.instruction?.trim()
    ? `；补充要求：${params.instruction.trim().slice(0, 80)}`
    : '';
  const targetList =
    params.structureMode === 'SINGLE_CLIP' ? params.segments.slice(0, 1) : params.segments;
  const polished: VisualSegment[] = targetList.map((seg, idx) => ({
    ...seg,
    segmentIndex: idx + 1,
    durationSec: seg.durationSec || params.clipDurationSec,
    visualPrompt: `${seg.visualPrompt.replace(/；光影层次与真实质感全面增强.*$/, '')}；光影层次与真实质感全面增强${hint}`,
    imagePrompt: `${seg.imagePrompt.replace(/；首帧主体构图强化.*$/, '')}；首帧主体构图强化${hint}`,
  }));
  const totalDurationSec = polished.reduce((sum, s) => sum + s.durationSec, 0);
  const modeLabel =
    params.structureMode === 'SINGLE_CLIP' ? '单镜一气呵成' : `智能分 ${polished.length} 段`;
  return {
    structureMode: params.structureMode,
    aspectRatio: params.aspectRatio,
    clipDurationSec: params.clipDurationSec,
    totalDurationSec,
    summary: `${params.templateName} · ${modeLabel}（${params.aspectRatio} / ${totalDurationSec}s）`,
    segments: polished,
  };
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
  ): Promise<string> {
    const imgChannels = await this.channels.getActiveHubChannels('IMAGE');
    if (imgChannels.length === 0) {
      throw new AppError('NO_HEALTHY_CHANNEL', '当前未启用可用的 AI 生图渠道，请先在后台配置图片通道。');
    }
    const router = this.createRouter(imgChannels);
    try {
      const res = await router.generateImage({}, { prompt, aspectRatio, referenceImageUrl, count: 1 });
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
