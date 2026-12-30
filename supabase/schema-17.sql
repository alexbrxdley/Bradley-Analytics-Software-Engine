-- Bradley Analytics: what the App Store and Google Play ask of an app with accounts and posts.
-- Run it once: Supabase > SQL Editor > New query > paste all of this > Run. (Running it again is harmless.)
--
--   * Delete account   the Account page's "Delete my account" removes the account and everything saved with it
--   * Report           anyone signed in can report a post or a comment; three people's reports hide it by itself.
--                      Look at the reports in Table Editor > community_reports. To take a post down, delete its row in
--                      community_posts (or community_comments). Apple asks that this happens within 24 hours.
--   * Block            a blocked person's posts and comments don't show for whoever blocked them
--   * a word filter    threats and slurs can't be posted

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null default auth.uid() references auth.users on delete cascade,
  post_id uuid references public.community_posts on delete cascade,
  comment_id uuid references public.community_comments on delete cascade,
  reason text not null check (char_length(reason) between 1 and 200),
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null)),
  unique (reporter, post_id), unique (reporter, comment_id)
);
alter table public.community_reports enable row level security;
drop policy if exists "reports: send" on public.community_reports;
create policy "reports: send" on public.community_reports for insert to authenticated with check (reporter = auth.uid());
drop policy if exists "reports: admin reads" on public.community_reports;
create policy "reports: admin reads" on public.community_reports for select using (public.is_admin());
grant insert, select on public.community_reports to authenticated;

create table if not exists public.user_blocks (
  blocker uuid not null default auth.uid() references auth.users on delete cascade,
  blocked uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
alter table public.user_blocks enable row level security;
drop policy if exists "blocks: own" on public.user_blocks;
create policy "blocks: own" on public.user_blocks for all to authenticated using (blocker = auth.uid()) with check (blocker = auth.uid());
grant select, insert, delete on public.user_blocks to authenticated;

create or replace function public.block_user(u text) returns void language sql security definer set search_path = public as $$
  insert into public.user_blocks (blocker, blocked)
    select auth.uid(), p.id from public.profiles p where auth.uid() is not null and lower(p.username) = lower(u) and p.id <> auth.uid()
    on conflict do nothing
$$;
revoke all on function public.block_user(text) from public, anon;
grant execute on function public.block_user(text) to authenticated;
create or replace function public.unblock_all() returns void language sql security definer set search_path = public as $$
  delete from public.user_blocks where blocker = auth.uid()
$$;
revoke all on function public.unblock_all() from public, anon;
grant execute on function public.unblock_all() to authenticated;

-- ---------------------------------------------------------------- the word filter
create or replace function public.community_words() returns trigger language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if tg_table_name = 'community_posts' then t := coalesce(to_jsonb(new)->>'name', '') || ' ' || coalesce(to_jsonb(new)->>'description', '');
  else t := coalesce(to_jsonb(new)->>'body', ''); end if;
  if t ~* '\m(n[i1]gg(er|a)s?|f[a4]gg?ots?|k[i1]kes?|ch[i1]nks?|sp[i1]cs?|tr[a4]nn(y|ies)|kys|kill your ?self|i(''| wi)ll kill you)\M' then
    raise exception 'That can''t be posted here. Keep it about basketball.';
  end if;
  return new;
end $$;
drop trigger if exists community_posts_words on public.community_posts;
create trigger community_posts_words before insert or update on public.community_posts for each row execute function public.community_words();
drop trigger if exists community_comments_words on public.community_comments;
create trigger community_comments_words before insert or update on public.community_comments for each row execute function public.community_words();

-- ---------------------------------------------------------------- the feed and a post's comments, without what you blocked or reported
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
      and (c.user_id = auth.uid() or (
        (select count(*) from public.community_reports r where r.post_id = c.id) < 3
        and not exists (select 1 from public.community_reports r where r.post_id = c.id and r.reporter = auth.uid())
        and not exists (select 1 from public.user_blocks b where b.blocker = auth.uid() and b.blocked = c.user_id)))
    order by c.created_at desc
    limit least(greatest(coalesce(lim, 20), 1), 50)) t
$$;
create or replace function public.community_thread(post uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'created', m.created_at,
      'mine', m.user_id = auth.uid(), 'on_mine', c.user_id = auth.uid(),
      'user', jsonb_build_object('username', p.username, 'avatar_url', p.avatar_url)) order by m.created_at), '[]'::jsonb)
    from public.community_comments m join public.community_posts c on c.id = m.post_id
    left join public.profiles p on p.id = m.user_id
    where m.post_id = post
      and (m.user_id = auth.uid() or (
        (select count(*) from public.community_reports r where r.comment_id = m.id) < 3
        and not exists (select 1 from public.community_reports r where r.comment_id = m.id and r.reporter = auth.uid())
        and not exists (select 1 from public.user_blocks b where b.blocker = auth.uid() and b.blocked = m.user_id)))
$$;

-- ---------------------------------------------------------------- delete my account (everything saved with it goes too)
create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
