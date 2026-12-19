# 系统架构与数据契约参考（ARCHITECTURE）

本文档记录「御三万象」多模态 AIGC 商业影像引擎（`v0.1.0`，`DB_SCHEMA_VERSION = 2`）的系统拓扑、工程分层、隔离命名空间、核心表结构与容器构建架构。研发治理与发版规范见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 1. 系统拓扑图

```text
+------------------+       HTTPS / HTTP        +------------------------------+
|  Browser / Web   | ------------------------> | Caddy / Nginx Reverse Proxy  |
|  React 19 + Vite |                           | - Security Headers + 404     |
+------------------+                           | - /api/ (SSE buffering off)  |
                                               +--------------+---------------+
                                                              |
                                      +-----------------------+-----------------------+
                                      |                                               |
                                      v                                               v
                       +-----------------------------+                 +-----------------------------+
                       |   @yusan/api (Fastify 5)    |                 |   @yusan/web (Static SPA)   |
                       | - Auth + sessionVersion     |                 | - Semantic Theme Tokens     |
                       | - Same-Origin CSRF + Limit  |                 | - Studio / Works / Admin    |
                       | - Quota Tx + SSE + Purge    |                 +-----------------------------+
                       +------+------+-------+-------+
                              |      |       |
              +---------------+      |       +------------------+
              v                      v                          v
   +--------------------+  +-------------------+     +-----------------------+
   | PostgreSQL 16      |  | Redis 7 + BullMQ  |     | MinIO / S3 / OSS / R2 |
   | (or Embedded PGlite|  | (or Local Event   |     | (or Local Disk media/ |
   |  data/pgdata,11tbl)|  |  + In-Process Wkr)|     |  Bucket: yusan-media) |
   +--------------------+  +---------+---------+     +-----------+-----------+
                                     |                           ^
                                     v                           |
                       +-----------------------------+           |
                       | @yusan/worker (BullMQ + TS) |-----------+
                       | - Prisma Channel/Tx/State   |
                       | - VLM/LLM/IMG/VID/AUD DAG   |
                       | - FFmpeg Post-Production    |
                       | - @yusan/ai-hub (SSRF Guard)|
                       +-----------------------------+
```

## 2. Monorepo 目录与单向分层

```text
.
├── apps/
│   ├── api/            # Fastify 5 统一生产后端、Prisma Schema/Seed、嵌入式运行时（runtime/）与急救 CLI
│   ├── worker/         # BullMQ Worker、FFmpeg 后处理、SSRF 媒体转存与多模型编排
│   └── web/            # React 19 + Vite 6 + Tailwind v4 工作台与管理后台
├── packages/
│   ├── shared/         # 单一事实源：APP_VERSION、DB_SCHEMA_VERSION、Zod 契约、错误码、主题与编译器
│   └── ai-hub/         # 厂商隔离 SDK：5 类驱动、AES-256-GCM、熔断降级、safeFetch SSRF 防护
├── deploy/             # Docker Compose、三阶段 Dockerfile、Nginx/Caddy 与安装/升级/发版脚本
├── scripts/            # dev-zero、bump-version、boundary-check、privacy-scan、release
├── tests/              # 全仓边界、隐私、零配置与发版归档回归测试
└── .github/workflows/  # CI 自动门禁流水线
```

单向依赖方向：

- `apps/api`: `routes/`（参数 Zod 校验与鉴权中间件） → `services/`（领域规则与事务编排） → `repositories/`（Prisma 持久化） → `@yusan/shared` & `@yusan/ai-hub`。
- `apps/worker`: `runtime.ts`（BullMQ 消费与 Prisma 适配器注入） → `prisma-adapters.ts`（渠道解密、防取消覆盖状态写回与幂等结算/退还事务） → `orchestrator/`（阶段调度） → `ffmpeg/` & `media-persister.ts` → `@yusan/shared` & `@yusan/ai-hub`。
- `apps/web`: `pages/` → `components/` → `stores/` & `lib/api-*.ts` → `@yusan/shared`。

## 3. 隔离命名空间与默认高位端口

