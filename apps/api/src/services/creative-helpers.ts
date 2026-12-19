// Pure creative helpers for default traffic packs, visual segment polishing, and URL filename sanitization.
import type {
  AspectRatio,
  TrafficPack,
  VideoStructureMode,
  VisualPlan,
  VisualSegment,
} from '@yusan/shared';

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

export function extractSafeUrlFileName(rawUrl: string, ext: string, fallbackIndex: number): string {
  try {
    const pathname = new URL(rawUrl).pathname;
    const rawBase = pathname.split('/').pop() ?? '';
    const stem = rawBase
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32);
    return `${stem || `imported-${fallbackIndex}`}.${ext}`;
  } catch {
    return `imported-${fallbackIndex}.${ext}`;
  }
}
