"""Turns the saved NBA stats (the "database" branch, from scripts/fetch_database.py) into the website's Database pages,
inside the built site: run by "Publish site" after Jekyll has built the Database page (database.html).

    python3 scripts/make_database_pages.py <database folder> <_site>

Every page is the Database page itself (the dashboard opened on that player, team, season...), with its stats
written into it twice: as a readable table (for search engines and anyone without JavaScript) and as data the
dashboard reads (so the dashboard needs no other request for it):

  /players/<player>.html               a player's career
  /teams/<team>.html                   a franchise: every season
  /teams/<team>/<season>.html          one team-season: roster, schedule, team stats
  /seasons/<season>.html               one season: standings, team stats, leaders, awards
  /draft/<year>.html                   one draft
  /leaders.html                        all-time leaders
  /db/index.json                       every player, team and season (the dashboard's search)
"""
import html
import json
import math
import os
import re
import sys
import time
import unicodedata

import advanced_stats as adv2
import player_scores

# a player's season row, as saved (fetch_database.CAREER_COLS)
SEASON, TID, ABBR, AGE, GP, GS, MIN, FGM, FGA, FG3M, FG3A, FTM, FTA, OREB, DREB, REB, AST, STL, BLK, TOV, PF, PTS = range(22)
# a team's game, as saved (fetch_database.LOG_COLS)
L_TID, L_ABBR, L_NAME, L_GID, L_DATE, L_MATCH, L_WL, L_MIN, L_FGM, L_FGA, L_FG3M, L_FG3A, L_FTM, L_FTA, L_OREB, L_DREB, \
    L_REB, L_AST, L_STL, L_BLK, L_TOV, L_PF, L_PTS, L_PM = range(24)
ADV = ["USG%", "AST%", "REB%", "STL%", "BLK%", "TOV%"]
MAJOR_AWARDS = ["NBA Most Valuable Player", "NBA Finals Most Valuable Player", "NBA Rookie of the Year",
                "NBA Defensive Player of the Year", "NBA Sixth Man of the Year", "NBA Most Improved Player",
                "NBA Clutch Player of the Year", "NBA In-Season Tournament Most Valuable Player", "NBA Cup Most Valuable Player",
                "NBA All-Star Most Valuable Player"]
TEAM_AWARDS = ["All-NBA", "All-Defensive Team", "All-Rookie Team"]
SKIP_AWARD = re.compile(r"of the (Week|Month)", re.I)


