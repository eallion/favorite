# 蜗牛个人导航 (favorite)

**一个运行在 EdgeOne Makers 上的现代化云端导航 / 书签管理页面。**

前端使用 React 19 + TypeScript + Vite + Tailwind CSS 4，服务端使用 EdgeOne Makers Cloud Functions + PostgreSQL + Blob，支持访客浏览、账号登录、多账号权限、TOTP、Passkey、图标管理、死链检测、版本化备份与浏览器扩展。

![favorite Screenshot](screenshots/preview.png)

## ✨ 功能特性

- **全分类锚点页面**：所有分类同屏展示，侧边栏一键跳转，支持多级分类与默认展开深度
- **置顶与视图**：置顶网站区域、简约 / 详细 / 应用三种视图、深色 / 浅色主题
- **搜索**：默认站内搜索，可切换站外搜索引擎，支持添加多个自定义搜索引擎
- **链接管理**：添加、编辑、删除、拖拽排序、批量编辑、批量删除、右键菜单
- **分类管理**：多级分类、分类图标、分类访问密码、分类排序
- **图标来源**：支持 EdgeOne Makers Blob、自动获取、Favicon Extractor、DuckDuckGo、IconHorse、Favicon.im、Yandex、Google Favicon V2、Bitwarden、自定义图片 URL、自定义 API
- **图标缓存**：自动获取 URL 图标时写入 EdgeOne Blob；设置面板仍可手动缓存已有链接的外部图标，默认优先使用链接卡片自身的图标设置，可勾选全局来源覆盖
- **图标连通性检测**：在设置面板手动检测各图标来源的连通性与延迟
- **死链检测**：区分正常、已失效、被拦截、不可达四种状态；支持连续失效达到阈值后自动隐藏，也支持右键手动隐藏 / 取消隐藏
- **隐藏链接**：访客前台不展示隐藏链接，登录用户可见并带“已隐藏”标记，便于管理
- **账号与安全**：管理员 / 编辑角色、启用禁用、重置密码、重置二次验证、TOTP 两步验证、一次性恢复码、Passkey 登录、头像上传
- **数据备份**：EdgeOne Makers Blob 版本化备份、WebDAV 云同步、JSON 备份导入导出、Chrome 书签 HTML 导入
- **存储清理**：查看 EdgeOne 存储用量，一键清理未引用 Blob、失效缓存、过期会话与登录记录
- **AI 辅助**：API 配置与 Key 保存在 EdgeOne 后台，由已登录用户的浏览器直连 Claude / OpenAI / Gemini / Grok / DeepSeek / OpenAI 兼容端点，自动填写描述、建议分类，支持连接测试与模型列表
- **小组件**：Mastodon / Memos 滚动 Ticker、实时天气
- **浏览器扩展**：Chrome / Firefox 扩展通过 API Key 调用接口添加链接

## 🧩 浏览器插件

