# 工程边界、业务规则、安全基线与商业发版规范（CONTRIBUTING）

本文档为「御三万象」多模态 AIGC 商业影像引擎（`v0.1.0` 起步）TypeScript Monorepo 的**唯一工程约束与治理真相源**。任何代码开发、重构、文档维护、部署或发版均须严格遵守以下八大强制约束，并由 `pnpm boundary:check`、`pnpm privacy-scan`、`pnpm boundary:test` 与 `.github/workflows/ci.yml` 自动硬拦截。

## 1. 严格四份根目录英文 Markdown 白名单

- 仓库内**只允许跟踪以下四份根目录 `.md` 文档**，职责严格划分、严禁重复堆砌规则：
  - `README.md`：项目简介、运行环境、目录用途表与安装/开发/测试/升级/发版命令入口。
  - `CONTRIBUTING.md`（本文件）：全部工程、代码、隐私、版本、发版、安全与验收约束的唯一真相源。
  - `ARCHITECTURE.md`：纯技术架构、单向分层、隔离端口、Prisma 表契约与容器架构参考。
  - `CHANGELOG.md`：遵循 Keep a Changelog 格式的版本变更日志。
- **严禁**新建 `docs/`、`_dev/` 或任何子目录 `.md` 文件（如 `deploy/README.md`）。
- 生产预编译部署包（`deploy.zip`）与 Web 静态根目录中**严禁出现任何 `.md` 文件**。
- `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`*.audit.md`、`*.plan.md` 永久写入 `.gitignore`，绝不纳入 Git 跟踪。

## 2. 代码洁癖、单向分层与反屎山铁律

- **单行顶部注释与正文零注释**：
  - `.ts` / `.tsx` / `.mjs` 文件第 1 行仅允许 1 行简洁职责注释 `// <说明>`（≤120 字符）；若第 1 行为标准文件指令（`'use client';`、`'use strict';`、`'use server';` 或 `#!/usr/bin/env ...`），则单行 `// ...` 注释置于第 2 行。严禁多行 `/* ... */` 块注释、正文行内注释、死代码注释及任何延迟占位标记（`TO`+`DO` / `FIX`+`ME` / `HA`+`CK` / `XX`+`X`）。
  - `.sh` 脚本第 1 行 shebang + 第 2 行单行 `# ...`（≤120 字符），第 3 行起禁止独立注释；`.css` 仅第 1 行单行 `/* ... */`；`apps/web/index.html` 严禁 HTML `<!-- ... -->` 注释。
