"""
smart_upload.py -- the My Team uploader's brain: any pile of files in, organized basketball data out.

read_files(files)  every file (Excel: every sheet; CSV/TSV/TXT; JSON; PDF; photos of paper scoresheets) -> tables
organize(tables)   each table cleaned up and sorted into what it is:
    * header rows found even under a title line or two (GameChanger, MaxPreps exports)
    * "First" + "Last" joined into one player column, "23 - Jordan Reyes" / "#23 Jordan Reyes" split into number + name
    * made-attempted pairs ("FG 5-11", "3PT 2-5", "FT 3/4") split into made and attempted columns
    * "45.5%" / "1,204" / "--" turned into numbers; team, totals and opponent rows dropped
    * the headers renamed to one standard set (Player, Date, Opponent, PTS, FGM, FGA, 3PM, 3PA, ...)
    * a box score with no game column gets its game from the sheet or file name ("vs Lincoln 1-12.xlsx": Jan 12 vs Lincoln),
      so a workbook with one sheet per game becomes a season
    * the same rows uploaded twice are only kept once
summary(items)     what was found, for the page to show: games, players, shots, date range
"""
from __future__ import annotations

import datetime as _dt
import re

import pandas as pd

import upload_stats as up

# standard headers, in the order they're shown
STANDARD = [("player", "Player"), ("number", "#"), ("date", "Date"), ("game", "Game"), ("opp", "Opponent"), ("period", "Quarter"),
            ("min", "MIN"), ("pts", "PTS"), ("fgm", "FGM"), ("fga", "FGA"), ("fg3m", "3PM"), ("fg3a", "3PA"), ("ftm", "FTM"),
            ("fta", "FTA"), ("oreb", "OREB"), ("dreb", "DREB"), ("reb", "REB"), ("ast", "AST"), ("stl", "STL"), ("blk", "BLK"),
            ("tov", "TOV"), ("pf", "PF"), ("pm", "Plus/Minus")]
_STD = dict(STANDARD)
_NUMBER_ALIASES = ["number", "no", "num", "jersey", "jersey_number", "uniform", "player_number", "n"]
# made-attempted pair columns: their normalized header -> (made field, attempted field)
_PAIRS = {
    "fg": ("fgm", "fga"), "fgm_a": ("fgm", "fga"), "fgm_fga": ("fgm", "fga"), "fg_m_a": ("fgm", "fga"), "field_goals": ("fgm", "fga"),
    "fg_ma": ("fgm", "fga"), "2pt": ("fg2m", "fg2a"), "2p": ("fg2m", "fg2a"),
    "3pt": ("fg3m", "fg3a"), "3p": ("fg3m", "fg3a"), "3fg": ("fg3m", "fg3a"), "3pm_a": ("fg3m", "fg3a"), "3pm_3pa": ("fg3m", "fg3a"),
    "3p_m_a": ("fg3m", "fg3a"), "threes": ("fg3m", "fg3a"), "3pt_fg": ("fg3m", "fg3a"), "tp": ("fg3m", "fg3a"),
    "ft": ("ftm", "fta"), "ftm_a": ("ftm", "fta"), "ftm_fta": ("ftm", "fta"), "ft_m_a": ("ftm", "fta"), "free_throws": ("ftm", "fta"),
}
_PAIR_RE = re.compile(r"^\s*(\d{1,3})\s*[-/–]\s*(\d{1,3})\s*$")
_DROP_ROWS = {"total", "totals", "team", "team totals", "team total", "opponent", "opponents", "opp", "season totals", "averages", "avg"}
_MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec"


# ---------------------------------------------------------------------------------------------------- reading
def read_files(files, reader):
    """[(file name, table label, DataFrame | None, error | None)] -- `reader` is team_portal.read_any."""
    out = []
    for f in files:
        name, data = f.name, f.getvalue()
        try:
            got = reader(data, name)
        except Exception as e:  # noqa: BLE001
            out.append((name, name, None, str(e) if isinstance(e, up.UploadError) else f"Couldn't read it ({type(e).__name__}: {e})"))
            continue
        if not got:
            out.append((name, name, None, "No table with at least two columns was found in it."))
        for label, df in got:
            out.append((name, label, df, None))
    return out


