// Dedicated sanitized public projection helpers preventing raw database model leakage on public routes.
import {
  APP_VERSION,
  DB_SCHEMA_VERSION,
  type PublicBootstrapConfig,
  type SiteBranding,
} from '@yusan/shared';

export interface PublicHealthServices {
  api: 'up' | 'down';
  database: 'up' | 'embedded' | 'down';
  redis: 'up' | 'local' | 'down';
  storage: 'up' | 'local' | 'down';
}

export interface PublicHealthDto {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  dbSchemaVersion: number;
  mode?: string;
  dependencies: {
    database: boolean;
    redis: boolean;
  };
  services: PublicHealthServices;
  timestamp: string;
}

export function toPublicHealthDto(input: {
  ok: boolean;
  service: string;
  mode?: string;
  database: boolean;
  redis: boolean;
  services: PublicHealthServices;
  timestamp?: string;
}): PublicHealthDto {
  return {
    status: input.ok ? 'ok' : 'degraded',
    service: input.service,
    version: APP_VERSION,
    dbSchemaVersion: DB_SCHEMA_VERSION,
    ...(input.mode ? { mode: input.mode } : {}),
    dependencies: {
      database: input.database,
      redis: input.redis,
    },
    services: input.services,
    timestamp: input.timestamp ?? new Date().toISOString(),
  };
}

export function toPublicBootstrapDto(
  initialized: boolean,
  branding: SiteBranding,
): PublicBootstrapConfig {
  return {
    initialized: Boolean(initialized),
    version: APP_VERSION,
    branding: {
      siteName: branding.siteName,
      siteSubtitle: branding.siteSubtitle,
      logoUrl: branding.logoUrl,
      defaultThemeMode: branding.defaultThemeMode,
      defaultThemePalette: branding.defaultThemePalette,
      footerText: branding.footerText,
    },
  };
}
