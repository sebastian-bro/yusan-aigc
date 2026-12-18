// Staged 3-second workflow and segment refinement simulator streaming validated SSE progress events.
import type { WorkflowProgressEvent } from '@yusan/shared';
import { buildDefaultTrafficPack } from '../services/creative.service.js';
import { commitSandboxVideos } from './auth-helpers.js';
import type { SandboxStore, SandboxWorkflow } from './types.js';

function emitProgress(store: SandboxStore, event: WorkflowProgressEvent): void {
  store.events.emit(`wf:${event.workflowId}`, event);
}

function buildCompletedSegmentOutputs(
  wf: SandboxWorkflow,
  videoUrl: string,
  coverUrl: string,
  nowIso: string,
): void {
  const segments = wf.visualPlan?.segments ?? [];
  wf.shots = segments.map((seg) => ({
    segmentIndex: seg.segmentIndex, title: seg.title, durationSec: seg.durationSec,
    narration: seg.narration, visualPrompt: seg.visualPrompt, cameraHint: seg.cameraHint,
    imagePrompt: seg.imagePrompt, status: 'COMPLETED', videoUrl,
    coverUrl:
      wf.generatedImages.find((g) => g.segmentIndex === seg.segmentIndex && g.selected)?.imageUrl ??
      seg.selectedImageUrl ?? coverUrl,
    audioUrl: null,
  }));
  wf.jobs = segments.map((seg) => ({
    id: `job_${wf.id}_${seg.segmentIndex}`, workflowId: wf.id, type: 'VIDEO',
    segmentIndex: seg.segmentIndex, status: 'COMPLETED', progress: 100,
    channelId: 'ch_global_video', modelUsed: 'cinema-video-v3',
    promptFinal: seg.visualPrompt, displayPrompt: seg.title, resultUrl: videoUrl,
    errorMsg: null, durationMs: 2800, createdAt: nowIso, updatedAt: nowIso,
  }));
}

function finalizeWorkflowOutputs(store: SandboxStore, wf: SandboxWorkflow): void {
  const nowIso = new Date().toISOString();
  const modeBadge = wf.structureMode === 'SINGLE_CLIP' ? '单镜直出成片' : '多段合成成片';
  const coverId = store.media.savePoster(wf.userId, wf.title, wf.businessName ?? '多模型爆款成片', modeBadge);
  const videoId = store.media.saveDemoVideo(wf.userId, wf.id);
  const coverUrl =
    wf.generatedImages.find((g) => g.segmentIndex === 1 && g.selected)?.imageUrl ??
    store.media.urlFor(coverId);
  const videoUrl = store.media.urlFor(videoId);
  buildCompletedSegmentOutputs(wf, videoUrl, coverUrl, nowIso);
  wf.coverUrl = coverUrl;
  wf.finalVideoUrl = videoUrl;
  wf.trafficPack = wf.trafficPack ?? buildDefaultTrafficPack(wf.title, wf.businessName, wf.promoHook);
  wf.status = 'COMPLETED';
  wf.progress = 100;
  wf.updatedAt = nowIso;
  const user = store.users.get(wf.userId);
  if (user && wf.videoCostCount > wf.refundedCount) {
    commitSandboxVideos(store, user, wf.videoCostCount - wf.refundedCount, `成片结算：${wf.title}`, wf.id);
  }
}

