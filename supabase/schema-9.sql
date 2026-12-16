-- Bradley Analytics: accounts, part 9 (run once, after schema-8.sql). Safe to run again.
-- Every 82-0 team you post, kept on your account and shown on your profile; and the Film Room (film tracked in the
-- browser: each team's games and practices, with everything the tracking found).

-- ---------------------------------------------------------------- 82-0 teams (every one you post)
create table if not exists public.fantasy_teams (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  day         date not null,
  wins        int not null check (wins between 0 and 82),
  record      text,
  team        jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists fantasy_teams_user on public.fantasy_teams (user_id, created_at desc);
alter table public.fantasy_teams enable row level security;
drop policy if exists "fantasy: own" on public.fantasy_teams;
create policy "fantasy: own" on public.fantasy_teams for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.fantasy_teams to authenticated;

-- the profile page, now with your 82-0 teams ('drafts')
create or replace function public.profile_page(u text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p record; result jsonb; me boolean; show_scores boolean; show_points boolean;
begin
  select id, username, display_name, avatar_url, favorite_team, bio, created_at, scores_public, points_public into p
    from public.profiles where lower(username) = lower(u);
  if p.id is null then return null; end if;
  me := p.id = auth.uid();
  show_scores := me or p.scores_public;
  show_points := me or p.points_public;
  select jsonb_build_object(
    'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
    'bio', p.bio, 'joined', p.created_at, 'is_me', me,
    'scores_public', p.scores_public, 'points_public', p.points_public, 'scores_hidden', not show_scores,
    'followers', (select count(*) from public.follows where followee = p.id),
    'following', (select count(*) from public.follows where follower = p.id),
    'i_follow', exists (select 1 from public.follows where follower = auth.uid() and followee = p.id),
    'follows_me', exists (select 1 from public.follows where follower = p.id and followee = auth.uid()),
    'points', case when show_points then (select coalesce(sum(amount), 0) from public.points_ledger where user_id = p.id) end,
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'description', c.description,
        'image_url', c.image_url, 'source', c.source, 'created', c.created_at) order by c.created_at desc)
        from (select * from public.community_posts where user_id = p.id order by created_at desc limit 60) c), '[]'::jsonb),
    'games', case when show_scores then coalesce((select jsonb_agg(g order by g->>'game') from (
        select jsonb_build_object('game', game, 'plays', count(*), 'best', max(score), 'avg', round(avg(score)::numeric, 1),
          'last', max(day), 'best_day', (array_agg(day order by score desc, day))[1]) g
        from public.game_scores where user_id = p.id and position('~' in game) = 0 group by game) x), '[]'::jsonb) else '[]'::jsonb end,
    'recent', case when show_scores then coalesce((select jsonb_agg(r order by (r->>'day') desc, r->>'game') from (
        select jsonb_build_object('game', game, 'day', day, 'score', score, 'extra', extra) r
        from public.game_scores where user_id = p.id and position('~' in game) = 0 order by day desc limit 60) y), '[]'::jsonb) else '[]'::jsonb end,
    'days_played', case when show_scores then (select count(distinct day) from public.game_scores where user_id = p.id) else 0 end,
    'streak', case when show_scores then (with d as (select distinct day from public.game_scores where user_id = p.id),
                    r as (select day, day - (row_number() over (order by day))::int as grp from d)
               select coalesce(max(n), 0) from (select count(*) n, max(day) last from r group by grp) s
               where last >= (now() at time zone 'America/New_York')::date - 1) else 0 end,
    'drafts', case when show_scores then coalesce((select jsonb_agg(jsonb_build_object('day', f.day, 'wins', f.wins, 'record', f.record,
        'team', f.team, 'at', f.created_at) order by f.created_at desc)
        from (select * from public.fantasy_teams where user_id = p.id order by created_at desc limit 60) f), '[]'::jsonb) else '[]'::jsonb end,
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url, 'role', m.role))
        from public.team_members m join public.teams t on t.id = m.team_id where m.user_id = p.id and t.is_public), '[]'::jsonb)
  ) into result;
  return result;
end $$;
grant execute on function public.profile_page(text) to anon, authenticated;

-- ---------------------------------------------------------------- the Film Room
-- Film is tracked in the browser of whoever submits it (film.html): nothing heavy runs on a server. What's kept here:
--   film_sessions   one game or practice: where the film is (a YouTube video, or a file in the 'film' bucket), and a
--                   summary of what the tracking found (box score, shots, plays...), for the team's pages
--   'film-data'     the full tracking (every player's path, frame by frame, the ball, the events, the plays), one
--                   compressed file per session, read when someone opens it
--   'film'          uploaded video files (up to 50 MB each), so the whole team can watch them
-- Everyone on the team (coaches, players and their families) can add film and watch it; coaches, and whoever added
-- it, can change or delete it.
create table if not exists public.film_sessions (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams on delete cascade,
  created_by  uuid not null default auth.uid() references auth.users on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  kind        text not null default 'game' check (kind in ('game', 'practice')),
  played_on   date,
  opponent    text check (opponent is null or char_length(opponent) <= 80),
  source      text not null check (source in ('youtube', 'upload')),
  youtube_id  text check (youtube_id is null or youtube_id ~ '^[A-Za-z0-9_-]{6,20}$'),
  video_path  text check (video_path is null or char_length(video_path) <= 300),
  data_path   text check (data_path is null or char_length(data_path) <= 300),
  duration    real,
  status      text not null default 'ready' check (status in ('processing', 'ready', 'failed')),
  summary     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists film_sessions_team on public.film_sessions (team_id, created_at desc);
alter table public.film_sessions enable row level security;
drop policy if exists "film: team reads" on public.film_sessions;
create policy "film: team reads" on public.film_sessions for select using (public.is_team_member(team_id));
drop policy if exists "film: team adds" on public.film_sessions;
create policy "film: team adds" on public.film_sessions for insert with check (public.is_team_member(team_id) and created_by = auth.uid());
drop policy if exists "film: owner or coach changes" on public.film_sessions;
create policy "film: owner or coach changes" on public.film_sessions for update
  using (created_by = auth.uid() or public.is_team_coach(team_id)) with check (public.is_team_member(team_id));
drop policy if exists "film: owner or coach deletes" on public.film_sessions;
create policy "film: owner or coach deletes" on public.film_sessions for delete using (created_by = auth.uid() or public.is_team_coach(team_id));
grant select, insert, update, delete on public.film_sessions to authenticated;

-- the files: <team id>/<session id>/... in each bucket, for that team's members
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('film', 'film', false, 52428800, array['video/mp4','video/webm','video/quicktime','video/x-m4v'])
  on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('film-data', 'film-data', false, 20971520, array['application/json','application/gzip','application/octet-stream'])
  on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "film files: team" on storage.objects;
create policy "film files: team" on storage.objects for all to authenticated
  using (bucket_id in ('film', 'film-data') and public.is_team_member(((storage.foldername(name))[1])::uuid))
  with check (bucket_id in ('film', 'film-data') and public.is_team_member(((storage.foldername(name))[1])::uuid));

notify pgrst, 'reload schema';
