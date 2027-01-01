"""The Bradley Score of every player season since 1959-60, for the 82-0 Fantasy Draft: one number, 60 to 99, worked out here
from the NBA's own box scores and honors (the "database" branch), and the two marks beside it, D and 3.

The Score. Every piece is measured against that season's own rotation players (a z-score: how many steps above or below the
average he was), so 1965 and 2025 count the same:

  from 1977-78   box plus/minus 26%, value over replacement 20%, efficiency rating (PER) 16%, win shares per 48 minutes 12%,
                 scoring for the minutes, by volume and true shooting 16%, playmaking 6%, minutes carried 4%
  before that    (no turnovers counted yet) scoring 34%, true shooting 16%, rebounds 18%, playmaking 14%, minutes 10%,
                 his team's defense 8%

  then           what a box score can't see, from that season's honors: MVP, All-NBA, All-Star, Defensive Player of the Year,
                 All-Defensive. And a small sample is pulled toward the average: 300 minutes prove less than 2,500.
  the scale      70 a deep reserve, 77 a rotation player, 83 a good starter, 88 an All-Star, 93 All-NBA, 97 and up an MVP's season,
                 99 among the best ever

D.  Perimeter and interior defense, each 0 to 99. He has the mark at 90 in either one, or 85 for the two together.
3.  A high 3-point rating and he takes them: a great percentage AND a lot of attempts.
    For the season the site has attribute ratings for (data/Ratings.csv, data/Tendencies.csv) both marks read those: 3-point
    rating 87+ with a 3-point tendency of 60+. Every other season they're worked out from steals, blocks, defensive rebounds, box
    plus/minus, the All-Defensive teams, and 3-pointers made and tried, against the league that year.
Standard library only."""
import csv
import json
import os
import re
import unicodedata

SEASON, TID, ABBR, AGE, GP, GS, MIN, FGM, FGA, FG3M, FG3A, FTM, FTA, OREB, DREB, REB, AST, STL, BLK, TOV, PF, PTS = range(22)
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
FIRST = 1960
RATED = ("2025-26", "2026-27")                      # the seasons data/Ratings.csv stands for
SCALE = [(-2.6, 60), (-1.5, 67), (-0.9, 71), (-0.4, 74.5), (0, 77), (0.5, 80.3), (1.0, 84), (1.5, 87.5), (2.0, 90.6), (2.5, 93.2),
         (3.0, 95.4), (3.5, 97.1), (4.0, 98.3), (4.6, 99.2)]


