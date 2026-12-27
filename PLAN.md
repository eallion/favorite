# favorite 重构实施计划

状态：仅计划，不实施。本文档不包含任何真实密钥或备份数据中的敏感配置。

## 1. 目标与范围

将 `favorite` 从 EdgeOne Pages 旧版 Edge Functions + KV 架构重构为 EdgeOne Makers 的 **Cloud Functions + PostgreSQL + Blob** 架构，面向**中国大陆主要用户**，同时遵循**不从 0 发明、优先使用成熟库**的原则。

核心目标：

- **首屏公共数据与认证态分离**：
  - 使用 `GET /api/catalog` 返回 `links`、`categories`、公开 `settings` 与 `meta`（包含 `setupRequired`、版本/更新时间），支持 `ETag/304`。
  - 公共数据接口尝试使用 `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`；**是否被 EdgeOne CDN 实际缓存必须在部署前用真实请求验证**。未验证时不得把首屏性能建立在 CDN 缓存函数响应的假设上，降级使用浏览器 React Query 缓存 + ETag/304 + 可选 Blob 快照。
  - 使用轻量 `GET /api/auth/me` 返回 `{ setupRequired, authenticated, user }`，`Cache-Control: private, no-store`。
  - 登录后设置非 HttpOnly 的无敏感信息标记 Cookie `favorite_has_session=1`，仅作为“是否值得请求 `/api/auth/me`”的前端优化；**无标记但 `catalog.meta.setupRequired=true` 时仍必须请求 `/api/auth/me`**，避免首次初始化入口不可见。登录失效、退出和 401 响应必须同时清除/过期 `favorite_session` 与 `favorite_has_session`。
- **大陆就近低延迟部署**：主要用户在中国大陆；PostgreSQL 首选广州（`ap-guangzhou`），Cloud Functions 在免费版使用默认广州地域；535 个历史图标静态化到 `public/icons/`，直走 EdgeOne 国内 CDN。
- **所有结构化数据迁移到 Makers PostgreSQL**；DDL 迁移与一次性种子导入严格分离，避免重部署让已删除数据复活。
- **图标与上传文件统一使用 Makers Blob**；支持 `createUploadUrl` 浏览器直传（必须实测 CORS/连通性），同时保留云函数上传作为简单、可靠的主/兜底路径。
- **Favicon 抓取去 Google 优先**：静态 `/icons/*` → Blob 缓存 → 目标站直连解析 `<link rel="icon">` / `/favicon.ico` → 可配置国内/自定义源 → 海外源兜底；考虑大陆出网限制。
- **完整账号系统**：多账号 RBAC、TOTP 2FA、一次性恢复码、Passkey，使用 `hono`、`zod`、`jose`、`otpauth`、`@simplewebauthn/*`、`node:crypto` 与成熟前端库；完全移除 Cloudflare Access。
- **不使用 KV**：KV 仅支持 Edge Functions 且为最终一致性，不支持 Cloud Functions 运行时；本项目认证、会话、账号、配置和链接数据全部使用强一致 PostgreSQL。
- **保持现有 UI 风格、布局、交互结构和图标类型选项**；新增界面沿用现有 Tailwind 设计语言。
- **部署继续使用 Makers Web 控制台**，保留现有部署配置与 Git 配置，不修改 `.git/config`、remote、pushurl，由 GitHub 推送触发部署。

本次重构包含的完整能力：

- 服务端优先写入与一致的登录失效处理，`@tanstack/react-query` 接管缓存、去重、乐观更新与失败回滚。
- 全站自定义确认弹窗，基于 `@radix-ui/react-alert-dialog`，替代浏览器原生 `confirm`/`alert`。
- AI 配置测试，使用 `openai` SDK 对接 OpenAI 兼容端点，移除 `@google/genai`。
- 可开关的死链检测，区分 `healthy` / `unreachable` / `blocked` / `dead`。
- 图标缓存到 Blob：单条链接缓存、批量/一键全量缓存、`createUploadUrl` 直传与函数上传兜底。
- 图标缓存避免盲目自动全量，控制 Cloud Functions 调用次数、数据传输和 Blob 传输额度。
- 账号管理与安全中心、TOTP 2FA、恢复码、Passkey、角色权限。
- 静态图标、Blob 图标、CDN 缓存（经实测）与 React Query 本地持久化缓存。

不包含的范围：

- 不修改现有部署配置、`.git/config`、remote、pushurl。
- 不执行 `git push`、`git rebase`、`git reset`。
- 不接入 Makers KV。
- 不将天气 API、Memos API 等服务端代理化；浏览器直连配置中的密钥边界明确标注。
- 不改变现有页面的视觉设计体系；新增功能使用相同的 Tailwind 风格、圆角、暗色模式和弹窗样式。

## 2. 已确认约束与关键决策

### 2.1 区域、平台与运行时

- **中国大陆**：
  - PostgreSQL 首选 `ap-guangzhou`（创建后不可修改）。
  - Cloud Functions 免费版默认广州且不支持切换地域；专业版/商业版才考虑显式配置。官方文档对 `edgeone.json` 地域字段存在 `mainlandRegions` 顶层与 `cloudFunctions.*` 两种写法，必须按当前控制台/CLI schema 验证，不能盲写。
  - 正式公网访问需绑定已备案自定义域名；Passkey 应在正式 HTTPS 域名配置完成后再绑定。
- **云函数路由与热/冷拆分**：
  - 默认目录 `cloud-functions/`，使用 Hono 并统一导出一个 Web Standard Handler 包装：
    - 每个入口文件必须导出 `export const onRequest = (context) => app.fetch(context.request, context.env, context)`（或等价的 `onRequest` 包装）。
    - 每个 Hono 实例显式设置匹配的 `.basePath('/api')` / `.basePath('/api/auth')`（或完整路径），避免平台传入完整 pathname 时静默 404。
    - 不依赖“直接 `export default Hono app` 会被平台当成 Express/Koa 框架实例”的未确认行为；部署前用真实 Makers 构建验证入口识别。
  - 路由分工避免重叠：
    - `cloud-functions/api/catalog.js`：仅 `/api/catalog` 热路径。
    - `cloud-functions/api/favicon.js`：仅 `/api/favicon` 热路径。
    - `cloud-functions/api/auth/[[default]].js`：`/api/auth/*`。
    - `cloud-functions/api/[[default]].js`：内容 CRUD、配置、上传、AI、WebDAV、健康检测、扩展接口等其余 `/api/*`。
  - 平台路由优先级已确认：静态精确路径 > 单级 `[param]` > 多级 `[[default]]`；同级别更具体路径优先。但仍需 smoke test 确认 `/api/catalog`、`/api/favicon`、`/api/auth/*` 和 catch-all 不串路由。
  - 共享模块放在 `cloud-functions/api/_shared/`，文件不导出 `onRequest` 等 Handler，平台会作为辅助模块打包而不注册路由。
- **Node 版本**：
  - 云函数运行时为 **Node.js 20**；构建环境 `.node-version`、`.nvmrc` 统一为受支持的 22.x，并核对本地依赖兼容 Node 20。
  - 所有服务端依赖必须在 Node 20 下运行 smoke test。
- **PostgreSQL**：
  - SDK：`@edgeone/makers-pg@^0.0.2`（PostgREST HTTPS Data API，无 `postgres://` TCP 连接）。
  - 环境变量：`FAVORITE_URL`、`FAVORITE_SECRET_KEY`（绑定前缀 `FAVORITE`）；禁止 `VITE_`、`NEXT_PUBLIC_` 等前端公开前缀。
  - 表位于 `public`，统一使用 `favorite_` 前缀（表、函数、索引、序列、触发器），以支持与其他项目共用一个 PostgreSQL；`from()`/`rpc()` 只传带前缀的裸名。
  - 网关可能拒绝部分 SQL（例如顶层 `WITH`、`pg_sleep()` 等），所有 DDL、RPC 必须先在真实 Makers PG 验证；不能只在本地 PostgreSQL 通过。
  - 免费版配额：单库 100 MB、7 天无请求自动暂停；`sessions.last_seen_at` 更新节流，清理过期数据。
- **Blob**：
  - SDK：`@edgeone/pages-blob@^0.0.21`；Store 名 `favicons`，统一使用 `getStore({ name: "favicons", consistency: "strong" })`。
  - 官方说明 Blob 适合 Functions 内部读写，**不建议作为公网图床/CDN**；本项目通过 `/api/favicon` 代理读取，不直接暴露 Blob 对象地址。
  - 免费版配额：Blob 存储 1 GB、简单操作 100 万、复杂操作 20 万、数据传输 10 GB；Cloud Functions 免费版 100 万次执行、5 GB 数据传输。图标代理调用和 Blob 传输需要监控与缓存，不应放任自动全量抓取。
  - 上传主路径与兜底：图标 ≤2MB，优先保留简单可靠的云函数 multipart 上传；如实测 `createUploadUrl` 在大陆浏览器网络和 CORS 下正常，可将其作为可选优化，而不是唯一路径。预签名 PUT 必须使用相同 `Content-Type`，URL 有效期短，并清理未使用的孤儿对象。
- **Vite 与 `edgeone.json`**：
  - `vite.config.ts` 增加 `base: process.env.EDGEONE_PREVIEW_ASSET_PREFIX || '/'`。
  - `edgeone.json` 配置 `integrations.postgres.migrations`、SPA `rewrites`、`/icons/*` 长缓存、`/assets/*` 缓存；**不配置静态 `/api/*` CORS headers**，扩展接口在 Hono 内按路由启用 CORS。
  - 官方 `edgeone.json` 当前示例为 `{"source":"/*","destination":"/index.html"}`，旧 Vite SPA 文档出现过 `"/(.*)"`；以实际部署预览验证为准，确保不拦截 `/api/*`、`/icons/*`、静态资源。
  - `edgeone.json` 当前官方 v2.5.0 规范使用顶层 `cloudFunctions.maxDuration`（10–120 秒；嵌套 `cloudFunctions.nodejs.maxDuration` 仅属旧兼容字段）。批量接口必须保证在默认值内完成，必要时显式设置 30–60 秒并低于上限。

### 2.2 成熟库选型（不从 0 发明）

| 领域 | 选型 | 说明 |
| --- | --- | --- |
| HTTP 路由/中间件 | `hono` | Web Standard Request/Response；`cors`、`csrf`、`secureHeaders`、`bodyLimit`、`etag`、`hono/cookie`、`HTTPException`；云函数入口显式 `app.fetch` 包装 |
| 入参校验 | `zod` | 统一 API 入参与配置清洗 |
| 前端数据/缓存/回滚 | `@tanstack/react-query` + `@tanstack/query-sync-storage-persister` + `@tanstack/react-query-persist-client` | `PersistQueryClientProvider` 持久化公开目录缓存、mutation 回滚、失效和重试 |
| 确认弹窗 | `@radix-ui/react-alert-dialog` | Headless、可访问、无样式冲突 |
| Passkey | `@simplewebauthn/server` + `@simplewebauthn/browser` | 完整 WebAuthn 协议实现，选 Node 20 兼容版本并锁定 |
| TOTP | `otpauth` + `qrcode.react` | TOTP 生成/校验与 SVG 二维码 |
| 短期令牌 | `jose` | 短命 HttpOnly Cookie/内存令牌；不同用途派生独立密钥 |
| 密码与密钥派生 | Node 20 `node:crypto` | `scrypt`、`timingSafeEqual`、`hkdfSync`、`aes-256-gcm`、`randomUUID` |
| 图片 MIME | `file-type` + `is-svg` | 服务器端魔数校验；SVG 额外 CSP 防护 |
| SSRF 防护与抓取 | `undici`（锁定 `^6`） + `ipaddr.js` | 使用 `undici`（兼容 Node 20.x，避免 v7 对 Node 20.18.1+ 的要求）自定义 Agent/lookup 固定解析后的公网地址，防 DNS 重绑定，且保留原始域名做 TLS SNI 与证书主机名校验；`ipaddr.js` 分类 IPv4/IPv6 地址；不用裸 `fetch` 做逐跳检查 |
| HTML 图标解析 | `htmlparser2` | 轻量解析 `<link rel="icon">`、`apple-touch-icon`；限制 HTML 体积和编码处理 |
| 并发控制 | `p-limit` | 批量死链检测、图标抓取 |
| AI 代理 | `openai` | 所有 provider 统一 OpenAI 兼容协议，面向 DeepSeek/通义/智谱/硅基流动/OpenAI 兼容中转 |
| WebDAV | `webdav` | 兼容坚果云、Alist、Nextcloud |

