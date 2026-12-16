# Bradley Analytics update 7: one new setup step

Do this once, after you push this update.

## Turn on "sign in with your username"

1. Open supabase.com and sign in. Open your Bradley Analytics project.
2. In the left menu, click **SQL Editor**.
3. Click **New query**.
4. Open the file `supabase/schema-10.sql` from this update. Copy all of it.
5. Paste it into the empty query box in Supabase.
6. Click **Run** (bottom right). It should say "Success. No rows returned".

That's it. Until you do this, people can still sign in with their email; only usernames wait for this step.

## Nothing else to set up

The faster dashboard needs no setup from you. The site's publish job now installs Python 3.14 on its own to prepare the dashboard's code.
