-- Bradley Analytics, schema 12: the Player Roster.
--
-- A coach (or admin) builds the team's roster: each player's photo, name and jersey number (and position). The roster
-- is the team's everywhere in the Database dashboard (My Team's Members, Front Office, the player lists of Search by
-- Player...) and in the Film Room: when the film reads #32 on a jersey, the label, the circle and the player card that
-- opens when you point at him are that roster player's -- his photo, his name, his number and his game so far.
--
-- A player who joins the team links his account to his roster line ("This is me", claim_player in schema-2.sql), or
-- the coach links it for him (link_roster, below).
--
-- Run it once in Supabase (SQL editor), after schema-11.sql.

-- the photo: a small square JPEG, kept right in the row (no storage bucket to set up)
alter table public.team_players add column if not exists photo text;
alter table public.team_players drop constraint if exists team_players_photo_check;
alter table public.team_players add constraint team_players_photo_check
  check (photo is null or (char_length(photo) <= 200000 and photo like 'data:image/%'));

-- positions as people write them (PG, G, Wing, Big, ...), not only the fixed list
alter table public.team_players drop constraint if exists team_players_position_check;
alter table public.team_players add constraint team_players_position_check check (position is null or char_length(position) <= 12);

-- a coach links a member's account to a roster line (or unlinks it: u = null). One line per account on a team.
create or replace function public.link_roster(p uuid, u uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tp public.team_players;
begin
  select * into tp from public.team_players where id = p;
  if tp.id is null or not public.is_team_coach(tp.team_id) then raise exception 'Only the team''s coaches link the roster.'; end if;
  if u is not null and not exists (select 1 from public.team_members where team_id = tp.team_id and user_id = u) then
    raise exception 'That account isn''t on this team.';
  end if;
  if u is not null then update public.team_players set user_id = null where team_id = tp.team_id and user_id = u and id <> p; end if;
  update public.team_players set user_id = u where id = p;
end $$;
grant execute on function public.link_roster(uuid, uuid) to authenticated;

-- a player unlinks himself (picked the wrong line)
create or replace function public.unclaim_player(p uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.team_players set user_id = null where id = p and user_id = auth.uid();
end $$;
grant execute on function public.unclaim_player(uuid) to authenticated;
