"""
database.py -- the dashboard's Stats section (the website's Database page): Player Stats, Team Stats, Season Stats
and Draft & Leaders, for every season since 1946-47.

The numbers come from the website's own Database pages (/players/<player>, /teams/<team>/<season>, /seasons/<season>,
/draft/<year>, /leaders), which scripts/make_database_pages.py builds every night with each page's stats written into
it, and /db/index.json (every player, team and season, for the searches). So opening a page here costs one small
request to the website, never one to the NBA's stats site.

Where it is (db_path, e.g. "players/jayson-tatum") is kept in st.session_state["db_path"]; app.py puts it in the
address (?db=...) and the website's Database page shows it as its own address (/players/jayson-tatum).
Links inside these pages carry data-db="<path>": the website's dashboard opens them in place, and anywhere else
(Streamlit's own site) they are ordinary links to the website's page.
"""
import html as _htmlmod
import json
import math
import re

import requests
import streamlit as st

SITE = "https://www.bradley-analytics.com"
GOLD = "#D4AF37"
CATEGORIES = ["Player Stats", "Team Stats"]
# seasons live under Team Stats; the draft and the all-time leaders under Player Stats
_KIND_PAGE = {"players": "Player Stats", "teams": "Team Stats", "seasons": "Team Stats", "draft": "Player Stats",
              "leaders": "Player Stats", "shot-charts": "Search by Player"}

# a player's season row (scripts/make_database_pages.py)
SEASON, TID, ABBR, AGE, GP, GS, MIN, FGM, FGA, FG3M, FG3A, FTM, FTA, OREB, DREB, REB, AST, STL, BLK, TOV, PF, PTS, ADVR, ADV2 = range(24)
ADV_NAMES = ["USG%", "AST%", "REB%", "STL%", "BLK%", "TOV%"]
# (worked out on our side from the NBA's totals: scripts/advanced_stats.py; from 1977-78 on)
ADV2_NAMES = ["PER", "ORTG", "DRTG", "OWS", "DWS", "WS", "WS/48", "OBPM", "DBPM", "BPM", "VORP", "ORB%", "DRB%"]
COUNT = {"MIN": MIN, "PTS": PTS, "REB": REB, "OREB": OREB, "DREB": DREB, "AST": AST, "STL": STL, "BLK": BLK, "TOV": TOV,
         "PF": PF, "FGM": FGM, "FGA": FGA, "3PM": FG3M, "3PA": FG3A, "FTM": FTM, "FTA": FTA}
STAT_NAMES = {"PTS": "Points", "REB": "Rebounds", "AST": "Assists", "STL": "Steals", "BLK": "Blocks", "TOV": "Turnovers",
              "3PM": "3-pointers made", "MIN": "Minutes", "FG%": "Field goal %", "3P%": "3-point %", "FT%": "Free throw %",
              "TS%": "True shooting %", "GP": "Games played", "OREB": "Offensive rebounds", "DREB": "Defensive rebounds",
              "FGA": "Field goal attempts", "3PA": "3-point attempts", "FTA": "Free throw attempts", "PF": "Fouls",
              "FGM": "Field goals made", "FTM": "Free throws made", "PPS": "Points per shot",
              "PRA": "Points + rebounds + assists", "PER": "Player efficiency rating", "WS": "Win shares", "WS/48": "Win shares per 48 minutes",
              "BPM": "Box plus/minus", "VORP": "Value over replacement", "ORTG": "Offensive rating", "DRTG": "Defensive rating", "STOCKS": "Stocks (steals + blocks)"}
RATE_STATS = {"FG%", "3P%", "FT%", "TS%", "PPS", "eFG%"}
MAJOR = [("NBA Most Valuable Player", "MVP"), ("NBA Finals Most Valuable Player", "Finals MVP"), ("NBA Champion", "Champion"),
         ("NBA All-Star", "All-Star"), ("All-NBA", "All-NBA"), ("All-Defensive Team", "All-Defensive"),
         ("NBA Defensive Player of the Year", "DPOY"), ("NBA Rookie of the Year", "ROY"), ("NBA Sixth Man of the Year", "6MOY"),
         ("NBA Most Improved Player", "MIP"), ("NBA Clutch Player of the Year", "Clutch POY"), ("All-Rookie Team", "All-Rookie"),
         ("NBA All-Star Most Valuable Player", "All-Star MVP")]
SHORT_AWARD = dict(MAJOR)


# ------------------------------------------------------------------------------------------------ where things are
def page_for(path):
    """The sidebar page that shows a Database address ("players/x" -> "Player Stats")."""
    return _KIND_PAGE.get(str(path or "").strip("/").split("/")[0])


def clean_path(path):
    p = re.sub(r"\.html$", "", str(path or "").strip().strip("/"))
    return p if page_for(p) else ""


def go(path):
    """Open a Database address (from a button, a link or a selectbox callback). /shot-charts/<player> is Search by
    Player's Shot Chart with that player picked."""
    path = clean_path(path)
    if path.startswith("shot-charts/"):
        slug = path.split("/", 1)[1]
        row = next((r for r in (index() or {}).get("p", []) if r[2] == slug), None)
        if row:
            st.session_state["db_preset_player"] = row[1]
            st.session_state["db_preset_slug"] = slug
            st.session_state["viz_category"] = "Court"
            st.session_state["viz_select"] = "Shot Chart"
        st.session_state["db_path"] = ""
        st.session_state["pending_nav_target"] = "Search by Player"
        return
    st.session_state["db_path"] = path
    pg = page_for(path)
    if pg:
        st.session_state["pending_nav_target"] = pg


def _origin():
    try:
        o = (getattr(st, "_rt", None) and st._rt.context or {}).get("origin")
        if o:
            return o.rstrip("/")
    except Exception:  # noqa: BLE001
        pass
    return SITE


@st.cache_data(ttl=3600, show_spinner=False)
def _fetch_index(origin):
    r = requests.get(f"{origin}/db/index.json", timeout=30)
    r.raise_for_status()
    return r.json()


@st.cache_data(ttl=3600, show_spinner=False, max_entries=60)
def _fetch_page(origin, path):
    r = requests.get(f"{origin}/{path}", timeout=30)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    r.encoding = "utf-8"
    m = re.search(r'<script type="application/json" id="ba-db-data">(.*?)</script>', r.text, re.S)
    return json.loads(m.group(1).replace("<\\/", "</")) if m else None


@st.cache_data(ttl=3600, show_spinner=False, max_entries=8)
def _fetch_bbref(origin, name):
    r = requests.get(f"{origin}/data/bbref/{name}.json", timeout=30)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()


def bbref(name):
    """What was read from Basketball Reference, with its permission (scripts/fetch_sources.py): "index" -> its seasons; a season -> its coaches,
    referees and transactions. None until it's been read."""
    try:
        return _fetch_bbref(_origin(), name)
    except Exception:  # noqa: BLE001
        return None


def index():
    try:
        return _fetch_index(_origin())
    except Exception:  # noqa: BLE001
        return None


def page(path):
    try:
        return _fetch_page(_origin(), path)
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------------------------------------------ small helpers
def career_years(fr, to, active=False):
    """A career's years the way people say them: the first season's start to the last season's end (Kobe Bryant:
    1996-2016, not 1996-2015; the Database keeps each season by the year it starts). Still playing: "present"."""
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


def esc(s):
    return _htmlmod.escape(str(s if s is not None else ""), quote=True)


def num(v):
    return v if isinstance(v, (int, float)) and not (isinstance(v, float) and math.isnan(v)) else None


def f1(v, nd=1):
    v = num(v)
    if v is None:
        return "&ndash;"
    return f"{v:,.{nd}f}" if isinstance(v, float) or nd else f"{v:,}"


def fi(v):
    v = num(v)
    return "&ndash;" if v is None else f"{int(round(v)):,}"


def link(path, text, cls="dbx-a"):
    return f'<a class="{cls}" href="{SITE}/{esc(path)}" data-db="{esc(path)}" target="_top">{text}</a>'


def headshot(pid, cls="dbx-face"):
    return (f'<img class="{cls}" alt="" loading="lazy" src="https://cdn.nba.com/headshots/nba/latest/1040x760/{int(pid)}.png" '
            f'onerror="if(!this.dataset.f){{this.dataset.f=1;this.src=\'https://cdn.nba.com/headshots/nba/latest/260x190/{int(pid)}.png\'}}'
            f'else{{this.style.visibility=\'hidden\'}}">')


def team_logo(tid, abbr="", size=44, cls="dbx-logo"):
    """A team's logo, bare (the dashboard's own logos: the Celtics' from 2kratings); a franchise that's gone shows its
    abbreviation instead."""
    uri = None
    try:
        import team_grid
        import teams as _teams
        rec = next((r for r in _teams.team_records_by_name().values() if int(r["id"]) == int(tid)), None)
        if rec:
            uri = team_grid._logo_uri(rec["full_name"])
    except Exception:  # noqa: BLE001
        uri = None
    if uri:
        return f'<img class="{cls}" alt="" src="{uri}" style="width:{size}px;height:{size}px">'
    return f'<span class="{cls} dbx-abbr" style="width:{size}px;height:{size}px;font-size:{max(9, size // 3.4):.0f}px">{esc(abbr)}</span>'


def season_short(s):
    return "'" + s[2:4] + "-" + s[5:7] if s and len(s) >= 7 else s


def _pct_color(p):
    """0-100 percentile -> a colour from muted grey (low) through warm sand to the site's gold (high)."""
    if p is None:
        return "#3A362E"
    p = max(0, min(100, p)) / 100.0
    lo, mid, hi = (74, 71, 64), (160, 146, 112), (212, 175, 55)
    a, b, t = (lo, mid, p / 0.5) if p < 0.5 else (mid, hi, (p - 0.5) / 0.5)
    return "#%02x%02x%02x" % tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


# ------------------------------------------------------------------------------------------------ the look
CSS = """
<style>
.dbx-hero{display:flex;align-items:flex-end;gap:22px;margin:4px 0 18px;flex-wrap:wrap}
.dbx-hero .dbx-face{width:168px;height:auto;aspect-ratio:1040/760;object-fit:cover;object-position:top;display:block;
  -webkit-mask-image:linear-gradient(#000 78%,transparent);mask-image:linear-gradient(#000 78%,transparent)}
.dbx-hero .dbx-logo{width:92px!important;height:92px!important;object-fit:contain}
.dbx-hero-t{flex:1;min-width:240px;padding-bottom:6px}
.dbx-eyebrow{font:700 11px/1.2 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D4AF37;margin-bottom:6px}
.dbx-name{font-family:'Playfair Display',serif;font-weight:500;font-size:2.6rem;line-height:1.05;color:#fff;margin:0}
.dbx-sub{color:#C9C3B8;font-size:.92rem;margin-top:8px;line-height:1.5}
.dbx-sub b{color:#ececea;font-weight:600}
.dbx-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.dbx-chip{font:700 11px/1 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.06em;padding:6px 10px;border-radius:999px;color:#F5D370;
  border:1px solid rgba(212,175,55,.45);background:rgba(212,175,55,.07);white-space:nowrap}
.dbx-chip.dim{color:#C9C3B8;border-color:#3A362E;background:transparent}
.dbx-top{height:22px}
.dbx-center{text-align:center;margin:6px auto 8px;max-width:760px}
.dbx-phero{display:grid;grid-template-columns:clamp(220px,40%,430px) minmax(0,1fr);align-items:center;gap:30px}
.dbx-phero .dbx-face{width:100%}
.dbx-phero .dbx-name{font-size:3.1rem}
.dbx-bar{color:#6F6A62;padding:0 2px}
.dbx-acc{display:flex;flex-wrap:wrap;justify-content:flex-start;align-content:flex-start;gap:5px;margin:16px 0 0;max-width:620px}
.dbx-acc .dbx-chip{padding:5px 8px;border-radius:3px;border:1px solid rgba(212,175,55,.45);background:linear-gradient(#1d1b16,#121110);
  font:700 12px/1.15 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:0;text-transform:none;color:#F5D370;white-space:nowrap;
  box-shadow:inset 0 1px 0 rgba(255,240,184,.08)}
.dbx-chipgrid{display:flex;flex-wrap:wrap;gap:7px}
a.dbx-yr{padding:6px 11px;border:1px solid #2C2923;border-radius:999px;font-size:.82rem;color:#C9C3B8}
a.dbx-yr:hover{border-color:rgba(212,175,55,.6);color:#F5D370}
.dbx-pic img{display:block;width:100%;max-width:640px;margin:0 auto;cursor:zoom-in}
.dbx-chart[data-ba-zoom]{cursor:zoom-in}
.dbx-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px;margin:6px 0 20px}
.dbx-tiles.six{grid-template-columns:repeat(3,minmax(0,1fr));max-width:860px}
.dbx-tiles.row{grid-template-columns:repeat(6,minmax(0,1fr))}
.dbx-tiles.row .dbx-tile{min-width:0}
.dbx-tile{border:1px solid #2a2823;border-radius:10px;padding:11px 13px;background:linear-gradient(180deg,rgba(255,255,255,.025),rgba(255,255,255,0))}
.dbx-tile .k{font:700 10.5px/1 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#8D877D}
.dbx-tile .v{font-family:'Playfair Display',serif;font-size:1.65rem;color:#fff;margin-top:6px;line-height:1}
.dbx-tile .r{font-size:.74rem;color:#D4AF37;margin-top:5px}
.dbx-h{font:700 12px/1.2 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D4AF37;margin:22px 0 10px;
  display:flex;align-items:center;gap:10px}
.dbx-h:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(212,175,55,.5),transparent)}
.dbx-wrap{width:0;min-width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;margin-bottom:4px;scrollbar-width:thin;scrollbar-color:#3A362E transparent}
table.dbx-t{border-collapse:collapse;width:auto;font-size:.84rem;font-variant-numeric:tabular-nums;white-space:nowrap;border:1px solid #24221e}
.dbx-wrap:not(.sharp) table.dbx-t{border-radius:10px}
.dbx-t tbody tr:last-child td{border-bottom:0}
.dbx-t th{position:sticky;top:0;background:#14130f;color:#8D877D;font:700 10.5px/1 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.1em;
  text-transform:uppercase;text-align:right;padding:10px 9px;border-bottom:1px solid #2e2b25}
.dbx-t td{text-align:right;padding:8px 9px;color:#ECECEA;border-bottom:1px solid #1d1c18}
.dbx-t img,.dbx-t svg{max-width:none!important;flex:none}
.dbx-t th:first-child,.dbx-t td:first-child{text-align:left;position:sticky;left:0;background:#0f0f0d;z-index:1}
.dbx-t th:first-child{background:#14130f;z-index:2}
.dbx-t td.l,.dbx-t th.l{text-align:left}
.dbx-t tbody tr:hover td{background:#17160f}
.dbx-t tr.tot td{border-top:1px solid #3A362E;color:#fff;font-weight:700;background:#121110}
.dbx-t td.best{color:#F5D370;font-weight:700}
.dbx-t .tag{display:inline-block;margin-left:6px;font:700 9px/1 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.06em;color:#0d0d0d;
  background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B);padding:3px 5px;border-radius:3px;vertical-align:1px}
.dbx-t .w{color:#7fd39b}.dbx-t .lo{color:#e0817a}
a.dbx-a{color:#ececea;text-decoration:none;position:relative}
a.dbx-a:hover{color:#F5D370}
a.dbx-a.g{color:#F5D370}
.dbx-face-s{width:34px;min-width:34px;max-width:none!important;height:25px;object-fit:cover;object-position:top;vertical-align:middle;margin-right:8px;display:inline-block}
.dbx-logo{display:inline-block;vertical-align:middle;object-fit:contain}
.dbx-abbr{display:inline-flex!important;align-items:center;justify-content:center;border-radius:50%;border:1px solid #3A362E;
  color:#C9C3B8;font-weight:700;letter-spacing:.04em}
.dbx-pct{display:grid;grid-template-columns:116px 1fr 44px;gap:9px 12px;align-items:center;max-width:620px}
.dbx-pct .k{color:#C9C3B8;font-size:.84rem;text-align:right}
.dbx-pct .tr{position:relative;height:10px;border-radius:999px;background:#1d1c18}
.dbx-pct .fl{position:absolute;left:0;top:0;bottom:0;border-radius:999px}
.dbx-pct .dot{position:absolute;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;display:flex;
  align-items:center;justify-content:center;font:700 11px/1 Helvetica Neue, Helvetica, Arial, sans-serif;color:#0d0d0d;box-shadow:0 0 0 2px #0e1117}
.dbx-pct .vv{font-size:.8rem;color:#C9C3B8;text-align:right;font-variant-numeric:tabular-nums}
.dbx-chart{position:relative;width:0;min-width:100%}
.dbx-chart svg{display:block;width:100%;height:auto;overflow:visible}
.dbx-chart .hv{cursor:default}
.dbx-chart .hv:hover circle,.dbx-chart .hv:hover rect.b{filter:brightness(1.35)}
.dbx-chart .hv .tip{opacity:0;transition:opacity .12s;pointer-events:none}
.dbx-chart .hv:hover .tip{opacity:1}
.dbx-legend{display:flex;gap:16px;flex-wrap:wrap;color:#8D877D;font-size:.78rem;margin:4px 0 2px}
.dbx-legend i{display:inline-block;width:18px;height:3px;border-radius:2px;margin-right:6px;vertical-align:middle}
.dbx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.dbx-card{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 8px;border:1px solid #24221e;border-radius:12px;
  text-align:center;transition:border-color .2s,transform .2s}
.dbx-card:hover{border-color:rgba(212,175,55,.6);transform:translateY(-2px)}
.dbx-card span{font-size:.82rem;color:#ECECEA;line-height:1.25}
.dbx-card small{color:#8D877D;font-size:.72rem}
.dbx-rank{display:grid;grid-template-columns:30px 1fr auto;align-items:center;gap:10px;padding:7px 4px;border-bottom:1px solid #1d1c18}
.dbx-rank .n{color:#8D877D;font-size:.8rem;text-align:right}
.dbx-rank .bar{height:4px;border-radius:2px;background:linear-gradient(90deg,#B8860B,#F5D370);margin-top:5px}
.dbx-rank .v{font-variant-numeric:tabular-nums;color:#fff;font-weight:600}
.dbx-two{display:grid;grid-template-columns:1fr 1fr;gap:26px}
.dbx-nav{display:flex;justify-content:space-between;gap:10px;font-size:.84rem;margin:-6px 0 8px}
.dbx-note{color:#8D877D;font-size:.78rem;margin-top:6px}
@media (max-width:900px){.dbx-phero{grid-template-columns:clamp(180px,42%,320px) minmax(0,1fr);gap:20px}}
@media (max-width:700px){.dbx-name,.dbx-phero .dbx-name{font-size:2rem}.dbx-hero .dbx-face{width:150px}.dbx-phero .dbx-face{width:min(100%,420px)}.dbx-two{grid-template-columns:1fr}
  .dbx-tiles.six,.dbx-tiles.row{grid-template-columns:repeat(2,minmax(0,1fr))}.dbx-phero{grid-template-columns:1fr;justify-items:start}
  .dbx-pct{grid-template-columns:92px 1fr 40px}}
</style>
"""