def slugify(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "x"


def season_name(y):
    return f"{y}-{str(y + 1)[2:]}"


def season_of(season_id):
    """'22023' (the NBA's season id) or '2023-24' -> '2023-24'."""
    s = str(season_id)
    if re.match(r"^\d{4}-\d{2}$", s):
        return s
    if re.match(r"^\d{5}$", s):
        return season_name(int(s[1:]))
    return s


def n(v):
    return v if isinstance(v, (int, float)) and not (isinstance(v, float) and math.isnan(v)) else None


def div(a, b, scale=1.0, nd=1):
    a, b = n(a), n(b)
    if a is None or not b:
        return None
    return round(a / b * scale, nd)


def load(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def esc(s):
    return html.escape(str(s if s is not None else ""), quote=True)


def fmt(v, nd=1):
    if v is None:
        return ""
    if isinstance(v, float):
        return f"{v:.{nd}f}"
    return str(v)


# ------------------------------------------------------------------------------------------------ reading everything
class Db:
    def __init__(self, folder):
        self.folder = folder
        self.meta = load(os.path.join(folder, "meta.json"), {}) or {}
        self.seasons = {}
        sdir = os.path.join(folder, "seasons")
        for f in sorted(os.listdir(sdir)) if os.path.isdir(sdir) else []:
            if f.endswith(".json"):
                d = load(os.path.join(sdir, f))
                if d and d.get("rs"):
                    self.seasons[d["season"]] = d
        self.players = {}
        pdir = os.path.join(folder, "players")
        for f in os.listdir(pdir) if os.path.isdir(pdir) else []:
            if f.endswith(".json"):
                d = load(os.path.join(pdir, f))
                if d and d.get("id"):
                    for k in ("rs", "po"):
                        d[k] = [[season_of(r[0])] + list(r[1:]) for r in (d.get(k) or [])]
                    self.players[int(d["id"])] = d
        self.season_list = sorted(self.seasons)
        self._teams()
        self._slugs()

    # ---- teams: a franchise is one TEAM_ID through all its names; its address uses its latest name
    def _teams(self):
        self.team_names = {}            # (tid, season) -> name, abbr
        last = {}
        for s in self.season_list:
            for r in self.seasons[s]["rs"]:
                tid = int(r[L_TID])
                self.team_names[(tid, s)] = (r[L_NAME], r[L_ABBR])
                last[tid] = (s, r[L_NAME], r[L_ABBR])
        self.franchises = {}
        used = set()
        for tid, (s, name, abbr) in sorted(last.items(), key=lambda kv: (-int(kv[1][0][:4]), kv[0])):
            slug = slugify(name)
            if slug in used:
                slug = slugify(f"{name} {abbr}")
            used.add(slug)
            seasons = [x for x in self.season_list if (tid, x) in self.team_names]
            self.franchises[tid] = {"tid": tid, "name": name, "abbr": abbr, "slug": slug, "seasons": seasons}

    def _slugs(self):
        rows = self.meta.get("players") or [[p["id"], p.get("name"), p.get("from"), p.get("to"), p.get("active"), 0]
                                            for p in self.players.values()]
        self.index_players = {}
        for r in rows:
            pid = int(r[0])
            self.index_players[pid] = {"id": pid, "name": r[1], "from": r[2], "to": r[3], "active": r[4]}
        by = {}
        for p in sorted(self.index_players.values(), key=lambda p: (p["from"] or 0, p["id"])):
            base = slugify(p["name"])
            k = by.get(base, 0)
            p["slug"] = base if k == 0 else f"{base}-{k + 1}"
            by[base] = k + 1

    def pslug(self, pid):
        p = self.index_players.get(int(pid))
        return p["slug"] if p else None


# ------------------------------------------------------------------------------------------------ the numbers
def team_season_totals(db):
    """(tid, season) -> sums of the team's and its opponents' regular-season box scores, games, wins, losses."""
    out = {}
    for s in db.season_list:
        rows = db.seasons[s]["rs"]
        by_game = {}
        for r in rows:
            by_game.setdefault(r[L_GID], []).append(r)
        for r in rows:
            k = (int(r[L_TID]), s)
            t = out.setdefault(k, {"g": 0, "w": 0, "l": 0, "tm": [0.0] * 24, "op": [0.0] * 24, "has": [True] * 24})
            t["g"] += 1
            t["w"] += r[L_WL] == "W"
            t["l"] += r[L_WL] == "L"
            opp = next((o for o in by_game.get(r[L_GID], []) if o[L_TID] != r[L_TID]), None)
            for i in range(7, 23):
                if n(r[i]) is None or (opp is not None and n(opp[i]) is None):
                    t["has"][i] = False
                else:
                    t["tm"][i] += r[i]
                    if opp is not None:
                        t["op"][i] += opp[i]
    return out


def poss(t, side="tm"):
    v = t[side]
    if not all(t["has"][i] for i in (L_FGA, L_FTA, L_OREB, L_TOV)):
        return None
    return v[L_FGA] + 0.44 * v[L_FTA] - v[L_OREB] + v[L_TOV]


def advanced(r, t):
    """USG%, AST%, REB%, STL%, BLK%, TOV% for one player row with his team's season sums (None where the league didn't
    count what's needed yet)."""
    out = [None] * 6
    mp = n(r[MIN])
    if not t or not mp or not t["has"][L_MIN]:
        if n(r[FGA]) is not None and n(r[TOV]) is not None and n(r[FTA]) is not None:
            d = r[FGA] + 0.44 * r[FTA] + r[TOV]
            out[5] = div(r[TOV], d, 100) if d else None
        return out
    tm, op, has = t["tm"], t["op"], t["has"]
    tmp5 = tm[L_MIN] / 5.0
    if not tmp5:
        return out
    if n(r[TOV]) is not None and has[L_TOV]:
        den = mp * (tm[L_FGA] + 0.44 * tm[L_FTA] + tm[L_TOV])
        out[0] = round(100 * (r[FGA] + 0.44 * r[FTA] + r[TOV]) * tmp5 / den, 1) if den else None
    den = (mp / tmp5) * tm[L_FGM] - (r[FGM] or 0)
    out[1] = round(100 * r[AST] / den, 1) if den > 0 and n(r[AST]) is not None else None
    if has[L_REB] and n(r[REB]) is not None:
        den = mp * (tm[L_REB] + op[L_REB])
        out[2] = round(100 * r[REB] * tmp5 / den, 1) if den else None
    op_poss = poss(t, "op")
    if op_poss and n(r[STL]) is not None and has[L_STL]:
        out[3] = round(100 * r[STL] * tmp5 / (mp * op_poss), 1)
    if n(r[BLK]) is not None and has[L_BLK] and has[L_FG3A]:
        den = mp * (op[L_FGA] - op[L_FG3A])
        out[4] = round(100 * r[BLK] * tmp5 / den, 1) if den else None
    if n(r[TOV]) is not None:
        d = r[FGA] + 0.44 * r[FTA] + r[TOV]
        out[5] = round(100 * r[TOV] / d, 1) if d else None
    return out


def per_game(r):
    gp = n(r[GP]) or 0
    if not gp:
        return {}
    pg = lambda i: div(r[i], gp)  # noqa: E731
    fga, fta = n(r[FGA]), n(r[FTA])
    ts_den = 2 * ((fga or 0) + 0.44 * (fta or 0))
    return {"MIN": pg(MIN), "PTS": pg(PTS), "REB": pg(REB), "AST": pg(AST), "STL": pg(STL), "BLK": pg(BLK), "TOV": pg(TOV),
            "3PM": pg(FG3M), "FG%": div(r[FGM], fga, 100), "3P%": div(r[FG3M], r[FG3A], 100), "FT%": div(r[FTM], fta, 100),
            "TS%": round(100 * r[PTS] / ts_den, 1) if ts_den and n(r[PTS]) is not None else None, "GP": gp,
            "PPS": round(r[PTS] / fga, 3) if fga and n(r[PTS]) is not None else None}


def season_rows(p, kind="rs"):
    """One row per season (a traded player's TOT row, where there is one)."""
    out = {}
    for r in p.get(kind) or []:
        s = r[SEASON]
        if r[ABBR] == "TOT" or s not in out:
            out[s] = r
    return out


# every NBA champion, by the year its season ended (the record book)
CHAMPIONS = {
    1947: "Philadelphia Warriors", 1948: "Baltimore Bullets", 1949: "Minneapolis Lakers", 1950: "Minneapolis Lakers",
    1951: "Rochester Royals", 1952: "Minneapolis Lakers", 1953: "Minneapolis Lakers", 1954: "Minneapolis Lakers",
    1955: "Syracuse Nationals", 1956: "Philadelphia Warriors", 1957: "Boston Celtics", 1958: "St. Louis Hawks",
    1959: "Boston Celtics", 1960: "Boston Celtics", 1961: "Boston Celtics", 1962: "Boston Celtics", 1963: "Boston Celtics",
    1964: "Boston Celtics", 1965: "Boston Celtics", 1966: "Boston Celtics", 1967: "Philadelphia 76ers", 1968: "Boston Celtics",
    1969: "Boston Celtics", 1970: "New York Knicks", 1971: "Milwaukee Bucks", 1972: "Los Angeles Lakers", 1973: "New York Knicks",
    1974: "Boston Celtics", 1975: "Golden State Warriors", 1976: "Boston Celtics", 1977: "Portland Trail Blazers",
    1978: "Washington Bullets", 1979: "Seattle SuperSonics", 1980: "Los Angeles Lakers", 1981: "Boston Celtics",
    1982: "Los Angeles Lakers", 1983: "Philadelphia 76ers", 1984: "Boston Celtics", 1985: "Los Angeles Lakers",
    1986: "Boston Celtics", 1987: "Los Angeles Lakers", 1988: "Los Angeles Lakers", 1989: "Detroit Pistons", 1990: "Detroit Pistons",
    1991: "Chicago Bulls", 1992: "Chicago Bulls", 1993: "Chicago Bulls", 1994: "Houston Rockets", 1995: "Houston Rockets",
    1996: "Chicago Bulls", 1997: "Chicago Bulls", 1998: "Chicago Bulls", 1999: "San Antonio Spurs", 2000: "Los Angeles Lakers",
    2001: "Los Angeles Lakers", 2002: "Los Angeles Lakers", 2003: "San Antonio Spurs", 2004: "Detroit Pistons",
    2005: "San Antonio Spurs", 2006: "Miami Heat", 2007: "San Antonio Spurs", 2008: "Boston Celtics", 2009: "Los Angeles Lakers",
    2010: "Los Angeles Lakers", 2011: "Dallas Mavericks", 2012: "Miami Heat", 2013: "Miami Heat", 2014: "San Antonio Spurs",
    2015: "Golden State Warriors", 2016: "Cleveland Cavaliers", 2017: "Golden State Warriors", 2018: "Golden State Warriors",
    2019: "Toronto Raptors", 2020: "Los Angeles Lakers", 2021: "Milwaukee Bucks", 2022: "Golden State Warriors",
    2023: "Denver Nuggets", 2024: "Boston Celtics", 2025: "Oklahoma City Thunder",
}


def playoff_results(season):
    """tid -> result text ("Won Finals 4-2 vs DAL"), and the champion's tid."""
    games = season.get("po") or []
    if not games:
        return {}, None
    by_game = {}
    for r in games:
        by_game.setdefault(r[L_GID], []).append(r)
    series = {}
    for gid, rs in by_game.items():
        if len(rs) != 2:
            continue
        a, b = sorted(rs, key=lambda r: r[L_TID])
        key = (a[L_TID], b[L_TID])
        sr = series.setdefault(key, {"teams": key, "w": {a[L_TID]: 0, b[L_TID]: 0}, "first": a[L_DATE], "last": a[L_DATE],
                                      "abbr": {a[L_TID]: a[L_ABBR], b[L_TID]: b[L_ABBR]}})
        win = a if a[L_WL] == "W" else b
        sr["w"][win[L_TID]] += 1
        sr["first"], sr["last"] = min(sr["first"], a[L_DATE]), max(sr["last"], a[L_DATE])
    order = sorted(series.values(), key=lambda s: s["first"])
    played = {}
    for s in order:
        s["round"] = max(played.get(t, 0) for t in s["teams"]) + 1
        for t in s["teams"]:
            played[t] = s["round"]
    if not order:
        return {}, None
    last_round = max(s["round"] for s in order)
    year = int(season["season"][:4])

    def rname(r):
        back = last_round - r
        if back == 0:
            return "Finals"
        if back == 1:
            return "Conf. Finals" if year >= 1970 else "Semifinals"
        if back == 2:
            return "Conf. Semifinals" if year >= 1970 else "Quarterfinals"
        return "First Round"

    res, champ = {}, None
    for s in order:
        t1, t2 = s["teams"]
        for me, op in ((t1, t2), (t2, t1)):
            won = s["w"][me] > s["w"][op]
            text = f"{'Won' if won else 'Lost'} {rname(s['round'])} {s['w'][me]}-{s['w'][op]} vs {s['abbr'][op]}"
            if s["round"] == last_round and won:
                champ = me
            prev = res.get(me)
            if not prev or s["round"] >= prev[0]:
                res[me] = (s["round"], text)
    return {k: v[1] for k, v in res.items()}, champ


# ------------------------------------------------------------------------------------------------ the pages
class Pages:
    def __init__(self, db, site):
        self.db, self.site = db, site
        tpl_path = os.path.join(site, "database.html")
        with open(tpl_path, encoding="utf-8") as f:
            self.tpl = f.read()
        # (the Database page's own description, address and social card: each page writes its own)
        hd = self.tpl.index("</head>") if "</head>" in self.tpl else 0
        self.tpl = re.sub(r'<meta (?:name="description"|property="og:[a-z:_]+"|name="twitter:[a-z:_]+")[^>]*>|<link rel="canonical"[^>]*>', "",
                          self.tpl[:hd]) + self.tpl[hd:]
        self.count = 0

    def write(self, rel, title, desc, body_html, data, ld=None, img=None, crumbs=None):
        """One page. Its title in search results reads "Bradley Analytics | Michael Jordan Stats"; it carries a
        description, its one address (canonical), a card for when it's shared (Open Graph), and structured data
        (schema.org: who or what it's about, and where it sits on the site) that search engines read."""
        page = self.tpl
        url = f"{SITE}/{rel}"
        full = f"Bradley Analytics | {title}"
        img = img or f"{SITE}/assets/icon-512.png"
        graph = [{"@type": "WebPage", "@id": url, "url": url, "name": full, "description": desc,
                  "isPartOf": {"@type": "WebSite", "name": "Bradley Analytics", "url": SITE + "/"}}]
        if crumbs:
            graph.append({"@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": nm, "item": f"{SITE}/{href}" if href else SITE + "/"}
                for i, (nm, href) in enumerate(crumbs + [(title, rel)])]})
        if ld:
            graph.append(ld)
        ldj = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        head = (f"<title>{esc(full)}</title>"
                f'<meta name="description" content="{esc(desc)}">'
                f'<link rel="canonical" href="{esc(url)}">'
                f'<meta property="og:type" content="website"><meta property="og:site_name" content="Bradley Analytics">'
                f'<meta property="og:title" content="{esc(full)}"><meta property="og:description" content="{esc(desc)}">'
                f'<meta property="og:url" content="{esc(url)}"><meta property="og:image" content="{esc(img)}">'
                f'<meta name="twitter:card" content="summary"><meta name="twitter:title" content="{esc(full)}">'
                f'<meta name="twitter:description" content="{esc(desc)}"><meta name="twitter:image" content="{esc(img)}">'
                f'<script type="application/ld+json">{ldj}</script>')
        page = re.sub(r"<title>.*?</title>", lambda m: head, page, count=1, flags=re.S)
        if crumbs:
            nav = " <span>›</span> ".join(f'<a href="/{esc(h)}">{esc(nm)}</a>' if h else f'<a href="/">{esc(nm)}</a>' for nm, h in crumbs)
            body_html = f'<nav class="db-crumbs" aria-label="Breadcrumb">{nav} <span>›</span> <b>{esc(title)}</b></nav>' + body_html
        blob = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        page = page.replace("<!--ba-db-->", body_html + f'<script type="application/json" id="ba-db-data">{blob}</script>', 1)
        path = os.path.join(self.site, rel + ".html")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(page)
        self.count += 1


SITE = "https://www.bradley-analytics.com"


def career_years(fr, to, active=False):
    """A career's years the way people say them: the first season's start to the last season's end (Kobe Bryant:
    1996-2016, not 1996-2015 -- each season is kept by the year it starts). Still playing: "present"."""
    try:
        fr = int(fr)
    except (TypeError, ValueError):
        return ""
    if active:
        return f"{fr}-present"
    try:
        return f"{fr}-{int(to) + 1}"
    except (TypeError, ValueError):
        return str(fr)
