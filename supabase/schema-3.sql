-- Bradley Analytics: accounts, part 3 (run once, after schema.sql and schema-2.sql)
-- Your Team's "Upload Your Stats": a coach uploads a season of box scores (CSV or Excel), the same files the
-- dashboard's Upload Stats section reads. Files leave out columns they don't have, so a stat that wasn't in the file
-- is kept as empty (not 0), and games can come without a date or opponent (then they're numbered: Game 1, Game 2...).
-- Safe to run again.

-- box score lines: a stat the file didn't have stays empty instead of 0; total rebounds of their own
-- (many scorebooks only keep total rebounds, not offensive and defensive)
alter table public.player_game_stats
  alter column pts  drop not null, alter column pts  drop default,
  alter column fgm  drop not null, alter column fgm  drop default,
  alter column fga  drop not null, alter column fga  drop default,
  alter column tpm  drop not null, alter column tpm  drop default,
  alter column tpa  drop not null, alter column tpa  drop default,
  alter column ftm  drop not null, alter column ftm  drop default,
  alter column fta  drop not null, alter column fta  drop default,
  alter column oreb drop not null, alter column oreb drop default,
  alter column dreb drop not null, alter column dreb drop default,
  alter column ast  drop not null, alter column ast  drop default,
  alter column stl  drop not null, alter column stl  drop default,
  alter column blk  drop not null, alter column blk  drop default,
  alter column tov  drop not null, alter column tov  drop default,
  alter column pf   drop not null, alter column pf   drop default;
alter table public.player_game_stats add column if not exists reb int check (reb is null or reb between 0 and 100);
alter table public.player_game_stats drop constraint if exists player_game_stats_pts_check;
alter table public.player_game_stats add constraint player_game_stats_pts_check check (pts is null or pts between 0 and 200);

-- games from an upload: the file's own game key (so uploading the file again updates those games instead of
-- adding them twice), and their order and label when the file has no dates
alter table public.team_games alter column played_on drop not null;
alter table public.team_games alter column opponent drop not null;
alter table public.team_games drop constraint if exists team_games_opponent_check;
alter table public.team_games add constraint team_games_opponent_check check (opponent is null or char_length(opponent) between 1 and 60);
alter table public.team_games add column if not exists source_key text check (source_key is null or char_length(source_key) <= 200);
alter table public.team_games add column if not exists game_no int;
alter table public.team_games add column if not exists label text check (label is null or char_length(label) <= 40);
alter table public.team_games drop constraint if exists team_games_source_key_unique;
alter table public.team_games add constraint team_games_source_key_unique unique (team_id, source_key);

-- the team's file, the way its coach last uploaded it (file name and when), shown on the team's Upload Your Stats
alter table public.teams add column if not exists last_upload_name text check (last_upload_name is null or char_length(last_upload_name) <= 200);
alter table public.teams add column if not exists last_upload_at timestamptz;

notify pgrst, 'reload schema';
