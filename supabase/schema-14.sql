-- Bradley Analytics, schema 14: Community -- posts, likes and comments, on the website (community.html) and in the app.
--
-- Run it once in Supabase (SQL editor), after schema-13.sql.
--
-- A post can be a take (just words), a live game window (its picture), a reel from the Reel Generator (the video and a
-- picture of it), a chart from the Database (Community Uploads, as before) or a picture. Everyone can read the feed;
-- you need an account to post, like or comment. You can delete your own posts and comments, and comments on your posts.
-- At most 10 posts and 30 comments in any 10 minutes per account (spam).

-- ---------------------------------------------------------------- posts: more kinds, a video, the game it's about
alter table public.community_posts drop constraint if exists community_posts_kind_check;
alter table public.community_posts add constraint community_posts_kind_check check (kind in ('chart', 'stat', 'text', 'window', 'reel', 'image'));
alter table public.community_posts drop constraint if exists community_posts_description_check;
alter table public.community_posts add constraint community_posts_description_check check (description is null or char_length(description) <= 1000);
alter table public.community_posts add column if not exists video_url text check (video_url is null or char_length(video_url) <= 500);
alter table public.community_posts add column if not exists game_id text check (game_id is null or char_length(game_id) <= 20);
alter table public.community_posts add column if not exists meta jsonb;
create index if not exists community_posts_new on public.community_posts (created_at desc);

-- reels are videos: the community bucket takes them too (up to 50 MB)
update storage.buckets set file_size_limit = 52428800,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
  where id = 'community';

-- ---------------------------------------------------------------- likes and comments
create table if not exists public.community_likes (
  post_id    uuid not null references public.community_posts on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.community_likes enable row level security;
drop policy if exists "likes: anyone reads" on public.community_likes;
create policy "likes: anyone reads" on public.community_likes for select using (true);
drop policy if exists "likes: own" on public.community_likes;
create policy "likes: own" on public.community_likes for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "likes: unlike own" on public.community_likes;
create policy "likes: unlike own" on public.community_likes for delete using (user_id = auth.uid());
grant select on public.community_likes to anon, authenticated;
grant insert, delete on public.community_likes to authenticated;

create table if not exists public.community_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.community_posts on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists community_comments_post on public.community_comments (post_id, created_at);
alter table public.community_comments enable row level security;
drop policy if exists "comments: anyone reads" on public.community_comments;
create policy "comments: anyone reads" on public.community_comments for select using (true);
drop policy if exists "comments: own" on public.community_comments;
create policy "comments: own" on public.community_comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "comments: delete own or on own post" on public.community_comments;
create policy "comments: delete own or on own post" on public.community_comments for delete using (
  user_id = auth.uid() or exists (select 1 from public.community_posts p where p.id = post_id and p.user_id = auth.uid()));
grant select on public.community_comments to anon, authenticated;
grant insert, delete on public.community_comments to authenticated;

-- ---------------------------------------------------------------- spam: a few posts and comments at a time
create or replace function public.community_slow_down() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if tg_table_name = 'community_posts' then
    select count(*) into n from public.community_posts where user_id = new.user_id and created_at > now() - interval '10 minutes';
    if n >= 10 then raise exception 'You''ve posted a lot in the last few minutes. Try again shortly.'; end if;
  else
    select count(*) into n from public.community_comments where user_id = new.user_id and created_at > now() - interval '10 minutes';
    if n >= 30 then raise exception 'You''ve commented a lot in the last few minutes. Try again shortly.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists community_posts_slow on public.community_posts;
create trigger community_posts_slow before insert on public.community_posts for each row execute function public.community_slow_down();
drop trigger if exists community_comments_slow on public.community_comments;
create trigger community_comments_slow before insert on public.community_comments for each row execute function public.community_slow_down();

-- ---------------------------------------------------------------- the feed (newest first; before = for "load more")
create or replace function public.community_feed(before timestamptz default null, lim int default 20, only_user text default null, one uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by (x->>'created') desc), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'description', c.description,
      'image_url', c.image_url, 'video_url', c.video_url, 'game_id', c.game_id, 'meta', c.meta, 'source', c.source,
      'created', c.created_at, 'mine', c.user_id = auth.uid(),
      'user', jsonb_build_object('username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url),
      'likes', (select count(*) from public.community_likes l where l.post_id = c.id),
      'liked', exists (select 1 from public.community_likes l where l.post_id = c.id and l.user_id = auth.uid()),
      'comments', (select count(*) from public.community_comments m where m.post_id = c.id)) as x
    from public.community_posts c left join public.profiles p on p.id = c.user_id
    where (one is null or c.id = one)
      and (before is null or c.created_at < before)
      and (only_user is null or lower(p.username) = lower(only_user))
    order by c.created_at desc
    limit least(greatest(coalesce(lim, 20), 1), 50)) t
$$;
grant execute on function public.community_feed(timestamptz, int, text, uuid) to anon, authenticated;

-- a post's comments, oldest first
create or replace function public.community_thread(post uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'created', m.created_at,
      'mine', m.user_id = auth.uid(), 'on_mine', c.user_id = auth.uid(),
      'user', jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url)) order by m.created_at), '[]'::jsonb)
    from public.community_comments m join public.community_posts c on c.id = m.post_id
    left join public.profiles p on p.id = m.user_id
    where m.post_id = post
$$;
grant execute on function public.community_thread(uuid) to anon, authenticated;