def name_key(n):
    """A name without accents, periods, hyphens or Jr./III (the same as the game's nkey)."""
    t = "".join(c for c in unicodedata.normalize("NFKD", str(n or "")) if not unicodedata.combining(c)).lower().replace("-", " ")
    t = re.sub(r"[^a-z ]", "", t).strip()
    return re.sub(r"\s+", " ", re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", t))


def _n(v):
    return v if isinstance(v, (int, float)) else 0


def _z(values, weights):
    """value -> z-score, from the season's rotation players, by minutes."""
    w = sum(weights) or 1
    m = sum(v * k for v, k in zip(values, weights)) / w
    sd = (sum(k * (v - m) ** 2 for v, k in zip(values, weights)) / w) ** 0.5 or 1
    return lambda v: max(-3.5, min(5.5, (v - m) / sd))


def _along(z):
    if z <= SCALE[0][0]:
        return SCALE[0][1]
    for (a, x), (b, y) in zip(SCALE, SCALE[1:]):
        if z <= b:
            return x + (z - a) / (b - a) * (y - x)
    return 99


def _rated():
    """This season's attribute ratings: name -> (perimeter D, interior D, 3-point rating, 3-point tendency)."""
    def rows(f):
        with open(os.path.join(ROOT, "data", f), encoding="utf-8-sig", newline="") as h:
            return list(csv.DictReader(h))
    try:
        full, seen, tend, out = {}, {}, {}, {}
        for r in rows("ratings_player_names.csv"):
            full.setdefault((r["Team"], r["Name"]), []).append(r["Full Name"])
        for r in rows("Tendencies.csv"):
            tend.setdefault((r["Team"], r["Name"]), []).append(r.get("Shot Three Tendency"))
        num = lambda v: float(v) if re.fullmatch(r"\d+(\.\d+)?", str(v or "").strip()) else 0  # noqa: E731
        for r in rows("Ratings.csv"):
            k = (r["Team"], r["Name"])
            i = seen[k] = seen.get(k, -1) + 1
            one = lambda L: L[min(i, len(L) - 1)] if L else ""  # noqa: E731,B023
            out[name_key(one(full.get(k)) or r["Name"])] = (num(r.get("Perimeter Defense")), num(r.get("Interior Defense")),
                                                           num(r.get("Three-Point Shot")), num(one(tend.get(k))))
        return out
    except (OSError, KeyError):
        return {}


def honors(season_awards):
    """One season's awards [(name, team number, player id, team)] -> {player id: (added to the Score's z, added to his defense)}."""
    out = {}
    for desc, num, pid, _t in season_awards:
        d, one = str(desc or ""), str(num or "")
        s, df = 0, 0
        if d == "NBA Most Valuable Player":
            s = 0.45
        elif d == "All-NBA":
            s = {"1": 0.5, "2": 0.35, "3": 0.22}.get(one, 0.3)
        elif d == "NBA All-Star":
            s = 0.2
        elif d == "NBA Defensive Player of the Year":
            s, df = 0.3, 14
        elif d == "All-Defensive Team":
            s, df = (0.22, 14) if one == "1" else (0.14, 9)
        if s:
            a, b = out.get(pid, (0, 0))
            out[pid] = (a + s, max(b, df))
    return out


def season_scores(season, rows, adv, totals, awards, rated=None):
    """rows: [(player id, name, his row)] -> {player id: (score, marks, perimeter D, interior D)}."""
    P = []
    for pid, name, r in rows:
        mn, gp = _n(r[MIN]), _n(r[GP])
        if mn <= 0 or gp <= 0:
            continue
        m36, tsa = 36 / mn, _n(r[FGA]) + 0.44 * _n(r[FTA])
        P.append(dict(pid=pid, name=name, r=r, mn=mn, a=adv.get(pid), pts=_n(r[PTS]) * m36, ts=(_n(r[PTS]) + 12) / (2 * tsa + 24), reb=_n(r[REB]) * m36,
                      dreb=_n(r[DREB]) * m36, ast=_n(r[AST]) * m36, stl=_n(r[STL]) * m36, blk=_n(r[BLK]) * m36, mpg=mn / gp,
                      tpm=_n(r[FG3M]) * m36, tpa=_n(r[FG3A]) * m36))
    if not P:
        return {}
    most = max(p["mn"] for p in P)
    rot = [p for p in P if p["mn"] >= 0.3 * most] or P
    w = [p["mn"] for p in rot]
    z = lambda k: _z([p[k] for p in rot], w)  # noqa: E731
    Z = {k: z(k) for k in ("pts", "ts", "reb", "dreb", "ast", "stl", "blk", "mpg", "tpm", "tpa")}
    full = [p for p in rot if p["a"] and p["a"].get("BPM") is not None]
    modern = len(full) > 0.8 * len(rot)
    if modern:
        fw = [p["mn"] for p in full]
        A = {k: _z([p["a"][k] for p in full], fw) for k in ("PER", "WS/48", "BPM", "VORP", "DBPM", "DRTG")}
    # how good each team's defense was: points allowed a game, against the league
    allow = {tid: t["op"][PTS + 1] / t["g"] for tid, t in totals.items() if t["g"] and t["op"][PTS + 1]}
    TD = _z(list(allow.values()), [1] * len(allow)) if allow else (lambda v: 0)
    hon = honors(awards)
    voted = any(b for _a, b in hon.values())
    made = sum(_n(p["r"][FG3M]) for p in rot)
    tried = sum(_n(p["r"][FG3A]) for p in rot)
    lg3 = made / tried if tried else 0
    out = {}
    for p in P:
        r, a = p["r"], p["a"]
        team = -TD(allow[int(r[TID])]) if int(r[TID] or 0) in allow else 0
        scoring = 0.75 * Z["pts"](p["pts"]) + 0.45 * Z["ts"](p["ts"]) * max(0.4, min(1.3, p["pts"] / 16))
        if modern and a and a.get("BPM") is not None:
            v = 0.26 * A["BPM"](a["BPM"]) + 0.20 * A["VORP"](a["VORP"]) + 0.16 * A["PER"](a["PER"]) + 0.12 * A["WS/48"](a["WS/48"]) \
                + 0.16 * scoring + 0.06 * Z["ast"](p["ast"]) + 0.04 * Z["mpg"](p["mpg"])
            v *= 1.17                                    # (the pieces don't all peak together: back to one step = one step)
        else:
            v = 0.34 * Z["pts"](p["pts"]) + 0.16 * Z["ts"](p["ts"]) + 0.18 * Z["reb"](p["reb"]) + 0.14 * Z["ast"](p["ast"]) + 0.10 * Z["mpg"](p["mpg"]) + 0.08 * team
            if season < "1973-74":                        # (no blocks or steals yet: a great rebounder behind a great defense did it)
                v += 0.17 * max(0, team) * max(0, Z["reb"](p["reb"]))
            v *= 1.72
        up, dh = hon.get(p["pid"], (0, 0))
        trust = p["mn"] / (p["mn"] + 350 * max(0.75, most / 3000))
        v = (v + 0.9) * trust - 0.9 + up
        # ---- defense
        if modern and a and a.get("DBPM") is not None:
            base = 0.38 * A["DBPM"](a["DBPM"]) - 0.25 * A["DRTG"](a["DRTG"])
            per, ins = base + 0.42 * Z["stl"](p["stl"]), base + 0.34 * Z["blk"](p["blk"]) + 0.16 * Z["dreb"](p["dreb"])
        elif season >= "1973-74":
            per, ins = 0.6 * Z["stl"](p["stl"]) + 0.35 * team, 0.5 * Z["blk"](p["blk"]) + 0.3 * Z["dreb"](p["dreb"]) + 0.35 * team
        else:                                             # (no steals or blocks counted: a great rebounder on a great defense)
            per, ins = 0.3 * team, 0.55 * Z["reb"](p["reb"]) + 0.45 * team
        if voted and not dh:                              # (the ten best were voted that season, and he wasn't one)
            per, ins = per - 0.3, ins - 0.3
        guard = Z["reb"](p["reb"]) < 0.4
        per = 72 + 10.5 * per * min(1, trust * 1.25) + (dh if guard else dh * 0.55)
        ins = 72 + 10.5 * ins * min(1, trust * 1.25) + (dh if not guard else dh * 0.45)
        per, ins = (max(25, min(99, round(x))) for x in (per, ins))
        # ---- the 3: his percentage (a small sample pulled to the league's) and how many he takes
        tp, ta = _n(r[FG3M]), _n(r[FG3A])
        pct = (tp + 40 * lg3) / (ta + 40) if lg3 else 0
        three = bool(lg3) and ta >= 0.035 * most and pct >= lg3 + 0.018 and Z["tpa"](p["tpa"]) >= 0.45 and Z["tpm"](p["tpm"]) >= 1.0
        own = (rated or {}).get(name_key(p["name"]))
        if own:
            per, ins, three = int(own[0]), int(own[1]), own[2] >= 87 and own[3] >= 60
        d = (per >= 90 or ins >= 90 or (per + ins) / 2 >= 85 or dh >= 14) and p["mn"] >= 0.3 * most and p["mpg"] >= 16
        out[p["pid"]] = (max(60, min(99, round(_along(v)))), ("D" if d else "") + ("3" if three else ""), per, ins, round(v, 3))
    return out


def write(db, adv_of, tots, awards, season_rows, site):
    """data/scores/<the year a season ended>.json: {"s": {name: [Score, marks, perimeter D, interior D]}}."""
    folder = os.path.join(site, "data", "scores")
    os.makedirs(folder, exist_ok=True)
    by, rated, every = {}, _rated(), {}
    for pid, p in db.players.items():
        for s, r in season_rows(p).items():
            by.setdefault(s, []).append((pid, p["name"], r))
    for s, rows in by.items():
        shown = 2 if s in RATED else 4                    # (the attribute ratings themselves aren't handed out, only the marks)
        y = int(s[:4]) + 1
        if y < FIRST:
            continue
        got = season_scores(s, rows, adv_of.get(s) or {}, {tid: t for (tid, ss), t in tots.items() if ss == s}, awards.get(s) or [], rated if s in RATED else None)
        names, out = {}, {}
        for pid, nm, r in rows:
            if pid in got:
                names.setdefault(name_key(nm), []).append((r, got[pid][:shown]))
        for k, L in names.items():
            L.sort(key=lambda x: -_n(x[0][MIN]))
            out[k] = list(L[0][1])
            for r, v in L[1:]:                            # (two players with one name in one season: told apart by his games)
                out[f"{k}|{_n(r[GP])}"] = list(v)
        # (the season files write some names their own way, "Tyrone Bogues" for Muggsy: the same games and averages are the same man)
        for f in (os.path.join(site, "data", "seasons", f"{y}.json"), os.path.join(ROOT, "docs", "data", "seasons", f"{y}.json")):
            if not os.path.exists(f):
                continue
            with open(f, encoding="utf-8") as h:
                d = json.load(h)
            for q in d.get("players") or []:
                q = dict(zip(d["fields"], q))
                if name_key(q["name"]) in out:
                    continue
                hit = [pid for pid, _nm, r in rows if pid in got and _n(r[GP]) == q["gp"] and abs(_n(r[PTS]) / q["gp"] - q["pts"]) < 0.06
                       and abs(_n(r[REB]) / q["gp"] - q["reb"]) < 0.06 and abs(_n(r[AST]) / q["gp"] - q["ast"]) < 0.06]
                if len(hit) == 1:
                    out[name_key(q["name"])] = list(got[hit[0]][:shown])
            break
        with open(os.path.join(folder, f"{y}.json"), "w", encoding="utf-8") as f:
            json.dump({"s": out}, f, ensure_ascii=False, separators=(",", ":"))
        every[s] = got
    print(f"82-0 Scores: {sum(len(v) for v in every.values())} player seasons, {len(every)} seasons.")
    return every
