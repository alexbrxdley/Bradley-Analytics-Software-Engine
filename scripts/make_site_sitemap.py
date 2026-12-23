"""The site's sitemap when the Database hasn't been saved yet (make_database_pages.py writes the full one, with every
player, team and season page, once it has): /sitemap.xml lists the website's own pages, so Google Search Console always
finds a valid sitemap at https://www.bradley-analytics.com/sitemap.xml.

    python scripts/make_site_sitemap.py _site
"""
import html
import os
import sys
import time

SITE = "https://www.bradley-analytics.com"
SKIP = {"404", "app-game", "offline"}          # (not pages to list: the not-found page, the app's own pieces)


def main(site):
    out = os.path.join(site, "sitemap.xml")
    if os.path.exists(out):
        print("sitemap.xml is already there (the Database's): left as it is")
        return
    urls = [SITE + "/"]
    for fn in sorted(os.listdir(site)):
        if fn.endswith(".html") and fn[:-5] not in SKIP and fn != "index.html":
            urls.append(f"{SITE}/{fn[:-5]}")
    today = time.strftime("%Y-%m-%d")
    with open(out, "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for u in urls:
            f.write(f"<url><loc>{html.escape(u)}</loc><lastmod>{today}</lastmod><priority>{'1.0' if u.endswith('/') else '0.7'}</priority></url>\n")
        f.write("</urlset>\n")
    print(f"sitemap.xml: {len(urls)} pages")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "_site")
