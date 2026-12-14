-- Bradley Analytics: accounts, part 5 (run once, after schema-4.sql). Safe to run again.
-- Team levels: High School, College / University, AAU, Little League, Middle School, Rec / Adult, Pro, Other.

alter table public.teams drop constraint if exists teams_level_check;
update public.teams set level = 'High School' where level = 'High school';
update public.teams set level = 'College / University' where level = 'College';
update public.teams set level = 'AAU' where level = 'AAU / Club';
update public.teams set level = 'Middle School' where level = 'Middle school';
alter table public.teams alter column level set default 'High School';
alter table public.teams add constraint teams_level_check
  check (level in ('High School', 'College / University', 'AAU', 'Little League', 'Middle School', 'Rec / Adult', 'Pro', 'Other'));

notify pgrst, 'reload schema';