# ---------------------------------------------------------------------------------------------------- cleaning
def _num(s: pd.Series) -> pd.Series:
    if pd.api.types.is_numeric_dtype(s):
        return s
    t = s.astype(str).str.strip().str.replace(",", "", regex=False).str.replace("%", "", regex=False)
    t = t.replace({"-": None, "--": None, "—": None, "": None, "nan": None, "None": None, "DNP": None, "dnp": None})
    return pd.to_numeric(t, errors="coerce")


def _split_pairs(df: pd.DataFrame, notes: list) -> pd.DataFrame:
    for c in list(df.columns):
        n = up.normalize_name(c)
        pair = _PAIRS.get(n)
        vals = df[c].dropna().astype(str)
        if not len(vals):
            continue
        hits = vals.str.match(_PAIR_RE).mean()
        if hits < 0.6:
            continue
        if pair is None:                       # an unnamed pair column: guess from the header
            if "3" in n:
                pair = ("fg3m", "fg3a")
            elif n.startswith("ft") or "free" in n:
                pair = ("ftm", "fta")
            else:
                pair = ("fgm", "fga")
        m = df[c].astype(str).str.extract(_PAIR_RE)
        df = df.drop(columns=[c])
        df[pair[0]] = pd.to_numeric(m[0], errors="coerce")
        df[pair[1]] = pd.to_numeric(m[1], errors="coerce")
        notes.append(f'Split "{c}" (made-attempted) into {_STD.get(pair[0], pair[0].upper())} and {_STD.get(pair[1], pair[1].upper())}.')
    if "fg2m" in df.columns and "fgm" not in df.columns:      # 2PT + 3PT -> FG
        df["fgm"] = df["fg2m"] + df.get("fg3m", 0)
        df["fga"] = df["fg2a"] + df.get("fg3a", 0)
        notes.append("Added 2-pointers and 3-pointers into field goals.")
    return df.drop(columns=[c for c in ("fg2m", "fg2a") if c in df.columns])


def _split_number_name(df: pd.DataFrame, pcol: str, notes: list) -> pd.DataFrame:
    s = df[pcol].astype(str).str.strip()
    m = s.str.extract(r"^#?\s*(\d{1,2})\s*[-.:)]?\s+([A-Za-z].*)$")
    if m[0].notna().mean() >= 0.6:
        df[pcol] = m[1].where(m[1].notna(), s).str.strip()
        if "number" not in df.columns:
            df.insert(1, "number", pd.to_numeric(m[0], errors="coerce"))
        notes.append("Took the jersey numbers out of the player names.")
    m2 = s.str.extract(r"^([A-Za-z'.\- ]+?)\s*\(?#\s*(\d{1,2})\)?$")      # "Jordan Reyes #23"
    if m2[0].notna().mean() >= 0.6:
        df[pcol] = m2[0].str.strip()
        if "number" not in df.columns:
            df.insert(1, "number", pd.to_numeric(m2[1], errors="coerce"))
        notes.append("Took the jersey numbers out of the player names.")
    # "Reyes, Jordan" -> "Jordan Reyes"
    last_first = df[pcol].astype(str).str.match(r"^[A-Za-z'.\-]+,\s*[A-Za-z'.\-]+$")
    if last_first.mean() >= 0.6:
        df[pcol] = df[pcol].astype(str).str.replace(r"^([^,]+),\s*(.+)$", r"\2 \1", regex=True)
        notes.append('Turned "Last, First" names around.')
    return df


def _season_year(month):
    """A date with no year belongs to this season (August to July)."""
    t = _dt.date.today()
    start = t.year if t.month >= 8 else t.year - 1
    return start if month >= 8 else start + 1


