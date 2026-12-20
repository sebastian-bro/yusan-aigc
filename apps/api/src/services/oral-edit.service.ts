// Standalone talking-head smart-edit service managing presets, analysis, CODE_VIDEO scripts, and renders.
import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { AiHubRouter } from '@yusan/ai-hub';
import {
  OralEditScriptSchema,
  OralEditStyleSchema,
  OralLayoutModeSchema,
  runSerializedDbWrite,
  type CreateOralEditPresetInput,
  type GenerateOralEditScriptInput,
  type OralEditPreset,
  type OralEditProject,
  type OralSilenceMode,
  type ReanalyzeOralSilenceInput,
  type RenderOralEditInput,
  type UpdateOralEditPresetInput,
  type UpdateOralEditScriptInput,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { clampOralEditScript, mapOralProjectDto } from '../lib/mappers-oral.js';
import { toInputJson, toNullableInputJson } from '../lib/prisma.js';
import { extractOwnStorageKey } from '../lib/storage-url.js';
import type { ChannelService } from './channel.service.js';
import type { ApiEnv } from './env.js';
import {
  analyzeUploadedOralVideo,
  loadInlineMediaForCodeVideo,
  reanalyzeStoredOralSilence,
} from './oral-edit-helpers.js';
import { createOralPreset, deleteOralPreset, listOralPresets, updateOralPreset } from './oral-edit-presets.js';
import { buildOralEditMessages, parseOralEditScriptOutput } from './oral-edit-prompt.js';
import { OralEditRenderRunner } from './oral-edit-runner.js';
import {
  persistUploadedOralProject,
  queueOralRenderWithRefund,
  recoverStaleOralProjectsInDb,
  updateNonRenderingOralProject,
} from './oral-edit-store.js';
import type { QuotaService } from './quota.service.js';
import type { StoragePort } from './storage.service.js';

export interface UploadOralProjectInput {
  fileName: string;
  buffer: Buffer;
  title?: string;
  presetId?: string;
  cutSilence?: boolean;
  silenceAggressiveness?: OralSilenceMode;
}

export class OralEditService {
  private readonly prisma: PrismaClient;
  private readonly storage: StoragePort;
  private readonly quota: QuotaService;
  private readonly channels: ChannelService;
  private readonly aiHub: AiHubRouter;
  private readonly env: ApiEnv;
  public readonly runner: OralEditRenderRunner;

  constructor(deps: {
    prisma: PrismaClient;
    storage: StoragePort;
    quota: QuotaService;
    channels: ChannelService;
    aiHub: AiHubRouter;
    env: ApiEnv;
  }) {
    this.prisma = deps.prisma;
    this.storage = deps.storage;
    this.quota = deps.quota;
    this.channels = deps.channels;
    this.aiHub = deps.aiHub;
    this.env = deps.env;
    this.runner = new OralEditRenderRunner(deps.prisma, deps.storage, deps.quota, deps.env);
  }

  cancelUserRenders = (userId: string): number => this.runner.cancelUserRenders(userId);
  cancelAllRenders = (): number => this.runner.cancelAllRenders();
  close = (): Promise<void> => this.runner.close();
  recoverStaleProjects = (): Promise<number> => recoverStaleOralProjectsInDb(this.prisma, this.quota);
  listPresets = (includeDisabled: boolean): Promise<OralEditPreset[]> => listOralPresets(this.prisma, includeDisabled);
  createPreset = (input: CreateOralEditPresetInput): Promise<OralEditPreset> => createOralPreset(this.prisma, input);
  updatePreset = (id: string, input: UpdateOralEditPresetInput): Promise<OralEditPreset> => updateOralPreset(this.prisma, id, input);
  deletePreset = (id: string): Promise<void> => deleteOralPreset(this.prisma, id);

  private assertNotRendering(project: { id: string; status: string }): void {
    if (project.status === 'QUEUED' || project.status === 'PROCESSING' || this.runner.isActive(project.id)) {
      throw new AppError('CONFLICT', '当前口播项目正在渲染中，请等待完成或先取消渲染后再修改。');
    }
  }

  async listProjects(userId: string): Promise<OralEditProject[]> {
    const rows = await this.prisma.oralEditProject.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map(mapOralProjectDto);
  }

  async getProject(userId: string, projectId: string): Promise<OralEditProject> {
    const row = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!row) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    return mapOralProjectDto(row);
  }

  async uploadAndAnalyze(userId: string, input: UploadOralProjectInput): Promise<OralEditProject> {
    const preset = input.presetId
      ? await this.prisma.oralEditPreset.findUnique({ where: { id: input.presetId } })
      : await this.prisma.oralEditPreset.findFirst({ where: { enabled: true }, orderBy: { sortOrder: 'asc' } });
    const projectId = `oral_${crypto.randomUUID().replace(/-/g, '')}`;
    const silenceMode: OralSilenceMode = input.silenceAggressiveness ?? 'BALANCED';
    const analyzed = await analyzeUploadedOralVideo({
      userId, projectId, fileName: input.fileName, buffer: input.buffer,
      silenceMode, ffmpegPath: this.env.FFMPEG_PATH, storage: this.storage,
    });
    const title = input.title?.trim() || analyzed.safeFileName.replace(/\.[^.]+$/, '') || '口播视频';
    try {
      return await persistUploadedOralProject({
        prisma: this.prisma, userId, projectId, title, silenceMode, cutSilence: input.cutSilence, preset, analyzed,
      });
    } catch (err) {
      for (const key of analyzed.uploadedKeys) await this.storage.deleteKey(key).catch(() => undefined);
      throw err;
    }
  }

  async reanalyzeSilence(userId: string, projectId: string, input: ReanalyzeOralSilenceInput): Promise<OralEditProject> {
    const project = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    this.assertNotRendering(project);
    const silence = await reanalyzeStoredOralSilence({
      userId, sourceVideoUrl: project.sourceVideoUrl, sourceDurationSec: project.sourceDurationSec,
      silenceMode: input.silenceAggressiveness, env: this.env, storage: this.storage,
    });
    return updateNonRenderingOralProject(this.prisma, userId, project.id, {
      cutSilence: input.cutSilence, silenceAggressiveness: input.silenceAggressiveness,
      keepSegments: toInputJson(silence.keepSegments), trimmedDurationSec: silence.trimmedDurationSec,
      silenceRemovedSec: silence.silenceRemovedSec, silenceCount: silence.silenceCount,
    });
  }

  async generateScript(userId: string, projectId: string, input: GenerateOralEditScriptInput): Promise<OralEditProject> {
    const [project, preset, activeChannels] = await Promise.all([
      this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } }),
      this.prisma.oralEditPreset.findUnique({ where: { id: input.presetId } }),
      this.channels.getActiveHubChannels('CODE_VIDEO'),
    ]);
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    this.assertNotRendering(project);
    if (!preset) throw new AppError('ORAL_PRESET_NOT_FOUND');
    if (activeChannels.length === 0) throw new AppError('ORAL_CHANNEL_REQUIRED');

    const mapped = mapOralProjectDto(project);
    const cutSilence = input.cutSilence ?? mapped.cutSilence;
    const visualStyle = input.visualStyle ?? OralEditStyleSchema.catch('TECH_DARK').parse(preset.visualStyle);
    const layoutMode = input.layoutMode ?? OralLayoutModeSchema.catch('BOTTOM_CARD').parse(preset.layoutMode);
    const enableSubtitle = input.enableSubtitle ?? mapped.enableSubtitle;
    const transcriptText = input.transcriptText !== undefined ? input.transcriptText || null : mapped.transcriptText;
    const customNote = input.customNote !== undefined ? input.customNote || null : mapped.customNote;
    const targetDurationSec = Math.max(0.5, cutSilence ? mapped.trimmedDurationSec : mapped.sourceDurationSec);
    const media = await loadInlineMediaForCodeVideo({
      userId, sourceVideoUrl: mapped.sourceVideoUrl, keyframeUrls: mapped.keyframeUrls,
      includeAudio: activeChannels.some((ch) => ch.driver === 'gemini-compat'), env: this.env, storage: this.storage,
    });
    const messages = buildOralEditMessages({
      presetName: preset.name, presetPrompt: preset.systemPrompt, title: mapped.title,
      aspectRatio: mapped.aspectRatio, targetDurationSec, sourceDurationSec: mapped.sourceDurationSec,
      cutSilence, silenceRemovedSec: mapped.silenceRemovedSec, visualStyle, layoutMode,
      enableSubtitle, transcriptText, customNote, hasInlineAudio: Boolean(media.inlineAudio),
    });
    const aiRes = await this.aiHub.completeCodeVideo({
      messages, responseFormat: 'json', temperature: 0.3, maxTokens: 3200,
      inlineImages: media.inlineImages, ...(media.inlineAudio ? { inlineAudio: media.inlineAudio } : {}),
    });
    const script = parseOralEditScriptOutput(aiRes.data.content, visualStyle, layoutMode, targetDurationSec, mapped.title);
    const mergedText = transcriptText ?? (script.subtitles.length > 0 ? script.subtitles.map((s) => s.text).join('\n') : null);
    return updateNonRenderingOralProject(this.prisma, userId, project.id, {
      presetId: preset.id, status: 'SCRIPT_READY', title: script.summaryTitle || mapped.title,
      visualStyle, layoutMode, cutSilence, enableSubtitle, customNote,
      silenceAggressiveness: input.silenceAggressiveness ?? mapped.silenceAggressiveness,
      ...(input.subtitleConfig !== undefined ? { subtitleConfig: toNullableInputJson(input.subtitleConfig) } : {}),
      transcriptText: mergedText, transcriptSegments: toInputJson(script.subtitles),
      editScript: toInputJson(script), errorCode: null, errorMsg: null,
    });
  }

  async updateScript(userId: string, projectId: string, input: UpdateOralEditScriptInput): Promise<OralEditProject> {
    const project = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    this.assertNotRendering(project);
    const mapped = mapOralProjectDto(project);
    const style = input.visualStyle ?? mapped.visualStyle;
    const clamped = clampOralEditScript(input.editScript, mapped.cutSilence ? mapped.trimmedDurationSec : mapped.sourceDurationSec, style);
    return updateNonRenderingOralProject(this.prisma, userId, project.id, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      visualStyle: style, layoutMode: input.layoutMode ?? mapped.layoutMode,
      enableSubtitle: input.enableSubtitle ?? mapped.enableSubtitle,
      ...(input.subtitleConfig !== undefined ? { subtitleConfig: toNullableInputJson(input.subtitleConfig) } : {}),
      ...(input.transcriptText !== undefined ? { transcriptText: input.transcriptText || null } : {}),
      ...(input.customNote !== undefined ? { customNote: input.customNote } : {}),
      editScript: toInputJson(clamped), transcriptSegments: toInputJson(clamped.subtitles),
      status: mapped.status === 'ANALYZED' ? 'SCRIPT_READY' : mapped.status,
    });
  }

  async startRender(userId: string, projectId: string, input: RenderOralEditInput): Promise<OralEditProject> {
    const project = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    this.assertNotRendering(project);
    const mapped = mapOralProjectDto(project);
    const presetId = input.presetId ?? mapped.presetId;
    const preset = presetId ? await this.prisma.oralEditPreset.findUnique({ where: { id: presetId } }) : null;
    const costCount = preset ? Math.max(0, preset.costCount) : 1;
    const cutSilence = input.cutSilence ?? mapped.cutSilence;
    const visualStyle = input.visualStyle ?? mapped.visualStyle;
    const layoutMode = input.layoutMode ?? mapped.layoutMode;
    const enableSubtitle = input.enableSubtitle ?? mapped.enableSubtitle;
    const subtitleConfig = input.subtitleConfig !== undefined ? input.subtitleConfig : mapped.subtitleConfig;
    const baseScript = input.editScript ?? OralEditScriptSchema.safeParse(project.editScript).data ?? {
      summaryTitle: mapped.title, styleTheme: visualStyle, overlays: [], subtitles: mapped.transcriptSegments,
    };
    const editScript = clampOralEditScript(baseScript, cutSilence ? mapped.trimmedDurationSec : mapped.sourceDurationSec, visualStyle);
    const opKey = `oral-render:${project.id}:${input.idempotencyKey}`;
    let newlyReserved = false;
    if (costCount > 0) {
      const reserved = await this.quota.reserveVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: project.id, idempotencyKey: opKey,
        count: costCount, reason: `口播剪辑渲染：${mapped.title.slice(0, 40)}`,
      });
      newlyReserved = !reserved.deduplicated;
    }
    const queued = await queueOralRenderWithRefund({
      prisma: this.prisma, quota: this.quota, userId, projectId: project.id, presetId, opKey, costCount,
      shouldRefundOnFailure: newlyReserved, visualStyle, layoutMode, cutSilence,
      silenceAggressiveness: input.silenceAggressiveness ?? mapped.silenceAggressiveness,
      enableSubtitle, subtitleConfig, editScript,
    });
    this.runner.launchRender({
      projectId: project.id, userId, opKey, sourceVideoUrl: mapped.sourceVideoUrl,
      sourceDurationSec: mapped.sourceDurationSec, width: mapped.width, height: mapped.height,
      cutSilence, keepSegments: mapped.keepSegments, editScript, enableSubtitle, subtitleConfig, costCount,
    });
    return queued;
  }

  async cancelProject(userId: string, projectId: string): Promise<OralEditProject> {
    const outcome = await runSerializedDbWrite(this.prisma, async () => {
      const current = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
      if (!current) throw new AppError('ORAL_PROJECT_NOT_FOUND');
      const res = await this.prisma.oralEditProject.updateMany({
        where: { id: current.id, userId, status: { in: ['QUEUED', 'PROCESSING'] } },
        data: { status: 'CANCELLED', errorCode: null, errorMsg: '已取消渲染任务', refundedCount: current.costCount },
      });
      const latest = await this.prisma.oralEditProject.findUniqueOrThrow({ where: { id: current.id } });
      return { won: res.count > 0, previous: current, latest };
    });
    if (!outcome.won) return mapOralProjectDto(outcome.latest);
    this.runner.cancelRender(projectId, 'USER_CANCEL');
    const toRefund = Math.max(0, outcome.previous.costCount - outcome.previous.refundedCount);
    if (toRefund > 0) {
      await this.quota.refundVideos({
        userId, quotaKind: 'ORAL_EDIT', oralProjectId: projectId,
        idempotencyKey: `oral-refund:${outcome.previous.idempotencyKey}`, count: toRefund,
        reason: '用户取消口播剪辑渲染退还次数',
      });
    }
    return mapOralProjectDto(outcome.latest);
  }

  async deleteProject(userId: string, projectId: string): Promise<void> {
    const project = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    this.assertNotRendering(project);
    await this.storage.deletePrefix(`users/${userId}/outputs/oral-${project.id}/`).catch(() => 0);
    const otherRefs = await this.prisma.oralEditProject.count({
      where: { sourceAssetId: project.sourceAssetId, id: { not: project.id } },
    });
    await this.prisma.oralEditProject.delete({ where: { id: project.id } });
    if (otherRefs === 0) {
      const asset = await this.prisma.mediaAsset.findFirst({ where: { id: project.sourceAssetId, userId } });
      if (asset) {
        await this.storage.deleteKey(asset.storageKey).catch(() => undefined);
        await this.prisma.mediaAsset.delete({ where: { id: asset.id } }).catch(() => undefined);
      }
    }
  }

  async resolveDownload(userId: string, projectId: string, type: 'video' | 'cover') {
    const project = await this.prisma.oralEditProject.findFirst({ where: { id: projectId, userId } });
    if (!project) throw new AppError('ORAL_PROJECT_NOT_FOUND');
    const targetUrl = type === 'cover' ? project.coverUrl : project.finalVideoUrl;
    if (!targetUrl) {
      throw new AppError('ASSET_NOT_FOUND', type === 'cover' ? '该口播项目暂无可下载封面图。' : '该口播项目尚未完成高清成片渲染。');
    }
    const ownKey = extractOwnStorageKey(targetUrl, this.env);
    if (!ownKey || !ownKey.startsWith(`users/${userId}/`)) throw new AppError('ASSET_NOT_FOUND', '媒体资源路径校验失败。');
    const payload = await this.storage.getObjectWithMeta(ownKey);
    return { ...payload, title: project.title };
  }
}
