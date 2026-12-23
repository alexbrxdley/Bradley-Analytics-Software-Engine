-- Bradley Analytics, schema 13: Betting Props (wagering your points on NBA games) and team/league profiles.
--
-- Run it once in Supabase (SQL editor), after schema-12.sql.
--
-- BETTING PROPS
-- Your points (points_ledger, schema-8.sql) can be wagered on today's games: the moneyline, the spread or the total,
-- at the odds ESPN shows. A bet is only ever placed by the site's server (worker/src/props.js), which checks the game
-- and its odds itself, so nobody can bet on a game that's over or at odds they made up; the server settles every bet
-- when its game ends (a win pays the stake back plus the winnings, a push gives the stake back).
--
-- TEAM AND LEAGUE PROFILES
-- Joining a team or a league asks who you are there: a league admin, a coach, a player or a player's family -- and a
-- basic profile (photo, name, number, hometown, height, weight). Creating a team or league needs a box ticked to say
-- you're its coach or manager. Only coaches and admins can post assignments.

-- ---------------------------------------------------------------- points: bets and payouts
alter table public.points_ledger drop constraint if exists points_ledger_kind_check;
alter table public.points_ledger add constraint points_ledger_kind_check check (kind in ('login', 'streak', 'game', 'bet', 'payout'));
alter table public.points_ledger drop constraint if exists points_ledger_amount_check;
alter table public.points_ledger add constraint points_ledger_amount_check check (amount between -100000 and 100000);

create or replace function public.my_points() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('total', coalesce(sum(amount), 0),
    'games', coalesce(sum(amount) filter (where kind = 'game'), 0),
    'logins', coalesce(sum(amount) filter (where kind in ('login', 'streak')), 0),
    'betting', coalesce(sum(amount) filter (where kind in ('bet', 'payout')), 0))
    from public.points_ledger where user_id = auth.uid()
$$;
grant execute on function public.my_points() to authenticated;