export function scheduleWorkflowSimulation(store: SandboxStore, workflowId: string): void {
  const wfInit = store.workflows.get(workflowId);
  const isSingle = (wfInit?.structureMode ?? 'SINGLE_CLIP') === 'SINGLE_CLIP';
  const stages = [
    { delayMs: 450, progress: 22, stage: 'VLM_ANALYZE', messageZh: 'AI 识图与文案对齐中：正在提取商品与场景视觉焦点...' },
    {
      delayMs: 1100, progress: 48, stage: 'VISUAL_PLAN',
      messageZh: isSingle ? '单镜画面编排中：已锁定一气呵成连贯镜头指令...' : '动态多段编排中：已按模型时长规格规划多段画面...',
    },
    { delayMs: 1900, progress: 76, stage: 'MULTI_MODEL_VIDEO', messageZh: '视频模型通道渲染中：正在输出高质感实拍画面...' },
    {
      delayMs: 2600, progress: 92, stage: 'FFMPEG_COMPOSE',
      messageZh: isSingle ? '封面截取与音画封装中：单镜成片即将直出...' : '多段无缝衔接与字幕精装中：正在封装无损成片...',
    },
  ];
  for (const step of stages) {
    const timer = setTimeout(() => {
      const wf = store.workflows.get(workflowId);
      if (!wf || wf.status === 'CANCELLED') return;
      wf.status = 'PROCESSING';
      wf.progress = step.progress;
      wf.updatedAt = new Date().toISOString();
      emitProgress(store, {
        workflowId: wf.id, status: 'PROCESSING', stage: step.stage,
        progress: step.progress, messageZh: step.messageZh, timestamp: wf.updatedAt,
      });
    }, step.delayMs);
    timer.unref();
  }
  const finishTimer = setTimeout(() => {
    const wf = store.workflows.get(workflowId);
    if (!wf || wf.status === 'CANCELLED') return;
    finalizeWorkflowOutputs(store, wf);
    emitProgress(store, {
      workflowId: wf.id, status: 'COMPLETED', stage: 'COMPLETED', progress: 100,
      messageZh: '成片已就绪！发布流量包与高清成片已全部生成。',
      outputUrl: wf.finalVideoUrl ?? undefined, coverUrl: wf.coverUrl ?? undefined, timestamp: wf.updatedAt,
    });
  }, 3100);
  finishTimer.unref();
}

function finalizeShotOutputs(
  store: SandboxStore,
  wf: SandboxWorkflow,
  segmentIndex: number,
  jobId: string,
  actionLabel: string,
): { videoUrl: string; coverUrl: string; nowIso: string } {
  const nowIso = new Date().toISOString();
  const coverId = store.media.savePoster(wf.userId, `${wf.title} · 段${segmentIndex}`, actionLabel, '精修完成', '#059669', '#06281e');
  const videoId = store.media.saveDemoVideo(wf.userId, `${wf.id}_s${segmentIndex}`);
  const videoUrl = store.media.urlFor(videoId);
  const coverUrl = store.media.urlFor(coverId);
  const targetJob = wf.jobs.find((j) => j.id === jobId);
  if (targetJob) {
    targetJob.status = 'COMPLETED';
    targetJob.progress = 100;
    targetJob.resultUrl = videoUrl;
    targetJob.updatedAt = nowIso;
  }
  const targetShot = wf.shots.find((s) => s.segmentIndex === segmentIndex);
  if (targetShot) {
    targetShot.status = 'COMPLETED';
    targetShot.videoUrl = videoUrl;
    targetShot.coverUrl = coverUrl;
  }
  wf.status = 'COMPLETED';
  wf.progress = 100;
  wf.coverUrl = coverUrl;
  wf.finalVideoUrl = videoUrl;
  wf.updatedAt = nowIso;
  const user = store.users.get(wf.userId);
  if (user) commitSandboxVideos(store, user, 1, `片段 #${segmentIndex} ${actionLabel}结算`, wf.id);
  return { videoUrl, coverUrl, nowIso };
}

export function scheduleShotSimulation(
  store: SandboxStore,
  workflowId: string,
  segmentIndex: number,
  jobId: string,
  actionLabel: string,
): void {
  const timer = setTimeout(() => {
    const wf = store.workflows.get(workflowId);
    if (!wf || wf.status === 'CANCELLED') return;
    const { videoUrl, coverUrl, nowIso } = finalizeShotOutputs(store, wf, segmentIndex, jobId, actionLabel);
    emitProgress(store, {
      workflowId: wf.id, jobId, status: 'COMPLETED', jobStatus: 'COMPLETED',
      stage: 'SHOT_REFINED', progress: 100, segmentIndex,
      messageZh: `片段 #${segmentIndex} ${actionLabel}完成，已无缝回填成片！`,
      outputUrl: videoUrl, coverUrl, timestamp: nowIso,
    });
  }, 1500);
  timer.unref();
}
