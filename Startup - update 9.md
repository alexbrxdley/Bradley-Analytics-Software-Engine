# Bradley Analytics update 9: one new setup step

Do this once, after you push this update.

## Turn on team profiles and Hudl films

1. Open supabase.com and sign in. Open your Bradley Analytics project.
2. In the left menu, click **SQL Editor**.
3. Click **New query**.
4. Open the file `supabase/schema-11.sql` from this update. Copy all of it.
5. Paste it into the empty query box in Supabase.
6. Click **Run** (bottom right). It should say "Success. No rows returned".

That's it. This turns on two things:

- Everyone's own profile on each team or league (their name there, jersey number and position, or coaching title).
- Saving games tracked from a Hudl link in the Film Room.

Until you run it, everything else still works: those profiles just don't save, and a Hudl game is saved the older way.