| 组件 / 资源 | 标识 / 默认值 | 说明 |
| --- | --- | --- |
| Docker 项目 / 网络 | `yusan_ai` / `yusan_net` | 独立 Bridge 网络，与宿主机其他容器零关联 |
| Docker 持久化卷 | `yusan_pg_data`、`yusan_redis_data`、`yusan_minio_data`、`yusan_caddy_*` | 跨版本升级完整保留 |
| 独立数据目录 | `./data`（容器内 `/app/data`） | 存放 `.secret` 主密钥、单机嵌入式 `pgdata/`、本地媒体 `media/` 与 `backups/` 快照 |
| 高位端口段 | Web `13100` / API `13101` / PG `15432` / Redis `16379` / MinIO `19000` & `19001` | 避免与宿主机常规端口冲突 |
| Redis / 队列 / 桶 | `yusan:` / `yusan:bull`（队列 `yusan-workflows`） / `yusan-media` | 命名空间完全隔离 |
| 健康检查与引导接口 | `GET /api/health`、`GET /api/v1/bootstrap` | 白名单脱敏投影，返回 `version` 与 `dbSchemaVersion` |

## 4. 数据库表结构契约（`DB_SCHEMA_VERSION = 2`）

定义于 `apps/api/prisma/schema.prisma`（PostgreSQL 16，2 个枚举 `UserRole` / `UserStatus`，共 11 张表）：

| 表名 | 核心字段与关系 | 职责 |
| --- | --- | --- |
| `User` | `id`, `username` (unique), `passwordHash`, `displayName`, `role`, `status`, `sessionVersion`, `videoQuotaRemaining/Frozen/Used/Unlimited`, `maxConcurrency`, `expiresAt` | 管理员与普通用户账号、会话版本吊销与单一视频次数配额 |
| `QuotaLedger` | `id`, `userId`, `workflowId?`, `idempotencyKey` (unique), `action`, `deltaVideos`, `balanceAfter`, `reason` | 视频次数增减、冻结、结算与退还的幂等审计账本 |
| `AiChannel` | `id`, `capability`, `driver`, `name`, `baseUrl`, `apiKeyEncrypted`, `apiKeyMask`, `modelId`, `extraModels`, `capabilitiesMeta`, `weight`, `maxConcurrency`, `enabled`, `healthStatus`, `lastLatencyMs` | 管理员全局 5 类多模型渠道与动态能力元数据 |
| `MenuGroup` | `id`, `dimension`, `usage` (`CREATE_MENU`/`ANNOTATION_FIX`), `code` (unique), `title`, `multiSelect`, `maxSelections`, `sortOrder`, `enabled` | 菜单维度分组与创建/精修用途隔离 |
| `MenuItem` | `id`, `groupId`, `dimension`, `code` (unique), `label`, `promptFragment`, `negativeFragment`, `applicableTemplateSlugs`, `recommendedParams`, `sortOrder`, `enabled` | 模板作用域联动的点单芯片与画布快捷精修芯片 |
| `VideoTemplate` | `id`, `slug` (unique), `name`, `category`, `tagline`, `coverTheme`, `styleGuideSummary`, `suggestedStructureMode`, `videoCostCount`, `default*Placeholder`, `fullSkillMd`, `shortRule`, `enabled`, `sortOrder` | 无固定画幅/时长的创意风格模板库 |
| `MediaAsset` | `id`, `userId`, `kind`, `fileName`, `storageKey` (unique), `publicUrl`, `mimeType`, `sizeBytes`, `roleTag`, `vlmTags`, `width`, `height`, `durationSec` | 经魔数校验上传的实拍素材与 VLM 识图标签 |
| `Workflow` | `id`, `userId`, `templateId?`, `parentWorkflowId?`, `title`, `status`, `structureMode`, `aspectRatio`, `clipDurationSec`, `targetDurationSec`, `progress`, `copyText`, `copyHook`, `visualPlan`, `generatedImages`, `trafficPack`, `shots`, `finalVideoUrl`, `coverUrl`, `voiceProfileId?`, `subtitleConfig?`, `videoCostCount`, `refundedCount`, `unseen`, `starred`, `idempotencyKey` (unique) | Copy-First 到视觉方案、首帧图、声音/字幕参数、视频合成与微调的作品主表 |
| `UserVoiceProfile` | `id`, `userId` (FK Cascade), `name`, `sampleAssetId`, `channelId?`, `driver`, `providerVoiceId`, `previewAudioUrl?`, `sampleDurationSec?`, `status`, `errorMessage?` | 用户隔离的个人 AI 克隆音色资产（支持试听与一键选用/删除） |
| `GenerationJob` | `id`, `workflowId`, `segmentIndex?`, `kind`, `channelId?`, `modelUsed`, `promptFinal`, `displayPrompt`, `upstreamTaskId`, `progress`, `status`, `resultUrl`, `errorMsg`, `durationMs` | 细分到各能力与片段的异步执行子任务追踪 |
| `SiteBranding` | `id` (`"default"`), `initialized`, `siteName`, `siteSubtitle`, `logoUrl`, `defaultThemeMode`, `defaultThemePalette`, `footerText` | 单例站点初始化状态、品牌名称/Logo 与默认主题 |