def _seg(label, options, key, default=None):
    """A row of choices (the dashboard's own horizontal radio look)."""
    options = list(options)
    if st.session_state.get(key) not in options:
        st.session_state[key] = default if default in options else options[0]
    return st.radio(label, options, horizontal=True, key=key, label_visibility="collapsed")


def _css():
    st.markdown(CSS, unsafe_allow_html=True)


def _h(text):
    st.markdown(f'<div class="dbx-h">{esc(text)}</div>', unsafe_allow_html=True)


def _html(s):
    st.markdown(s, unsafe_allow_html=True)


def _tiles(items, six=False, row=False):
    """Stat cards. six: a player's six (3 by 2; 2 by 3 on a phone). row: a team's six on one line (2 by 3 on a phone)."""
    _html(f'<div class="dbx-tiles{" six" if six else ""}{" row" if row else ""}">' + "".join(
        f'<div class="dbx-tile"><div class="k">{esc(k)}</div><div class="v">{v}</div>'
        + (f'<div class="r">{r}</div>' if r else "") + '</div>' for k, v, r in items) + "</div>")


def _table(head, rows, classes=None, foot=None, left=(), sharp=False):
    """head: column names; rows: lists of cell HTML; classes: per-row list of per-cell class strings."""
    th = "".join(f'<th class="{"l" if i in left else ""}">{esc(h)}</th>' for i, h in enumerate(head))
    body = []
    for ri, r in enumerate(rows):
        cl = (classes[ri] if classes else None) or [""] * len(r)
        body.append("<tr>" + "".join(f'<td class="{cl[i]}{" l" if i in left else ""}">{c}</td>' for i, c in enumerate(r)) + "</tr>")
    if foot:
        body.append('<tr class="tot">' + "".join(f'<td class="{"l" if i in left else ""}">{c}</td>' for i, c in enumerate(foot)) + "</tr>")
    _html(f'<div class="dbx-wrap{" sharp" if sharp else ""}"><table class="dbx-t"><thead><tr>{th}</tr></thead><tbody>{"".join(body)}</tbody></table></div>')


def _unavailable(what="this page"):
    st.info(f"The Database is still being filled in, so {what} isn't ready yet. It updates every night - check back soon.",
            icon="⏳")


# ------------------------------------------------------------------------------------------------ the numbers
def _sum_rows(rows):
    s = [None] * 22
    for i in range(GP, PTS + 1):
        vals = [r[i] for r in rows if num(r[i]) is not None]
        s[i] = sum(vals) if vals and len(vals) == len(rows) else (sum(vals) if vals and i in (GP, PTS, FGM, FGA, FTM, FTA, AST) else None)
    return s


def _derived(r, mode):
    """One row's numbers for a table mode: Per Game / Per 36 / Totals / Advanced / Shooting."""
    gp, mn = num(r[GP]) or 0, num(r[MIN])
    out = {}
    if mode in ("Per Game", "Per 36", "Totals"):
        for k, i in COUNT.items():
            v = num(r[i])
            if v is None:
                out[k] = None
            elif mode == "Per Game":
                out[k] = v / gp if gp else None
            elif mode == "Per 36":
                out[k] = (v * 36.0 / mn if mn else None) if k != "MIN" else (mn / gp if gp and mn else None)
            else:
                out[k] = v
    fga, fta, fg3a = num(r[FGA]), num(r[FTA]), num(r[FG3A])
    out["FG%"] = 100.0 * r[FGM] / fga if fga else None
    out["3P%"] = 100.0 * r[FG3M] / fg3a if fg3a and num(r[FG3M]) is not None else None
    out["FT%"] = 100.0 * r[FTM] / fta if fta else None
    den = 2 * ((fga or 0) + 0.44 * (fta or 0))
    out["TS%"] = 100.0 * r[PTS] / den if den and num(r[PTS]) is not None else None
    out["eFG%"] = 100.0 * (r[FGM] + 0.5 * (num(r[FG3M]) or 0)) / fga if fga else None
    out["3PAr"] = 100.0 * fg3a / fga if fga and fg3a is not None else None
    out["FTr"] = 100.0 * fta / fga if fga and fta is not None else None
    out["AST/TO"] = r[AST] / r[TOV] if num(r[TOV]) and num(r[AST]) is not None else None
    out["PPS"] = r[PTS] / fga if fga and num(r[PTS]) is not None else None          # points per shot
    if mode in ("Per Game", "Per 36", "Totals"):
        pra = [out.get(k) for k in ("PTS", "REB", "AST")]
        out["PRA"] = sum(pra) if all(v is not None for v in pra) else None
        stk = [out.get(k) for k in ("STL", "BLK")]
        out["STOCKS"] = sum(stk) if all(v is not None for v in stk) else None
    if gp:
        gs = (num(r[PTS]) or 0) + 0.4 * (num(r[FGM]) or 0) - 0.7 * (fga or 0) - 0.4 * ((fta or 0) - (num(r[FTM]) or 0)) \
            + 0.7 * (num(r[OREB]) or 0) + 0.3 * (num(r[DREB]) or 0) + (num(r[STL]) or 0) + 0.7 * (num(r[AST]) or 0) \
            + 0.7 * (num(r[BLK]) or 0) - 0.4 * (num(r[PF]) or 0) - (num(r[TOV]) or 0)
        out["GmSc"] = gs / gp if num(r[OREB]) is not None and num(r[TOV]) is not None else None
    adv = r[ADVR] if len(r) > ADVR and isinstance(r[ADVR], list) else [None] * 6
    for i, k in enumerate(ADV_NAMES):
        out[k] = adv[i]
    more = r[ADV2] if len(r) > ADV2 and isinstance(r[ADV2], list) else [None] * len(ADV2_NAMES)
    out.update(zip(ADV2_NAMES, more))
    return out


TABLE_COLS = {
    "Per Game": ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG%", "3PM", "3PA", "3P%", "FTM", "FTA",
                 "FT%", "PPS", "OREB", "DREB", "PRA"],
    "Per 36": ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG%", "3PM", "3PA", "3P%", "FTM", "FTA",
               "FT%", "PPS", "OREB", "DREB", "PRA"],
    "Totals": ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG%", "3PM", "3PA", "3P%", "FTM", "FTA",
               "FT%", "PPS", "OREB", "DREB", "PRA"],
    "Advanced": ["TS%", "eFG%", "PPS", "3PAr", "FTr", "USG%", "AST%", "REB%", "STL%", "BLK%", "TOV%", "AST/TO", "GmSc"],
    "Impact": ["PER", "ORTG", "DRTG", "OWS", "DWS", "WS", "WS/48", "OBPM", "DBPM", "BPM", "VORP", "ORB%", "DRB%"],
}
IMPACT_NOTE = ("PER: everything he does per minute, 15 = average. ORTG/DRTG: points he produces / allows per 100 possessions. OWS + DWS = WS: the "
               "wins he was worth. BPM: points per 100 possessions better than an average player (OBPM on offense, DBPM on defense). VORP: that, "
               "over a whole season, against a replacement player. Worked out from the NBA's box scores with the published formulas, from 1977-78 "
               "on, so they can differ slightly from other sites'.")
LOWER_BETTER = {"TOV", "PF", "TOV%", "DRTG"}


def _cell(k, v, mode):
    if v is None:
        return "&ndash;"
    if mode == "Totals" and k in COUNT:
        return fi(v)
    if k in ("AST/TO", "PPS"):
        return f"{v:.2f}"
    if k == "WS/48":
        return f"{v:.3f}".replace("0.", ".", 1)
    if k in ("ORTG", "DRTG"):
        return f"{v:.0f}"
    if k in ("OBPM", "DBPM", "BPM"):
        return f"{v:+.1f}"
    if mode == "Totals" and k == "PRA":
        return fi(v)
    return f"{v:.1f}"


# ------------------------------------------------------------------------------------------------ charts (SVG)
_DASH = ' stroke-dasharray="5 4"'


