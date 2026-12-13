"""Saves every season's player stats for the 82-0 Fantasy Draft (docs/data/seasons/<year>.json, 1997 = 1996-97 ...),
so the game loads a season from the website itself instead of asking ESPN from the phone every spin (ESPN's big
per-season answer was what made some seasons fail to load on phones). Past seasons are saved once; the current season is
refreshed on every run. Run daily by .github/workflows/fantasy-seasons.yml.

    python3 scripts/fetch_fantasy_seasons.py
"""
import datetime
import json
import os
import time
import urllib.request

URL = ("https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en"
       "&contentorigin=espn&isqualified=false&page=1&limit=1000&sort=offensive.avgPoints:desc&season={y}&seasontype=2")
OUT = "docs/data/seasons"
FIRST = 1997
FIELDS = ["id", "name", "pos", "gp", "pts", "reb", "ast", "stl", "blk", "teams"]


def get(url):
    for k in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
            return json.loads(urllib.request.urlopen(req, timeout=60).read())
        except Exception as e:
            print("  try", k + 1, "failed:", e)
            time.sleep(4 * (k + 1))
    return None


def season(y):
    d = get(URL.format(y=y))
    if not d or not d.get("athletes"):
        return None
    names = {c["name"]: c.get("names") or [] for c in d.get("categories", []) if c.get("names")}

    def v(a, cat, n):
        c = next((x for x in a.get("categories", []) if x.get("name") == cat), None)
        i = names.get(cat, []).index(n) if n in names.get(cat, []) else -1
        if not c or i < 0:
            return 0
        vals = c.get("values") or c.get("totals") or []
        try:
            return round(float(vals[i]), 2)
        except Exception:
            return 0

    rows = []
    for a in d["athletes"]:
        p = a.get("athlete") or {}
        gp = v(a, "general", "gamesPlayed")
        if gp <= 0:
            continue
        teams = [[t.get("abbreviation", ""), t.get("displayName", ""), ((t.get("logos") or [{}])[0] or {}).get("href", "")]
                 for t in (p.get("teams") or [])]
        if not teams and p.get("teamShortName"):
            teams = [[p["teamShortName"], "", ""]]
        rows.append([p.get("id"), p.get("displayName"), (p.get("position") or {}).get("abbreviation", ""), gp,
                     v(a, "offensive", "avgPoints"), v(a, "general", "avgRebounds"), v(a, "offensive", "avgAssists"),
                     v(a, "defensive", "avgSteals"), v(a, "defensive", "avgBlocks"), teams])
    return {"season": y, "fields": FIELDS, "players": rows}


def main():
    os.makedirs(OUT, exist_ok=True)
    today = datetime.date.today()
    current = today.year + (1 if today.month >= 9 else 0)       # the season ending next year once it's under way
    for y in range(FIRST, current + 1):
        path = os.path.join(OUT, "%d.json" % y)
        if os.path.exists(path) and y < current - (1 if today.month < 7 else 0):
            continue                                            # a finished season never changes
        print("Season", y)
        s = season(y)
        if not s:
            print("  nothing saved for", y)
            continue
        with open(path, "w") as f:
            json.dump(s, f, separators=(",", ":"))
        print("  saved", len(s["players"]), "players")


if __name__ == "__main__":
    main()
