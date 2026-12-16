-- Bradley Analytics: accounts, part 7 (run once, after schema-6.sql). Safe to run again.
-- My Team:
--   * every profile (player / team / league) gets a short name of your own for the "Sourced Data" bar
--   * profiles join each other: a player profile joins a team, a team joins a league, a league joins another league.
--     The one joining decides whether its data is shared with the one it joined (off until it says so).
--   * Messages (team chat + direct messages, delivered live), Film Room links
--   * Family & Friends (the "parent" role) message only their own player and the coaches

-- ---------------------------------------------------------------- your own short name for each profile
alter table public.team_members add column if not exists label text check (label is null or char_length(label) <= 16);

create or replace function public.set_profile_label(t uuid, label text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.team_members set label = nullif(trim(label), '') where team_id = t and user_id = auth.uid();
end $$;
grant execute on function public.set_profile_label(uuid, text) to authenticated;

-- ---------------------------------------------------------------- profiles joining profiles
create table if not exists public.profile_links (
  id          uuid primary key default gen_random_uuid(),
  child       uuid not null references public.teams on delete cascade,     -- the one that joined
  parent      uuid not null references public.teams on delete cascade,     -- the one it joined
  status      text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  share       boolean not null default false,                               -- the child shares its data with the parent
  created_by  uuid not null default auth.uid() references auth.users on delete cascade,
  created_at  timestamptz not null default now(),
  unique (child, parent),
  check (child <> parent)
);
alter table public.profile_links enable row level security;
drop policy if exists "links: either side reads" on public.profile_links;
create policy "links: either side reads" on public.profile_links for select
  using (public.is_team_member(child) or public.is_team_member(parent));
grant select on public.profile_links to authenticated;

-- a profile's coach / owner asks to join another profile with its player code
create or replace function public.request_link(child uuid, code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.teams; p public.teams;
begin
  if not public.is_team_coach(child) then raise exception 'Only a coach or owner of this profile can do that.'; end if;
  select * into c from public.teams where id = child;
  select * into p from public.teams where player_code = upper(trim(code)) or coach_code = upper(trim(code));
  if p.id is null then raise exception 'That code doesn''t match a profile.'; end if;
  if p.id = c.id then raise exception 'That''s this profile''s own code.'; end if;
  if not ((c.kind = 'player' and p.kind = 'team') or (c.kind = 'team' and p.kind = 'league') or (c.kind = 'league' and p.kind = 'league')) then
    raise exception 'A player profile joins a team, a team joins a league, and a league joins another league.';
  end if;
  insert into public.profile_links (child, parent) values (c.id, p.id)
    on conflict (child, parent) do update set status = case when profile_links.status = 'approved' then 'approved' else 'pending' end;
  return jsonb_build_object('name', p.name, 'kind', p.kind);
end $$;
grant execute on function public.request_link(uuid, text) to authenticated;

-- the joined profile's coach approves or declines
create or replace function public.answer_link(link uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare l public.profile_links;
begin
  select * into l from public.profile_links where id = link;
  if l.id is null or not public.is_team_coach(l.parent) then raise exception 'coaches only'; end if;
  update public.profile_links set status = case when ok then 'approved' else 'denied' end where id = link;
end $$;
grant execute on function public.answer_link(uuid, boolean) to authenticated;

-- the joining profile decides whether its data is shared
create or replace function public.set_link_share(link uuid, share boolean) returns void
language plpgsql security definer set search_path = public as $$
declare l public.profile_links;
begin
  select * into l from public.profile_links where id = link;
  if l.id is null or not public.is_team_coach(l.child) then raise exception 'Only the profile that joined decides what it shares.'; end if;
  update public.profile_links set share = set_link_share.share where id = link;
end $$;
grant execute on function public.set_link_share(uuid, boolean) to authenticated;

-- either side leaves
create or replace function public.remove_link(link uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l public.profile_links;
begin
  select * into l from public.profile_links where id = link;
  if l.id is null or not (public.is_team_coach(l.child) or public.is_team_coach(l.parent)) then raise exception 'coaches only'; end if;
  delete from public.profile_links where id = link;
end $$;
grant execute on function public.remove_link(uuid) to authenticated;

-- every link of a profile, with the other side's name
create or replace function public.profile_links_of(t uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member(t) then raise exception 'not a member'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status, 'share', l.share, 'created', l.created_at,
      'side', case when l.child = t then 'joined' else 'member' end,
      'other_id', o.id, 'other_name', o.name, 'other_kind', o.kind, 'other_logo', o.logo_url, 'other_short', o.short_name) order by o.name)
    from public.profile_links l join public.teams o on o.id = case when l.child = t then l.parent else l.child end
    where l.child = t or l.parent = t), '[]'::jsonb);
end $$;
grant execute on function public.profile_links_of(uuid) to authenticated;

-- shared data: a profile's members also read the saved data of approved, sharing profiles that joined it
create or replace function public.can_read_profile_data(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team_member(t) or exists (
    select 1 from public.profile_links l
     where l.child = t and l.status = 'approved' and l.share and public.is_team_member(l.parent))
$$;
drop policy if exists "data: team reads" on public.team_data;
create policy "data: team reads" on public.team_data for select using (public.can_read_profile_data(team_id));

-- ---------------------------------------------------------------- messages
create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  team_id     uuid not null references public.teams on delete cascade,
  sender      uuid not null default auth.uid() references auth.users on delete cascade,
  recipient   uuid references auth.users on delete cascade,                  -- null: the team chat
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index if not exists messages_team on public.messages (team_id, created_at);
alter table public.messages enable row level security;

-- may these two message each other on this team? Family & Friends: only their own player and the coaches
create or replace function public.can_dm(t uuid, a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with ma as (select role, player_name from public.team_members where team_id = t and user_id = a),
       mb as (select role, player_name from public.team_members where team_id = t and user_id = b)
  select exists (select 1 from ma) and exists (select 1 from mb) and a <> b and (
    ((select role from ma) <> 'parent' and (select role from mb) <> 'parent')
    or ((select role from ma) = 'parent' and ((select role from mb) = 'coach'
        or ((select role from mb) = 'player' and lower((select player_name from mb)) = lower((select player_name from ma)))))
    or ((select role from mb) = 'parent' and ((select role from ma) = 'coach'
        or ((select role from ma) = 'player' and lower((select player_name from ma)) = lower((select player_name from mb))))))
$$;

drop policy if exists "messages: read" on public.messages;
create policy "messages: read" on public.messages for select using (
  sender = auth.uid() or recipient = auth.uid() or (recipient is null and public.is_team_insider(team_id)));
drop policy if exists "messages: send" on public.messages;
create policy "messages: send" on public.messages for insert to authenticated with check (
  sender = auth.uid() and (
    (recipient is null and public.is_team_insider(team_id)) or
    (recipient is not null and public.can_dm(team_id, auth.uid(), recipient))));
drop policy if exists "messages: delete own" on public.messages;
create policy "messages: delete own" on public.messages for delete using (sender = auth.uid());
grant select, insert, delete on public.messages to authenticated;

-- live delivery
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ---------------------------------------------------------------- Film Room: links to recorded games and practices
create table if not exists public.team_film (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  url         text not null check (url ~ '^https?://' and char_length(url) <= 600),
  kind        text not null default 'game' check (kind in ('game', 'practice', 'other')),
  played_on   date,
  note        text check (note is null or char_length(note) <= 500),
  created_by  uuid not null default auth.uid() references auth.users on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.team_film enable row level security;
drop policy if exists "film: team reads" on public.team_film;
create policy "film: team reads" on public.team_film for select using (public.is_team_member(team_id));
drop policy if exists "film: coach writes" on public.team_film;
create policy "film: coach writes" on public.team_film for all using (public.is_team_coach(team_id)) with check (public.is_team_coach(team_id));
grant select, insert, update, delete on public.team_film to authenticated;

notify pgrst, 'reload schema';