def _line_chart(labels, series, height=230, fmt="{:.1f}", y0=None, bars=None, marks=None):
    """series: [(name, values, colour, dashed)]; bars: (values, colour) drawn under the lines; marks: {index: [award
    kinds]} -- drawn above the chart as small gold icons over each season (stacked, never overlapping), and a run of
    championship seasons as one bracket with "NBA Champions" over it. Every point has its own hover label."""
    n = len(labels)
    if n == 0:
        return ""
    marks = {i: (m if isinstance(m, (list, tuple)) else [m]) for i, m in (marks or {}).items() if 0 <= i < n}
    titles = sorted(i for i, m in marks.items() if "champ" in m)
    icon_rows = max([len([k for k in m if k != "champ"]) for m in marks.values()] + [0])
    dense = (760.0 - 58.0) / n < 22            # (a franchise's 80 seasons: trophies under the brackets, so a little more room)
    band = ((30 if dense else 24) if titles else 0) + 15 * min(icon_rows, 3)
    height = float(height) + band
    W, H, L, R, T, B = 760.0, float(height), 44.0, 14.0, 22.0 + band, 30.0
    vals = [v for _nm, vs, _c, _d in series for v in vs if v is not None] + ([v for v in bars[0] if v is not None] if bars else [])
    if not vals:
        return ""
    lo = min(vals) if y0 is None else y0
    hi = max(vals)
    if hi <= lo:
        hi = lo + 1
    pad = (hi - lo) * 0.08
    lo, hi = (lo - pad if y0 is None else lo), hi + pad
    x = lambda i: L + (W - L - R) * (i + 0.5) / n  # noqa: E731
    y = lambda v: T + (H - T - B) * (1 - (v - lo) / (hi - lo))  # noqa: E731
    parts = []
    for t in range(5):
        v = lo + (hi - lo) * t / 4
        parts.append(f'<line x1="{L}" x2="{W - R}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke="#24221e"/>'
                     f'<text x="{L - 8}" y="{y(v) + 3.5:.1f}" text-anchor="end" font-size="10.5" fill="#8D877D">{esc(fmt.format(v))}</text>')
    step = max(1, math.ceil(n / 12))
    for i, lb in enumerate(labels):
        # (every few seasons, and the last one -- the one before it left out when it would run into it)
        if (i % step == 0 and (step == 1 or n - 1 - i >= step * 0.6)) or i == n - 1:
            parts.append(f'<text x="{x(i):.1f}" y="{H - 9:.1f}" text-anchor="middle" font-size="10.5" fill="#8D877D">{esc(lb)}</text>')
    if bars:
        bw = max(3.0, (W - L - R) / n * 0.6)
        for i, v in enumerate(bars[0]):
            if v is not None:
                parts.append(f'<rect class="b" x="{x(i) - bw / 2:.1f}" y="{y(v):.1f}" width="{bw:.1f}" height="{max(1.0, y(lo) - y(v)):.1f}" '
                             f'rx="2" fill="{bars[1]}" fill-opacity=".85"/>')
    hov = []
    for si, (nm, vs, col, dashed) in enumerate(series):
        pts = [(i, v) for i, v in enumerate(vs) if v is not None]
        if len(pts) >= 2:
            d = " ".join(f"{x(i):.1f},{y(v):.1f}" for i, v in pts)
            parts.append(f'<polyline points="{d}" fill="none" stroke="{col}" stroke-width="{1.5 if dashed else 2.4}" '
                         f'stroke-linejoin="round" stroke-linecap="round"{_DASH if dashed else ""}/>')
        if not dashed:
            if len(pts) >= 2 and si == 0:
                area = f"{x(pts[0][0]):.1f},{y(lo):.1f} " + " ".join(f"{x(i):.1f},{y(v):.1f}" for i, v in pts) + f" {x(pts[-1][0]):.1f},{y(lo):.1f}"
                parts.insert(0, f'<polygon points="{area}" fill="{col}" fill-opacity=".07"/>')
            for i, v in pts:
                others = " &middot; ".join(f"{esc(n2)} {esc(fmt.format(v2[i]))}" for n2, v2, _c2, _d2 in series
                                           if n2 != nm and i < len(v2) and v2[i] is not None)
                tip = f"{esc(labels[i])}: {esc(fmt.format(v))}" + (f" &middot; {others}" if others else "")
                tw = 7.2 + len(re.sub(r"&\w+;", "x", tip)) * 5.6
                tx = min(max(x(i) - tw / 2, 2), W - tw - 2)
                hov.append(f'<g class="hv"><circle cx="{x(i):.1f}" cy="{y(v):.1f}" r="{3.6 if n < 30 else 2.6}" fill="{col}" stroke="#0e1117" stroke-width="1.5"/>'
                           f'<rect x="{x(i) - (W - L - R) / n / 2:.1f}" y="{T}" width="{(W - L - R) / n:.1f}" height="{H - T - B}" fill="transparent"/>'
                           f'<g class="tip"><rect x="{tx:.1f}" y="{max(0, y(v) - 34):.1f}" width="{tw:.1f}" height="21" rx="4" fill="#0d0d0d" stroke="{GOLD}" stroke-opacity=".6"/>'
                           f'<text x="{tx + 7:.1f}" y="{max(0, y(v) - 34) + 14:.1f}" font-size="11" fill="#fff">{tip}</text></g></g>')
    # championship runs: one bracket per run of seasons in a row, "NBA Champions" over it
    runs = []
    for i in titles:
        if runs and i == runs[-1][1] + 1:
            runs[-1][1] = i
        else:
            runs.append([i, i])
    cw = (W - L - R) / n
    # each run's bracket reaches from the first title season's edge to the last one's, with a trophy over every title
    # season inside it; its label is the longest one that fits ("BACK TO BACK", "3 PEAT", "8 STRAIGHT", "x2"; one title: "NBA CHAMPIONS") and labels never
    # run into each other (a short run between two long ones just keeps its trophies)
    taken = []
    for a_, b_ in runs:
        k = b_ - a_ + 1
        x0, x1, yb = (x(a_) - cw * 0.46, x(b_) + cw * 0.46, 24.0) if dense else (x(a_) - cw * 0.42, x(b_) + cw * 0.42, 22.0)
        seasons_ = ", ".join(labels[a_:b_ + 1])
        g = [f'<path d="M{x0:.1f} {yb + (7 if dense else 6):.1f} V{yb:.1f} H{x1:.1f} V{yb + (7 if dense else 6):.1f}" fill="none" stroke="{GOLD}" stroke-width="1.6" stroke-linejoin="round"/>']
        if dense:
            for i in range(a_, b_ + 1):
                g.append(_icon("champ", x(i), yb + 15, 0.62 if cw < 12 else 0.8))
        wdt = x1 - x0
        # (a run of titles reads BACK TO BACK, 3 PEAT, then 4 STRAIGHT, 5 STRAIGHT...; one title, NBA CHAMPIONS)
        run = "BACK TO BACK" if k == 2 else "3 PEAT" if k == 3 else f"{k} STRAIGHT"
        opts = ([(run, 9.5, 6.4), (f"{k}× CHAMPS", 9.0, 6.0), (f"×{k}", 9.5, 6.4)] if k > 1 else [("NBA CHAMPIONS", 10.0, 7.0), ("CHAMPS", 8.5, 5.8)])
        for txt, fs, cpx in opts:
            tw = len(txt) * cpx
            if tw <= max(wdt + 26, 18) or txt.startswith("×"):
                cx = (x0 + x1) / 2
                lx0, lx1 = cx - tw / 2, cx + tw / 2
                if any(not (lx1 + 6 < t0 or lx0 - 6 > t1) for t0, t1 in taken):
                    continue
                taken.append((lx0, lx1))
                g.append(f'<text x="{cx:.1f}" y="{yb - 5:.1f}" text-anchor="middle" font-size="{fs}" font-weight="700" fill="{GOLD}" letter-spacing=".06em">{esc(txt)}</text>')
                break
        parts.append('<g class="hv">' + "".join(g) + f'<title>NBA Champions: {esc(seasons_)}</title></g>')
    # the other awards: an icon each, stacked over the season they came in
    y_icons = 22.0 + ((30 if dense else 24) if titles else 0)
    for i, m in marks.items():
        kinds = [k for k in m if k != "champ"][:3]
        for j, k in enumerate(kinds):
            cy = y_icons + 7 + 15 * j
            parts.append(f'<g class="hv">{_icon(k, x(i), cy, 1.0)}<title>{esc(labels[i])}: {esc(ICON_NAMES.get(k, k))}</title></g>')
    return f'<div class="dbx-chart" data-ba-zoom="1"><svg viewBox="0 0 {W:.0f} {H:.0f}">{"".join(parts)}{"".join(hov)}</svg></div>'


# small award icons (12 px, drawn around their centre) for the charts: a star for an All-Star, a Larry O'Brien trophy
# for a title, a crown for an MVP, a medal for All-NBA, a shield for defense, a sprout for rookies
ICON_NAMES = {"mvp": "MVP", "fmvp": "Finals MVP", "champ": "NBA Champion", "allnba": "All-NBA", "allstar": "All-Star",
              "dpoy": "Defensive Player of the Year", "alldef": "All-Defensive", "roy": "Rookie of the Year",
              "rookie": "All-Rookie", "other": "Award"}


def _icon(kind, cx, cy, k=1.0):
    g = f'transform="translate({cx:.1f} {cy:.1f}) scale({k})"'
    fill = f'fill="{GOLD}"'
    if kind == "allstar":
        return f'<path {g} {fill} d="M0-6.2 1.8-2 6.2-1.8 2.8 1 4 5.6 0 3.1-4 5.6-2.8 1-6.2-1.8-1.8-2z"/>'
    if kind == "champ":                    # the Larry O'Brien trophy: a ball resting in a tall cup, on a base
        return (f'<g {g} {fill}><circle cx="1.2" cy="-4.6" r="2.1"/><path d="M-3.2-3.2h5.2l-.9 5.4h-3.4z"/>'
                f'<rect x="-2.4" y="2.2" width="3.6" height="1.6"/><rect x="-3.6" y="3.8" width="6" height="1.8" rx=".4"/></g>')
    if kind in ("mvp", "fmvp"):
        crown = f'<path {g} {fill} d="M-6 4.2V-3l3 3.2L0-4.8 3 .2 6-3v7.2z"/>'
        return crown if kind == "mvp" else crown + f'<circle cx="{cx:.1f}" cy="{cy + 6.5:.1f}" r="1.3" fill="#ECECEA"/>'
    if kind == "allnba":
        return (f'<g {g}><path d="M-3-6.2h2.2L0-2.4.8-6.2H3L1.2-1.6h-2.4z" fill="#8D877D"/>'
                f'<circle cy="2" r="4" {fill}/><circle cy="2" r="2.2" fill="#0e1117"/></g>')
    if kind in ("dpoy", "alldef"):
        return f'<path {g} {fill} fill-opacity="{1 if kind == "dpoy" else .7}" d="M0-6.2 5-4.2v3.6C5 2.8 2.8 5 0 6.2-2.8 5-5 2.8-5-.6v-3.6z"/>'
    if kind in ("roy", "rookie"):
        return f'<g {g} {fill} fill-opacity="{1 if kind == "roy" else .7}"><path d="M-.6 6V-.5h1.2V6z"/><path d="M0-.5C-1-4-4.6-4.6-6-3.4-4.8-.6-2.4.2 0-.5z"/><path d="M0-1.6C1-5.4 4.6-6 6-4.6 4.8-1.6 2.4-.8 0-1.6z"/></g>'
    return f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="3.2" {fill}/>'


def _award_kind(desc, num=None):
    d = desc or ""
    if d == "NBA Champion":
        return "champ"
    if d == "NBA Most Valuable Player":
        return "mvp"
    if d == "NBA Finals Most Valuable Player":
        return "fmvp"
    if d == "All-NBA":
        return "allnba"
    if d == "NBA All-Star":
        return "allstar"
    if d == "NBA Defensive Player of the Year":
        return "dpoy"
    if d == "All-Defensive Team":
        return "alldef"
    if d == "NBA Rookie of the Year":
        return "roy"
    if d == "All-Rookie Team":
        return "rookie"
    return None


def _stacked_bars(labels, layers, height=220, fmt="{:.0f}", pct=False):
    """layers: [(name, values, colour)] stacked bottom-up; pct=True shows each season's mix as shares of 100%."""
    n = len(labels)
    if not n:
        return ""
    W, H, L, R, T, B = 760.0, float(height), 44.0, 14.0, 14.0, 30.0
    tots = [sum((lv[i] or 0) for _nm, lv, _c in layers) for i in range(n)]
    hi = 100.0 if pct else (max(tots) or 1) * 1.08
    x = lambda i: L + (W - L - R) * (i + 0.5) / n  # noqa: E731
    y = lambda v: T + (H - T - B) * (1 - v / hi)  # noqa: E731
    bw = max(3.0, (W - L - R) / n * 0.66)
    parts = []
    for t in range(5):
        v = hi * t / 4
        parts.append(f'<line x1="{L}" x2="{W - R}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke="#24221e"/>'
                     f'<text x="{L - 8}" y="{y(v) + 3.5:.1f}" text-anchor="end" font-size="10.5" fill="#8D877D">{esc(fmt.format(v))}{"%" if pct else ""}</text>')
    step = max(1, math.ceil(n / 12))
    for i in range(n):
        if i % step == 0 or i == n - 1:
            parts.append(f'<text x="{x(i):.1f}" y="{H - 9:.1f}" text-anchor="middle" font-size="10.5" fill="#8D877D">{esc(labels[i])}</text>')
        base = 0.0
        tipbits = []
        segs = []
        for nm, lv, col in layers:
            v = lv[i] or 0
            if pct:
                v = 100.0 * v / tots[i] if tots[i] else 0
            segs.append(f'<rect class="b" x="{x(i) - bw / 2:.1f}" y="{y(base + v):.1f}" width="{bw:.1f}" height="{max(0.0, y(base) - y(base + v)):.1f}" fill="{col}"/>')
            tipbits.append(f"{esc(nm)} {esc(fmt.format(v))}{'%' if pct else ''}")
            base += v
        tip = f"{esc(labels[i])}: " + " &middot; ".join(tipbits)
        tw = 7.2 + len(re.sub(r"&\w+;", "x", tip)) * 5.6
        tx = min(max(x(i) - tw / 2, 2), W - tw - 2)
        parts.append(f'<g class="hv">{"".join(segs)}<rect x="{x(i) - (W - L - R) / n / 2:.1f}" y="{T}" width="{(W - L - R) / n:.1f}" height="{H - T - B}" fill="transparent"/>'
                     f'<g class="tip"><rect x="{tx:.1f}" y="2" width="{tw:.1f}" height="21" rx="4" fill="#0d0d0d" stroke="{GOLD}" stroke-opacity=".6"/>'
                     f'<text x="{tx + 7:.1f}" y="16" font-size="11" fill="#fff">{tip}</text></g></g>')
    legend = "".join(f'<span><i style="background:{c}"></i>{esc(nm)}</span>' for nm, _lv, c in layers)
    return f'<div class="dbx-legend">{legend}</div><div class="dbx-chart"><svg viewBox="0 0 {W:.0f} {H:.0f}">{"".join(parts)}</svg></div>'


def _percentiles(items):
    """items: [(label, percentile 0-100 or None, value text)] -> Savant-style percentile bars."""
    rows = []
    for lb, p, vt in items:
        if p is None:
            continue
        col = _pct_color(p)
        rows.append(f'<div class="k">{esc(lb)}</div><div class="tr"><div class="fl" style="width:{p}%;background:{col};opacity:.55"></div>'
                    f'<div class="dot" style="left:{max(2, min(98, p))}%;background:{col}">{p}</div></div><div class="vv">{vt}</div>')
    return f'<div class="dbx-pct">{"".join(rows)}</div>' if rows else ""