def game_from_label(label: str):
    """("Jan 12", "Lincoln") from a sheet or file name like 'vs Lincoln 1-12', 'Jan 12 @ Central', 'Game 3 - Westview'."""
    base = re.sub(r"\.[a-z0-9]{2,4}$", "", str(label or ""), flags=re.I)
    base = base.split(" - ")[-1] if " - " in base and re.search(r"\.(xlsx|xls|ods|xlsm)", str(label), re.I) else base
    date = None
    m = re.search(r"(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?", base)
    if m:
        mo, d = int(m.group(1)), int(m.group(2))
        y = m.group(3)
        if 1 <= mo <= 12 and 1 <= d <= 31:
            y = int(y) + (2000 if y and len(y) == 2 else 0) if y else None
            try:
                date = _dt.date(y or _season_year(mo), mo, d)
            except ValueError:
                date = None
    else:
        m = re.search(rf"\b({_MONTHS})[a-z]*\.?\s+(\d{{1,2}})\b", base, re.I)
        if m:
            try:
                date = _dt.datetime.strptime(f"{m.group(1)[:3].title()} {m.group(2)} 2000", "%b %d %Y").date()
                date = date.replace(year=_season_year(date.month))
            except ValueError:
                date = None
    opp = None
    m = re.search(r"(?:\bvs\.?|\bv\.|@|\bat)\s+([A-Za-z][A-Za-z .'&]{1,40}?)(?=\s*(?:\d|$|[-_(]))", base, re.I)
    if m:
        opp = m.group(1).strip()
    return date, opp


def standardize(df: pd.DataFrame, label: str):
    """A raw table -> (clean table with standard headers, notes about what was changed)."""
    notes = []
    d = df.copy()
    d.columns = [str(c).strip() for c in d.columns]
    d = d.loc[:, ~pd.Index(d.columns).duplicated()]
    d = _split_pairs(d, notes)
    # rename to the standard headers (made/attempted fields split above already have their standard key)
    shot_map = up.auto_map(d.columns, {k: up.SHOT_ALIASES[k] for k in ("x", "y", "made")})
    if all(shot_map.values()):        # a shot list keeps its own headers (the shot tools map them); only the shooter is renamed
        pc = up.auto_map([c for c in d.columns if c not in shot_map.values()], {"player": up.BOX_ALIASES["player"] + ["shooter"]})["player"]
        rename = {pc: "player"} if pc else {}
    else:
        aliases = dict(up.BOX_ALIASES)
        aliases["number"] = _NUMBER_ALIASES
        present = {c for c in d.columns if c in _STD}
        mapping = up.auto_map([c for c in d.columns if c not in present], {k: v for k, v in aliases.items() if k not in present})
        rename = {col: key for key, col in mapping.items() if col}
    if rename:
        d = d.rename(columns=rename)
    pcol = "player" if "player" in d.columns else None
    if pcol:
        d = d[~d[pcol].astype(str).str.strip().str.lower().isin(_DROP_ROWS)]
        d = d[d[pcol].astype(str).str.strip().ne("") & d[pcol].astype(str).str.lower().ne("nan")]
        d = _split_number_name(d, pcol, notes)
    # numbers
    for key, _ in STANDARD:
        if key in d.columns and key not in ("player", "date", "game", "opp", "min", "period"):
            before = d[key].notna().sum()
            d[key] = _num(d[key])
            if before and d[key].notna().sum() < before * 0.5:
                notes.append(f"{_STD[key]} had text in it that isn't a number - those cells were left empty.")
    if "reb" not in d.columns and {"oreb", "dreb"} <= set(d.columns):
        d["reb"] = d["oreb"] + d["dreb"]
        notes.append("Added offensive and defensive rebounds into REB.")
    if "pts" not in d.columns and {"fgm", "ftm"} <= set(d.columns):
        d["pts"] = 2 * d["fgm"] + d.get("fg3m", 0) + d["ftm"]
        notes.append("Worked out points from the made shots (2 x FGM + 3PM + FTM).")
    d = d.reset_index(drop=True)
    return d, notes


