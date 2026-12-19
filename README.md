# 御三万象（v0.1.0）

> 必读文档：**[CONTRIBUTING.md](./CONTRIBUTING.md)**（唯一治理与安全约束源） · **[ARCHITECTURE.md](./ARCHITECTURE.md)**（系统架构与数据表契约） · **[CHANGELOG.md](./CHANGELOG.md)**（版本变更记录）

「御三万象」是面向商家的多模态 AIGC 商业影像引擎，采用 `pnpm workspace` + `Turborepo` 全栈 TypeScript Monorepo 架构，贯通「选风格模板 → 写/生成核心文案 → 动态模型规格与画面润色 → 可选首帧定妆图 → 视频音频合成与拉框微调」一站式工作流，并内置管理员全局 5 类多模型渠道、用户视频次数管控、网站品牌配置与三档原子数据销毁。

## 运行环境要求

- **本地开发**：`Node.js >= 20.0.0`、`pnpm >= 10.0.0`（推荐安装本机 `FFmpeg` 用于真实视频合成与 ASS 字幕烧录）
- **生产部署**：`Docker >= 24` 与 `Docker Compose v2`（单机轻量编排：`api` 容器内置 `SQLite`、`FFmpeg` 与 Noto CJK 字体 + 非 root `web` Nginx + 可选 `caddy` HTTPS；默认使用独立 `data/media/` 本地磁盘，亦支持接入阿里云 OSS / 腾讯云 COS / Cloudflare R2）

## 目录与核心文件用途表

| 目录 / 文件 | 核心职责 |
| --- | --- |
| `apps/web` | React 19 + Vite + Tailwind CSS 前端工作台与管理后台（三态主题、防爬虫、生产禁 Sourcemap） |
| `apps/api` | Fastify + Prisma + SQLite（WAL）统一生产后端（`/api/health`、鉴权与会话吊销、CSRF、串行写锁账本、SSE、进程内 Worker 与本地/S3 媒体代理） |
| `apps/worker` | FFmpeg + 多模型异步视频编排引擎（单镜直出/多段拼接、智能断句 ASS 字幕、克隆配音、SSRF 防护媒体转存） |
| `packages/shared` | 前后端共享唯一真相源（`APP_VERSION`、`DB_SCHEMA_VERSION`、SQLite 串行写锁 `runSerializedDbWrite`、Zod 契约、错误码、主题 Tokens、编译器） |
| `packages/ai-hub` | 厂商协议隔离的多模型路由 SDK（5 类驱动、AES-256-GCM 密文、熔断降级、SSRF 防护与响应限流） |
| `deploy/` | 独立命名空间 `yusan_ai` 容器编排、Nginx/Caddy 安全反代、零配置安装、在线快照升级与发版入口 |
| `scripts/` | `dev-zero.mjs`、`port-lock.mjs`、`ops-purge.mjs`、`bump-version.mjs`、`boundary-check.mjs`、`privacy-scan.mjs` 与双包发版 `release.mjs` |
| `tests/` | 全仓边界、4-MD 白名单、动态隐私、版本递增、零配置与发版产物回归测试 |
| `.github/workflows/ci.yml` | GitHub Actions Push/PR 全量门禁流水线 |
| `README.md` / `CONTRIBUTING.md` / `ARCHITECTURE.md` / `CHANGELOG.md` | 仓库唯一允许跟踪的四份根目录文档 |

## 常用开发、运维与发版命令

### 1. 本地零配置开发与自动化测试

```bash
pnpm install
pnpm dev:zero
```

无需 `.env` 或 Docker，直接启动 100% 真实生产后端（SQLite WAL 数据库 `data/yusan.db`、独立本地大文件目录 `data/media/`、独立密钥文件 `data/.secret`、在线备份目录 `data/backups/` 与进程内 `@yusan/worker`，默认 `AI_HUB_MOCK_MODE=false`，首次访问自动进入一次性管理员初始化向导）。默认访问入口为 **`http://localhost:3000`**（前端 `3000` / 后端 `3001`，健康检查 `GET /api/health`）；首次启动若 `3000` 或 `3001` 被本机其他服务占用将自动探测顺延空闲端口，并永久锁定写入 **`data/ports.json`**，后续每次重启与跨版本升级均严格沿用该锁定端口（若锁定端口被外部占用将明确报错提示，绝不漂移）；如需外部对象存储，可选配置 `S3_ENDPOINT` 接入 OSS / COS / R2。

```bash
pnpm typecheck
pnpm lint
pnpm boundary:check
pnpm privacy-scan
pnpm test
pnpm boundary:test
pnpm build
```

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
