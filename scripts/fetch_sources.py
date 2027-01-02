#!/usr/bin/env python3
"""Reads numbers from 2kratings.com, Spotrac and Basketball Reference and saves them where the site looks for them. Run it for a
site only once that site has said yes in writing (BA_PERMISSION=yes says so; without it nothing is read):

    python scripts/fetch_sources.py ratings           2kratings.com: every current player's 2K ratings      -> data/Ratings.csv
                                                      the classic teams, season by season                   -> data/Ratings_<season>.csv
    python scripts/fetch_sources.py ratings --history the same, and each current player's overall in every
                                                      past 2K (about 40 minutes)                            -> data/Ratings_<season>.csv
    python scripts/fetch_sources.py contracts         Spotrac: this season's contracts and the years ahead  -> data/salary_table.xlsx
    python scripts/fetch_sources.py contracts --history   ... and every past season it has (2011-12 on)
    python scripts/fetch_sources.py bbref             Basketball Reference: last season and this one: coaches, referees,
                                                      transactions, and the players' PER, win shares, BPM and VORP -> docs/data/bbref/
    python scripts/fetch_sources.py bbref --history   ... every season since 1946-47 (about 20 minutes)

Salaries you typed in yourself are kept (--replace overwrites them). On GitHub: Actions > Sources > Run workflow.

It reads slowly (a page every 3 to 4 seconds), says who it is, and keeps out of what each site's robots.txt rules out. If a site turns
it away, it stops and says so: it never pretends to be someone else or looks for another way in. Ask the site to let
"BradleyAnalytics" through, or for the numbers as a file (scripts/import_data.py reads one).
Needs: pip install beautifulsoup4 openpyxl
"""
import csv
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
import urllib.robotparser
from datetime import date

from bs4 import BeautifulSoup, Comment

import import_data as I

ROOT, DATA = I.ROOT, I.DATA
AGENT = "BradleyAnalytics/1.0 (+https://www.bradley-analytics.com)"
K2, SPO, BBR = "https://www.2kratings.com", "https://www.spotrac.com", "https://www.basketball-reference.com"
_robots, _last = {}, {}


class TurnedAway(Exception):
    pass


def _open(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "text/html,application/xml"}), timeout=60)


def page(url, missing_ok=True):
    """A page's text, politely; None when there's no such page."""
    host = "/".join(url.split("/")[:3])
    if host not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            rp.parse(_open(host + "/robots.txt").read().decode("utf-8", "replace").splitlines())
        except urllib.error.HTTPError as e:
            raise TurnedAway(f"{host} wouldn't show its robots.txt (error {e.code}).")
        _robots[host] = rp
        _last[host] = time.time()
    if not _robots[host].can_fetch(AGENT, url):
        raise TurnedAway(f"{host}'s robots.txt doesn't allow {url}.")
    gap = max(3.5, float(_robots[host].crawl_delay(AGENT) or 0) + 0.5)
    time.sleep(max(0, _last[host] + gap - time.time()))
    for k in range(3):
        try:
            return _open(url).read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (404, 410) and missing_ok:
                return None
            if e.code in (401, 403, 429):
                raise TurnedAway(f"{host} turned the updater away (error {e.code}) at {url}.")
            if k == 2:
                raise
        except (urllib.error.URLError, TimeoutError):
            if k == 2:
                raise
        finally:
            _last[host] = time.time()
        time.sleep(10 * (k + 1))


def soup(html):
    return BeautifulSoup(html, "html.parser")


def txt(el):
    return re.sub(r"\s+", " ", el.get_text(" ")).strip() if el else ""


def label(y):
    return f"{y}-{str(y + 1)[-2:]}"


def this_season():
    t = date.today()
    return t.year if t.month >= 9 else t.year - 1


# ------------------------------------------------------------------------------------------------ 2kratings.com
NBA = ("atlanta-hawks boston-celtics brooklyn-nets charlotte-hornets chicago-bulls cleveland-cavaliers dallas-mavericks denver-nuggets detroit-pistons "
       "golden-state-warriors houston-rockets indiana-pacers los-angeles-clippers los-angeles-lakers memphis-grizzlies miami-heat milwaukee-bucks "
       "minnesota-timberwolves new-orleans-pelicans new-york-knicks oklahoma-city-thunder orlando-magic philadelphia-76ers phoenix-suns "
       "portland-trail-blazers sacramento-kings san-antonio-spurs toronto-raptors utah-jazz washington-wizards").split()


