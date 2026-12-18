// Pure DTO mappers converting Prisma Menu, VideoTemplate, MediaAsset, Workflow, and Job rows to @yusan/shared types.
import type {
  GenerationJob,
  MediaAsset,
  MenuGroup as PrismaMenuGroup,
  MenuItem as PrismaMenuItem,
  UserVoiceProfile as PrismaUserVoiceProfile,
  VideoTemplate as PrismaVideoTemplate,
  Workflow as PrismaWorkflow,
} from '@prisma/client';
import {
  AspectRatioSchema,
  AssetKindSchema,
  ErrorCodeSchema,
  GeneratedImageOptionSchema,
  JobStatusSchema,
  MenuDimensionSchema,
  MenuGroupUsageSchema,
  ShotJobTypeSchema,
  SubtitleConfigSchema,
  TemplateCategorySchema,
  TrafficPackSchema,
  VideoStructureModeSchema,
  VisualPlanSchema,
  VlmImageTagsSchema,
  VoiceProfileStatusSchema,
  WorkflowShotSchema,
  WorkflowStatusSchema,
  type Asset,
  type JobRecord,
  type MenuGroup,
  type MenuItem,
  type VideoTemplate,
  type VoiceProfile,
  type WorkflowDetail,
  type WorkflowSummary,
} from '@yusan/shared';
import { z } from 'zod';

const StringArraySchema = z.array(z.string());
const ParamRecordSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));
const WorkflowShotArraySchema = z.array(WorkflowShotSchema);
const GeneratedImageArraySchema = z.array(GeneratedImageOptionSchema);

export function mapMenuItemDto(row: PrismaMenuItem): MenuItem {
  const dim = MenuDimensionSchema.safeParse(row.dimension);
  const slugs = StringArraySchema.safeParse(row.applicableTemplateSlugs);
  const params = ParamRecordSchema.safeParse(row.recommendedParams);
  return {
    id: row.id,
    groupId: row.groupId,
    dimension: dim.success ? dim.data : 'STORY_HOOK',
    code: row.code,
    label: row.label,
    subtitle: row.subtitle,
    icon: row.icon,
    badge: row.badge,
    promptFragment: row.promptFragment,
    negativeFragment: row.negativeFragment,
    applicableTemplateSlugs: slugs.success ? slugs.data : [],
    recommendedParams: params.success ? params.data : {},
    sortOrder: row.sortOrder,
    enabled: row.enabled,
  };
}

export function mapMenuGroupDto(row: PrismaMenuGroup & { items?: PrismaMenuItem[] }): MenuGroup {
  const dim = MenuDimensionSchema.safeParse(row.dimension);
  const usage = MenuGroupUsageSchema.safeParse(row.usage);
  return {
    id: row.id,
    dimension: dim.success ? dim.data : 'STORY_HOOK',
    usage: usage.success ? usage.data : 'CREATE_MENU',
    code: row.code,
    title: row.title,
    description: row.description,
    multiSelect: row.multiSelect,
    maxSelections: row.maxSelections,
    required: row.required,
    sortOrder: row.sortOrder,
    enabled: row.enabled,
    items: (row.items ?? []).map(mapMenuItemDto),
  };
}