def add_game_from_label(d: pd.DataFrame, label: str, notes: list) -> pd.DataFrame:
    """A box score with no date / game / opponent column: its game comes from the sheet or file name."""
    if any(k in d.columns for k in ("date", "game", "opp")):
        return d
    date, opp = game_from_label(label)
    name = re.sub(r"\.[a-z0-9]{2,4}$", "", str(label), flags=re.I)
    d = d.copy()
    d.insert(1, "game", name[:60])
    if date:
        d.insert(1, "date", date.isoformat())
    if opp:
        d.insert(2 if date else 1, "opp", opp)
    notes.append("No game column, so the game was taken from the name"
                 + (f" ({date:%b %d}" + (f" vs {opp}" if opp else "") + ")" if date else (f" (vs {opp})" if opp else f' ("{name[:40]}")')) + ".")
    return d


def pretty(d: pd.DataFrame) -> pd.DataFrame:
    """Standard keys -> the headers people read (PTS, 3PM, Opponent...), standard columns first."""
    order = [k for k, _ in STANDARD if k in d.columns] + [c for c in d.columns if c not in _STD]
    return d[order].rename(columns=_STD)


def organize(tables, classify, existing=None):
    """tables: [(file, label, df)] -> items [{file, label, kind, df, notes, dup}], with box scores given their games."""
    existing = existing or {}
    items, seen = [], set()
    for fname, label, df in tables:
        d, notes = standardize(df, label)
        kind = classify(pretty(d)) if len(d.columns) >= 2 else "other"
        if kind == "box" or (kind == "roster" and "pts" in d.columns):
            kind = "box"
            d = add_game_from_label(d, label[len(fname) + 3:] if label.startswith(fname + " - ") else label, notes)
        sig = (kind, len(d), tuple(d.columns), pd.util.hash_pandas_object(d.astype(str), index=False).sum() if len(d) else 0)
        dup_here = sig in seen
        seen.add(sig)
        title = re.sub(r"\.[a-z0-9]{2,4}( - |$)", r"\1", str(label), flags=re.I)[:80]
        dup_saved = (title, len(d)) in existing
        items.append({"file": fname, "label": label, "title": title, "kind": kind, "df": pretty(d), "notes": notes,
                      "dup": "this upload" if dup_here else ("already saved" if dup_saved else "")})
    return items


def summary(items):
    """{'box': {...}, 'shots': {...}, ...} -- counts for the 'what we found' line."""
    out = {}
    for it in items:
        if it["dup"]:
            continue
        d, k = it["df"], it["kind"]
        s = out.setdefault(k, {"tables": 0, "rows": 0, "players": set(), "games": set(), "dates": []})
        s["tables"] += 1
        s["rows"] += len(d)
        if "Player" in d.columns:
            s["players"] |= {str(v) for v in d["Player"].dropna()}
        g = [c for c in ("Date", "Game", "Opponent") if c in d.columns]
        if g and k == "box":
            s["games"] |= set(d[g].astype(str).agg(" | ".join, axis=1))
        if "Date" in d.columns:
            dt = pd.to_datetime(d["Date"], errors="coerce").dropna()
            if len(dt):
                s["dates"] += [dt.min(), dt.max()]
    return out


def box_averages(items):
    """Every box score in the upload stacked together -> per-player averages (the organized look at a season)."""
    frames = [it["df"] for it in items if it["kind"] == "box" and not it["dup"]]
    if not frames:
        return None
    raw = pd.concat(frames, ignore_index=True, sort=False)
    mapping = up.auto_map(raw.columns, up.BOX_ALIASES)
    try:
        games, _p, rep = up.build_box_frame(raw, mapping)
    except up.UploadError:
        return None
    tab = up.player_table(games, "Per Game")
    return tab, rep
