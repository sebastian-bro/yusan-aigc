// VLM visual asset auto-tagging stage with optional blurry or dim photo rescue via IMAGE driver.
import type { AiHubRouter, VlmAnalyzeResult } from '@yusan/ai-hub';
import { VlmImageTagsSchema, type AspectRatio, type VlmImageTags } from '@yusan/shared';
import type { JobExecutionContext, SourceAssetInput } from '../contracts.js';
import { detectMediaFormat, isNonPublicMediaUrl } from '../media-magic.js';
import { resolveExternalImageUrl, type MediaPersister } from '../media-persister.js';
import { isAuxiliaryChannelUnavailable } from './error-mapper.js';
import { buildRoutingContext, type WorkflowStateStore } from './types.js';

export interface VlmStageInput {
  context: JobExecutionContext;
  sourceAssets: readonly SourceAssetInput[];
  aspectRatio: AspectRatio;
  rescueBlurryPhotos: boolean;
  businessName?: string;
  router: AiHubRouter;
  mediaPersister: MediaPersister;
  stateStore: WorkflowStateStore;
  signal?: AbortSignal;
}

export interface VlmStageResult {
  vlmTags: VlmImageTags;
  primaryAssetId: string;
  primaryReferenceUrl: string;
  rescuedAssetUrls: string[];
}

const DIM_OR_BLUR_RE = /(模糊|暗淡|昏暗|欠曝|杂乱|反光|抖动|画质低|blur|dark|dim)/i;

function estimateQualityScore(result: VlmAnalyzeResult): number {
  const combined = `${result.summary} ${result.tags.scene} ${result.tags.mood} ${result.tags.composition}`;
  return DIM_OR_BLUR_RE.test(combined) ? 52 : 88;
}

function mapToSharedVlmTags(result: VlmAnalyzeResult): VlmImageTags {
  const primarySubject = result.tags.subjects[0] ?? '核心主推商品';
  return VlmImageTagsSchema.parse({
    subject: primarySubject,
    category: result.tags.category || '实体门店好物',
    colors: result.tags.colors.slice(0, 12),
    lighting: result.tags.scene || '自然柔光',
    composition: result.tags.composition || '主体居中特写',
    textures: result.tags.subjects.slice(1, 6),
    mood: result.tags.mood || '真实有吸引力',
    suggestedSellingPoints: result.tags.sellingPoints.slice(0, 8),
    qualityScore: estimateQualityScore(result),
    rawSummary: result.summary.slice(0, 600),
  });
}

async function rescuePhotoAsset(
  input: VlmStageInput,
  asset: SourceAssetInput,
  vlmTags: VlmImageTags,
): Promise<string> {
  const prompt = [
    `商业废片智能提亮精修：保持主体「${vlmTags.subject}」真实外形、细节纹理与原始构图不变`,
    '优化通透自然商业布光，消除画面灰暗模糊与背景杂物，提升清晰度与高级质感',
  ].join('，');
  const routingCtx = buildRoutingContext({ signal: input.signal });
  const resolvedRefUrl = await resolveExternalImageUrl(
    asset.publicUrl,
    input.mediaPersister,
    input.signal,
    input.context.userId,
  );
  const imageResult = await input.router.generateImage(routingCtx, {
    prompt,
    referenceImageUrl: resolvedRefUrl,
    aspectRatio: input.aspectRatio,
    count: 1,
  });
  const firstImage = imageResult.data.images[0];
  if (!firstImage) {
    throw new Error('Image rescue driver returned no image output');
  }
  const persisted = firstImage.base64
    ? await persistBase64Image(input, firstImage.base64, firstImage.mimeType)
    : await input.mediaPersister.persistFromUrl({
        sourceUrl: firstImage.url ?? '',
        userId: input.context.userId,
        workflowId: input.context.workflowId,
        fallbackExtension: 'png',
        signal: input.signal,
      });
  await input.stateStore.recordJob({
    workflowId: input.context.workflowId,
    segmentIndex: null,
    kind: 'IMAGE',
    status: 'COMPLETED',
    progress: 100,
    channelId: imageResult.channelId,
    modelUsed: imageResult.model,
    promptFinal: prompt,
    resultUrl: persisted.publicUrl,
    durationMs: imageResult.latencyMs,
  });
  return persisted.publicUrl;
}

async function persistBase64Image(
  input: VlmStageInput,
  base64: string,
  hintMime?: string,
) {
  const buffer = Buffer.from(base64, 'base64');
  const detected = detectMediaFormat(buffer);
  const fallbackExt = hintMime === 'image/jpeg' ? 'jpg' : hintMime === 'image/webp' ? 'webp' : 'png';
  return input.mediaPersister.persistBuffer({
    buffer,
    userId: input.context.userId,
    workflowId: input.context.workflowId,
    extension: detected?.kind === 'IMAGE' ? detected.extension : fallbackExt,
  });
}

async function buildVlmAnalyzeInput(input: VlmStageInput, assetUrl: string, prompt: string) {
  if (isNonPublicMediaUrl(assetUrl)) {
    const loaded = await input.mediaPersister.readBuffer(assetUrl, input.signal, input.context.userId);
    if (loaded) {
      return {
        imageBase64: loaded.buffer.toString('base64'),
        imageMimeType: loaded.mimeType,
        prompt,
      };
    }
  }
  return { imageUrl: assetUrl, prompt };
}

export async function runVlmStage(input: VlmStageInput): Promise<VlmStageResult> {
  const primaryAsset = input.sourceAssets.find((a) => a.kind === 'IMAGE') ?? input.sourceAssets[0];
  if (!primaryAsset) {
    throw new Error('VLM stage requires at least one source asset');
  }
  const prompt = [
    '请识别这张商业实拍素材的核心主体、品类、色彩、光线构图与核心卖点，输出结构化 JSON 标签。',
    input.businessName ? `参考品牌或门店名称：${input.businessName}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const routingCtx = buildRoutingContext({ signal: input.signal });
  const analyzeReq = await buildVlmAnalyzeInput(input, primaryAsset.publicUrl, prompt);
  const analyzed = await input.router.analyzeImage(routingCtx, analyzeReq);
  const vlmTags = mapToSharedVlmTags(analyzed.data);
  await input.stateStore.recordJob({
    workflowId: input.context.workflowId,
    segmentIndex: null,
    kind: 'VLM',
    status: 'COMPLETED',
    progress: 100,
    channelId: analyzed.channelId,
    modelUsed: analyzed.model,
    promptFinal: prompt,
    resultUrl: primaryAsset.publicUrl,
    durationMs: analyzed.latencyMs,
  });
  const rescuedAssetUrls: string[] = [];
  let primaryReferenceUrl = primaryAsset.publicUrl;
  if (input.rescueBlurryPhotos || vlmTags.qualityScore < 65) {
    try {
      const rescuedUrl = await rescuePhotoAsset(input, primaryAsset, vlmTags);
      rescuedAssetUrls.push(rescuedUrl);
      primaryReferenceUrl = rescuedUrl;
    } catch (error) {
      if (!isAuxiliaryChannelUnavailable(error)) {
        throw error;
      }
    }
  }
  await input.stateStore.saveVlmAnalysis(input.context.workflowId, vlmTags, rescuedAssetUrls);
  return { vlmTags, primaryAssetId: primaryAsset.id, primaryReferenceUrl, rescuedAssetUrls };
}
