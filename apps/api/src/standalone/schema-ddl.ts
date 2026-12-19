// Idempotent PostgreSQL DDL synchronized 1:1 with prisma/schema.prisma and _yusan_schema_meta.
export const EMBEDDED_SCHEMA_DDL = `
CREATE SCHEMA IF NOT EXISTS "public";

DO $$ BEGIN CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'USER'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "_yusan_schema_meta" (
  "id" INTEGER NOT NULL PRIMARY KEY,
  "version" INTEGER NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "role" "UserRole" NOT NULL DEFAULT 'USER',
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "sessionVersion" INTEGER NOT NULL DEFAULT 1,
  "videoQuotaRemaining" INTEGER NOT NULL DEFAULT 0,
  "videoQuotaFrozen" INTEGER NOT NULL DEFAULT 0,
  "videoQuotaUsed" INTEGER NOT NULL DEFAULT 0,
  "videoQuotaUnlimited" BOOLEAN NOT NULL DEFAULT false,
  "maxConcurrency" INTEGER NOT NULL DEFAULT 2,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "QuotaLedger" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "workflowId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "deltaVideos" INTEGER NOT NULL DEFAULT 0,
  "balanceAfter" INTEGER NOT NULL DEFAULT 0,
  "reason" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuotaLedger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "AiChannel" (
  "id" TEXT NOT NULL,
  "capability" TEXT NOT NULL,
  "driver" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "baseUrl" TEXT NOT NULL,
  "apiKeyEncrypted" TEXT NOT NULL,
  "apiKeyMask" TEXT NOT NULL,
  "modelId" TEXT NOT NULL,
  "extraModels" JSONB NOT NULL DEFAULT '[]',
  "capabilitiesMeta" JSONB NOT NULL DEFAULT '{}',
  "extraHeaders" JSONB,
  "weight" INTEGER NOT NULL DEFAULT 100,
  "maxConcurrency" INTEGER NOT NULL DEFAULT 5,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "healthStatus" TEXT NOT NULL DEFAULT 'HEALTHY',
  "lastLatencyMs" INTEGER,
  "lastCheckedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiChannel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MenuGroup" (
  "id" TEXT NOT NULL,
  "dimension" TEXT NOT NULL,
  "usage" TEXT NOT NULL DEFAULT 'CREATE_MENU',
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "multiSelect" BOOLEAN NOT NULL DEFAULT false,
  "maxSelections" INTEGER NOT NULL DEFAULT 1,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "MenuGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MenuItem" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "dimension" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "subtitle" TEXT NOT NULL DEFAULT '',
  "icon" TEXT NOT NULL DEFAULT '',
  "badge" TEXT,
  "promptFragment" TEXT NOT NULL,
  "negativeFragment" TEXT NOT NULL DEFAULT '',
  "applicableTemplateSlugs" JSONB NOT NULL DEFAULT '[]',
  "recommendedParams" JSONB NOT NULL DEFAULT '{}',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "VideoTemplate" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "tagline" TEXT NOT NULL DEFAULT '',
  "coverTheme" TEXT NOT NULL DEFAULT 'vermilion',
  "styleGuideSummary" TEXT NOT NULL,
  "suggestedStructureMode" TEXT NOT NULL DEFAULT 'SINGLE_CLIP',
  "videoCostCount" INTEGER NOT NULL DEFAULT 1,
  "defaultBusinessNamePlaceholder" TEXT NOT NULL DEFAULT '',
  "defaultProductPlaceholder" TEXT NOT NULL DEFAULT '',
  "defaultHookPlaceholder" TEXT NOT NULL DEFAULT '',
  "fullSkillMd" TEXT NOT NULL,
  "shortRule" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VideoTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MediaAsset" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "publicUrl" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "roleTag" TEXT,
  "vlmTags" JSONB,
  "width" INTEGER,
  "height" INTEGER,
  "durationSec" DOUBLE PRECISION,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Workflow" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "templateId" TEXT,
  "parentWorkflowId" TEXT,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "structureMode" TEXT NOT NULL DEFAULT 'SINGLE_CLIP',
  "aspectRatio" TEXT NOT NULL DEFAULT '9:16',
  "clipDurationSec" INTEGER NOT NULL DEFAULT 5,
  "targetDurationSec" INTEGER NOT NULL DEFAULT 5,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "copyText" TEXT,
  "copyHook" TEXT,
  "businessName" TEXT,
  "productHighlights" TEXT,
  "promoHook" TEXT,
  "sourceAssetIds" JSONB NOT NULL DEFAULT '[]',
  "selectedMenuItemIds" JSONB NOT NULL DEFAULT '[]',
  "voiceProfileId" TEXT,
  "subtitleConfig" JSONB,
  "vlmTags" JSONB,
  "visualPlan" JSONB,
  "generatedImages" JSONB NOT NULL DEFAULT '[]',
  "trafficPack" JSONB,
  "shots" JSONB NOT NULL DEFAULT '[]',
  "finalVideoUrl" TEXT,
  "coverUrl" TEXT,
  "videoCostCount" INTEGER NOT NULL DEFAULT 0,
  "refundedCount" INTEGER NOT NULL DEFAULT 0,
  "unseen" BOOLEAN NOT NULL DEFAULT true,
  "starred" BOOLEAN NOT NULL DEFAULT false,
  "errorCode" TEXT,
  "errorMsg" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Workflow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "GenerationJob" (
  "id" TEXT NOT NULL,
  "workflowId" TEXT NOT NULL,
  "segmentIndex" INTEGER,
  "kind" TEXT NOT NULL,
  "channelId" TEXT,
  "modelUsed" TEXT,
  "promptFinal" TEXT,
  "displayPrompt" TEXT,
  "upstreamTaskId" TEXT,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "resultUrl" TEXT,
  "errorMsg" TEXT,
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GenerationJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "SiteBranding" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "initialized" BOOLEAN NOT NULL DEFAULT false,
  "siteName" TEXT NOT NULL DEFAULT '御三万象',
  "siteSubtitle" TEXT NOT NULL DEFAULT '多模态 AIGC 商业影像引擎',
  "logoUrl" TEXT,
  "defaultThemeMode" TEXT NOT NULL DEFAULT 'system',
  "defaultThemePalette" TEXT NOT NULL DEFAULT 'vermilion',
  "footerText" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SiteBranding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "UserVoiceProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sampleAssetId" TEXT NOT NULL,
  "channelId" TEXT,
  "driver" TEXT NOT NULL DEFAULT 'mock',
  "providerVoiceId" TEXT NOT NULL,
  "previewAudioUrl" TEXT,
  "sampleDurationSec" DOUBLE PRECISION,
  "status" TEXT NOT NULL DEFAULT 'READY',
  "errorMessage" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserVoiceProfile_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Workflow" ADD COLUMN IF NOT EXISTS "voiceProfileId" TEXT;
ALTER TABLE "Workflow" ADD COLUMN IF NOT EXISTS "subtitleConfig" JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
CREATE INDEX IF NOT EXISTS "User_status_idx" ON "User"("status");
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");
CREATE UNIQUE INDEX IF NOT EXISTS "QuotaLedger_idempotencyKey_key" ON "QuotaLedger"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "QuotaLedger_userId_createdAt_idx" ON "QuotaLedger"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "QuotaLedger_workflowId_idx" ON "QuotaLedger"("workflowId");
CREATE INDEX IF NOT EXISTS "AiChannel_capability_enabled_idx" ON "AiChannel"("capability", "enabled");
CREATE UNIQUE INDEX IF NOT EXISTS "MenuGroup_code_key" ON "MenuGroup"("code");
CREATE INDEX IF NOT EXISTS "MenuGroup_usage_dimension_sortOrder_idx" ON "MenuGroup"("usage", "dimension", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "MenuItem_code_key" ON "MenuItem"("code");
CREATE INDEX IF NOT EXISTS "MenuItem_groupId_sortOrder_idx" ON "MenuItem"("groupId", "sortOrder");
CREATE INDEX IF NOT EXISTS "MenuItem_dimension_enabled_idx" ON "MenuItem"("dimension", "enabled");
CREATE UNIQUE INDEX IF NOT EXISTS "VideoTemplate_slug_key" ON "VideoTemplate"("slug");
CREATE INDEX IF NOT EXISTS "VideoTemplate_category_enabled_sortOrder_idx" ON "VideoTemplate"("category", "enabled", "sortOrder");
CREATE UNIQUE INDEX IF NOT EXISTS "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");
CREATE INDEX IF NOT EXISTS "MediaAsset_userId_createdAt_idx" ON "MediaAsset"("userId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "Workflow_idempotencyKey_key" ON "Workflow"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "Workflow_userId_createdAt_idx" ON "Workflow"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "Workflow_userId_status_idx" ON "Workflow"("userId", "status");
CREATE INDEX IF NOT EXISTS "Workflow_parentWorkflowId_idx" ON "Workflow"("parentWorkflowId");
CREATE INDEX IF NOT EXISTS "GenerationJob_workflowId_segmentIndex_idx" ON "GenerationJob"("workflowId", "segmentIndex");
CREATE INDEX IF NOT EXISTS "GenerationJob_status_idx" ON "GenerationJob"("status");
CREATE INDEX IF NOT EXISTS "UserVoiceProfile_userId_createdAt_idx" ON "UserVoiceProfile"("userId", "createdAt");

DO $$ BEGIN ALTER TABLE "QuotaLedger" ADD CONSTRAINT "QuotaLedger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "MenuGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Workflow" ADD CONSTRAINT "Workflow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "Workflow" ADD CONSTRAINT "Workflow_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "VideoTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "Workflow"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "AiChannel"("id") ON DELETE SET NULL ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "UserVoiceProfile" ADD CONSTRAINT "UserVoiceProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
`;
