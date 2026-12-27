alter table public.favorite_links add column if not exists hidden boolean not null default false;
alter table public.favorite_links add column if not exists health_fail_count integer not null default 0;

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
  v_health_fail_count integer;
  v_hidden boolean;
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
    v_health_fail_count := coalesce((v_item->>'healthFailCount')::integer, 0);
    if v_health_fail_count < 0 then v_health_fail_count := 0; end if;
    v_hidden := coalesce((v_item->>'hidden')::boolean, false);
    v_created_at := now();
    if coalesce(v_item->>'createdAt', '') <> '' then
      v_created_at := (v_item->>'createdAt')::timestamptz;
    end if;
    v_updated_at := now();
    if coalesce(v_item->>'updatedAt', '') <> '' then
      v_updated_at := (v_item->>'updatedAt')::timestamptz;
    end if;
    execute 'insert into public.favorite_links (id, category_id, title, url, description, icon, icon_type, icon_config, custom_icon_url, edgeone_blob_url, cloudflare_r2_url, pinned, pinned_order, sort_order, weight, health_status, health_checked_at, health_status_code, health_error, health_fail_count, hidden, created_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)'
      using v_item->>'id', v_category_id, coalesce(v_item->>'title', ''), coalesce(v_item->>'url', ''), coalesce(v_item->>'description', ''), coalesce(v_item->>'icon', ''), v_icon_type, v_icon_config, coalesce(v_item->>'customIconUrl', ''), coalesce(v_item->>'edgeoneBlobUrl', ''), coalesce(v_item->>'cloudflareR2Url', ''), coalesce((v_item->>'pinned')::boolean, false), v_pinned_order, coalesce((v_item->>'order')::integer, 0), coalesce((v_item->>'weight')::integer, 0), v_health_status, v_health_checked_at, v_health_status_code, v_health_error, v_health_fail_count, v_hidden, v_created_at, v_updated_at;
    v_link_count := v_link_count + 1;
  end loop;

  update public.favorite_links set category_id = 'common'
    where category_id <> all(v_category_ids);

  return jsonb_build_object('links', v_link_count, 'categories', v_category_count, 'oldIcons', v_old_icons);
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
  v_fail_count integer;
  v_has_hidden boolean;
  v_hidden boolean;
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
    v_fail_count := coalesce((v_item->>'healthFailCount')::integer, 0);
    if v_fail_count < 0 then v_fail_count := 0; end if;
    v_has_hidden := jsonb_exists(v_item, 'hidden');
    v_hidden := false;
    if v_has_hidden then
      v_hidden := coalesce((v_item->>'hidden')::boolean, false);
    end if;
    update public.favorite_links
      set health_status = v_status,
          health_checked_at = v_checked_at,
          health_status_code = v_status_code,
          health_error = v_error,
          health_fail_count = v_fail_count,
          hidden = case when v_has_hidden then v_hidden else hidden end,
          updated_at = now()
      where id = v_item->>'id';
    if found then v_count := v_count + 1; end if;
  end loop;
  return jsonb_build_object('count', v_count);
end;
$$;
