"""Saves the NBA's all-time stats for the website's Database pages (players, teams, seasons, the draft), from the
NBA's stats site, into a folder that is kept on the repo's "database" branch. Run by .github/workflows/database.yml:
the first run fills in everything it can within its time budget (run it again until it says "complete"), every
night after that it only refreshes this season (its games, standings, and the players playing now).

    python3 scripts/fetch_database.py <folder> [--minutes 300]

What is saved (JSON, compact):
  meta.json            every player who ever played (id, name, first and last season, active), every draft pick
  players/<id>.json    one player: his career, season by season (regular season and playoffs), bio and awards
  seasons/<s>.json     one season: every team's game log (regular season and playoffs) and the standings

stats.nba.com only answers some servers: the requests go through the proxies in the NBA_PROXY_URL secret (comma
separated), the same ones the website's server uses. Standard library only.
"""
import concurrent.futures as cf
import datetime as dt
import json
import os
import random
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36",
           "Referer": "https://www.nba.com/", "Origin": "https://www.nba.com", "Accept": "application/json, text/plain, */*",
           "Accept-Language": "en-US,en;q=0.9", "x-nba-stats-origin": "stats", "x-nba-stats-token": "true"}
BASE = "https://stats.nba.com/stats/"
FIRST_SEASON = 1946
CAREER_COLS = ["SEASON_ID", "TEAM_ID", "TEAM_ABBREVIATION", "PLAYER_AGE", "GP", "GS", "MIN", "FGM", "FGA", "FG3M", "FG3A",
               "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TOV", "PF", "PTS"]
LOG_COLS = ["TEAM_ID", "TEAM_ABBREVIATION", "TEAM_NAME", "GAME_ID", "GAME_DATE", "MATCHUP", "WL", "MIN", "FGM", "FGA", "FG3M",
            "FG3A", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TOV", "PF", "PTS", "PLUS_MINUS"]
STAND_COLS = ["TeamID", "TeamCity", "TeamName", "Conference", "Division", "PlayoffRank", "DivisionRank", "WINS", "LOSSES",
              "WinPCT", "ClinchIndicator"]
WEEK = 7 * 86400


def season_name(y):
    return f"{y}-{str(y + 1)[2:]}"


def current_start_year(today=None):
    today = today or dt.date.today()
    return today.year if today.month >= 9 else today.year - 1


# ------------------------------------------------------------------------------------------------ the NBA stats site
SITE_ROUTE = os.environ.get("NBA_VIA", "https://www.bradley-analytics.com/nba/stats/")


class Nba:
    """Asks the website's own server first (it reaches stats.nba.com straight from Cloudflare, and keeps answers in
    its cache), then each proxy in NBA_PROXY_URL, then stats.nba.com directly."""
    def __init__(self):
        raw = os.environ.get("NBA_PROXY_URL", "") + "," + os.environ.get("NBA_PROXY_URLS", "")
        self.proxies = [p.strip() for p in raw.replace("\n", ",").split(",") if p.strip()]
        self.routes = ([("site", None)] if SITE_ROUTE else []) + [("proxy", p) for p in self.proxies] + [("direct", None)]
        self.dead = {}
        self.lock = threading.Lock()
        self.calls = self.fails = 0
        self.last_errors = []

    def _opener(self, proxy):
        if not proxy:
            return urllib.request.build_opener()
        return urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))

    def get(self, endpoint, params, tries=6):
        query = urllib.parse.urlencode(params)
        last = None
        for attempt in range(tries):
            with self.lock:
                live = [r for r in self.routes if self.dead.get(r, 0) < time.time()] or self.routes
                route = live[0] if live[0][0] == "site" or attempt == 0 else random.choice(live)
                self.calls += 1
            kind, proxy = route
            try:
                if kind == "site":
                    req = urllib.request.Request(SITE_ROUTE + endpoint + "?" + query,
                                                 headers={"User-Agent": "BradleyAnalytics-Database/1.0", "Accept": "application/json"})
                    opener = urllib.request.build_opener()
                else:
                    req = urllib.request.Request(BASE + endpoint + "?" + query, headers=HEADERS)
                    opener = self._opener(proxy)
                with opener.open(req, timeout=50) as r:
                    return json.loads(r.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                last = e
                if e.code in (400, 404):
                    raise RuntimeError(f"{endpoint}: {e}")
            except Exception as e:  # noqa: BLE001
                last = e
            with self.lock:
                self.fails += 1
                self.dead[route] = time.time() + (30 if kind != "site" else 8)
                if len(self.last_errors) < 12:
                    self.last_errors.append(f"{kind}: {str(last)[:120]}")
            time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"{endpoint}: {last}")


