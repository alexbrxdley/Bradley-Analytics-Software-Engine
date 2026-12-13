-- Bradley Analytics, database part 2: @usernames, profile pictures, public profiles, and Teams (Upload Your Stats).
-- Run it once in Supabase > SQL Editor > New query > paste all of this > Run (after schema.sql, which is already in).
-- Safe to run again: it only adds what's missing and replaces its own rules.

-- ================================================================== usernames and profiles
alter table public.profiles add column if not exists display_name text check (display_name is null or char_length(display_name) <= 40);
alter table public.profiles add column if not exists avatar_url   text check (avatar_url is null or char_length(avatar_url) <= 500);
alter table public.profiles add column if not exists bio          text check (bio is null or char_length(bio) <= 160);

-- usernames like Instagram's: 3 to 20 lowercase letters, numbers, dots and underscores (shown as @alexbrxdley)
alter table public.profiles drop constraint if exists profiles_username_handle;
alter table public.profiles add constraint profiles_username_handle
  check (username is null or username ~ '^[a-z0-9._]{3,20}$') not valid;
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

-- is a username free? (the Account page checks while you type)
create or replace function public.username_free(u text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(u) and id is distinct from auth.uid())
$$;
grant execute on function public.username_free(text) to anon, authenticated;

-- what anyone may see of an account (never the email, alert settings or admin flag)
create or replace view public.public_profiles as
  select id, username, display_name, avatar_url, favorite_team, bio, created_at
  from public.profiles where username is not null;
grant select on public.public_profiles to anon, authenticated;

-- a profile page: the account and all its game stats, by username
create or replace function public.profile_page(u text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p record; result jsonb;
begin
  select id, username, display_name, avatar_url, favorite_team, bio, created_at into p
    from public.profiles where lower(username) = lower(u);
  if p.id is null then return null; end if;
  select jsonb_build_object(
    'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'favorite_team', p.favorite_team, 'bio', p.bio, 'joined', p.created_at,
    'games', coalesce((select jsonb_agg(g order by g->>'game') from (
        select jsonb_build_object('game', game, 'plays', count(*), 'best', max(score), 'avg', round(avg(score)::numeric, 1),
          'last', max(day), 'best_day', (array_agg(day order by score desc, day))[1]) g
        from public.game_scores where user_id = p.id and position('~' in game) = 0 group by game) x), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r order by (r->>'day') desc, r->>'game') from (
        select jsonb_build_object('game', game, 'day', day, 'score', score, 'extra', extra) r
        from public.game_scores where user_id = p.id and position('~' in game) = 0 order by day desc limit 60) y), '[]'::jsonb),
    'days_played', (select count(distinct day) from public.game_scores where user_id = p.id),
    'streak', (with d as (select distinct day from public.game_scores where user_id = p.id),
                    r as (select day, day - (row_number() over (order by day))::int as grp from d)
               select coalesce(max(n), 0) from (select count(*) n, max(day) last from r group by grp) s
               where last >= (now() at time zone 'America/New_York')::date - 1),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url, 'role', m.role))
        from public.team_members m join public.teams t on t.id = m.team_id where m.user_id = p.id and t.is_public), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- ================================================================== profile pictures (Supabase Storage)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('team-logos', 'team-logos', true, 2097152, array['image/jpeg','image/png','image/webp','image/svg+xml'])
  on conflict (id) do nothing;

