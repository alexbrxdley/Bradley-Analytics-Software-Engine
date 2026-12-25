-- Bradley Analytics, database part 15: the Highlight Index, kept in the database.
--
-- The Highlight Indexer (docs/indexer.html) cuts each NBA highlight video into its single plays. Until now those were
-- kept in Cloudflare's KV storage, which on the free plan allows only 1,000 saves a day for the whole site (the live
-- alerts and the player tracking use them too). Once that ran out, every index after it failed to save, so the
-- indexer kept starting over and the stories never got them. Now each index is one row here (no daily limit);
-- the site's server writes them with its service key, and anyone can read them (they're public highlight timings).
--
-- Run once: Supabase > SQL Editor > New query > paste this whole file > Run.

create table if not exists public.hl_index (
  vid   text primary key check (vid ~ '^[A-Za-z0-9_-]{11}$'),       -- the YouTube video
  g     text,                                                        -- the game (ESPN id)
  dur   int  not null default 0,                                     -- the video's length, seconds
  n     int  not null default 0,                                     -- plays found
  m     int  not null default 0,                                     -- plays matched to the play-by-play
  plays jsonb not null,                                              -- [{ s, e, per, clk, ev, k, x, tm, p, sc }]
  at    timestamptz not null default now()
);
create index if not exists hl_index_at on public.hl_index (at desc);
alter table public.hl_index enable row level security;
drop policy if exists "hl_index read" on public.hl_index;
create policy "hl_index read" on public.hl_index for select using (true);   -- (writes: only the server's service key)
