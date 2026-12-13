-- Bradley Analytics accounts: the whole database setup, in one run.
-- Supabase > SQL Editor > New query > paste all of this > Run. Safe to run again (it only adds what's missing).
--
--   profiles     one row per account: the leaderboard name, favorite team, live game alert settings, admin or not
--   game_scores  each account's best score per game per day (Daily Play, 82-0, GM Daily Challenge, Guess the Analytics)
--   page_views   one row per page opened on the site (no IP addresses, no names): your admin page's visitor numbers
--
-- Every table is locked by row level security: an account reads and changes only its own rows; the site's visitors can
-- only ADD page views (never read them); only an admin account reads everything (through admin_overview()).

-- ------------------------------------------------------------------ profiles
create table if not exists public.profiles (
  id            uuid primary key references auth.users on delete cascade,
  username      text unique check (username is null or char_length(username) between 2 and 24),
  favorite_team text check (favorite_team is null or char_length(favorite_team) <= 4),
  alert_prefs   jsonb,
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen     timestamptz
);
alter table public.profiles enable row level security;

-- is the signed-in account an admin? (used by the rules below; runs with the table owner's rights, so no loop)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
$$;

drop policy if exists "profiles: read own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select using (auth.uid() = id or public.is_admin());
drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- nobody makes themselves an admin from the site (only from this SQL editor, where there's no signed-in account)
create or replace function public.guard_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin is distinct from old.is_admin and auth.uid() is not null then
    raise exception 'not allowed';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_admin on public.profiles;
create trigger profiles_guard_admin before update on public.profiles
  for each row execute function public.guard_admin();

-- every new account gets its profile row at once
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------------ game scores
create table if not exists public.game_scores (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  game       text not null check (char_length(game) <= 60),
  day        date not null,
  score      numeric not null,
  extra      jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, game, day)
);
alter table public.game_scores enable row level security;
drop policy if exists "scores: read own or admin" on public.game_scores;
create policy "scores: read own or admin" on public.game_scores
  for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "scores: add own" on public.game_scores;
create policy "scores: add own" on public.game_scores
  for insert with check (auth.uid() = user_id);
drop policy if exists "scores: update own" on public.game_scores;
create policy "scores: update own" on public.game_scores
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------------------ page views
create table if not exists public.page_views (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  path     text not null check (char_length(path) <= 200),
  section  text check (section is null or char_length(section) <= 60),
  visitor  text check (visitor is null or char_length(visitor) <= 40),
  user_id  uuid default auth.uid(),
  device   text check (device is null or char_length(device) <= 20),
  referrer text check (referrer is null or char_length(referrer) <= 200)
);
create index if not exists page_views_at on public.page_views (at desc);
alter table public.page_views enable row level security;
drop policy if exists "views: anyone adds" on public.page_views;
create policy "views: anyone adds" on public.page_views
  for insert to anon, authenticated with check (user_id is null or user_id = auth.uid());
drop policy if exists "views: admin reads" on public.page_views;
create policy "views: admin reads" on public.page_views
  for select using (public.is_admin());

-- ------------------------------------------------------------------ the admin page's numbers, in one call
create or replace function public.admin_overview(days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => days); result jsonb;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select jsonb_build_object(
    'accounts',      (select count(*) from public.profiles),
    'new_accounts',  (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'active_7d',     (select count(*) from public.profiles where last_seen > now() - interval '7 days'),
    'views_today',   (select count(*) from public.page_views where at > date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York'),
    'visitors_today',(select count(distinct visitor) from public.page_views where at > date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York'),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', dd, 'views', n, 'visitors', v) order by dd) from (
        select to_char(at at time zone 'America/New_York', 'YYYY-MM-DD') dd, count(*) n, count(distinct visitor) v
        from public.page_views where at > since group by 1) x), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'views', n, 'visitors', v) order by n desc) from (
        select path, count(*) n, count(distinct visitor) v
        from public.page_views where at > since group by path order by count(*) desc limit 15) y), '[]'::jsonb),
    'devices', coalesce((select jsonb_object_agg(coalesce(device, 'unknown'), n) from (
        select device, count(*) n from public.page_views where at > since group by device) z), '{}'::jsonb),
    'referrers', coalesce((select jsonb_agg(jsonb_build_object('from', referrer, 'views', n) order by n desc) from (
        select referrer, count(*) n
        from public.page_views where at > since and referrer is not null and referrer <> '' group by referrer order by count(*) desc limit 10) w), '[]'::jsonb),
    'games', coalesce((select jsonb_agg(jsonb_build_object('game', g, 'plays', n, 'players', pl, 'best', b) order by n desc) from (
        select split_part(game, '~', 1) g, count(*) n, count(distinct user_id) pl, max(score) b
        from public.game_scores where created_at > since group by 1) v), '[]'::jsonb),
    'recent_accounts', coalesce((select jsonb_agg(jsonb_build_object('username', coalesce(username, '(no name yet)'), 'team', favorite_team, 'joined', created_at, 'last_seen', last_seen) order by created_at desc) from (
        select username, favorite_team, created_at, last_seen
        from public.profiles order by created_at desc limit 10) u), '[]'::jsonb)
  ) into result;
  return result;
end $$;
grant execute on function public.admin_overview(int) to authenticated;

-- ------------------------------------------------------------------ what the site may do with each table (the rules above
-- still decide which rows)
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.game_scores to authenticated;
grant insert on public.page_views to anon, authenticated;
grant select on public.page_views to authenticated;