drop policy if exists "avatars: own folder" on storage.objects;
create policy "avatars: own folder" on storage.objects for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ================================================================== teams (Upload Your Stats)
create table if not exists public.teams (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (char_length(name) between 2 and 60),
  short_name      text check (short_name is null or char_length(short_name) <= 6),
  level           text not null default 'High school' check (level in ('High school','College','AAU / Club','Middle school','Rec / Adult','Pro','Other')),
  school          text check (school is null or char_length(school) <= 80),
  city            text check (city is null or char_length(city) <= 60),
  season          text check (season is null or char_length(season) <= 20),
  logo_url        text check (logo_url is null or char_length(logo_url) <= 500),
  color_primary   text not null default '#D4AF37' check (color_primary ~ '^#[0-9A-Fa-f]{6}$'),
  color_secondary text not null default '#111111' check (color_secondary ~ '^#[0-9A-Fa-f]{6}$'),
  is_public       boolean not null default false,
  player_code     text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  coach_code      text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  created_by      uuid not null default auth.uid() references auth.users on delete cascade,
  created_at      timestamptz not null default now()
);
create table if not exists public.team_members (
  team_id   uuid not null references public.teams on delete cascade,
  user_id   uuid not null references auth.users on delete cascade,
  role      text not null check (role in ('coach','player')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
-- the roster (players exist here before they have accounts; a player who joins links himself to his line)
create table if not exists public.team_players (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  number     text check (number is null or char_length(number) <= 3),
  position   text check (position is null or position in ('PG','SG','SF','PF','C','G','F','G/F','F/C')),
  grad_year  int check (grad_year is null or grad_year between 2000 and 2100),
  height     text check (height is null or char_length(height) <= 8),
  user_id    uuid references auth.users on delete set null,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.team_games (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams on delete cascade,
  played_on  date not null,
  opponent   text not null check (char_length(opponent) between 1 and 60),
  site       text not null default 'Home' check (site in ('Home','Away','Neutral')),
  kind       text not null default 'Game' check (kind in ('Game','Scrimmage','Tournament','Playoff','Practice')),
  team_score int check (team_score is null or team_score between 0 and 300),
  opp_score  int check (opp_score is null or opp_score between 0 and 300),
  notes      text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
-- one player's box score line in one game (the stats high school scorebooks keep)
create table if not exists public.player_game_stats (
  game_id   uuid not null references public.team_games on delete cascade,
  player_id uuid not null references public.team_players on delete cascade,
  team_id   uuid not null references public.teams on delete cascade,
  started boolean not null default false,
  min  numeric check (min is null or min between 0 and 80),
  pts  int not null default 0 check (pts between 0 and 150),
  fgm  int not null default 0, fga  int not null default 0,
  tpm  int not null default 0, tpa  int not null default 0,
  ftm  int not null default 0, fta  int not null default 0,
  oreb int not null default 0, dreb int not null default 0,
  ast  int not null default 0, stl  int not null default 0, blk int not null default 0,
  tov  int not null default 0, pf   int not null default 0,
  plus_minus int,
  primary key (game_id, player_id),
  check (fgm <= fga and tpm <= tpa and ftm <= fta and tpm <= fgm)
);
-- a coach's assignment for the team: a message tied to a stat or chart, for the next practice or film session
create table if not exists public.team_assignments (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams on delete cascade,
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  title      text not null check (char_length(title) between 2 and 80),
  body       text check (body is null or char_length(body) <= 2000),
  stat_key   text check (stat_key is null or char_length(stat_key) <= 20),
  chart      text check (chart is null or char_length(chart) <= 30),
  player_id  uuid references public.team_players on delete set null,
  due_on     date,
  created_at timestamptz not null default now()
);
create table if not exists public.assignment_status (
  assignment_id uuid not null references public.team_assignments on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  seen_at       timestamptz,
  done_at       timestamptz,
  note          text check (note is null or char_length(note) <= 500),
  primary key (assignment_id, user_id)
);

-- who is on a team, and who coaches it (used by the rules below)
create or replace function public.is_team_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where team_id = t and user_id = auth.uid()) or public.is_admin()
$$;
create or replace function public.is_team_coach(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and role = 'coach') or public.is_admin()
$$;

-- whoever creates a team is its first coach
create or replace function public.team_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.team_members (team_id, user_id, role) values (new.id, new.created_by, 'coach') on conflict do nothing;
  return new;
end $$;
drop trigger if exists team_created on public.teams;
create trigger team_created after insert on public.teams for each row execute function public.team_created();

-- joining with a code: the player code makes you a player, the coach code a coach
create or replace function public.join_team(code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.teams; r text;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into t from public.teams where player_code = upper(trim(code));
  if t.id is not null then r := 'player'; else
    select * into t from public.teams where coach_code = upper(trim(code));
    if t.id is not null then r := 'coach'; end if;
  end if;
  if t.id is null then raise exception 'That code doesn''t match a team.'; end if;
  insert into public.team_members (team_id, user_id, role) values (t.id, auth.uid(), r)
    on conflict (team_id, user_id) do update set role = case when excluded.role = 'coach' then 'coach' else team_members.role end;
  return jsonb_build_object('team_id', t.id, 'name', t.name, 'role', r);
end $$;
grant execute on function public.join_team(text) to authenticated;

-- a player says which roster line is him (only a line no one else has claimed)
create or replace function public.claim_player(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tp public.team_players;
begin
  select * into tp from public.team_players where id = p;
  if tp.id is null or not public.is_team_member(tp.team_id) then raise exception 'not on this team'; end if;
  if tp.user_id is not null and tp.user_id <> auth.uid() then raise exception 'Someone already claimed this player.'; end if;
  update public.team_players set user_id = null where team_id = tp.team_id and user_id = auth.uid();
  update public.team_players set user_id = auth.uid() where id = p;
end $$;
grant execute on function public.claim_player(uuid) to authenticated;

alter table public.teams             enable row level security;
alter table public.team_members      enable row level security;
alter table public.team_players      enable row level security;
alter table public.team_games        enable row level security;
alter table public.player_game_stats enable row level security;
alter table public.team_assignments  enable row level security;
alter table public.assignment_status enable row level security;

-- teams: members read; a public team's name and logo anyone reads; anyone signed in creates one; coaches change it
drop policy if exists "teams: read" on public.teams;
create policy "teams: read" on public.teams for select using (public.is_team_member(id) or is_public or created_by = auth.uid());
drop policy if exists "teams: create" on public.teams;
create policy "teams: create" on public.teams for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "teams: coach edits" on public.teams;
create policy "teams: coach edits" on public.teams for update using (public.is_team_coach(id)) with check (public.is_team_coach(id));
drop policy if exists "teams: coach deletes" on public.teams;
create policy "teams: coach deletes" on public.teams for delete using (public.is_team_coach(id));

-- members: teammates see each other; a coach removes people; you can leave
drop policy if exists "members: read" on public.team_members;
create policy "members: read" on public.team_members for select using (public.is_team_member(team_id));
drop policy if exists "members: coach or self removes" on public.team_members;
create policy "members: coach or self removes" on public.team_members for delete using (public.is_team_coach(team_id) or user_id = auth.uid());
drop policy if exists "members: coach changes roles" on public.team_members;
create policy "members: coach changes roles" on public.team_members for update using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));

-- roster, games, box scores: the team reads; coaches write
do $$ declare t text; begin
  foreach t in array array['team_players','team_games','player_game_stats'] loop
    execute format('drop policy if exists "%1$s: team reads" on public.%1$s', t);
    execute format('create policy "%1$s: team reads" on public.%1$s for select using (public.is_team_member(team_id))', t);
    execute format('drop policy if exists "%1$s: coach writes" on public.%1$s', t);
    execute format('create policy "%1$s: coach writes" on public.%1$s for all using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id))', t);
  end loop;
end $$;

-- assignments: the team reads; coaches write; each player keeps his own seen/done/note
drop policy if exists "assignments: team reads" on public.team_assignments;
create policy "assignments: team reads" on public.team_assignments for select using (public.is_team_member(team_id));
drop policy if exists "assignments: coach writes" on public.team_assignments;
create policy "assignments: coach writes" on public.team_assignments for all using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
drop policy if exists "status: own" on public.assignment_status;
create policy "status: own" on public.assignment_status for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "status: coach reads" on public.assignment_status;
create policy "status: coach reads" on public.assignment_status for select
  using (public.is_team_coach((select team_id from public.team_assignments a where a.id = assignment_id)));

-- team logos: a team's coaches upload into the team's own folder
drop policy if exists "team logos: coaches" on storage.objects;
create policy "team logos: coaches" on storage.objects for all to authenticated
  using (bucket_id = 'team-logos' and public.is_team_coach(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'team-logos' and public.is_team_coach(((storage.foldername(name))[1])::uuid));

-- the team page's members list, with each member's username and picture
create or replace function public.team_people(t uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member(t) then raise exception 'not on this team'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'joined', m.joined_at,
      'username', p.username, 'avatar_url', p.avatar_url, 'display_name', p.display_name) order by m.role, p.username)
    from public.team_members m left join public.profiles p on p.id = m.user_id where m.team_id = t), '[]'::jsonb);
end $$;
grant execute on function public.team_people(uuid) to authenticated;

grant select, insert, update, delete on public.teams, public.team_members, public.team_players, public.team_games,
  public.player_game_stats, public.team_assignments, public.assignment_status to authenticated;
grant select on public.teams to anon;
grant execute on function public.profile_page(text) to anon, authenticated;