def _scatter(points, xlab, ylab, height=380, invert_y=False):
    """points: [(x, y, label html, colour, big)] -> a scatter with averages as dashed lines and hover labels."""
    pts = [p for p in points if p[0] is not None and p[1] is not None]
    if len(pts) < 3:
        return ""
    W, H, L, R, T, B = 760.0, float(height), 52.0, 20.0, 16.0, 40.0
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, x1 = min(xs), max(xs)
    y0, y1 = min(ys), max(ys)
    px_ = (x1 - x0) * 0.08 or 1
    py_ = (y1 - y0) * 0.08 or 1
    x0, x1, y0, y1 = x0 - px_, x1 + px_, y0 - py_, y1 + py_
    X = lambda v: L + (W - L - R) * (v - x0) / (x1 - x0)  # noqa: E731
    Y = lambda v: T + (H - T - B) * ((v - y0) / (y1 - y0) if invert_y else 1 - (v - y0) / (y1 - y0))  # noqa: E731
    ax, ay = sum(xs) / len(xs), sum(ys) / len(ys)
    parts = [f'<line x1="{X(ax):.1f}" x2="{X(ax):.1f}" y1="{T}" y2="{H - B}" stroke="#ececea" stroke-opacity=".35" stroke-dasharray="4 4"/>',
             f'<line x1="{L}" x2="{W - R}" y1="{Y(ay):.1f}" y2="{Y(ay):.1f}" stroke="#ececea" stroke-opacity=".35" stroke-dasharray="4 4"/>',
             f'<text x="{(L + W - R) / 2:.0f}" y="{H - 6}" text-anchor="middle" font-size="11" fill="#8D877D">{esc(xlab)}</text>',
             f'<text x="14" y="{(T + H - B) / 2:.0f}" text-anchor="middle" font-size="11" fill="#8D877D" transform="rotate(-90 14 {(T + H - B) / 2:.0f})">{esc(ylab)}</text>']
    for t in range(5):
        v = x0 + (x1 - x0) * t / 4
        parts.append(f'<text x="{X(v):.1f}" y="{H - B + 15}" text-anchor="middle" font-size="10" fill="#8D877D">{v:.1f}</text>')
        v = y0 + (y1 - y0) * t / 4
        parts.append(f'<text x="{L - 8}" y="{Y(v) + 3.5:.1f}" text-anchor="end" font-size="10" fill="#8D877D">{v:.1f}</text>')
    hov = []
    for xv, yv, lab, col, big in sorted(pts, key=lambda p: p[4]):
        tip = re.sub(r"<[^>]+>", "", lab)
        tw = 8 + len(tip) * 5.8
        tx = min(max(X(xv) - tw / 2, 2), W - tw - 2)
        ty = max(0, Y(yv) - 34)
        hov.append(f'<g class="hv"><circle cx="{X(xv):.1f}" cy="{Y(yv):.1f}" r="{7 if big else 5}" fill="{col}" fill-opacity="{1 if big else .8}" '
                   f'stroke="{"#fff" if big else "#0e1117"}" stroke-width="{1.6 if big else 1}"/>'
                   + (f'<text x="{X(xv) + 9:.1f}" y="{Y(yv) + 4:.1f}" font-size="10.5" fill="#ececea">{esc(tip.split(" (")[0][:24])}</text>' if big else "")
                   + f'<g class="tip"><rect x="{tx:.1f}" y="{ty:.1f}" width="{tw:.1f}" height="21" rx="4" fill="#0d0d0d" stroke="{GOLD}" stroke-opacity=".6"/>'
                   f'<text x="{tx + 7:.1f}" y="{ty + 14:.1f}" font-size="11" fill="#fff">{esc(tip)}</text></g></g>')
    return f'<div class="dbx-chart"><svg viewBox="0 0 {W:.0f} {H:.0f}">{"".join(parts)}{"".join(hov)}</svg></div>'


def _bar_list(rows, fmt="{:.1f}", total=None):
    """rows: [(label html, value)] -> ranked list with gold bars."""
    if not rows:
        return ""
    hi = max((v for _l, v in rows if v is not None), default=1) or 1
    out = []
    for i, (lab, v) in enumerate(rows):
        w = 100.0 * (v or 0) / hi
        out.append(f'<div class="dbx-rank"><div class="n">{i + 1}</div><div>{lab}<div class="bar" style="width:{w:.1f}%"></div></div>'
                   f'<div class="v">{fmt.format(v) if v is not None else "&ndash;"}</div></div>')
    return "".join(out)


# ------------------------------------------------------------------------------------------------ the searches
# ------------------------------------------------------------------------------------------------ the search bar
def search_bar(value=""):
    """The same glowing gold search bar as the dashboard's Home (players and teams; nothing shows until you type). On a
    player's or team's page it shows that player's or team's name."""
    import streamlit.components.v1 as components
    components.html(home_search_html(_origin(), value), height=94)


# ------------------------------------------------------------------------------------------------ Player Stats
# accolades, most important first (your order): (award description(s), short name)
ACCOLADES = [
    (["Hall of Fame Inductee"], "Hall of Fame"),
    (["NBA Most Valuable Player"], "MVP"),
    (["NBA Finals Most Valuable Player"], "Finals MVP"),
    (["NBA Champion"], "NBA Champ"),
    (["_75"], "75th Anniversary Team"),
    (["NBA Defensive Player of the Year"], "DPOY"),
    (["All-NBA|1"], "All-NBA 1st"), (["All-NBA|2"], "All-NBA 2nd"), (["All-NBA|3"], "All-NBA 3rd"), (["All-NBA|"], "All-NBA"),
    (["NBA All-Star"], "All-Star"),
    (["All-Defensive Team"], "All-Defensive"),
    (["Eastern Conference Finals Most Valuable Player", "Western Conference Finals Most Valuable Player"], "Conf. Finals MVP"),
    (["NBA All-Star Most Valuable Player"], "All-Star MVP"),
    (["NBA Sixth Man of the Year"], "Sixth Man"),
    (["NBA Most Improved Player"], "Most Improved"),
    (["NBA Clutch Player of the Year"], "Clutch POY"),
    (["NBA Cup Most Valuable Player", "NBA In-Season Tournament Most Valuable Player"], "NBA Cup MVP"),
    (["NBA Cup All-Tournament Team", "NBA In-Season Tournament All-Tournament Team"], "NBA Cup All-Tournament"),
    (["NBA Rookie of the Year"], "ROY"),
    (["All-Rookie Team"], "All-Rookie"),
    (["Olympic Gold Medal"], "Olympic Gold"), (["Olympic Silver Medal"], "Olympic Silver"), (["Olympic Bronze Medal"], "Olympic Bronze"),
    (["NBA Sportsmanship"], "Sportsmanship"),
    (["NBA Sporting News Most Valuable Player of the Year"], "Sporting News MVP"),
    (["NBA Sporting News Rookie of the Year"], "Sporting News ROY"),
    (["J. Walter Kennedy Citizenship"], "Citizenship Award"),
    (["IBM Award"], "IBM Award"),
]


def _accolades(aw, info):
    """[(text, season list)] in the order above: '6× All-Star', or one season's '2023-24 NBA Champ'."""
    got = {}
    for a in aw:
        desc, num = a[1] or "", a[2]
        keys = [desc, f"{desc}|{num if num not in (None, '', 0, '0') else ''}"]
        for want, short in ACCOLADES:
            if any(k in want for k in keys):
                got.setdefault(short, []).append(a[0])
                break
    if info.get("g75"):
        got["75th Anniversary Team"] = [""]
    out = []
    for _want, short in ACCOLADES:
        ss = sorted(set(got.get(short, [])))
        if not ss:
            continue
        n_ = len(got[short]) if short not in ("Hall of Fame", "75th Anniversary Team") else 1
        if short in ("Hall of Fame", "75th Anniversary Team"):
            out.append((short, ss))
        elif n_ == 1:
            out.append((f"{ss[0]} {short}", ss))
        else:
            out.append((f"{n_}&times; {short}", ss))
    return out


PRIORITY = ["champ", "mvp", "fmvp", "allnba", "dpoy", "allstar", "alldef", "roy", "rookie"]


def _award_marks(aw, seasons):
    by = {}
    for a in aw:
        k = _award_kind(a[1], a[2])
        if k and a[0] in seasons:
            by.setdefault(seasons.index(a[0]), set()).add(k)
    return {i: sorted(ks, key=PRIORITY.index) for i, ks in by.items()}


def _pos(p, height=None):
    """The NBA lists only Guard / Forward / Center (and pairs of them); this gives the usual positions, the way
    basketball-reference shows them (LeBron, a 6'9 forward: SF/PF), from the listed position and the height."""
    parts = [x.strip() for x in str(p or "").split("-") if x.strip()]
    m = re.match(r"^(\d+)-(\d+)$", str(height or ""))
    inches = int(m.group(1)) * 12 + int(m.group(2)) if m else None
    key = frozenset(parts)
    if key == {"Guard"}:
        return "G" if inches is None else ("PG" if inches <= 74 else "PG/SG" if inches <= 76 else "SG")
    if key == {"Forward"}:
        return "F" if inches is None else ("SF" if inches <= 79 else "SF/PF" if inches <= 81 else "PF")
    if key == {"Center"}:
        return "C"
    if key == {"Guard", "Forward"}:
        return "SG/SF"
    if key == {"Forward", "Center"}:
        return "PF/C"
    return "/".join({"Guard": "G", "Forward": "F", "Center": "C"}.get(x, x) for x in parts)


_POSTAB = None


def _table_pos(name, season_end=None):
    """The spots a player played, main one first, checked by hand (docs/data/positions.json, the 82-0 draft's table too):
    LeBron James SF/PF/PG, Jayson Tatum SF/PF. None when he isn't in it."""
    global _POSTAB
    if _POSTAB is None:
        import os
        import unicodedata
        _POSTAB = {}
        here = os.path.dirname(os.path.abspath(__file__))
        for path in (os.path.join(here, "..", "docs", "data", "positions.json"),):
            try:
                with open(path, encoding="utf-8") as f:
                    _POSTAB = json.load(f)
                break
            except Exception:  # noqa: BLE001
                pass
        _POSTAB["__nk"] = unicodedata
    ud = _POSTAB.get("__nk")
    n = str(name or "")
    if ud:
        n = "".join(c for c in ud.normalize("NFKD", n) if not ud.combining(c))
    k = re.sub(r"\s+", " ", re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", re.sub(r"[^a-z ]", "", n.lower().replace("-", " ")).strip()))
    e = _POSTAB.get(k)
    if isinstance(e, str):
        return e
    if isinstance(e, dict) and e:
        keys = sorted(e, key=int)
        pick = keys[-1] if season_end is None else next((x for x in reversed(keys) if int(x) <= season_end), keys[0])
        return e[pick]
    return None


def _height(h):
    m = re.match(r"^(\d+)-(\d+)$", str(h or ""))
    return f"{m.group(1)}'{m.group(2)}" if m else str(h or "")


def _png_uri(fig, dpi=150):
    import base64
    import io
    import matplotlib.pyplot as plt
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, transparent=True, bbox_inches="tight")
    plt.close(fig)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _zoomable_img(uri, alt=""):
    return f'<div class="dbx-pic"><img data-ba-zoom="1" alt="{esc(alt)}" src="{uri}"></div>'


@st.cache_data(ttl=6 * 3600, show_spinner=False, max_entries=24)
def _shots(pid, season):
    import nba_data
    return nba_data.get_player_shots(int(pid), season)


@st.cache_data(ttl=6 * 3600, show_spinner=False, max_entries=8)
def _league_shots(season):
    import nba_data
    return nba_data.get_league_shots(season)


@st.cache_data(ttl=3 * 3600, show_spinner=False, max_entries=24)
def _game_log(pid, season):
    import nba_data
    return nba_data.get_player_game_log(int(pid), season)


