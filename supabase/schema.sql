-- Riffbook on Supabase: accounts, private tab library, practice time, public sharing and reports.
-- Use a project of its own (not Setbook's). Run once in the SQL editor of a new project.
--
-- Security model
--   * Row-level security on every table. Tabs are readable only by their owner, unless the owner made them public.
--   * Owners are set by triggers from auth.uid(), never from what the browser sends.
--   * Files live in a private storage bucket, one folder per user. A file is readable by its owner,
--     and by anyone only while its tab is public.
--   * Reports can be sent about public tabs only, and nobody can read them through the API.
--   * delete_account() is the only SECURITY DEFINER function, kept in a schema the API can't see.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------- tabs ----------
create table if not exists public.tabs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  artist text not null default '' check (char_length(artist) <= 120),
  kind text not null check (kind in ('tex', 'file')),
  tex text check (tex is null or octet_length(tex) <= 500000),
  raw text check (raw is null or octet_length(raw) <= 200000), -- the original text of a pasted tab, so it can be edited later
  file_ext text check (file_ext is null or file_ext ~ '^(gp|gp3|gp4|gp5|gpx|xml|musicxml|mxl|capx)$'),
  -- The sleeve: a small re-encoded JPEG (no camera data), a thumbnail for lists, and the colours the page uses.
  cover text check (cover is null or (octet_length(cover) <= 300000 and cover ~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  cover_thumb text check (cover_thumb is null or (octet_length(cover_thumb) <= 24000 and cover_thumb ~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  palette jsonb check (palette is null or (
    jsonb_typeof(palette) = 'object' and pg_column_size(palette) < 200
    and coalesce(palette->>'base', '') ~ '^#[0-9a-fA-F]{6}$'
    and (palette->>'accent' is null or palette->>'accent' ~ '^#[0-9a-fA-F]{6}$')
  )),
  genre text check (genre is null or genre in ('blackmetal','doom','metal','punk','rock','indie','blues','jazz','folk','classical','pop','other')),
  youtube jsonb check (youtube is null or (jsonb_typeof(youtube) = 'object' and pg_column_size(youtube) < 20000)),
  is_public boolean not null default false,
  rights text check (rights is null or rights in ('own', 'pd', 'permission')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A public tab must say why it may be shared.
  constraint public_needs_rights check (not is_public or rights is not null),
  constraint kind_matches check ((kind = 'tex' and tex is not null and file_ext is null) or (kind = 'file' and file_ext is not null and tex is null))
);
create index if not exists tabs_user_idx on public.tabs (user_id, updated_at desc);
create index if not exists tabs_public_idx on public.tabs (updated_at desc) where is_public;

create or replace function private.tabs_stamp() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.created_at := now();
  else
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.kind := old.kind;          -- a tab can't change from text to file or back
    new.file_ext := old.file_ext;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists tabs_stamp on public.tabs;
create trigger tabs_stamp before insert or update on public.tabs for each row execute function private.tabs_stamp();

alter table public.tabs enable row level security;
drop policy if exists "read own or public" on public.tabs;
create policy "read own or public" on public.tabs for select to anon, authenticated
  using (is_public or user_id = (select auth.uid()));
drop policy if exists "insert own" on public.tabs;
create policy "insert own" on public.tabs for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "update own" on public.tabs;
create policy "update own" on public.tabs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "delete own" on public.tabs;
create policy "delete own" on public.tabs for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------- practice time ----------
create table if not exists public.practice (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tab_id text not null check (tab_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  day date not null,
  seconds integer not null default 0 check (seconds >= 0 and seconds <= 86400),
  primary key (user_id, tab_id, day)
);
alter table public.practice enable row level security;
drop policy if exists "own practice" on public.practice;
create policy "own practice" on public.practice for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Adds seconds to a day. Days more than two days away from today (either way) are refused.
create or replace function public.log_practice(p_tab text, p_day date, p_seconds integer) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_seconds is null or p_seconds < 1 or p_seconds > 86400 then raise exception 'Invalid duration.'; end if;
  if p_day is null or abs(p_day - current_date) > 2 then raise exception 'Invalid day.'; end if;
  insert into public.practice as p (user_id, tab_id, day, seconds)
  values (auth.uid(), p_tab, p_day, p_seconds)
  on conflict (user_id, tab_id, day) do update set seconds = least(86400, p.seconds + excluded.seconds);
end $$;

-- ---------- reports ----------
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  tab_id uuid references public.tabs (id) on delete set null,
  reporter uuid default auth.uid() references auth.users (id) on delete set null,
  reason text not null check (reason in ('copyright', 'unlicensed', 'offensive', 'other')),
  details text not null check (char_length(details) between 1 and 2000),
  contact text check (contact is null or char_length(contact) <= 200),
  created_at timestamptz not null default now()
);
alter table public.reports enable row level security;
drop policy if exists "report public tabs" on public.reports;
create policy "report public tabs" on public.reports for insert to anon, authenticated
  with check (
    reporter is not distinct from auth.uid()
    and exists (select 1 from public.tabs t where t.id = tab_id and t.is_public)
  );
-- No select policy: reports are read in the Supabase dashboard (Table editor > reports).

-- ---------- files ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('tab-files', 'tab-files', false, 5242880)
on conflict (id) do update set public = false, file_size_limit = 5242880;

drop policy if exists "tab files: owner writes" on storage.objects;
create policy "tab files: owner writes" on storage.objects for insert to authenticated
  with check (bucket_id = 'tab-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tab files: owner updates" on storage.objects;
create policy "tab files: owner updates" on storage.objects for update to authenticated
  using (bucket_id = 'tab-files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'tab-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tab files: owner deletes" on storage.objects;
create policy "tab files: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'tab-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tab files: owner or public tab reads" on storage.objects;
create policy "tab files: owner or public tab reads" on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'tab-files' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.tabs t
        where t.is_public and t.kind = 'file'
          and storage.objects.name = t.user_id::text || '/' || t.id::text || '.' || t.file_ext
      )
    )
  );

-- ---------- delete my account (GDPR erasure) ----------
-- The app deletes the user's files through the Storage API first (Supabase blocks deleting storage rows in SQL);
-- removing the auth user then cascades to tabs and practice.
create or replace function private.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
end $$;
create or replace function public.delete_account() returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.delete_account();
  return jsonb_build_object('deleted', true);
end $$;

-- ---------- grants ----------
revoke all on public.tabs, public.practice, public.reports from anon, authenticated;
grant select on public.tabs to anon, authenticated;
grant insert, update, delete on public.tabs to authenticated;
grant select, insert, update, delete on public.practice to authenticated;
grant insert on public.reports to anon, authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.log_practice(text, date, integer), public.delete_account() to authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on function private.delete_account(), private.tabs_stamp() to authenticated;
