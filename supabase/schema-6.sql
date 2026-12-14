-- Bradley Analytics: accounts, part 6 (run once, after schema-5.sql). Safe to run again.
-- The team portal: coaches / admins, players and parents, each with their own view.
--   * parents ask to join with the team's player code and their child's name; a coach approves them
--   * a team's saved data (any file a coach uploads, and what the Shot and Lineup Trackers record)
--   * parents never see assignments

-- ---------------------------------------------------------------- members: parents, and which player each one is
alter table public.team_members drop constraint if exists team_members_role_check;
alter table public.team_members add constraint team_members_role_check check (role in ('coach', 'player', 'parent'));
alter table public.team_members add column if not exists player_name text check (player_name is null or char_length(player_name) <= 60);

create or replace function public.is_team_insider(t uuid) returns boolean     -- coaches and players (not parents)
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and role in ('coach', 'player')) or public.is_admin()
$$;

-- assignments: coaches and players only
drop policy if exists "assignments: team reads" on public.team_assignments;
create policy "assignments: team reads" on public.team_assignments for select using (public.is_team_insider(team_id));

-- a player says which name in the team's stats is him
create or replace function public.set_my_player(t uuid, name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.team_members set player_name = nullif(trim(name), '')
   where team_id = t and user_id = auth.uid() and role = 'player';
end $$;
grant execute on function public.set_my_player(uuid, text) to authenticated;

-- ---------------------------------------------------------------- parents' requests
create table if not exists public.team_requests (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  role        text not null default 'parent' check (role in ('parent')),
  child_name  text not null check (char_length(child_name) between 1 and 60),
  note        text check (note is null or char_length(note) <= 300),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at  timestamptz not null default now(),
  unique (team_id, user_id)
);
alter table public.team_requests enable row level security;
drop policy if exists "requests: own or coach reads" on public.team_requests;
create policy "requests: own or coach reads" on public.team_requests for select using (user_id = auth.uid() or public.is_team_coach(team_id));
grant select on public.team_requests to authenticated;

create or replace function public.request_parent_access(code text, child text, note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.teams;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into t from public.teams where player_code = upper(trim(code));
  if t.id is null then raise exception 'That code doesn''t match a team. Ask the coach for the team''s player code.'; end if;
  if exists (select 1 from public.team_members where team_id = t.id and user_id = auth.uid()) then
    raise exception 'You''re already on this team.';
  end if;
  insert into public.team_requests (team_id, user_id, child_name, note) values (t.id, auth.uid(), trim(child), note)
    on conflict (team_id, user_id) do update set child_name = excluded.child_name, note = excluded.note, status = 'pending', created_at = now();
  return jsonb_build_object('team_id', t.id, 'name', t.name);
end $$;
grant execute on function public.request_parent_access(text, text, text) to authenticated;

create or replace function public.my_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('team', t.name, 'child', r.child_name, 'status', r.status) order by r.created_at desc), '[]'::jsonb)
    from public.team_requests r join public.teams t on t.id = r.team_id where r.user_id = auth.uid()
$$;
grant execute on function public.my_requests() to authenticated;

create or replace function public.team_requests_list(t uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_coach(t) then raise exception 'coaches only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'child', r.child_name, 'note', r.note, 'created', r.created_at,
      'username', p.username, 'display_name', p.display_name) order by r.created_at)
    from public.team_requests r left join public.profiles p on p.id = r.user_id where r.team_id = t and r.status = 'pending'), '[]'::jsonb);
end $$;
grant execute on function public.team_requests_list(uuid) to authenticated;

create or replace function public.answer_request(req uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r public.team_requests;
begin
  select * into r from public.team_requests where id = req;
  if r.id is null or not public.is_team_coach(r.team_id) then raise exception 'coaches only'; end if;
  update public.team_requests set status = case when ok then 'approved' else 'denied' end where id = req;
  if ok then
    insert into public.team_members (team_id, user_id, role, player_name) values (r.team_id, r.user_id, 'parent', r.child_name)
      on conflict (team_id, user_id) do nothing;
  end if;
end $$;
grant execute on function public.answer_request(uuid, boolean) to authenticated;

-- the members list now says which player each member is
create or replace function public.team_people(t uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member(t) then raise exception 'not on this team'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'joined', m.joined_at,
      'player_name', m.player_name, 'username', p.username, 'avatar_url', p.avatar_url, 'display_name', p.display_name)
      order by m.role, p.username)
    from public.team_members m left join public.profiles p on p.id = m.user_id where m.team_id = t), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- the team's saved data
create table if not exists public.team_data (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams on delete cascade,
  kind        text not null check (kind in ('box', 'shots', 'lineups', 'passes', 'league', 'roster', 'schedule', 'other')),
  title       text not null check (char_length(title) between 1 and 120),
  source      text check (source is null or char_length(source) <= 200),
  cols        jsonb not null default '[]'::jsonb,
  rows        jsonb not null default '[]'::jsonb,
  n_rows      int not null default 0,
  created_by  uuid not null default auth.uid() references auth.users on delete cascade,
  created_at  timestamptz not null default now(),
  check (pg_column_size(rows) < 6000000)
);
create index if not exists team_data_team on public.team_data (team_id, kind);
alter table public.team_data enable row level security;
drop policy if exists "data: team reads" on public.team_data;
create policy "data: team reads" on public.team_data for select using (public.is_team_member(team_id));
drop policy if exists "data: coach writes" on public.team_data;
create policy "data: coach writes" on public.team_data for all using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
grant select, insert, update, delete on public.team_data to authenticated;

notify pgrst, 'reload schema';
