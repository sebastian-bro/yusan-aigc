# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-19

### Added

- Full-stack TypeScript Monorepo (`apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `packages/ai-hub`, `deploy/`) with isolated namespaces (`yusan_ai`, `yusan_net`, `yusan:*`) and non-conflict high ports (`13100`, `13101`, `15432`, `16379`, `19000`, `19001`).
- Copy-First one-stop multimodal AIGC commercial imaging studio for「御三万象」（多模态 AIGC 商业影像引擎）(`COPY_READY -> VISUAL_READY -> IMAGES_READY -> QUEUED -> PROCESSING -> COMPLETED`) supporting dynamic video model capability propagation, default `SINGLE_CLIP` direct output, optional `MULTI_SEGMENT` stitching, optional keyframe image generation, multi-box Canvas refinement, single-segment reroll, viral fission, and SSE real-time progress.
- Admin global 5-capability multi-model routing (`VLM`, `LLM`, `IMAGE`, `VIDEO`, `AUDIO`) with `AES-256-GCM` key encryption, circuit breaker failover, outbound SSRF + response-size guard (`safeFetch`), dynamic site name/logo branding, 32 built-in commercial & content templates across 10 categories with template-scoped menus, user video-count quota ledger, and 3-tier atomic data purge.
- Per-user AI Voice Cloning (`UserVoiceProfile`, `/api/v1/voices`, MP3/WAV upload & browser mic WAV recording with strict tenant isolation) and customizable smart-split ASS subtitles (`SubtitleConfig` height `MarginV`, font size, 3 commercial styles, live WYSIWYG preview, and Alpine `font-noto-cjk` CJK rendering; `DB_SCHEMA_VERSION = 2`).
- End-to-end production closure: Worker real PostgreSQL Prisma adapters (`createPrismaChannelLoader`, cancel-safe `createPrismaWorkflowStateStore`, idempotent `createPrismaQuotaCallback`), same-origin HTTP 206 Range media proxy (`/api/v1/media/files/*`) & authenticated attachment downloads (`/api/v1/workflows/:id/download`), upload-time VLM tagging, LLM JSON visual-plan refinement, keyframe external URL persistence, BGM ducking & ending promo card controls, 1-click Publish Pack, copy-duration gauge, Studio draft auto-save + active job resume, and storage prefix cleanup on workflow deletion.
- Unified real production runtime (`pnpm dev:zero` & Docker Compose) supporting zero-config standalone mode (embedded PGlite PostgreSQL `data/pgdata/`, local disk storage `data/media/`, local event bus, in-process `@yusan/worker` + real FFmpeg, `AI_HUB_MOCK_MODE=false` default, automatic pre-upgrade `data/backups/` snapshots) and clustered mode (external PostgreSQL 16 + Redis/BullMQ + MinIO/S3 + dedicated Worker), alongside persistent `data/.secret` initialization, one-time CSPRNG Setup Wizard, unified `/api/health` (`version` + `dbSchemaVersion`), Same-Origin CSRF guard, `sessionVersion` revocation, and security response headers.
- Automated governance & CI suite (`CONTRIBUTING.md`, `ARCHITECTURE.md`, `scripts/boundary-check.mjs`, `scripts/privacy-scan.mjs`, `scripts/bump-version.mjs`, `scripts/release.mjs`, `tests/boundary-privacy.test.ts`, `.github/workflows/ci.yml`).

### Changed

- Standardized health checks across API, Web, Docker Compose, Nginx, Caddy, and deploy scripts to `GET /api/health` with `X-Robots-Tag: noindex, nofollow, noarchive`.
- Enforced strict 4-root Markdown whitelist (`README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `ARCHITECTURE.md`) and versioned `releases/v<version>/` dual-zip packaging (`deploy.zip`, `source.zip`, `SHA256SUMS.txt`).

### Fixed

- Hard-blocked channel updates when stored `AES-256-GCM` ciphertext cannot be decrypted under the active master key.
- Added double-confirmation modals on all irreversible delete actions, high-contrast hover/disabled theme tokens, and actionable empty/error recovery views.
- Hardened security, quota atomicity, media/FFmpeg pipelines, and Studio state per independent audit: relative/LAN media data-URI resolution with public CDN passthrough, sandboxed media CSP & magic-byte XSS defense, transactional `FOR UPDATE` quota settlement/cancel/fission/refine guards, streaming Range 206 proxy, MiniMax `/v1` alignment, FFmpeg 2-level quote escaping & audio/subtitle sync, and Studio hydration/cache/SSE/clipboard fixes.

### Removed

- Removed legacy To B multi-tenant workspace, registration, invite code, voucher/redeem code, user BYOK, hardcoded `9:16` / `15s` template assumptions, SVG/HTML upload support, subdirectory Markdown files, and the fake in-memory demo sandbox (`apps/api/src/sandbox/`).