export function mapVideoTemplateDto(row: PrismaVideoTemplate): VideoTemplate {
  const category = TemplateCategorySchema.safeParse(row.category);
  const structure = VideoStructureModeSchema.safeParse(row.suggestedStructureMode);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: category.success ? category.data : 'RESTAURANT',
    tagline: row.tagline,
    coverTheme: row.coverTheme,
    styleGuideSummary: row.styleGuideSummary,
    suggestedStructureMode: structure.success ? structure.data : 'SINGLE_CLIP',
    videoCostCount: row.videoCostCount,
    defaultBusinessNamePlaceholder: row.defaultBusinessNamePlaceholder,
    defaultProductPlaceholder: row.defaultProductPlaceholder,
    defaultHookPlaceholder: row.defaultHookPlaceholder,
    fullSkillMd: row.fullSkillMd,
    shortRule: row.shortRule,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapAssetDto(row: MediaAsset): Asset {
  const kind = AssetKindSchema.safeParse(row.kind);
  const vlm = VlmImageTagsSchema.safeParse(row.vlmTags);
  return {
    id: row.id,
    userId: row.userId,
    kind: kind.success ? kind.data : 'IMAGE',
    fileName: row.fileName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    storageKey: row.storageKey,
    publicUrl: row.publicUrl,
    roleTag: row.roleTag,
    vlmTags: vlm.success ? vlm.data : null,
    width: row.width,
    height: row.height,
    durationSec: row.durationSec,
    createdAt: row.createdAt.toISOString(),
  };
}

export function mapJobDto(row: GenerationJob): JobRecord {
  const type = ShotJobTypeSchema.safeParse(row.kind);
  const status = JobStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    workflowId: row.workflowId,
    type: type.success ? type.data : 'VIDEO',
    segmentIndex: row.segmentIndex,
    status: status.success ? status.data : 'QUEUED',
    progress: row.progress,
    channelId: row.channelId,
    modelUsed: row.modelUsed,
    promptFinal: row.promptFinal,
    displayPrompt: row.displayPrompt,
    resultUrl: row.resultUrl,
    errorMsg: row.errorMsg,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapWorkflowSummary(row: PrismaWorkflow): WorkflowSummary {
  const status = WorkflowStatusSchema.safeParse(row.status);
  const ratio = AspectRatioSchema.safeParse(row.aspectRatio);
  const structure = VideoStructureModeSchema.safeParse(row.structureMode);
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    status: status.success ? status.data : 'DRAFT',
    structureMode: structure.success ? structure.data : 'SINGLE_CLIP',
    aspectRatio: ratio.success ? ratio.data : '9:16',
    clipDurationSec: row.clipDurationSec,
    targetDurationSec: row.targetDurationSec,
    progress: row.progress,
    coverUrl: row.coverUrl,
    finalVideoUrl: row.finalVideoUrl,
    videoCostCount: row.videoCostCount,
    refundedCount: row.refundedCount,
    parentWorkflowId: row.parentWorkflowId,
    unseen: row.unseen,
    starred: row.starred,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapWorkflowDetail(
  row: PrismaWorkflow & { jobs?: GenerationJob[] },
  assets: readonly MediaAsset[],
): WorkflowDetail {
  const vlm = VlmImageTagsSchema.safeParse(row.vlmTags);
  const visualPlan = VisualPlanSchema.safeParse(row.visualPlan);
  const traffic = TrafficPackSchema.safeParse(row.trafficPack);
  const shots = WorkflowShotArraySchema.safeParse(row.shots);
  const genImgs = GeneratedImageArraySchema.safeParse(row.generatedImages);
  const menuIds = StringArraySchema.safeParse(row.selectedMenuItemIds);
  const assetIds = StringArraySchema.safeParse(row.sourceAssetIds);
  const subtitleConfig = SubtitleConfigSchema.safeParse(row.subtitleConfig);
  const errCode = ErrorCodeSchema.safeParse(row.errorCode);
  return {
    ...mapWorkflowSummary(row),
    templateId: row.templateId,
    copyText: row.copyText,
    copyHook: row.copyHook,
    businessName: row.businessName,
    productHighlights: row.productHighlights,
    promoHook: row.promoHook,
    selectedMenuItemIds: menuIds.success ? menuIds.data : [],
    sourceAssetIds: assetIds.success ? assetIds.data : [],
    voiceProfileId: row.voiceProfileId ?? null,
    subtitleConfig: subtitleConfig.success ? subtitleConfig.data : null,
    sourceAssets: assets.map(mapAssetDto),
    vlmTags: vlm.success ? vlm.data : null,
    visualPlan: visualPlan.success ? visualPlan.data : null,
    generatedImages: genImgs.success ? genImgs.data : [],
    trafficPack: traffic.success ? traffic.data : null,
    shots: shots.success ? shots.data : [],
    jobs: (row.jobs ?? []).map(mapJobDto),
    errorCode: errCode.success ? errCode.data : null,
    errorMsg: row.errorMsg,
  };
}

export function mapVoiceProfileDto(row: PrismaUserVoiceProfile): VoiceProfile {
  const status = VoiceProfileStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    sampleAssetId: row.sampleAssetId,
    channelId: row.channelId ?? null,
    driver: row.driver,
    providerVoiceId: row.providerVoiceId,
    previewAudioUrl: row.previewAudioUrl ?? null,
    sampleDurationSec: row.sampleDurationSec ?? null,
    status: status.success ? status.data : 'READY',
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