## 5. 安全、媒体与容器运行时架构

- **单机零配置 vs 集群生产双模合一**：全栈仅一套真实生产后端（无演示假沙箱），默认 `AI_HUB_MOCK_MODE=false`。未配置外部 `DATABASE_URL` / `REDIS_URL` / `S3_ENDPOINT` 时，`apps/api/src/standalone/` 自动拉起嵌入式 PostgreSQL（PGlite 落盘 `data/pgdata/`，升级前自动 `CHECKPOINT` 备份至 `data/backups/`）、本地事件总线（`LocalEventRedisStore`）、本地磁盘存储（`data/media/`，支持 HTTP 206 Range）与进程内真实 `@yusan/worker`（`InProcessQueueService`）；配置了外置 `DATABASE_URL` / `REDIS_URL` / `S3_ENDPOINT`（如 Docker Compose）时无缝切换 PostgreSQL 16 + Redis/BullMQ + MinIO/S3 + 独立 `yusan_worker` 容器集群。
- **凭据与会话**：口令使用 Node 原生 `scrypt` 与常量时间比对；JWT（HS256）携带 `sv` 字段与服务端 `User.sessionVersion` 强校验；无 `.env` 时由 `secret-store.ts` 原子写入 `data/.secret`（`0600`）供 API 与 Worker 共享。
- **传输与出站隔离**：写接口执行 Same-Origin CSRF 钩子与显式 CORS 白名单；登录与初始化路由配置更严格限流；`@yusan/ai-hub` 的 `safeFetch` 覆盖所有模型驱动及 Worker 媒体下载，阻断私有/回环/云元数据网段并强制流式响应体字节上限；上传严格魔数校验并禁止 SVG/HTML。
- **同源媒体流代理与附件下载**：默认单机 MinIO 部署下（未配置外部 `S3_PUBLIC_URL`），API 与 Worker 统一输出同源相对路径 `/api/v1/media/files/<storageKey>`，由 `apps/api/src/routes/media.routes.ts` 严格校验路径白名单后支持 RFC 7233 `206 Partial Content` 字节范围拖动播放；`GET /api/v1/workflows/:id/download`（支持 `?type=cover`）执行鉴权与归属权校验后以 `Content-Disposition: attachment`（含 UTF-8 文件名）直接输出无水印成片 MP4 或高清封面图。
- **异步视频、克隆配音与 ASS 字幕管道**：上传实拍图自动尽力执行 VLM 识图打标；用户上传/录制 10~30 秒 MP3/WAV 人声后经 `aiHub.cloneVoice` 生成个人隔离音色（不扣视频次数）；AI 首帧图外部链接经 `safeFetch` 转存至自有存储；API 冻结次数并向 BullMQ `yusan-workflows` 入队（透传 `voiceId`、`subtitleConfig`、`bgmUrl`、`endingCardText`）；Worker 经 `prisma-adapters.ts` 直接读取 PostgreSQL 启用的多模型渠道、按 `CANCELLED` 保护写回作品进度并在事务内幂等结算/退还次数；合成阶段优先采用用户所选克隆音色、按画幅动态分行生成自定义高度（`MarginV`）与商业样式的 `.ass` 字幕，支持背景乐 BGM 闪避与片尾福利卡，最终转存至自有对象存储并通过 Redis Pub/Sub `yusan:wf:<id>` 推送 SSE 实时进度。
- **容器与反代构建**：`deploy/Dockerfile.api` 与 `deploy/Dockerfile.worker`（内置 `ffmpeg`、`font-noto-cjk`、`fontconfig` 与 `tini`）以非 root `node` 用户运行并挂载 `/app/data`；`deploy/Dockerfile.web` 使用多阶段 Vite 构建（强制禁用 Sourcemap）配合 `nginxinc/nginx-unprivileged`；Nginx 与 Caddy 均隐藏框架头、注入完整安全响应头及 `X-Robots-Tag: noindex, nofollow, noarchive`，并对敏感路径（`^/(_dev|\.git|tests)` 与 `\.(md|sql|env|secret|bak|dump)$`）直接返回 `404`。