def team_name(slug):
    return " ".join(w if w[0].isdigit() else w.capitalize() for w in slug.split("-"))


def columns():
    with open(os.path.join(DATA, "Ratings.csv"), encoding="utf-8-sig", newline="") as f:
        return next(csv.reader(f))


def roster(html, cols):
    """A 2kratings team page -> [{Name, slug, Position, Player Rating, every attribute}]."""
    alias = {I._plain(c): c for c in cols}
    alias.update({"shot3pt": "Three-Point Shot", "layup": "Driving Layup"})
    out = []
    for tr in soup(html).select("table tbody tr"):
        a, ovr = tr.select_one("a.player-name"), tr.select_one("td .attribute-box")
        if not a or not ovr or not txt(ovr).isdigit():
            continue
        pos = tr.select_one('a[href*="/lists/"]')
        r = {"Name": a.get("data-full") or txt(a), "slug": a.get("href", "").rstrip("/").split("/")[-1],
             "Position": txt(pos) if txt(pos) in ("PG", "SG", "SF", "PF", "C") else "", "Player Rating": txt(ovr)}
        for k, v in tr.attrs.items():
            c = alias.get(I._plain(k[5:])) if k.startswith("data-") else None
            if c and c not in ("Name", "Team") and str(v).strip():
                r[c] = str(v).strip()
        out.append(r)
    return out


def years(html):
    """A player page's "2K Ratings Over the Years" -> {season: overall}. (NBA 2K18 is the 2017-18 season's.)"""
    m = re.search(r'getElementById\("chartjs-dashboard-line-year"\).*?labels:\s*\[(.*?)\].*?data:\s*\[(.*?)\]', html, re.S)
    if not m:
        return {}
    eds, vals = re.findall(r"2K(\d\d)", m.group(1)), re.findall(r'"([^"]*)"', m.group(2))
    return {label(1999 + int(e)): int(v) for e, v in zip(eds, vals) if v.strip().isdigit()} if len(eds) == len(vals) else {}


