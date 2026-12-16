-- Bradley Analytics: accounts, part 8 (run once, after schema-7.sql). Safe to run again.
-- Profiles like Instagram's: followers and following (people who follow each other are friends), community uploads on
-- your profile, points (from the daily games and daily logins; for discounts on paid services later), and whether your
-- game scores and points are public.

-- ---------------------------------------------------------------- what's public on your profile
alter table public.profiles add column if not exists scores_public boolean not null default true;
alter table public.profiles add column if not exists points_public boolean not null default true;

-- ---------------------------------------------------------------- following
create table if not exists public.follows (
  follower    uuid not null default auth.uid() references auth.users on delete cascade,
  followee    uuid not null references auth.users on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follows_followee on public.follows (followee);
alter table public.follows enable row level security;
drop policy if exists "follows: own" on public.follows;
create policy "follows: own" on public.follows for all using (follower = auth.uid()) with check (follower = auth.uid());
grant select, insert, delete on public.follows to authenticated;

create or replace function public.follow_user(u text, on_ boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select id into t from public.profiles where lower(username) = lower(u);
  if t is null then raise exception 'no such user'; end if;
  if t = auth.uid() then raise exception 'that''s you'; end if;
  if on_ then insert into public.follows (follower, followee) values (auth.uid(), t) on conflict do nothing;
  else delete from public.follows where follower = auth.uid() and followee = t; end if;
  return jsonb_build_object('followers', (select count(*) from public.follows where followee = t),
                            'following', exists (select 1 from public.follows where follower = auth.uid() and followee = t));
end $$;
grant execute on function public.follow_user(text, boolean) to authenticated;

-- someone's followers or following, as @usernames and pictures
create or replace function public.follow_list(u text, which text) returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (select id from public.profiles where lower(username) = lower(u))
  select coalesce(jsonb_agg(jsonb_build_object('username', q.username, 'display_name', q.display_name, 'avatar_url', q.avatar_url) order by f.created_at desc), '[]'::jsonb)
    from public.follows f join public.profiles q on q.id = case when which = 'followers' then f.follower else f.followee end
   where (case when which = 'followers' then f.followee else f.follower end) = (select id from p) and q.username is not null
$$;
grant execute on function public.follow_list(text, text) to anon, authenticated;

-- your friends: people you follow who follow you back (their @usernames), for the friends leaderboards
create or replace function public.my_friends() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(q.username order by q.username), '[]'::jsonb)
    from public.follows a join public.follows b on b.follower = a.followee and b.followee = a.follower
    join public.profiles q on q.id = a.followee
   where a.follower = auth.uid() and q.username is not null
$$;
grant execute on function public.my_friends() to authenticated;

-- ---------------------------------------------------------------- points
create table if not exists public.points_ledger (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users on delete cascade,
  day         date not null,
  kind        text not null check (kind in ('login', 'streak', 'game')),
  game        text not null default '',
  amount      int not null check (amount between 0 and 1000),
  created_at  timestamptz not null default now(),
  unique (user_id, day, kind, game)
);
alter table public.points_ledger enable row level security;
drop policy if exists "points: read own" on public.points_ledger;
create policy "points: read own" on public.points_ledger for select using (user_id = auth.uid());
grant select on public.points_ledger to authenticated;

-- every daily game you play earns 25 points (once per game per day)
create or replace function public.award_game_points() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if position('~' in new.game) = 0 then
    insert into public.points_ledger (user_id, day, kind, game, amount) values (new.user_id, new.day, 'game', new.game, 25)
      on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists award_game_points on public.game_scores;
create trigger award_game_points after insert on public.game_scores for each row execute function public.award_game_points();

-- a day's login: 10 points, plus 5 for every day of your login streak (up to 7 days: 35)
create or replace function public.claim_login() returns jsonb
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'America/New_York')::date; got int; streak int;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into public.points_ledger (user_id, day, kind, amount) values (auth.uid(), today, 'login', 10) on conflict do nothing;
  get diagnostics got = row_count;
  with d as (select day from public.points_ledger where user_id = auth.uid() and kind = 'login'),
       r as (select day, day - (row_number() over (order by day))::int as grp from d)
  select count(*) into streak from r where grp = (select grp from r where day = today);
  if got > 0 and streak >= 2 then
    insert into public.points_ledger (user_id, day, kind, amount) values (auth.uid(), today, 'streak', 5 * least(streak, 7)) on conflict do nothing;
  end if;
  return jsonb_build_object('new', got > 0, 'streak', streak,
    'earned', case when got > 0 then 10 + case when streak >= 2 then 5 * least(streak, 7) else 0 end else 0 end,
    'total', (select coalesce(sum(amount), 0) from public.points_ledger where user_id = auth.uid()));
end $$;
grant execute on function public.claim_login() to authenticated;

create or replace function public.my_points() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('total', coalesce(sum(amount), 0),
    'games', coalesce(sum(amount) filter (where kind = 'game'), 0),
    'logins', coalesce(sum(amount) filter (where kind in ('login', 'streak')), 0))
    from public.points_ledger where user_id = auth.uid()
$$;
grant execute on function public.my_points() to authenticated;

-- ---------------------------------------------------------------- community uploads, on your profile
create table if not exists public.community_posts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  kind         text not null default 'chart' check (kind in ('chart', 'stat')),
  name         text not null check (char_length(name) between 1 and 120),
  description  text check (description is null or char_length(description) <= 600),
  image_url    text check (image_url is null or char_length(image_url) <= 500),
  source       text check (source is null or char_length(source) <= 80),
  ref          text check (ref is null or char_length(ref) <= 80),          -- its id in Community Uploads
  created_at   timestamptz not null default now()
);
create index if not exists community_posts_user on public.community_posts (user_id, created_at desc);
alter table public.community_posts enable row level security;
drop policy if exists "posts: anyone reads" on public.community_posts;
create policy "posts: anyone reads" on public.community_posts for select using (true);
drop policy if exists "posts: own" on public.community_posts;
create policy "posts: own" on public.community_posts for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "posts: delete own" on public.community_posts;
create policy "posts: delete own" on public.community_posts for delete using (user_id = auth.uid());
grant select on public.community_posts to anon, authenticated;
grant insert, delete on public.community_posts to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('community', 'community', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
  on conflict (id) do nothing;
drop policy if exists "community: own folder" on storage.objects;
create policy "community: own folder" on storage.objects for all to authenticated
  using (bucket_id = 'community' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'community' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------- the profile page, now with all of that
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
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url, 'role', m.role))
        from public.team_members m join public.teams t on t.id = m.team_id where m.user_id = p.id and t.is_public), '[]'::jsonb)
  ) into result;
  return result;
end $$;
grant execute on function public.profile_page(text) to anon, authenticated;

-- your own @username (the dashboard asks, to sign your community uploads)
create or replace function public.my_username() returns text
language sql stable security definer set search_path = public as $$
  select username from public.profiles where id = auth.uid()
$$;
grant execute on function public.my_username() to authenticated;

notify pgrst, 'reload schema';