def result(data, name=None, index=0):
    sets = data.get("resultSets") or data.get("resultSet") or []
    if isinstance(sets, dict):
        sets = [sets]
    rs = next((s for s in sets if s.get("name") == name), None) if name else None
    rs = rs or (sets[index] if len(sets) > index else {"headers": [], "rowSet": []})
    return rs.get("headers") or [], rs.get("rowSet") or []


def pick(headers, rows, cols):
    idx = [headers.index(c) if c in headers else None for c in cols]
    return [[(r[i] if i is not None else None) for i in idx] for r in rows]


# ------------------------------------------------------------------------------------------------ files
def load(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def save(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


# ------------------------------------------------------------------------------------------------ the pieces
def fetch_meta(nba, folder, cur):
    meta = load(os.path.join(folder, "meta.json"), {}) or {}
    h, rows = result(nba.get("commonallplayers", {"IsOnlyCurrentSeason": 0, "LeagueID": "00", "Season": season_name(cur)}))
    players = []
    for r in pick(h, rows, ["PERSON_ID", "DISPLAY_FIRST_LAST", "FROM_YEAR", "TO_YEAR", "ROSTERSTATUS", "TEAM_ID", "GAMES_PLAYED_FLAG"]):
        pid, name, fy, ty, status, tid, played = r
        try:
            fy, ty = int(fy), int(ty)
        except (TypeError, ValueError):
            continue
        if played == "N" and not status:
            continue
        players.append([int(pid), (name or "").strip(), fy, ty, 1 if status else 0, int(tid or 0)])
    if len(players) > 1000:
        meta["players"] = players
    try:
        h, rows = result(nba.get("drafthistory", {"LeagueID": "00"}))
        draft = pick(h, rows, ["SEASON", "ROUND_NUMBER", "ROUND_PICK", "OVERALL_PICK", "PERSON_ID", "PLAYER_NAME", "TEAM_ID",
                               "TEAM_CITY", "TEAM_NAME", "TEAM_ABBREVIATION", "ORGANIZATION", "ORGANIZATION_TYPE"])
        if len(draft) > 1000:
            meta["draft"] = draft
    except Exception as e:  # noqa: BLE001
        print("The draft couldn't be read:", e)
    meta["updated"] = dt.datetime.utcnow().isoformat(timespec="seconds") + "Z"
    save(os.path.join(folder, "meta.json"), meta)
    return meta


def fetch_season(nba, folder, y):
    s = season_name(y)
    out = {"season": s}
    for key, kind in (("rs", "Regular Season"), ("po", "Playoffs")):
        h, rows = result(nba.get("leaguegamelog", {"Counter": 0, "Direction": "ASC", "LeagueID": "00", "PlayerOrTeam": "T",
                                                   "Season": s, "SeasonType": kind, "Sorter": "DATE"}))
        out[key] = pick(h, rows, LOG_COLS)
    try:
        h, rows = result(nba.get("leaguestandingsv3", {"LeagueID": "00", "Season": s, "SeasonType": "Regular Season"}))
        out["standings"] = pick(h, rows, STAND_COLS) if rows else None
    except Exception:  # noqa: BLE001 -- the oldest seasons have none: the pages count wins and losses instead
        out["standings"] = None
    if not out["rs"]:
        raise RuntimeError(f"{s}: no games")
    out["t"] = int(time.time())
    save(os.path.join(folder, "seasons", s + ".json"), out)
    return s


def fetch_player(nba, folder, prow, want_info):
    pid, name, fy, ty, active, _tid = prow
    path = os.path.join(folder, "players", f"{pid}.json")
    p = load(path, {}) or {}
    p.update({"id": pid, "name": name, "from": fy, "to": ty, "active": active})
    p.setdefault("t", {})
    d = nba.get("playercareerstats", {"PerMode": "Totals", "PlayerID": pid, "LeagueID": "00"})
    h, rows = result(d, "SeasonTotalsRegularSeason")
    p["rs"] = pick(h, rows, CAREER_COLS)
    h, rows = result(d, "SeasonTotalsPostSeason", 2)
    p["po"] = pick(h, rows, CAREER_COLS)
    p["t"]["career"] = int(time.time())
    if want_info or "info" not in p:
        try:
            h, rows = result(nba.get("commonplayerinfo", {"PlayerID": pid, "LeagueID": "00"}), "CommonPlayerInfo")
            if rows:
                r = dict(zip(h, rows[0]))
                p["info"] = {"pos": r.get("POSITION"), "height": r.get("HEIGHT"), "weight": r.get("WEIGHT"),
                             "born": (r.get("BIRTHDATE") or "")[:10], "school": r.get("SCHOOL"), "country": r.get("COUNTRY"),
                             "jersey": r.get("JERSEY"), "draft_year": r.get("DRAFT_YEAR"), "draft_round": r.get("DRAFT_ROUND"),
                             "draft_pick": r.get("DRAFT_NUMBER"), "exp": r.get("SEASON_EXP"),
                             "g75": r.get("GREATEST_75_FLAG") == "Y"}
            h, rows = result(nba.get("playerawards", {"PlayerID": pid}), "PlayerAwards")
            p["awards"] = pick(h, rows, ["SEASON", "DESCRIPTION", "ALL_NBA_TEAM_NUMBER", "TYPE", "TEAM"])
            p["t"]["info"] = int(time.time())
        except Exception as e:  # noqa: BLE001
            print(f"  {name}: bio/awards not read ({e})")
    save(path, p)
    return pid


def run(folder, minutes):
    t_end = time.time() + minutes * 60
    nba = Nba()
    cur = current_start_year()
    os.makedirs(folder, exist_ok=True)
    try:
        meta = fetch_meta(nba, folder, cur)
    except Exception as e:  # noqa: BLE001
        meta = load(os.path.join(folder, "meta.json"), None)
        print("The list of players couldn't be read:", e, "| recent errors:", nba.last_errors)
        if not meta:
            print("::error::The NBA's stats site couldn't be reached at all, so nothing was saved. "
                  "Check https://www.bradley-analytics.com/nba/debug and run this again.")
            sys.exit(1)
    players = meta.get("players") or []
    print(f"{len(players)} players, {len(meta.get('draft') or [])} draft picks")

    # the seasons: this one every run, the rest once (the latest finished one again for a while, for late fixes)
    have = {f[:-5] for f in os.listdir(os.path.join(folder, "seasons"))} if os.path.isdir(os.path.join(folder, "seasons")) else set()
    todo = [cur] + [y for y in range(cur - 1, FIRST_SEASON - 1, -1) if season_name(y) not in have]
    if season_name(cur - 1) in have:
        old = load(os.path.join(folder, "seasons", season_name(cur - 1) + ".json"), {}) or {}
        if time.time() - (old.get("t") or 0) > WEEK and dt.date.today().month in (6, 7, 8, 9, 10):
            todo.append(cur - 1)
    with cf.ThreadPoolExecutor(4) as pool:
        futs = {pool.submit(fetch_season, nba, folder, y): y for y in todo}
        for f in cf.as_completed(futs):
            try:
                print("season", f.result())
            except Exception as e:  # noqa: BLE001
                print("season", season_name(futs[f]), "failed:", e)

    # the players: everyone playing now (bio and awards once a week), then everyone not saved yet
    pdir = os.path.join(folder, "players")
    saved = {int(f[:-5]) for f in os.listdir(pdir) if f.endswith(".json")} if os.path.isdir(pdir) else set()
    active = [p for p in players if p[4] or p[3] >= cur]
    missing = [p for p in players if p[0] not in saved and not (p[4] or p[3] >= cur)]
    missing.sort(key=lambda p: -p[3])                      # the most recent first

    def info_due(p):
        old = load(os.path.join(pdir, f"{p[0]}.json"), {}) or {}
        return time.time() - (old.get("t", {}).get("info") or 0) > WEEK

    jobs = [(p, info_due(p)) for p in active] + [(p, True) for p in missing]
    done = failed = 0
    with cf.ThreadPoolExecutor(5) as pool:
        pending = set()
        it = iter(jobs)
        while True:
            while len(pending) < 10 and time.time() < t_end:
                nxt = next(it, None)
                if nxt is None:
                    break
                pending.add(pool.submit(fetch_player, nba, folder, nxt[0], nxt[1]))
            if not pending:
                break
            fin, pending = cf.wait(pending, return_when=cf.FIRST_COMPLETED)
            for f in fin:
                try:
                    f.result()
                    done += 1
                except Exception as e:  # noqa: BLE001
                    failed += 1
                    print("player failed:", e)
            if done and done % 250 == 0:
                print(f"  {done} players saved")
    left = len(jobs) - done - failed
    complete = left <= 0 and failed == 0 and len(todo) >= 1
    print(f"{done} players saved, {failed} failed, {max(0, left)} left for the next run; {nba.calls} requests "
          f"({nba.fails} retried). {'Database complete.' if complete else 'Run again to continue.'}")


if __name__ == "__main__":
    args = sys.argv[1:]
    mins = 300
    if "--minutes" in args:
        i = args.index("--minutes")
        mins = float(args[i + 1])
        del args[i:i + 2]
    run(args[0] if args else "dbdata", mins)