def render_player(d):
    _css()
    info = d.get("info") or {}
    rs = d.get("rs") or []
    seasons_rows = {}
    for r in rs:
        if r[ABBR] == "TOT" or r[SEASON] not in seasons_rows:
            seasons_rows[r[SEASON]] = r
    seasons = sorted(seasons_rows)
    career_rows = [seasons_rows[s] for s in seasons]
    tot = _sum_rows(career_rows)
    tot[SEASON], tot[ABBR] = "Career", ""
    tot_min = sum((num(r[MIN]) or 0) for r in career_rows if isinstance(r[ADVR], list))
    tot.append([round(sum((r[ADVR][i] or 0) * (num(r[MIN]) or 0) for r in career_rows) / tot_min, 1)
                if tot_min and all(r[ADVR][i] is not None for r in career_rows) else None for i in range(6)])
    cpg = _derived(tot, "Per Game")
    last_team = next((r for r in reversed(rs) if r[ABBR] != "TOT"), None)
    team_txt = ""
    if last_team:
        tn = d.get("tn", {}).get(f"{last_team[TID]}|{last_team[SEASON]}")
        if tn:
            team_txt = link(f"teams/{tn[0]}/{last_team[SEASON]}", esc(tn[1]), "dbx-a g")
    # SF/PF | 6'9, 250 lbs | 2003 Draft, round 1 pick 1 | St. Vincent-St. Mary HS (OH)
    bits = []
    tpos = _table_pos(d.get("name") or info.get("name"))
    if tpos or info.get("pos"):
        bits.append(f"<b>{esc(tpos or _pos(info['pos'], info.get('height')))}</b>")
    if info.get("height"):
        bits.append(f"<b>{esc(_height(info['height']))}</b>" + (f", {esc(info.get('weight'))} lbs" if info.get("weight") else ""))
    dy = str(info.get("draft_year") or "")
    if dy.isdigit():
        pk = str(info.get("draft_pick") or "")
        bits.append(link("draft/" + dy, esc(dy) + " Draft", "dbx-a g") + (f", round {esc(info.get('draft_round'))} pick {esc(pk)}" if pk.isdigit() else ""))
    elif dy:
        bits.append("Undrafted")
    if info.get("school"):
        bits.append(esc(info["school"]))
    chips = _accolades(d.get("aw") or [], info)
    chip_html = "".join(f'<span class="dbx-chip" title="{esc(", ".join(x for x in ss if x))}">{c}</span>' for c, ss in chips[:14])
    eyebrow = ("Active" if d.get("active") else "Career") + f" &middot; {esc(career_years(d.get('from'), d.get('to'), d.get('active'))).replace('-', '&ndash;')}" + \
        (f" &middot; {team_txt}" if team_txt and d.get("active") else "")
    _html(f'<div class="dbx-hero dbx-phero">{headshot(d["id"])}<div class="dbx-hero-t"><div class="dbx-eyebrow">{eyebrow}</div>'
          f'<h1 class="dbx-name">{esc(d["name"])}</h1><div class="dbx-sub">{" <span class=dbx-bar>|</span> ".join(bits)}</div>'
          f'<div class="dbx-chips dbx-acc">{chip_html}</div></div></div>')
    rank = d.get("rank") or {}
    _tiles([("Points", f1(cpg.get("PTS")), f"#{rank['PTS']} all-time" if rank.get("PTS") else f"{fi(tot[PTS])} total"),
            ("Rebounds", f1(cpg.get("REB")), f"#{rank['REB']} all-time" if rank.get("REB") else f"{fi(tot[REB])} total"),
            ("Assists", f1(cpg.get("AST")), f"#{rank['AST']} all-time" if rank.get("AST") else f"{fi(tot[AST])} total"),
            ("True Shooting", (f1(cpg.get("TS%")) + "%") if cpg.get("TS%") else "&ndash;", (f"{cpg['PPS']:.2f} points per shot" if cpg.get("PPS") else "")),
            ("Games", fi(tot[GP]), f"{len(seasons)} season{'s' if len(seasons) != 1 else ''}"),
            ("Playoff Games", fi(sum((num(r[GP]) or 0) for r in d.get("po") or [] if r[ABBR] != "TOT")), "")], six=True)

    # ---- the career table (one table; how it's counted is chosen above it)
    _h("Career Stats")
    c1, c2 = st.columns([3, 1.4])
    with c1:
        mode = _seg("Measure:", ["Per Game", "Per 36", "Totals", "Advanced", "Impact"], "dbx_p_mode", "Per Game")
    with c2:
        kind = _seg("Season type:", ["Regular Season", "Playoffs"], "dbx_p_kind", "Regular Season")
    rows_src = rs if kind == "Regular Season" else (d.get("po") or [])
    if mode == "Impact" and kind == "Playoffs":
        st.caption("The impact stats are for the regular season.")
        rows_src = rs
        kind = "Regular Season"
    if not rows_src:
        st.caption("No playoff games." if kind == "Playoffs" else "No games.")
    else:
        cols = TABLE_COLS[mode]
        marks = {}
        for a in d.get("aw") or []:
            if a[1] in ("NBA Most Valuable Player", "NBA Champion", "NBA Finals Most Valuable Player", "NBA Defensive Player of the Year",
                        "NBA Rookie of the Year"):
                marks.setdefault(a[0], []).append(SHORT_AWARD.get(a[1], a[1]).replace("Champion", "Title"))
        vals = [_derived(r, mode) for r in rows_src]
        multi = {r[SEASON] for r in rows_src if r[ABBR] == "TOT"}
        best = {}
        for k in cols:
            cand = [v[k] for r, v in zip(rows_src, vals) if v.get(k) is not None and (r[ABBR] == "TOT" or r[SEASON] not in multi)]
            if len(cand) > 1:
                best[k] = (min if k in LOWER_BETTER else max)(cand)
        out, cls = [], []
        for r, v in zip(rows_src, vals):
            sub_row = r[ABBR] != "TOT" and r[SEASON] in multi
            tn = d.get("tn", {}).get(f"{r[TID]}|{r[SEASON]}")
            team = (link(f"teams/{tn[0]}/{r[SEASON]}", esc(r[ABBR])) if tn and tn[0] else esc(r[ABBR] if r[ABBR] != "TOT" else "TOT"))
            tag = "".join(f'<span class="tag">{esc(m)}</span>' for m in marks.get(r[SEASON], [])) if not sub_row and kind == "Regular Season" else ""
            season = ("&nbsp;&nbsp;&nbsp;" if sub_row else "") + link(f"seasons/{r[SEASON]}", esc(r[SEASON])) + tag
            out.append([season, team, fi(r[AGE]), fi(r[GP]), fi(r[GS])] + [_cell(k, v.get(k), mode) for k in cols])
            cls.append(["", "", "", "", ""] + [("best" if (not sub_row and best.get(k) is not None and v.get(k) == best[k]) else "") for k in cols])
        ctot = _sum_rows([r for r in rows_src if r[ABBR] == "TOT" or r[SEASON] not in multi])
        ctot.append(tot[ADVR] if kind == "Regular Season" else [None] * 6)
        ctot.append(d.get("advc") if kind == "Regular Season" else None)
        cv = _derived(ctot, mode)
        foot = ["Career", "", "", fi(ctot[GP]), fi(ctot[GS])] + [_cell(k, cv.get(k), mode) for k in cols]
        # the latest season on top (a traded season keeps its TOT row first, then each team's)
        seasons_ = []
        for r, o, c in zip(rows_src, out, cls):
            if not seasons_ or seasons_[-1][0] != r[SEASON]:
                seasons_.append((r[SEASON], []))
            seasons_[-1][1].append((o, c))
        seasons_.reverse()
        out = [o for _s, g in seasons_ for o, _c in g]
        cls = [c for _s, g in seasons_ for _o, c in g]
        _table(["Season", "Team", "Age", "GP", "GS"] + cols, out, cls, foot, left=(0, 1), sharp=True)
        st.caption("Gold = his best season in that column. " + ("" if mode == "Impact" else "PPS = points per shot (points / field goal attempts). ") + (
            IMPACT_NOTE if mode == "Impact" else
            "Advanced: TS% true shooting, eFG% effective FG%, 3PAr/FTr 3-point/free-throw attempt rates, USG% share of team plays "
            "used, AST%/REB%/STL%/BLK% shares while on the floor, GmSc Game Score per game." if mode == "Advanced" else
            "Some stats weren't counted in the NBA's early years (3-pointers before 1979-80, steals, blocks and offensive rebounds "
            "before 1973-74, turnovers before 1977-78)."))

    # ---- visualizations: every chart for him, in one place
    _h("Visualizations")
    labels = [season_short(s) for s in seasons]
    lg = d.get("lg") or {}
    modern = [s for s in seasons if s >= "1996-97"]
    tabs = ["Career Arc", "Percentiles", "Scoring & Shooting"] + (["Shot Charts", "Game Log"] if modern else []) + (["Similar Careers"] if d.get("sim") else []) + ["Compare", "More Charts"]
    view = _seg("Chart:", tabs, "dbx_p_view", "Career Arc")
    stat_opts = ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TOV", "MIN", "FG%", "3P%", "FT%", "TS%", "PPS", "PRA", "STOCKS"] + (["PER", "WS", "WS/48", "BPM", "VORP"] if d.get("advc") else [])
    if view == "Career Arc":
        v1, v2 = st.columns([2, 2])
        with v1:
            stat = st.selectbox("Stat:", stat_opts, format_func=lambda k: STAT_NAMES.get(k, k), key="dbx_p_stat")
        with v2:
            meas = _seg("Counted:", ["Per Game", "Per 36", "Totals"], "dbx_p_meas", "Per Game")
        rate = stat in RATE_STATS or stat in ADV2_NAMES
        vals = [(_derived(seasons_rows[s], meas if not rate else "Per Game") or {}).get(stat) for s in seasons]
        series = [(d["name"].split(" ")[-1], vals, GOLD, False)]
        if (meas == "Per Game" or rate) and any(lg.get(s, {}).get(stat) is not None for s in seasons):
            series.append(("Avg qualified player", [lg.get(s, {}).get(stat) for s in seasons], "#ECECEA", True))
        _html(f'<div class="dbx-legend"><span><i style="background:{GOLD}"></i>{esc(d["name"])}</span>'
              + ('<span><i style="background:#ECECEA;opacity:.6"></i>Average qualified player</span>' if len(series) > 1 else "")
              + "</div>")
        _html(_line_chart(labels, series, fmt="{:,.0f}" if meas == "Totals" and not rate else ("{:.2f}" if stat == "PPS" else "{:.1f}"),
                          y0=0 if not rate else None, marks=_award_marks(d.get("aw") or [], seasons)))
        _html(_award_legend(d.get("aw") or []))
        st.caption(f"{STAT_NAMES.get(stat, stat)} {'' if rate else meas.lower()} each season. Hover a season for its numbers, an icon for its award.")
    elif view == "Percentiles":
        ps = st.selectbox("Season:", list(reversed(seasons)), key="dbx_p_pctseason")
        pcts = (d.get("pct") or {}).get(ps) or {}
        pv = _derived(seasons_rows[ps], "Per Game")
        items = [(STAT_NAMES.get(k, k).replace(" made", "").replace("True shooting %", "True shooting"), pcts.get(k),
                  (f"{pv.get(k):.2f}" if k == "PPS" and pv.get(k) is not None else f"{pv.get(k):.1f}" if pv.get(k) is not None else "")) for k in
                 ["PTS", "REB", "AST", "STL", "BLK", "3PM", "TS%", "PPS", "FG%", "3P%", "FT%", "TOV"]]
        _html(_percentiles(items) or '<div class="dbx-note">Not enough players that season to compare.</div>')
        st.caption("Where his per-game numbers ranked among that season's qualified players (100 = the best; turnovers: fewer is better).")
    elif view == "Scoring & Shooting":
        two = [((num(seasons_rows[s][FGM]) or 0) - (num(seasons_rows[s][FG3M]) or 0)) * 2 for s in seasons]
        three = [(num(seasons_rows[s][FG3M]) or 0) * 3 for s in seasons]
        ft = [num(seasons_rows[s][FTM]) or 0 for s in seasons]
        st.markdown('<div class="dbx-eyebrow">Where his points came from</div>', unsafe_allow_html=True)
        _html(_stacked_bars(labels, [("2-pointers", two, "#8a7a4e"), ("3-pointers", three, GOLD), ("Free throws", ft, "#ECECEA")], height=260, pct=True))
        st.markdown('<div class="dbx-eyebrow" style="margin-top:18px">Shooting splits</div>', unsafe_allow_html=True)
        dv = [_derived(seasons_rows[s], "Per Game") for s in seasons]
        _html(_line_chart(labels, [("TS%", [x.get("TS%") for x in dv], GOLD, False), ("FG%", [x.get("FG%") for x in dv], "#ECECEA", False),
                                   ("3P%", [x.get("3P%") for x in dv], "#8fb3ff", False), ("FT%", [x.get("FT%") for x in dv], "#8D877D", True)], height=220))
        _html(f'<div class="dbx-legend"><span><i style="background:{GOLD}"></i>True shooting %</span><span><i style="background:#ECECEA"></i>FG%</span>'
              '<span><i style="background:#8fb3ff"></i>3P%</span><span><i style="background:#8D877D"></i>FT%</span></div>')
        st.markdown('<div class="dbx-eyebrow" style="margin-top:18px">Points per shot</div>', unsafe_allow_html=True)
        _html(_line_chart(labels, [("PPS", [x.get("PPS") for x in dv], GOLD, False),
                                   ("Avg qualified player", [lg.get(s_, {}).get("PPS") for s_ in seasons], "#ECECEA", True)], height=200, fmt="{:.2f}"))
    elif view == "Shot Charts":
        c1, c2 = st.columns([1.2, 2])
        with c1:
            ss = st.selectbox("Season:", list(reversed(modern)), key="dbx_p_shotseason")
        with c2:
            kind_ = _seg("Kind:", ["Shot Chart", "Heat Map", "Hex Map"], "dbx_p_shotkind", "Shot Chart")
        try:
            import visuals
            shots = _shots(d["id"], ss)
            if shots is None or shots.empty:
                st.info(f"No shots on record for {d['name']} in {ss}.")
            else:
                if kind_ == "Shot Chart":
                    fig = visuals.build_shot_chart(shots, GOLD)
                elif kind_ == "Heat Map":
                    fig = visuals.build_heat_map(shots, GOLD)
                else:
                    fig = visuals.build_hex_shot_chart(shots, _league_shots(ss), GOLD)
                fig = fig[0] if isinstance(fig, tuple) else fig
                made = int(shots["SHOT_MADE_FLAG"].sum()) if "SHOT_MADE_FLAG" in shots else 0
                _html(_zoomable_img(_png_uri(fig), f"{d['name']} {ss} {kind_}"))
                st.caption(f"{len(shots):,} shots, {made:,} made ({100.0 * made / max(1, len(shots)):.1f}%), {ss} regular season. "
                           f"Click the chart to see it bigger.")
        except Exception as e:  # noqa: BLE001
            st.warning(f"The NBA's shot data couldn't be loaded right now ({type(e).__name__}). Try again in a moment.")
    elif view == "Game Log":
        c1, c2 = st.columns([1.2, 2])
        with c1:
            gs = st.selectbox("Season:", list(reversed(modern)), key="dbx_p_glseason")
        with c2:
            gstat = st.selectbox("Stat:", ["PTS", "REB", "AST", "STL", "BLK", "FG3M", "TOV", "MIN", "PLUS_MINUS", "FG_PCT", "PPS"],
                                 format_func=lambda k: {"FG3M": "3-pointers made", "PLUS_MINUS": "Plus/minus", "FG_PCT": "Field goal %",
                                                        "PPS": "Points per shot"}.get(k, STAT_NAMES.get(k, k)), key="dbx_p_glstat")
        try:
            gl = _game_log(d["id"], gs)
            if gl is None or gl.empty:
                st.info("No games on record that season.")
            else:
                gl = gl.iloc[::-1].reset_index(drop=True)
                if gstat == "PPS":
                    vals = [(p_ / a_ if a_ else None) for p_, a_ in zip(gl["PTS"], gl["FGA"])]
                else:
                    vals = [float(v) * (100 if gstat == "FG_PCT" and float(v) <= 1 else 1) if v == v else None for v in gl[gstat]]
                labs = [str(x)[:6] for x in gl.get("GAME_DATE", range(len(vals)))]
                avg = [v for v in vals if v is not None]
                avg = sum(avg) / len(avg) if avg else None
                _html(_line_chart(labs, [(gstat, vals, GOLD, False), ("Season average", [avg] * len(vals), "#ECECEA", True)],
                                  height=230, fmt="{:.2f}" if gstat == "PPS" else "{:.0f}"))
                st.caption(f"Every game of {gs}, in order; dashed line: his average.")
        except Exception as e:  # noqa: BLE001
            st.warning(f"The NBA's game log couldn't be loaded right now ({type(e).__name__}).")
    elif view == "Similar Careers":
        _table(["Player", "Alike", "Win shares", "Seasons"], [[headshot(x[0], "dbx-face-s") + link(f"players/{x[2]}", esc(x[1])), f"{x[3]:.0f}%", f1(x[4]), fi(x[5])]
                                                              for x in d["sim"]], left=(0,))
        st.caption("Careers of the same shape: each player's seasons lined up from best to worst by win shares and compared. It says who was worth as "
                   "much for as long, not who played alike.")
    elif view == "Compare":
        idx = index() or {}
        labels_, paths = _player_options(idx)
        c1, c2 = st.columns([2, 1.4])
        with c1:
            other = st.selectbox("Compare with:", labels_, index=None, placeholder="Type a player's name", key="dbx_p_cmp")
        with c2:
            cstat = st.selectbox("Stat:", stat_opts, format_func=lambda k: STAT_NAMES.get(k, k), key="dbx_p_cmpstat")
        if other:
            o = page(paths[other])
            if o:
                def arc(pdata):
                    rows_ = {}
                    for r in pdata.get("rs") or []:
                        if r[ABBR] == "TOT" or r[SEASON] not in rows_:
                            rows_[r[SEASON]] = r
                    return [(_derived(rows_[s_], "Per Game") or {}).get(cstat) for s_ in sorted(rows_)]
                a1, a2 = arc(d), arc(o)
                n_ = max(len(a1), len(a2))
                labs = [f"Yr {i + 1}" for i in range(n_)]
                _html(f'<div class="dbx-legend"><span><i style="background:{GOLD}"></i>{esc(d["name"])}</span><span><i style="background:#8fb3ff"></i>{esc(o["name"])}</span></div>')
                _html(_line_chart(labs, [(d["name"], a1 + [None] * (n_ - len(a1)), GOLD, False), (o["name"], a2 + [None] * (n_ - len(a2)), "#8fb3ff", False)],
                                  fmt="{:.2f}" if cstat == "PPS" else "{:.1f}"))
                st.caption(f"{STAT_NAMES.get(cstat, cstat)} per game by year of their careers (year 1 = rookie season).")
        else:
            st.caption("Pick a player to put their careers side by side, year by year.")
    else:
        st.caption("Every Search by Player chart for him - shot charts, heat maps, trends, radars, league comparisons - for any season "
                   "since 1996-97, opened in Search by Player with him already picked.")
        try:
            from stats_config import VIZ_CATEGORIES
        except Exception:  # noqa: BLE001
            VIZ_CATEGORIES = {"Court": ["Shot Chart"]}
        m1, m2, m3 = st.columns([1.3, 1.6, 1])
        with m1:
            cat = st.selectbox("Category:", list(VIZ_CATEGORIES), key="dbx_p_vcat")
        with m2:
            vz = st.selectbox("Chart:", list(VIZ_CATEGORIES[cat]), key="dbx_p_viz")
        with m3:
            st.markdown('<div style="height:28px"></div>', unsafe_allow_html=True)
            if st.button("Open chart", key="dbx_p_open"):
                st.session_state["db_preset_player"] = d["name"]
                st.session_state["db_preset_slug"] = d["slug"]
                st.session_state["viz_category"] = cat
                st.session_state["viz_select"] = vz
                st.session_state["pending_nav_target"] = "Search by Player"
                st.rerun()
    return d["name"]


