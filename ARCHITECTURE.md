# 系统架构与数据契约参考（ARCHITECTURE）

本文档记录「御三万象」多模态 AIGC 商业影像引擎（`v0.2.0`，`DB_SCHEMA_VERSION = 3`）的系统拓扑、工程分层、隔离命名空间、核心表结构与容器构建架构。研发治理与发版规范见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 1. 系统拓扑图

```text
+------------------+       HTTPS / HTTP        +------------------------------+
|  Browser / Web   | ------------------------> | Direct :3000 / Caddy / Nginx |
|  React 19 + Vite |                           | - Dual-Stack :: (ipv6Only=0) |
+------------------+                           | - Security Headers + 404     |
                                               +--------------+---------------+
                                                              |
                                                              v
                                               +-----------------------------+
                                               | @yusan/api (Fastify 5 :3000)|
                                               | - Static Web SPA + /api/*   |
                                               | - Auth + sessionVersion     |
                                               | - Same-Origin CSRF + Limit  |
                                               | - Quota Tx + SSE + Purge    |
                                               +------+------+-------+-------+
                                                      |      |       |
                                      +---------------+      |       +------------------+
                                      v                      v                          v
                           +--------------------+  +-------------------+     +-----------------------+
                           | SQLite (WAL Mode)  |  | Local Event Bus   |     | data/media/ Local Disk|
                           | data/yusan.db      |  | & Serialized      |     | (or Optional S3/OSS/  |
                           | (Prisma 6, 11 tbl) |  | In-Process Queue  |     |  COS/R2 via S3_*)     |
                           +--------------------+  +---------+---------+     +-----------+-----------+
                                                             |                           ^
                                                             v                           |
                                               +-----------------------------+           |
                                               | @yusan/worker (In-Process)  |-----------+
                                               | - Prisma Channel/Tx/State   |
                                               | - VLM/LLM/IMG/VID/AUD DAG   |
                                               | - FFmpeg + Noto CJK ASS     |
                                               | - @yusan/ai-hub (SSRF Guard)|
                                               +-----------------------------+
```

## 2. Monorepo 目录与单向分层

```text
.
├── apps/
│   ├── api/            # Fastify 5 统一生产后端、Prisma SQLite Schema/Seed、standalone/ 引擎与急救 CLI
│   ├── worker/         # 视频编排器、SQLite 串行 Prisma 适配器、FFmpeg 后处理与 SSRF 媒体转存
│   └── web/            # React 19 + Vite 6 + Tailwind v4 工作台与管理后台
├── packages/
│   ├── shared/         # 单一事实源：APP_VERSION、DB_SCHEMA_VERSION、port-lock、runSerializedDbWrite、Zod 契约、错误码、主题与编译器
│   └── ai-hub/         # 厂商协议隔离 SDK：10 种生产协议驱动、AES-256-GCM、熔断降级、safeFetch SSRF 防护
├── deploy/             # 单容器 Docker Compose（api + 可选 caddy）、Dockerfile、Nginx/Caddy 反代模板与安装/升级/发版脚本
├── scripts/            # dev-zero、port-lock、ops-purge、bump-version、boundary-check、privacy-scan、release
├── tests/              # 全仓边界、隐私、零配置与发版归档回归测试
└── .github/workflows/  # CI 自动门禁流水线
```

单向依赖方向：

- `apps/api`: `routes/`（参数 Zod 校验与鉴权中间件） → `services/`（领域规则与事务编排） → `repositories/`（Prisma 持久化） → `@yusan/shared` & `@yusan/ai-hub`。
- `apps/worker`: `prisma-adapters.ts`（`runSerializedDbWrite` 串行写事务、渠道解密与防取消覆盖写回） → `orchestrator/`（阶段调度） → `ffmpeg/` & `media-persister.ts` → `@yusan/shared` & `@yusan/ai-hub`。
- `apps/web`: `pages/` → `components/` → `stores/` & `lib/api-*.ts` → `@yusan/shared`。

## 3. 隔离命名空间与默认 3000 永久端口锁定

| 组件 / 资源 | 标识 / 默认值 | 说明 |
| --- | --- | --- |
| Docker 项目 / 网络 | `yusan_ai` / `yusan_net` | 独立 Bridge 网络，与宿主机其他容器零关联 |
| 独立数据目录 | `./data`（容器内 `/app/data`） | 物理分目录：`yusan.db`（SQLite WAL）、`media/`（大文件）、`.secret`（密钥）、`port.lock`（端口锁）、`backups/`（在线快照） |
| 持久化卷 | `yusan_caddy_data`、`yusan_caddy_config`（HTTPS 可选） | 业务数据全部挂载至 `./data:/app/data`，跨版本升级完整保留 |
| 默认端口与双栈锁定 | 单端口 `3000`（顺延上限 `100` 个：`3000..3099`） | 默认 `http://localhost:3000`，`::`（`ipv6Only: false`）双栈监听，首次绑定成功后永久锁定至 `data/port.lock`，显式 `PORT` 最高优先级 |
| 可选外部存储 | `S3_ENDPOINT` / `S3_BUCKET`（默认 `yusan-media`） | 缺省使用本地 `data/media/`，可无缝接入 OSS / COS / R2 |
| 健康检查与引导接口 | `GET /api/health`、`GET /api/v1/bootstrap` | 白名单脱敏投影，返回 `version`、`dbSchemaVersion` 与真实 `services` 状态 |

