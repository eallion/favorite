---
slug: favorite-shared-postgres-refactor
name: favorite-shared-postgres-refactor
displayName: Favorite 共享 PostgreSQL 重构
version: 1.0.0
license: MIT
description: >-
  Favorite 从独立 PostgreSQL 迁移到共享 PostgreSQL（eallion）时的重构技巧、对象前缀规范、
  数据迁移校验方法，以及迁移过程中修复 bug 的注意事项。适用于修改数据库对象前缀、
  环境变量前缀、migration、RPC、seed 脚本和排查线上数据库连接问题。
metadata:
  author: eallion
  version: "1.0.0"
---

# Favorite 共享 PostgreSQL 重构

## 何时使用

- 修改数据库对象前缀、环境变量前缀或共享库绑定。
- 新增/修改 `db/migrations/*.sql`、RPC 函数、`scripts/seed.mjs`。
- 把旧库数据迁移到共享库，或校验迁移结果。
- 排查 `DB_NOT_CONFIGURED`、`relation does not exist`、`function does not exist`、序列冲突、目录缓存不刷新等问题。

## 项目基线

- 共享库：`eallion`，项目绑定 alias 为 `FAVORITE`。
- 平台注入变量：`FAVORITE_URL`、`FAVORITE_PUBLISHABLE_KEY`、`FAVORITE_SECRET_KEY`。
- 所有数据库对象统一使用 `favorite_` 前缀：表、函数、索引、序列、触发器；显式命名的约束也要带前缀。表名带前缀后，PostgreSQL 自动生成的约束名也会带前缀。
- 数据库访问入口：`cloud-functions/api/_shared/_db.js` 的 `getDb(env)`。
- 主要数据库代码：`cloud-functions/api/_shared/_auth.js`、`_api_keys.js`、`_icons.js`、`_ratelimit.js`、`cloud-functions/api/[[default]].js`、`cloud-functions/api/auth/[[default]].js`、`cloud-functions/api/catalog.js`、`scripts/seed.mjs`。
- 本地 `.env.local` 已被 `.gitignore` 忽略，禁止提交其中的密钥。
- 旧库 `favorite` 已从项目解绑，但保留为回滚备份；删除前必须确认新库线上验证通过并得到明确同意。

## 重构顺序

顺序很重要，按下面做可以避免“代码先指向不存在的对象”：

1. **盘点引用**：先搜索所有数据库访问点，不要直接全局替换。
2. **先改 migration**：表、函数、索引、序列、触发器、RLS、GRANT/REVOKE 全部加前缀；函数体里的静态 SQL 和动态 SQL 都要改。
3. **再改数据库访问层**：`getDb` 环境变量、所有 `.from()`、`.rpc()`、错误提示。
4. **改 seed 与文档**：`scripts/seed.mjs`、`README.md`、`PLAN.md`。
5. **反向检查**：确认仓库内没有 `MY_PG`、没有未加前缀的表/RPC/SQL 引用。
6. **在新库执行 migration**：确认每条语句成功，再迁移数据。
7. **迁移数据并校验**：全量迁移、行数/摘要校验、序列修正、目录版本递增。
8. **切换绑定与本地环境**：绑定新库 alias `FAVORITE`，解绑旧库，更新 `.env.local`。
9. **本地验证**：类型检查、构建、语法检查、`makers build`、`git diff --check`、handler 直调。
10. **部署并验证线上**：确认平台注入 `FAVORITE_*`，验证 `/api/catalog` 与 `/api/auth/me`。
11. **观察后再清理旧库**：线上验证和人工功能验证通过前，不删除旧库。

## 重构技巧

### 1. 用限定模式搜索，不要盲替换

常见误伤：`from`、`settings`、`links` 等词在非数据库代码里也会出现。只替换明确的数据库调用：

```bash
rg -n "MY_PG|FAVORITE_" --glob '!dist/**' --glob '!.edgeone/**' .
rg -n "\.from\(['\"](categories|links|favicon_cache|settings|catalog_state|users|sessions|user_totp|user_recovery_codes|webauthn_credentials|auth_challenges|login_attempts|api_keys)['\"]\)" cloud-functions scripts
rg -n "rpc\(['\"](replace_navigation|sync_categories|reorder_links|delete_category_cascade|update_link_health|cleanup_expired_auth_data|setup_initial_admin|create_account|update_account_admin|reset_account_credentials|reset_account_factors|change_current_password|delete_account|consume_auth_challenge|consume_recovery_code|consume_totp_step|replace_recovery_codes)['\"]" cloud-functions scripts
```