def _award_legend(aw):
    kinds = sorted({k for a in aw for k in [_award_kind(a[1], a[2])] if k}, key=PRIORITY.index)
    if not kinds:
        return ""
    return '<div class="dbx-legend">' + "".join(
        f'<span><svg width="14" height="14" viewBox="-7 -7 14 14" style="vertical-align:-2px;margin-right:5px">{_icon(k, 0, 0)}</svg>{esc(ICON_NAMES[k])}</span>'
        for k in kinds) + "</div>"


def _player_options(idx):
    rows = [r for r in idx.get("p", []) if r[6]]
    counts = {}
    for r in rows:
        counts[r[1]] = counts.get(r[1], 0) + 1
    labels, paths = [], {}
    for r in rows:
        lab = r[1] if counts[r[1]] == 1 else f"{r[1]} ({career_years(r[3], r[4], r[5])})"
        labels.append(lab)
        paths[lab] = f"players/{r[2]}"
    return labels, paths


def render_team_season(d):
    _css()
    s = d["season"]
    nav = []
    nav.append(link(f"teams/{d['slug']}/{d['prev']}", f"&larr; {esc(d['prev'])}") if d.get("prev") else "<span></span>")
    nav.append(link(f"teams/{d['slug']}", f"All {esc(d.get('franchise') or d['name'])} seasons"))
    nav.append(link(f"teams/{d['slug']}/{d['next']}", f"{esc(d['next'])} &rarr;") if d.get("next") else "<span></span>")
    _html(f'<div class="dbx-nav">{"".join(nav)}</div>')
    po = d.get("po") or ""
    sub = [f"<b>{d['w']}-{d['l']}</b>"]
    if d.get("seed"):
        sub.append(f"#{d['seed']} in the {esc(d.get('conf'))}")
    if d.get("gb"):
        sub.append(f"{d['gb']:g} games back")
    if po:
        sub.append(esc(po))
    chips = '<span class="dbx-chip">NBA Champions</span>' if d.get("champ") else ""
    _html(f'<div class="dbx-hero">{team_logo(d["tid"], d["abbr"], 92)}<div class="dbx-hero-t"><div class="dbx-eyebrow">'
          f'{link("seasons/" + s, esc(s) + " season", "dbx-a g")}</div><h1 class="dbx-name">{esc(d["name"])}</h1>'
          f'<div class="dbx-sub">{" &middot; ".join(sub)}</div><div class="dbx-chips">{chips}</div></div></div>')
    tm, rk, nteams = d.get("tm") or {}, d.get("rank") or {}, d.get("n") or 30

    def rtxt(k):
        return f"{rk[k]}{_ord(rk[k])} of {nteams}" if rk.get(k) else ""
    _tiles([("Points", f1(tm.get("PTS")), rtxt("PTS")), ("Allowed", f1((d.get("op") or {}).get("PTS")), ""),
            ("Off Rating", f1(tm.get("ORTG")), rtxt("ORTG")), ("Def Rating", f1(tm.get("DRTG")), rtxt("DRTG")),
            ("Net Rating", (("+" if (tm.get("NET") or 0) > 0 else "") + f1(tm.get("NET"))) if tm.get("NET") is not None else "&ndash;", rtxt("NET")),
            ("Pace", f1(tm.get("PACE")), rtxt("PACE"))], row=True)
    tab = _seg("Show:", ["Roster", "Schedule", "Splits", "Team Stats", "Visualizations"], "dbx_t_tab", "Roster")
    ros = d.get("roster") or []
    if tab == "Roster":
        mode = _seg("Measure:", ["Per Game", "Per 36", "Totals", "Advanced", "Impact"], "dbx_t_mode", "Per Game")
        cols = TABLE_COLS[mode]
        out = []
        for r in ros:
            rr = [s, d["tid"], d["abbr"]] + r[3:22] + r[22:24]
            v = _derived(rr, mode)
            name = (headshot(r[0], "dbx-face-s") + link(f"players/{r[2]}", esc(r[1]))) if r[2] else esc(r[1])
            out.append([name, fi(r[3]), fi(r[4]), fi(r[5])] + [_cell(k, v.get(k), mode) for k in cols])
        _table(["Player", "Age", "GP", "GS"] + cols, out, left=(0,))
        if mode == "Impact":
            st.caption(IMPACT_NOTE)
    elif tab == "Schedule":
        games = d.get("games") or []
        w = l_ = 0
        out = []
        for g in games:
            if g[9] == "R":
                w += g[6] == "W"
                l_ += g[6] == "L"
            opp = (link(f"teams/{g[3]}/{s}", esc(g[4])) if g[3] else esc(g[4]))
            out.append([esc(g[0]), ("vs " if g[5] else "@ ") + opp, f'<span class="{"w" if g[6] == "W" else "lo"}">{esc(g[6])}</span>',
                        f"{fi(g[7])}-{fi(g[8])}", f"{w}-{l_}" if g[9] == "R" else "Playoffs"])
        _table(["Date", "Opponent", "W/L", "Score", "Record"], out, left=(0, 1))
    elif tab == "Splits":
        _team_splits(d, s)
    elif tab == "Team Stats":
        x = d.get("x") or {}
        if x:
            sg = lambda v: ("+" if (v or 0) > 0 else "") + f"{v:.2f}" if v is not None else "&ndash;"  # noqa: E731
            _tiles([("Margin", sg(x.get("MOV")), "points a game"), ("Schedule", sg(x.get("SOS")), "opponents' rating"), ("Simple rating", sg(x.get("SRS")), "margin + schedule"),
                    ("Expected W-L", f"{x['PW']}-{x['PL']}" if x.get("PW") is not None else "&ndash;", "from points scored and allowed")], row=True)
        if x.get("eFG%") is not None:
            _h("The four factors")
            _table(["", "eFG%", "TOV%", "ORB% / DRB%", "FT per FGA"], [[esc(d["abbr"]), f1(x["eFG%"]), f1(x["TOV%"]), f1(x["ORB%"]), f"{x['FT/FGA']:.3f}"],
                                                                   ["Opponents", f1(x["O_eFG%"]), f1(x["O_TOV%"]), f1(x["DRB%"]), f"{x['O_FT/FGA']:.3f}"]], left=(0,))
            st.caption("What decides games: shooting, turnovers, rebounding, free throws. The rebound column is the share of available boards "
                       f"{esc(d['abbr'])} took: on offense in its own row, on defense in the opponents'.")
            _h("Every team stat")
        op = d.get("op") or {}
        keys = ["PTS", "REB", "OREB", "DREB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG%", "3PM", "3PA", "3P%", "FTM",
                "FTA", "FT%", "PPS", "PACE", "ORTG", "DRTG", "NET"]
        out = [[esc(k), f1(tm.get(k), 2 if k == "PPS" else 1), f1(op.get(k), 2 if k == "PPS" else 1) if k not in ("DRTG", "NET", "PACE") else "&ndash;",
                (f"{rk[k]}{_ord(rk[k])}" if rk.get(k) else "&ndash;")] for k in keys]
        _table(["Per game", d["abbr"], "Opponents", "League rank"], out, left=(0,))
        st.caption(f"League rank among the {nteams} teams that season (1st = best; for fouls, turnovers and defensive "
                   "rating, fewest is best).")
    else:
        games = [g for g in d.get("games") or [] if g[9] == "R" and g[7] is not None and g[8] is not None]
        if games:
            _h("Game-by-game margin")
            labels = [g[0][5:] for g in games]
            margins = [(g[7] or 0) - (g[8] or 0) for g in games]
            run, cum = 0, []
            for m in margins:
                run += m
                cum.append(run)
            _html(_line_chart(labels, [("Running margin", cum, GOLD, False)], height=230, fmt="{:+.0f}"))
            st.caption("The season's point differential, added up game by game: climbing = winning by more than losing.")
        if ros:
            _h("Who scored the points")
            top = sorted(ros, key=lambda r: -(r[21] or 0))[:10]
            _html(_bar_list([((headshot(r[0], "dbx-face-s") + link(f"players/{r[2]}", esc(r[1]))) if r[2] else esc(r[1]),
                              (r[21] or 0) / max(1, r[4] or 1)) for r in top]))
            st.caption("Points per game.")
        if rk:
            _h("League ranks")
            items = []
            for k, lab in [("ORTG", "Offense"), ("DRTG", "Defense"), ("NET", "Net rating"), ("PACE", "Pace"), ("PTS", "Points"),
                           ("3PM", "Threes made"), ("3P%", "3-point %"), ("FG%", "FG%"), ("PPS", "Points per shot"), ("REB", "Rebounds"), ("AST", "Assists"),
                           ("STL", "Steals"), ("BLK", "Blocks"), ("TOV", "Ball security")]:
                if rk.get(k):
                    items.append((lab, round(100 * (nteams - rk[k]) / max(1, nteams - 1)), f"{rk[k]}{_ord(rk[k])}"))
            _html(_percentiles(items))
    return f"{s} {d['name']}"


def _team_splits(d, s):
    """A team's record and scoring at home and away, by month, in close games and blowouts, after wins and losses, against each team."""
    G = [g for g in d.get("games") or [] if g[9] == "R" and g[7] is not None and g[8] is not None]
    if not G:
        st.caption("No games on record.")
        return
    G.sort(key=lambda g: str(g[0]))

    def row(name, L):
        w, n_ = sum(g[6] == "W" for g in L), len(L)
        mg = sum(g[7] - g[8] for g in L) / n_
        return [name, f"{w}-{n_ - w}", f"{100 * w / n_:.1f}", f1(sum(g[7] for g in L) / n_), f1(sum(g[8] for g in L) / n_), ("+" if mg > 0 else "") + f1(mg)]
    head = ["Split", "W-L", "Win %", "PTS", "Allowed", "Margin"]
    sets = [("All games", G), ("Home", [g for g in G if g[5]]), ("Road", [g for g in G if not g[5]]),
            ("Decided by 3 or fewer", [g for g in G if abs(g[7] - g[8]) <= 3]), ("Decided by 10 or more", [g for g in G if abs(g[7] - g[8]) >= 10]),
            ("After a win", [b for a, b in zip(G, G[1:]) if a[6] == "W"]), ("After a loss", [b for a, b in zip(G, G[1:]) if a[6] == "L"]),
            ("Last 10", G[-10:])]
    _table(head, [row(n_, L) for n_, L in sets if L], left=(0,))
    best = {"W": 0, "L": 0}
    run, last = 0, None
    for g in G:
        run = run + 1 if g[6] == last else 1
        last = g[6]
        best[last] = max(best.get(last, 0), run)
    st.caption(f"Longest winning streak: {best['W']}. Longest losing streak: {best['L']}.")
    _h("By month")
    names = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    months = {}
    for g in G:
        months.setdefault(str(g[0])[:7], []).append(g)
    _table(["Month"] + head[1:], [row(names[int(m[5:7])], L) for m, L in months.items() if m[5:7].isdigit()], left=(0,))
    _h("Against each team")
    opp = {}
    for g in G:
        opp.setdefault((g[4], g[3]), []).append(g)
    _table(["Opponent"] + head[1:], [row(link(f"teams/{sl}/{s}", esc(ab)) if sl else esc(ab), L) for (ab, sl), L in sorted(opp.items())], left=(0,))


def _ord(n_):
    n_ = int(n_)
    return "th" if 10 <= n_ % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n_ % 10, "th")


def render_franchise(d):
    _css()
    _html(f'<div class="dbx-hero">{team_logo(d["tid"], d["abbr"], 92)}<div class="dbx-hero-t"><div class="dbx-eyebrow">'
          f'Franchise history &middot; {esc(d["seasons"][0][0] if d.get("seasons") else "")}&ndash;{esc(d["seasons"][-1][0] if d.get("seasons") else "")}</div>'
          f'<h1 class="dbx-name">{esc(d["name"])}</h1><div class="dbx-sub"><b>{d["w"]}-{d["l"]}</b> all-time &middot; '
          f'{d.get("titles", 0)} championship{"s" if d.get("titles") != 1 else ""}</div></div></div>')
    rows = d.get("seasons") or []
    labels = [season_short(r[0]) for r in rows]
    winp = [round(100.0 * r[3] / max(1, r[3] + r[4]), 1) for r in rows]
    marks = {i: ["champ"] for i, r in enumerate(rows) if r[10]}
    _h("Every season")
    _html(_line_chart(labels, [("Win %", winp, GOLD, False)], height=220, y0=0, fmt="{:.0f}", marks=marks))
    st.caption("Winning percentage each season; championship seasons marked.")
    out = []
    for r in reversed(rows):
        name = link(f"teams/{d['slug']}/{r[0]}", esc(r[0])) + ('<span class="tag">Title</span>' if r[10] else "")
        out.append([name, esc(r[1]), f"{r[3]}-{r[4]}", f"{100.0 * r[3] / max(1, r[3] + r[4]):.1f}", esc(r[5] or ""),
                    f1(r[6]), f1(r[7]), ("+" if (r[8] or 0) > 0 else "") + f1(r[8]) if r[8] is not None else "&ndash;"])
    _table(["Season", "Team", "W-L", "Win %", "Playoffs", "PTS", "Allowed", "Net"], out, left=(0, 1, 4))
    lead = d.get("leaders") or {}
    if lead:
        _h("Franchise leaders")
        cols = st.columns(3)
        for c, (k, lab) in zip(cols, [("PTS", "Points"), ("REB", "Rebounds"), ("AST", "Assists")]):
            with c:
                st.markdown(f'<div class="dbx-eyebrow">{lab}</div>', unsafe_allow_html=True)
                _html(_bar_list([(link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1]), x[3]) for x in lead.get(k, [])], fmt="{:,.0f}"))
    return d["name"]


