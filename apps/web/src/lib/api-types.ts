// Frontend-only view models and composite response DTOs complementing @yusan/shared schemas.
import type {
  AspectRatio,
  QuotaLedgerEntry,
  SiteBranding,
  SubtitleConfig,
  VideoQuotaSummary,
  VideoStructureMode,
} from '@yusan/shared';

export interface UploadedAssetView {
  id: string;
  fileName: string;
  publicUrl: string;
  roleTag: string;
  vlmSummary?: string;
}

export interface StudioPrefillDraft {
  templateId?: string;
  copyText?: string;
  businessName?: string;
  productHighlights?: string;
  promoHook?: string;
  structureMode?: VideoStructureMode;
  aspectRatio?: AspectRatio;
  clipDurationSec?: number;
  selectedMenuItemIds?: string[];
  voiceProfileId?: string | null;
  subtitleConfig?: SubtitleConfig | null;
}

export interface QuotaOverviewResponse {
  summary: VideoQuotaSummary;
  ledgers: QuotaLedgerEntry[];
}

export interface BrandingLogoUploadResponse {
  logoUrl: string;
  branding: SiteBranding;
}

export interface HealthStatusResponse {
  status: string;
  mode?: 'standalone' | 'clustered';
  runtimeMode?: 'standalone' | 'clustered';
  version?: string;
  dbSchemaVersion?: number;
  timestamp?: string;
  services?: Record<string, string>;
}
