// Shared Chinese labels and empty-state stats fallbacks for the 5-tab Admin Console.
import type { AdminOverviewStats, ChannelCapability } from '@yusan/shared';

export const CAPABILITY_LABELS_ZH: Record<ChannelCapability, string> = {
  VLM: 'AI 识图',
  LLM: 'AI 文案',
  IMAGE: 'AI 图片',
  VIDEO: 'AI 视频',
  AUDIO: 'AI 音频',
  CODE_VIDEO: 'AI 剪辑/代码',
};

export const EMPTY_ADMIN_OVERVIEW: AdminOverviewStats = {
  todayVideos: 0,
  totalVideos: 0,
  totalUsers: 0,
  activeUsers: 0,
  channelAvailabilityPct: 0,
  enabledChannelsByCapability: { VLM: 0, LLM: 0, IMAGE: 0, VIDEO: 0, AUDIO: 0, CODE_VIDEO: 0 },
  totalQuotaRemaining: 0,
  totalQuotaUsed: 0,
};
