# Startup – update 36

Push this update with GitHub Desktop, then do these three steps.

## 1. Copy the files in (GitHub Desktop)

1. Start by unzipping **Bradley Analytics update 36.zip**.
2. Copy everything inside it into your **Bradley-Analytics-Software-Engine** folder, keeping the folders (say **Replace** when asked).
3. In GitHub Desktop, write a summary like "Update 36", click **Commit to main**, then **Push origin**. That's the end of this step: the site, the server and the new game publish by themselves in a few minutes.

## 2. Turn on the automatic highlight indexer (GitHub)

1. Start at **github.com**, open the repository, and click **Actions**.
2. In the left list, click **Index highlight videos**, then **Run workflow → Run workflow**.
3. Click the run that appears and open the **Index** step. Within a few minutes it prints lines like "Saved BOS at NYK: 38 plays". It ends after about 5.5 hours, and runs again every 6 hours by itself, newest games first. That's the end.

If the log says the videos won't play (YouTube sometimes asks cloud computers to sign in), the indexer page still works by hand: open **bradley-analytics.com/indexer.html** on your computer and press **Share this tab and start**.

## 3. Get Google to show the player pages (one time)

1. Start at **search.google.com/search-console** and click **Add property**.
2. Pick **Domain**, type `bradley-analytics.com`, and click **Continue**. Copy the TXT record it shows.
3. In a new tab, open **Cloudflare → bradley-analytics.com → DNS → Records → Add record**. Type: **TXT**, Name: `@`, Content: paste the record. Click **Save**.
4. Back in Search Console, click **Verify**.
5. In the left menu click **Sitemaps**, type `https://www.bradley-analytics.com/sitemap.xml`, and click **Submit**.
6. At the top, paste `https://www.bradley-analytics.com/players/michael-jordan` into the search bar, press Enter, and click **Request indexing**. Do the same for `/players/kyrie-irving`, `/fantasy-draft` (82-0) and `/games/blacktop/`.
7. Go to **bing.com/webmasters**, sign in, and choose **Import from Google Search Console**. That's the end.

Google usually takes a few days to a few weeks to start showing new pages.