SQL 侧还要检查字符串里的动态 SQL，例如 `execute 'insert into public.favorite_links ...'`，只搜静态 `from`/`insert` 很容易漏掉。

### 2. migration 保持幂等

- 建表/索引/加列：`if not exists`。
- 函数：`create or replace function`；如果修改了参数或返回类型，先 `drop function` 再建。
- 触发器：先 `drop trigger if exists`，再 `create trigger`。
- 新增列后，同步检查所有 RPC 函数体里的列清单和 JSON 字段映射。例如 `0003_link_hidden_health_count.sql` 给 `favorite_links` 增加 `hidden`、`health_fail_count` 后，`favorite_replace_navigation` 的 `insert` 列清单和取值也要同步更新。

### 3. 函数权限与 search_path

服务端 RPC 统一使用：

```sql
language plpgsql
security definer
set search_path = pg_catalog, public
```

并确保：

- `revoke all on function public.favorite_xxx(...) from public, anon, authenticated;`
- `grant execute on function public.favorite_xxx(...) to service_role;`
- 表：`revoke all ... from public, anon, authenticated;`，`grant select, insert, update, delete ... to service_role;`
- 序列：`grant usage, select on sequence public.favorite_xxx_seq to service_role;`

漏掉 `service_role` 的 sequence 权限，插入时会出现权限错误；漏掉 `revoke` 则可能把服务端 RPC 暴露给匿名角色。

### 4. 数据迁移工具放项目外

本次数据迁移使用项目外临时脚本完成，迁移后删除，不进入仓库和 git 历史。项目内只保留正常的 schema migration，不新增一次性数据迁移代码。

临时工具建议放在 `/tmp` 或 `~/.capy/work`，完成后确认删除；不要把连接串、密钥或临时脚本提交到仓库。

### 5. 迁移顺序与父子表

按外键依赖顺序迁移：

1. `favorite_categories` → `favorite_links`
2. `favorite_users` → `favorite_sessions`、`favorite_user_totp`、`favorite_user_recovery_codes`、`favorite_webauthn_credentials`、`favorite_api_keys`
3. `favorite_settings`、`favorite_favicon_cache`、`favorite_catalog_state`
4. `favorite_auth_challenges`、`favorite_login_attempts`

不要只迁业务表而漏掉账号、会话、Passkey、TOTP、恢复码、API Key；否则线上登录、鉴权和扩展调用会坏。

## 数据迁移与校验

### 迁移范围

本次全量迁移 13 张表：

- `favorite_categories`
- `favorite_links`
- `favorite_favicon_cache`
- `favorite_settings`
- `favorite_catalog_state`
- `favorite_users`
- `favorite_sessions`
- `favorite_user_totp`
- `favorite_user_recovery_codes`
- `favorite_webauthn_credentials`
- `favorite_auth_challenges`
- `favorite_login_attempts`
- `favorite_api_keys`

### 校验方法

- 对 12 张数据表做行数 + 稳定排序后的 SHA-256 行摘要对比，确认旧库与新库一致。
- `favorite_catalog_state` 不直接照搬旧版本号：迁移后让 `version` 比旧库大 1（本次 2184 → 2185），确保客户端缓存失效。
- 迁移后检查序列：`favorite_login_attempts_id_seq` 要重置到 `max(id) + 1`（本次旧 max id=14，restart with 15）。
- 调用一次 `favorite_cleanup_expired_auth_data` RPC，确认函数可执行；它会清理过期 session/challenge/login_attempt，行数变化属于预期，不要误判为迁移丢数据。

## Bug 修复注意事项（踩坑记录）

1. **`setval` 通过 `makers db sql` 执行返回 HTTP 566**
   - 现象：`select setval(...)` 报 HTTP 566。
   - 处理：改用 `alter sequence public.favorite_login_attempts_id_seq restart with 15;`。
   - 迁移后必须检查序列，否则新增登录记录可能主键冲突。

2. **`makers db sql` 查询 `pg_proc` / `pg_indexes` / `pg_trigger` 返回 HTTP 566**
   - 不要依赖这些系统目录查询做唯一验证。
   - 改用间接验证：migration 执行成功、`makers db tables`、调用 RPC、直调 `catalog.js` handler、线上 `/api/catalog` 返回 200。

3. **`favorite_cleanup_expired_auth_data` 会删除过期数据**
   - 本次调用清理了 1 条过期 `favorite_auth_challenges`，新库该表从 1 行变为 0 行。
   - 这是预期清理，不是迁移失败；校验时记录清理前后差异。

