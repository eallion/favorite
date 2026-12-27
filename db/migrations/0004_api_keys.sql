create table if not exists public.favorite_api_keys (
  id text primary key,
  name text not null default '',
  key_prefix text not null default '',
  key_hash text not null unique,
  can_read boolean not null default true,
  can_write boolean not null default true,
  can_delete boolean not null default false,
  created_by text null references public.favorite_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz null
);

alter table public.favorite_api_keys enable row level security;

revoke all on table public.favorite_api_keys from public, anon, authenticated;
grant select, insert, update, delete on table public.favorite_api_keys to service_role;
