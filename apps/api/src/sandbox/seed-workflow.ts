// Pre-completed SINGLE_CLIP (8s) and MULTI_SEGMENT (2-segment 10s) showcase workflow builders for sandbox.
import type {
  Asset,
  GeneratedImageOption,
  JobRecord,
  VisualSegment,
  WorkflowShot,
} from '@yusan/shared';
import type { SandboxMediaStore } from './media.js';
import type { SandboxWorkflow } from './types.js';

function buildDemoAsset(
  userId: string,
  suffix: string,
  fileName: string,
  subject: string,
  category: string,
  coverUrl: string,
  nowIso: string,
): Asset {
  return {
    id: `ast_demo_${userId}_${suffix}`,
    userId,
    kind: 'IMAGE',
    fileName,
    mimeType: 'image/svg+xml',
    sizeBytes: 2480,
    storageKey: `users/${userId}/demo/${fileName}`,
    publicUrl: coverUrl,
    roleTag: '实拍主图',
    vlmTags: {
      subject,
      category,
      colors: ['暖红金', '琥珀光', '深炭色'],
      lighting: '真实自然高显色光影',
      composition: '主体突出中近景特写',
      textures: ['真实细腻纹理', '自然景深层次'],
      mood: '真实有感染力',
      suggestedSellingPoints: ['真实细节一眼可见', '限时直达高转化福利'],
      qualityScore: 95,
      rawSummary: `${subject}实拍参考，视觉聚焦度高。`,
    },
    width: 540,
    height: 960,
    durationSec: null,
    createdAt: nowIso,
  };
}

