# Startup — update 22

One new setup step: submitting the sitemap to Google Search Console.

## 1. Push the update

1. Start: open GitHub Desktop.
2. Commit the changed files and click **Push origin**.
3. End: on GitHub, open **Actions**. Wait until **Publish site** shows a green check.

## 2. Submit the sitemap in Google Search Console

The "Invalid sitemap address" error comes from typing only `sitemap.xml`, or from typing an address that doesn't match the property. Enter the full address instead.

1. Start: go to https://search.google.com/search-console and pick the **bradley-analytics.com** property.
2. In the left menu, click **Sitemaps**.
3. Under **Add a new sitemap**, delete anything already in the box. Paste this full address: `https://www.bradley-analytics.com/sitemap.xml`
   - Is your property a "URL prefix" property for `https://bradley-analytics.com/` (no `www`)? Then add a new URL-prefix property for `https://www.bradley-analytics.com/` and submit the sitemap there.
4. Click **Submit**.
5. End: the sitemap appears in the list below. Its status may say "Couldn't fetch" for a few hours before it changes to **Success**.

The site now always publishes a valid `/sitemap.xml`. Before the Database has been saved, it lists the website's own pages. After that, it lists every player, team and season page.