## 4. 数据库表结构契约（`DB_SCHEMA_VERSION = 3`）

定义于 `apps/api/prisma/schema.prisma`（SQLite WAL 模式 + `busy_timeout = 5000` + `foreign_keys = ON`，共 13 张业务表 + `_yusan_schema_meta` 版本元数据表）：

| 表名 | 核心字段与关系 | 职责 |
| --- | --- | --- |
| `User` | `id`, `username` (unique), `passwordHash`, `displayName`, `role`, `status`, `sessionVersion`, `videoQuotaRemaining/Frozen/Used/Unlimited`, `oralEditQuotaRemaining/Frozen/Used/Unlimited`, `maxConcurrency`, `expiresAt` | 管理员与普通用户账号、会话版本吊销与独立视频/口播剪辑双配额 |
| `QuotaLedger` | `id`, `userId`, `workflowId?`, `oralProjectId?`, `quotaKind` (`VIDEO`/`ORAL_EDIT`), `idempotencyKey` (unique), `action`, `deltaVideos`, `balanceAfter`, `reason` | 视频生成与口播剪辑双次数增减、冻结、结算与退还的幂等审计账本 |
| `AiChannel` | `id`, `capability`, `driver`, `name`, `baseUrl`, `apiKeyEncrypted`, `apiKeyMask`, `modelId`, `extraModels`, `capabilitiesMeta`, `weight`, `maxConcurrency`, `enabled`, `healthStatus`, `lastLatencyMs` | 管理员全局 6 类多模型渠道（含第 6 类 `CODE_VIDEO` AI 剪辑/代码）与动态能力元数据 |
| `MenuGroup` | `id`, `dimension`, `usage` (`CREATE_MENU`/`ANNOTATION_FIX`), `code` (unique), `title`, `multiSelect`, `maxSelections`, `sortOrder`, `enabled` | 菜单维度分组与创建/精修用途隔离 |
| `MenuItem` | `id`, `groupId`, `dimension`, `code` (unique), `label`, `promptFragment`, `negativeFragment`, `applicableTemplateSlugs`, `recommendedParams`, `sortOrder`, `enabled` | 模板作用域联动的点单芯片与画布快捷精修芯片 |
| `VideoTemplate` | `id`, `slug` (unique), `name`, `category`, `tagline`, `coverTheme`, `styleGuideSummary`, `suggestedStructureMode`, `videoCostCount`, `default*Placeholder`, `fullSkillMd`, `shortRule`, `enabled`, `sortOrder` | 无固定画幅/时长的创意风格模板库 |
| `MediaAsset` | `id`, `userId`, `kind`, `fileName`, `storageKey` (unique), `publicUrl`, `mimeType`, `sizeBytes`, `roleTag`, `vlmTags`, `width`, `height`, `durationSec` | 经魔数校验上传的实拍素材与 VLM 识图标签 |
| `Workflow` | `id`, `userId`, `templateId?`, `parentWorkflowId?`, `title`, `status`, `structureMode`, `aspectRatio`, `clipDurationSec`, `targetDurationSec`, `progress`, `copyText`, `copyHook`, `visualPlan`, `generatedImages`, `trafficPack`, `shots`, `finalVideoUrl`, `coverUrl`, `voiceProfileId?`, `subtitleConfig?`, `videoCostCount`, `refundedCount`, `unseen`, `starred`, `idempotencyKey` (unique) | Copy-First 到视觉方案、首帧图、声音/字幕参数、视频合成与微调的作品主表 |
| `UserVoiceProfile` | `id`, `userId` (FK Cascade), `name`, `sampleAssetId`, `channelId?`, `driver`, `providerVoiceId`, `previewAudioUrl?`, `sampleDurationSec?`, `status`, `errorMessage?` | 用户隔离的个人 AI 克隆音色资产（支持试听与一键选用/删除） |
| `GenerationJob` | `id`, `workflowId`, `segmentIndex?`, `kind`, `channelId?`, `modelUsed`, `promptFinal`, `displayPrompt`, `upstreamTaskId`, `progress`, `status`, `resultUrl`, `errorMsg`, `durationMs` | 细分到各能力与片段的异步执行子任务追踪 |
| `SiteBranding` | `id` (`"default"`), `initialized`, `siteName`, `siteSubtitle`, `logoUrl`, `defaultThemeMode`, `defaultThemePalette`, `footerText` | 单例站点初始化状态、品牌名称/Logo 与默认主题 |
| `OralEditPreset` | `id`, `slug` (unique), `name`, `category`, `tagline`, `visualStyle`, `layoutMode`, `systemPrompt`, `costCount`, `defaultCutSilence`, `defaultEnableSubtitle`, `enabled`, `sortOrder` | 管理员可维护的口播剪辑预设提示词与单独次数定价库 |
| `OralEditProject` | `id`, `userId`, `presetId?`, `sourceAssetId`, `sourceVideoUrl`, `title`, `status`, `progress`, `sourceDurationSec`, `trimmedDurationSec`, `keepSegments`, `keyframeUrls`, `transcriptSegments`, `visualStyle`, `layoutMode`, `enableSubtitle`, `editScript`, `finalVideoUrl`, `coverUrl`, `costCount`, `refundedCount` | 独立口播实拍上传、自动气口分析、多模态代码/图解脚本与程序化 ASS 渲染成片记录 |