function hydrateCompletedSegments(
  workflowId: string,
  segments: readonly VisualSegment[],
  videoUrl: string,
  coverUrl: string,
  nowIso: string,
): { shots: WorkflowShot[]; jobs: JobRecord[]; generatedImages: GeneratedImageOption[] } {
  const shots: WorkflowShot[] = segments.map((seg) => ({
    segmentIndex: seg.segmentIndex,
    title: seg.title,
    durationSec: seg.durationSec,
    narration: seg.narration,
    visualPrompt: seg.visualPrompt,
    cameraHint: seg.cameraHint,
    imagePrompt: seg.imagePrompt,
    status: 'COMPLETED',
    videoUrl,
    coverUrl: seg.selectedImageUrl ?? coverUrl,
    audioUrl: null,
  }));
  const jobs: JobRecord[] = segments.map((seg) => ({
    id: `job_${workflowId}_${seg.segmentIndex}`,
    workflowId,
    type: 'VIDEO',
    segmentIndex: seg.segmentIndex,
    status: 'COMPLETED',
    progress: 100,
    channelId: 'ch_global_video',
    modelUsed: 'cinema-video-v3',
    promptFinal: seg.visualPrompt,
    displayPrompt: seg.title,
    resultUrl: videoUrl,
    errorMsg: null,
    durationMs: 3600,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
  const generatedImages: GeneratedImageOption[] = segments.map((seg) => ({
    id: `img_${workflowId}_${seg.segmentIndex}`,
    segmentIndex: seg.segmentIndex,
    imageUrl: seg.selectedImageUrl ?? coverUrl,
    prompt: seg.imagePrompt,
    selected: true,
    createdAt: nowIso,
  }));
  return { shots, jobs, generatedImages };
}

function buildCompletedWorkflowRecord(params: {
  workflowId: string;
  userId: string;
  templateId: string;
  title: string;
  structureMode: 'SINGLE_CLIP' | 'MULTI_SEGMENT';
  clipDurationSec: number;
  summary: string;
  copyText: string;
  copyHook: string;
  businessName: string;
  productHighlights: string;
  promoHook: string;
  starred: boolean;
  asset: Asset;
  segments: VisualSegment[];
  videoUrl: string;
  coverUrl: string;
  trafficPack: SandboxWorkflow['trafficPack'];
  nowIso: string;
}): SandboxWorkflow {
  const { shots, jobs, generatedImages } = hydrateCompletedSegments(
    params.workflowId, params.segments, params.videoUrl, params.coverUrl, params.nowIso,
  );
  const totalDurationSec = params.segments.reduce((sum, s) => sum + s.durationSec, 0);
  return {
    id: params.workflowId, userId: params.userId, title: params.title, status: 'COMPLETED',
    structureMode: params.structureMode, aspectRatio: '9:16',
    clipDurationSec: params.clipDurationSec, targetDurationSec: totalDurationSec,
    progress: 100, coverUrl: params.coverUrl, finalVideoUrl: params.videoUrl,
    videoCostCount: 1, refundedCount: 0, parentWorkflowId: null, unseen: false, starred: params.starred,
    templateId: params.templateId, copyText: params.copyText, copyHook: params.copyHook,
    businessName: params.businessName, productHighlights: params.productHighlights, promoHook: params.promoHook,
    selectedMenuItemIds: [], sourceAssetIds: [params.asset.id], sourceAssets: [params.asset],
    voiceProfileId: null, subtitleConfig: null,
    vlmTags: params.asset.vlmTags,
    visualPlan: {
      structureMode: params.structureMode, aspectRatio: '9:16',
      clipDurationSec: params.clipDurationSec, totalDurationSec, summary: params.summary, segments: params.segments,
    },
    generatedImages, trafficPack: params.trafficPack, shots, jobs,
    errorCode: null, errorMsg: null, idempotencyKey: `seed-${params.workflowId}`,
    createdAt: params.nowIso, updatedAt: params.nowIso,
  };
}

export function createSingleClipDemoWorkflow(
  media: SandboxMediaStore,
  userId: string,
  workflowId: string,
  templateId: string,
  nowIso: string,
): { asset: Asset; workflow: SandboxWorkflow } {
  const coverUrl = media.urlFor(media.savePoster(userId, '老灶记忆·单镜8秒直出', '红油现炒沸腾 · 9.9元团购', '单条一镜直出', '#DC2626', '#2A0A0A'));
  const videoUrl = media.urlFor(media.saveDemoVideo(userId, workflowId));
  const asset = buildDemoAsset(userId, 'single', 'old-hotpot-single.svg', '九宫格老灶红油火锅与鲜切吊龙牛肉', '餐饮火锅', coverUrl, nowIso);
  const copyText = '都说我们店卖 9.9 元锅底肯定亏本，今天一镜到底拍给你看！现炒老牛油配屠场鲜切吊龙，点左下角抢老灶双人锅底券，晚市排队直接核销！';
  const segments: VisualSegment[] = [{
    segmentIndex: 1, title: '红油沸腾一镜到底', durationSec: 8, narration: copyText,
    visualPrompt: '手持纪实一镜到底：九宫格老灶红油锅底沸腾翻滚，特写鲜切吊龙入锅热气升腾，自然拉远展现晚市满座热闹烟火气',
    cameraHint: '微距缓推平滑拉远一镜到底',
    imagePrompt: '9:16 高清首帧定妆画面，九宫格红油沸腾特写与现切鲜牛肉，暖光食欲拉满',
    boundAssetId: asset.id, selectedImageUrl: coverUrl,
  }];
  const workflow = buildCompletedWorkflowRecord({
    workflowId, userId, templateId, title: '老灶记忆·单镜8秒门店引流',
    structureMode: 'SINGLE_CLIP', clipDurationSec: 8, summary: '短剧反转 · 门店引流 · 单镜一气呵成（9:16 / 8s）',
    copyText, copyHook: '9.9元抢老灶红油锅底', businessName: '老灶记忆重庆火锅',
    productHighlights: '现炒手工老牛油锅底、鲜切吊龙', promoHook: '9.9元抢老灶红油锅底',
    starred: true, asset, segments, videoUrl, coverUrl, nowIso,
    trafficPack: {
      viralTitles: ['一镜到底！本地人私藏的九宫格老火锅，9.9元锅底卷疯全城', '老板真豁出去了！鲜切吊龙倒盘不掉，晚市天天排队', '同城吃货必冲：这口现炒老牛油香迷糊了（附团购入口）'],
      cityHashtags: ['#同城美食', '#重庆老火锅', '#一镜到底', '#9块9团购'],
      pinnedCommentHook: '点击左下角抢9.9元老灶锅底券，到店报暗号再送手工冰粉两碗！',
    },
  });
  return { asset, workflow };
}

export function createMultiSegmentDemoWorkflow(
  media: SandboxMediaStore,
  userId: string,
  workflowId: string,
  templateId: string,
  nowIso: string,
): { asset: Asset; workflow: SandboxWorkflow } {
  const coverUrl = media.urlFor(media.savePoster(userId, '宏达源头厂·双段10秒实拍', '产线实测 + 现货出厂直发', '动态多段合成', '#4F46E5', '#1E1B4B'));
  const cover2Url = media.urlFor(media.savePoster(userId, '段落2·微距工艺与发车', '加厚材质检测 · 评论区领厂价表', '第 2 段定妆图', '#0F766E', '#0F172A'));
  const videoUrl = media.urlFor(media.saveDemoVideo(userId, workflowId));
  const asset = buildDemoAsset(userId, 'multi', 'factory-multi-demo.svg', '12000㎡现代源头家居车间与加厚岩板成品', '源头工厂', coverUrl, nowIso);
  const copyText = '别再找中间商多花冤枉钱，带你直击 12000 平源头工厂自动化产线！每一件成品足厚用料逐件质检现货直发，评论区扣「报价」直接拿今日出厂价表！';
  const segments: VisualSegment[] = [
    {
      segmentIndex: 1, title: '段1·大厂产线震撼开场', durationSec: 5,
      narration: '别再找中间商多花冤枉钱，带你直击 12000 平源头工厂自动化产线！',
      visualPrompt: '宽阔整洁的现代家居源头车间，自动化设备高速运转，明亮通透工业摄影质感',
      cameraHint: '广角平滑横移展现产线纵深',
      imagePrompt: '9:16 现代化大型工厂车间自动化产线首帧实拍，光线锐利专业',
      boundAssetId: asset.id, selectedImageUrl: coverUrl,
    },
    {
      segmentIndex: 2, title: '段2·质检现货出厂直发', durationSec: 5,
      narration: '每一件成品足厚用料逐件质检现货直发，评论区扣「报价」直接拿今日出厂价表！',
      visualPrompt: '微距特写加厚金属框架与岩板切面，随后切入高耸现货仓库装车发运实景',
      cameraHint: '中近景跟拍微距过渡全景',
      imagePrompt: '9:16 现货大仓与成品微距工艺细节定妆画面，工业信任感十足',
      boundAssetId: asset.id, selectedImageUrl: cover2Url,
    },
  ];
  const workflow = buildCompletedWorkflowRecord({
    workflowId, userId, templateId, title: '宏达源头厂·双段10秒实力背书',
    structureMode: 'MULTI_SEGMENT', clipDurationSec: 5, summary: '源头工厂实力背书 · 智能分 2 段（9:16 / 10s）',
    copyText, copyHook: '评论区扣「报价」发厂价表', businessName: '宏达精密家居源头厂',
    productHighlights: '全实木岩板餐桌、加厚碳钢置物架', promoHook: '评论区扣「报价」发厂价表',
    starred: false, asset, segments, videoUrl, coverUrl, nowIso,
    trafficPack: {
      viralTitles: ['实探 12000 平家居源头厂：踢开中间商直接按出厂价发车！', '同样款式为何差价一半？带你进车间看足厚用料和三道质检', '全系现货当天直发！评论区扣「报价」领最新源头价目表'],
      cityHashtags: ['#源头工厂', '#工厂直发', '#车间实拍', '#实力背书'],
      pinnedCommentHook: '支持单件采购与批量寄样对比，评论区扣「报价」立刻安排发厂价表！',
    },
  });
  return { asset, workflow };
}
