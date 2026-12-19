// Canonical domain enumerations and Zod enum schemas shared across API, Worker, and Web.
import { z } from 'zod';

export const USER_ROLES = ['ADMIN', 'USER'] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export const UserStatusSchema = z.enum(USER_STATUSES);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const CHANNEL_CAPABILITIES = ['VLM', 'LLM', 'IMAGE', 'VIDEO', 'AUDIO'] as const;
export const ChannelCapabilitySchema = z.enum(CHANNEL_CAPABILITIES);
export type ChannelCapability = z.infer<typeof ChannelCapabilitySchema>;

export const CHANNEL_DRIVERS = [
  'openai-compat',
  'anthropic-compat',
  'gemini-compat',
  'dashscope-compat',
  'kling-compat',
  'jimeng-compat',
  'minimax-compat',
  'vidu-compat',
  'muse2api',
  'tts-compat',
  'mock',
] as const;
export const ChannelDriverSchema = z.enum(CHANNEL_DRIVERS);
export type ChannelDriver = z.infer<typeof ChannelDriverSchema>;

export const AUTH_HEADER_MODES = ['bearer', 'x-api-key', 'x-goog-api-key', 'token'] as const;
export const AuthHeaderModeSchema = z.enum(AUTH_HEADER_MODES);
export type AuthHeaderMode = z.infer<typeof AuthHeaderModeSchema>;

export const CHANNEL_HEALTH_STATUSES = [
  'HEALTHY',
  'DEGRADED',
  'CIRCUIT_OPEN',
  'UNKNOWN',
] as const;
export const ChannelHealthStatusSchema = z.enum(CHANNEL_HEALTH_STATUSES);
export type ChannelHealthStatus = z.infer<typeof ChannelHealthStatusSchema>;

export const TEMPLATE_CATEGORIES = [
  'COMEDY_DRAMA',
  'RESTAURANT',
  'ECOMMERCE',
  'FACTORY',
  'LOCAL_STORE',
  'PERSONAL_IP',
  'KNOWLEDGE_EDU',
  'BRAND_TVC',
  'LIFESTYLE_CREATIVE',
  'FREE_CREATE',
] as const;
export const TemplateCategorySchema = z.enum(TEMPLATE_CATEGORIES);
export type TemplateCategory = z.infer<typeof TemplateCategorySchema>;

export const VIDEO_STRUCTURE_MODES = ['SINGLE_CLIP', 'MULTI_SEGMENT'] as const;
export const VideoStructureModeSchema = z.enum(VIDEO_STRUCTURE_MODES);
export type VideoStructureMode = z.infer<typeof VideoStructureModeSchema>;

export const WORKFLOW_STATUSES = [
  'DRAFT',
  'COPY_READY',
  'VISUAL_READY',
  'IMAGES_READY',
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
] as const;
export const WorkflowStatusSchema = z.enum(WORKFLOW_STATUSES);
export type WorkflowStatus = z.infer<typeof WorkflowStatusSchema>;

export const JOB_STATUSES = [
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
] as const;
export const JobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const SHOT_JOB_TYPES = [
  'VLM',
  'LLM',
  'IMAGE',
  'VIDEO',
  'AUDIO',
  'COMPOSE',
] as const;
export const ShotJobTypeSchema = z.enum(SHOT_JOB_TYPES);
export type ShotJobType = z.infer<typeof ShotJobTypeSchema>;

export const LEDGER_ACTIONS = [
  'ADMIN_ADJUST',
  'RESERVE',
  'SETTLE',
  'REFUND',
] as const;
export const LedgerActionSchema = z.enum(LEDGER_ACTIONS);
export type LedgerAction = z.infer<typeof LedgerActionSchema>;

export const PURGE_MODES = ['USER_SELF', 'ADMIN_BUSINESS', 'ADMIN_FACTORY'] as const;
export const PurgeModeSchema = z.enum(PURGE_MODES);
export type PurgeMode = z.infer<typeof PurgeModeSchema>;

export const THEME_MODES = ['light', 'dark', 'system'] as const;
export const ThemeModeSchema = z.enum(THEME_MODES);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const THEME_PALETTES = ['vermilion', 'indigo', 'emerald', 'amber'] as const;
export const ThemePaletteSchema = z.enum(THEME_PALETTES);
export type ThemePalette = z.infer<typeof ThemePaletteSchema>;

export const ASPECT_RATIOS = ['9:16', '16:9', '1:1', '3:4', '4:3'] as const;
export const AspectRatioSchema = z.enum(ASPECT_RATIOS);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const MENU_DIMENSIONS = [
  'STORY_HOOK',
  'VISUAL_STYLE',
  'CAMERA_ACTION',
  'CONVERSION_HOOK',
  'VOICE_PACK',
  'ANNOTATION_FIX',
] as const;
export const MenuDimensionSchema = z.enum(MENU_DIMENSIONS);
export type MenuDimension = z.infer<typeof MenuDimensionSchema>;

export const MENU_GROUP_USAGES = ['CREATE_MENU', 'ANNOTATION_FIX'] as const;
export const MenuGroupUsageSchema = z.enum(MENU_GROUP_USAGES);
export type MenuGroupUsage = z.infer<typeof MenuGroupUsageSchema>;

export const ASSET_KINDS = ['IMAGE', 'VIDEO', 'AUDIO'] as const;
export const AssetKindSchema = z.enum(ASSET_KINDS);
export type AssetKind = z.infer<typeof AssetKindSchema>;

export const ANNOTATION_ACTION_PRESETS = [
  'REMOVE_EXTRA_HAND',
  'NATURAL_EXPRESSION',
  'BOOST_STEAM',
  'REMOVE_GARBLED_TEXT',
  'REAL_PHONE_LOOK',
  'CLEAN_BACKGROUND',
  'CUSTOM',
] as const;
export const AnnotationActionPresetSchema = z.enum(ANNOTATION_ACTION_PRESETS);
export type AnnotationActionPreset = z.infer<typeof AnnotationActionPresetSchema>;

export const VOICE_PROFILE_STATUSES = ['PROCESSING', 'READY', 'FAILED'] as const;
export const VoiceProfileStatusSchema = z.enum(VOICE_PROFILE_STATUSES);
export type VoiceProfileStatus = z.infer<typeof VoiceProfileStatusSchema>;

export const SUBTITLE_POSITION_PRESETS = [
  'BOTTOM_SAFE',
  'LOWER_MID',
  'CENTER',
  'TOP_SAFE',
  'CUSTOM',
] as const;
export const SubtitlePositionPresetSchema = z.enum(SUBTITLE_POSITION_PRESETS);
export type SubtitlePositionPreset = z.infer<typeof SubtitlePositionPresetSchema>;

export const SUBTITLE_FONT_SIZES = ['SM', 'MD', 'LG'] as const;
export const SubtitleFontSizeSchema = z.enum(SUBTITLE_FONT_SIZES);
export type SubtitleFontSize = z.infer<typeof SubtitleFontSizeSchema>;

export const SUBTITLE_STYLE_PRESETS = [
  'CLASSIC_OUTLINE',
  'GOLD_HIGHLIGHT',
  'DARK_PILL',
] as const;
export const SubtitleStylePresetSchema = z.enum(SUBTITLE_STYLE_PRESETS);
export type SubtitleStylePreset = z.infer<typeof SubtitleStylePresetSchema>;
