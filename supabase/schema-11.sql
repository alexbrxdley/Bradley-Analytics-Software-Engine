-- Bradley Analytics, database part 11: your own profile on each team or league you're in.
--
-- When you create or join a team or league you fill in who you are there: your name on the team, and as a player your
-- jersey number and position, or as a coach / admin your title (Head Coach, Assistant Coach, Manager, League Admin...).
-- Your role itself (coach / admin, player, family & friends) comes from how you joined, so a player can't post
-- assignments or change the team: only its coaches and admins can.
--
-- Run once: Supabase > SQL Editor > New query > paste this whole file > Run.

alter table public.team_members add column if not exists member_name text check (member_name is null or char_length(member_name) <= 60);
alter table public.team_members add column if not exists jersey text check (jersey is null or char_length(jersey) <= 3);
alter table public.team_members add column if not exists position text check (position is null or char_length(position) <= 12);
alter table public.team_members add column if not exists title text check (title is null or char_length(title) <= 40);

-- you fill in (or change) your own profile on a team; nobody else's
create or replace function public.set_member_profile(t uuid, name text, jersey text, pos text, title text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.team_members
     set member_name = nullif(trim(coalesce(name, '')), ''),
         jersey      = case when role = 'player' then nullif(regexp_replace(coalesce(jersey, ''), '[^0-9]', '', 'g'), '') end,
         position    = case when role = 'player' then nullif(trim(coalesce(pos, '')), '') end,
         title       = case when role = 'coach' then nullif(trim(coalesce(title, '')), '') end
   where team_id = t and user_id = auth.uid();
end $$;
grant execute on function public.set_member_profile(uuid, text, text, text, text) to authenticated;

-- the team's people now come with their team profiles
create or replace function public.team_people(t uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_team_member(t) then raise exception 'not on this team'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'joined', m.joined_at,
      'player_name', m.player_name, 'username', p.username, 'avatar_url', p.avatar_url, 'display_name', p.display_name,
      'member_name', m.member_name, 'jersey', m.jersey, 'position', m.position, 'title', m.title,
      'me', m.user_id = auth.uid())
      order by m.role, coalesce(m.member_name, p.username))
    from public.team_members m left join public.profiles p on p.id = m.user_id where m.team_id = t), '[]'::jsonb);
end $$;
grant execute on function public.team_people(uuid) to authenticated;

-- Film Room: a game tracked from a Hudl link (or another video site's), not only YouTube or a video file
alter table public.film_sessions drop constraint if exists film_sessions_source_check;
alter table public.film_sessions add constraint film_sessions_source_check check (source in ('youtube', 'upload', 'link'));
alter table public.film_sessions add column if not exists video_url text check (video_url is null or char_length(video_url) <= 600);
