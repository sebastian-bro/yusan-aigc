# 御三万象（v0.2.0）

> 必读文档：**[CONTRIBUTING.md](./CONTRIBUTING.md)**（唯一治理与安全约束源） · **[ARCHITECTURE.md](./ARCHITECTURE.md)**（系统架构与数据表契约） · **[CHANGELOG.md](./CHANGELOG.md)**（版本变更记录）

「御三万象」是面向商家的多模态 AIGC 商业影像引擎，采用 `pnpm workspace` + `Turborepo` 全栈 TypeScript Monorepo 架构，内置「AI 视频创作工作台（5 步分步向导）」与独立「口播剪辑（实拍上传 → 自动剪气口 → 第 6 类 `CODE_VIDEO` 模型生成代码/图解叠加 → 程序化 FFmpeg + ASS 渲染直出 MP4）」双创作中心，并配备管理员全局 6 类多模型渠道、视频与口播独立次数管控、预设提示词库、网站品牌配置与三档原子数据销毁。

## 运行环境要求

- **本地开发**：`Node.js >= 20.0.0`、`pnpm >= 10.0.0`（推荐安装本机 `FFmpeg` 用于真实视频合成与 ASS 字幕烧录）
- **生产部署**：`Docker >= 24` 与 `Docker Compose v2`（极简单容器 `api` 内置前端静态产物、`SQLite`、`FFmpeg` 与 Noto CJK 字体，单端口 `3000` 对外服务 + 可选 `caddy` HTTPS；默认使用独立 `data/media/` 本地磁盘，亦支持接入阿里云 OSS / 腾讯云 COS / Cloudflare R2）

## 目录与核心文件用途表

| 目录 / 文件 | 核心职责 |
| --- | --- |
| `apps/web` | React 19 + Vite + Tailwind CSS 前端工作台与管理后台（三态主题、防爬虫、生产禁 Sourcemap） |
| `apps/api` | Fastify + Prisma + SQLite（WAL）统一生产后端（`/api/health`、鉴权与会话吊销、CSRF、串行写锁账本、SSE、进程内 Worker 与本地/S3 媒体代理） |
| `apps/worker` | FFmpeg + 多模型异步视频编排引擎（单镜直出/多段拼接、智能断句 ASS 字幕、克隆配音、SSRF 防护媒体转存） |
| `packages/shared` | 前后端共享唯一真相源（`APP_VERSION`、`DB_SCHEMA_VERSION`、SQLite 串行写锁 `runSerializedDbWrite`、Zod 契约、错误码、主题 Tokens、编译器） |
| `packages/ai-hub` | 厂商协议隔离的多模型路由 SDK（10 种生产协议驱动、AES-256-GCM 密文、熔断降级、SSRF 防护与响应限流） |
| `deploy/` | 独立命名空间 `yusan_ai` 容器编排、Nginx/Caddy 安全反代、零配置安装、在线快照升级与发版入口 |
| `scripts/` | `dev-zero.mjs`、`start-prod.mjs`、`port-lock.mjs`、`ops-purge.mjs`、`check-audit.mjs`、`bump-version.mjs`、`boundary-check.mjs`、`privacy-scan.mjs` 与双包发版 `release.mjs` |
| `tests/` | 全仓边界、4-MD 白名单、动态隐私、版本递增、零配置与发版产物回归测试 |
| `.github/workflows/ci.yml` | GitHub Actions Push/PR 全量门禁流水线 |
| `README.md` / `CONTRIBUTING.md` / `ARCHITECTURE.md` / `CHANGELOG.md` | 仓库唯一允许跟踪的四份根目录文档 |

## 常用开发、运维与发版命令

### 1. 本地零配置开发、单端口生产启动与自动化测试

```bash
pnpm install
pnpm dev:zero
```

无需 `.env` 或 Docker，直接启动真实后端（SQLite WAL `data/yusan.db`、独立媒体目录 `data/media/`、独立密钥 `data/.secret`、备份目录 `data/backups/`、进程内 `@yusan/worker`，默认 `AI_HUB_MOCK_MODE=false`）与 Vite 热重载前端。默认访问入口为 **`http://localhost:3000`**（健康检查 `GET /api/health`）；若 `3000` 被占用将自动顺延空闲端口（最多连续尝试 `100` 个）并永久锁定写入 **`data/port.lock`**，后续重启与升级严格沿用且不漂移（显式传 `PORT=新端口` 拥有最高优先级，规则详见 [CONTRIBUTING.md](./CONTRIBUTING.md)）。生产单端口启动可执行 `pnpm build && pnpm start`（单一进程在 `http://localhost:3000` 同时提供前端 SPA 与 `/api/*`）。

```bash
pnpm check:audit
pnpm typecheck
pnpm lint
pnpm boundary:check
pnpm privacy-scan
pnpm test
pnpm boundary:test
pnpm build
```

`pnpm check:audit`（`node scripts/check-audit.mjs`，支持 `--skip-build`）一键串联执行 Git 白名单与禁止文件检查、边界门禁、隐私扫描、类型检查、Lint、全量单元/回归测试及生产无 `.map` 构建核验。

### 2. 版本号递增与双包发版

```bash
pnpm version:bump patch --note "修复与优化说明"
pnpm version:bump minor --bump-schema --note "新增功能与表结构变更"
pnpm release:dry
pnpm release
pnpm release --publish
```

`pnpm release`（或 `npm run release`）自动先执行 `prisma:generate` 及全量门禁，在 `releases/v<version>/` 同步产出生产预编译部署包 `yusan-ai-v<version>-deploy.zip`、本地归档开发源码包 `yusan-ai-v<version>-source.zip` 与校验清单 `SHA256SUMS.txt`；`--publish` 仅挂载标准英文原名的 `deploy.zip` 与 `SHA256SUMS.txt` 至 GitHub Release。

### 3. Linux 服务器零配置部署、无损升级与急救清理

```bash
bash deploy/install.sh
bash deploy/install.sh --yes
bash deploy/upgrade.sh
```

- 首次部署全新空库访问首页即自动进入一次性初始化向导，生成管理员账号与高强度随机密码；未写 `.env` 时主密钥自动持久化至独立 `data/.secret`。
- 跨版本升级通过 `bash deploy/upgrade.sh` 先执行 SQLite `VACUUM INTO` 一致性在线快照备份至 `data/backups/`，完整保留 `./data/` 目录（`yusan.db`、`media/`、`.secret`、`backups/`）并重建重启容器，随后探测 `/api/health`。
- 紧急数据销毁 CLI（需显式确认口令）：

```bash
pnpm ops:purge --mode=business --confirm=DESTROY_ALL
pnpm ops:purge --mode=factory --confirm=DESTROY_ALL
```

完整协作规范、安全基线与交付边界请查阅 **[CONTRIBUTING.md](./CONTRIBUTING.md)**。
