// AI Copy-First drafting, dynamic VisualPlan polishing, and keyframe imaging via @yusan/ai-hub.
import { AiHubRouter } from '@yusan/ai-hub';
import type {
  AspectRatio,
  CompiledCopyDraft,
  CompiledVisualPlanBundle,
  TrafficPack,
  VideoStructureMode,
  VisualPlan,
  VisualSegment,
} from '@yusan/shared';
import { createMinimalValidPngBuffer } from '../lib/demo-pack.js';
import type { ChannelService } from './channel.service.js';
import type { StoragePort } from './storage.service.js';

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
  private readonly channels: ChannelService;
  private readonly storage: StoragePort;

  constructor(channels: ChannelService, storage: StoragePort) {
    this.channels = channels;
    this.storage = storage;
  }

  async enhanceCopyDraft(
    draft: CompiledCopyDraft,
    mode: 'GENERATE' | 'POLISH' | 'REWRITE',
  ): Promise<{ copyText: string; copyHook: string; trafficPack: TrafficPack }> {
    const llmChannels = await this.channels.getActiveHubChannels('LLM');
    if (llmChannels.length > 0) {
      const router = new AiHubRouter({ channels: llmChannels });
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
    if (llmChannels.length > 0) {
      const router = new AiHubRouter({ channels: llmChannels });
      try {
        await router.completeText(
          {},
          {
            messages: [
              { role: 'system', content: bundle.systemPrompt },
              { role: 'user', content: bundle.directorPrompt },
            ],
            temperature: 0.45,
          },
        );
      } catch {
        return bundle.visualPlan;
      }
    }
    return bundle.visualPlan;
  }

  async generateKeyframeImage(
    userId: string,
    prompt: string,
    aspectRatio: AspectRatio,
    referenceImageUrl?: string,
  ): Promise<string> {
    const imgChannels = await this.channels.getActiveHubChannels('IMAGE');
    if (imgChannels.length > 0) {
      const router = new AiHubRouter({ channels: imgChannels });
      try {
        const res = await router.generateImage(
          {},
          { prompt, aspectRatio, referenceImageUrl, count: 1 },
        );
        const first = res.data.images[0];
        if (first?.url) return first.url;
        if (first?.base64) {
          const buf = Buffer.from(first.base64, 'base64');
          const saved = await this.storage.uploadValidatedAsset(userId, 'keyframe.png', buf);
          return saved.publicUrl;
        }
      } catch {
        const fallback = await this.storage.uploadValidatedAsset(
          userId,
          'keyframe-fallback.png',
          createMinimalValidPngBuffer(),
        );
        return fallback.publicUrl;
      }
    }
    const saved = await this.storage.uploadValidatedAsset(
      userId,
      'keyframe-preview.png',
      createMinimalValidPngBuffer(),
    );
    return saved.publicUrl;
  }
}
