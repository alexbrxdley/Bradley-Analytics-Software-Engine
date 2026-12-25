-- Bradley Analytics, database part 16: the video tracking of the YouTube highlights, kept in Supabase.
--
-- When a highlight video is indexed or watched with tracking on, where each player was is kept, a minute of video at a time, so
-- everyone after gets it at once (worker/src/track.js). It was going to Cloudflare's KV storage, whose free plan allows
-- 1,000 saves a day for the whole site. The live alerts use those up, so none of the tracking was kept. Here there's no daily limit.
--
-- The minutes themselves are small packed files in a private storage bucket (about 70 KB each; Supabase's free plan holds 1 GB,
-- roughly 1,400 ten-minute videos). hl_track says which minutes of which video there are. Only the site's server writes either,
-- with its service key; anyone may read which videos have tracking.
--
-- Run once: Supabase > SQL Editor > New query > paste this whole file > Run.

create table if not exists public.hl_track (
  vid   text primary key check (vid ~ '^[A-Za-z0-9_-]{11}$'),       -- the YouTube video
  dur   int   not null default 0,                                    -- its length, seconds
  parts jsonb not null default '{}'::jsonb,                          -- { "<minute>": [pictures with the players in them, when kept] }
  at    timestamptz not null default now()
);
alter table public.hl_track enable row level security;
drop policy if exists "hl_track read" on public.hl_track;
create policy "hl_track read" on public.hl_track for select using (true);

insert into storage.buckets (id, name, public) values ('hl-tracks', 'hl-tracks', false) on conflict (id) do nothing;
