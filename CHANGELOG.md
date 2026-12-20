# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-20

### Added

- Standalone Talking-Head Smart Edit Studio (`/oral-edit`, 4-step guided wizard): upload recorded MP4/MOV/WebM videos (up to 200MB), automatic FFmpeg `silencedetect` silence/breath trimming, multimodal keyframe + Gemini mono MP3 ASR context, procedural `libass` vector syntax-highlighted code blocks, flowcharts, KPI cards, comparison lists, and quote callouts rendered directly to HD MP4 without video diffusion models, plus frame-accurate live preview and Remotion `.tsx` export.
- Dedicated 6th global AI model capability `CODE_VIDEO`（「AI 剪辑/代码」）with 7 latest official presets, admin-editable `OralEditPreset` system prompts (8 built-in commercial presets), and independent `ORAL_EDIT` user quota pool + per-preset `costCount` pricing (`DB_SCHEMA_VERSION = 3` with automatic `VACUUM INTO` pre-upgrade snapshot).
- Expanded multi-protocol AI Hub to 10 production drivers (`openai-compat` incl. video, `anthropic-compat`, `gemini-compat` incl. Nano Banana/Imagen/Veo, `dashscope-compat`, `jimeng-compat`, `kling-compat`, `minimax-compat`, `vidu-compat`, `muse2api`, `tts-compat` incl. Fish Audio) with 43 latest official vendor presets, SSRF-safe pre-save connectivity probe (`POST /api/v1/admin/channels/probe`), and live remote model list fetching (`POST /api/v1/admin/channels/models`) with searchable inline picker.

### Changed

- Redesigned full-site PC UI/UX into a left-right collapsible fixed sidebar layout (removing desktop top navbar and redundant PC admin horizontal tabs) with unified 40x40px collapsed icon rail, divider-straddling collapse toggle, and collapsed 5-step vertical capsule.
- Split the AI Video Creation Studio into 5 focused, URL-synced single-step wizard pages (`/studio`, `/studio/materials`, `/studio/copy`, `/studio/visual`, `/studio/render`) with explicit Prev/Next guidance and theme-adaptive scrollbars/sliders.

### Fixed

- Enforced exact per-segment multi-segment video quota billing, SSRF-safe multi-image URL import, per-segment first/last frame binding, unlocked keyframe generation, cross-origin redirect auth header stripping (`x-api-key`/`x-goog-api-key`), Veo same-origin download header propagation, atomic oral-edit render/cancel settlement, and 12 site-wide responsive alignment fixes.

## [0.1.1] - 2026-12-19

### Changed

- Pin SQLite connection_limit=1 and inline UNIQUE constraints for cross-platform Linux CI/production parity.

## [0.1.0] - 2026-12-19

### Added