- [eallion/chrome-extension-favorite](https://github.com/eallion/chrome-extension-favorite)
- [eallion/firefox-extension-favorite](https://github.com/eallion/firefox-extension-favorite)

[![](screenshots/ChromeStore.png)](https://chromewebstore.google.com/detail/nepjakfedadjkpjpideoaobngonilmoi) [![](screenshots/FirefoxAddon.png)](https://addons.mozilla.org/zh-CN/firefox/addon/favorite-assistant/)

插件通过 `POST /api/link` 或 `/api/storage` 添加链接，使用在「设置 → 账号与安全 → API Key」中创建的 API Key，并放入扩展的“访问密码”栏，通过 `x-auth-password` 请求头校验。API Key 支持 Read / Write / Delete 权限，默认 Read + Write；`/api/storage` 同时兼容 Chrome 与 Firefox 扩展的分类读取、链接读取和保存请求。

## 🏗️ 技术架构

#### 前端

- React 19 + TypeScript + Vite + Tailwind CSS 4
- React Query 负责缓存、持久化与失败回滚
- 拖拽：`@dnd-kit`；确认弹窗：`@radix-ui/react-alert-dialog`
- 图标：`lucide-react`；二维码：`qrcode.react`

#### 服务端

- **EdgeOne Makers Cloud Functions（Node.js 20+）**
- **PostgreSQL**：链接、分类、配置、账号、会话、挑战、限流、健康状态
- **Blob**：图标、上传文件、版本化备份
- 路由：`hono`；校验：`zod`；Passkey：`@simplewebauthn/*`；TOTP：`otpauth`
- 安全：scrypt 密码哈希、会话 Token 哈希、TOTP 密钥 AES-256-GCM 加密、SSRF 防护、登录限流、Origin 校验

```
┌──────────────────────────────────────────────┐
│               Browser (Client)               │
│  React 19 + TypeScript + Tailwind CSS 4      │
│  React Query 缓存 + localStorage 持久化       │
└──────────────────┬───────────────────────────┘
                   │ fetch（Cookie 会话）
┌──────────────────┴───────────────────────────┐
│        Cloud Functions (Node.js 20+)         │
│  /api/catalog      公共目录（ETag / 304）     │
│  /api/favicon      Blob 图标与域名抓取        │
│  /api/auth/*       账号、TOTP、Passkey        │
│  /api/*            内容 CRUD、配置、AI、备份  │
└──────────────────┬───────────────────────────┘
                   │
┌──────────────────┴───────────────────────────┐
│  PostgreSQL（结构化数据） + Blob（图标/备份）  │
└──────────────────────────────────────────────┘
```

## 🚀 部署（推荐：EdgeOne Makers 控制台）

部署入口：<https://console.tencentcloud.com/edgeone/makers>

推荐使用控制台绑定 GitHub 仓库，推送代码后自动构建与部署。以下步骤按全新项目从零部署编写。

### 0. 准备工作

- 一个 GitHub 仓库，包含本项目代码
- 一个 EdgeOne Makers 项目
- 如需使用自定义域名，准备已备案域名（Passkey 需要 HTTPS 正式域名）
- 本地可选安装 Node.js 22.x 与 pnpm 8+，用于运行种子脚本或本地开发

### 1. 导入 Git 仓库

1. 登录 EdgeOne Makers 控制台，绑定 GitHub 账号并授权访问本仓库。
2. 选择「导入 Git 仓库」，选中本项目仓库。
3. 按下表填写构建配置：

| 配置项 | 值 |
| --- | --- |
| 根目录 | `./` |
| 框架预设 | `Vite` |
| 安装命令 | `pnpm install` |
| 构建命令 | `pnpm build` |
| 输出目录 | `dist` |
| Node.js 版本 | `22.x` |

`edgeone.json` 已配置 SPA 重写、静态资源缓存头、Cloud Functions 最大执行时间与 PostgreSQL 迁移目录，无需额外修改。

### 2. 创建并绑定 PostgreSQL

1. 在控制台进入「存储 → PostgreSQL」，创建数据库。
2. 地域选择广州（`ap-guangzhou`，创建后不可修改）。
3. 进入数据库详情 →「项目绑定」，选择本项目，变量前缀填写 `FAVORITE`，点击绑定。
4. 绑定完成后重新部署一次，平台会注入 `FAVORITE_URL`、`FAVORITE_PUBLISHABLE_KEY`、`FAVORITE_SECRET_KEY`。

> 本项目所有数据库对象统一使用 `favorite_` 前缀（表、函数、索引、序列、触发器），以支持与其他项目共用一个 PostgreSQL。修改前缀时必须同步修改 `db/migrations/`、云函数、`scripts/seed.mjs` 与文档。

`edgeone.json` 已声明：

```json
{
  "integrations": {
    "postgres": {
      "migrations": "db/migrations"
    }
  }
}
```

部署时会自动按顺序执行 `db/migrations/` 下的幂等 SQL：

- `0001_init.sql`：初始化 `favorite_` 前缀表、索引、RLS、目录版本触发器与服务端 RPC
- `0002_user_avatar.sql`：账号头像字段
- `0003_link_hidden_health_count.sql`：链接隐藏字段、连续死链计数与相关 RPC 更新
- `0004_api_keys.sql`：扩展 API Key 表、权限字段与 RLS

迁移失败时，先查看部署日志中的 SQL 错误；修复后重新部署即可，迁移脚本可重复执行。

### 3. 配置 Blob 存储

1. 在控制台进入「存储 → Blob」，确认或创建名为 `favicons` 的存储，用于图标上传与手动缓存。
2. 如需使用 EdgeOne 存储备份，再创建备份存储，默认名称为 `favorite-backups`；也可以在「设置 → 数据备份」中填写其他名称。
3. 备份存储不能与图标存储 `favicons` 同名，否则服务端会拒绝。
4. 如需通过环境变量指定默认备份存储，可配置 `BLOB_BACKUP_STORE`（可选）。

说明：

- 图标 Blob 通过 `/api/favicon?key=` 代理读取，不直接暴露 Blob 对象地址。
- 在添加 / 编辑链接时自动获取 URL 图标会写入 Blob；设置面板仍可手动缓存已有链接的外部图标。访客访问、保存设置或定时任务不会自动写入 Blob。
- 备份文件写入 `backups/<version>.json`，并维护 `backups/index.json` 版本索引。

### 4. 配置环境变量

在「项目设置 → 环境管理 → 生产」中配置以下变量。环境变量修改只对新的部署生效，保存后需要重新部署。

| 变量 | 说明 | 必填 |
| --- | --- | --- |
| `DEV_ADMIN_TOKEN` | 首次创建管理员使用的初始化令牌，建议至少 32 字节随机字符串；初始化完成后可保留或移除 | 首次初始化必填 |
| `COOKIE_SECRET` | 会话签名与密钥派生根密钥，至少 32 字节 | 是 |
| `APP_ORIGIN` | 正式访问域名，例如 `https://nav.example.com`，不要带末尾斜杠 | 生产必填 |
| `AI_API_KEY` | AI API Key 服务端兜底（设置面板未填写时使用）；浏览器直连时仅下发给已登录用户浏览器 | 按需 |
| `WEBDAV_PASSWORD` | WebDAV 云同步服务端密码 | 使用 WebDAV 时必填 |
| `CRON_SECRET` | 外部调用 `/api/cron/dead-link-check` 时的校验密钥；EdgeOne 定时任务本身不需要 | 按需 |
| `BLOB_BACKUP_STORE` | 默认备份存储名称，未设置时使用 `favorite-backups` | 按需 |

`FAVORITE_URL`、`FAVORITE_PUBLISHABLE_KEY`、`FAVORITE_SECRET_KEY` 由 PostgreSQL 绑定自动注入，不需要手动填写。浏览器扩展使用的 API Key 不再通过环境变量配置，而是在站点「设置 → 账号与安全 → API Key」中创建和管理。

生成随机密钥示例：

```bash
openssl rand -base64 48
# 或
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 5. 首次部署与初始化管理员

1. 完成仓库导入、PostgreSQL 绑定、Blob 存储与环境变量配置后，触发一次部署。
2. 部署完成后打开站点，系统会提示初始化管理员。
3. 填写 `DEV_ADMIN_TOKEN`、管理员用户名与密码，完成初始化。
4. 登录后进入右上角账号菜单 →「系统设置」，按需配置站点名称、图标来源、死链检测、AI、WebDAV、备份等。

首次初始化完成后，站点进入正常访客只读浏览状态；登录管理员或编辑账号后可管理内容。

### 6. 初始化数据（可选）

全新项目默认没有链接与分类数据。可以在本地使用种子脚本导入示例数据或备份文件。

先在本地 `.env.local`（已被 `.gitignore` 忽略，不要提交）中配置数据库连接变量，可从控制台数据库绑定信息或 `makers env pull -f .env.local` 获取：

```bash
FAVORITE_URL=...
FAVORITE_SECRET_KEY=...
```

然后执行：

```bash
# 导入示例分类、链接与配置
pnpm seed -- --sample

# 从 favorite_backup.json 导入
pnpm seed -- --backup /path/to/favorite_backup.json

# 强制重新导入
pnpm seed -- --force

# 只预览将导入的数量，不写入数据库
pnpm seed -- --dry-run --sample
```

`pnpm seed` 会导入分类、链接与公开配置，并写入 `seed_meta` 标记；重复执行默认跳过。示例数据不会自动写入生产数据库，必须显式使用 `--sample`。

### 7. 绑定域名与 Passkey

1. 在控制台「域名管理」绑定已备案的自定义域名。
2. 将正式访问地址写入 `APP_ORIGIN`，例如 `https://nav.example.com`，然后重新部署。
3. 登录后在「设置 → 账号与安全」中添加 Passkey。
4. Passkey 绑定当前域名，域名变更后需要重新注册；本地 `localhost` 可用于开发验证，但生产环境必须使用 HTTPS 正式域名。

`APP_ORIGIN` 同时用于写操作的 Origin 校验，生产环境必须与浏览器实际访问的协议、域名、端口完全一致。

### 8. 定时任务与维护

`edgeone.json` 默认只声明一个定时任务：

| 任务 | 时间 | 路径 | 说明 |
| --- | --- | --- | --- |
| `dead-link-check` | 每日 04:00（Asia/Shanghai） | `POST /api/cron/dead-link-check` | 批量检测链接健康状态；需在设置面板开启死链检测 |

说明：

- 死链检测关闭时，定时任务会直接跳过。
- 图标缓存没有定时任务，只能在设置面板手动触发。
- 如需从外部系统触发死链检测，可配置 `CRON_SECRET`，并在请求头 `x-cron-secret` 或查询参数 `secret` 中传入。
- 存储清理在「设置 → 存储清理与死链检测」中执行，仅管理员可操作。

### 9. 部署后检查清单

- [ ] 打开站点，`GET /api/catalog` 返回目录数据，页面正常渲染
- [ ] 使用 `DEV_ADMIN_TOKEN` 完成管理员初始化并登录
- [ ] 上传一个图标，确认 `/api/favicon?key=` 能正常返回图片
- [ ] 在设置面板测试图标来源连通性，确认 EdgeOne Blob 与所需外部来源可用
- [ ] 在设置面板手动执行一次图标缓存，确认链接卡片图标更新
- [ ] 开启死链检测并执行一次检测，确认状态标记正常
- [ ] 在「设置 → 数据备份」上传一次 EdgeOne 备份，确认版本列表可见
- [ ] 如使用浏览器扩展，在「设置 → 账号与安全 → API Key」创建默认 Read + Write 的 Key，填入扩展“访问密码”栏并确认可添加链接
- [ ] 如使用 Passkey，确认 `APP_ORIGIN` 与正式域名一致并能成功注册
- [ ] 如使用 WebDAV / AI，确认对应环境变量或设置面板配置可用

### 10. 更新与回滚

- 代码推送到 GitHub 后会自动触发构建与部署。
- 数据库迁移随部署自动执行；升级前建议先在「设置 → 数据备份」上传一次 EdgeOne 备份。
- 环境变量修改后需要重新部署才会生效。
- 如需回滚，可在控制台部署历史中回退版本，或使用 EdgeOne 备份恢复链接、分类与公开配置。

## 🖥️ CLI 部署示例

如果使用 Makers CLI 管理项目，可参考以下命令。Git 集成项目仍推荐通过推送仓库自动部署；CLI 直传项目可使用 `makers deploy`。

```bash
pnpm install
makers login
makers link -n favorite

# 配置生产环境变量（按需替换为真实值）
makers env set DEV_ADMIN_TOKEN "<random-token>" -e production
makers env set COOKIE_SECRET "<random-secret>" -e production
makers env set APP_ORIGIN "https://nav.example.com" -e production

# 构建并部署
makers build
makers deploy -e production

# 可选：创建并绑定 PostgreSQL
makers db create favorite
makers db bind <database-id>

# 可选：导入示例数据
pnpm seed -- --sample
```

本地联调 Cloud Functions 可使用：

```bash
makers dev -n favorite
```

## 🛠️ 本地开发

```bash
pnpm install
pnpm dev
```

本地开发使用 `.env.local`（已被 `.gitignore` 忽略，不要提交），参考 `.env.example`：

```bash
DEV_ADMIN_TOKEN=
AI_API_KEY=
COOKIE_SECRET=
WEBDAV_PASSWORD=
APP_ORIGIN=http://localhost:3000
```

常用检查命令：

```bash
pnpm type-check
pnpm build
pnpm seed -- --dry-run --sample
```

前端热更新由 `pnpm dev` 提供；Cloud Functions、PostgreSQL 与 Blob 的完整联调需要在 Makers 环境中验证：

```bash
makers dev -n <project-name>
```

## ⚙️ 配置说明

### 图标来源与缓存

设置面板「图标来源与缓存」提供以下能力：

- **图标来源顺序**：EdgeOne Makers Blob 第一项，自动获取第二项；新部署默认仍为自动获取。
- **自动获取**：优先读取站点 HTML 图标与 `/favicon.ico`，失败时使用 Google / Favicon Extractor 兜底；获取结果会写入 EdgeOne Blob，并保存为 `/api/favicon?key=` 地址。选择“上传到 Makers Blob”但未上传图标时，也会自动获取 URL 图标并写入 Blob。
- **外部来源**：Favicon Extractor、DuckDuckGo、IconHorse、Favicon.im、Yandex、Google Favicon V2、Bitwarden。
- **自定义来源**：自定义图片 URL 模板（支持 `{domain}`、`{url}`）与自定义 API（支持 `URL` 或 `DOMAIN` 参数）。
- **全局覆盖**：默认关闭。关闭时，手动缓存优先使用每个链接卡片自身的 `iconType`、`iconConfig` 与自定义图标；勾选“使用全局图标来源覆盖链接卡片设置”后，统一使用上方全局来源。
- **手动缓存**：仅当图标来源为 EdgeOne Blob 时显示“缓存外部图标到 EdgeOne Blob”按钮。点击后按链接卡片设置抓取图标并写入 Blob，更新链接图标地址；已是 Blob 图标、静态 `/icons/*` 图标或空上传图标会跳过。
- **连通性检测**：点击“检测图标来源连通性”会逐项测试 EdgeOne Blob 与各外部来源，并显示延迟或失败原因。
- **自动缓存范围**：添加链接时自动获取图标会写入 Blob；编辑链接时点击“获取图标”，或开启自动获取后保存时补全空图标，也会写入 Blob；访问首页、保存设置、定时任务不会自动写入 Blob；`/api/favicon?domain=` 仍只读取已有缓存或直接抓取返回，不写入 Blob。

### 死链检测与隐藏

- 链接健康状态分为：`healthy`（正常）、`dead`（404 / 410）、`blocked`（403 / 429 / 503）、`unreachable`（5xx / 网络失败）。
- 设置面板可开启死链检测，并设置“连续死链多少次后自动隐藏”：
  - 仅连续检测为 `dead` 时累计次数，其他状态会清零。
  - 达到阈值后自动设置链接为隐藏；`0` 表示不自动隐藏。
  - 可在链接右键菜单中手动“隐藏 / 取消隐藏”。
- 隐藏链接对访客前台过滤，不出现在分类、置顶和搜索结果中；登录用户仍可见并显示“已隐藏”标记，便于取消隐藏。
- 隐藏属于展示层功能，不替代分类密码或账号权限；`/api/catalog` 仍返回完整目录以支持公共缓存。

### 备份与恢复

设置面板「数据备份」支持：

- **EdgeOne Makers 存储备份**：
  - 使用独立 Blob 存储（默认 `favorite-backups`，不能与 `favicons` 同名）。
  - 每次上传生成一个版本：`backups/<version>.json`，并更新 `backups/index.json`。
  - 版本列表显示创建时间、链接数、分类数、图标数与是否包含图标。
  - 支持下载最新版本、下载指定版本、恢复、删除指定版本。
  - 兼容旧版 `favorite_backup.json` 备份文件。
  - 备份内容包含：`links`、`categories`、`config`（公开设置）、`uploadedIcons`（勾选“备份图标文件”时）。
  - 恢复时会恢复链接、分类、上传图标与公开设置；AI API Key、WebDAV 密码等密钥不会进入备份。
- **WebDAV 云同步**：配置 WebDAV 地址、用户名与服务端 `WEBDAV_PASSWORD` 后上传 / 下载备份。
- **本地导入导出**：导出 `favorite_backup.json`、导入 JSON 备份、导出 / 导入 Chrome 书签 HTML。

### 存储清理

在「设置 → 存储清理与死链检测」中：

- 查看 EdgeOne 存储用量、剩余空间、文件数与未引用文件数。
- 一键清理未引用的 Blob 图标与失效缓存、PostgreSQL 过期会话 / 挑战 / 登录记录、旧 KV（如已配置）以及浏览器本地目录缓存。
- 全局清理仅管理员可执行。

### 账号与安全

- 首次初始化使用 `DEV_ADMIN_TOKEN` 创建管理员。
- 支持管理员 / 编辑两种角色；管理员可创建、启用、禁用、重置密码、重置二次验证、删除账号。
- 支持 TOTP 两步验证与一次性恢复码。
- 支持 Passkey（WebAuthn）多设备登录与删除。
- 支持账号头像上传、密码修改。
- 管理员可在「账号与安全 → API Key」创建扩展 API Key，支持 Read / Write / Delete 权限，默认 Read + Write；Key 仅显示一次，数据库只保存哈希。
- 密码使用 scrypt 加盐哈希；会话只保存 Token 哈希；TOTP 密钥使用 AES-256-GCM 加密存储。
- 写操作校验 Origin；生产环境必须正确配置 `APP_ORIGIN`。
- AI API Key 保存在服务端设置中，但会通过需登录的 `/api/ai/credentials` 下发给已登录用户浏览器用于直连；仅适合可信管理员 / 编辑使用。

### 搜索、AI 与小组件

- 默认使用站内搜索；可切换站外搜索引擎，支持添加多个自定义搜索引擎。
- AI 采用**浏览器直连**：服务商、Base URL、模型、提示词与 API Key 仍保存在 EdgeOne 后台；仅登录用户可通过 `POST /api/ai/credentials` 读取配置与 Key（`Cache-Control: no-store`），获取模型、测试连接、生成描述与分类建议均由当前浏览器直接请求服务商，不经过本站服务器。
- 浏览器直连的 Key 只保存在浏览器内存，不写入 `localStorage`，退出登录或会话失效后清除；`/api/config`、`/api/catalog` 等公开接口只返回 `hasApiKey` / `apiKeySource`，不返回 Key。该模式适合可信管理员 / 编辑使用，请勿向不可信账号开放登录。
- 默认按各服务商当前官方接口实现：Claude 使用 Messages API（`anthropic-version: 2026-10-21`，浏览器请求带 `anthropic-dangerous-direct-browser-access: true`，不发送已移除的 `temperature` / `top_p` / `top_k`）；OpenAI 与 Grok 优先使用 Responses API，404/405/501 时回退 Chat Completions；Gemini 使用 Interactions API（`x-goog-api-key`，`store: false`），旧版 `generateContent` 作为回退；DeepSeek 与自定义端点使用 OpenAI 兼容 Chat Completions。OpenAI 兼容中转请选择“OpenAI 兼容端点”，不要选 Gemini。
- 浏览器直连依赖本机网络能访问服务商且服务商允许跨域（CORS）；自定义 Base URL 在生产环境需使用 HTTPS（页面 CSP 仅允许同源与 `https:` 连接）。部分网络环境（如无法直连 OpenAI / Grok）或组织策略（如 Anthropic 的 Legacy ZDR / HIPAA）会阻止直连；OpenAI 的部分 4xx 错误可能被浏览器隐藏为网络错误。旧版服务端 `/api/ai` 仍保留用于兼容，但前端 AI 功能不再经过它。
- 滚动 Ticker 支持 Mastodon、Memos 与自定义内容。
- 天气支持今日诗词、和风天气、OpenWeather、Visual Crossing、AccuWeather、Open-Meteo。

## 🔌 API 概览

| 路径 | 方法 | 说明 |
| --- | --- | --- |
| `/api/catalog` | GET | 公共目录，返回链接、分类、公开配置与版本信息，支持 ETag / 304；不返回 AI Key |
| `/api/favicon?key=` | GET | 读取 Blob 图标 |
| `/api/favicon?domain=` | GET | 读取已有域名缓存或直接抓取图标，不自动写入 Blob |
| `/api/auth/*` | GET / POST / PATCH / DELETE | 登录、初始化、TOTP、Passkey、账号管理 |
| `/api/config` | GET / PUT | 读取 / 保存公开配置；不返回 AI Key |
| `/api/links` | POST | 创建链接 |
| `/api/links/:id` | PATCH / DELETE | 更新 / 删除链接 |
| `/api/links/batch-delete` | POST | 批量删除链接 |
| `/api/links/reorder` | POST | 链接排序 |
| `/api/links/health-check` | POST | 批量死链检测 |
| `/api/links/:id/health-check` | POST | 单条死链检测 |
| `/api/links/:id/cache-icon` | POST | 单条手动缓存图标到 Blob |
| `/api/icons/cache` | POST | 批量手动缓存图标到 Blob |
| `/api/icons/fetch` | POST | 自动获取 URL 图标并写入 Blob（需登录） |
| `/api/icons/test-sources` | POST | 手动检测图标来源连通性 |
| `/api/icons/storage` | GET | 读取 EdgeOne 存储用量 |
| `/api/storage/cleanup` | POST | 清理全局存储（管理员） |
| `/api/upload` | POST / DELETE | 上传图标 / 删除未引用 Blob |
| `/api/upload/url` | POST | 生成 Blob 直传地址 |
| `/api/navigation/replace` | POST | 整批替换链接与分类（导入 / 恢复） |
| `/api/blob-backup` | POST | EdgeOne 版本化备份：check / upload / list / download / delete |
| `/api/ai/credentials` | POST | 读取 AI 配置与 Key（需登录，`Cache-Control: no-store`，供浏览器直连） |
| `/api/ai` | POST | 旧版服务端 AI 代理（兼容保留） |
| `/api/webdav` | POST | WebDAV 连接检查、上传、下载 |
| `/api/cron/dead-link-check` | POST | 死链检测定时任务 |
| `/api/api-keys` | GET / POST | 管理员列出 / 创建扩展 API Key（默认 Read + Write） |
| `/api/api-keys/:id` | DELETE | 管理员删除扩展 API Key |
| `/api/link` | POST | 浏览器扩展添加链接（API Key，需 Write） |
| `/api/link/:id` | DELETE | 浏览器扩展删除链接（API Key，需 Delete） |
| `/api/storage` | GET / POST | 浏览器扩展读取 / 保存分类与链接（API Key，GET 需 Read，POST 需 Write） |

## 📦 数据与存储

- **PostgreSQL**：链接、分类、配置、账号、会话、挑战、限流、健康状态、目录版本、扩展 API Key 哈希。
- **Blob `favicons`**：用户上传图标、自动获取图标、手动缓存图标；统一使用强一致读取。
- **Blob `favorite-backups`（默认）**：版本化备份文件与索引；可在设置中修改名称。
- **静态图标**：535 个历史图标位于 `public/icons/`，走 CDN 长缓存。
- **备份格式**：`backups/<version>.json` 保存完整备份载荷，`backups/index.json` 保存版本元数据列表。
- **账号安全**：密码使用 scrypt 加盐哈希；会话只保存 Token 哈希；TOTP 密钥使用 AES-256-GCM 加密存储。

## 📁 项目结构

```
├── cloud-functions/api/       # Cloud Functions 入口与共享模块
│   ├── catalog.js             # 公共目录（ETag / 304）
│   ├── favicon.js             # Blob 图标读取与域名抓取
│   ├── auth/[[default]].js    # 账号、TOTP、Passkey、账号管理
│   ├── [[default]].js         # 内容 CRUD、配置、AI、WebDAV、备份、健康检测
│   └── _shared/               # 数据库、鉴权、Blob、SSRF、备份等共享模块
├── db/migrations/             # 幂等 DDL 与 SQL 函数
│   ├── 0001_init.sql
│   ├── 0002_user_avatar.sql
│   ├── 0003_link_hidden_health_count.sql
│   └── 0004_api_keys.sql
├── scripts/seed.mjs           # 种子 / 备份导入脚本
├── components/                # 通用 UI 组件
├── services/                  # AI、书签解析、导出、WebDAV、Blob 备份
├── src/
│   ├── api/                   # 前端 API 客户端
│   ├── components/            # 布局、分类、链接组件
│   ├── contexts/              # Auth / Config / Links / Categories
│   ├── hooks/                 # 目录查询、搜索、拖拽排序
│   ├── lib/                   # React Query 客户端
│   └── utils/                 # 颜色提取等工具
├── public/icons/              # 历史静态图标
├── edgeone.json               # Makers 项目配置与定时任务
└── package.json
```

## ❓ 常见问题

**部署后接口返回 503，提示环境变量未配置？**
检查 `COOKIE_SECRET`、`APP_ORIGIN`、`DEV_ADMIN_TOKEN` 等变量是否在「生产」环境配置，并在修改后重新部署。`FAVORITE_URL` / `FAVORITE_SECRET_KEY` 需要先完成 PostgreSQL 绑定并重新部署。

**Passkey 无法注册或登录？**
确认 `APP_ORIGIN` 与浏览器实际访问地址完全一致（协议、域名、端口），生产环境使用 HTTPS；域名变更后需要重新注册 Passkey。

**图标上传或缓存失败？**
确认 Blob 存储 `favicons` 已创建并可用；在设置面板点击“检测图标来源连通性”检查来源；手动缓存只处理非静态、非已有 Blob、非空上传的链接。

**为什么保存设置后没有自动缓存图标？**
保存设置不会触发图标缓存；自动获取图标只在添加 / 编辑链接时写入 Blob。已有链接可在设置面板点击“缓存外部图标到 EdgeOne Blob”手动缓存；访问首页和定时任务不会自动缓存。

**为什么死链检测没有自动隐藏链接？**
自动隐藏只统计连续 `dead`（404 / 410）次数；`blocked`、`unreachable` 不计入。确认“连续死链多少次后自动隐藏”大于 0，并已开启死链检测。

**隐藏链接为什么访客看不到、登录后能看到？**
隐藏链接用于前台展示过滤：访客不展示，登录用户可见并带“已隐藏”标记，方便取消隐藏。隐藏不是访问控制，敏感内容请使用分类密码或账号权限。

**EdgeOne 备份提示存储名称冲突？**
备份存储不能使用 `favicons`，请使用其他名称，例如 `favorite-backups`。

**种子脚本提示缺少 `FAVORITE_URL` / `FAVORITE_SECRET_KEY`？**
在本地 `.env.local` 中配置数据库连接变量，或通过 `makers env pull -f .env.local` 拉取后再执行 `pnpm seed`。

**浏览器扩展调用失败？**
在「设置 → 账号与安全 → API Key」创建 Key（扩展需要 Read + Write），并填入扩展的“访问密码”栏；扩展仍通过 `x-auth-password` 发送 Key。旧版 `EXTENSION_TOKEN` 已移除，不再兼容。

**AI 功能提示未配置密钥？**
在设置面板填写 API Key，或在生产环境配置 `AI_API_KEY` 后重新部署。

**AI 浏览器直连失败？**
先确认当前浏览器能访问服务商且已登录，再检查 Base URL、模型与 API Key。若提示网络 / CORS 错误，可能是本机网络无法直连（如 OpenAI / Grok 需要代理）、服务商 CORS 限制，或 Anthropic 组织启用了 Legacy ZDR / HIPAA 等禁止浏览器请求的设置。旧版 `/api/ai` 仅作兼容保留，前端不会自动回退到服务端代理。

## Inspiration

- [CloudNav-abcd](https://github.com/aabacada/CloudNav-abcd)

## 📄 License

本项目采用 [GLWTPL License](https://github.com/me-shaon/GLWTPL) 开源。

```
GLWT（Good Luck With That，祝你好运）公共许可证
            版权所有© 除作者外的所有人

任何人都被允许复制、分发、修改、合并、销售、出版、再授权
或任何其它行为，但风险自负。

作者对这个项目中的代码的行为一无所知。
代码处于可用或不可用状态，没有第三种可能


                祝你好运公共许可证
            复制、分发和修改的条款和条件

  0. 只要你永远不要留下任何可以追踪到原作者的线索，
你就可以随心所欲地做任何事，因此，不能因此责怪或追究
原作者的责任。

在任何情况下，作者均不对因使用或与本软件有关的合同诉讼、
侵权或其他方式产生的任何索赔、损害或其他责任负责。

自求多福吧。
```
