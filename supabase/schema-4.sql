-- Bradley Analytics: accounts, part 4 (run once, after schema.sql, schema-2.sql and schema-3.sql)
-- The dashboard's "Your Team" page: "This data is for: The Player / The Team / The League". Each starts with a
-- profile you create or join -- a player's profile, a team, or a league -- kept in the same teams table (with the same
-- invite codes), told apart by `kind`. Safe to run again.

alter table public.teams add column if not exists kind text not null default 'team';
alter table public.teams drop constraint if exists teams_kind_check;
alter table public.teams add constraint teams_kind_check check (kind in ('player', 'team', 'league'));

notify pgrst, 'reload schema';
