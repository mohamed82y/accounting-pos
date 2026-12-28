-- Run once in Supabase > SQL Editor. Adds the per-user sync table used by the Windows app (Hisba).
-- It does NOT touch your existing tables (shop_data, app_subscriptions, ...).
create table if not exists public.sync_records (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  tbl        text        not null,
  uuid       text        not null,
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  device     text,
  updated_at timestamptz not null default now(),
  primary key (user_id, tbl, uuid)
);
create index if not exists sync_records_pull on public.sync_records (user_id, updated_at);
alter table public.sync_records enable row level security;
drop policy if exists "own rows" on public.sync_records;
create policy "own rows" on public.sync_records for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
