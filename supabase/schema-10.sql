-- Bradley Analytics, database part 10: sign in with your @username OR your email.
--
-- The Account page's sign-in box takes either. With a username, the page first asks this function for the account's
-- email, and the function answers ONLY when the password given is that account's password (so nobody can look up
-- someone's email from their username). The page then signs in the normal way with that email and password.
-- After 8 wrong passwords for a username within 15 minutes, that username is paused for 15 minutes.
--
-- Run once: Supabase > SQL Editor > New query > paste this whole file > Run.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.signin_attempts (
  username text not null,
  at timestamptz not null default now()
);
create index if not exists signin_attempts_user_at on public.signin_attempts (lower(username), at);
alter table public.signin_attempts enable row level security;     -- (no policies: only the function below uses it)

create or replace function public.email_for_signin(u text, pw text) returns text
  language plpgsql security definer set search_path = public, extensions, auth as $$
declare
  uid uuid;
  mail text;
  hash text;
  fails int;
begin
  u := lower(trim(both from coalesce(u, '')));
  if u like '@%' then u := substr(u, 2); end if;
  if u !~ '^[a-z0-9._]{3,20}$' or coalesce(pw, '') = '' then
    return null;
  end if;
  select count(*) into fails from public.signin_attempts
    where lower(username) = u and at > now() - interval '15 minutes';
  if fails >= 8 then
    raise exception 'Too many tries for this username. Wait 15 minutes, or sign in with your email.';
  end if;
  select p.id into uid from public.profiles p where lower(p.username) = u;
  if uid is not null then
    select au.email, au.encrypted_password into mail, hash from auth.users au where au.id = uid;
  end if;
  if uid is null or hash is null or hash = '' or extensions.crypt(pw, hash) <> hash then
    insert into public.signin_attempts (username) values (u);
    delete from public.signin_attempts where at < now() - interval '1 day';
    return null;
  end if;
  delete from public.signin_attempts where lower(username) = u;
  return mail;
end $$;

revoke all on function public.email_for_signin(text, text) from public;
grant execute on function public.email_for_signin(text, text) to anon, authenticated;