## 5. 安全、媒体与容器运行时架构

- **纯 SQLite 轻量统一架构（文件与密钥物理隔离）**：全栈仅一套真实生产后端（默认 `AI_HUB_MOCK_MODE=false`），业务结构化数据存放在 `data/yusan.db`（开启 `WAL`、`busy_timeout=5000`、`foreign_keys=ON`），高并发写事务统一经 `@yusan/shared` 的 `runSerializedDbWrite` FIFO 互斥锁串行落盘；大媒体文件（上传素材、音色样本、生成图片/视频/封面）独立落盘 `data/media/`（或按需配置外置 S3/OSS/COS/R2），密钥独立存放在 `data/.secret`（`0600`），升级前通过 `VACUUM INTO` 自动输出一致性在线快照至 `data/backups/`，绝不将大文件或主密钥塞入数据库。
- **凭据与会话**：口令使用 Node 原生 `scrypt` 与常量时间比对；JWT（HS256）携带 `sv` 字段与服务端 `User.sessionVersion` 强校验；无 `.env` 时由 `secret-store.ts` 原子写入 `data/.secret`（`0600`）。
- **传输与出站隔离**：写接口执行 Same-Origin CSRF 钩子与显式 CORS 白名单；登录与初始化路由配置更严格限流；`@yusan/ai-hub` 的 `safeFetch` 覆盖所有模型驱动及媒体下载，阻断私有/回环/云元数据网段并强制流式响应体字节上限；上传严格魔数校验并禁止 SVG/HTML。
- **同源媒体流代理与附件下载**：默认本地 `data/media/` 存储（或未配置外部 `S3_PUBLIC_URL` 的私有 S3）统一输出同源相对路径 `/api/v1/media/files/<storageKey>`，由 `apps/api/src/routes/media.routes.ts` 严格校验路径白名单（禁止 `.meta.json` 与目录穿越）后通过流式读取支持 RFC 7233 `206 Partial Content` 拖动播放并附带 `Content-Security-Policy: default-src 'none'; sandbox`；`GET /api/v1/workflows/:id/download`（支持 `?type=cover`）执行鉴权与归属权校验后以 `Content-Disposition: attachment`（含 UTF-8 文件名）直接输出无水印成片 MP4 或高清封面图。
- **异步视频、克隆配音与 ASS 字幕管道**：上传实拍图自动尽力执行 VLM 识图打标；用户上传/录制 10~30 秒 MP3/WAV 人声后经 `aiHub.cloneVoice` 生成个人隔离音色（不扣视频次数）；AI 首帧图外部链接经 `safeFetch` 转存至自有存储；API 校验可用渠道并冻结次数后提交进程内 `InProcessQueueService`（透传 `voiceId`、`subtitleConfig`、`bgmUrl`、`endingCardText`）；Worker 适配器经 `prisma-adapters.ts` 与 `runSerializedDbWrite` 读取 SQLite 启用的多模型渠道、按 `CANCELLED` 保护写回进度并幂等结算/退还次数；合成阶段优先采用用户所选克隆音色、按画幅动态分行生成自定义高度（`MarginV`）与商业样式的 `.ass` 字幕，支持背景乐 BGM 闪避与片尾福利卡，最终落盘并经事件总线推送 SSE 实时进度。
- **单容器与反代构建**：`deploy/Dockerfile.api` 多阶段构建前端 SPA 与后端产物，以非 root `node` 用户在单一端口 `3000`（内置 `sqlite`、`ffmpeg`、`font-noto-cjk`、`fontconfig` 与 `tini`，挂载 `./data:/app/data`）直接提供完整 Web + API 服务；`deploy/Caddyfile` 与 `deploy/nginx.web.conf` 提供可选 HTTPS / 宝塔 / 1Panel 反代模板，均隐藏框架头、注入完整安全响应头及 `X-Robots-Tag: noindex, nofollow, noarchive`，并对敏感路径（`^/(_dev|\.git|tests)` 与 `\.(md|sql|env|secret|bak|dump)$`）直接返回 `404`。