说明：

- 不引入 `better-auth`/`Auth.js`，因为平台 PG 是 PostgREST HTTPS Data API，没有可直接使用的 `postgres://` 连接与 ORM 适配层；基于成熟协议库写薄数据层更稳。
- 云函数导出 Hono 适配层必须写成平台识别的 `onRequest`，不能把 `app` 当 Express 默认导出猜测。
- `openai`、`webdav`、`file-type`、`is-svg`、`p-limit` 等均应确认 Node 20 兼容版本；`file-type` 为 ESM 包，云函数入口统一 ESM。

### 2.3 环境变量

`.env.example` 仅声明变量名和说明，不包含真实值。生产环境应校验关键变量，缺失时 fail-closed 并返回明确中文错误。

- `DEV_ADMIN_TOKEN`：仅首次无账号时创建首个管理员，写操作使用完后返回 409；建议强制长度 ≥ 32 字节；与请求令牌比较使用 `timingSafeEqual`。
- API Key：管理员在「设置 → 账号与安全 → API Key」创建，数据库仅保存 SHA-256 哈希与前缀；支持 Read / Write / Delete 权限，默认 Read + Write，Delete 默认关闭；扩展通过 `x-auth-password` 发送 Key，不用于账号 Cookie 会话。
- `AI_API_KEY`：服务端 AI 代理密钥；不返回前端、不写入数据库、不记录日志。
- `COOKIE_SECRET`：至少 32 字节随机密钥；使用 HKDF-SHA256 按用途派生独立密钥：`auth-sign`（jose 签名）、`auth-encrypt`（JWE/短期令牌）、`totp-encrypt`（AES-256-GCM）、`recovery-pepper`；禁止直接拿同一原始值混用。
- `WEBDAV_PASSWORD`：WebDAV 服务端密码；不返回前端、不持久化明文。
- `APP_ORIGIN`：生产环境必填，如 `https://nav.example.com`；用于 Passkey `rpID`/`expectedOrigin`、CSRF Origin 校验、Cookie Secure 判定。仅开发环境允许 localhost 回退；预览域名测试时单独配置允许的 Origin，不盲信请求 `Host` 头。

### 2.4 部署方式

- Makers Web 控制台为主管理入口：项目设置、构建配置、环境变量、PostgreSQL 绑定、部署记录、日志和回滚。
- 保留现有部署配置原样，不修改其中的 Webhook 地址、请求方式、模板或分支；不修改 Git 配置。
- 代码推送后由现有自动部署流程通知 EdgeOne 触发部署。
- 构建参考：根目录 `./`、Vite 预设、根据 `pnpm-lock.yaml` 自动使用 `pnpm install`、构建命令 `pnpm build`、输出目录 `dist`、构建 Node 22.x（`.node-version`/`.nvmrc` 统一）。
- PostgreSQL 绑定、解绑、修改前缀或环境变量修改后必须重新部署才生效。
- 首次部署顺序：
  1. 创建数据库并绑定项目，确认状态 `READY`、前缀 `FAVORITE`。
  2. 推送含 DDL 迁移的代码并完成部署，自动执行 `db/migrations/0001_init.sql`（含 `catalog_state` 表/触发器、`favicon_cache` 表与事务 RPC）。
  3. 在冻结旧写入或导出最新线上快照的前提下，使用本地临时环境变量运行一次 `scripts/seed.mjs`（Node 20+ 可运行，SQLite 解析使用 `sql.js`；`.env.local` 必须被 `.gitignore` 忽略，不提交密钥）。
  4. 验证数据、图标、账号初始化与业务接口后切换流量；迁移完成后清理旧目录。

## 3. 目标架构

```text
浏览器（中国大陆用户）
  ├─ 静态 SPA 资源 + 535 个 /icons/*（EdgeOne 国内 CDN 长缓存）
  ├─ GET /api/catalog（公开目录 + meta.setupRequired/版本，ETag/304，CDN 缓存条件依赖实测）
  ├─ GET /api/auth/me（仅当 favorite_has_session=1 或 catalog.meta.setupRequired=true 时请求）
  ├─ 账号与安全 /api/auth/*、/api/accounts/*
  ├─ 内容 /api/links/*、/api/categories/*、/api/config、/api/navigation/*
  ├─ 图标 /api/upload/url（可选直传）、/api/upload（主/兜底）、/api/favicon、/api/icons/cache
  ├─ 功能 /api/ai（openai SDK）、/api/webdav（webdav SDK）、/api/health/*（p-limit）
  └─ 扩展 /api/link、/api/storage（API Key）

Cloud Functions（Node.js 20，默认广州）
  ├─ api/catalog.js          热路径：公共目录（Hono onRequest 包装；可读 PG 或强一致 Blob 快照兜底）
  ├─ api/favicon.js          热路径：Blob 图标读取 + 大陆友好直抓
  ├─ api/auth/[[default]].js 低频：Hono + jose + WebAuthn + otpauth + node:crypto
  ├─ api/[[default]].js      低频：Hono + zod + CRUD + 上传 + openai + webdav + 健康检测
  └─ api/_shared/            辅助模块（无 Handler 导出，不注册路由）

Makers 存储
  ├─ PostgreSQL（ap-guangzhou，免费 100 MB）：账号、会话、Passkey、TOTP、恢复码、链接、分类、配置、挑战、限流、健康状态
  ├─ Blob（favicons，强一致，免费 1 GB）：上传图标、新缓存图标、可选 catalog 快照
  └─ 静态 public/icons/：535 个历史图标（4.2 MB）
```

## 4. 数据库设计与迁移

### 4.1 DDL 与一次性种子

- `db/migrations/0001_init.sql`：幂等 DDL（表、索引、约束、RLS、GRANT、RPC 函数），供部署时执行。
- **不把 540 条种子放进 `db/migrations/`**：重部署会导致已删除数据复活并增加构建时间。
- 一次性导入脚本 `scripts/seed.mjs`：**优先读取最新线上备份 JSON**；仅在需要读取 `.migration/seed.sql`（SQLite 格式）时使用纯 JS/WASM 的 `sql.js`（开发依赖），不依赖 Node 22 的 `node:sqlite` API，保证 Node 20+ 可运行。生成规范化 PG 导入，校验链接的 `categoryId` 必须存在于分类集合，否则迁移到 `common`；使用 `seed_meta` 记录版本/导入时间，二次执行默认跳过；禁止写入明文 AI/WebDAV 密钥。
- 导入脚本在本地 Node 20+ 运行（`sql.js` 兼容 Node 20），凭据仅通过被忽略的 `.env.local` 或临时环境变量提供，不输出密钥；导入完成后清理本地临时快照/解密文件（如存在）。`replace_navigation` 替换前需记录旧 Blob 图标引用差异，替换后清理无引用的旧 Blob 图标，避免切换后遗留孤儿对象。

### 4.2 表结构

#### `public.categories`

- `id text primary key`
- `name text not null`
- `icon text not null default 'Folder'`
- `parent_id text null`
- `weight integer not null default 0`
- `password_hash text null`（分类访问密码哈希，禁止明文）
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

说明：`isSubcategory` 由 `parent_id is not null` 派生；删除分类由 RPC 将关联链接迁移到 `common`，并处理子分类父级。

#### `public.links`

- `id text primary key`
- `category_id text not null default 'common'`
- `title text not null`
- `url text not null`
- `description text not null default ''`
- `icon text not null default ''`
- `icon_type text not null default 'google'`（保留 6 个历史类型值；`google` 仅作为兼容数据值，前端展示改为自动抓取，后端实际按大陆友好策略执行）
- `icon_config jsonb not null default '{}'::jsonb`
- `custom_icon_url text not null default ''`
- `edgeone_blob_url text not null default ''`
- `cloudflare_r2_url text not null default ''`
- `pinned boolean not null default false`
- `pinned_order integer null`
- `sort_order integer not null default 0`
- `weight integer not null default 0`
- `health_status text not null default 'unknown' check (health_status in ('unknown', 'healthy', 'unreachable', 'blocked', 'dead'))`
- `health_checked_at timestamptz null`
- `health_status_code integer null`
- `health_error text null`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

索引：

- `links_category_order_idx (category_id, pinned, pinned_order, sort_order, weight)`
- `links_health_idx (health_status, health_checked_at)`
- `links_pinned_idx (pinned, pinned_order)`

说明：`edgeone_blob_url`、`cloudflare_r2_url` 保留为前端历史/表单字段；实际存储统一为 Blob 或静态 `/icons/*`，不再使用 R2 后端。

#### `public.favicon_cache`

用于域名到不可变 Blob key 的强一致映射，避免版本化 key 无法按 domain 反查：

- `domain text primary key`（规范化小写 hostname）
- `blob_key text not null`（不可变 key，如 `favicon/<safe-domain>-<hash8>.<ext>`）
- `content_type text not null`
- `source text not null default ''`
- `fetched_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`
- 索引：`favicon_cache_blob_key_idx (blob_key)`

说明：`/api/favicon?domain=` 先查本表，命中则读取对应 key 或 302 到 `/api/favicon?key=`；重新缓存时生成新 key 并更新映射。删除 Blob、引用计数、清理任务必须同时检查本表；失败抓取不写成功映射，使用短时负缓存/限流避免重复打上游。

#### `public.settings` 与统一配置模型

`public.settings`：`key text primary key`、`value jsonb not null default '{}'::jsonb`、`updated_at timestamptz not null default now()`。

**统一规范**：数据库与 API 只使用以下规范化键，禁止同时维护 `ui.defaultViewMode` 与 `view.defaultMode` 两套来源；`site` 与 AI 配置分离；API 返回前端 `AppConfig` 所需的规范化结构。

