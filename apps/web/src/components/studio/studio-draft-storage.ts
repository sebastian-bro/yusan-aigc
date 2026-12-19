// Per-user localStorage persistence helpers for Studio draft auto-save and safe reset.
import type { AspectRatio, SubtitleConfig, VideoStructureMode } from '@yusan/shared';
import type { BusinessInputForm } from './AssetAndBusinessPanel';

export interface StudioSavedDraft {
  templateId?: string;
  selectedMenuIds?: string[];
  business?: BusinessInputForm;
  copyText?: string;
  copyHook?: string;
  structureMode?: VideoStructureMode;
  aspectRatio?: AspectRatio;
  clipDurationSec?: number;
  enableAudio?: boolean;
  enableSubtitle?: boolean;
  generateKeyframes?: boolean;
  voiceProfileId?: string | null;
  subtitleConfig?: SubtitleConfig;
  bgmUrl?: string | null;
  bgmFileName?: string | null;
  enableEndingCard?: boolean;
  endingCardText?: string;
  endingCardTouched?: boolean;
}

const DRAFT_KEY_PREFIX = 'yusan_studio_draft:';

export function buildStudioDraftKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export function loadStudioDraft(userId: string | null | undefined): StudioSavedDraft | null {
  if (!userId || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(buildStudioDraftKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as StudioSavedDraft;
  } catch {
    return null;
  }
}

export function saveStudioDraft(userId: string | null | undefined, draft: StudioSavedDraft): void {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(buildStudioDraftKey(userId), JSON.stringify(draft));
  } catch {
    return;
  }
}

export function clearStudioDraft(userId: string | null | undefined): void {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(buildStudioDraftKey(userId));
  } catch {
    return;
  }
}
