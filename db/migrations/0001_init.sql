-- favorite schema, RLS, catalog version triggers and server-only RPC functions.
-- Idempotent: safe to apply on every deployment.

create table if not exists public.favorite_categories (
  id text primary key,
  name text not null,
  icon text not null default 'Folder',
  parent_id text null,
  weight integer not null default 0,
  password_hash text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.favorite_links (
  id text primary key,
  category_id text not null default 'common',
  title text not null,
  url text not null,
  description text not null default '',
  icon text not null default '',
  icon_type text not null default 'google',
  icon_config jsonb not null default '{}'::jsonb,
  custom_icon_url text not null default '',
  edgeone_blob_url text not null default '',
  cloudflare_r2_url text not null default '',
  pinned boolean not null default false,
  pinned_order integer null,
  sort_order integer not null default 0,
  weight integer not null default 0,
  health_status text not null default 'unknown'
    check (health_status in ('unknown', 'healthy', 'unreachable', 'blocked', 'dead')),
  health_checked_at timestamptz null,
  health_status_code integer null,
  health_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists favorite_links_category_order_idx
  on public.favorite_links (category_id, pinned, pinned_order, sort_order, weight);
create index if not exists favorite_links_health_idx
  on public.favorite_links (health_status, health_checked_at);
create index if not exists favorite_links_pinned_idx
  on public.favorite_links (pinned, pinned_order);

create table if not exists public.favorite_favicon_cache (
  domain text primary key,
  blob_key text not null,
  content_type text not null,
  source text not null default '',
  fetched_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists favorite_favicon_cache_blob_key_idx
  on public.favorite_favicon_cache (blob_key);

create table if not exists public.favorite_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.favorite_catalog_state (
  id smallint primary key default 1 check (id = 1),
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);
insert into public.favorite_catalog_state (id, version) values (1, 1)
  on conflict (id) do nothing;

create table if not exists public.favorite_users (
  id text primary key default gen_random_uuid()::text,
  username text not null unique,
  display_name text not null default '',
  password_hash text not null,
  role text not null default 'editor' check (role in ('admin', 'editor')),
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz null
);

create table if not exists public.favorite_sessions (
  id text primary key,
  user_id text not null references public.favorite_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  user_agent text not null default '',
  ip_hash text not null default ''
);
create index if not exists favorite_sessions_user_idx on public.favorite_sessions (user_id, expires_at);
create index if not exists favorite_sessions_expiry_idx on public.favorite_sessions (expires_at);

create table if not exists public.favorite_user_totp (
  user_id text primary key references public.favorite_users(id) on delete cascade,
  secret_ciphertext text not null,
  secret_nonce text not null,
  enabled_at timestamptz null,
  last_used_step bigint null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.favorite_user_recovery_codes (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.favorite_users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz null,
  created_at timestamptz not null default now()
);
create index if not exists favorite_recovery_codes_user_idx
  on public.favorite_user_recovery_codes (user_id, used_at);

create table if not exists public.favorite_webauthn_credentials (
  id text primary key,
  user_id text not null references public.favorite_users(id) on delete cascade,
  public_key text not null,
  counter bigint not null default 0,
  transports text[] not null default '{}',
  device_type text not null default 'singleDevice',
  backed_up boolean not null default false,
  name text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz null
);
create index if not exists favorite_webauthn_user_idx
  on public.favorite_webauthn_credentials (user_id);

create table if not exists public.favorite_auth_challenges (
  id text primary key,
  user_id text null references public.favorite_users(id) on delete cascade,
  purpose text not null,
  token_hash text null unique,
  challenge text null,
  payload jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  consumed_at timestamptz null,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists favorite_auth_challenges_user_purpose_idx
  on public.favorite_auth_challenges (user_id, purpose, expires_at);
create index if not exists favorite_auth_challenges_expiry_idx
  on public.favorite_auth_challenges (expires_at);

create table if not exists public.favorite_login_attempts (
  id bigserial primary key,
  scope text not null default 'login',
  identifier text not null,
  ip_hash text not null default '',
  failed_at timestamptz not null default now()
);
create index if not exists favorite_login_attempts_scope_identifier_idx
  on public.favorite_login_attempts (scope, identifier, failed_at);
create index if not exists favorite_login_attempts_scope_ip_idx
  on public.favorite_login_attempts (scope, ip_hash, failed_at);

-- Server-only access.
alter table public.favorite_categories enable row level security;
alter table public.favorite_links enable row level security;
alter table public.favorite_favicon_cache enable row level security;
alter table public.favorite_settings enable row level security;
alter table public.favorite_catalog_state enable row level security;
alter table public.favorite_users enable row level security;
alter table public.favorite_sessions enable row level security;
alter table public.favorite_user_totp enable row level security;
alter table public.favorite_user_recovery_codes enable row level security;
alter table public.favorite_webauthn_credentials enable row level security;
alter table public.favorite_auth_challenges enable row level security;
alter table public.favorite_login_attempts enable row level security;

revoke all on table
  public.favorite_categories, public.favorite_links, public.favorite_favicon_cache, public.favorite_settings,
  public.favorite_catalog_state, public.favorite_users, public.favorite_sessions, public.favorite_user_totp,
  public.favorite_user_recovery_codes, public.favorite_webauthn_credentials,
  public.favorite_auth_challenges, public.favorite_login_attempts
  from public, anon, authenticated;

grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.favorite_categories, public.favorite_links, public.favorite_favicon_cache, public.favorite_settings,
  public.favorite_catalog_state, public.favorite_users, public.favorite_sessions, public.favorite_user_totp,
  public.favorite_user_recovery_codes, public.favorite_webauthn_credentials,
  public.favorite_auth_challenges, public.favorite_login_attempts
  to service_role;
grant usage, select on sequence public.favorite_login_attempts_id_seq to service_role;

-- Catalog version: bumped atomically by triggers on all public catalog inputs.
create or replace function public.favorite_bump_catalog_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.favorite_catalog_state
    set version = version + 1, updated_at = now()
    where id = 1;
  return null;
end;
$$;

drop trigger if exists favorite_categories_bump_catalog on public.favorite_categories;
create trigger favorite_categories_bump_catalog
  after insert or update or delete on public.favorite_categories
  for each statement execute function public.favorite_bump_catalog_version();

drop trigger if exists favorite_links_bump_catalog on public.favorite_links;
create trigger favorite_links_bump_catalog
  after insert or update or delete on public.favorite_links
  for each statement execute function public.favorite_bump_catalog_version();

drop trigger if exists favorite_settings_bump_catalog on public.favorite_settings;
create trigger favorite_settings_bump_catalog
  after insert or update or delete on public.favorite_settings
  for each statement execute function public.favorite_bump_catalog_version();

drop trigger if exists favorite_users_bump_catalog_insert on public.favorite_users;
create trigger favorite_users_bump_catalog_insert
  after insert on public.favorite_users
  for each statement execute function public.favorite_bump_catalog_version();

drop trigger if exists favorite_users_bump_catalog_delete on public.favorite_users;
create trigger favorite_users_bump_catalog_delete
  after delete on public.favorite_users
  for each statement execute function public.favorite_bump_catalog_version();

create or replace function public.favorite_setup_initial_admin(
  p_id text,
  p_username text,
  p_display_name text,
  p_password_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text;
begin
  perform pg_advisory_xact_lock(hashtext('favorite_setup_initial_admin'));
  perform 1 from public.favorite_users limit 1;
  if found then
    raise exception 'INITIAL_SETUP_COMPLETE' using errcode = 'P0001';
  end if;
  v_id := btrim(coalesce(p_id, ''));
  if v_id = '' then
    v_id := gen_random_uuid()::text;
  end if;
  execute 'insert into public.favorite_users (id, username, display_name, password_hash, role, is_active, must_change_password) values ($1, $2, $3, $4, $5, true, false)'
    using v_id, lower(btrim(p_username)), coalesce(p_display_name, ''), p_password_hash, 'admin';
  return jsonb_build_object('id', v_id, 'username', lower(btrim(p_username)), 'role', 'admin');
end;
$$;

create or replace function public.favorite_create_account(
  p_actor_id text,
  p_username text,
  p_display_name text,
  p_role text,
  p_password_hash text,
  p_must_change boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text;
begin
  perform 1 from public.favorite_users where id = p_actor_id and role = 'admin' and is_active limit 1;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'editor') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;
  v_id := gen_random_uuid()::text;
  execute 'insert into public.favorite_users (id, username, display_name, password_hash, role, is_active, must_change_password) values ($1, $2, $3, $4, $5, true, $6)'
    using v_id, lower(btrim(p_username)), coalesce(p_display_name, ''), p_password_hash, p_role, coalesce(p_must_change, true);
  return jsonb_build_object('id', v_id, 'username', lower(btrim(p_username)), 'displayName', coalesce(p_display_name, ''), 'role', p_role, 'isActive', true, 'mustChangePassword', coalesce(p_must_change, true));
end;
$$;

create or replace function public.favorite_update_account_admin(
  p_actor_id text,
  p_target_id text,
  p_display_name text,
  p_role text,
  p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_target public.favorite_users%rowtype;
  v_other_admin_count integer;
begin
  perform 1 from public.favorite_users where id = p_actor_id and role = 'admin' and is_active limit 1;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  execute 'select * from public.favorite_users where id = $1 for update' into v_target using p_target_id;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_role not in ('admin', 'editor') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;
  if v_target.role = 'admin' and v_target.is_active and (p_role <> 'admin' or not p_is_active) then
    execute 'select count(*) from public.favorite_users where id <> $1 and role = $2 and is_active'
      into v_other_admin_count using p_target_id, 'admin';
    if v_other_admin_count = 0 then
      raise exception 'LAST_ADMIN' using errcode = 'P0001';
    end if;
  end if;
  update public.favorite_users
    set display_name = coalesce(p_display_name, display_name),
        role = p_role,
        is_active = p_is_active,
        updated_at = now()
    where id = p_target_id;
  if (not p_is_active) or p_role <> 'admin' then
    update public.favorite_sessions set revoked_at = now()
      where user_id = p_target_id and revoked_at is null;
  end if;
  return jsonb_build_object('id', p_target_id, 'displayName', coalesce(p_display_name, v_target.display_name), 'role', p_role, 'isActive', p_is_active);
end;
$$;

create or replace function public.favorite_reset_account_credentials(
  p_actor_id text,
  p_target_id text,
  p_password_hash text,
  p_must_change boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform 1 from public.favorite_users where id = p_actor_id and role = 'admin' and is_active limit 1;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.favorite_users where id = p_target_id limit 1;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.favorite_users
    set password_hash = p_password_hash,
        must_change_password = coalesce(p_must_change, true),
        updated_at = now()
    where id = p_target_id;
  update public.favorite_sessions set revoked_at = now()
    where user_id = p_target_id and revoked_at is null;
  return jsonb_build_object('id', p_target_id, 'mustChangePassword', coalesce(p_must_change, true));
end;
$$;

create or replace function public.favorite_reset_account_factors(
  p_actor_id text,
  p_target_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform 1 from public.favorite_users where id = p_actor_id and role = 'admin' and is_active limit 1;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  perform 1 from public.favorite_users where id = p_target_id limit 1;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  delete from public.favorite_user_totp where user_id = p_target_id;
  delete from public.favorite_webauthn_credentials where user_id = p_target_id;
  delete from public.favorite_user_recovery_codes where user_id = p_target_id;
  update public.favorite_sessions set revoked_at = now()
    where user_id = p_target_id and revoked_at is null;
  return jsonb_build_object('id', p_target_id, 'factorsReset', true);
end;
$$;

create or replace function public.favorite_change_current_password(
  p_user_id text,
  p_current_session_id text,
  p_password_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform 1 from public.favorite_users where id = p_user_id and is_active limit 1;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.favorite_users
    set password_hash = p_password_hash,
        must_change_password = false,
        updated_at = now()
    where id = p_user_id;
  update public.favorite_sessions set revoked_at = now()
    where user_id = p_user_id
      and id <> coalesce(p_current_session_id, '')
      and revoked_at is null;
  return jsonb_build_object('id', p_user_id, 'mustChangePassword', false);
end;
$$;

create or replace function public.favorite_delete_account(
  p_actor_id text,
  p_target_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_target public.favorite_users%rowtype;
  v_other_admin_count integer;
begin
  perform 1 from public.favorite_users where id = p_actor_id and role = 'admin' and is_active limit 1;
  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if p_actor_id = p_target_id then
    raise exception 'CANNOT_DELETE_SELF' using errcode = 'P0001';
  end if;
  execute 'select * from public.favorite_users where id = $1 for update' into v_target using p_target_id;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_target.role = 'admin' and v_target.is_active then
    execute 'select count(*) from public.favorite_users where id <> $1 and role = $2 and is_active'
      into v_other_admin_count using p_target_id, 'admin';
    if v_other_admin_count = 0 then
      raise exception 'LAST_ADMIN' using errcode = 'P0001';
    end if;
  end if;
  delete from public.favorite_users where id = p_target_id;
  return jsonb_build_object('id', p_target_id, 'deleted', true);
end;
$$;

create or replace function public.favorite_replace_navigation(
  p_links jsonb,
  p_categories jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_old_icons jsonb := jsonb_build_array();
  v_link_count integer := 0;
  v_category_count integer := 0;
  v_category_ids text[] := array[]::text[];
  v_parent_id text;
  v_password_hash text;
  v_created_at timestamptz;
  v_updated_at timestamptz;
  v_category_id text;
  v_icon_type text;
  v_icon_config jsonb;
  v_pinned_order integer;
  v_health_status text;
  v_health_checked_at timestamptz;
  v_health_status_code integer;
  v_health_error text;
begin
  delete from public.favorite_links;
  delete from public.favorite_categories;

  for v_item in execute 'select value from jsonb_array_elements($1)' using coalesce(p_categories, '[]'::jsonb) loop
    v_parent_id := v_item->>'parentId';
    if v_parent_id = '' then v_parent_id := null; end if;
    v_password_hash := v_item->>'passwordHash';
    if v_password_hash = '' then v_password_hash := null; end if;
    v_created_at := now();
    if coalesce(v_item->>'createdAt', '') <> '' then
      v_created_at := (v_item->>'createdAt')::timestamptz;
    end if;
    v_updated_at := now();
    if coalesce(v_item->>'updatedAt', '') <> '' then
      v_updated_at := (v_item->>'updatedAt')::timestamptz;
    end if;
    execute 'insert into public.favorite_categories (id, name, icon, parent_id, weight, password_hash, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8)'
      using v_item->>'id', coalesce(v_item->>'name', ''), coalesce(v_item->>'icon', 'Folder'), v_parent_id, coalesce((v_item->>'weight')::integer, 0), v_password_hash, v_created_at, v_updated_at;
    v_category_ids := array_append(v_category_ids, v_item->>'id');
    v_category_count := v_category_count + 1;
  end loop;

  perform 1 from public.favorite_categories where id = 'common' limit 1;
  if not found then
    execute 'insert into public.favorite_categories (id, name, icon, parent_id, weight, created_at, updated_at) values ($1, $2, $3, $4, $5, now(), now())'
      using 'common', '常用推荐', 'Star', null, 0;
    v_category_ids := array_append(v_category_ids, 'common');
    v_category_count := v_category_count + 1;
  end if;

  update public.favorite_categories set parent_id = null
    where parent_id is not null and parent_id <> all(v_category_ids);

  for v_item in execute 'select value from jsonb_array_elements($1)' using coalesce(p_links, '[]'::jsonb) loop
    v_category_id := v_item->>'categoryId';
    if coalesce(v_category_id, '') = '' then v_category_id := 'common'; end if;
    if not (v_category_id = any(v_category_ids)) then v_category_id := 'common'; end if;
    v_icon_type := v_item->>'iconType';
    if coalesce(v_icon_type, '') = '' then v_icon_type := 'google'; end if;
    if jsonb_typeof(v_item->'iconConfig') = 'object' then
      v_icon_config := v_item->'iconConfig';
    else
      v_icon_config := '{}'::jsonb;
    end if;
    v_pinned_order := null;
    if coalesce(v_item->>'pinnedOrder', '') <> '' then
      v_pinned_order := (v_item->>'pinnedOrder')::integer;
    end if;
    v_health_status := v_item->>'healthStatus';
    if coalesce(v_health_status, '') not in ('unknown', 'healthy', 'unreachable', 'blocked', 'dead') then
      v_health_status := 'unknown';
    end if;
    v_health_checked_at := null;
    if coalesce(v_item->>'healthCheckedAt', '') <> '' then
      v_health_checked_at := (v_item->>'healthCheckedAt')::timestamptz;
    end if;
    v_health_status_code := null;
    if coalesce(v_item->>'healthStatusCode', '') <> '' then
      v_health_status_code := (v_item->>'healthStatusCode')::integer;
    end if;
    v_health_error := v_item->>'healthError';
    if v_health_error = '' then v_health_error := null; end if;
    v_created_at := now();
    if coalesce(v_item->>'createdAt', '') <> '' then
      v_created_at := (v_item->>'createdAt')::timestamptz;
    end if;
    v_updated_at := now();
    if coalesce(v_item->>'updatedAt', '') <> '' then
      v_updated_at := (v_item->>'updatedAt')::timestamptz;
    end if;
    execute 'insert into public.favorite_links (id, category_id, title, url, description, icon, icon_type, icon_config, custom_icon_url, edgeone_blob_url, cloudflare_r2_url, pinned, pinned_order, sort_order, weight, health_status, health_checked_at, health_status_code, health_error, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)'
      using v_item->>'id', v_category_id, coalesce(v_item->>'title', ''), coalesce(v_item->>'url', ''), coalesce(v_item->>'description', ''), coalesce(v_item->>'icon', ''), v_icon_type, v_icon_config, coalesce(v_item->>'customIconUrl', ''), coalesce(v_item->>'edgeoneBlobUrl', ''), coalesce(v_item->>'cloudflareR2Url', ''), coalesce((v_item->>'pinned')::boolean, false), v_pinned_order, coalesce((v_item->>'order')::integer, 0), coalesce((v_item->>'weight')::integer, 0), v_health_status, v_health_checked_at, v_health_status_code, v_health_error, v_created_at, v_updated_at;
    v_link_count := v_link_count + 1;
  end loop;

  update public.favorite_links set category_id = 'common'
    where category_id <> all(v_category_ids);

  return jsonb_build_object('links', v_link_count, 'categories', v_category_count, 'oldIcons', v_old_icons);
end;
$$;

create or replace function public.favorite_sync_categories(p_categories jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_ids text[] := array[]::text[];
  v_id text;
  v_count integer := 0;
  v_parent_id text;
  v_password_hash text;
  v_created_at timestamptz;
begin
  for v_item in execute 'select value from jsonb_array_elements($1)' using coalesce(p_categories, '[]'::jsonb) loop
    v_id := v_item->>'id';
    if coalesce(v_id, '') = '' then
      continue;
    end if;
    v_ids := array_append(v_ids, v_id);
    v_parent_id := v_item->>'parentId';
    if v_parent_id = '' then v_parent_id := null; end if;
    v_password_hash := v_item->>'passwordHash';
    if v_password_hash = '' then v_password_hash := null; end if;
    v_created_at := now();
    if coalesce(v_item->>'createdAt', '') <> '' then
      v_created_at := (v_item->>'createdAt')::timestamptz;
    end if;
    perform 1 from public.favorite_categories where id = v_id limit 1;
    if found then
      if jsonb_exists(v_item, 'passwordHash') then
        update public.favorite_categories
          set name = coalesce(v_item->>'name', ''),
              icon = coalesce(v_item->>'icon', 'Folder'),
              parent_id = v_parent_id,
              weight = coalesce((v_item->>'weight')::integer, 0),
              password_hash = v_password_hash,
              updated_at = now()
          where id = v_id;
      else
        update public.favorite_categories
          set name = coalesce(v_item->>'name', ''),
              icon = coalesce(v_item->>'icon', 'Folder'),
              parent_id = v_parent_id,
              weight = coalesce((v_item->>'weight')::integer, 0),
              updated_at = now()
          where id = v_id;
      end if;
    else
      execute 'insert into public.favorite_categories (id, name, icon, parent_id, weight, password_hash, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, now())'
        using v_id, coalesce(v_item->>'name', ''), coalesce(v_item->>'icon', 'Folder'), v_parent_id, coalesce((v_item->>'weight')::integer, 0), v_password_hash, v_created_at;
    end if;
    v_count := v_count + 1;
  end loop;

  -- Never delete the required default category.
  perform 1 from public.favorite_categories where id = 'common' limit 1;
  if not found then
    execute 'insert into public.favorite_categories (id, name, icon, weight, created_at, updated_at) values ($1, $2, $3, $4, now(), now())'
      using 'common', '常用推荐', 'Star', 0;
  end if;
  v_ids := array_append(v_ids, 'common');
  update public.favorite_links set category_id = 'common', updated_at = now()
    where category_id <> all(v_ids);
  update public.favorite_categories set parent_id = null, updated_at = now()
    where parent_id is not null and parent_id <> all(v_ids);
  delete from public.favorite_categories where id <> all(v_ids);
  return jsonb_build_object('count', v_count);
end;
$$;

create or replace function public.favorite_reorder_links(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_count integer := 0;
  v_id text;
  v_pinned_order integer;
begin
  for v_item in execute 'select value from jsonb_array_elements($1)' using coalesce(p_items, '[]'::jsonb) loop
    v_id := v_item->>'id';
    if coalesce(v_id, '') = '' then
      continue;
    end if;
    if jsonb_exists(v_item, 'pinnedOrder') then
      v_pinned_order := null;
      if coalesce(v_item->>'pinnedOrder', '') <> '' then
        v_pinned_order := (v_item->>'pinnedOrder')::integer;
      end if;
      update public.favorite_links
        set sort_order = coalesce((v_item->>'order')::integer, sort_order),
            weight = coalesce((v_item->>'weight')::integer, weight),
            pinned_order = v_pinned_order,
            pinned = coalesce((v_item->>'pinned')::boolean, pinned),
            updated_at = now()
        where id = v_id;
    else
      update public.favorite_links
        set sort_order = coalesce((v_item->>'order')::integer, sort_order),
            weight = coalesce((v_item->>'weight')::integer, weight),
            pinned = coalesce((v_item->>'pinned')::boolean, pinned),
            updated_at = now()
        where id = v_id;
    end if;
    if found then v_count := v_count + 1; end if;
  end loop;
  return jsonb_build_object('count', v_count);
end;
$$;

create or replace function public.favorite_consume_auth_challenge(
  p_id text,
  p_token_hash text,
  p_purpose text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.favorite_auth_challenges%rowtype;
begin
  update public.favorite_auth_challenges
    set consumed_at = now()
    where id = p_id
      and purpose = p_purpose
      and ((p_token_hash is null and token_hash is null) or token_hash = p_token_hash)
      and consumed_at is null
      and expires_at > now()
    returning * into v_row;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_row.id,
    'userId', v_row.user_id,
    'purpose', v_row.purpose,
    'challenge', v_row.challenge,
    'payload', v_row.payload
  );
end;
$$;

create or replace function public.favorite_consume_recovery_code(
  p_user_id text,
  p_code_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text;
begin
  update public.favorite_user_recovery_codes
    set used_at = now()
    where user_id = p_user_id and code_hash = p_code_hash and used_at is null
    returning id into v_id;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.favorite_consume_totp_step(
  p_user_id text,
  p_step bigint
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.favorite_user_totp
    set last_used_step = p_step, updated_at = now()
    where user_id = p_user_id
      and enabled_at is not null
      and (last_used_step is null or last_used_step < p_step);
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.favorite_replace_recovery_codes(
  p_user_id text,
  p_hashes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_hash text;
  v_count integer := 0;
begin
  perform 1 from public.favorite_users where id = p_user_id limit 1;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  delete from public.favorite_user_recovery_codes where user_id = p_user_id;
  for v_hash in execute 'select jsonb_array_elements_text($1)' using coalesce(p_hashes, '[]'::jsonb) loop
    execute 'insert into public.favorite_user_recovery_codes (id, user_id, code_hash) values ($1, $2, $3)'
      using gen_random_uuid()::text, p_user_id, v_hash;
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('count', v_count);
end;
$$;

create or replace function public.favorite_delete_category_cascade(p_category_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_category_id = 'common' then
    raise exception 'CANNOT_DELETE_COMMON' using errcode = 'P0001';
  end if;
  perform 1 from public.favorite_categories where id = p_category_id limit 1;
  if not found then
    return jsonb_build_object('deleted', false);
  end if;
  update public.favorite_links set category_id = 'common', updated_at = now()
    where category_id = p_category_id;
  update public.favorite_categories set parent_id = null, updated_at = now()
    where parent_id = p_category_id;
  delete from public.favorite_categories where id = p_category_id;
  return jsonb_build_object('deleted', true);
end;
$$;

create or replace function public.favorite_update_link_health(p_updates jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_item jsonb;
  v_count integer := 0;
  v_status text;
  v_checked_at timestamptz;
  v_status_code integer;
  v_error text;
begin
  for v_item in execute 'select value from jsonb_array_elements($1)' using coalesce(p_updates, '[]'::jsonb) loop
    v_status := v_item->>'status';
    if coalesce(v_status, '') = '' then v_status := 'unknown'; end if;
    v_checked_at := now();
    if coalesce(v_item->>'checkedAt', '') <> '' then
      v_checked_at := (v_item->>'checkedAt')::timestamptz;
    end if;
    v_status_code := null;
    if coalesce(v_item->>'statusCode', '') <> '' then
      v_status_code := (v_item->>'statusCode')::integer;
    end if;
    v_error := v_item->>'error';
    if v_error = '' then v_error := null; end if;
    update public.favorite_links
      set health_status = v_status,
          health_checked_at = v_checked_at,
          health_status_code = v_status_code,
          health_error = v_error,
          updated_at = now()
      where id = v_item->>'id';
    if found then v_count := v_count + 1; end if;
  end loop;
  return jsonb_build_object('count', v_count);
end;
$$;

create or replace function public.favorite_cleanup_expired_auth_data()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_sessions integer := 0;
  v_challenges integer := 0;
  v_attempts integer := 0;
begin
  delete from public.favorite_sessions
    where expires_at < now() or (revoked_at is not null and revoked_at < now() - interval '7 days');
  get diagnostics v_sessions = row_count;
  delete from public.favorite_auth_challenges
    where expires_at < now() or (consumed_at is not null and consumed_at < now() - interval '1 day');
  get diagnostics v_challenges = row_count;
  delete from public.favorite_login_attempts
    where failed_at < now() - interval '24 hours';
  get diagnostics v_attempts = row_count;
  return jsonb_build_object('sessions', v_sessions, 'challenges', v_challenges, 'attempts', v_attempts);
end;
$$;

-- Only service_role may execute server functions.
revoke all on function public.favorite_setup_initial_admin(text, text, text, text) from public, anon, authenticated;
revoke all on function public.favorite_create_account(text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.favorite_update_account_admin(text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.favorite_reset_account_credentials(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.favorite_reset_account_factors(text, text) from public, anon, authenticated;
revoke all on function public.favorite_change_current_password(text, text, text) from public, anon, authenticated;
revoke all on function public.favorite_delete_account(text, text) from public, anon, authenticated;
revoke all on function public.favorite_replace_navigation(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.favorite_sync_categories(jsonb) from public, anon, authenticated;
revoke all on function public.favorite_reorder_links(jsonb) from public, anon, authenticated;
revoke all on function public.favorite_consume_auth_challenge(text, text, text) from public, anon, authenticated;
revoke all on function public.favorite_consume_recovery_code(text, text) from public, anon, authenticated;
revoke all on function public.favorite_consume_totp_step(text, bigint) from public, anon, authenticated;
revoke all on function public.favorite_replace_recovery_codes(text, jsonb) from public, anon, authenticated;
revoke all on function public.favorite_delete_category_cascade(text) from public, anon, authenticated;
revoke all on function public.favorite_update_link_health(jsonb) from public, anon, authenticated;
revoke all on function public.favorite_cleanup_expired_auth_data() from public, anon, authenticated;
revoke all on function public.favorite_bump_catalog_version() from public, anon, authenticated;

grant execute on function public.favorite_setup_initial_admin(text, text, text, text) to service_role;
grant execute on function public.favorite_create_account(text, text, text, text, text, boolean) to service_role;
grant execute on function public.favorite_update_account_admin(text, text, text, text, boolean) to service_role;
grant execute on function public.favorite_reset_account_credentials(text, text, text, boolean) to service_role;
grant execute on function public.favorite_reset_account_factors(text, text) to service_role;
grant execute on function public.favorite_change_current_password(text, text, text) to service_role;
grant execute on function public.favorite_delete_account(text, text) to service_role;
grant execute on function public.favorite_replace_navigation(jsonb, jsonb) to service_role;
grant execute on function public.favorite_sync_categories(jsonb) to service_role;
grant execute on function public.favorite_reorder_links(jsonb) to service_role;
grant execute on function public.favorite_consume_auth_challenge(text, text, text) to service_role;
grant execute on function public.favorite_consume_recovery_code(text, text) to service_role;
grant execute on function public.favorite_consume_totp_step(text, bigint) to service_role;
grant execute on function public.favorite_replace_recovery_codes(text, jsonb) to service_role;
grant execute on function public.favorite_delete_category_cascade(text) to service_role;
grant execute on function public.favorite_update_link_health(jsonb) to service_role;
grant execute on function public.favorite_cleanup_expired_auth_data() to service_role;
