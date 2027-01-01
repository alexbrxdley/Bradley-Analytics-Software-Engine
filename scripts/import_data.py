#!/usr/bin/env python3
"""Puts a spreadsheet of ratings or contracts (.csv or .xlsx) into the project, in the layout the site reads.

    python scripts/import_data.py ratings 2024-25 my_ratings.xlsx       -> data/Ratings_2024-25.csv
    python scripts/import_data.py tendencies 2024-25 my_file.csv        -> data/Tendencies_2024-25.csv
    python scripts/import_data.py contracts my_contracts.csv            -> data/salary_table.xlsx (blank cells only)
    python scripts/import_data.py contracts my_contracts.csv --replace  -> ... overwriting what's there

Ratings: one row per player, full names, with the same column names as data/Ratings.csv ("Overall" / "OVR" count as Player Rating).
Contracts: one row per player and season (Player, Season, Salary, and if known Status, Player ID), or one row per player with a
column per season (1996-97, 1997-98, ...). Salaries can read 58456566, $58,456,566 or 58.4M.

It only reads files you have: it never downloads anything. Use data you're allowed to publish (your own, or licensed).
"""
import csv
import glob
import json
import os
import re
import sys
import unicodedata

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
DATA = os.path.join(ROOT, "data")
CURRENT = ("2025-26", "2026-27")                     # the seasons data/Ratings.csv stands for
SEASON = re.compile(r"^\s*(\d{4})\s*[-/]\s*(\d{2}|\d{4})\s*$")


def rows_of(path):
    """A spreadsheet's rows as dicts by header."""
    if path.lower().endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        rows = [list(r) for r in load_workbook(path, data_only=True).worksheets[0].iter_rows(values_only=True)]
    else:
        with open(path, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
    rows = [r for r in rows if any(str(c if c is not None else "").strip() for c in r)]
    if not rows:
        sys.exit(f"{path} is empty.")
    head = [str(h if h is not None else "").strip() for h in rows[0]]
    return head, [dict(zip(head, r)) for r in rows[1:]]


def season_label(s):
    m = SEASON.match(str(s))
    if not m:
        sys.exit(f'"{s}" isn\'t a season: write it like 2024-25.')
    return f"{m.group(1)}-{str(int(m.group(1)) + 1)[-2:]}"


def name_key(n):
    """A name without accents, periods, hyphens or Jr./III (the same as the 82-0 game's nkey)."""
    t = "".join(c for c in unicodedata.normalize("NFKD", str(n or "")) if not unicodedata.combining(c)).lower().replace("-", " ")
    t = re.sub(r"[^a-z ]", "", t).strip()
    return re.sub(r"\s+", " ", re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", t))


def _plain(h):
    return re.sub(r"[^a-z0-9]", "", str(h).lower())


def ratings(kind, season, path):
    base = "Ratings" if kind == "ratings" else "Tendencies"
    season = season_label(season)
    with open(os.path.join(DATA, base + ".csv"), encoding="utf-8-sig", newline="") as f:
        want = next(csv.reader(f))
    alias = {_plain(w): w for w in want}
    alias.update({"player": "Name", "playername": "Name", "fullname": "Name", "pos": "Position", "overall": "Player Rating", "ovr": "Player Rating",
                  "rating": "Player Rating", "overallrating": "Player Rating", "teamname": "Team"})
    if kind == "tendencies":
        alias.update({_plain(w)[:-8]: w for w in want if w.endswith(" Tendency")})
    head, body = rows_of(path)
    use = {h: alias[_plain(h)] for h in head if _plain(h) in alias}
    if "Name" not in use.values() or "Player Rating" not in use.values():
        sys.exit("The file needs a Name column and a Player Rating (or Overall) column.")
    out = os.path.join(DATA, f"{base}_{season}.csv")
    n = 0
    with open(out, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(want)
        for r in body:
            got = {use[h]: v for h, v in r.items() if h in use and v is not None}
            if str(got.get("Name") or "").strip():
                w.writerow([str(got.get(c, "")).strip() for c in want])
                n += 1
    left = [h for h in head if h and h not in use]
    print(f"{n} players saved to data/{os.path.basename(out)}." + (f" Columns not used: {', '.join(left)}." if left else ""))


def contracts(path, replace=False):
    sys.path.insert(0, os.path.join(ROOT, "streamlit"))
    import salary_table as S
    from openpyxl import load_workbook
    head, body = rows_of(path)
    col = {_plain(h): h for h in head}
    find = lambda *ks: next((col[k] for k in ks if k in col), None)  # noqa: E731
    who = find("player", "playername", "name")
    pid_c = find("nbaplayerid", "playerid", "id")
    sea, sal, sta = find("season", "year"), find("salary", "caphit", "amount"), find("status", "option", "type")
    wide = [h for h in head if SEASON.match(h)]
    if not who or not (wide or (sea and sal)):
        sys.exit("The file needs a Player column, and either Season and Salary columns or a column per season (2012-13, ...).")
    items = []
    for r in body:
        if sea and sal:
            items.append((r, r.get(sea), r.get(sal), r.get(sta) if sta else None))
        else:
            items += [(r, h, r.get(h), r.get(f"{h} status")) for h in wide]
    wb = load_workbook(S.XLSX)
    ws = wb["Salaries"]
    cols = {str(c.value).strip(): c.column for c in ws[1] if c.value is not None}
    by_id, by_name = {}, {}
    for i in range(2, ws.max_row + 1):
        if ws.cell(i, cols["Player"]).value:
            by_id[S._player_id(ws.cell(i, cols["NBA Player ID"]).value)] = i
            by_name.setdefault(S.name_key(ws.cell(i, cols["Player"]).value), []).append(i)
    done, kept, unknown, unsure = 0, 0, set(), set()
    for r, season, salary, status in items:
        money, status = S._money(salary), S._status(status)
        if (money is None and not status) or not season:
            continue
        s, name = season_label(season), str(r.get(who) or "").strip()
        row = by_id.get(S._player_id(r.get(pid_c))) if pid_c and S._player_id(r.get(pid_c)) else None
        if row is None:
            hit = by_name.get(S.name_key(name), [])
            if len(hit) > 1:
                unsure.add(name)
                continue
            row = hit[0] if hit else None
        if row is None or s not in cols:
            unknown.add(name)
            continue
        cell = ws.cell(row, cols[s])
        if not replace and cell.value is not None:
            kept += 1
            continue
        if money is not None:
            cell.value = money
        stc = cols.get(f"{s} status")
        if status and stc and (replace or ws.cell(row, stc).value is None):
            ws.cell(row, stc).value = status
        done += 1
    wb.save(S.XLSX)
    print(f"{done} contract seasons added to data/salary_table.xlsx; {kept} left alone (already filled in).")
    if unsure:
        print("Two players share the name, so add a Player ID for:", ", ".join(sorted(unsure)))
    if unknown:
        print("Not in the table (or a season before 1996-97):", ", ".join(sorted(unknown)))


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    if len(a) == 3 and a[0] in ("ratings", "tendencies"):
        ratings(*a)
    elif len(a) == 2 and a[0] == "contracts":
        contracts(a[1], "--replace" in sys.argv)
    else:
        sys.exit(__doc__)