HEADSHOT = "https://cdn.nba.com/headshots/nba/latest/1040x760/{}.png"


def table_html(head, rows):
    return ("<table><thead><tr>" + "".join(f"<th>{esc(h)}</th>" for h in head) + "</tr></thead><tbody>"
            + "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows) + "</tbody></table>")


def build(folder, site):
    t0 = time.time()
    db = Db(folder)
    if not db.season_list:
        print("No seasons saved yet: nothing to build.")
        return
    pages = Pages(db, site)
    tots = team_season_totals(db)
    cur = db.season_list[-1]

    # ---- PER, win shares, box plus/minus, ratings, strength of schedule (scripts/advanced_stats.py)
    stints = {}
    for pid, p in db.players.items():
        for r in p.get("rs") or []:
            if r[ABBR] != "TOT" and r[TID]:
                stints.setdefault(r[SEASON], []).append((pid, r, (p.get("info") or {}).get("pos")))
    adv_lg = {s: adv2.League(s, tots, db.seasons[s]["rs"]) for s in db.season_list}
    adv_of = {s: adv_lg[s].players(stints.get(s, [])) for s in db.season_list}

    def more(s, pid, tid=None):
        v = adv_of.get(s, {}).get((pid, int(tid)) if tid else pid)
        return [v[k] for k in adv2.KEYS] if v else None
    # his career: shares and value add up; the rates are averaged by minutes
    adv_car = {}
    for pid, p in db.players.items():
        got = [(r[MIN] or 0, adv_of[s][pid]) for s, r in season_rows(p).items() if pid in adv_of.get(s, {})]
        mn = sum(m for m, _ in got)
        if got and mn:
            c = {k: round(sum(m * v[k] for m, v in got if v[k] is not None) / mn, 1) for k in adv2.KEYS}
            c.update({k: round(sum(v[k] for _, v in got), 1) for k in ("OWS", "DWS", "WS", "VORP")})
            c["WS/48"] = round(48 * c["WS"] / mn, 3)
            adv_car[pid] = dict(c, n=len(got), mp=mn)

    # ---- every player-season: per game numbers, advanced numbers, the qualified pool for percentiles and leaders
    max_g = {s: max((t["g"] for (tid, ss), t in tots.items() if ss == s), default=82) for s in db.season_list}
    pool = {s: [] for s in db.season_list}             # (pid, per-game dict, row)
    for pid, p in db.players.items():
        rows = season_rows(p)
        for s, r in rows.items():
            if s not in pool:
                continue
            pg = per_game(r)
            if pg and (r[GP] or 0) >= 0.7 * max_g[s] * (0.8 if s == cur else 1) and (pg.get("MIN") is None or pg["MIN"] >= 12):
                pool[s].append((pid, pg, r))
    if pool.get(cur) is not None and len(pool[cur]) < 40:   # early in a season: everyone with 40% of the games
        pool[cur] = [(pid, per_game(r), r) for pid, p in db.players.items() for s, r in season_rows(p).items()
                     if s == cur and (r[GP] or 0) >= 0.4 * max_g[cur]]
    PCT_STATS = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "FG%", "3P%", "FT%", "TS%", "MIN", "PPS"]
    dist = {s: {k: sorted(v[1][k] for v in pool[s] if v[1].get(k) is not None) for k in PCT_STATS + ["TOV"]} for s in pool}
    lg_avg = {s: {k: round(sum(d) / len(d), 3 if k == "PPS" else 1) for k, d in dist[s].items() if d} for s in dist}

    def pct(s, k, v):
        d = dist.get(s, {}).get(k) or []
        if v is None or len(d) < 10:
            return None
        import bisect
        p = bisect.bisect_left(d, v) + 0.5 * (bisect.bisect_right(d, v) - bisect.bisect_left(d, v))
        q = 100.0 * p / len(d)
        return round(100 - q) if k == "TOV" else round(q)

    # ---- awards by season
    awards = {}
    for pid, p in db.players.items():
        for a in p.get("awards") or []:
            s, desc, num = season_of(a[0]), a[1] or "", a[2]
            if SKIP_AWARD.search(desc):
                continue
            awards.setdefault(s, []).append((desc, num, pid, a[4] if len(a) > 4 else ""))

    # ---- career totals, all-time ranks
    CAREER_STATS = {"PTS": PTS, "REB": REB, "AST": AST, "STL": STL, "BLK": BLK, "3PM": FG3M, "GP": GP, "MIN": MIN}
    career = {}
    for pid, p in db.players.items():
        rows = season_rows(p).values()
        career[pid] = {k: sum((r[i] or 0) for r in rows) for k, i in CAREER_STATS.items()}
    ranks = {}
    for k in CAREER_STATS:
        order = sorted(career, key=lambda pid: -career[pid][k])
        for i, pid in enumerate(order[:250]):
            if career[pid][k] > 0:
                ranks.setdefault(pid, {})[k] = i + 1

    # ---- the index (the dashboard's search)
    tslug = {tid: f["slug"] for tid, f in db.franchises.items()}
    has_page = set(db.players)
    index = {"p": sorted([[p["id"], p["name"], p["slug"], p["from"], p["to"], p["active"], 1 if p["id"] in has_page else 0]
                          for p in db.index_players.values()], key=lambda r: r[1]),
             "t": [[f["tid"], f["name"], f["slug"], f["abbr"], f["seasons"][0], f["seasons"][-1]]
                   for f in sorted(db.franchises.values(), key=lambda f: f["name"])],
             "s": db.season_list, "cur": cur, "u": time.strftime("%Y-%m-%d"),
             "d": sorted({str(r[0]) for r in db.meta.get("draft") or []})}
    os.makedirs(os.path.join(site, "db"), exist_ok=True)
    with open(os.path.join(site, "db", "index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))

    # ---- similar careers: whose seasons, best to worst by win shares, look most like his
    arcs = {pid: sorted((adv_of[s][pid]["WS"] for s in season_rows(db.players[pid]) if pid in adv_of.get(s, {})), reverse=True) for pid in adv_car}
    arcs = {pid: a for pid, a in arcs.items() if len(a) >= 3 and len(a) == len(season_rows(db.players[pid]))}      # (whole careers only)
    by_ws = sorted(arcs, key=lambda q: sum(arcs[q]))
    place = {pid: i for i, pid in enumerate(by_ws)}

    def similar(pid):
        if pid not in place:
            return []
        a, i, got = arcs[pid], place[pid], []
        for q in by_ws[max(0, i - 140):i + 141]:
            if q != pid:
                b = arcs[q]
                m = max(len(a), len(b))
                d = sum(abs((a[j] if j < len(a) else 0) - (b[j] if j < len(b) else 0)) for j in range(m))
                got.append((100 * (1 - d / max(1.0, sum(map(abs, a)) + sum(map(abs, b)))), q))
        return [[q, db.players[q]["name"], db.pslug(q), round(x, 1), adv_car[q]["WS"], len(arcs[q])] for x, q in sorted(got, reverse=True)[:10]]

    # ---- players
    directory = []
    for pid, p in db.players.items():
        slug = db.pslug(pid)
        if not slug:
            continue
        out_rows = {}
        for kind in ("rs", "po"):
            rows = []
            for r in p.get(kind) or []:
                t = tots.get((int(r[TID] or 0), r[SEASON])) if kind == "rs" else None
                rows.append(list(r) + [advanced(r, t) if t else advanced(r, None)]
                            + ([more(r[SEASON], pid, None if r[ABBR] == "TOT" else r[TID])] if kind == "rs" else []))
            # a traded player's TOT row: his teams' advanced numbers, weighted by minutes
            for r in rows:
                if r[ABBR] == "TOT":
                    parts = [x for x in rows if x[SEASON] == r[SEASON] and x[ABBR] != "TOT"]
                    tot_min = sum((x[MIN] or 0) for x in parts)
                    r[22] = [round(sum((x[22][i] or 0) * (x[MIN] or 0) for x in parts) / tot_min, 1)
                             if tot_min and all(x[22][i] is not None for x in parts) else None for i in range(6)]
            out_rows[kind] = rows
        seasons = sorted({r[SEASON] for r in p.get("rs") or []})
        tn = {}
        for r in (p.get("rs") or []) + (p.get("po") or []):
            tid = int(r[TID] or 0)
            if tid and (tid, r[SEASON]) in db.team_names:
                tn[f"{tid}|{r[SEASON]}"] = [tslug.get(tid), db.team_names[(tid, r[SEASON])][0]]
        pct_by = {}
        for s, r in season_rows(p).items():
            pg = per_game(r)
            pct_by[s] = {k: pct(s, k, pg.get(k)) for k in PCT_STATS + ["TOV"]}
        aw = [[season_of(a[0]), a[1], a[2], a[3]] for a in p.get("awards") or [] if not SKIP_AWARD.search(a[1] or "")]
        data = {"kind": "player", "id": pid, "name": p["name"], "slug": slug, "from": p.get("from"), "to": p.get("to"),
                "active": p.get("active"), "info": p.get("info") or {}, "rs": out_rows["rs"], "po": out_rows["po"], "aw": aw,
                "tn": tn, "pct": pct_by, "lg": {s: lg_avg.get(s, {}) for s in seasons}, "rank": ranks.get(pid, {}),
                "career": career.get(pid, {}), "advc": [adv_car[pid][k] for k in adv2.KEYS] if pid in adv_car else None, "sim": similar(pid)}
        info = p.get("info") or {}
        bits = [b for b in [info.get("pos"), info.get("height"), f"{info.get('weight')} lb" if info.get("weight") else None,
                            career_years(p.get("from"), p.get("to"), p.get("active"))] if b]
        trs = []
        recent = [x for x in db.season_list[-2:]]
        for r in season_rows(p).values():
            pg = per_game(r)
            tl = tslug.get(int(r[TID] or 0))
            team_cell = f'<a href="/teams/{esc(tl)}/{esc(r[SEASON])}">{esc(r[ABBR])}</a>' if tl and r[ABBR] != "TOT" else esc(r[ABBR])
            season_cell = f'<a href="/players/{esc(slug)}/{esc(r[SEASON])}">{esc(r[SEASON])}</a>' if r[SEASON] in recent else esc(r[SEASON])
            trs.append([season_cell, team_cell, fmt(r[GP]), fmt(pg.get("MIN")), fmt(pg.get("PTS")), fmt(pg.get("REB")),
                        fmt(pg.get("AST")), fmt(pg.get("FG%")), fmt(pg.get("3P%")), fmt(pg.get("FT%"))])
        c = career.get(pid, {})
        gp = c.get("GP") or 0
        desc = (f"{p['name']} career stats: {div(c.get('PTS'), gp)} points, {div(c.get('REB'), gp)} rebounds and "
                f"{div(c.get('AST'), gp)} assists per game over {gp} games ({career_years(p.get('from'), p.get('to'), p.get('active'))}).") if gp else \
            f"{p['name']} stats."
        awards_html = ""
        if aw:
            awards_html = "<h2>Awards and honors</h2><ul>" + "".join(f"<li>{esc(a[0])}: {esc(a[1])}{(' (' + esc(a[2]) + ')') if a[2] else ''}</li>" for a in aw[:60]) + "</ul>"
        body = (f"<h1>{esc(p['name'])} Stats</h1><p>{esc(' | '.join(str(b) for b in bits))}</p><p>{esc(desc)}</p>"
                + "<h2>Season by season (per game)</h2>"
                + table_html(["Season", "Team", "GP", "MIN", "PTS", "REB", "AST", "FG%", "3P%", "FT%"], trs) + awards_html
                + f'<p><a href="/shot-charts/{esc(slug)}">{esc(p["name"])} shot chart</a></p>')
        img = HEADSHOT.format(pid) if (p.get("to") or 0) >= 1997 else None
        person = {"@type": "Person", "name": p["name"], "url": f"{SITE}/players/{slug}", "jobTitle": "Basketball player",
                  "description": desc}
        if info.get("height"):
            person["height"] = info["height"]
        if img:
            person["image"] = img
        pages.write(f"players/{slug}", f"{p['name']} Stats", desc, body, data, ld=person, img=img,
                    crumbs=[("Home", ""), ("Players", "players")])
        directory.append((p["name"], slug, p.get("from"), p.get("to"), p.get("active")))
        # a page for each of his last two seasons ("Kyrie Irving 2025-26 stats")
        for s, r in season_rows(p).items():
            if s not in recent:
                continue
            pg = per_game(r)
            if not pg or not (r[GP] or 0):
                continue
            yr = int(s[:4]) + 1
            tl = tslug.get(int(r[TID] or 0))
            team_txt = r[ABBR]
            if (int(r[TID] or 0), s) in db.team_names:
                team_txt = db.team_names[(int(r[TID] or 0), s)][0]
            sdesc = (f"{p['name']} {s} stats ({yr} season): {fmt(pg.get('PTS'))} points, {fmt(pg.get('REB'))} rebounds and "
                     f"{fmt(pg.get('AST'))} assists per game in {r[GP]} games for the {team_txt}, shooting "
                     f"{fmt(pg.get('FG%'))}% from the field, {fmt(pg.get('3P%'))}% from three and {fmt(pg.get('FT%'))}% at the line.")
            line = table_html(["Season", "Team", "GP", "MIN", "PTS", "REB", "AST", "STL", "BLK", "FG%", "3P%", "FT%"],
                              [[esc(s), (f'<a href="/teams/{esc(tl)}/{esc(s)}">{esc(r[ABBR])}</a>' if tl and r[ABBR] != "TOT" else esc(r[ABBR])),
                                fmt(r[GP]), fmt(pg.get("MIN")), fmt(pg.get("PTS")), fmt(pg.get("REB")), fmt(pg.get("AST")),
                                fmt(pg.get("STL")), fmt(pg.get("BLK")), fmt(pg.get("FG%")), fmt(pg.get("3P%")), fmt(pg.get("FT%"))]])
            tot = table_html(["PTS", "REB", "AST", "STL", "BLK", "3PM", "FGM-FGA", "FTM-FTA"],
                             [[fmt(r[PTS]), fmt(r[REB]), fmt(r[AST]), fmt(r[STL]), fmt(r[BLK]), fmt(r[FG3M]),
                               f"{fmt(r[FGM])}-{fmt(r[FGA])}", f"{fmt(r[FTM])}-{fmt(r[FTA])}"]])
            sbody = (f"<h1>{esc(p['name'])} {esc(s)} Stats</h1><p>{esc(sdesc)}</p><h2>Per game</h2>{line}<h2>Totals</h2>{tot}"
                     f'<p><a href="/players/{esc(slug)}">{esc(p["name"])} career stats</a></p>')
            sdata = dict(data, season=s)
            pages.write(f"players/{slug}/{s}", f"{p['name']} {s} Stats", sdesc, sbody, sdata, ld=dict(person), img=img,
                        crumbs=[("Home", ""), ("Players", "players"), (p["name"], f"players/{slug}")])

    # ---- team-seasons and franchises
    team_dir = []
    roster_of = {}
    for pid, p in db.players.items():
        for kind in ("rs",):
            for r in p.get(kind) or []:
                if r[ABBR] == "TOT" or not r[TID]:
                    continue
                roster_of.setdefault((int(r[TID]), r[SEASON]), []).append((pid, r))
    po_res, champs = {}, {}
    for s in db.season_list:
        res, champ = playoff_results(db.seasons[s])
        po_res[s], champs[s] = res, champ
        # the champion, from the record book where it's known (old seasons' playoff logs are patchy: a missing Finals game
        # used to hand the title to the wrong team, or to nobody, and broke runs like the Celtics' eight in a row)
        known = CHAMPIONS.get(int(s[:4]) + 1)
        if known:
            names = {tid: nm for (tid, ss), (nm, _ab) in db.team_names.items() if ss == s}
            tid = next((t for t, nm in names.items() if nm == known), None) or \
                next((t for t, nm in names.items() if nm.split()[-1] == known.split()[-1] and (known.split()[-1] != "Bullets" or int(s[:4]) > 1960)), None)
            if tid:
                champs[s] = tid

    standings = {}
    for s in db.season_list:
        sd = db.seasons[s]
        st_rows = []
        conf = {}
        for r in sd.get("standings") or []:
            try:
                conf[int(r[0])] = (r[3], r[4], r[5], r[6])
            except (TypeError, ValueError):
                pass
        for (tid, ss), t in tots.items():
            if ss != s:
                continue
            name, abbr = db.team_names[(tid, s)]
            c = conf.get(tid, ("", "", None, None))
            st_rows.append([tid, name, tslug.get(tid), abbr, c[0] or "", c[1] or "", t["w"], t["l"],
                            round(t["w"] / max(1, t["w"] + t["l"]), 3), None, c[2]])
        groups = {}
        for r in st_rows:
            groups.setdefault(r[4], []).append(r)
        for g in groups.values():
            g.sort(key=lambda r: (-r[8], -r[6]))
            lw, ll = g[0][6], g[0][7]
            for r in g:
                r[9] = ((lw - r[6]) + (r[7] - ll)) / 2
        standings[s] = sorted(st_rows, key=lambda r: (r[4], -r[8], -r[6]))

    def team_stat_line(t, side="tm"):
        v, g = t[side], max(1, t["g"])
        has = t["has"]
        pg = lambda i: round(v[i] / g, 1) if has[i] else None  # noqa: E731
        pc = lambda a, b: round(100 * v[a] / v[b], 1) if has[a] and has[b] and v[b] else None  # noqa: E731
        p_ = poss(t, side)
        return {"PTS": pg(L_PTS), "REB": pg(L_REB), "OREB": pg(L_OREB), "DREB": pg(L_DREB), "AST": pg(L_AST),
                "STL": pg(L_STL), "BLK": pg(L_BLK), "TOV": pg(L_TOV), "PF": pg(L_PF), "FGM": pg(L_FGM), "FGA": pg(L_FGA),
                "FG%": pc(L_FGM, L_FGA), "3PM": pg(L_FG3M), "3PA": pg(L_FG3A), "3P%": pc(L_FG3M, L_FG3A), "FTM": pg(L_FTM),
                "FTA": pg(L_FTA), "FT%": pc(L_FTM, L_FTA),
                "PACE": round(p_ / g, 1) if p_ else None, "ORTG": round(100 * v[L_PTS] / p_, 1) if p_ else None,
                "PPS": round(v[L_PTS] / v[L_FGA], 3) if has[L_FGA] and v[L_FGA] else None}

    team_lines = {}
    for (tid, s), t in tots.items():
        me, op = team_stat_line(t), team_stat_line(t, "op")
        if me.get("ORTG") and op.get("ORTG"):
            me["DRTG"], me["NET"] = op["ORTG"], round(me["ORTG"] - op["ORTG"], 1)
        team_lines[(tid, s)] = (me, op)
    LOWER = {"TOV", "PF", "DRTG"}
    for s in db.season_list:
        keys = [k for k in team_lines if k[1] == s]
        stats = set().union(*[team_lines[k][0].keys() for k in keys]) if keys else set()
        for stat in stats:
            vals = sorted([team_lines[k][0].get(stat) for k in keys if team_lines[k][0].get(stat) is not None],
                          reverse=stat not in LOWER)
            for k in keys:
                v = team_lines[k][0].get(stat)
                if v is not None:
                    team_lines[k][0].setdefault("_rank", {})[stat] = vals.index(v) + 1

    for tid, fr in db.franchises.items():
        fslug = fr["slug"]
        rows_fr = []
        for i, s in enumerate(fr["seasons"]):
            t = tots[(tid, s)]
            name, abbr = db.team_names[(tid, s)]
            me, op = team_lines[(tid, s)]
            seed = next((r[10] for r in standings[s] if r[0] == tid), None)
            rows_fr.append([s, name, abbr, t["w"], t["l"], po_res[s].get(tid) or ("Missed playoffs" if db.seasons[s].get("po") else ""),
                            me.get("PTS"), op.get("PTS"), me.get("NET"), seed, 1 if champs[s] == tid else 0])
            # one team-season
            ros = []
            for pid, r in sorted(roster_of.get((tid, s), []), key=lambda x: -((x[1][PTS] or 0))):
                ros.append([pid, db.players[pid]["name"], db.pslug(pid), r[AGE], r[GP], r[GS], r[MIN], r[FGM], r[FGA], r[FG3M],
                            r[FG3A], r[FTM], r[FTA], r[OREB], r[DREB], r[REB], r[AST], r[STL], r[BLK], r[TOV], r[PF], r[PTS],
                            advanced(r, t), more(s, pid, tid)])
            games = []
            for kind, rows in (("R", db.seasons[s]["rs"]), ("P", db.seasons[s].get("po") or [])):
                by_game = {}
                for r in rows:
                    by_game.setdefault(r[L_GID], []).append(r)
                for r in rows:
                    if int(r[L_TID]) != tid:
                        continue
                    opp = next((o for o in by_game[r[L_GID]] if o[L_TID] != r[L_TID]), None)
                    otid = int(opp[L_TID]) if opp else None
                    games.append([r[L_DATE], r[L_GID], otid, tslug.get(otid), opp[L_ABBR] if opp else "", 0 if "@" in (r[L_MATCH] or "") else 1,
                                  r[L_WL], r[L_PTS], opp[L_PTS] if opp else None, kind])
            st_row = next((r for r in standings[s] if r[0] == tid), None)
            data = {"kind": "team-season", "tid": tid, "slug": fslug, "season": s, "name": name, "abbr": abbr,
                    "w": t["w"], "l": t["l"], "conf": st_row[4] if st_row else "", "div": st_row[5] if st_row else "",
                    "seed": st_row[10] if st_row else None, "gb": st_row[9] if st_row else None,
                    "po": po_res[s].get(tid), "champ": champs[s] == tid, "roster": ros, "games": games,
                    "tm": {k: v for k, v in me.items() if k != "_rank"}, "rank": me.get("_rank", {}), "op": op,
                    "n": len([k for k in team_lines if k[1] == s]), "lg": lg_avg.get(s, {}),
                    "prev": fr["seasons"][i - 1] if i > 0 else None, "next": fr["seasons"][i + 1] if i + 1 < len(fr["seasons"]) else None,
                    "franchise": fr["name"], "x": adv_lg[s].team(tid)}
            trs = [[f'<a href="/players/{esc(x[2])}">{esc(x[1])}</a>', fmt(x[4]), fmt(div(x[21], x[4])), fmt(div(x[15], x[4])),
                    fmt(div(x[16], x[4]))] for x in ros]
            desc = f"{s} {name} roster, schedule and stats: {t['w']}-{t['l']}" + (f", {po_res[s][tid]}" if po_res[s].get(tid) else "") + "."
            body = (f"<h1>{esc(s)} {esc(name)}</h1><p>{esc(desc)}</p>"
                    + table_html(["Player", "GP", "PTS", "REB", "AST"], trs))
            pages.write(f"teams/{fslug}/{s}", f"{name} {s} Stats, Roster and Schedule", desc, body, data,
                        ld={"@type": "SportsTeam", "name": name, "sport": "Basketball", "url": f"{SITE}/teams/{fslug}"},
                        crumbs=[("Home", ""), ("Teams", "teams"), (fr["name"], f"teams/{fslug}")])
        # the franchise
        tot_w = sum(r[3] for r in rows_fr)
        tot_l = sum(r[4] for r in rows_fr)
        leaders = {}
        fr_career = {}
        for (t2, s), lst in roster_of.items():
            if t2 != tid:
                continue
            for pid, r in lst:
                c = fr_career.setdefault(pid, {"PTS": 0, "REB": 0, "AST": 0, "GP": 0, "STL": 0, "BLK": 0, "3PM": 0})
                for k, i in (("PTS", PTS), ("REB", REB), ("AST", AST), ("GP", GP), ("STL", STL), ("BLK", BLK), ("3PM", FG3M)):
                    c[k] += r[i] or 0
        for k in ("PTS", "REB", "AST", "GP", "STL", "BLK", "3PM"):
            leaders[k] = [[pid, db.players[pid]["name"], db.pslug(pid), v[k]]
                          for pid, v in sorted(fr_career.items(), key=lambda kv: -kv[1][k])[:10] if v[k]]
        data = {"kind": "team", "tid": tid, "slug": fslug, "name": fr["name"], "abbr": fr["abbr"], "seasons": rows_fr,
                "w": tot_w, "l": tot_l, "titles": sum(r[10] for r in rows_fr), "leaders": leaders}
        desc = (f"{fr['name']} history: every season since {fr['seasons'][0]}, {tot_w}-{tot_l} all-time, "
                f"{data['titles']} championship{'s' if data['titles'] != 1 else ''}.")
        trs = [[f'<a href="/teams/{esc(fslug)}/{esc(r[0])}">{esc(r[0])}</a>', esc(r[1]), f"{r[3]}-{r[4]}", esc(r[5])] for r in rows_fr]
        body = f"<h1>{esc(fr['name'])}</h1><p>{esc(desc)}</p>" + table_html(["Season", "Team", "W-L", "Playoffs"], trs)
        pages.write(f"teams/{fslug}", f"{fr['name']} Stats, Seasons and History", desc, body, data,
                    ld={"@type": "SportsTeam", "name": fr["name"], "sport": "Basketball", "url": f"{SITE}/teams/{fslug}"},
                    crumbs=[("Home", ""), ("Teams", "teams")])
        team_dir.append((fr["name"], fslug, fr["seasons"][0], fr["seasons"][-1]))

    # ---- the league, season by season: what an average team's game looked like
    league_hist = []
    for s in db.season_list:
        v, hs, g = [0.0] * 24, [True] * 24, 0
        for (tid, ss), t in tots.items():
            if ss == s:
                g += t["g"]
                for i in range(7, 23):
                    v[i] += t["tm"][i]
                    hs[i] = hs[i] and t["has"][i]
        pg = lambda i: round(v[i] / g, 1) if hs[i] and g else None  # noqa: E731
        pc = lambda a, b: round(100 * v[a] / v[b], 1) if hs[a] and hs[b] and v[b] else None  # noqa: E731
        L = adv_lg[s]
        league_hist.append([s, pg(L_PTS), pg(L_FGA), pc(L_FGM, L_FGA), pg(L_FG3A) if s >= "1979-80" else None, pc(L_FG3M, L_FG3A) if s >= "1979-80" else None,
                            pg(L_FTA), pc(L_FTM, L_FTA), pg(L_REB), pg(L_AST), pg(L_STL), pg(L_BLK), pg(L_TOV),
                            round(L.pace, 1) if L.ok else None, round(100 * L.ppp, 1) if L.ok else None])

    # ---- seasons
    LEAD = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "FG%", "3P%", "FT%", "TS%", "PPS", "MIN"]
    for i, s in enumerate(db.season_list):
        tg = max_g[s]
        leaders = {}
        for k in LEAD:
            cand = []
            for pid, pg, r in pool[s]:
                v = pg.get(k)
                if v is None:
                    continue
                if k in ("FG%", "PPS") and (r[FGM] or 0) < 300 * tg / 82:
                    continue
                if k == "3P%" and (r[FG3M] or 0) < 82 * tg / 82:
                    continue
                if k == "FT%" and (r[FTM] or 0) < 125 * tg / 82:
                    continue
                cand.append([pid, db.players[pid]["name"], db.pslug(pid), r[ABBR], v])
            leaders[k] = sorted(cand, key=lambda x: -x[4])[:10]
        for k in ("PER", "WS", "WS/48", "BPM", "VORP", "ORTG", "DRTG"):
            cand = [[pid, db.players[pid]["name"], db.pslug(pid), r[ABBR], adv_of[s][pid][k]] for pid, pg, r in pool[s]
                    if pid in adv_of[s] and adv_of[s][pid][k] is not None and (r[MIN] or 0) >= 1500 * tg / 82]
            leaders[k] = sorted(cand, key=lambda x: x[4] if k == "DRTG" else -x[4])[:10]
        aw = []
        for desc, num, pid, team in sorted(awards.get(s, []), key=lambda a: (a[0], str(a[1] or ""))):
            if desc in MAJOR_AWARDS or desc in TEAM_AWARDS or desc in ("NBA All-Star", "NBA Champion"):
                aw.append([desc, num, pid, db.players[pid]["name"], db.pslug(pid), team])
        teams = []
        for (tid, ss), (me, op) in team_lines.items():
            if ss == s:
                name, abbr = db.team_names[(tid, s)]
                t = tots[(tid, s)]
                teams.append([tid, name, tslug.get(tid), abbr, t["w"], t["l"], dict({k: v for k, v in me.items() if k != "_rank"}, **{k: v for k, v in adv_lg[s].team(tid).items() if k in ("MOV", "SOS", "SRS", "PW", "PL")}), op])
        ch = champs[s]
        data = {"kind": "season", "season": s, "standings": standings[s], "teams": sorted(teams, key=lambda x: x[1]),
                "leaders": leaders, "awards": aw, "lg": lg_avg.get(s, {}), "hist": league_hist, "dist": dist.get(s, {}),
                "champ": [ch, db.team_names[(ch, s)][0], tslug.get(ch)] if ch and (ch, s) in db.team_names else None,
                "po": {str(k): v for k, v in po_res[s].items()},
                "prev": db.season_list[i - 1] if i > 0 else None, "next": db.season_list[i + 1] if i + 1 < len(db.season_list) else None}
        mvp = next((a for a in aw if a[0] == "NBA Most Valuable Player"), None)
        desc = (f"{s} NBA season: standings, team stats, league leaders and awards"
                + (f". Champion: {data['champ'][1]}" if data["champ"] else "") + (f". MVP: {mvp[3]}" if mvp else "") + ".")
        trs = [[f'<a href="/teams/{esc(r[2])}/{esc(s)}">{esc(r[1])}</a>', f"{r[6]}-{r[7]}", esc(r[4])] for r in standings[s]]
        body = f"<h1>{esc(s)} NBA Season</h1><p>{esc(desc)}</p>" + table_html(["Team", "W-L", "Conference"], trs)
        pages.write(f"seasons/{s}", f"{s} NBA Season Stats, Standings, Leaders and Awards", desc, body, data,
                    crumbs=[("Home", ""), ("Seasons", "seasons")])

    # ---- drafts
    by_year = {}
    for r in db.meta.get("draft") or []:
        by_year.setdefault(str(r[0]), []).append(r)
    years = sorted(by_year)
    for i, y in enumerate(years):
        picks = []
        for r in sorted(by_year[y], key=lambda r: (r[3] or 0)):
            pid = int(r[4] or 0)
            pc = career.get(pid, {})
            gp = pc.get("GP") or 0
            picks.append([r[1], r[2], r[3], pid, r[5], db.pslug(pid) if pid in db.players else None, r[6],
                          f"{r[7] or ''} {r[8] or ''}".strip(), tslug.get(int(r[6] or 0)), r[10] or "",
                          gp, div(pc.get("PTS"), gp), div(pc.get("REB"), gp), div(pc.get("AST"), gp)])
        data = {"kind": "draft", "year": y, "picks": picks, "prev": years[i - 1] if i > 0 else None,
                "next": years[i + 1] if i + 1 < len(years) else None, "years": years}
        desc = f"The {y} NBA Draft: every pick" + (f", led by {picks[0][4]}" if picks else "") + ", and how their careers went."
        trs = [[fmt(p[2]), (f'<a href="/players/{esc(p[5])}">{esc(p[4])}</a>' if p[5] else esc(p[4])), esc(p[7]), esc(p[9])] for p in picks]
        body = f"<h1>{esc(y)} NBA Draft</h1><p>{esc(desc)}</p>" + table_html(["Pick", "Player", "Team", "From"], trs)
        pages.write(f"draft/{y}", f"{y} NBA Draft", desc, body, data, crumbs=[("Home", ""), ("Drafts", "draft")])

    # ---- all-time leaders
    lead = {"career": {}, "career_pg": {}, "season": {}, "active": {}}
    for k in CAREER_STATS:
        lead["career"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), career[pid][k], db.players[pid].get("from"),
                              db.players[pid].get("to"), db.players[pid].get("active")] for pid in sorted(career, key=lambda x: -career[x][k])[:100] if career[pid][k]]
        lead["active"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), career[pid][k]]
                             for pid in sorted([x for x in career if db.players[x].get("active")], key=lambda x: -career[x][k])[:25]
                             if career[pid][k]]
    fga_car = {pid: sum((r[FGA] or 0) for r in season_rows(db.players[pid]).values()) for pid in career}
    lead["career_pg"]["PPS"] = [[pid, db.players[pid]["name"], db.pslug(pid), round(career[pid]["PTS"] / fga_car[pid], 3)]
                                for pid in sorted([p_ for p_ in career if fga_car[p_] >= 4000], key=lambda p_: -career[p_]["PTS"] / fga_car[p_])[:100]]
    for k in ("PTS", "REB", "AST", "STL", "BLK", "3PM"):
        cand = [(pid, career[pid][k] / career[pid]["GP"]) for pid in career if career[pid]["GP"] >= 400]
        lead["career_pg"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), round(v, 1)] for pid, v in sorted(cand, key=lambda x: -x[1])[:100]]
    for k in LEAD:
        cand = []
        for s in db.season_list:
            for pid, pg, r in pool[s]:
                if pg.get(k) is not None and (k not in ("FG%", "3P%", "FT%", "TS%", "PPS") or (r[FGA] or 0) >= 400):
                    if k == "3P%" and (r[FG3M] or 0) < 82:
                        continue
                    if k == "FT%" and (r[FTM] or 0) < 125:
                        continue
                    cand.append([pid, db.players[pid]["name"], db.pslug(pid), s, pg[k], r[ABBR]])
        lead["season"][k] = sorted(cand, key=lambda x: -x[4])[:100]
    for k in ("WS", "VORP"):
        lead["career"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), adv_car[pid][k], db.players[pid].get("from"), db.players[pid].get("to"),
                              db.players[pid].get("active")] for pid in sorted(adv_car, key=lambda x: -adv_car[x][k])[:100]]
        lead["active"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), adv_car[pid][k]]
                             for pid in sorted([x for x in adv_car if db.players[x].get("active")], key=lambda x: -adv_car[x][k])[:25]]
    for k in ("PER", "BPM", "WS/48"):
        lead["career_pg"][k] = [[pid, db.players[pid]["name"], db.pslug(pid), adv_car[pid][k]]
                                for pid in sorted([x for x in adv_car if adv_car[x]["mp"] >= 15000], key=lambda x: -adv_car[x][k])[:100]]
    for k in ("PER", "WS", "WS/48", "BPM", "VORP"):
        cand = [[pid, db.players[pid]["name"], db.pslug(pid), s, adv_of[s][pid][k], r[ABBR]] for s in db.season_list for pid, pg, r in pool[s]
                if pid in adv_of[s] and (r[MIN] or 0) >= 1500 * max_g[s] / 82 and s != cur]
        lead["season"][k] = sorted(cand, key=lambda x: -x[4])[:100]
    lead["kind"] = "leaders"
    trs = [[str(i + 1), f'<a href="/players/{esc(r[2])}">{esc(r[1])}</a>', fmt(r[3])] for i, r in enumerate(lead["career"]["PTS"][:50])]
    pages.write("leaders", "NBA All-Time Leaders", "The NBA's all-time leaders: career totals, career averages and the "
                "best single seasons in points, rebounds, assists, steals, blocks and threes.",
                "<h1>NBA All-Time Leaders</h1>" + table_html(["#", "Player", "Points"], trs), lead)

    # ---- the directories: every player A to Z, every franchise, every season, every draft (links a search engine
    # follows to reach each page -- and a reader browsing)
    groups = {}
    for nm, sl, fr_, to_, act_ in sorted(directory, key=lambda x: (x[0].split()[-1] if x[0].split() else x[0]).lower()):
        last = (nm.split()[-1] if nm.split() else nm)[:1].upper()
        groups.setdefault(last if last.isalpha() else "#", []).append(f'<li><a href="/players/{esc(sl)}">{esc(nm)}</a> <small>{esc(career_years(fr_, to_, act_))}</small></li>')
    letters = sorted(groups)
    body = ("<h1>NBA Players A to Z</h1><p>Every NBA player's stats, career and season by season: "
            f"{len(directory)} players from {db.season_list[0]} to {db.season_list[-1]}.</p>"
            + '<p class="db-az">' + " ".join(f'<a href="#az-{esc(L)}">{esc(L)}</a>' for L in letters) + "</p>"
            + "".join(f'<h2 id="az-{esc(L)}">{esc(L)}</h2><ul class="db-cols">' + "".join(groups[L]) + "</ul>" for L in letters))
    pages.write("players", "NBA Player Stats A to Z", f"Stats for every NBA player ({len(directory)}), from {db.season_list[0]} to today.",
                body, {"kind": "directory", "of": "players"}, crumbs=[("Home", "")])
    body = ("<h1>NBA Teams</h1><p>Every NBA franchise's stats, every season, roster and schedule.</p><ul class=\"db-cols\">"
            + "".join(f'<li><a href="/teams/{esc(sl)}">{esc(nm)}</a> <small>{esc(a)} to {esc(b)}</small></li>' for nm, sl, a, b in sorted(team_dir))
            + "</ul>")
    pages.write("teams", "NBA Team Stats", "Stats for every NBA franchise: every season, roster and schedule.", body,
                {"kind": "directory", "of": "teams"}, crumbs=[("Home", "")])
    body = ("<h1>NBA Seasons</h1><ul class=\"db-cols\">" + "".join(f'<li><a href="/seasons/{esc(x)}">{esc(x)} NBA season</a></li>' for x in reversed(db.season_list)) + "</ul>")
    pages.write("seasons", "NBA Seasons: Standings, Leaders and Awards", "Every NBA season's standings, team stats, leaders and awards.", body,
                {"kind": "directory", "of": "seasons"}, crumbs=[("Home", "")])
    body = ("<h1>NBA Drafts</h1><ul class=\"db-cols\">" + "".join(f'<li><a href="/draft/{esc(x)}">{esc(x)} NBA Draft</a></li>' for x in reversed(years)) + "</ul>")
    pages.write("draft", "NBA Drafts", "Every NBA draft: every pick and how their careers went.", body,
                {"kind": "directory", "of": "draft"}, crumbs=[("Home", "")])

    # ---- the list of pages for search engines
    with open(os.path.join(site, "db", "sitemap.txt"), "w", encoding="utf-8") as f:
        for main in ("", "database", "games", "todays-play", "fantasy-draft", "guess-the-player", "nba-krillion", "gm-challenge", "guess-the-analytics",
                     "betting-props", "portfolio", "consulting", "overview", "author", "players", "teams", "seasons", "draft"):      # the website's own pages
            if main == "" or os.path.exists(os.path.join(site, main + ".html")):
                f.write(f"https://www.bradley-analytics.com/{main}\n")
        for root, _dirs, files in os.walk(site):
            rel = os.path.relpath(root, site)
            if rel.split(os.sep)[0] not in ("players", "teams", "seasons", "draft") and not (rel == "." and "leaders.html" in files):
                continue
            for fn in files:
                if fn.endswith(".html") and (rel != "." or fn == "leaders.html"):
                    path = (fn if rel == "." else f"{rel}/{fn}")[:-5]
                    f.write(f"https://www.bradley-analytics.com/{path.replace(os.sep, '/')}\n")
    # the same list as XML (what Google Search Console and Bing ask for): sitemap.xml, split into parts of 40,000
    with open(os.path.join(site, "db", "sitemap.txt"), encoding="utf-8") as f:
        urls = list(dict.fromkeys(u.strip() for u in f if u.strip()))
    today = time.strftime("%Y-%m-%d")
    parts = [urls[i:i + 40000] for i in range(0, len(urls), 40000)] or [[]]
    for k, part in enumerate(parts):
        with open(os.path.join(site, "db", f"sitemap-{k + 1}.xml"), "w", encoding="utf-8") as f:
            f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
            for u in part:
                pri = "1.0" if u.rstrip("/") == SITE else "0.8" if re.search(r"/(players|teams)/[^/]+$", u) else "0.6"
                f.write(f"<url><loc>{html.escape(u)}</loc><lastmod>{today}</lastmod><priority>{pri}</priority></url>\n")
            f.write("</urlset>\n")
    with open(os.path.join(site, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for k in range(len(parts)):
            f.write(f"<sitemap><loc>{SITE}/db/sitemap-{k + 1}.xml</loc><lastmod>{today}</lastmod></sitemap>\n")
        f.write("</sitemapindex>\n")
    # ---- every player and the position the site shows him at, as a spreadsheet anyone can download
    # (/data/player-positions.csv): fill in "Your position" and save it into the project as data/player_positions.csv
    try:
        import csv as _csv
        pos_path = os.path.join(site, "data", "positions.json")
        postab = load(pos_path, {}) or {}
        def nk(nm):
            t = unicodedata.normalize("NFKD", str(nm or ""))
            t = "".join(c for c in t if not unicodedata.combining(c)).lower().replace("-", " ")
            t = re.sub(r"[^a-z ]", "", t).strip()
            t = re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", t)
            return re.sub(r"\s+", " ", t)
        os.makedirs(os.path.join(site, "data"), exist_ok=True)
        with open(os.path.join(site, "data", "player-positions.csv"), "w", newline="", encoding="utf-8-sig") as f:
            w = _csv.writer(f)
            w.writerow(["Player", "Seasons", "Site position", "Your position"])
            for pid, p in sorted(db.players.items(), key=lambda kv: (kv[1]["name"].split()[-1].lower() if kv[1]["name"].split() else "", kv[1]["name"].lower())):
                v = postab.get(nk(p["name"]))
                if isinstance(v, dict):
                    v = "; ".join(f"{yr} on: {x}" for yr, x in sorted(v.items()))
                fr_, to_ = p.get("from"), p.get("to")
                w.writerow([p["name"], f"{fr_}-{str(int(fr_) + 1)[2:]} to {to_}-{str(int(to_) + 1)[2:]}" if fr_ and to_ else "",
                            v or (p.get("info") or {}).get("pos") or "", ""])
    except Exception as e:  # noqa: BLE001 -- (a list for downloading: never worth failing the build over)
        print("player-positions.csv:", e)
    guess_player_data(db, site, po_res, champs, standings, tslug)
    krillion_data(db, site)
    fantasy_seasons(db, site)
    player_scores.write(db, adv_of, tots, awards, season_rows, site)      # (the 82-0 draft's Scores)
    print(f"{pages.count} Database pages written in {time.time() - t0:.0f}s "
          f"({len(db.players)} players, {len(db.franchises)} teams, {len(db.season_list)} seasons).")


# ------------------------------------------------------------------------------------------------ Guess the Player
# data/guess-player.json: the player-seasons the game is played with (1979-80 on: everyone who scored 8 a game, or was an
# All-Star) -- each with his team, its conference, his position, age, games, points, rebounds and assists a game, whether
# he was an All-Star that season, and how far his team went in the playoffs (0 missed ... 4 lost the Finals, 5 won it).
# "t": 1 marks the ones good enough to be the answer (an All-Star, or 16+ points a game over 50+ games).
_ROUND_DEPTH = {"First Round": 1, "Quarterfinals": 2, "Conf. Semifinals": 2, "Semifinals": 3, "Conf. Finals": 3, "Finals": 4}


def _depth(text, won):
    """How far a team went: 0 missed the playoffs, 1 out in the first round, 2 the second, 3 the conference finals,
    4 lost the Finals, 5 champion (from its playoff line, "Lost Conf. Finals 2-4 vs BOS")."""
    if won:
        return 5
    m = re.match(r"(Won|Lost) (.+?) \d", str(text or ""))
    if not m:
        return 0
    d = _ROUND_DEPTH.get(m.group(2), 1)
    return min(5, d + 1) if m.group(1) == "Won" else d


# data/krillion.json: NBA Krillion (docs/assets/nba-krillion.js) -- every player, small: what the daily questions ask
# about (teams, rings, awards, draft, school, country, height, career totals) and how well known he is (the less known,
# the more a right answer is worth).
#   players: [id, name, from, to, [franchise ids], rings, all-stars, mvps, [award codes], draft pick (0: undrafted /
#             unknown), school, country, height (inches), career points, career games, seasons, position, popularity,
#             [[franchise id, first season's year, last season's year] for each team]]
#   teams: {franchise id: [name, abbr, 1 if it plays today]}
AWARD_CODES = {"NBA Most Valuable Player": "mvp", "NBA Finals Most Valuable Player": "fmvp", "NBA Rookie of the Year": "roy",
               "NBA Defensive Player of the Year": "dpoy", "NBA Sixth Man of the Year": "6moy", "NBA Most Improved Player": "mip",
               "Olympic Gold Medal": "gold", "All-NBA": "allnba", "All-Defensive Team": "alldef", "NBA Clutch Player of the Year": "clutch"}


def krillion_data(db, site):
    try:
        out, teams = [], {}
        latest = db.season_list[-1] if db.season_list else ""
        for tid, f in db.franchises.items():
            teams[str(tid)] = [f["name"], f["abbr"], 1 if f["seasons"] and f["seasons"][-1] == latest else 0]
        for pid, p in db.players.items():
            rs = p.get("rs") or []
            if not rs:
                continue
            tids, span = [], {}
            for r in rs:
                t = r[TID]
                if t and str(int(t)) in teams:
                    t, y = int(t), int(str(r[SEASON])[:4])
                    if t not in tids:
                        tids.append(t)
                    a, b = span.get(t, (y, y))
                    span[t] = (min(a, y), max(b, y))
            aw = p.get("awards") or []
            rings = sum(1 for a in aw if a[1] == "NBA Champion")
            stars = sum(1 for a in aw if a[1] == "NBA All-Star")
            mvps = sum(1 for a in aw if a[1] == "NBA Most Valuable Player")
            codes = sorted({AWARD_CODES[a[1]] for a in aw if a[1] in AWARD_CODES})
            info = p.get("info") or {}
            try:
                pick = int(info.get("draft_pick") or 0) if str(info.get("draft_round") or "") == "1" else 0
            except ValueError:
                pick = 0
            try:
                ft, inch = str(info.get("height") or "").split("-")
                ht = int(ft) * 12 + int(inch)
            except ValueError:
                ht = 0
            pts = int(sum(n(r[PTS]) or 0 for r in rs))
            gp = int(sum(n(r[GP]) or 0 for r in rs))
            seasons = len({r[SEASON] for r in rs})
            # how well known: All-Star picks and MVPs most, then rings, points, years in the league, a recent career
            pop = stars * 6 + mvps * 20 + rings * 2 + pts / 1500 + seasons * 0.8 + (len([a for a in aw if a[1] == "All-NBA"]) * 3)
            if (p.get("to") or 0) >= 2015:
                pop *= 1.35
            out.append([int(pid), p.get("name"), p.get("from"), p.get("to"), tids, rings, stars, mvps, codes, pick,
                        (info.get("school") or "")[:40], (info.get("country") or "")[:24], ht, pts, gp, seasons, (info.get("pos") or "")[:8], round(pop, 2),
                        [[t, span[t][0], span[t][1]] for t in tids]])
        os.makedirs(os.path.join(site, "data"), exist_ok=True)
        with open(os.path.join(site, "data", "krillion.json"), "w", encoding="utf-8") as f:
            json.dump({"players": out, "teams": teams}, f, ensure_ascii=False, separators=(",", ":"))
        print("krillion.json:", len(out), "players")
    except Exception as e:  # noqa: BLE001
        print("krillion.json:", e)


def guess_player_data(db, site, po_res, champs, standings, tslug):
    try:
        postab = load(os.path.join(site, "data", "positions.json"), {}) or {}

        def nk(nm):
            t = unicodedata.normalize("NFKD", str(nm or ""))
            t = "".join(c for c in t if not unicodedata.combining(c)).lower().replace("-", " ")
            t = re.sub(r"[^a-z ]", "", t).strip()
            t = re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", t)
            return re.sub(r"\s+", " ", t)
        conf = {}
        for s, rows in standings.items():
            for r in rows:
                conf[(r[0], s)] = (r[4] or "")[:4]
        teams = {}
        rows_out = []
        for pid, p in db.players.items():
            allstar = {season_of(a[0]) for a in p.get("awards") or [] if a[1] == "NBA All-Star"}
            info = p.get("info") or {}
            pv = postab.get(nk(p["name"]))
            by = season_rows(p)
            for s, r in by.items():
                if int(s[:4]) < 1979 or s not in po_res:
                    continue
                pg = per_game(r)
                gp = r[GP] or 0
                if not pg or gp < 15:
                    continue
                pts = pg.get("PTS") or 0
                star = s in allstar
                if pts < 8 and not star:
                    continue
                # his team that season: the one he finished with (a traded player's last stop)
                tid = int(r[TID] or 0)
                if r[ABBR] == "TOT":
                    parts = [x for x in (p.get("rs") or []) if x[SEASON] == s and x[ABBR] != "TOT"]
                    if parts:
                        tid = int(parts[-1][TID] or 0)
                if (tid, s) not in db.team_names:
                    continue
                tname, tabbr = db.team_names[(tid, s)]
                teams.setdefault(tabbr, tname)
                pos = pv
                if isinstance(pos, dict):
                    yr = int(s[:4]) + 1
                    keys = sorted(int(k) for k in pos if str(k).isdigit())
                    k = max([x for x in keys if x <= yr] or keys[:1] or [0])
                    pos = pos.get(str(k)) or next(iter(pos.values()), "")
                if not pos:
                    pos = {"Guard": "G", "Forward": "F", "Center": "C", "Guard-Forward": "G/F", "Forward-Guard": "F/G",
                           "Forward-Center": "F/C", "Center-Forward": "C/F"}.get(info.get("pos") or "", "")
                depth = _depth(po_res.get(s, {}).get(tid), champs.get(s) == tid)
                target = 1 if (star or (pts >= 16 and gp >= 50)) else 0
                rows_out.append([p["name"], s, tabbr, conf.get((tid, s), ""), pos or "", r[AGE] or 0, gp,
                                 round(pts, 1), round(pg.get("REB") or 0, 1), round(pg.get("AST") or 0, 1),
                                 1 if star else 0, depth, pid, tslug.get(tid) or "", target])
        # each of those players' whole career, for the game: his first season's start year, his last season's end year,
        # every team he played for in order (traded mid-season: both), and the one he played the most seasons for
        careers = {}
        for pid in {r[12] for r in rows_out}:
            p = db.players.get(pid)
            if not p:
                continue
            seq, seasons_at = [], {}
            for x in sorted((x for x in (p.get("rs") or []) if x[ABBR] != "TOT"), key=lambda x: x[SEASON]):
                key = (int(x[TID] or 0), x[SEASON])
                if key not in db.team_names:
                    continue
                ab = db.team_names[key][1]
                teams.setdefault(ab, db.team_names[key][0])
                if ab not in seq:
                    seq.append(ab)
                seasons_at.setdefault(ab, set()).add(x[SEASON])
            allseasons = sorted(season_rows(p).keys())
            if not seq or not allseasons:
                continue
            main = max(seq, key=lambda a: (len(seasons_at[a]), -seq.index(a)))
            careers[pid] = [int(allseasons[0][:4]), int(allseasons[-1][:4]) + 1, seq, main]
        out = {"fields": ["name", "season", "team", "conf", "pos", "age", "gp", "pts", "reb", "ast", "allstar", "playoffs", "pid", "tslug", "target"],
               "teams": teams, "rows": rows_out, "careers": careers, "built": time.strftime("%Y-%m-%d")}
        os.makedirs(os.path.join(site, "data"), exist_ok=True)
        with open(os.path.join(site, "data", "guess-player.json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        print(f"Guess the Player: {len(rows_out)} player-seasons ({sum(r[-1] for r in rows_out)} possible answers).")
    except Exception as e:  # noqa: BLE001 -- (one game's data: never worth failing the build over)
        print("guess-player.json:", e)


# ------------------------------------------------------------------------------------------------ the 82-0 draft's old seasons
# The 82-0 Fantasy Draft reads one file per season (data/seasons/<year>.json, the year the season ended). ESPN's copy
# (scripts/fetch_fantasy_seasons.py) starts in 1996-97; the seasons before that, back to 1959-60, are made here from the
# Database's own numbers: every player's per-game line with each team he played for that season. A team's code is its
# franchise's code today (the St. Louis Hawks are ATL), with the name it had then.
ESPN_CODE = {1610612737: "ATL", 1610612738: "BOS", 1610612751: "BKN", 1610612766: "CHA", 1610612741: "CHI", 1610612739: "CLE",
             1610612742: "DAL", 1610612743: "DEN", 1610612765: "DET", 1610612744: "GS", 1610612745: "HOU", 1610612754: "IND",
             1610612746: "LAC", 1610612747: "LAL", 1610612763: "MEM", 1610612748: "MIA", 1610612749: "MIL", 1610612750: "MIN",
             1610612740: "NO", 1610612752: "NY", 1610612760: "OKC", 1610612753: "ORL", 1610612755: "PHI", 1610612756: "PHX",
             1610612757: "POR", 1610612758: "SAC", 1610612759: "SA", 1610612761: "TOR", 1610612762: "UTAH", 1610612764: "WSH"}
FANTASY_FIRST, FANTASY_ESPN = 1960, 1997


def _fantasy_pos(pos, height, ast=0.0, reb=0.0, blk=0.0):
    """The NBA's Guard / Forward / Center listing, his height and that season's box score -> the spots he could play,
    main one first ("SF/PF"). (docs/data/positions.json, checked by hand, wins over this for the players in it.)"""
    raw = str(pos or "")
    parts = [x.strip() for x in raw.split("-") if x.strip()]
    m = re.match(r"^(\d+)-(\d+)$", str(height or ""))
    inches = int(m.group(1)) * 12 + int(m.group(2)) if m else None
    key = frozenset(parts)
    if key == {"Guard"}:
        if inches is None:
            return "PG/SG" if ast >= 5 else "SG/PG"
        if inches <= 74:
            return "PG" if ast >= 6 else "PG/SG"
        if inches <= 76:
            return "PG/SG" if ast >= 5 else "SG/PG"
        return "SG/PG/SF" if ast >= 6 else "SG/SF"
    if key == {"Forward"}:
        if inches is None:
            return "PF/SF" if reb >= 8 or blk >= 1.2 else "SF/PF"
        if inches <= 78:
            return "SF/SG"
        if inches <= 79:
            return "SF/PF"
        if inches <= 81:
            return "PF/SF" if reb >= 8 or blk >= 1.2 else "SF/PF"
        return "PF/SF" if ast >= 4 else "PF/C"
    if key == {"Center"}:
        return "C" if (inches or 0) >= 83 or blk >= 1.5 else "C/PF"
    if key == {"Guard", "Forward"}:
        first = parts[0]
        if first == "Forward" or (inches or 0) >= 79:
            return "SF/SG"
        return "SG/SF"
    if key == {"Forward", "Center"}:
        return "C/PF" if parts[0] == "Center" else "PF/C"
    return "SF/PF"


def fantasy_seasons(db, site):
    out_dir = os.path.join(site, "data", "seasons")
    os.makedirs(out_dir, exist_ok=True)
    by_year = {}
    for pid, p in db.players.items():
        info = p.get("info") or {}
        height = info.get("height")
        for r in p.get("rs") or []:
            try:
                year = int(str(r[SEASON])[:4]) + 1
            except ValueError:
                continue
            code = ESPN_CODE.get(int(r[TID] or 0))
            gp = n(r[GP]) or 0
            if not (FANTASY_FIRST <= year < FANTASY_ESPN) or not code or gp <= 0:
                continue
            name, _abbr = db.team_names.get((int(r[TID]), r[SEASON]), (code, code))
            pg = lambda k: round((n(r[k]) or 0) / gp, 2)          # noqa: E731
            pos = _fantasy_pos(info.get("pos"), height, pg(AST), pg(REB), pg(BLK))
            by_year.setdefault(year, []).append(
                ["n" + str(pid), p["name"], pos, gp, pg(PTS), pg(REB), pg(AST), pg(STL), pg(BLK),
                 [[code, name, f"https://a.espncdn.com/i/teamlogos/nba/500/{code.lower()}.png"]]])
    wrote = 0
    for year, rows in by_year.items():
        rows.sort(key=lambda x: -x[4])
        with open(os.path.join(out_dir, f"{year}.json"), "w", encoding="utf-8") as f:
            json.dump({"season": year, "fields": ["id", "name", "pos", "gp", "pts", "reb", "ast", "stl", "blk", "teams"], "players": rows},
                      f, separators=(",", ":"))
        wrote += 1
    print(f"82-0 draft: {wrote} older seasons written ({FANTASY_FIRST}-{FANTASY_ESPN - 1}).")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "dbdata", sys.argv[2] if len(sys.argv) > 2 else "_site")