def render_team_landing(idx):
    _html('<div class="dbx-center"><div class="dbx-eyebrow">Team Stats</div><h1 class="dbx-name">Every franchise, every season</h1>'
          '<div class="dbx-sub">Pick a team for its full history - then any season for its roster, schedule and stats - or a season '
          'for its standings, leaders and awards.</div></div>')
    teams = idx.get("t") or []
    cur = idx.get("cur")
    now = [t for t in teams if t[5] == cur] or teams
    gone = [t for t in teams if t not in now]
    _h("Current teams")
    _html('<div class="dbx-grid">' + "".join(
        link(f"teams/{t[2]}", f'{team_logo(t[0], t[3], 56)}<span>{esc(t[1])}</span><small>since {esc(t[4][:4])}</small>', "dbx-a dbx-card")
        for t in sorted(now, key=lambda t: t[1])) + "</div>")
    _h("Seasons")
    seasons = list(reversed(idx.get("s") or []))
    _html('<div class="dbx-chipgrid">' + "".join(link(f"seasons/{x}", esc(x), "dbx-a dbx-yr") for x in seasons) + "</div>")
    if gone:
        _h("Franchises of the past")
        _html('<div class="dbx-grid">' + "".join(
            link(f"teams/{t[2]}", f'{team_logo(t[0], t[3], 44)}<span>{esc(t[1])}</span><small>{esc(t[4][:4])}&ndash;{esc(t[5][:4])}</small>', "dbx-a dbx-card")
            for t in sorted(gone, key=lambda t: t[4])) + "</div>")


# ------------------------------------------------------------------------------------------------ Season Stats
def _bbref_tab(tab, s):
    d = bbref(s) or {}
    if tab == "Coaches":
        _table(["Coach", "Team", "Season here", "Season overall", "W-L", "Career W-L", "Career W%", "Playoffs", "Career playoffs"],
               [[esc(r[0]), esc(r[1]), esc(r[2]), esc(r[3]), f"{r[4]}-{r[5]}", f"{r[6]}-{r[7]}", esc(r[8]), f"{r[9]}-{r[10]}" if r[9] else "&ndash;",
                 f"{r[11]}-{r[12]}" if r[11] else "&ndash;"] for r in d.get("coaches") or []], left=(0, 1))
    elif tab == "Referees":
        rows = sorted(d.get("referees") or [], key=lambda r: -float(r[1] or 0))
        _table(["Referee", "Games", "FGA", "FTA", "Fouls", "Points", "FTA vs avg", "Fouls vs avg", "Points vs avg", "Home W%"], [[esc(v) or "&ndash;" for v in r] for r in rows], left=(0,))
        st.caption("Both teams together, per game he worked. \"vs avg\": against the league's average game that season.")
    else:
        days = list(reversed(d.get("transactions") or []))
        q = (st.text_input("Find a player or team:", key="dbx_s_tx") or "").strip().lower()
        out = [[esc(day), esc(t)] for day, lines in days for t in lines if q in t.lower()]
        _table(["Date", "Transaction"], out[:150], left=(0, 1))
        if len(out) > 150:
            st.caption(f"The latest 150 of {len(out):,}. Search to find the rest.")
    _html(f'<div style="color:#8D877D;font-size:.8rem;margin-top:6px">Data: <a href="https://www.basketball-reference.com/leagues/NBA_{int(s[:4]) + 1}.html" '
          'target="_blank" rel="noopener">Basketball-Reference.com</a></div>')


def render_season(d, idx):
    _css()
    s = d["season"]
    seasons = (idx or {}).get("s") or [s]

    def pick_season():
        v = st.session_state.get("dbx_s_pick")
        if v:
            go(f"seasons/{v}")
    if st.session_state.get("dbx_s_pick") != s:
        st.session_state["dbx_s_pick"] = s
    st.selectbox("Season:", list(reversed(seasons)), key="dbx_s_pick", on_change=pick_season)
    champ = d.get("champ")
    mvp = next((a for a in d.get("awards") or [] if a[0] == "NBA Most Valuable Player"), None)
    sub = []
    if champ:
        sub.append("Champion: " + link(f"teams/{champ[2]}/{s}", esc(champ[1]), "dbx-a g"))
    if mvp:
        sub.append("MVP: " + (link(f"players/{mvp[4]}", esc(mvp[3]), "dbx-a g") if mvp[4] else esc(mvp[3])))
    _html(f'<div class="dbx-hero"><div class="dbx-hero-t"><div class="dbx-eyebrow">NBA season</div><h1 class="dbx-name">{esc(s)}</h1>'
          f'<div class="dbx-sub">{" &middot; ".join(sub)}</div></div></div>')
    more_tabs = []
    if s in (bbref("index") or []):
        extra = bbref(s) or {}
        more_tabs = [t for t, k in (("Coaches", "coaches"), ("Transactions", "transactions"), ("Referees", "referees")) if extra.get(k)]
    tab = _seg("Show:", ["Standings", "Team Stats", "Leaders", "Awards", "League History"] + more_tabs + ["Visualizations"], "dbx_s_tab", "Standings")
    if tab == "Standings":
        rows = d.get("standings") or []
        groups = {}
        for r in rows:
            groups.setdefault(r[4] or "League", []).append(r)
        po = d.get("po") or {}
        for g, rs in groups.items():
            if len(groups) > 1:
                _h(f"{g}ern Conference" if g in ("East", "West") else g)
            out = []
            for i, r in enumerate(sorted(rs, key=lambda r: (r[10] or 99, -r[8]))):
                out.append([f"{i + 1}", team_logo(r[0], r[3], 24, "dbx-logo") + "&nbsp;&nbsp;" + link(f"teams/{r[2]}/{s}", esc(r[1])),
                            fi(r[6]), fi(r[7]), f"{r[8]:.3f}".lstrip("0"), ("&ndash;" if not r[9] else f"{r[9]:g}"),
                            esc(po.get(str(r[0]), "") or "")])
            _table(["#", "Team", "W", "L", "Pct", "GB", "Playoffs"], out, left=(1, 6))
    elif tab == "Team Stats":
        key = st.selectbox("Sort by:", ["NET", "SRS", "SOS", "ORTG", "DRTG", "PTS", "PPS", "REB", "AST", "3PM", "3P%", "FG%", "PACE"], key="dbx_s_sort",
                           format_func=lambda k: {"SRS": "Simple rating (margin + schedule)", "SOS": "Strength of schedule", "NET": "Net rating", "ORTG": "Offensive rating", "DRTG": "Defensive rating",
                                                  "PACE": "Pace"}.get(k, STAT_NAMES.get(k, k)))
        teams = sorted(d.get("teams") or [], key=lambda t: (t[6].get(key) is None, (t[6].get(key) or 0) * (1 if key == "DRTG" else -1)))
        cols = ["PTS", "REB", "AST", "STL", "BLK", "TOV", "FG%", "3PM", "3P%", "FT%", "PPS", "PACE", "ORTG", "DRTG", "NET", "SOS", "SRS"]
        out = [[team_logo(t[0], t[3], 22) + "&nbsp;&nbsp;" + link(f"teams/{t[2]}/{s}", esc(t[1])), f"{t[4]}-{t[5]}"]
               + [f1(t[6].get(k), 2 if k == "PPS" else 1) for k in cols] for t in teams]
        _table(["Team", "W-L"] + cols, out, left=(0,))
    elif tab == "Leaders":
        lead = d.get("leaders") or {}
        keys = [k for k in ["PTS", "REB", "AST", "STL", "BLK", "3PM", "FG%", "3P%", "FT%", "TS%", "MIN", "PER", "BPM", "WS", "VORP", "WS/48", "DRTG"] if lead.get(k)]
        for i in range(0, len(keys), 2):
            cs = st.columns(2)
            for c, k in zip(cs, keys[i:i + 2]):
                with c:
                    st.markdown(f'<div class="dbx-h">{esc(STAT_NAMES.get(k, k))}{" per game" if "%" not in k and k not in ADV2_NAMES else ""}</div>', unsafe_allow_html=True)
                    _html(_bar_list([((link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1])) + f' <small style="color:#8D877D">{esc(x[3])}</small>', x[4])
                                     for x in lead[k]], fmt="{:.3f}" if k == "WS/48" else "{:.1f}"))
        st.caption("Qualified players: 70% of the season's games (and enough makes for the percentages).")
    elif tab in more_tabs:
        _bbref_tab(tab, s)
    elif tab == "League History":
        H = d.get("hist") or []
        cols = ["Season", "PTS", "FGA", "FG%", "3PA", "3P%", "FTA", "FT%", "REB", "AST", "STL", "BLK", "TOV", "Pace", "Off Rtg"]
        pick = st.selectbox("Chart:", cols[1:], index=3, key="dbx_s_hist")
        i_ = cols.index(pick)
        _html(_line_chart([season_short(r[0]) for r in H], [("League average", [r[i_] for r in H], GOLD, False)], height=230, fmt="{:.1f}"))
        _table(cols, [[link(f"seasons/{r[0]}", esc(r[0]))] + [f1(v) for v in r[1:]] for r in reversed(H)], left=(0,),
               classes=[(["best"] * len(cols) if r[0] == s else [""] * len(cols)) for r in reversed(H)])
        st.caption(f"An average team's game, every season since {H[0][0] if H else ''}. Gold: {s}. Pace = possessions per 48 minutes; Off Rtg = points per 100 possessions.")
    elif tab == "Awards":
        aw = d.get("awards") or []
        if not aw:
            st.caption("No awards saved for this season yet.")
        order = [m[0] for m in MAJOR]
        groups = {}
        for a in aw:
            label = a[0] + (f" - {['First', 'Second', 'Third'][int(a[1]) - 1]} Team" if a[1] and str(a[1]).isdigit() and int(a[1]) <= 3 else "")
            groups.setdefault(label, []).append(a)
        for label in sorted(groups, key=lambda x: (order.index(x.split(" - ")[0]) if x.split(" - ")[0] in order else 99, x)):
            people = ", ".join((link(f"players/{a[4]}", esc(a[3])) if a[4] else esc(a[3])) + (f' <small style="color:#8D877D">{esc(a[5])}</small>' if a[5] else "")
                               for a in groups[label])
            _html(f'<div class="dbx-rank" style="grid-template-columns:230px 1fr"><div style="color:#D4AF37;font-weight:600">{esc(label.replace("NBA ", ""))}</div><div>{people}</div></div>')
    else:
        teams = d.get("teams") or []
        champ_id = (d.get("champ") or [None])[0]
        pts = [(t[6].get("ORTG"), t[6].get("DRTG"), f"{t[1]} ({t[4]}-{t[5]})", GOLD if t[0] == champ_id else "#C9C3B8", t[0] == champ_id)
               for t in teams]
        sc = _scatter(pts, "Offensive rating (points scored per 100 possessions)", "Defensive rating (lower = better)", invert_y=True)
        if sc:
            _h("Offense vs. defense")
            _html(sc)
            st.caption("Up and to the right = good at both. Dashed lines: league averages. The champion in gold.")
        else:
            pts = [(t[6].get("PTS"), (t[7] or {}).get("PTS"), f"{t[1]} ({t[4]}-{t[5]})", GOLD if t[0] == champ_id else "#C9C3B8", t[0] == champ_id)
                   for t in teams]
            _h("Points scored vs. allowed")
            _html(_scatter(pts, "Points per game", "Allowed per game (lower = better)", invert_y=True))
        dist = d.get("dist") or {}
        if dist.get("PTS"):
            _h("How scoring was spread")
            vals = dist["PTS"]
            bins = [0] * 12
            hi = max(vals) or 1
            for v in vals:
                bins[min(11, int(v / hi * 12))] += 1
            labels = [f"{hi * i / 12:.0f}-{hi * (i + 1) / 12:.0f}" for i in range(12)]
            _html(_line_chart(labels, [("Players", [float(b) for b in bins], GOLD, False)], height=200, y0=0, fmt="{:.0f}",
                              bars=([float(b) for b in bins], "#4A4740")))
            st.caption("Qualified players by points per game.")
    nav = []
    nav.append(link(f"seasons/{d['prev']}", f"&larr; {esc(d['prev'])}") if d.get("prev") else "<span></span>")
    nav.append(link(f"seasons/{d['next']}", f"{esc(d['next'])} &rarr;") if d.get("next") else "<span></span>")
    _html(f'<div class="dbx-nav" style="margin-top:14px">{"".join(nav)}</div>')
    return f"{s} NBA Season"


# ------------------------------------------------------------------------------------------------ Draft & Leaders
def render_leaders(d):
    _css()
    _html('<div class="dbx-eyebrow">All-time</div><h1 class="dbx-name">NBA Leaders</h1>')
    c1, c2 = st.columns([1.2, 2])
    with c1:
        stat = st.selectbox("Stat:", ["PTS", "REB", "AST", "STL", "BLK", "3PM", "GP", "MIN", "FG%", "3P%", "FT%", "TS%", "PPS"] + (["PER", "WS", "WS/48", "BPM", "VORP"] if (d.get("career") or {}).get("WS") else []),
                            format_func=lambda k: STAT_NAMES.get(k, k), key="dbx_l_stat")
    pct = "%" in stat
    kinds = (["Single season"] if pct else ["Career totals", "Career per game", "Single season", "Active players"])
    if stat in ("GP", "MIN"):
        kinds = ["Career totals", "Active players"]
    if stat == "PPS":
        kinds = ["Career", "Single season"]
    if stat in ("WS", "VORP"):
        kinds = ["Career totals", "Single season", "Active players"]
    if stat in ("PER", "BPM", "WS/48"):
        kinds = ["Career average", "Single season"]
    imp = stat in ADV2_NAMES
    with c2:
        kind = _seg("Kind:", kinds, default=kinds[0], key=f"dbx_l_kind_{kinds[0][-5:]}{len(kinds)}") or kinds[0]
    if kind == "Career totals":
        rows = [((link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1])) + f' <small style="color:#8D877D">{career_years(x[4], x[5], len(x) > 6 and x[6])}</small>', x[3])
                for x in (d.get("career") or {}).get(stat, [])[:50]]
        _html(_bar_list(rows, fmt="{:,.1f}" if imp else "{:,.0f}"))
        if imp:
            st.caption("From 1977-78 on: seasons before that aren't counted.")
    elif kind == "Career average":
        rows = [(link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1]), x[3]) for x in (d.get("career_pg") or {}).get(stat, [])[:50]]
        _html(_bar_list(rows, fmt="{:.3f}" if stat == "WS/48" else "{:.1f}"))
        st.caption("At least 15,000 minutes, from 1977-78 on.")
    elif kind == "Career per game":
        rows = [(link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1]), x[3]) for x in (d.get("career_pg") or {}).get(stat, [])[:50]]
        _html(_bar_list(rows))
        st.caption("At least 400 games.")
    elif kind == "Single season":
        rows = [((link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1])) + f' <small style="color:#8D877D">{esc(x[3])} {esc(x[5])}</small>', x[4])
                for x in (d.get("season") or {}).get(stat, [])[:50]]
        _html(_bar_list(rows, fmt="{:.2f}" if stat == "PPS" else "{:.3f}" if stat == "WS/48" else "{:.1f}"))
        st.caption(("Finished seasons, 1,500 minutes or more, from 1977-78 on." if imp else "Per game, qualified seasons.") + (" Points per shot: points / field goal attempts, at least 400 shots." if stat == "PPS" else ""))
    elif kind == "Career":
        rows = [(link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1]), x[3]) for x in (d.get("career_pg") or {}).get("PPS", [])[:50]]
        _html(_bar_list(rows, fmt="{:.2f}"))
        st.caption("Points per shot over a whole career (points / field goal attempts), at least 4,000 shots.")
    else:
        rows = [(link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1]), x[3]) for x in (d.get("active") or {}).get(stat, [])]
        _html(_bar_list(rows, fmt="{:,.1f}" if imp else "{:,.0f}"))
    return "NBA All-Time Leaders"


