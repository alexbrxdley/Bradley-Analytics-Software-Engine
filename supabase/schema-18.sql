-- Bradley Analytics: Report and Block in a team's Messages (the team chat and direct messages), as Community already has.
-- Run it once: Supabase > SQL Editor > New query > paste all of this > Run. (Running it again is harmless.)
-- It needs schema-17.sql, which you've already run.
--
--   * Report   the message goes out of the reporter's sight at once and is kept for you to look at, words included:
--              Table Editor > message_reports. To take a message down, delete its row in Table Editor > messages.
--   * Block    you stop seeing the person's messages, and they can't send you direct messages
--   * the same word filter as Community (threats and slurs can't be sent)

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null default auth.uid() references auth.users on delete cascade,
  message_id bigint references public.messages on delete set null,
  reason text not null check (char_length(reason) between 1 and 200),
  sender uuid references auth.users on delete cascade,
  body text,
  created_at timestamptz not null default now(),
  unique (reporter, message_id)
);
alter table public.message_reports enable row level security;
drop policy if exists "message reports: admin reads" on public.message_reports;
create policy "message reports: admin reads" on public.message_reports for select using (public.is_admin());
grant select on public.message_reports to authenticated;

-- may I see this message at all? (the same rule as "messages: read")
create or replace function public.report_message(m bigint, why text) returns void language plpgsql security definer set search_path = public as $$
declare x public.messages;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  select * into x from public.messages where id = m;
  if x.id is null or x.sender = auth.uid() or not coalesce(x.recipient = auth.uid() or (x.recipient is null and public.is_team_insider(x.team_id)), false) then
    raise exception 'That message can''t be reported.';
  end if;
  insert into public.message_reports (reporter, message_id, reason, sender, body)
    values (auth.uid(), x.id, left(coalesce(nullif(why, ''), 'Reported'), 200), x.sender, x.body) on conflict do nothing;
end $$;
revoke all on function public.report_message(bigint, text) from public, anon;
grant execute on function public.report_message(bigint, text) to authenticated;

create or replace function public.message_hidden(m bigint, who uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks where blocker = auth.uid() and blocked = who)
      or exists (select 1 from public.message_reports where reporter = auth.uid() and message_id = m)
$$;
create or replace function public.has_blocked_me(who uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks where blocker = who and blocked = auth.uid())
$$;
revoke all on function public.message_hidden(bigint, uuid), public.has_blocked_me(uuid) from public, anon;
grant execute on function public.message_hidden(bigint, uuid), public.has_blocked_me(uuid) to authenticated;

drop policy if exists "messages: read" on public.messages;
create policy "messages: read" on public.messages for select to authenticated using (
  sender = auth.uid() or ((recipient = auth.uid() or (recipient is null and public.is_team_insider(team_id))) and not public.message_hidden(id, sender)));
drop policy if exists "messages: send" on public.messages;
create policy "messages: send" on public.messages for insert to authenticated with check (
  sender = auth.uid() and (
    (recipient is null and public.is_team_insider(team_id)) or
    (recipient is not null and public.can_dm(team_id, auth.uid(), recipient) and not public.has_blocked_me(recipient))));

drop trigger if exists messages_words on public.messages;
create trigger messages_words before insert or update on public.messages for each row execute function public.community_words();
