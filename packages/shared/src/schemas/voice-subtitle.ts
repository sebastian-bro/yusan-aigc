// Per-user AI voice cloning profile and customizable ASS subtitle layout schemas.
import { z } from 'zod';
import {
  SubtitleFontSizeSchema,
  SubtitlePositionPresetSchema,
  SubtitleStylePresetSchema,
  VoiceProfileStatusSchema,
  type SubtitlePositionPreset,
} from '../enums.js';
import { MediaUrlSchema } from './media-url.js';

export const SUBTITLE_PRESET_MARGIN_PCT: Readonly<
  Record<Exclude<SubtitlePositionPreset, 'CUSTOM'>, number>
> = {
  BOTTOM_SAFE: 22,
  LOWER_MID: 35,
  CENTER: 50,
  TOP_SAFE: 74,
};

export const SubtitleConfigSchema = z.object({
  enabled: z.boolean().default(true),
  positionPreset: SubtitlePositionPresetSchema.default('BOTTOM_SAFE'),
  marginBottomPct: z.number().int().min(8).max(82).default(22),
  fontSize: SubtitleFontSizeSchema.default('MD'),
  stylePreset: SubtitleStylePresetSchema.default('CLASSIC_OUTLINE'),
  maxCharsPerLine: z.number().int().min(6).max(24).optional(),
});
export type SubtitleConfig = z.infer<typeof SubtitleConfigSchema>;

export const DEFAULT_SUBTITLE_CONFIG: SubtitleConfig = {
  enabled: true,
  positionPreset: 'BOTTOM_SAFE',
  marginBottomPct: 22,
  fontSize: 'MD',
  stylePreset: 'CLASSIC_OUTLINE',
};

export const VoiceProfileSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().trim().min(1).max(40),
  sampleAssetId: z.string().min(1),
  channelId: z.string().nullable().default(null),
  driver: z.string().min(1).default('mock'),
  providerVoiceId: z.string().min(1),
  previewAudioUrl: MediaUrlSchema.nullable().default(null),
  sampleDurationSec: z.number().nonnegative().nullable().default(null),
  status: VoiceProfileStatusSchema.default('READY'),
  errorMessage: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export const CloneVoiceInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  sampleAssetId: z.string().min(1),
  previewText: z.string().trim().max(120).optional(),
});
export type CloneVoiceInput = z.infer<typeof CloneVoiceInputSchema>;