- Full-stack TypeScript Monorepo (`apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `packages/ai-hub`, `deploy/`) with isolated namespaces (`yusan_ai`, `yusan_net`) and single-port `http://localhost:3000` dual-stack (`::` + `ipv6Only: false`) runtime featuring dual-loopback conflict probing, 100-attempt auto-shift, explicit `PORT` priority, and permanent `data/port.lock`.
- Copy-First one-stop multimodal AIGC commercial imaging studio for「御三万象」（多模态 AIGC 商业影像引擎）(`COPY_READY -> VISUAL_READY -> IMAGES_READY -> QUEUED -> PROCESSING -> COMPLETED`) supporting dynamic video model capability propagation, default `SINGLE_CLIP` direct output, optional `MULTI_SEGMENT` stitching, optional keyframe image generation, multi-box Canvas refinement, single-segment reroll, viral fission, and SSE real-time progress.
- Admin global 5-capability multi-model routing (`VLM`, `LLM`, `IMAGE`, `VIDEO`, `AUDIO`) with `AES-256-GCM` key encryption, circuit breaker failover, outbound SSRF + response-size guard (`safeFetch`), dynamic site name/logo branding, 32 built-in commercial & content templates across 10 categories with template-scoped menus, user video-count quota ledger, and 3-tier atomic data purge.
- Per-user AI Voice Cloning (`UserVoiceProfile`, `/api/v1/voices`, MP3/WAV upload & browser mic WAV recording with strict tenant isolation) and customizable smart-split ASS subtitles (`SubtitleConfig` height `MarginV`, font size, 3 commercial styles, live WYSIWYG preview, and Alpine `font-noto-cjk` CJK rendering; `DB_SCHEMA_VERSION = 2`).
- End-to-end production closure: Worker SQLite-serialized Prisma adapters (`createPrismaChannelLoader`, cancel-safe `createPrismaWorkflowStateStore`, idempotent `createPrismaQuotaCallback` via `runSerializedDbWrite`), same-origin HTTP 206 Range media proxy (`/api/v1/media/files/*`) & authenticated attachment downloads (`/api/v1/workflows/:id/download`), upload-time VLM tagging, LLM JSON visual-plan refinement, keyframe external URL persistence, BGM ducking & ending promo card controls, 1-click Publish Pack, copy-duration gauge, Studio draft auto-save + active job resume, and storage prefix cleanup on workflow deletion.
- Unified pure-SQLite single-port zero-config production runtime (`pnpm start`, `pnpm dev:zero`, & single-container Docker Compose `api` serving Web SPA + API + FFmpeg + Noto CJK + `sqlite3` on `:3000` + optional `caddy`): SQLite WAL database (`data/yusan.db`) with `runSerializedDbWrite` FIFO mutex, physically isolated large media (`data/media/` or optional external S3/OSS/COS/R2), persistent `data/.secret` key initialization, consistent online `VACUUM INTO` pre-upgrade snapshots (`data/backups/`), one-time CSPRNG Setup Wizard, unified `/api/health` (`version` + `dbSchemaVersion` + live `services`), Same-Origin CSRF guard, `sessionVersion` revocation, and security response headers.
- Automated governance & CI suite (`CONTRIBUTING.md`, `ARCHITECTURE.md`, `scripts/boundary-check.mjs`, `scripts/privacy-scan.mjs`, `scripts/bump-version.mjs`, `scripts/release.mjs`, `tests/boundary-privacy.test.ts`, `.github/workflows/ci.yml`).

### Changed

- Standardized health checks across API, Web, Docker Compose, Nginx, Caddy, and deploy scripts to `GET /api/health` with `X-Robots-Tag: noindex, nofollow, noarchive`.
- Enforced strict 4-root Markdown whitelist (`README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `ARCHITECTURE.md`) and versioned `releases/v<version>/` dual-zip packaging (`deploy.zip`, `source.zip`, `SHA256SUMS.txt`).

### Fixed

- Hard-blocked channel updates when stored `AES-256-GCM` ciphertext cannot be decrypted under the active master key.
- Added double-confirmation modals on all irreversible delete actions, high-contrast hover/disabled theme tokens, and actionable empty/error recovery views.
- Hardened security, quota atomicity, media/FFmpeg pipelines, and Studio state per independent audit: relative/LAN media data-URI resolution with public CDN passthrough, sandboxed media CSP & magic-byte XSS defense, serialized `runSerializedDbWrite` quota settlement/cancel/fission/refine guards, streaming Range 206 proxy, MiniMax `/v1` alignment, FFmpeg 2-level quote escaping & audio/subtitle sync, and Studio hydration/cache/SSE/clipboard fixes.

### Removed

- Removed legacy To B multi-tenant workspace, registration, invite code, voucher/redeem code, user BYOK, hardcoded `9:16` / `15s` template assumptions, SVG/HTML upload support, subdirectory Markdown files, the fake in-memory demo sandbox, and heavy PostgreSQL/PGlite/Redis/MinIO container dependencies.