- `site`：`siteTitle`、`navigationName`、`sidebarName`、`faviconUrl`。前端品牌/标题从 `site` 读取；如旧的 `ai.websiteTitle/navigationName/sidebarNavigationName/faviconUrl` 存在，由种子脚本一次性迁移到 `site`，前端类型不再把这些字段挂在 `AIConfig`。
- `website`：`icp`、`mps`、`passwordExpiry`（默认 `{ value: 1, unit: 'week' }`；`permanent` 映射为有限期上限如 365 天，或在 UI 中明确提示）。
- `ui`：`defaultViewMode`、`showPinnedWebsites`。`defaultViewMode` 是默认视图唯一来源，不再返回独立 `view.defaultMode`；用户个人偏好仍由 localStorage 保存。
- `search`：`mode`、`defaultEngine`、`externalSources`。种子中的 `duckduckgo` 默认迁移为大陆可用默认 `bing`（`mode` 保持原值；当外搜没有指定引擎时前端 fallback 也从 `google` 改为 `bing`，不默认跳转不可用引擎），保留外部引擎选项但标注大陆网络可用性。
- `ticker`：由种子 `mastodon` 扁平字段一次性映射为前端驼峰结构（`source: 'mastodon'`、`mastodonInstance`、`mastodonUsername`、`mastodonLimit`、`mastodonExcludeReplies`、`mastodonExcludeReblogs`、`enabled`）。
- `weather`：默认关闭、`provider: 'jinrishici'`、`unit: 'celsius'`。
- `icon`：标准化 `IconConfig`；默认值与前端 `DEFAULT_ICON_CONFIG` 保持一致并通过 `icon.source`/`icon_type` 兼容 6 个选项。抓取策略由服务端 `/api/favicon` 决定，不依赖前端 `google` 字面值。
- `ai`：仅保留公开元信息 `{ provider, baseUrl, model }`，不写 API Key；provider 统一为 OpenAI 兼容预设（如 `deepseek`、`qwen`、`zhipu`、`siliconflow`、`openai`、`custom`），旧 `google`/`claude` 配置迁移时标记为 `custom` 并提示重新配置兼容端点。
- `webdav`：仅保留 `{ enabled, url, username }`，不保存密码。
- `features`：至少包含 `deadLinkCheckEnabled`。
- `seed_meta`（内部键）：仅导入脚本读写，不返回公开 `/api/catalog`。
- 不再在 `settings` 中保存 `catalog_version`；版本状态由独立的 `public.catalog_state` 单行表和数据库触发器维护（见 4.2）。

`public.catalog_state`（公开缓存版本唯一权威来源）：

- `id smallint primary key default 1 check (id = 1)`
- `version bigint not null default 1`
- `updated_at timestamptz not null default now()`

- `bump_catalog_version()` 触发器函数（`security definer` 仅用于内部触发器，撤销 `public/anon/authenticated` 执行权限）：
  - `0001_init.sql` 必须包含初始行：`INSERT INTO public.catalog_state (id, version) VALUES (1, 1) ON CONFLICT DO NOTHING;`，避免 `UPDATE ... WHERE id = 1` 更新 0 行。
  - 在 `public.links`、`public.categories`、`public.settings` 上创建 `AFTER INSERT OR UPDATE OR DELETE FOR EACH STATEMENT` 触发器；在 `public.users` 上**仅创建 `AFTER INSERT OR DELETE FOR EACH STATEMENT` 触发器**（不监听 `UPDATE`，避免每次登录更新 `last_login_at`、改密或改显示名时误让全站公开 `/api/catalog` ETag 失效；只有 0→1 / 1→0 会改变 `meta.setupRequired`）。统一原子执行 `update public.catalog_state set version = version + 1, updated_at = now() where id = 1`。
- `public.links` 的增删改、链接健康状态 `update_link_health`、分类增删改、公开配置保存、首次管理员写入均自动递增版本；删除行和健康结果变化也会改变 `GET /api/catalog` 的 ETag，避免只依赖 `max(updated_at)`。
- 不通过多次独立 PostgREST 调用手动递增版本，避免“数据写入成功但版本号未更新”的竞态。
- `public.catalog_state`、`seed_meta`、触发器函数均不进入公开 `/api/catalog`。

公开配置信任边界：天气/Memos/自定义图标 API 的密钥字段若仍由浏览器直连，将随公开配置下发；界面必须标注“公开/前端可见”，提醒管理员不要填写高权限服务端密钥；本次不代理这些能力。

#### 账号与认证表

`public.users`：