-- ---------------------------------------------------------------- bets
create table if not exists public.bets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  event_id    text not null check (char_length(event_id) <= 20),
  game_day    date not null,
  home        text not null check (char_length(home) <= 6),
  away        text not null check (char_length(away) <= 6),
  market      text not null check (market in ('ml', 'spread', 'total')),
  pick        text not null check (pick in ('home', 'away', 'over', 'under')),
  line        numeric,
  odds        int not null check (odds <= -100 or odds >= 100),
  stake       int not null check (stake between 1 and 100000),
  live        boolean not null default false,
  status      text not null default 'open' check (status in ('open', 'won', 'lost', 'push', 'void')),
  payout      int not null default 0,
  result      text check (result is null or char_length(result) <= 80),
  created_at  timestamptz not null default now(),
  settled_at  timestamptz
);
create index if not exists bets_user on public.bets (user_id, created_at desc);
create index if not exists bets_open on public.bets (status, event_id) where status = 'open';
alter table public.bets enable row level security;
drop policy if exists "bets: read own" on public.bets;
create policy "bets: read own" on public.bets for select using (user_id = auth.uid());
grant select on public.bets to authenticated;
-- (no insert or update for anyone signed in: only the server's two functions below)

-- the server places a bet: enough points, not too many open, then the bet and its stake out of your points, together
create or replace function public.place_bet_service(p_user uuid, p_event text, p_day date, p_home text, p_away text,
  p_market text, p_pick text, p_line numeric, p_odds int, p_stake int, p_live boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bal int; n_open int; b public.bets;
begin
  perform pg_advisory_xact_lock(hashtext(p_user::text));
  select coalesce(sum(amount), 0) into bal from public.points_ledger where user_id = p_user;
  if p_stake < 10 then raise exception 'The smallest bet is 10 points.'; end if;
  if p_stake > bal then raise exception 'Not enough points (you have %).', bal; end if;
  select count(*) into n_open from public.bets where user_id = p_user and status = 'open';
  if n_open >= 30 then raise exception 'You have 30 bets open already: wait for some to finish.'; end if;
  insert into public.bets (user_id, event_id, game_day, home, away, market, pick, line, odds, stake, live)
    values (p_user, p_event, p_day, p_home, p_away, p_market, p_pick, p_line, p_odds, p_stake, coalesce(p_live, false))
    returning * into b;
  insert into public.points_ledger (user_id, day, kind, game, amount)
    values (p_user, (now() at time zone 'America/New_York')::date, 'bet', 'bet:' || b.id::text, -p_stake);
  return jsonb_build_object('bet', to_jsonb(b), 'balance', bal - p_stake);
end $$;
revoke all on function public.place_bet_service(uuid, text, date, text, text, text, text, numeric, int, int, boolean) from public, anon, authenticated;
grant execute on function public.place_bet_service(uuid, text, date, text, text, text, text, numeric, int, int, boolean) to service_role;

-- the server settles a bet when its game ends: won (stake + winnings back), push (stake back), lost, or void (stake back)
create or replace function public.settle_bet_service(p_id uuid, p_status text, p_result text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bets; pay int := 0;
begin
  select * into b from public.bets where id = p_id for update;
  if b.id is null or b.status <> 'open' then return null; end if;
  if p_status not in ('won', 'lost', 'push', 'void') then raise exception 'bad status'; end if;
  if p_status = 'won' then
    pay := b.stake + floor(case when b.odds > 0 then b.stake * b.odds / 100.0 else b.stake * 100.0 / abs(b.odds) end)::int;
  elsif p_status in ('push', 'void') then
    pay := b.stake;
  end if;
  update public.bets set status = p_status, payout = pay, result = left(p_result, 80), settled_at = now() where id = p_id;
  if pay > 0 then
    insert into public.points_ledger (user_id, day, kind, game, amount)
      values (b.user_id, (now() at time zone 'America/New_York')::date, 'payout', 'bet:' || b.id::text, pay)
      on conflict do nothing;
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status, 'payout', pay);
end $$;
revoke all on function public.settle_bet_service(uuid, text, text) from public, anon, authenticated;
grant execute on function public.settle_bet_service(uuid, text, text) to service_role;

-- the week's best bettors (points won minus points staked, settled bets), for the Betting Props leaderboard
create or replace function public.betting_board(days int default 7) returns table (username text, profit bigint, bets bigint, won bigint)
language sql stable security definer set search_path = public as $$
  select p.username, sum(b.payout - b.stake)::bigint, count(*)::bigint, count(*) filter (where b.status = 'won')::bigint
    from public.bets b join public.profiles p on p.id = b.user_id
   where b.status in ('won', 'lost', 'push') and b.settled_at > now() - make_interval(days => greatest(1, least(days, 365)))
     and p.username is not null and coalesce(p.points_public, true)
   group by p.username order by 2 desc limit 50
$$;
grant execute on function public.betting_board(int) to anon, authenticated;

-- ---------------------------------------------------------------- team and league profiles
-- who you are on a team or in a league, and your basic profile there (a player's: photo, name, number, hometown,
-- height, weight -- the coach sets his position and the rest on the roster)
alter table public.team_members add column if not exists member_kind text
  check (member_kind is null or member_kind in ('league_admin', 'coach', 'player', 'family'));
alter table public.team_members add column if not exists profile jsonb;
alter table public.teams add column if not exists creator_confirmed boolean not null default false;

-- a player joining: his profile there (photo, name, number, hometown, height, weight -- his position is the coach's to
-- set), and his place on the roster: his own roster line if the coach already linked one to him; if the coach already
-- made a line with his name, it's left for the coach to link (My Team > Roster); otherwise he's added to the roster
create or replace function public.join_as_player(t uuid, p_name text, p_number text, p_photo text, p_hometown text, p_height text, p_weight text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me public.team_members; nm text; num text; ph text; tp public.team_players;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select * into me from public.team_members where team_id = t and user_id = auth.uid();
  if me.user_id is null then raise exception 'join the team first'; end if;
  if me.role <> 'player' then return jsonb_build_object('roster', 'not a player'); end if;
  nm := left(nullif(trim(coalesce(p_name, '')), ''), 40);
  num := nullif(regexp_replace(coalesce(p_number, ''), '[^0-9]', '', 'g'), '');
  num := left(num, 3);
  ph := case when p_photo like 'data:image/%' and char_length(p_photo) <= 200000 then p_photo end;
  update public.team_members set member_kind = 'player', member_name = coalesce(nm, member_name), jersey = coalesce(num, jersey),
    profile = jsonb_strip_nulls(jsonb_build_object('hometown', left(nullif(trim(coalesce(p_hometown, '')), ''), 60),
      'height', left(nullif(trim(coalesce(p_height, '')), ''), 10), 'weight', left(nullif(trim(coalesce(p_weight, '')), ''), 10),
      'photo', case when ph is not null then 'roster' end))
   where team_id = t and user_id = auth.uid();
  select * into tp from public.team_players where team_id = t and user_id = auth.uid() limit 1;
  if tp.id is not null then
    update public.team_players set photo = coalesce(photo, ph), height = coalesce(height, left(nullif(trim(coalesce(p_height, '')), ''), 8)) where id = tp.id;
    return jsonb_build_object('roster', 'linked', 'id', tp.id);
  end if;
  if nm is not null and exists (select 1 from public.team_players where team_id = t and user_id is null and lower(trim(name)) = lower(nm)) then
    return jsonb_build_object('roster', 'coach links');
  end if;
  if nm is null then return jsonb_build_object('roster', 'no name'); end if;
  insert into public.team_players (team_id, name, number, user_id, photo, height)
    values (t, nm, num, auth.uid(), ph, left(nullif(trim(coalesce(p_height, '')), ''), 8)) returning * into tp;
  return jsonb_build_object('roster', 'added', 'id', tp.id);
end $$;
grant execute on function public.join_as_player(uuid, text, text, text, text, text, text) to authenticated;

-- who each member is shows in Members: player, coach, league admin or family
create or replace function public.set_member_kind(t uuid, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  select role into r from public.team_members where team_id = t and user_id = auth.uid();
  if r is null then raise exception 'join the team first'; end if;
  update public.team_members set member_kind = case
      when r = 'coach' and p_kind = 'league_admin' then 'league_admin'
      when r = 'coach' then 'coach' when r = 'parent' then 'family' else 'player' end
   where team_id = t and user_id = auth.uid();
end $$;
grant execute on function public.set_member_kind(uuid, text) to authenticated;

notify pgrst, 'reload schema';