- **零屎山与严格类型/体积上限**：
  - 严禁 `if (legacy)`、双轨兼容字段、旧原型引用、显式 `any`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`、`eslint-disable`。
  - 逻辑文件（`.ts` / `.mjs` / `.sh`）≤ 300 行，UI 组件（`.tsx`）≤ 250 行，`src/` 与 `scripts/` 单个函数 ≤ 50 行。
  - `tsconfig.base.json` 强制开启 `strict`、`noUnusedLocals`、`noUnusedParameters`、`noImplicitReturns`、`noFallthroughCasesInSwitch`、`sourceMap: false`。
- **严格单向分层、原子事务与单一事实来源**：
  - 分层单向流动：`routes / auth / zod` → `services / prisma tx` → `packages/shared & packages/ai-hub`；前端通过 `apps/web/src/lib/api-*.ts` 单一客户端访问 API，第三方模型厂商协议严格隔离在 `packages/ai-hub/src/drivers/`。
  - 所有跨表写操作与配额变动均在数据库事务内原子执行；版本号（`APP_VERSION`、`DB_SCHEMA_VERSION`）、Zod Schema、错误码、主题 Tokens 与编译器统一出自 `packages/shared`。

## 3. 核心业务闭环、合法状态机与角色边界

- **合法状态机与异步自愈**：
  - 创作任务遵循单向合法流转：`DRAFT → COPY_READY → VISUAL_READY → IMAGES_READY → QUEUED → PROCESSING → COMPLETED | FAILED | CANCELLED`，禁止非法状态回退。
  - 仅视频生成/重拍/裂变消耗视频次数（文案生成/润色与首帧定妆图不扣视频次数）；单条直出消耗 1 次，多段拼接按实际调用视频模型的分段数 N 扣除 N 次（批量/裂变按 段数 × 条数 原子预扣，单段局部微调/重拍固定 1 次）；扣费严格执行串行写锁事务状态机（`runSerializedDbWrite` + SQLite 事务）`Reserve（冻结 N 次）→ Commit（成功结算）/ Refund（失败、超时或取消原路退还）` 并绑定幂等键防并发超扣。
  - Worker 执行失败或上游超时必须自动触发退还冻结额度；删除作品或执行用户自清空必须联动清理对象存储文件，杜绝孤儿对象。
- **极简两类角色与端到端隔离**：
  - 全站仅 `ADMIN`（管理员）与 `USER`（普通商家用户），严禁公开注册、邀请码、卡密、在线充值、用户 BYOK 或 To B 多租户组织。
  - 普通用户享有完整一致的创作工作台与作品库（仅按视频生成次数管控），前端与接口均不得向普通用户暴露管理员备注、后台入口、全局渠道配置或死胡同按钮。
  - 管理员独占全局 5 类多模型渠道（识图/文案/图片/视频/音频）、用户开户与次数调控、内置模板与菜单库、网站名称与 Logo 及系统销毁控制台；服务端每个路由强制执行 RBAC 与用户归属权校验。

## 4. 零开发者隐私泄露

- **动态零字面量扫描与云端 CI 兼容**：
  - `scripts/privacy-scan.mjs` 严禁硬编码个人姓名、旧目录或宿主机字面量；运行时动态读取当前系统用户名、主机名与父级目录段，自动跳过与当前项目目录或 `GITHUB_REPOSITORY` 同名的父级段，在云端 CI（`CI=true` / `GITHUB_ACTIONS=true`）豁免临时云主机名，同时严格阻断本机隐私泄露。
  - 全量拦截原始反斜杠、多级转义反斜杠、正斜杠、URL 编码（`%5C` / `%2F` / `%3A`）绝对路径、非匿名邮箱、带标签个人手机号/微信号、各类密钥正则及 `.map` 文件。
- **产物脱敏与匿名提交**：
  - 生产编译强制关闭 `sourcemap`；打包阶段将编译产物中任何本地绝对路径多形态清洗为脱敏占位路径，并剔除非目标平台原生二进制（默认 `linux-x64`）。
  - Git 提交统一使用匿名 `noreply` 邮箱与中性作者名。

## 5. SemVer 递增、零配置启动与跨版本无损升级

- **严格 SemVer `X.Y.Z` 递增（`0.1.0` 起步）**：
  - 版本规则：修复递增 `patch`，兼容新增功能递增 `minor`（若涉及 Prisma 表结构变更须同步 `--bump-schema` 使 `DB_SCHEMA_VERSION + 1`），破坏性变更递增 `major`。
  - 统一使用 `pnpm version:bump <patch|minor|major|X.Y.Z> [--bump-schema] [--note "..."]` 同步更新根与全部 5 个 Workspace `package.json`、`packages/shared/src/version.ts`、`README.md` 与 `CHANGELOG.md`。
  - 发版脚本禁止命令行覆盖版本号，并强校验待发版本必须严格大于 Git 仓库已有最高 `v*` 标签，严禁版本倒退或覆盖既有标签。
- **零配置启动与无损跨版本升级**：
  - 程序与运行期 `data/` 物理隔离；缺省 `.env` 启动时直接运行统一生产后端（SQLite WAL 数据库 `data/yusan.db`、独立本地媒体目录 `data/media/` 或可选外部 S3/OSS/COS/R2、进程内真实 `@yusan/worker`、默认 `AI_HUB_MOCK_MODE=false`），同时生成 CSPRNG 高强度主密钥原子持久化至独立 `data/.secret`（`0600`），绝不将大媒体文件或密钥塞入数据库；全新空库首次访问首页自动进入一次性初始化向导，客户端 CSPRNG 生成高强度随机初始密码并支持一键复制或修改，启用后初始化接口自动关闭。
  - **服务端口、双栈 `localhost` 与永久锁定硬约束**：
    - **默认 `3000` 单端口生产服务与统一 `localhost` 入口**：生产启动（`pnpm start` / Docker `api` 单容器 / 1Panel / 宝塔）直接由单一进程在端口 `3000` 同时提供前端 SPA 静态资源与 `/api/*` 接口，所有日志与文档默认访问入口统一为 `http://localhost:3000`（不推荐 `127.0.0.1`）；全仓严禁任何遗留高位开发端口字面量残留。
    - **双栈监听（IPv4 + IPv6）**：默认 `HOST=0.0.0.0` 时监听 `::` 且设置 `ipv6Only: false`（若宿主机不支持 IPv6 则自动降级监听 `0.0.0.0`），确保 Windows/macOS/Linux 上 `http://localhost:<port>` 与 `http://127.0.0.1:<port>` 均直连无延迟。
    - **双回环冲突探测与 100 端口上限**：首次启动未显式指定 `PORT` 且不存在 `data/port.lock` 时，从 `3000` 起依次同时探测 `127.0.0.1`、`::1`（`exclusive: true`）与 `0.0.0.0`，任一接口被占用即自动顺延（连续尝试上限 `100` 个：`3000..3099`），**待服务实际绑定监听成功后**原子写入 `data/port.lock` 永久锁定。
    - **永久锁定禁止漂移**：存在 `data/port.lock` 且未显式传 `PORT` 时，后续所有重启与跨版本升级必须严格沿用锁定端口；若该锁定端口被外部程序占用，必须立即失败退出并给出清晰中文提示（要求释放端口或使用 `PORT=新端口` 临时覆盖），严禁静默漂移或改写 `data/port.lock`。
    - **显式 `PORT` 最高优先级**：显式传入 `PORT` 环境变量时严格尝试绑定该端口，被占即报错退出，不顺延且不读写 `data/port.lock`；`.env.example` 中保持 `# PORT=3000` 注释状态。开发态 `pnpm dev:zero` 在 Vite HMR 场景下仍以 `http://localhost:<port>` 为唯一入口并遵守同一套 `data/port.lock` 锁定与显式 `PORT` 优先级契约。
  - 启动增量升级与容器 `deploy/upgrade.sh` 升级前均强制通过 SQLite `VACUUM INTO` 执行一致性在线快照备份至 `data/backups/`（`chmod 600` 并校验非空），完整保留 `./data/` 目录与历史数据，严禁 `down -v`、`--volumes`、`migrate reset`、`--force-reset`、`--accept-data-loss` 或 `DROP DATABASE`。
  - 全站统一健康检查路径为 `GET /api/health`（返回 `version` 与 `dbSchemaVersion`），严禁保留遗留探针别名。

## 6. 私有仓库、`releases/v<version>/` 双包与 Release 隔离

- **私有仓库最小白名单**：`.gitignore` 强制拦截 `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`_dev/`、`docs/`、`runtime/`、`vendor/`、`venv/`、`target/`、`*.audit.md`、`*.plan.md`、`data/`、`*.db*`、`.secret*`、真实 `.env`、`node_modules/`、`dist/`、`releases/`、`*.zip`、`*.tar.gz`、`SHA256SUMS.txt`、`*.map`、`logs/`、`backups/` 与根目录 `/*.html`。
- **双包发版与严格权限隔离**：
  - `pnpm release` 在 `releases/v<version>/` 同步产出：不含 `data/`、`*.md`、`_dev/`、`tests/`、`*.map` 的预编译部署包 `yusan-ai-v<version>-deploy.zip`、本地归档开发源码包 `yusan-ai-v<version>-source.zip` 与标准 `SHA256SUMS.txt`。
  - 双暂存区均须通过 `privacy-scan.mjs --release` 硬门禁；`--publish` 强制校验 Git 工作区洁净、处于 `main` 分支且与 `origin/main` 及 tag 一致，仅上传英文原名 `deploy.zip` 与 `SHA256SUMS.txt` 至 GitHub Release（不加中文显示标签）。
  - 客户仅接收预编译部署包与校验文件，绝不开通源码权限；外部协作者绝不发放生产 `data/`、`.secret` 或真实 `.env`。

## 7. 上线级安全、广告法合规与 UI/UX 底线

- **安全基线**：
  - 公开接口（`/api/health`、`/api/v1/bootstrap`）采用白名单脱敏投影；前端内置 `public/robots.txt`（`Disallow: /`），HTML 与服务端/反代统一输出 `X-Robots-Tag: noindex, nofollow, noarchive`。
  - 密码采用 `scrypt` 哈希；登出、改密、管理员改密/停用原子递增服务端 `sessionVersion`，立即吊销全部历史会话。
  - 所有写接口（`POST`/`PUT`/`PATCH`/`DELETE`）强制执行同源 CSRF 校验（失败返回 `403 CSRF_ORIGIN_FORBIDDEN`）、显式 CORS 白名单与登录/初始化限流。
  - 渠道 `AES-256-GCM` 密文解密失败必须硬阻断写入，严禁静默清空覆盖；全站出站请求与媒体下载强制走 `safeFetch` SSRF 防护与流式响应体上限；文件上传强校验魔数并严禁 SVG/HTML；Nginx/Caddy/API 隐藏框架标识头并输出完整安全响应头，反代对 `^/(_dev|\.git|tests)` 与 `\.(md|sql|env|secret|bak|dump)$` 直接返回 `404`。
- **广告法合规与 UI/UX 底线**：
  - 用户可见源码与内置种子严禁广告法极限词、绝对化用语及永久承诺表述，由 `boundary:check` 自动拦截。
  - 完整支持浅色 / 深色 / 跟随系统三态主题与品牌色系，组件禁止硬编码 `#hex`，保证正文、悬停态与禁用态均满足高对比度；所有不可逆删除与清空必须二次确认；全部空列表与异常状态均提供清晰指引与可操作按钮，杜绝死胡同空白页。

## 8. 强制自动化验收门禁与交付核验

- `.github/workflows/ci.yml` 在每次 `push` / `pull_request` 自动拦截：四份根目录 `.md` 白名单校验、`prisma:generate`、`typecheck`、`lint`、`boundary:check`、`privacy-scan`、`test`、`boundary:test`、`build`、零 `.map` 校验、`bash -n deploy/*.sh` 与 `pnpm release:dry`；本地交付前可直接运行一键八门禁汇总命令 `pnpm check:audit`（`node scripts/check-audit.mjs`）。
- 每次里程碑交付必须核验四项实测结果：
  1. `git ls-files '*.md'` 仅含 4 份根目录白名单文档；
  2. `git status --short` 无遗留垃圾、产物或密钥；
  3. 全部单元测试与边界回归测试通过且明确计数；
  4. `typecheck` / `lint` / `build` 零错误且实机启动核验通过。