- `id text primary key`（UUID）
- `username text not null unique`（建议规范化小写并做唯一性校验）
- `display_name text not null default ''`
- `password_hash text not null`（Node `crypto.scrypt` 加盐哈希，含参数/盐/哈希）
- `role text not null default 'editor' check (role in ('admin', 'editor'))`
- `is_active boolean not null default true`
- `must_change_password boolean not null default false`
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`
- `last_login_at timestamptz null`
- 约束/业务规则：至少保留一个启用状态的 `admin`；不能删除、禁用或降级最后一个有效管理员。

`public.sessions`：

- `id text primary key`（UUID）
- `user_id text not null references public.users(id) on delete cascade`
- `token_hash text not null unique`（32 字节随机会话 Token 的 SHA-256 哈希）
- `expires_at timestamptz not null`
- `revoked_at timestamptz null`
- `created_at timestamptz not null default now()`
- `last_seen_at timestamptz not null default now()`（15–60 分钟节流更新，降低写入放大）
- `user_agent text not null default ''`
- `ip_hash text not null default ''`
- 索引：`sessions_user_idx (user_id, expires_at)`、`sessions_expiry_idx (expires_at)`。

`public.user_totp`：

- `user_id text primary key references public.users(id) on delete cascade`
- `secret_ciphertext text not null`
- `secret_nonce text not null`
- `enabled_at timestamptz null`
- `last_used_step bigint null`（防同一 30 秒窗口重放）
- `created_at timestamptz not null default now()`
- `updated_at timestamptz not null default now()`

`public.user_recovery_codes`：

- `id text primary key`
- `user_id text not null references public.users(id) on delete cascade`
- `code_hash text not null`（高熵随机码 + `recovery-pepper` 的 SHA-256 或 scrypt 哈希；不可逆）
- `used_at timestamptz null`
- `created_at timestamptz not null default now()`
- 索引：`recovery_codes_user_idx (user_id, used_at)`。

`public.webauthn_credentials`：

- `id text primary key`（credential ID，Base64URL）
- `user_id text not null references public.users(id) on delete cascade`
- `public_key text not null`（Base64URL）
- `counter bigint not null default 0`
- `transports text[] not null default '{}'`
- `device_type text not null default 'singleDevice'`
- `backed_up boolean not null default false`
- `name text not null default ''`
- `created_at timestamptz not null default now()`
- `last_used_at timestamptz null`
- 索引：`webauthn_user_idx (user_id)`。

`public.auth_challenges`：

- `id text primary key`（UUID）
- `user_id text null references public.users(id) on delete cascade`
- `purpose text not null`（`webauthn_register` / `webauthn_login` 等）
- `token_hash text null unique`
- `challenge text null`
- `payload jsonb not null default '{}'::jsonb`
- `expires_at timestamptz not null`
- `consumed_at timestamptz null`
- `attempts integer not null default 0`
- `created_at timestamptz not null default now()`
- 索引：`auth_challenges_user_purpose_idx (user_id, purpose, expires_at)`、`auth_challenges_expiry_idx (expires_at)`。

`public.login_attempts`：

- `id bigserial primary key`
- `scope text not null default 'login'`（`login` / `totp` / `category_verify` / `favicon_fetch`）
- `identifier text not null`
- `ip_hash text not null default ''`
- `failed_at timestamptz not null default now()`
- 索引：`login_attempts_scope_identifier_idx (scope, identifier, failed_at)`、`login_attempts_scope_ip_idx (scope, ip_hash, failed_at)`。

清理：登录流程、认证请求或运维管理调用 `cleanup_expired_auth_data()`，删除过期 `sessions`、`auth_challenges`、24 小时前的 `login_attempts` 等；所有清理必须有真实调用入口，不能只定义函数。

### 4.3 RLS 与权限

- 所有表启用 RLS。
- 撤销 `public`、`anon`、`authenticated` 的表权限与函数执行权限。
- 仅向 `service_role` 授予 `select, insert, update, delete` 与 RPC 执行权限。
- 浏览器不直接访问 PostgreSQL，全部通过 Cloud Functions 使用 `FAVORITE_SECRET_KEY` 访问。

### 4.4 RPC 函数（在真实 Makers PG 验证）

- `setup_initial_admin(...)`：事务级锁 + 空表检查 + 插入首个 `admin`，防止并发双管理员。
- 账号安全事务 RPC：每次都在同一事务内校验操作者/目标、最后有效管理员约束、凭证更新和会话撤销：
  - `create_account(p_actor_id, p_username, p_display_name, p_role, p_password_hash, p_must_change)`。
  - `update_account_admin(p_actor_id, p_target_id, p_display_name, p_role, p_is_active)`：修改角色/状态并在禁用或降级为 `editor` 时立即撤销目标全部会话；禁止降级/禁用最后有效管理员。
  - `reset_account_credentials(p_actor_id, p_target_id, p_password_hash, p_must_change)`：重设临时密码、设置强制改密并撤销目标会话，临时密码只返回一次、响应 `Cache-Control: no-store`。
  - `reset_account_factors(p_actor_id, p_target_id)`：清空 TOTP/Passkey/恢复码并立即撤销目标全部会话。
  - `change_current_password(p_user_id, p_current_session_id, p_password_hash)`：更新密码、清除 `must_change_password`、保留当前会话并撤销其他会话。
  - `delete_account(p_actor_id, p_target_id)`：禁止删除当前账号和最后有效管理员，级联清理会话/凭据。
- `replace_navigation(p_links jsonb, p_categories jsonb)`：事务整批替换链接与分类，完成后返回旧图标引用差异供清理无引用 Blob。
- `sync_categories(p_categories jsonb)`：分类 upsert/删除、链接迁移到 `common`、子分类父级处理。
- `reorder_links(p_items jsonb)`：批量更新置顶/排序/权重。
- `consume_auth_challenge(p_id text, p_token_hash text, p_purpose text)`：原子读取并消费一次性 WebAuthn 挑战。
- `consume_recovery_code(p_user_id text, p_code_hash text)`：原子消费恢复码，防并发重复使用。
- `consume_totp_step(p_user_id text, p_step bigint)`：原子更新 `last_used_step`，防重放。
- `replace_recovery_codes(p_user_id text, p_hashes jsonb)`：事务替换恢复码。
- `delete_category_cascade(p_category_id text)`：分类删除与链接迁移事务。
- `update_link_health(p_updates jsonb)`：批量更新健康字段。
- `cleanup_expired_auth_data()`：清理过期会话、挑战和失败记录。
- 涉及顶层 CTE、`pg_advisory_xact_lock`、`GET DIAGNOSTICS` 等写法必须实测网关兼容性；不通过时改用兼容 SQL 或分段事务/唯一索引方案。

## 5. 种子数据与图标静态化

### 5.1 数据来源与切流

- `.migration/seed.sql`（SQLite 格式，28 分类 / 540 链接 / 8 项设置）和线上最新备份 JSON 作为导入源。
- 导入前核对 3 条置顶链接的 `pinnedOrder` 差异，以最新前端实际状态为准，并记录判断依据。
- 若旧 KV 在迁移窗口内仍可写入，先停止旧管理端写入或导出最新备份；导入一次完成后再切流。
- 严禁把明文第三方 AI Key、WebDAV 密码写入脚本、迁移、代码或日志；导入脚本按 schema 清洗。
- 导入后写入 `seed_meta` 版本，重复执行默认跳过。

### 5.2 字段映射

- `pinned`：`0/1` 转 boolean。
- `created_at`、`updated_at`：毫秒时间戳转 `timestamptz`。
- `sort_order`、`weight`：保留排序语义。
- `icon`：535 个有 `icon_key` 的链接映射为 `/icons/<icon_key>`；5 条无本地图标链接保留外部 URL。
- 6 条历史上传链接：保留 `icon_type` 与 `custom_icon_url`；历史图标静态化后不再保留旧 Blob 地址，避免删除时误删静态资源；6 个前端图标类型选项保留。
- 设置规范化：
  - `site` 独立保存品牌字段；旧 `ai.websiteTitle/navigationName/sidebarNavigationName/faviconUrl` 迁入 `site`。
  - `mastodon` 扁平字段 → `ticker` 驼峰字段。
  - `ui` 增加/确认 `defaultViewMode`，不创建重复 `view` 行。
  - `website.passwordExpiry` 补默认 `{ value: 1, unit: 'week' }`。
  - `search.defaultEngine` 从 `duckduckgo` 修正为大陆可用默认 `bing`。
  - `icon`、`weather` 缺失时写入默认值；`ai` 保留 provider/baseUrl/model，不写密钥；`webdav` 只保留 enabled/url/username。
  - `features` 保留 `deadLinkCheckEnabled: false`。

### 5.3 图标文件

- 复制 `.migration/icons/` 的 535 个文件（约 4.2 MB：389 png、99 svg、34 ico、7 webp、5 jpg、1 gif）到 `public/icons/`，文件名仅允许 `[a-zA-Z0-9._-]`。
- 导入完成并核对静态文件数量与引用一致后，使用 `trash-cli` 清理 `.migration/` 与 `.cloudflare/`。

## 6. Cloud Functions API 设计

### 6.1 通用路由、缓存与安全

- 所有路由基于 `hono`，每个函数入口显式包装 `onRequest = (context) => app.fetch(context.request, context.env, context)`。
- `hono` 中间件：`secureHeaders()`（仅 API 路由，不能误加 CSP 到 SPA HTML；`/api/favicon` 在 SVG 响应时显式覆盖 `Content-Security-Policy` 为 `default-src 'none'; style-src 'unsafe-inline'`）、`bodyLimit()`（≤6MB）、`etag()`、`hono/cookie`、按需 `cors()`。
- **CSRF 范围明确且 fail-closed**：所有第一方非 GET `/api/*` 写操作（包括 `setup`、`login`、`login/totp`、`webauthn/login/options|verify`、`logout`、账号/配置/链接/分类/上传/健康操作）都必须校验同源 Origin；只有明确使用 API Key 且不依赖 Cookie 的 `/api/link`、`/api/storage` 跳过 Cookie CSRF 检查。不能只依赖 Hono `csrf()` 的默认行为：业务中间件需要求非安全方法存在可信 `Origin`（或可信的同源 `Sec-Fetch-Site`），与 `APP_ORIGIN` 完整比较协议/主机/端口；无 Origin、跨域、`null`、不匹配一律 403（开发环境只允许配置的 localhost Origin），防止登录 CSRF、Passkey 流程 CSRF 和状态修改 CSRF。扩展接口仍按路由级 `cors()` 放行，OPTIONS 预检不经过 CSRF 拒绝。
- 错误统一 `{ error: string, code?: string }`；`HTTPException` 与 `onError` 映射；不泄露堆栈、SQL、密钥。
- **CORS**：同源 SPA 使用 HttpOnly Cookie，不配置静态 `edgeone.json /api/* CORS`；仅 `/api/link`、`/api/storage` 扩展接口在 Hono 路由级启用 `cors()`，使用 API Key，不使用 Cookie。
- **公共读与认证分离**：
  - `GET /api/catalog` 只在 `api/catalog.js`：返回 `{ links, categories, settings, meta }`；`meta`: `{ version, updatedAt, setupRequired }`。
  - 响应头：`Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=300`、基于数据库 `public.catalog_state.version` + `setupRequired` 生成的弱 `ETag`（由触发器在 links/categories/settings 增删改及 users 增删后原子递增，删除行、健康结果变化和初始化完成均会改变 ETag）；**304 快路径**：处理请求时先做 O(1) 查询读取 `catalog_state` 与 `users` 是否为空，若 `If-None-Match` 命中直接返回 304，跳过读取 540 行 `links`；不返回 `Set-Cookie`，不返回认证信息或密钥。
  - **CDN 缓存是条件能力**：部署前验证函数响应是否进入 EdgeOne CDN 缓存及实际命中情况；若未命中，依赖 React Query localStorage 持久化 + ETag/304，并可启用强一致 Blob `snapshots/catalog.json` 作为只读加速层（写入成功后顺带刷新快照，读取需验证快照版本/时间；不要让快照成为未被验证的复杂失效源）。
  - 编辑保存后的当前页通过 React Query `setQueryData`/失效立即反映；其他设备/硬刷新最多等待 CDN TTL 窗口，必须在产品/验收中明确。
  - `GET /api/auth/me`：`Cache-Control: private, no-store`；无会话、Cookie 失效或会话被撤销时返回 **200** `{ setupRequired, authenticated: false, user: null }`，同时 `Set-Cookie` 清除失效的 `favorite_session` 与 `favorite_has_session`；不返回 401，避免匿名/失效会话浏览公开页时弹出登录框。只有受保护接口才返回 401。
  - 匿名跳过逻辑：仅当 `favorite_has_session` 不存在且 `catalog.meta.setupRequired === false` 时跳过 `/api/auth/me`；`setupRequired=true`、存在标记 Cookie 或首次加载需要确认初始化时请求 `/api/auth/me`。前端收到 `/me` 的 `authenticated:false` 时清 `AuthContext` 并同步 `catalog.meta.setupRequired`，以 `/me` 的真实 `setupRequired` 覆盖 CDN 旧缓存避免反复闪回初始化页。
  - `favorite_session` 与 `favorite_has_session` 两个 Cookie 必须设置完全一致的 `Max-Age` / `Expires` 与 `Path=/`；401/登出响应统一清除双 Cookie；前端 JS 清理同 Path 的 `favorite_has_session` 兜底。
  - **强制改密后端拦截**：当当前会话 `user.must_change_password === true` 时，鉴权中间件除 `GET /api/auth/me`、`POST /api/auth/password`、`POST /api/auth/logout` 外，对 TOTP setup/enable/disable、Passkey 注册/删除、账号管理、内容写入、配置、上传、AI、WebDAV、健康检测等所有受保护接口统一返回 `403 { code: 'PASSWORD_CHANGE_REQUIRED' }`。
  - **即时失效校验**：会话鉴权查询嵌套读取 `users(is_active, role, must_change_password)`，确保被禁用账号即时返回 401/403；账号状态、角色、凭证变更必须通过事务 RPC 同步撤销会话。
- **敏感数据永不返回**：`AI_API_KEY`、`WEBDAV_PASSWORD`、`COOKIE_SECRET`、`DEV_ADMIN_TOKEN`、API Key 明文与哈希、`FAVORITE_SECRET_KEY`、分类密码哈希、TOTP 密钥、恢复码哈希、会话哈希、Passkey 公钥、`seed_meta`、`catalog_state` 内部结构。
- 分类锁边界：分类锁为 UI 级锁定，`/api/catalog` 仍返回全量链接以支持公共缓存；如未来需要真正按用户隐藏私密分类，需拆私有接口，不在本次范围内。

### 6.2 账号与认证接口（`api/auth/[[default]].js`）

| 接口 | 说明 |
| --- | --- |
| `POST /api/auth/setup` | 仅无账号时可用；校验 `DEV_ADMIN_TOKEN`，调用 `setup_initial_admin` 原子创建首个 `admin` |
| `POST /api/auth/login` | 用户名 + 密码 + 限流；无 2FA 创建会话并设置 `favorite_session` + `favorite_has_session`；有 TOTP 时返回 `requires2fa` 并通过 HttpOnly 短期 Cookie（jose，5–10 分钟）暂存待认证状态，不落 localStorage |
| `POST /api/auth/login/totp` | 读取待认证 HttpOnly Cookie，校验 TOTP（`otpauth` + 原子防重放）或恢复码，针对 `scope='totp'` + 用户/令牌限流（达阈值如 5 次失败立即清除 `login_pending` Cookie 并要求重走密码），成功创建会话并清除待认证 Cookie |
| `POST /api/auth/webauthn/login/options` | 生成 Passkey 登录 options（支持 discoverable credential）；创建 PG 一次性挑战 |
| `POST /api/auth/webauthn/login/verify` | 原子消费挑战、校验 assertion/counter，创建会话并种双 Cookie |
| `POST /api/auth/logout` | 删除当前会话并清除全部 Cookie |
| `GET /api/auth/me` | 始终返回 200 `{ setupRequired, authenticated, user }`；无会话/失效会话返回 `authenticated:false` 并清除双 Cookie，不触发 401 登录弹窗 |
| `POST /api/auth/password` | 当前账号修改密码；必须校验旧密码并带限流；`must_change` 状态下是允许入口之一；事务更新密码、清除 `must_change`、保留当前会话并撤销其他会话 |
| `POST /api/auth/totp/setup` | 当前账号必须重新提交当前密码（服务端限流校验）后才生成 TOTP 密钥/otpauth URI；新密钥通过短期 HttpOnly JWE Cookie 暂存；已启用 TOTP 时禁止直接覆盖，必须走 disable/验证流程 |
| `POST /api/auth/totp/enable` | 校验短期 HttpOnly JWE Cookie 中的 `sub === currentUser.id` 与 `purpose === 'totp_setup'` 及 TOTP 验证码，AES-256-GCM 加密入库、清除暂存 Cookie 并生成一次性恢复码（仅展示一次） |
| `POST /api/auth/totp/disable` | 验证密码或 TOTP 验证码后关闭 2FA，事务撤销其他会话 |
| `POST /api/auth/totp/recovery-codes` | 重新验证当前密码（或 TOTP/Passkey）后事务替换恢复码 |
| `POST /api/auth/webauthn/register/options` | 已登录账号生成 Passkey 注册 options 与一次性挑战；请求必须重新提交当前密码并通过服务端限流校验，不能仅凭长期 Cookie 添加凭据 |
| `POST /api/auth/webauthn/register/verify` | 原子消费挑战并保存 Passkey（支持命名） |
| `DELETE /api/auth/webauthn/credentials/:id` | 删除当前账号指定 Passkey；请求需重新提交当前密码校验；删除后视策略撤销其他会话 |
| `GET /api/accounts` | 管理员查看账号列表 |
| `POST /api/accounts` | 管理员创建账号（用户名、显示名、角色、初始密码/临时密码）；调用 `create_account` RPC 并设 `must_change` |
| `PATCH /api/accounts/:id` | 管理员修改显示名、角色、启用/禁用；调用 `update_account_admin` RPC；保护最后一个有效管理员，禁用或降级时在同一事务撤销目标全部会话 |
| `POST /api/accounts/:id/reset-password` | 管理员重设密码；调用 `reset_account_credentials` RPC 同事务撤销目标会话并设 `must_change=true`；临时密码仅返回一次，`Cache-Control: no-store`，禁止写日志 |
| `POST /api/accounts/:id/reset-factors` | 管理员重置指定账号的 2FA、Passkey 与恢复码；调用 `reset_account_factors` RPC 同事务撤销目标全部会话并返回通知给管理员 |
| `DELETE /api/accounts/:id` | 管理员删除非当前账号且非最后一个管理员；调用 `delete_account` RPC 级联清理会话/凭据 |

认证细节：

- 密码哈希：Node 20 `crypto.scrypt` 随机盐、参数/盐/哈希同存；验证使用 `timingSafeEqual`；登录和重置密码都保持常量时间行为。
- 会话 Token：32 字节随机值 Base64URL；数据库只存 SHA-256 哈希；Cookie `favorite_session` 为 `HttpOnly; SameSite=Lax; Secure（生产）; Path=/`；过期时间读取 `settings.website.passwordExpiry`，`permanent` 映射有限上限（如 365 天）并在 UI 说明。
- 密钥派生：`COOKIE_SECRET` 通过 HKDF-SHA256 派生 `auth-sign`、`auth-encrypt`、`totp-encrypt`、`recovery-pepper`，不直接跨用途复用。
- TOTP：`otpauth` 生成/校验，30 秒周期、6 位数字；`consume_totp_step` 原子更新 `last_used_step` 防重放；TOTP 密钥用 `totp-encrypt` 的 AES-256-GCM 加密，nonce 分存。
- 恢复码：高熵随机生成，展示一次；DB 存带 pepper 哈希；原子消费一次；管理员/用户重置时旧码全部失效。
- Passkey：`@simplewebauthn/server` + browser；`rpID` 取 `APP_ORIGIN` 主机名，`expectedOrigin` 取 `APP_ORIGIN`；本地 localhost 才允许回退。挑战存 `auth_challenges` 并一次性原子消费；支持 discoverable credential、多设备绑定、命名、删除；`userVerification: 'preferred'`；**counter 规则遵循 SimpleWebAuthn/WebAuthn：仅当新 counter > 0 且不大于已存值时拒绝，允许同步 Passkey 的 0 counter**。注册/删除 Passkey 必须重新校验当前密码，不能仅凭长期 Cookie 操作。
- TOTP 身份确认：`totp/setup` 必须重新校验当前密码（限流）；已启用 TOTP 时只允许在 disable 验证后重设；`enable` 绑定短期 JWE Cookie 的 `sub`、`purpose`、`exp`；`disable` 必须验证当前密码或 TOTP 验证码。
- 强制改密流程：`POST /api/auth/login` 与 `GET /api/auth/me` 返回 `user.mustChangePassword`（不新增第三个 Cookie，由服务端会话用户实时派生）；后端对除 `GET /api/auth/me`、`POST /api/auth/password`、`POST /api/auth/logout` 外的受保护接口返回 `403 PASSWORD_CHANGE_REQUIRED`；改密成功后返回新用户状态并清标记。`must_change` 状态不允许注册 Passkey 或设置 TOTP。
- 管理员/安全：至少保留一个有效 admin；禁止删除自己（或要求当前会话重新登录后的二次确认）；临时密码强制改密；`login_attempts` 对用户名/IP 哈希/分类验证/敏感操作重认证做短窗口限流，统一模糊错误；`context.clientIp` 是否存在需在真实平台确认，不信任可伪造的 `X-Forwarded-For`。
- 无会话语义：`GET /api/auth/me` 返回 200 而不是 401；受保护路由才返回 401。`/api/auth/me` 的 `setupRequired` 总是实时读取 users 存在性，不以缓存 meta 为准。
- 短期令牌：`jose` 签发带 `iss/aud/exp/jti/sub` 的短期令牌，放 HttpOnly Cookie；不写入 localStorage；成功后清除，过期或登出失效。
- 清理调用：登录、认证失败处理、`/api/auth/me` 等入口按概率/节流调用 `cleanup_expired_auth_data()`，避免清理函数无人触发；不在每次请求都执行全表清理。

### 6.3 内容接口

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `POST /api/links` | admin/editor | 创建链接，服务端生成 ID 并校验 |
| `PATCH /api/links/:id` | admin/editor | 局部更新允许字段 |
| `DELETE /api/links/:id` | admin/editor | 删除链接并安全清理独占 Blob 图标 |
| `POST /api/links/batch-delete` | admin/editor | 批量删除并清理独占 Blob |
| `POST /api/links/reorder` | admin/editor | 调用 `reorder_links` 批量更新置顶/排序/权重 |
| `POST /api/categories` | admin/editor | 创建分类 |
| `PATCH /api/categories/:id` | admin/editor | 更新分类名称、图标、父级、权重、密码（只提交新密码） |
| `DELETE /api/categories/:id` | admin/editor | 调用 `delete_category_cascade` |
| `PUT /api/categories` | admin/editor | 分类管理弹窗整批同步，保护 `common` |
| `POST /api/categories/:id/verify` | public | 校验分类访问密码（带 `login_attempts` 限流），仅返回布尔结果 |
| `GET /api/config` | public | 返回规范化、清洗后的公开配置 |
| `PUT /api/config` | admin | 单次保存全部配置段；`zod` 校验并按规范键写回，递归剔除服务端密钥 |
| `POST /api/navigation/replace` | admin/editor | 调用 `replace_navigation` 事务替换链接与分类 |

- 链接 URL 只允许 `http`/`https`，服务端规范化补全；标题、长度、分类、图标字段用 `zod` 校验。
- 配置保存严格使用第 4.2 节规范键；`ai` 不接受 `apiKey/providers.*.apiKey`，`webdav` 不接受密码；清理未知/过期字段；写入后 `updated_at` 变化以驱动 ETag。
- 保存配置时若 `site`、`website`、`ui`、`search`、`ticker`、`weather`、`icon`、`ai`、`webdav`、`features` 部分缺失，合并已有值而不是清空其他配置。

### 6.4 图标与 Blob 接口

| 接口 | 权限 | 说明 |
| --- | --- | --- |
| `POST /api/upload/url` | admin/editor | 可选直传路径：校验扩展名/MIME，生成安全 UUID key，调用 `store.createUploadUrl`；有效期短，返回 `{ url, key, expiresAt }`；需实测大陆网络与 CORS |
| `POST /api/upload` | admin/editor | 主/兜底上传路径：multipart 文件或 URL 转存（≤2MB），服务端魔数校验后写入 Blob |
| `DELETE /api/upload?key=` | admin/editor | 删除 Blob 对象；校验 key 前缀/格式并确认全库无引用（检查 `links.icon`、`links.custom_icon_url`、`links.edgeone_blob_url`、`links.cloudflare_r2_url`、`favicon_cache.blob_key`、`settings.site.faviconUrl`、`settings.search.externalSources[].icon` 及 `settings.icon` 中可能保存的图标 URL）；永不删除 `/icons/*` |
| `GET /api/favicon?key=` | public | 从 Blob 强一致读取，`file-type` + `is-svg` 嗅探 MIME；`Cache-Control: public, max-age=31536000, immutable`；加 `X-Content-Type-Options: nosniff` 与 SVG CSP |
| `GET /api/favicon?domain=` | public | 先规范化域名并查 `favicon_cache` 表 → 命中则读取对应 Blob key 或 302 到 `/api/favicon?key=`；未命中按大陆友好策略抓取，写入新不可变 key 并 upsert 映射；`?domain=` 的 302/响应使用短缓存（如 `public, max-age=60, stale-while-revalidate=300`）或 `no-store`，不能使用永久 immutable；失败 302 到 `/favicon.ico`；按 `login_attempts` 做短窗口限流/负缓存 |
| `POST /api/links/:id/cache-icon` | admin/editor | 单条抓取域名图标写入 Blob 并更新链接 |
| `POST /api/icons/cache` | admin/editor | 批量缓存指定 `linkIds`（`p-limit`，单批 20–30 条，客户端循环分批） |
| `POST /api/blob-backup` | admin/editor | 使用独立 Blob 存储备份/恢复目录数据（禁止使用当前图标存储 `favicons`） |

安全与抓取细节：

- 不使用函数内 Referer 防盗链，避免缓存键/代理问题；如需防盗链在 EdgeOne 控制台 CDN/WAF 规则配置。
- `GET /api/favicon?key=` 与 `?domain=` 的缓存策略必须分开：Blob 写入统一采用**不可变新键**（如 `favicon/<safe-domain>-<hash8>.<ext>` 或 `uploads/<uuid>.<ext>`），每次重新抓取/缓存生成新 key、更新 `favicon_cache` 映射并更新 `links.icon`（随后安全清理无引用的旧 key），确保 `immutable` 缓存永远不会与原地覆盖冲突；domain 对应可变来源使用短缓存或 `302` 到新 key 地址，`302` 本身也需 `Cache-Control` 短 TTL/`no-store`，不能长期缓存重定向。
- `favicon_cache` 写入需与 Blob 写入/链接更新顺序一致：先写新 Blob key，再更新映射/链接，最后清理旧 key；失败时可短时回退到外部 URL 或 `/favicon.ico`，不得把未完成/失败结果写成永久成功缓存。
- 域名接口滥用防护：仅接受规范化 hostname（大小写/端口/IDN 处理）、限制匿名 domain 抓取频率并记录失败负缓存；禁止任意 IP、私网字面量、非法域名和超长字符串，避免被用来消耗 Blob/函数额度。
- 魔数嗅探：PNG/JPEG/GIF/WEBP/ICO/SVG；SVG 用 `is-svg` 识别并显式覆盖 `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`（不被 `secureHeaders()` 覆盖）；上传/转存的 MIME 不符时拒绝或删除。
- **SSRF 防护**：使用 `undici` 的 `fetch` + 自定义 `Agent`/`lookup`（或 `connect` 校验）在连接时固定 DNS 解析出的公网 IP，防 DNS 重绑定，且**保留原始域名做 TLS SNI 与证书主机名校验**（不得把 URL hostname 替换为 IP）；使用 `ipaddr.js` 拦截 private/loopback/link-local/unique-local/multicast/reserved/carrier-grade-NAT 及 IPv4-mapped IPv6；禁止非 HTTP(S) 协议；`redirect: 'manual'` 逐跳校验；限制最大重定向次数、超时（如 8 秒）和响应体大小（图标 ≤2MB，HTML ≤512KB/1MB）。
- HTML 解析：`htmlparser2` 解析 `<link rel="icon">`、`apple-touch-icon`、`icon`、`shortcut icon`，解析相对 URL；限制截断体积/字符集。
- 大陆友好顺序：目标站直连 HTML/`/favicon.ico` → 可配置国内/自定义源 → `faviconextractor`/`google` 兜底；不要在默认路径首先请求 Google。
- `createUploadUrl` 直传：签发的 Content-Type 必须与字段一致；仅对图片 MIME 开放；未使用或未保存链接的孤儿对象应提供管理员清理或在创建链接失败时补偿删除；若实测 CORS/连通性不稳定，默认关闭直传，仅保留函数上传。
- 单条/全量缓存：全量缓存由管理员显式触发，前端按 20–30 条分批循环并显示进度；跳过 `/icons/` 静态图标、已是 `/api/favicon?key=` 的 Blob 图标与用户上传类型；不在访客访问首页时自动全量抓取。

### 6.5 功能接口

#### AI（`openai` SDK）

- `POST /api/ai`，`zod` 校验 `{ action: 'describe' | 'suggest-category' | 'test', ... }`。
- 使用 `openai` SDK，通过 `baseURL` 对接 OpenAI 兼容端点；默认推荐大陆可直连服务（DeepSeek、通义千问、智谱、硅基流动等）；移除 `@google/genai`。
- 旧 `provider: 'google' | 'claude'` 配置不保证兼容：导入时映射为 `custom`，前端设置提示用户填写兼容 `baseUrl` 和模型；不再保留海外官方 SDK/协议适配。
- `test` 返回 `{ ok, provider, model, latencyMs, message }`，错误清洗；`AI_API_KEY` 仅从 `context.env` 读取，不落库、不回传。
- 服务端 AI `baseUrl` 为管理员配置，使用 `zod` + `ipaddr.js` 校验仅为 HTTP(S) 且拦截明显内网/回环/元数据地址；若 `openai` 客户端支持无侵入传入受控 `undici@^6` fetch 可一并启用，但不强行维护脆弱的 SDK 补丁。错误与日志不打印请求头/密钥。

#### WebDAV（`webdav` SDK）

- `POST /api/webdav`，操作 `check` / `upload` / `download`，使用 `webdav` 库，兼容坚果云、Alist、Nextcloud。
- 客户端不传密码；服务端从 `context.env.WEBDAV_PASSWORD` 读取；URL 为管理员配置，使用 `zod` + `ipaddr.js` 校验协议并拦截明显内网/回环/元数据地址（明确管理员仅配置可信服务地址的信任边界，避免强行魔改 `webdav` SDK）。未配置/失败返回明确错误，日志不输出密码或请求头。

#### 死链检测（`p-limit`）

- `POST /api/links/:id/health-check` 与 `POST /api/links/health-check`（批量限制数量，前端分批，`p-limit` 并发）。
- 使用与图标抓取相同的 `undici` + `ipaddr.js` 逐跳 SSRF 防护；首选 `HEAD`，405/不支持时回退 `GET`，拿到响应头后立即 `res.body?.cancel()`，超时 8 秒。
- 状态分类适配大陆网络：
  - `healthy`：2xx/3xx（重定向目标有效）
  - `dead`：404/410/明确 NXDOMAIN
  - `blocked`：403/429/503（Cloudflare/WAF/机房 IP 拦截）
  - `unreachable`：超时/连接重置（含海外站大陆出网受限）
- `settings.features.deadLinkCheckEnabled` 关闭时隐藏 UI 入口并在服务端拒绝检测；开启时显示四态，设置面板提供批量检测并标注大陆出网误报可能。

#### 扩展接口

- `POST /api/link`：校验 API Key 的 Write 权限；复用链接校验与 PG 写入。
- `DELETE /api/link/:id`：校验 API Key 的 Delete 权限；删除链接并清理未引用 Blob。
- `/api/storage`：GET 校验 Read 权限、POST 校验 Write 权限，底层读写 PostgreSQL 规范配置，不实现旧 KV，不返回密钥；兼容 Chrome / Firefox 扩展：`getConfig=true&readOnly=true` 返回包含 `categories` 的公开配置，`getConfig=links&category=<id>` 返回该分类链接数组，`saveConfig: 'links'` 按分类增量写入新链接。
- 扩展接口不依赖 Cookie，路由级 CORS 允许扩展来源与 `x-auth-password` 头。

### 6.6 错误与状态约定

- 401：未登录、会话过期/撤销、待认证令牌失效；响应错误码驱动前端清理认证态与双 Cookie。
- 403：权限不足、功能关闭、API Key 缺少所需权限、CSRF Origin 校验失败。
- 404：链接/分类/账号/Blob key 不存在。
- 409：唯一约束冲突、初始化已完成、重复账号、违反最后一个管理员保护。
- 429：登录/TOTP/分类密码限流、数据库存储满（`DATABASE_STORAGE_FULL`）、平台限流。
- 500/502/503：服务端/上游异常；统一中文信息，不泄露堆栈、SQL、密钥。

## 7. 前端架构与改造

### 7.1 数据层：React Query 接管缓存与回滚

- 新增 `src/api/client.ts`（`fetch` 薄封装：`credentials: 'include'`、`ApiError`、401 全局事件、ETag 透传）与按域模块：`auth.ts`、`catalog.ts`、`links.ts`、`categories.ts`、`config.ts`、`icons.ts`、`ai.ts`、`webdav.ts`、`health.ts`、`accounts.ts`。
- 新增依赖：
  - `@tanstack/react-query`
  - `@tanstack/query-sync-storage-persister`
  - `@tanstack/react-query-persist-client`（`PersistQueryClientProvider`）
- 配置：
  - `QueryClient` 默认重试、staleTime、gcTime；`createSyncStoragePersister` 使用 localStorage。
  - **只持久化公开 `['catalog']` 查询**（通过 `dehydrateOptions.shouldDehydrateQuery` 白名单/排除 `['auth', 'me']`、账号等），避免认证态或敏感信息落 localStorage。
  - Provider 挂载在 `App` / `AppProvider` 根部，明确替换原 `useDataSync` 初始化流程。
- 首屏：
  1. 读取持久化的 `['catalog']` 立即展示本地缓存（若存在）。
  2. 请求 `GET /api/catalog` 并携带 ETag；304 保持本地缓存并更新认证状态检查。
  3. 若 `catalog.meta.setupRequired === true`、存在标记 Cookie 或首次加载确认初始化，请求 `GET /api/auth/me`；`/me` 返回 `authenticated:false` 时清认证态并以 `/me.setupRequired` 覆盖 `catalog.meta.setupRequired`，避免 CDN 旧缓存导致闪回。`POST /api/auth/setup` 成功后 `onSuccess` 同样更新 `catalog.meta.setupRequired = false`。`/api/auth/me` 的无会话/失效会话响应为 200，不触发登录弹窗。
- mutation：链接/分类/配置写操作使用 `useMutation`，默认服务端成功才提交正式缓存；可做乐观更新并在 `onError` 完整回滚；`onSuccess` 更新返回实体或失效 `['catalog']`。UI 显示保存中/成功/失败状态，不能出现服务端 401 后仍显示“已保存”的本地假状态。
- 全局 401：`ApiError` 触发 `auth:expired` 事件，清理 `AuthContext`；服务端响应同时清除双 Cookie；前端清理 `favorite_has_session` 兜底，并打开登录弹窗。
- `mustChangePassword` 流程：登录或 `/api/auth/me` 返回 `user.mustChangePassword === true` 时，`AuthContext` 进入强制改密状态；`AuthModal` 直接显示修改密码界面，只允许 `POST /api/auth/password`、`GET /api/auth/me` 和退出；改密成功后更新用户状态、清 `mustChangePassword` 并关闭强制界面；期间禁止 Passkey/TOTP 设置等操作。
- 保留个人偏好键：`favorite_theme_preference`、`favorite_view_mode_preference`。
- 移除旧 `favorite_data_cache` 手写同步、旧 `/api/storage` 1+8 请求、`favorite_auth_token` 与 `x-auth-password`（扩展接口客户端除外）。

### 7.2 Context 与工具改造

- `src/hooks/useDataSync.ts`：删除或替换为 React Query 的 catalog/auth 初始化 hook；移除旧的 1+8 请求与写缓存逻辑。
- `AuthContext.tsx`：封装 `user`、`setupRequired`、`isAuthenticated`、`isCheckingAuth`、`mustChangePassword`、`login`、`completeTotpLogin`、`webauthnLogin`、`changePassword`、`logout`、`refreshAuth`、`clearAuth`；监听 401 事件；不保存任何 Token 到 localStorage。
- `LinksContext.tsx` / `CategoriesContext.tsx` / `ConfigContext.tsx`：退化为 React Query 缓存与 mutation 的薄包装；移除 `setLinksAndSync`、`setCategoriesAndSync`、`syncToKV`、`syncFromKV`。
- `src/utils/configManager.ts`：仅保留个人主题/视图模式偏好读写与公开配置缓存辅助。
- `services/iconService.ts`：默认图标策略改成大陆友好自动抓取；前端选项的 `google` 值保留数据兼容，但显示文案改为“自动获取网站图标”；不再把 Google API 作为默认首请求。
- `services/exportService.ts`：导出 HTML 兼容 `/icons/*` 与 `/api/favicon` 图标路径。
- `services/geminiService.ts`：改调 `/api/ai`，移除浏览器端 `GoogleGenAI`。
- `services/webDavService.ts`：不传输密码字段，调用 `/api/webdav`。

### 7.3 组件改造清单

- `src/components/layout/AppLayout.tsx`：接入 React Query mutation；`authToken` 改 `isAuthenticated`/`user`；破坏性操作走统一 `ConfirmDialog`；处理登录失效事件；不再调用 `useDataSync` 旧初始化（或改调新初始化 hook）。
- `src/components/layout/Header.tsx`：账号入口、退出按钮、保存状态；退出调用 `logout()`。
- `src/components/layout/Sidebar.tsx`：使用 `isAuthenticated` 与 `category.hasPassword`。
- `src/components/layout/MainContent.tsx`、`PinnedSection.tsx`、`CategorySection.tsx`：`authToken` → `isAuthenticated`；开关开启时显示 4 态健康状态；右键菜单透传。
- `src/components/link/LinkCard.tsx`：
  - 颜色提取只对同源图标（`/icons/*`、`/api/favicon?*`）复用已加载 `<img>`，监听 `onLoad` 后 canvas 取色；检查 `img.complete && naturalWidth > 0`。
  - 外部 URL 不设置 `crossOrigin="anonymous"`，避免源站无 CORS 导致图标加载失败；无法提取时降级 `generateColorFromText(link.title)`。
- `components/ContextMenu.tsx`：按权限与功能开关补充“缓存图标”“检测链接”等项。
- `components/LinkModal.tsx`：
  - 上传/转存调用 `/api/upload`（默认可靠）；如启用直传则走 `/api/upload/url` → PUT → 保存链接，并处理失败/孤儿提示。
  - 保留 6 个图标类型选项与历史字段；移除 KV 缓存逻辑；AI 辅助调用 `/api/ai` 并按 `hasApiKey` 提示。
  - 自动图标抓取使用 `/api/favicon?domain=`，不描述为“Google API 必须可用”。
- `components/SettingsModal.tsx`：
  - 保存改为单次 `PUT /api/config`，字段按规范化模型读写：`site` 独立于 `ai`；`ui.defaultViewMode` 唯一来源。
  - AI 区域提供 OpenAI 兼容 provider 预设与“测试连接”；`AI_API_KEY` 输入框展示服务端已配置状态，不回显明文。
  - 图标区域提供“一键全量缓存”进度、统计与“迁移历史图标”；提示不会自动抓取全部。
  - 死链检测区域提供开关与“检测全部链接”，提示 `unreachable/blocked` 不等于链接失效。
  - 增加“账号与安全”入口；`passwordExpiry` 明确 `permanent` 上限。
- `components/AuthModal.tsx`：首次管理员初始化、用户名+密码、TOTP/恢复码、Passkey 登录；登录成功若 `mustChangePassword` 为 true，直接切换为强制修改密码界面（旧密码+新密码+确认），不能先关闭弹窗；去掉“部署时 PASSWORD”旧文案。
- `components/CategoryAuthModal.tsx`：调用 `/api/categories/:id/verify`，不读取明文密码。
- `components/CategoryActionAuthModal.tsx`：修复动态 Tailwind 类名拼接，使用显式类名映射；移除旧部署密码文案，按新权限流程调用验证接口或删除冗余路径。
- `components/CategoryManagerModal.tsx`：按 `hasPassword` 显示锁；只提交新密码；保存调用统一 API；删除文案与后端迁移到 `common` 的行为一致。
- `components/BackupModal.tsx`、`components/ImportModal.tsx`：
  - 图标还原走 Blob 上传接口（默认 multipart，必要时直传）；恢复/导入走 `/api/navigation/replace` 与 `PUT /api/config`。
  - 导出 JSON 基于当前公开配置，包含必要公开字段，不包含 AI/WebDAV 密钥。
  - WebDAV 不再传输/保存密码；输入位置保留并提示由 `WEBDAV_PASSWORD` 环境变量配置。
  - 删除/恢复确认使用自定义确认弹窗。
- 新增 `src/components/account/AccountSecurityModal.tsx`：修改密码、TOTP 绑定/关闭（`qrcode.react` 展示二维码与密钥）、恢复码重生成、Passkey 添加/命名/删除、当前会话退出。TOTP setup、Passkey 注册与删除必须显示当前密码确认输入并提交服务端重新校验；`mustChangePassword` 状态只显示改密流程，禁止绑定 TOTP/Passkey。
- 新增 `src/components/account/AccountManagerModal.tsx`：管理员账号列表、创建账号、角色、禁用/启用、重设密码、重置 2FA/Passkey、删除非当前/最后管理员保护。
- 新增 `components/ConfirmDialog.tsx`：基于 `@radix-ui/react-alert-dialog`，全站替换 `window.confirm`/`window.alert`，支持危险态、异步 loading、键盘/焦点可访问性。
- `components/WeatherDisplay.tsx`、`components/MastodonTicker.tsx`：维持现有客户端展示；设置界面注明其密钥属于公开配置。
- `types.ts`：
  - 增加 `SiteConfig`；`AIConfig` 移除 `websiteTitle/navigationName/sidebarNavigationName/faviconUrl` 和 `apiKey`，只保留 provider/baseUrl/model/hasApiKey；品牌字段迁到 `SiteConfig`。
  - `AIProvider` 更新为 OpenAI 兼容预设或 `custom`；旧值只用于迁移脚本。
  - `Category` 增加 `hasPassword?`，不保留明文密码；`LinkItem` 增加 4 态健康字段；`WebDavConfig` 移除密码字段并加 `hasPassword?`；新增 `AuthUser`（含 `mustChangePassword`）、`AccountSummary`、`PasskeyCredential`、`TOTPStatus`、`FeatureConfig` 等。
- `src/hooks/useSearch.ts`：`defaultEngine` 使用种子规范化后的 `bing`；当外搜模式缺少有效引擎时的 fallback 从 `google` 改为 `bing`，避免默认打开大陆不可用搜索。
- `src/constants/index.ts`：移除 `AUTH_KEY`、旧 API、旧 `CORS_HEADERS`；`DEFAULT_ICON_CONFIG.source` 与 `SEARCH_ENGINES` 按大陆可用性调整，默认搜索不再指向不可用引擎。

## 8. 样式与性能要求

- 保持现有侧边栏、头部、三种视图模式、分类/置顶区域、全部弹窗及 `src/hover-card.css` 悬停模糊效果；新增界面复用同一设计语言。
- 首屏链路：
  - 静态 HTML/JS/CSS 与 `/icons/*` 命中 EdgeOne 国内 CDN 长缓存。
  - `/api/catalog`：React Query 持久化 + ETag/304；CDN 缓存必须在真实环境验证命中，未命中时明确降级，不虚假宣称 `s-maxage` 生效。
  - 匿名访客只在需要初始化或存在标记 Cookie 时请求 `/api/auth/me`。
- 热/冷函数物理拆分降低首屏冷启动包体积；辅助模块不注册路由。
- `LinkCard` 不重复请求图标，外部图标不因 CORS 失败。
- 批量图标/死链任务前端分批 + 后端并发控制，确保低于默认/配置的 `maxDuration`；批量接口不依赖 120 秒上限的偶然配置。
- 数据库索引覆盖主要查询；`sessions.last_seen_at` 节流更新；清理函数有实际触发入口。
- 图标代理和 Blob 读取消耗 Cloud Functions 调用/数据传输与 Blob 操作额度；监控配额，避免把全量自动抓取放在访客路径。

## 9. 构建、配置与文件变更

### 9.1 `package.json`

移除：

- `@vercel/kv`
- `@google/genai`
- `uuid`（改用 `crypto.randomUUID()`）
- 核查无引用依赖（如 `buffer`）

升级：

- `@edgeone/pages-blob` → `^0.0.21`

新增：

- `@edgeone/makers-pg@^0.0.2`
- `hono`
- `zod`
- `jose`
- `otpauth`
- `qrcode.react`
- `@simplewebauthn/server`（锁定 Node 20 兼容版本）
- `@simplewebauthn/browser`
- `file-type`
- `is-svg`
- `ipaddr.js`
- `undici@^6`
- `htmlparser2`
- `p-limit`
- `openai`
- `webdav`
- `@tanstack/react-query`
- `@tanstack/query-sync-storage-persister`
- `sql.js`（开发依赖，仅 `scripts/seed.mjs` 读取 SQLite 格式 `.migration/seed.sql` 使用，不进入云函数/前端 bundle）
- `@tanstack/react-query-persist-client`
- `@radix-ui/react-alert-dialog`

脚本/配置修正：

- `engines.node` 从 `>=18.0.0` 更新为 `>=20.0.0`，与云函数运行时一致。
- `format` 脚本覆盖 `src/`、`components/`、`services/`、`cloud-functions/` 等实际目录。
- 可选 `tsconfig.functions.json`（`checkJs`）校验云函数 JS；不改变云函数入口必须导出 `onRequest` 的约定。

### 9.2 `edgeone.json`

- 移除旧 `functionsDirectory: "functions"`（使用默认 `cloud-functions`）。
- 配置 PostgreSQL migrations：`integrations.postgres.migrations: "db/migrations"`。
- SPA `rewrites`：依据当前官方/控制台 schema 使用并实测 `{"source":"/*","destination":"/index.html"}`（旧文档的 `"/(.*)"` 作为待验证差异），确保不拦截 `/api/*`、`/icons/*` 和真实静态资源。
- `headers`：
  - `/icons/*`：`Cache-Control: public, max-age=31536000, immutable`。
  - `/assets/*`：`Cache-Control: public, max-age=31536000, immutable`（Vite hash 资源）。
  - 不配置静态 `/api/*` CORS headers。
  - 可配置 `index.html` `Cache-Control: no-cache`/短缓存，确保新版本发布后尽快更新。
- Cloud Functions 地域：免费版使用默认广州，不强行写地域字段；付费版依据实际平台 schema 配置并验证。
- 可选/按需设置顶层 `cloudFunctions.maxDuration`（例如 30–60，低于 120 上限；避免使用旧兼容嵌套字段 `cloudFunctions.nodejs.maxDuration`），并让批量任务控制在默认限制内。
- 不配置定时任务。

### 9.3 `vite.config.ts`

- `base: process.env.EDGEONE_PREVIEW_ASSET_PREFIX || '/'`。
- 保留现有别名、输出目录 `dist`、分包；确保客户端 bundle 不含任何服务端环境变量或密钥。

### 9.4 新增与删除文件

新增：

- `db/migrations/0001_init.sql`（仅 DDL/RLS/GRANT/RPC）
- `scripts/seed.mjs`（一次性种子导入）
- `public/icons/`（535 个静态图标）
- `cloud-functions/api/catalog.js`
- `cloud-functions/api/favicon.js`
- `cloud-functions/api/auth/[[default]].js`
- `cloud-functions/api/[[default]].js`
- `cloud-functions/api/_shared/`（`_db.js`、`_schemas.js`、`_http.js`、`_ssrf.js`、`_blob.js`、`_ai.js`、`_webdav.js`、`_health.js`）
- `src/api/client.ts`、`auth.ts`、`catalog.ts`、`links.ts`、`categories.ts`、`config.ts`、`icons.ts`、`ai.ts`、`webdav.ts`、`health.ts`、`accounts.ts`
- `src/components/account/AccountSecurityModal.tsx`
- `src/components/account/AccountManagerModal.tsx`
- `components/ConfirmDialog.tsx`
- `.env.example`
- `tsconfig.functions.json`（可选）

删除（使用 `trash-cli`）：

- `functions/` 旧 Edge Functions 目录（含 `functions/api/debug.js`）
- `api/` 旧 Vercel API 目录
- `vercel.json`
- `public/_routes.json`
- `src/utils/kvMock.ts`
- 无引用后清理 `src/utils/security.ts` 等旧工具
- `.cloudflare/` 构建残留
- `.migration/`（种子导入与图标核对完成后删除）

不修改：

- 现有部署配置
- `.git/config`、remote、pushurl
- `.dev.vars`（保持忽略，不提交）

## 10. 实施阶段与顺序

> **分批落地建议**：避免一次性改动面过大。可将核心主干作为第一批先上线（阶段 0 平台验证 → `0001_init.sql` + 一次性种子 + 535 `/icons/*` → `api/catalog.js` 304 快路径 + `api/favicon.js` + 账号/2FA/Passkey + 内容 CRUD + 函数上传 + React Query + ConfirmDialog）；将 `createUploadUrl` 直传、Blob `catalog.json` 快照（仅当 CDN 未缓存函数响应时启用）、批量死链检测/全量图标缓存等作为第二批稳定后补齐。

### 阶段 0：基线冻结与平台验证

- 记录 `pnpm type-check` 既有错误基线。
- 核对 3 条置顶 `pinnedOrder`、535 图标引用、5 条降级链接、6 条上传链接。
- 核对 `.migration/seed.sql` 8 个 settings 键及规范化映射；确认 `.dev.vars` 键名（不输出值）。
- **平台验证 gate**：
  - 真实 Makers 环境验证 Hono `onRequest` 包装、静态/动态路由优先级、`api/catalog.js` 与 `api/favicon.js` 不被 catch-all 抢走。
  - 验证 `/api/catalog` 的 CDN 缓存与 gzip/brotli 压缩是否生效（重复请求响应头/实际命中与体积）。
  - 验证 `createUploadUrl` 大陆请求 CORS、PUT、Content-Type 行为；不通过则关闭直传、保留函数上传。
  - 验证当前 `edgeone.json` 地域 key、SPA rewrite 语法、`maxDuration` 默认值。
  - 确认 `context.clientIp` 与真实请求 IP 获取方式。
  - 确认 Node 20 下所有新增依赖可用。
- 确认现有部署配置与 Git 配置未改动。

### 阶段 1：数据库、一次性种子与静态图标

- 编写 `db/migrations/0001_init.sql`（含规范化 settings、账号/会话/TOTP/Passkey/挑战/限流/健康表、索引、RPC）。
- 在真实 `ap-guangzhou` PG 实例验证 DDL 与 RPC 无网关 `HTTP 566` 错误。
- 编写并执行一次 `scripts/seed.mjs`（冻结/导出最新旧数据、环境变量仅本地、不输出密钥），写入 `seed_meta`。
- 复制 535 个图标到 `public/icons/` 并核对引用一致。

### 阶段 2：Cloud Functions

- 实现 `_shared/`（`_db.js`、`_schemas.js`、`_ssrf.js`、`_blob.js`、`_http.js` 等），`_ssrf.js` 使用 `undici@^6` 钉住 DNS + `ipaddr.js` 严格保护公开 URL 抓取（Favicon、URL 转存、死链检测）；AI/WebDAV 使用 `zod` + `ipaddr.js` 校验非内网地址。
- 实现 `api/catalog.js` 与 `api/favicon.js` 热路径：catalog 从 `catalog_state` 生成 ETag/304、setupRequired meta、条件 CDN 缓存；favicon Blob 强一致、`file-type`/`is-svg`、`favicon_cache` 域名映射、大陆直抓、SVG CSP、区分 domain/key 缓存、域名抓取限流与负缓存。
- 实现 `api/auth/[[default]].js`：Hono `onRequest` 包装、`jose` 短期 HttpOnly Cookie、`otpauth`、`@simplewebauthn/server`、密钥派生、全量第一方写接口 fail-closed CSRF、限流、事务 RPC 账号变更、最后管理员保护、恢复码和 TOTP 防重放、强制改密拦截、Passkey/TOTP 敏感操作重新校验密码。
- 实现 `api/[[default]].js`：内容 CRUD、配置规范化与清洗、上传（默认 multipart + 可选直传）、`openai`、`webdav`、`p-limit` 死链检测、扩展接口。
- 用 `makers dev` 或真实预览验证路由、Blob、PG 环境变量和 Node 20。

### 阶段 3：前端数据层

- 安装并挂载 React Query + persist client/provider，只持久化公开 catalog。
- 新增 `src/api/*`；实现 setupRequired + 标记 Cookie 的 `/api/auth/me` 条件请求、`/me` 200 无会话语义、401 双 Cookie 清理、全局登出与 `mustChangePassword` 强制改密流程。
- 重构 `AuthContext`、`LinksContext`、`CategoriesContext`、`ConfigContext`、`configManager`；移除 `useDataSync` 旧逻辑。
- 统一 `SiteConfig`、规范化 `settings` 读取/保存、搜索默认 `bing` 及外搜 fallback。

### 阶段 4：前端组件与新增能力

- 改造布局、`LinkCard`（安全颜色提取）、`ContextMenu`、`LinkModal`（默认上传兜底 + 可选直传）、`SettingsModal`（site/ai 分离、连接测试、图标缓存、死链开关）、`AuthModal`、`CategoryAuthModal`、`CategoryActionAuthModal`、`CategoryManagerModal`、`BackupModal`、`ImportModal`。
- 新增 Radix `ConfirmDialog`、`AccountSecurityModal`（qrcode.react + Passkey）、`AccountManagerModal`。
- 改造 `geminiService`、`webDavService`、`iconService`、`exportService`、`types.ts`、`src/constants/index.ts`。

### 阶段 5：构建与部署配置

- 更新 `package.json`、`edgeone.json`、`vite.config.ts`、`.env.example`（含 `APP_ORIGIN`）。
- 统一 `.node-version` 与 `.nvmrc` 为 22.x。
- 更新 `README.md`：Web 控制台 + GitHub 推送自动部署、广州区域、免费配额、一次性种子、切流、`APP_ORIGIN`、账号初始化/2FA/Passkey、大陆默认搜索与 AI 兼容说明。
- 确认现有部署配置未修改。

### 阶段 6：清理与验证

- 使用 `trash-cli` 清理旧目录与残留。
- 全局搜索确认无 `@vercel/kv`、`@google/genai`、`FAVORITE_KV`、`favorite_auth_token`、旧 `x-auth`（扩展接口外）、Cloudflare Access 引用。
- 运行 `pnpm type-check`、`pnpm build`、静态检查，按第 11 节验收。

## 11. 验证与验收

### 11.1 静态检查

- `pnpm install`、`pnpm type-check`、`pnpm build` 通过。
- 构建产物不含 `FAVORITE_SECRET_KEY`、`AI_API_KEY`、`WEBDAV_PASSWORD`、`COOKIE_SECRET`、`DEV_ADMIN_TOKEN`、API Key 明文。
- 源码无 Cloudflare Access、`@vercel/kv`、`@google/genai` 残留。
- 现有部署配置与 Git 配置未变更。
- Hono 云函数入口在真实 Makers 构建中被识别，无未导出 `onRequest` 路由丢失。

### 11.2 数据与迁移

- `0001_init.sql` 重复执行无错误、无 `HTTP 566`。
- `catalog_state.version` 初始化行（`id = 1`）存在，触发器覆盖 links/categories/settings 的增删改与 users 的增删（`UPDATE users` 如 `last_login_at` 不触发），修复健康状态或删除链接/分类后 `GET /api/catalog` ETag 必变。
- 一次性种子导入：28 分类、540 链接、settings 规范化正确（site 独立、ticker 驼峰、ui 唯一视图来源、website.passwordExpiry 默认、search 默认 `bing`、icon/weather 默认）；链接 categoryId 非法时迁移到 `common`；删除的旧链接再次部署不复活；`scripts/seed.mjs` 在 Node 20 下可用（`sql.js`），无需 Node 22 `node:sqlite`。
- 535 个静态图标可访问；5 条降级链接与 6 条历史上传链接完整。
- RLS：`anon`/`authenticated` 无法直接读写，仅 `service_role` 可访问。
- RPC：`setup_initial_admin` 并发只成功一次；`consume_auth_challenge`、`consume_recovery_code`、`consume_totp_step` 原子且并发不重复消费。

### 11.3 API 行为

- `/api/catalog` 返回规范化公共数据、`meta.setupRequired`、基于 `catalog_state.version` 的 ETag/304（删除链接/分类、健康状态变化及完成初始化后 ETag 必须变化）、无 `Set-Cookie` 与密钥；实测 CDN 命中与 gzip/brotli 情况并记录结论。
- 首次初始化管理员成功、第二次 409；无标记但 `setupRequired=true` 时前端仍进入初始化；`/api/auth/me` 返回 `authenticated:false` 时覆盖缓存的 setupRequired，初始化成功后刷新不闪回初始化页。
- `/api/auth/me` 无会话/失效会话始终返回 200 并清双 Cookie；受保护接口失效会话返回 401；公开页不会弹出登录框。
- 所有第一方非 GET 接口在无 Origin、跨域 Origin、`null` 或不匹配 Origin 时返回 403（包括 login/setup/webauthn/logout）；扩展路由带 `chrome-extension://` 或 `moz-extension://` Origin 且使用 API Key 时不被 Cookie CSRF 误拦。
- 密码、TOTP 2FA（防重放 + 失败达阈值清除 `login_pending` Cookie）、恢复码（一次性）、Passkey（含 counter=0 同步凭据）注册/登录/删除、退出全部通过；TOTP setup、Passkey 注册/删除缺少当前密码重验证时被拒绝。
- TOTP 待认证 HttpOnly Cookie、待验证过期、`totp_setup` JWE `sub`/`purpose` 校验与清理、401 双 Cookie 清除（且双 Cookie `Max-Age` 一致）行为正确。
- 最后一个管理员不能被删除/禁用/降级；禁用/降级/重置因子/重设密码通过事务 RPC 立即撤销目标会话；临时密码响应 `no-store`；`must_change` 状态下其他受保护接口返回 `403 PASSWORD_CHANGE_REQUIRED`，前端强制改密界面可完成并恢复；`must_change` 状态禁止 TOTP/Passkey 设置。
- `editor` 不能调用管理员接口；会话失效 401 后前端清理认证态；扩展接口不依赖 Cookie。
- `createUploadUrl` 在真实大陆网络/CORS 下测试；不通过则自动使用函数上传路径。上传魔数校验、SSRF 钉住 DNS 且保留 TLS SNI、SVG CSP（不被 `secureHeaders()` 覆盖）、不可变版本化 key 与全字段引用计数删除正确。
- `favicon_cache` 映射：`/api/favicon?domain=` 命中表后返回/302 到正确 key；301/302 短缓存或 no-store；重新抓取生成新 key 并更新映射；删除 Blob 时检查 `favicon_cache` 引用；域名抓取限流、规范化与负缓存生效。
- AI/WebDAV 服务端配置经 `zod` + `ipaddr.js` 拦截明显内网/回环/元数据地址；日志不泄露密钥/密码。
- 大陆友好 Favicon 抓取不依赖 Google 即可获取国内站图标。
- AI 测试兼容国内 OpenAI 兼容端点且不泄密；旧 google/claude 配置被迁移为 custom 并提示。
- 死链检测关闭时隐藏/拒绝；开启时四态分类准确；批量任务在 `maxDuration` 内完成。
- 扩展接口 API Key 哈希校验、Read/Write/Delete 权限隔离且不依赖 Cookie；接口字段与真实扩展请求一致。

### 11.4 界面与交互

- 桌面/移动端布局、三种视图模式、暗色模式、悬停与颜色效果保持原样；外部图标不因 `crossOrigin` 加载失败。
- 全站无浏览器原生 `confirm`/`alert`，均走 Radix `ConfirmDialog`。
- 保存/删除/排序/备份恢复有清晰 loading、成功、失败、回滚反馈；401 不会显示假保存状态。
- 首次管理员初始化、登录、2FA、恢复码、Passkey、账号管理、安全中心界面风格一致且可访问。
- 默认搜索不再指向大陆不可用引擎（规范化默认 `bing`，外搜 fallback 为 `bing`）；LinkModal 图标文案不宣称必须依赖 Google。
- 强制改密界面可完成并恢复；TOTP/Passkey 设置前显示当前密码确认输入；账号禁用/降级后目标用户即时失效。

### 11.5 部署后验证

- Makers 控制台构建成功，GitHub 推送触发部署正常；现有部署配置未改。
- PostgreSQL 与 Cloud Functions 位于默认广州/匹配区域，`FAVORITE_*` 注入正常。
- 正式已备案 HTTPS 域名绑定并配置 `APP_ORIGIN`；Passkey/TOTP 正常。
- `/api/catalog` 二次请求命中浏览器缓存/304 或实测 CDN；`/icons/*` 长缓存命中。
- 监控免费版配额：PG 100 MB/7 天暂停、Blob 1 GB/操作/传输、Cloud Functions 100 万次/5 GB 数据传输。
- 数据库暂停恢复、密钥缺失 fail-closed、限流清理与错误日志符合运维文档。

## 12. 风险与应对

1. **广州节点无法直连海外 API**：Favicon 直抓优先并允许配置国内源；AI 只支持 OpenAI 兼容大陆源或中转；死链区分 `unreachable/blocked` 防止误删。
2. **Passkey 依赖正式已备案 HTTPS 与 `APP_ORIGIN`**：生产强制配置；预告警/预览域单独配置 Origin；保留 TOTP + 恢复码兜底；已绑定 Passkey 在域名变更后需重新注册，文档说明。
3. **Blob API/SDK 行为与配额**：Blob 非公网 CDN；`/api/favicon` 代理会消耗函数调用/数据传输；保留静态图标、显式缓存、监控；若 `Store.set` 不支持 contentType，使用 `file-type`/`is-svg` 嗅探 + `nosniff` + CSP；`createUploadUrl` 需实测 CORS 与 Content-Type 并要求大陆浏览器 PUT 正常。
4. **`COOKIE_SECRET` 是根密钥**：分散派生用途；缺失/过短 fail-closed；变更会导致 TOTP/JWE 不可解密，文档说明并规划后续版本化密钥。
5. **网关 SQL 限制**：所有 DDL/RPC 在真实 Makers PG 验证，避免顶层 CTE/不受支持语句。
6. **免费版配额与暂停**：DB 100 MB/7 天暂停、Blob/函数操作及传输额度；节流写入、清理、静态图标、避免自动全量抓取、监控并记录恢复步骤。
7. **CDN 缓存函数响应未验证**：把 CDN 命中作为验证 gate；未命中时以 React Query 持久化 + ETag/304 + Blob 快照兜底，不假设 `s-maxage` 必然生效。
8. **分类锁与公开配置边界**：分类锁为 UI 级；天气/Memos Key 随公开配置下发；界面提示和文档说明，如需真正保密需后续服务端代理/私有接口。
9. **文档 schema 差异**：地域字段、SPA rewrite、maxDuration 默认值在真实控制台/预览验证，不硬编码猜测。
10. **Node 22 构建 vs Node 20 运行时**：安装后 Node 20 smoke test 所有依赖与 Hono 入口。
11. **迁移窗口数据丢失**：冻结旧写入/导出最新 KV 后再导入一次种子，确认 `seed_meta` 与切流顺序。
12. **旧类型检查错误**：阶段 0 记录基线，改造时一并修复，最终 `pnpm type-check` 通过。

## 13. 完成标准

- 旧 Edge Functions、KV、Vercel API、Cloudflare Access、`@google/genai` 依赖与残留已清理。
- 默认广州 PostgreSQL/Cloud Functions + Blob + 热冷分离 Cloud Functions 接管数据与图标；Hono 入口真实可部署。
- `GET /api/catalog` 规范化公共数据、ETag/304、`setupRequired`；认证态条件请求正确；React Query 持久化仅限公开目录；CDN 缓存经真实测试并记录。
- 成熟库替换完成：`hono`、`zod`、React Query/persist client、Radix AlertDialog、`file-type`/`is-svg`、`undici`/`ipaddr.js`、`htmlparser2`、`p-limit`、`openai`、`webdav`、`jose`、`otpauth`、`qrcode.react`、`@simplewebauthn/*`。
- 账号系统可用：原子初始化、多账号 RBAC、最后管理员保护、TOTP 2FA、一次性恢复码、Passkey（counter=0 兼容）、双 Cookie 登出/401 清理。
- 一次性种子与 deploy-time DDL 分离，设置模型统一，默认搜索/图标/AI provider 适配大陆用户。
- 静态图标、Blob 上传/缓存/删除、四态死链检测、AI 测试、自定义确认弹窗、写操作回滚与失败反馈全部可用。
- UI 样式与现有界面一致；外部图标不因 CORS 挂掉。
- `pnpm type-check`、`pnpm build` 通过；Web 控制台 + 现有部署配置可自动部署。