def render_draft(d):
    _css()
    years = d.get("years") or [d["year"]]

    def pick_year():
        v = st.session_state.get("dbx_d_pick")
        if v:
            go(f"draft/{v}")
    if st.session_state.get("dbx_d_pick") != d["year"]:
        st.session_state["dbx_d_pick"] = d["year"]
    st.selectbox("Draft:", list(reversed(years)), key="dbx_d_pick", on_change=pick_year)
    _html(f'<div class="dbx-eyebrow">NBA Draft</div><h1 class="dbx-name">{esc(d["year"])} Draft</h1>')
    picks = d.get("picks") or []
    tab = st.segmented_control("Show:", ["Picks", "How they turned out"], "dbx_d_tab", "Picks")
    if tab == "Picks":
        out = []
        for p in picks:
            name = (headshot(p[3], "dbx-face-s") + link(f"players/{p[5]}", esc(p[4]))) if p[5] else esc(p[4])
            team = link(f"teams/{p[8]}", esc(p[7])) if p[8] else esc(p[7])
            out.append([fi(p[2]), f"{fi(p[0])}-{fi(p[1])}", name, team, esc(p[9]), fi(p[10]) if p[10] else "&ndash;",
                        f1(p[11]) if p[10] else "&ndash;", f1(p[12]) if p[10] else "&ndash;", f1(p[13]) if p[10] else "&ndash;"])
        _table(["Pick", "Rd-Pk", "Player", "Team", "From", "GP", "PTS", "REB", "AST"], out, left=(2, 3, 4))
    else:
        played = [p for p in picks if p[10]]
        pts = [(float(p[2]), p[11], f"#{p[2]} {p[4]} ({p[11]} ppg, {p[10]} games)", GOLD, (p[11] or 0) >= 15) for p in played if p[11] is not None]
        _html(_scatter(pts, "Draft pick", "Career points per game"))
        st.caption("Every pick who played, by where he was taken and what he scored; the 15-points-a-game careers labeled.")
    nav = []
    nav.append(link(f"draft/{d['prev']}", f"&larr; {esc(d['prev'])}") if d.get("prev") else "<span></span>")
    nav.append(link(f"draft/{d['next']}", f"{esc(d['next'])} &rarr;") if d.get("next") else "<span></span>")
    _html(f'<div class="dbx-nav" style="margin-top:14px">{"".join(nav)}</div>')
    return f"{d['year']} NBA Draft"


# ------------------------------------------------------------------------------------------------ the page itself
def render(category):
    """Draws the Stats page for the sidebar's category. Returns (db path shown, its title) for the address."""
    path = clean_path(st.session_state.get("db_path"))
    if path and page_for(path) != category:
        path = ""
    idx = index()
    _css()
    _html('<div class="dbx-top"></div>')
    kind = path.split("/")[0] if path else ""
    # the search bar shows whose page this is (the full name that was picked, not what was typed)
    shown = ""
    if kind in ("players", "teams"):
        try:
            d0 = page(path) or {}
            shown = d0.get("name") or d0.get("team") or ""
            if d0.get("kind") == "team-season":
                shown = d0.get("team_name") or d0.get("name") or shown
        except Exception:  # noqa: BLE001
            shown = ""
    search_bar(shown)
    if kind == "players":
        d = page(path)
        if not d:
            _unavailable("that player's page")
            return path, None
        return path, render_player(d)
    if kind == "teams":
        d = page(path)
        if not d:
            _unavailable("that team's page")
            return path, None
        return path, (render_team_season(d) if d.get("kind") == "team-season" else render_franchise(d))
    if kind == "seasons":
        d = page(path)
        if not d:
            _unavailable("that season")
            return path, None
        return path, render_season(d, idx)
    if kind == "draft":
        d = page(path)
        if not d:
            _unavailable("that draft")
            return path, None
        return path, render_draft(d)
    if kind == "leaders":
        d = page("leaders")
        if not d:
            _unavailable("the leaders")
            return path, None
        return path, render_leaders(d)
    if not idx:
        _unavailable("the Database")
        return "", None
    if category == "Player Stats":
        render_player_landing(idx)
    else:
        render_team_landing(idx)
    return "", None


def render_player_landing(idx):
    """Player Stats: the search, then the all-time leaders and every draft (Draft & Leaders)."""
    _html('<div class="dbx-center"><div class="dbx-eyebrow">Player Stats</div><h1 class="dbx-name">Every player, every season</h1>'
          '<div class="dbx-sub">Career stats for everyone who has played in the NBA since 1946-47, with charts for every career. '
          'Search above, or start with the leaders and the drafts.</div></div>')
    _h("All-Time Leaders")
    d = page("leaders")
    if d:
        cols = st.columns(3)
        for c, (k, lab) in zip(cols, [("PTS", "Points"), ("REB", "Rebounds"), ("AST", "Assists")]):
            with c:
                st.markdown(f'<div class="dbx-eyebrow">{lab}</div>', unsafe_allow_html=True)
                _html(_bar_list([((link(f"players/{x[2]}", esc(x[1])) if x[2] else esc(x[1])), x[3]) for x in (d.get("career") or {}).get(k, [])[:10]],
                                fmt="{:,.0f}"))
        _html('<div style="margin-top:10px">' + link("leaders", "Every leaderboard: career, per game, single seasons, active players &rarr;", "dbx-a g") + "</div>")
    _h("Drafts")
    years = list(reversed((idx or {}).get("d") or []))
    if years:
        _html('<div class="dbx-chipgrid">' + "".join(link(f"draft/{y}", esc(y), "dbx-a dbx-yr") for y in years) + "</div>")


# ------------------------------------------------------------------------------------------------ Home: the search bar
def home_search_html(origin="", value=""):
    """The glowing gold search bar for the dashboard's Home: types and deletes "LeBron James" -> "Michael Jordan" ->
    "Boston Celtics" until clicked; suggestions from /db/index.json; a player opens his page, a team its seasons."""
    return """
<div id="hs"><div class="bar"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4.2-4.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
<input id="q" type="text" autocomplete="off" spellcheck="false" aria-label="Search players and teams"><span id="ph"></span></div><div id="sg" role="listbox"></div></div>
<style>
html,body{margin:0;background:transparent;font-family:"Source Sans","Source Sans Pro",Helvetica Neue, Helvetica, Arial, sans-serif;overflow:hidden}
#hs{padding:18px 14px 16px}
.bar{position:relative;display:flex;align-items:center;gap:12px;height:56px;padding:0 20px;border-radius:999px;background:rgba(212,175,55,.03);
 box-shadow:0 0 14px rgba(212,175,55,.3),0 0 26px rgba(212,175,55,.1),inset 0 0 14px rgba(212,175,55,.08);animation:gl 3.2s ease-in-out infinite}
.bar:before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.5px;pointer-events:none;
 background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
 -webkit-mask-composite:xor;mask-composite:exclude}
@keyframes gl{50%{box-shadow:0 0 18px rgba(245,211,112,.46),0 0 30px rgba(212,175,55,.16),inset 0 0 18px rgba(212,175,55,.12)}}
.bar svg{width:21px;height:21px;color:#F5D370;flex:none}
#q{flex:1;height:100%;border:0;outline:0;background:transparent;color:#fff;font-size:18px;caret-color:#F5D370}
#ph{position:absolute;left:53px;top:50%;transform:translateY(-50%);pointer-events:none;color:#8D877D;font-size:18px;white-space:nowrap}
#ph:after{content:"";display:inline-block;width:1.5px;height:20px;background:#F5D370;margin-left:2px;vertical-align:-4px;animation:bl 1s steps(1) infinite}
@keyframes bl{50%{opacity:0}}
#sg{margin:10px 12px 0;border-radius:14px;overflow:hidden;border:1px solid #2a2823;background:#0f0f0d;display:none}
#sg.on{display:block}
.it{display:flex;align-items:center;gap:12px;padding:9px 14px;cursor:pointer;color:#ececea;font-size:15px}
.it small{color:#8D877D;margin-left:auto;font-size:12px}
.it .k{font:700 9.5px/1 sans-serif;letter-spacing:.12em;color:#D4AF37;width:44px}
.pc{flex:none;width:36px;height:36px;border-radius:50%;overflow:hidden;background:#221f19;margin:-3px 0}.pc img{width:100%;height:100%;object-fit:cover;object-position:50% 0;display:block}.pc.t{background:none;border-radius:0}.pc.t img{object-fit:contain}
.it.on,.it:hover{background:#1a1913}
</style>
<script>
(function(){
 var q=document.getElementById('q'),ph=document.getElementById('ph'),sg=document.getElementById('sg'),bar=document.querySelector('.bar');
 var ORIGIN=__ORIGIN__||location.origin; if(!/^https?:/.test(ORIGIN)) ORIGIN='https://www.bradley-analytics.com';
 var words=['LeBron James','Michael Jordan','Boston Celtics'],wi=0,ci=0,del=false,typing=true,tm=null;
 function tick(){ if(!typing){ph.textContent='';return;} var w=words[wi];
   if(!del){ci++; ph.textContent=w.slice(0,ci); if(ci>=w.length){del=true; tm=setTimeout(tick,1500); return;} tm=setTimeout(tick,85+Math.random()*60);}
   else {ci--; ph.textContent=w.slice(0,ci); if(ci<=0){del=false; wi=(wi+1)%words.length; tm=setTimeout(tick,380); return;} tm=setTimeout(tick,40);} }
 var INIT=__INIT__;
 if(INIT){ q.value=INIT; typing=false; ph.textContent=''; ph.style.display='none'; } else tick();
 var idx=null,items=[],sel=-1;
 function load(){ if(idx) return Promise.resolve(idx); return fetch(ORIGIN+'/db/index.json').then(function(r){return r.json();}).then(function(d){idx=d;return d;}).catch(function(){return null;}); }
 function norm(s){return String(s||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();}
 function fit(){ try{ var f=window.frameElement; if(f){ var h=(document.getElementById('hs').offsetHeight+4)+'px'; f.style.height=h; f.setAttribute('height',parseInt(h));
   for(var el=f.parentElement,k=0;el&&k<3;el=el.parentElement,k++){ if(el.style&&el.style.height){ el.style.height=h; el.style.flex='0 0 '+h; } } } }catch(e){} }
 function show(){ var t=norm(q.value.trim()); sel=-1; if(!t||!idx){sg.classList.remove('on'); sg.innerHTML=''; fit(); return;}
   var teams=(idx.t||[]).filter(function(x){return norm(x[1]).indexOf(t)>=0 || norm(x[3])===t;}).slice(0,3).map(function(x){return {k:'TEAM',id:x[0],n:x[1],s:x[4].slice(0,4)+'-'+x[5].slice(0,4),p:'teams/'+x[2]};});
   var pl=[]; var ps=idx.p||[];
   for(var i=0;i<ps.length && pl.length<40;i++){ var x=ps[i]; if(!x[6]) continue; var n=norm(x[1]); if(n.indexOf(t)===0 || n.indexOf(' '+t)>=0) pl.push(x); }
   pl.sort(function(a,b){ return (norm(b[1]).indexOf(t)===0)-(norm(a[1]).indexOf(t)===0) || (b[5]-a[5]) || (b[4]-b[3])-(a[4]-a[3]); });
   items=teams.concat(pl.slice(0,7).map(function(x){return {k:'PLAYER',id:x[0],n:x[1],s:x[3]+'-'+(x[5]?'present':(+x[4]+1)),p:'players/'+x[2]};}));
   sg.innerHTML=items.map(function(it,i){return '<div class="it" data-i="'+i+'"><span class="k">'+it.k+'</span><span class="pc '+(it.k==='TEAM'?'t':'p')+'"><img alt="" src="'+(it.k==='TEAM'?((window.parent.BALogos&&window.parent.BALogos.id(it.id))||(window.BALogos&&window.BALogos.id(it.id))||'https://cdn.nba.com/logos/nba/'+it.id+'/global/L/logo.svg'):'https://cdn.nba.com/headshots/nba/latest/260x190/'+it.id+'.png')+'" onerror="this.style.visibility=\\'hidden\\'"></span>'+it.n.replace(/[<&]/g,'')+'<small>'+it.s+'</small></div>';}).join('');
   sg.classList.toggle('on',items.length>0); fit(); }
 function open(it){ if(!it) return; try{ if(window.parent && window.parent.BADash && window.parent.BADash.dbNav){ window.parent.BADash.dbNav(it.p); return; } }catch(e){}
   window.top.location.href='https://www.bradley-analytics.com/'+it.p; }
 q.addEventListener('focus',function(){typing=false; clearTimeout(tm); ph.textContent=''; ph.style.display='none'; if(INIT && q.value===INIT) q.select(); load().then(show);});
 q.addEventListener('blur',function(){ setTimeout(function(){ if(!q.value){ typing=true; ph.style.display=''; ci=0; del=false; tick(); } sg.classList.remove('on'); fit(); },180); });
 q.addEventListener('input',function(){ load().then(show); });
 q.addEventListener('keydown',function(e){ if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); sel=Math.max(0,Math.min(items.length-1,sel+(e.key==='ArrowDown'?1:-1)));
   [].forEach.call(sg.children,function(c,i){c.classList.toggle('on',i===sel);}); }
   else if(e.key==='Enter'){ open(items[sel>=0?sel:0]); } });
 sg.addEventListener('mousedown',function(e){ var el=e.target.closest('.it'); if(el){ e.preventDefault(); open(items[+el.getAttribute('data-i')]); } });
 fit();
})();
</script>
""".replace("__ORIGIN__", json.dumps(origin or "")).replace("__INIT__", json.dumps(value or ""))