def write_csv(path, cols, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        w.writerows([[r.get(c, "") for c in cols] for r in rows])


def merge_current(found, cols):
    """The new numbers into data/Ratings.csv: each player you have keeps his row, anyone new is added."""
    path, npath = os.path.join(DATA, "Ratings.csv"), os.path.join(DATA, "ratings_player_names.csv")
    rows, (ncols, names) = I.rows_of(path)[1], I.rows_of(npath)
    full, seen = {}, {}
    for n in names:
        full.setdefault((n["Team"], n["Name"]), []).append(n["Full Name"])
    where = {}
    for r in rows:
        k = (r["Team"], r["Name"])
        seen[k] = seen.get(k, -1) + 1
        nm = full[k][min(seen[k], len(full[k]) - 1)] if k in full else r["Name"]
        where[I.name_key(nm)] = r
    new, kept = [], len(rows)
    for p in found:
        r = where.get(I.name_key(p["Name"]))
        vals = {c: p[c] for c in cols if p.get(c) and c not in ("Name", "Team", "Position", "Age")}
        if r is not None:
            r.update(vals)
            continue
        first, _, last = p["Name"].partition(" ")
        short = f"{first[0]}. {last}" if last else first
        r = dict(vals, Team=p["Team"], Name=short, Position=p["Position"])
        where[I.name_key(p["Name"])] = r
        rows.append(r)
        names.append({"Team": p["Team"], "Name": short, "Full Name": p["Name"]})
        new.append(p["Name"])
    write_csv(path, cols, rows)
    write_csv(npath, ncols, names)
    # (the same numbers for the website's games)
    web = os.path.join(ROOT, "docs", "data", "ratings.json")
    if os.path.exists(web):
        with open(web, encoding="utf-8") as f:
            d = json.load(f)
        keys = {"team": "Team", "name": "Name", "pos": "Position"}
        num = lambda v: int(v) if str(v).strip().lstrip("-").isdigit() else v  # noqa: E731
        d["players"] = [[num(r.get(keys.get(k, k), "")) for k in d["fields"]] for r in rows]
        with open(web, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    print(f"data/Ratings.csv: {len(found)} players read, {len(new)} of them new ({kept} before).")


def merge_season(season, found, cols, better=False):
    """Ratings for a past season. What's in its file already stays, unless the new ones are `better` (that year's own 2K)."""
    path = os.path.join(DATA, f"Ratings_{season}.csv")
    rows = I.rows_of(path)[1] if os.path.exists(path) else []
    where = {I.name_key(r["Name"]): r for r in rows}
    for p in found:
        r = where.get(I.name_key(p["Name"]))
        if r is None:
            r = where[I.name_key(p["Name"])] = {"Name": p["Name"]}
            rows.append(r)
        for c in cols:
            if p.get(c) and (better or not r.get(c)):
                r[c] = p[c]
    write_csv(path, cols, rows)


def ratings(history):
    cols, found, slugs = columns(), [], []
    for slug in NBA:
        got = roster(page(f"{K2}/teams/{slug}", missing_ok=False), cols)
        if len(got) < 8:
            raise SystemExit(f"{slug}: only {len(got)} players could be read, so nothing was saved. The page's layout has probably changed.")
        for p in got:
            p["Team"] = team_name(slug)
        found += got
        slugs += [p["slug"] for p in got]
        print(f"  {team_name(slug)}: {len(got)}", flush=True)
    merge_current(found, cols)
    # the classic teams: a 2K rating for that very season (Kobe Bryant on the 2000-01 Lakers)
    n, seasons = 0, set()
    for loc in re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", page(f"{K2}/teams-sitemap.xml") or ""):
        m = re.search(r"/teams/((\d{4})-\d{2})-([a-z0-9-]+?)/?$", loc)
        if not m or int(m.group(2)) >= this_season() - 1:
            continue
        got = [p for p in roster(page(loc) or "", cols)]
        for p in got:
            p["Team"] = team_name(m.group(3))
        if got:
            merge_season(label(int(m.group(2))), got, cols)
            seasons.add(m.group(1))
            n += len(got)
    print(f"Classic teams: {n} players in {len(seasons)} seasons.", flush=True)
    if history:
        by = {}
        try:
            for i, s in enumerate(dict.fromkeys(slugs)):
                html = page(f"{K2}/{s}") or ""
                who = next(p for p in found if p["slug"] == s)["Name"]
                for season, v in years(html).items():
                    if season not in I.CURRENT:
                        by.setdefault(season, []).append({"Name": who, "Player Rating": str(v)})
                if i % 50 == 49:
                    print(f"  {i + 1} of {len(slugs)} players' past ratings", flush=True)
        finally:                                          # (turned away halfway: what was read is kept)
            for season, got in by.items():
                merge_season(season, got, cols, better=True)
            print("Past 2K overalls: " + (", ".join(f"{s} ({len(v)})" for s, v in sorted(by.items())) or "none") + ".")


def games():
    """The 2K overalls for the 82-0 game, season by season: docs/data/k2/<the year it ended>.json {name: overall}. From the files in data/."""
    from player_scores import name_key
    folder, have = os.path.join(ROOT, "docs", "data", "k2"), []
    os.makedirs(folder, exist_ok=True)
    full = {}
    for n in I.rows_of(os.path.join(DATA, "ratings_player_names.csv"))[1]:
        full.setdefault((n["Team"], n["Name"]), []).append(n["Full Name"])
    files = {m.group(1): f for f in os.listdir(DATA) for m in [re.fullmatch(r"Ratings_(\d{4}-\d{2})\.csv", f)] if m}
    for s in I.CURRENT:
        files.setdefault(s, "Ratings.csv")
    for season, f in sorted(files.items()):
        out, seen = {}, {}
        for r in I.rows_of(os.path.join(DATA, f))[1]:
            k = (r.get("Team"), r["Name"])
            seen[k] = seen.get(k, -1) + 1
            nm = full[k][min(seen[k], len(full[k]) - 1)] if f == "Ratings.csv" and k in full else r["Name"]
            if str(r.get("Player Rating", "")).strip().isdigit():
                v = int(r["Player Rating"])
                out[name_key(nm)] = max(v, out.get(name_key(nm), 0))
        if out:
            y = int(season[:4]) + 1
            have.append(y)
            with open(os.path.join(folder, f"{y}.json"), "w", encoding="utf-8") as h:
                json.dump(out, h, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    with open(os.path.join(folder, "index.json"), "w", encoding="utf-8") as h:
        json.dump(have, h)
    print(f"82-0: 2K overalls for {len(have)} seasons.")


# ------------------------------------------------------------------------------------------------ Spotrac
OPTION = {"PO": "Player option", "TO": "Team option", "CO": "Team option", "MO": "Mutual option", "UFA": "UFA", "RFA": "RFA"}


def table_of(html, tid):
    t = soup(html).find("table", id=tid) if html else None
    if not t:
        return [], []
    return [txt(h) for h in t.select("thead th")], t.select("tbody tr")


def cap_rows(html, season):
    """A team's cap table for one season -> [(player, season, salary, status)]."""
    head, trs = table_of(html, "table_active")
    at, ty = next((i for i, h in enumerate(head) if h.startswith("Cap Hit") and "Pct" not in h), None), next((i for i, h in enumerate(head) if h == "Type"), None)
    out = []
    for tr in trs:
        a, td = tr.select_one("a.cap-player-name"), tr.find_all("td", recursive=False)
        if a and at is not None and len(td) > at and re.fullmatch(r"\d+(\.0+)?", td[at].get("data-sort") or "") and float(td[at]["data-sort"]) > 0:
            two = ty is not None and re.search(r"two.?way|\bTW\b", f"{td[ty].get('data-sort')} {txt(td[ty])}", re.I)
            out.append((txt(a), season, int(float(td[at]["data-sort"])), "Two-way" if two else ""))
    return out


def yearly_rows(html):
    """A team's multi-year table -> [(player, season, salary or "", status)]."""
    head, trs = table_of(html, "table_active")
    cols = [(i, h) for i, h in enumerate(head) if re.fullmatch(r"\d{4}-\d{2}", h)]
    out = []
    for tr in trs:
        a, td = tr.select_one("a.cap-player-name"), tr.find_all("td", recursive=False)
        for i, s in cols if a else []:
            if i >= len(td):
                continue
            raw = txt(td[i])
            money = re.search(r"\$\s*(\d{1,3}(?:,\d{3})+)", raw)
            rest = re.sub(r"\$\s*\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?\s*%", " ", raw)
            st = next((OPTION[w] for w in re.findall(r"[A-Z]+", rest) if w in OPTION), "")
            if money or st:
                out.append((txt(a), s, int(money.group(1).replace(",", "")) if money else "", st))
            if st in ("UFA", "RFA"):                       # (the year he's a free agent; the ones after say the same)
                break
    return out


def contracts(history, replace):
    got, y = {}, this_season()

    def keep(rows):
        for nm, s, v, st in rows:
            old = got.get((nm, s))
            if not old or (v or 0) > (old[0] or 0):        # (two teams in one season: the bigger one)
                got[(nm, s)] = (v, st)
    try:
        for slug in NBA:
            keep(yearly_rows(page(f"{SPO}/nba/{slug}/yearly")))
            keep([r for r in cap_rows(page(f"{SPO}/nba/{slug}/cap/_/year/{y}"), label(y)) if r[3] or (r[0], r[1]) not in got])
            for past in range(y - 1, 2010, -1) if history else []:
                keep(cap_rows(page(f"{SPO}/nba/{slug}/cap/_/year/{past}"), label(past)))
            print(f"  {team_name(slug)}: {len(got)} contract seasons so far", flush=True)
    finally:
        if got:
            with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, encoding="utf-8", newline="") as f:
                w = csv.writer(f)
                w.writerow(["Player", "Season", "Salary", "Status"])
                w.writerows([[nm, s, v, st] for (nm, s), (v, st) in sorted(got.items())])
            I.contracts(f.name, replace)
            os.unlink(f.name)


# ------------------------------------------------------------------------------------------------ Basketball Reference
def bb_table(html, tid):
    """A Basketball Reference table (also the ones it keeps inside comments) -> [{data-stat: text}]."""
    s = soup(html or "")
    t = s.find("table", id=tid)
    for c in s.find_all(string=lambda x: isinstance(x, Comment)) if not t else []:
        if f'id="{tid}"' in c:
            t = soup(c).find("table", id=tid)
            break
    return [{c.get("data-stat"): txt(c) for c in tr.find_all(["th", "td"])} for tr in t.select("tbody tr") if "thead" not in (tr.get("class") or [])] if t else []


def bb_season(y):
    """One season (y: the year it ends): what the site doesn't have from the NBA."""
    f = lambda v: float(v) if re.fullmatch(r"[-+]?\d*\.?\d+", v or "") else None  # noqa: E731
    lg = "NBA" if y >= 1950 else "BAA"
    out = {"season": label(y - 1)}
    out["coaches"] = [[r.get(k, "") for k in ("coach", "team", "seas_num_franch", "seas_num_overall", "cur_w", "cur_l", "car_w", "car_l", "car_wpct", "cur_w_p", "cur_l_p", "car_w_p", "car_l_p")]
                      for r in bb_table(page(f"{BBR}/leagues/{lg}_{y}_coaches.html"), "NBA_coaches" if lg == "NBA" else f"{lg}_coaches") if r.get("coach")]
    tx = soup(page(f"{BBR}/leagues/{lg}_{y}_transactions.html") or "")
    out["transactions"] = [[txt(li.find("span")), [re.sub(r"\s+([.,])", r"\1", txt(p)) for p in li.find_all("p")]] for li in tx.select("ul.page_index > li") if li.find("p")]
    if y >= 1989:
        out["referees"] = [[r.get(k, "") for k in ("referee", "g", "fga_per_g", "fta_per_g", "pf_per_g", "pts_per_g", "fta_per_g_rel", "pf_per_g_rel", "pts_per_g_rel", "home_win_loss_pct")]
                           for r in bb_table(page(f"{BBR}/referees/{y}_register.html"), "rs_raw") if r.get("referee")]
    adv = {}
    for r in bb_table(page(f"{BBR}/leagues/{lg}_{y}_advanced.html"), "advanced"):
        nm = (r.get("name_display") or "").rstrip("*")
        if nm and nm != "League Average" and nm not in adv:                       # (a traded player's whole season is his first row)
            adv[nm] = [f(r.get(k)) for k in ("per", "ws", "ws_per_48", "bpm", "vorp")]
    out["adv"] = adv
    return out


def bbref(history):
    folder, now = os.path.join(ROOT, "docs", "data", "bbref"), this_season() + 1
    os.makedirs(folder, exist_ok=True)
    try:
        for y in range(now, 1946 if history else now - 2, -1):
            path = os.path.join(folder, label(y - 1) + ".json")
            if y < now - 1 and os.path.exists(path):        # (a finished season is read once)
                continue
            d = bb_season(y)
            if not (d["coaches"] or d["adv"]):
                print(f"  {d['season']}: nothing could be read, left alone")
                continue
            with open(path, "w", encoding="utf-8") as f:
                json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
            print(f"  {d['season']}: {len(d['coaches'])} coaches, {len(d['transactions'])} days of transactions, {len(d.get('referees', []))} referees, {len(d['adv'])} players", flush=True)
    finally:
        have = sorted(f[:-5] for f in os.listdir(folder) if re.fullmatch(r"\d{4}-\d{2}\.json", f))
        with open(os.path.join(folder, "index.json"), "w", encoding="utf-8") as f:
            json.dump(have, f)


if __name__ == "__main__":
    what, hist = (sys.argv[1] if len(sys.argv) > 1 else ""), "--history" in sys.argv
    try:
        if what in ("ratings", "contracts", "bbref") and os.environ.get("BA_PERMISSION", "").lower() not in ("yes", "true"):
            sys.exit("Nothing was read. Run this only once that site has given you permission in writing, and say so: BA_PERMISSION=yes (on GitHub: the permission box).")
        if what == "ratings":
            try:
                ratings(hist)
            finally:                                      # (whatever was read goes to the 82-0 game too)
                games()
        elif what == "games":
            games()
        elif what == "contracts":
            contracts(hist, "--replace" in sys.argv)
        elif what == "bbref":
            bbref(hist)
        else:
            sys.exit(__doc__)
    except TurnedAway as e:
        sys.exit(f"{e}\nStopped there; anything already read was kept. Ask the site to let \"BradleyAnalytics\" through, or for the data as a file "
                 "(scripts/import_data.py reads one).")