4. **目录版本不递增会导致前端缓存不刷新**
   - 迁移后确认 `favorite_catalog_state.version` 大于旧库。
   - 线上 `/api/catalog` 的 ETag 应反映新版本，例如 `W/"cv-2185-ready"`。

5. **动态 SQL 里的表名最容易漏改**
   - `favorite_replace_navigation`、`favorite_update_link_health` 等函数体里有 `execute '... public.favorite_...'`。
   - 只改静态 SQL 会留下运行时 `relation does not exist`，而且只有走到对应功能才暴露。

6. **函数体列清单与表结构不同步**
   - 新增列后，RPC 里的 `insert`/`update` 列清单、JSON 字段名、默认值都要同步。
   - 否则新字段不会写入，或 RPC 直接报错。

7. **Preview URL 401 不代表应用故障**
   - EdgeOne 预览域名可能要求 `eo_time` 访问参数，直接 curl 会返回 401 `eo_time missing`。
   - 线上验证使用 `APP_ORIGIN` 对应的正式域名，例如 `https://eallion.cn`。

8. **环境变量切换要同时检查本地与平台**
   - 平台绑定 alias `FAVORITE` 后注入 `FAVORITE_URL`、`FAVORITE_PUBLISHABLE_KEY`、`FAVORITE_SECRET_KEY`。
   - 本地 `.env.local` 同步改为 `FAVORITE_*`，并移除 `MY_PG_*`；不要提交 `.env.local`。
   - 可用 `makers env list --mask` 只检查 key 是否存在，避免打印密钥。

9. **旧库不要提前删除**
   - 旧库是回滚备份；新代码部署并验证线上登录、Passkey、TOTP、API Key、扩展 `/api/storage`、图标、备份恢复之前，不要删除。
   - 回滚时不能只切数据库绑定：旧代码读 `MY_PG_*`，需要同时回退代码版本和绑定前缀。

10. **部署后要验证真实注入**
    - push 后确认 `makers deployment get --deployment-id <id>` 为 `Success`。
    - 验证 `https://<APP_ORIGIN>/api/catalog` 返回 200、links/categories 数量正确、`meta.version` 为新版本、`setupRequired: false`。
    - 验证 `https://<APP_ORIGIN>/api/auth/me` 返回 200 且 `setupRequired: false`。

## 验证清单

### 本地

```bash
pnpm type-check
pnpm build
node --check cloud-functions/api/_shared/_db.js
node --check cloud-functions/api/_shared/_auth.js
node --check cloud-functions/api/_shared/_icons.js
node --check cloud-functions/api/_shared/_api_keys.js
node --check cloud-functions/api/_shared/_ratelimit.js
node --check cloud-functions/api/catalog.js
node --check cloud-functions/api/favicon.js
node --check 'cloud-functions/api/[[default]].js'
node --check 'cloud-functions/api/auth/[[default]].js'
node --check scripts/seed.mjs
makers build
git diff --check
```

### 数据库

```bash
makers db bindings <database-id>
makers db tables <database-id>
makers db sql <database-id> -f db/migrations/0001_init.sql
makers db sql <database-id> -f db/migrations/0002_user_avatar.sql
makers db sql <database-id> -f db/migrations/0003_link_hidden_health_count.sql
makers db sql <database-id> -f db/migrations/0004_api_keys.sql
```

### 线上

```bash
curl -sS -i https://<APP_ORIGIN>/api/catalog
curl -sS -i https://<APP_ORIGIN>/api/auth/me
```

期望：

- `/api/catalog`：200，ETag 为 `W/"cv-<version>-ready"`，`meta.version` 为新版本，`meta.setupRequired: false`。
- `/api/auth/me`：200，`setupRequired: false`。

### 人工功能验证

- 登录、Passkey、TOTP。
- 设置 → 账号与安全 → API Key 创建/使用。
- 浏览器扩展 `/api/storage`。
- 图标加载。
- 备份/恢复。

## 本次迁移参考基线

- 迁移后数据：categories 28、links 579、favicon_cache 38、settings 12、users 1、sessions 13、user_totp 1、user_recovery_codes 8、webauthn_credentials 1、auth_challenges 1（清理后 0）、login_attempts 14、api_keys 1。
- `favorite_catalog_state.version`：2184 → 2185。
- 线上 `/api/catalog` ETag：`W/"cv-2185-ready"`。
- 旧库 `favorite` 保留为回滚备份，未删除。
