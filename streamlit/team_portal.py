"""
team_portal.py -- a profile's own page on My Team (a team, a player profile or a league), different for each role, the
way a school's course site is different for teachers and students:

  Coach / Admin     Overview, Upload Data (any file: Excel, CSV, GameChanger, iScore, MaxPreps, Hudl, your own sheets,
  (Owner, Admin)    PDFs, photos of paper scoresheets -> read, cleaned up, organized and saved), Saved Data, Charts, Shot
                    Tracker, Lineup Tracker, Members, Joined Profiles
  Player            Overview, My Stats, Charts
  Family & Friends  Overview, My Player, Team Stats (their own player's stats and the team's; never assignments)

and the sidebar sections an open profile adds (above AI Search): Messages (team chat + direct messages, live),
Assignments, Film Room and Calendar. Family & Friends message only their player and the coaches, and don't see
assignments.

Profiles join profiles (supabase/schema-7.sql): a player profile joins a team, a team a league, a league another league;
the one that joined decides whether its data is shared with the one it joined.

Saved data (`team_data`: kind, title, columns, rows) is what the dashboard's other sections use while the Sourced Data
bar at the top of the sidebar has this profile picked (app.py).
"""
from __future__ import annotations

import base64
import html
import io
import json
import re
import time

import pandas as pd

import upload_stats as up
import your_team as yt

KINDS = {"box": "Box scores (a row per player per game)", "shots": "Shot locations", "lineups": "Lineups",
         "passes": "Passes", "league": "League / every team's stats", "roster": "Roster", "schedule": "Schedule & results",
         "other": "Other (kept as it is)"}
PRESET_KEY = {"box": "tm_box", "shots": "pl_shots", "lineups": "tm_lu", "passes": "tm_ps", "league": "lg"}
SOURCES = ["Excel", "CSV", "GameChanger", "iScore", "MaxPreps", "Hudl", "Google Sheets", "Your own spreadsheet",
           "Photos of paper scoresheets", "PDF box scores"]
IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp", ".heic", ".heif", ".gif", ".bmp")
VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct"


# ===================================================================================================== the website
def _call(method, path, **kw):
    return yt._call(method, path, **kw)


def list_data(team_id):
    return _call("GET", "/rest/v1/team_data", params={"team_id": f"eq.{team_id}", "select": "id,kind,title,source,n_rows,created_at",
                                                      "order": "created_at.desc"}) or []


def get_rows(ids):
    if not ids:
        return []
    return _call("GET", "/rest/v1/team_data", params={"id": f"in.({','.join(ids)})", "select": "id,kind,title,cols,rows"}) or []


def save_data(team_id, kind, title, source, df):
    df = df.copy()
    df.columns = [str(c) for c in df.columns]
    rows = json.loads(df.to_json(orient="values", date_format="iso"))
    return _call("POST", "/rest/v1/team_data", body={"team_id": team_id, "kind": kind, "title": title[:120], "source": (source or "")[:200],
                                                     "cols": list(df.columns), "rows": rows, "n_rows": len(rows)},
                 headers={"Prefer": "return=minimal"})


def delete_data(did):
    _call("DELETE", "/rest/v1/team_data", params={"id": f"eq.{did}"})


def people(team_id):
    return _call("POST", "/rest/v1/rpc/team_people", body={"t": team_id}) or []


def requests_list(team_id):
    return _call("POST", "/rest/v1/rpc/team_requests_list", body={"t": team_id}) or []


def answer(req_id, ok):
    _call("POST", "/rest/v1/rpc/answer_request", body={"req": req_id, "ok": bool(ok)})


def request_parent(code, child, note=None):
    return _call("POST", "/rest/v1/rpc/request_parent_access", body={"code": code, "child": child, "note": note}) or {}


def my_requests():
    return _call("POST", "/rest/v1/rpc/my_requests", body={}) or []


def set_my_player(team_id, name):
    _call("POST", "/rest/v1/rpc/set_my_player", body={"t": team_id, "name": name})


def assignments(team_id):
    return _call("GET", "/rest/v1/team_assignments", params={"team_id": f"eq.{team_id}", "select": "id,title,body,due_on,chart,created_at",
                                                             "order": "created_at.desc"}) or []


def add_assignment(team_id, title, body, due, chart):
    _call("POST", "/rest/v1/team_assignments", body={"team_id": team_id, "title": title, "body": body or None,
                                                     "due_on": due.isoformat() if due else None, "chart": chart or None},
          headers={"Prefer": "return=minimal"})


def my_status():
    return {r["assignment_id"]: r for r in (_call("GET", "/rest/v1/assignment_status", params={"select": "assignment_id,done_at,note"}) or [])}


def mark_done(aid, done=True):
    _call("POST", "/rest/v1/assignment_status", body={"assignment_id": aid, "done_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()) if done else None},
          headers={"Prefer": "resolution=merge-duplicates,return=minimal"})


def links(team_id):
    try:
        return _call("POST", "/rest/v1/rpc/profile_links_of", body={"t": team_id}) or []
    except yt.SiteError:
        return []           # (before supabase/schema-7.sql)


def request_link(team_id, code):
    return _call("POST", "/rest/v1/rpc/request_link", body={"child": team_id, "code": code}) or {}


def answer_link(link_id, ok):
    _call("POST", "/rest/v1/rpc/answer_link", body={"link": link_id, "ok": bool(ok)})


def set_link_share(link_id, share):
    _call("POST", "/rest/v1/rpc/set_link_share", body={"link": link_id, "share": bool(share)})


def remove_link(link_id):
    _call("POST", "/rest/v1/rpc/remove_link", body={"link": link_id})


def film(team_id):
    try:
        return _call("GET", "/rest/v1/team_film", params={"team_id": f"eq.{team_id}", "select": "id,title,url,kind,played_on,note,created_at",
                                                           "order": "played_on.desc.nullslast,created_at.desc"}) or []
    except yt.SiteError:
        return []


def add_film(team_id, title, url, kind, played_on, note):
    _call("POST", "/rest/v1/team_film", body={"team_id": team_id, "title": title, "url": url, "kind": kind,
                                              "played_on": played_on.isoformat() if played_on else None, "note": note or None},
          headers={"Prefer": "return=minimal"})


def _cached(st, key, fn, default):
    if key not in st.session_state:
        try:
            st.session_state[key] = fn()
        except yt.SiteError as e:
            st.error(str(e))
            return default
    return st.session_state[key]


def header_stats(team):
    """[(label, number)] for the profile's header: members, saved files, joined profiles."""
    import streamlit as st
    tid = team["id"]
    ppl = _cached(st, f"_tp_ppl_{tid}", lambda: people(tid), [])
    lk = _cached(st, f"_tp_links_{tid}", lambda: links(tid), [])
    try:
        _f, meta = load_frames(team)
    except yt.SiteError:
        meta = []
    joined = [x for x in lk if x.get("status") == "approved"]
    out = [("members" if team.get("kind") != "player" else "people", len(ppl)), ("saved files", len(meta))]
    if team.get("kind") == "league":
        out.append(("teams & leagues", sum(1 for x in joined if x.get("side") == "member")))
    elif team.get("kind") == "team":
        out.append(("leagues", sum(1 for x in joined if x.get("side") == "joined")))
    else:
        out.append(("teams", sum(1 for x in joined if x.get("side") == "joined")))
    return out


# ===================================================================================================== reading anything
def _fix_header(df):
    """Exports often start with a title line or two (GameChanger, MaxPreps): use the first row that looks like a header."""
    if df.empty:
        return df
    named = sum(1 for c in df.columns if str(c).strip() and not str(c).lower().startswith("unnamed"))
    if named >= max(2, len(df.columns) // 2):
        return df
    for i in range(min(8, len(df))):
        row = df.iloc[i]
        texts = [str(v).strip() for v in row if isinstance(v, str) and str(v).strip()]
        if len(texts) >= max(2, len(df.columns) // 2):
            out = df.iloc[i + 1:].copy()
            out.columns = [str(v).strip() if str(v).strip() and str(v) != "nan" else f"col{j}" for j, v in enumerate(row)]
            return out.dropna(how="all")
    return df


def _tidy(df):
    df = _fix_header(df).dropna(how="all").dropna(axis=1, how="all")
    df.columns = [str(c).strip() for c in df.columns]
    norm = {c: up.normalize_name(c) for c in df.columns}
    # First + Last (GameChanger, MaxPreps) -> one player column
    first = next((c for c, n in norm.items() if n in ("first", "first_name", "firstname")), None)
    last = next((c for c, n in norm.items() if n in ("last", "last_name", "lastname")), None)
    if first and last and not any(n in ("player", "name", "player_name") for n in norm.values()):
        df.insert(0, "Player", (df[first].astype(str).str.strip() + " " + df[last].astype(str).str.strip()).str.strip())
    # totals / team rows at the bottom of box scores
    pc = next((c for c, n in norm.items() if n in ("player", "name", "player_name")), None) or ("Player" if "Player" in df.columns else None)
    if pc:
        df = df[~df[pc].astype(str).str.strip().str.lower().isin(["total", "totals", "team", "team totals", "opponent", "opponents"])]
    return df.reset_index(drop=True)


def _ai(messages, max_tokens=3500):
    from groq import Groq
    r = Groq().chat.completions.create(model=messages[0].pop("_model", VISION_MODEL), messages=messages, temperature=0, max_tokens=max_tokens)
    return r.choices[0].message.content or ""


def _csv_from_ai(text):
    m = re.search(r"```(?:csv)?\s*(.*?)```", text, re.S)
    body = (m.group(1) if m else text).strip()
    return pd.read_csv(io.StringIO(body), sep=None, engine="python", skipinitialspace=True)


_AI_TASK = ("Transcribe the basketball stats in this {what} into CSV. One header row, then one row per line of the sheet "
            "(a row per player, or per shot, or per game - keep the sheet's own structure). Use short standard headers when you "
            "can (player, number, pts, fgm, fga, 3pm, 3pa, ftm, fta, oreb, dreb, reb, ast, stl, blk, tov, pf, min, date, opponent). "
            "Leave a cell empty if you can't read it; never guess numbers. Reply with only the CSV in one ```csv block.")


def read_photo(data, name):
    from PIL import Image
    im = Image.open(io.BytesIO(data)).convert("RGB")
    im.thumbnail((1800, 1800))
    for q in (80, 65, 50):
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=q)
        if buf.tell() < 2_600_000:
            break
    url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    text = _ai([{"role": "user", "content": [{"type": "text", "text": _AI_TASK.format(what="photo of a scoresheet")},
                                             {"type": "image_url", "image_url": {"url": url}}]}])
    return _csv_from_ai(text)


def read_pdf_text(data):
    try:
        from pypdf import PdfReader
    except ImportError:
        raise up.UploadError("PDFs can't be read here yet - export the stats as Excel or CSV, or upload a photo/screenshot of the page.")
    text = "\n".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(data)).pages[:6])
    if len(text.strip()) < 20:
        raise up.UploadError("That PDF has no readable text (it's probably a scan) - upload a photo or screenshot of it instead.")
    msg = {"role": "user", "content": _AI_TASK.format(what="text from a PDF") + "\n\n" + text[:24000], "_model": "llama-3.3-70b-versatile"}
    return _csv_from_ai(_ai([msg]))


def read_any(data, name):
    """Any file -> [(label, DataFrame)]: every sheet of a workbook, a CSV/TSV/TXT, JSON, a PDF, or a photo."""
    low = (name or "").lower()
    if len(data) > 25 * 1024 * 1024:
        raise up.UploadError("That file is over 25 MB.")
    if low.endswith(IMAGE_EXT):
        return [(name, _tidy(read_photo(data, name)))]
    if low.endswith(".pdf"):
        return [(name, _tidy(read_pdf_text(data)))]
    if low.endswith(".json"):
        obj = json.loads(data.decode("utf-8", "replace"))
        if isinstance(obj, dict):
            obj = next((v for v in obj.values() if isinstance(v, list)), [obj])
        return [(name, _tidy(pd.json_normalize(obj)))]
    if low.endswith((".xlsx", ".xlsm", ".xls", ".ods")):
        try:
            sheets = pd.read_excel(io.BytesIO(data), sheet_name=None, header=0)
        except ImportError:
            raise up.UploadError("This Excel file needs a reader that isn't available here - save it as CSV and upload that.")
        except Exception as e:  # noqa: BLE001
            raise up.UploadError(f"Couldn't open that workbook ({type(e).__name__}).")
        out = [(f"{name} - {sh}" if len(sheets) > 1 else name, _tidy(df)) for sh, df in sheets.items()]
        return [(l, d) for l, d in out if len(d) and len(d.columns) >= 2]
    return [(name, _tidy(up.read_table(data, name if low.endswith((".csv", ".tsv", ".txt")) else name + ".csv")))]


def classify(df):
    """What a table is: box / shots / lineups / passes / league / roster / schedule / other."""
    cols = list(df.columns)
    shot = up.auto_map(cols, {k: up.SHOT_ALIASES[k] for k in ("x", "y", "made")})
    if all(shot.values()):
        return "shots"
    lu = up.auto_map(cols, {k: up.LINEUP_ALIASES[k] for k in ("lineup", "value", "min")})
    if lu["lineup"] and (lu["value"] or lu["min"]):
        return "lineups"
    norm = {up.normalize_name(c) for c in cols}
    if {"passer", "receiver"} <= norm or ({"from", "to"} <= norm and "passes" in norm):
        return "passes"
    box = up.auto_map(cols, {k: up.BOX_ALIASES[k] for k in ("player", "pts", "date", "game", "opp", "reb", "ast")})
    if box["player"] and box["pts"]:
        return "box"
    team_col = next((c for c in cols if up.normalize_name(c) in ("team", "team_name", "school", "club")), None)
    if team_col and box["pts"] and df[team_col].nunique() >= 3:
        return "league"
    if box["date"] and box["opp"]:
        return "schedule"
    if box["player"]:
        return "roster"
    return "other"


def box_with_game(df):
    """A season-totals sheet (one row per player, no game column) still works: it becomes one 'game' named Season."""
    m = up.auto_map(df.columns, {k: up.BOX_ALIASES[k] for k in ("date", "game", "opp")})
    if not any(m.values()):
        df = df.copy()
        df.insert(0, "game", "Season")
    return df


# ===================================================================================================== a team's data
def load_frames(team, kinds=None):
    """{kind: DataFrame} with every saved dataset of that kind stacked together (cached for this session). `team` is the
    profile (or its id); the data of profiles that joined it and share their data is included."""
    import streamlit as st
    team_id = team["id"] if isinstance(team, dict) else team
    key = f"_tp_frames_{team_id}"
    if key not in st.session_state:
        ids = [team_id]
        if isinstance(team, dict):
            ids += [x["other_id"] for x in links(team_id)
                    if x.get("side") == "member" and x.get("status") == "approved" and x.get("share") and x.get("other_id")]
        meta = list_data(team_id) if len(ids) == 1 else (_call("GET", "/rest/v1/team_data", params={
            "team_id": f"in.({','.join(ids)})", "select": "id,team_id,kind,title,source,n_rows,created_at", "order": "created_at.desc"}) or [])
        got = get_rows([m["id"] for m in meta if m["kind"] != "other"])
        frames = {}
        for g in got:
            try:
                df = pd.DataFrame(g.get("rows") or [], columns=g.get("cols") or None)
            except Exception:  # noqa: BLE001
                continue
            frames.setdefault(g["kind"], []).append(df)
        own = [m for m in meta if m.get("team_id", team_id) == team_id]
        st.session_state[key] = ({k: pd.concat(v, ignore_index=True, sort=False) for k, v in frames.items()}, own)
    frames, meta = st.session_state[key]
    return ({k: v for k, v in frames.items() if not kinds or k in kinds}), meta


def forget(team_id):
    import streamlit as st
    for k in (f"_tp_frames_{team_id}", f"_tp_ppl_{team_id}", f"_tp_links_{team_id}", f"_tp_film_{team_id}", f"_tp_as_{team_id}", f"_tp_roster_{team_id}"):
        st.session_state.pop(k, None)


def set_presets(frames, only_player=None):
    """The dashboard's upload charts read these instead of asking for a file (upload_stats._get_input)."""
    import streamlit as st
    pre = {}
    for kind, df in frames.items():
        if kind not in PRESET_KEY or df is None or df.empty:
            continue
        d = df
        if only_player and kind in ("box", "shots"):
            pc = up.auto_map(d.columns, {"player": up.BOX_ALIASES["player"]})["player"]
            if pc:
                d = d[d[pc].astype(str).str.strip().str.lower() == only_player.strip().lower()]
        if kind == "box":
            d = box_with_game(d)
        pre[PRESET_KEY[kind]] = (up.to_csv_bytes(d), f"team-{kind}.csv")
    st.session_state["_up_preset"] = pre


def clear_presets():
    import streamlit as st
    st.session_state.pop("_up_preset", None)


def player_names(frames):
    names = set()
    for kind in ("box", "shots", "roster"):
        df = frames.get(kind)
        if df is None:
            continue
        pc = up.auto_map(df.columns, {"player": up.BOX_ALIASES["player"] + ["shooter"]})["player"]
        if pc:
            names |= {str(v).strip() for v in df[pc].dropna() if str(v).strip() and str(v).lower() != "nan"}
    return sorted(names)


# ===================================================================================================== the page
CSS = """<style>
.st-key-tp_upload [data-testid="stFileUploaderDropzone"]{min-height:230px;align-items:center;border:1.5px dashed rgba(212,175,55,.55)!important;
  background:rgba(212,175,55,.03)!important;border-radius:14px!important}
.st-key-tp_upload [data-testid="stFileUploaderDropzoneInstructions"] span{white-space:normal}
.tp-row{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 12px;border:1px solid #24221e;border-radius:10px;margin-bottom:8px}
.tp-row small{color:#8D877D}
.tp-k{font:700 10px/1 Helvetica Neue, Helvetica, Arial, sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#D4AF37}
.tp-found{display:flex;flex-wrap:wrap;gap:10px;margin:10px 0 6px}
.tp-found div{border:1px solid #3A362E;border-radius:12px;padding:10px 14px;min-width:120px}
.tp-found b{display:block;font:500 1.5rem/1.1 "Playfair Display",serif;color:#fff}.tp-found small{color:#8D877D}
.tp-note{color:#8D877D;font-size:.82rem;margin:2px 0 0 0}
.tp-tag{display:inline-block;font:700 9.5px/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;
  padding:4px 7px;border-radius:999px;border:1px solid rgba(212,175,55,.45);color:#F5D370;margin-left:6px;vertical-align:2px}
.tp-tag.grey{border-color:#3A362E;color:#8D877D}
.tp-empty{border:1px dashed #3A362E;border-radius:14px;padding:26px 22px;text-align:center;color:#C9C3B8;margin:8px 0 14px}
.tp-empty b{display:block;color:#fff;font:500 1.25rem/1.3 "Playfair Display",serif;margin-bottom:6px}
.st-key-tp_shot_inbox,.st-key-tp_lu_inbox{display:none!important}
</style>"""

SECTIONS = {
    "coach": ["Overview", "Upload Data", "Saved Data", "Charts", "Shot Tracker", "Lineup Tracker", "Members", "Joined Profiles"],
    "player": ["Overview", "My Stats", "Charts"],
    "parent": ["Overview", "My Player", "Team Stats"],
}

# The My Team page's windows: a page drawn inside one (Calendar, Film Room, Assignments) gets a small heading with a
# link to its full page, instead of its own title
_IN_WINDOW = False
WIN_CSS = """<style>
.st-key-tp_win_cal,.st-key-tp_win_film,.st-key-tp_win_as,.st-key-tp_win_me,.st-key-tp_win_members{
  border:1px solid #3A362E!important;border-radius:14px!important;padding:20px 24px!important;margin:0 0 8px!important;      /* (8 + the page's own 16 between blocks: 24 from one window to the next, every one of them) */
  background:rgba(255,255,255,.02)!important;box-shadow:none!important}
.st-key-tp_win_as{max-height:680px;overflow:auto}
.rf-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
@media (max-width:760px){.rf-grid{grid-template-columns:1fr}}
.rf-card{display:block;border:1px solid #3A362E;border-radius:14px;overflow:hidden;text-decoration:none!important;color:#ECECEA!important;cursor:pointer;
  transition:border-color .2s,transform .2s;background:#0d0c0a}
.rf-card:hover{border-color:#D4AF37;transform:translateY(-2px)}
.rf-im{position:relative;aspect-ratio:16/9;background:#15130f center/cover no-repeat}
.rf-im span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#D4AF37;font-size:28px}
.rf-im b{position:absolute;left:10px;bottom:8px;background:rgba(0,0,0,.7);border-radius:6px;padding:2px 7px;font:700 .72rem/1.4 Helvetica Neue,Helvetica,Arial,sans-serif;
  color:#F5D370;letter-spacing:.08em;text-transform:uppercase}
.rf-im em{position:absolute;right:10px;top:8px;background:rgba(0,0,0,.7);border-radius:6px;padding:2px 7px;font:700 .78rem/1.4 Helvetica Neue,Helvetica,Arial,sans-serif;color:#fff;font-style:normal}
.rf-t{padding:10px 12px 12px}.rf-t strong{display:block;color:#fff;font-size:.96rem;margin-bottom:3px}.rf-t small{color:#8D877D;font-size:.8rem}
.tp-win-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 8px}
.tp-win-h span{font:500 1.5rem/1.2 "Playfair Display",serif;color:#fff}
.tp-win-h a{font:700 .72rem/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#F5D370!important;
  text-decoration:none!important;cursor:pointer;white-space:nowrap}
.tp-win-h a:hover{text-shadow:0 0 8px rgba(245,211,112,.5)}
.tp-sub{font:700 .78rem/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D4AF37;margin:22px 0 10px}
</style>"""


def _window(st, key):
    return st.container(key=key)


def sections_for(team):
    role = team.get("role") or "player"
    secs = list(SECTIONS.get(role, ["Overview", "Charts"]))
    kind = team.get("kind") or "team"
    if role == "coach" and kind == "player":
        secs = [x for x in secs if x != "Lineup Tracker"]
        secs[secs.index("Members")] = "People"
    if role == "coach" and kind == "league":
        secs = [x for x in secs if x not in ("Shot Tracker", "Lineup Tracker")]
    return secs


def render(st, h, team):
    """The My Team (My Player Profile / My League) page, in cards: the three most recent films (Film Room), the
    Calendar (this week and next), Assignments, your own stats (players and family), then Members (with Joined Profiles
    at its bottom). Uploading has its own page in the sidebar (Upload Data, with Saved Data), and the Shot and Lineup
    Trackers are in Film Room."""
    global _IN_WINDOW
    st.markdown(CSS + WIN_CSS, unsafe_allow_html=True)
    role = team.get("role") or "player"
    try:
        frames, meta = load_frames(team)
    except yt.SiteError as e:
        st.error(str(e))
        return
    clear_presets()
    _IN_WINDOW = True
    try:
        with _window(st, "tp_win_film"):
            _section_title(st, "Film Room", team)
            _recent_film(st, team)
        with _window(st, "tp_win_cal"):
            calendar_page(st, team)
        if role != "parent":
            with _window(st, "tp_win_as"):
                assignments_page(st, team)
        if role in ("player", "parent"):
            with _window(st, "tp_win_me"):
                st.markdown(f'<div class="tp-win-h"><span>{"My Stats" if role == "player" else "My Player"}</span></div>', unsafe_allow_html=True)
                _mine(st, h, team, frames, role)
    finally:
        _IN_WINDOW = False
    with _window(st, "tp_win_members"):
        noun = "People" if (team.get("kind") == "player") else "Members"
        # (the place the header's "members" number scrolls to: inside the window, so it doesn't add a space of its own)
        st.markdown(f'<div class="tp-win-h"><span id="mt-members" style="scroll-margin-top:110px">{noun}</span></div>', unsafe_allow_html=True)
        if role == "coach":
            _members(st, team)
        else:
            _member_list(st, team)
        if team.get("kind", "team") == "team":
            st.markdown('<div class="tp-sub">Player Roster</div>', unsafe_allow_html=True)
            roster_section(st, team, "members")
        _my_team_profile(st, team)
        if role == "coach":
            st.markdown('<div class="tp-sub">Joined Profiles</div>', unsafe_allow_html=True)
            _joined(st, team)
    st.markdown('<div style="height:10px"></div>', unsafe_allow_html=True)
    yt.label_editor(st, team)


def upload_page(st, h, team):
    """Upload Data (in the sidebar right under My Team): reading anything in, then Saved Data -- everything saved."""
    st.markdown(CSS + WIN_CSS, unsafe_allow_html=True)
    _section_title(st, "Upload Data", team)
    if (team.get("role") or "player") != "coach":
        _empty(st, "Only coaches and admins upload", "Your coach adds the team's stats here; they show up on your My Team page.")
        return
    try:
        _frames, meta = load_frames(team)
    except yt.SiteError as e:
        st.error(str(e))
        return
    _upload(st, h, team, meta)
    st.markdown('<div id="mt-saved"></div><div class="tp-sub" style="margin-top:30px">Saved Data</div>', unsafe_allow_html=True)
    _team_data(st, team, meta)


def _member_list(st, team):
    try:
        ppl = people(team["id"])
    except yt.SiteError as e:
        st.error(str(e))
        return
    _people_rows(st, ppl)


def _people_rows(st, ppl):
    for p in ppl:
        role = yt.ROLE_NAME.get(p.get("role"), p.get("role"))
        name = p.get("member_name") or p.get("display_name") or p.get("username") or "Member"
        bits = []
        if p.get("jersey"):
            bits.append("#" + str(p["jersey"]))
        if p.get("position"):
            bits.append(p["position"])
        if p.get("title"):
            bits.append(p["title"])
        if p.get("player_name"):
            bits.append(p["player_name"])
        extra = f' <small>{html.escape(" · ".join(bits))}</small>' if bits else ""
        st.markdown(f'<div class="tp-row"><div>{html.escape(name)}{extra}</div><small>{html.escape(str(role))}</small></div>', unsafe_allow_html=True)


def _my_team_profile(st, team):
    """Your own profile on this team (name, number and position, or title), editable here."""
    role = team.get("role") or "player"
    kind = team.get("kind") or "team"
    with st.expander("Your profile on this " + {"team": "team", "league": "league", "player": "profile"}.get(kind, "team")):
        me = yt._me_form(st, f"tp_me_{team['id']}", role if kind != "player" else "none", kind)
        if st.button("Save my profile", key=f"tp_me_go_{team['id']}"):
            yt.set_member_profile(team["id"], me)
            forget(team["id"])
            st.success("Saved.")


def _empty(st, title, body):
    st.markdown(f'<div class="tp-empty"><b>{html.escape(title)}</b>{html.escape(body)}</div>', unsafe_allow_html=True)


def _overview(st, h, team, frames, meta):
    """The profile's home: its numbers at a glance, what's coming up, what's saved."""
    tid, role = team["id"], team.get("role") or "player"
    box = frames.get("box")
    if box is not None and not box.empty:
        try:
            mapping = up.auto_map(box.columns, up.BOX_ALIASES)
            games, _p, rep = up.build_box_frame(box_with_game(box), mapping)
            tab = up.player_table(games, "Per Game")
            c = st.columns(4)
            c[0].metric("Games", rep["games"])
            c[1].metric("Players", rep["players"])
            top = tab["PTS"].idxmax() if "PTS" in tab and len(tab) else None
            c[2].metric("Top scorer", top or "-", f"{tab.loc[top, 'PTS']:.1f} ppg" if top else None)
            c[3].metric("Points / game", f"{games.groupby('GAME')['PTS'].sum().mean():.1f}")
        except Exception:  # noqa: BLE001
            pass
    elif role == "coach":
        _empty(st, "Nothing saved yet", "Start with Upload Data - drop in any box score, spreadsheet, export, PDF or photo of a "
                                        "scoresheet - or record a game with the Shot Tracker.")
    else:
        _empty(st, "No stats yet", "They show up here as soon as a coach saves the first game.")
    c1, c2 = st.columns(2)
    with c1:
        st.markdown('<div class="tp-k" style="margin:14px 0 8px">Coming up</div>', unsafe_allow_html=True)
        items = [] if role == "parent" else _cached(st, f"_tp_as_{tid}", lambda: assignments(tid), [])
        soon = sorted([a for a in items if a.get("due_on")], key=lambda a: a["due_on"])[:3]
        if not soon:
            st.markdown('<div class="tp-row"><div>Nothing due</div><small>Assignments and games show here</small></div>', unsafe_allow_html=True)
        for a in soon:
            st.markdown(f'<div class="tp-row"><div>{html.escape(a["title"])}</div><small>due {html.escape(a["due_on"])}</small></div>',
                        unsafe_allow_html=True)
    with c2:
        st.markdown('<div class="tp-k" style="margin:14px 0 8px">Saved</div>', unsafe_allow_html=True)
        kinds = sorted({m["kind"] for m in meta})
        st.markdown("".join(f'<div class="tp-row"><div>{html.escape(KINDS.get(k, k).split(" (")[0])}</div>'
                            f'<small>{sum(1 for m in meta if m["kind"] == k)} file(s)</small></div>' for k in kinds)
                    or f'<div class="tp-row"><div>Nothing saved yet</div><small>{"Upload Data" if role == "coach" else ""}</small></div>',
                    unsafe_allow_html=True)
    st.markdown('<div style="height:10px"></div>', unsafe_allow_html=True)
    yt.label_editor(st, team)


# ----------------------------------------------------------------------------------------------------- Upload Data
_FILM_CSS = """<style>
.tp-film{display:grid;grid-template-columns:1fr auto;gap:16px;align-items:center;border:1px solid #3A362E;border-radius:14px;padding:16px 18px;margin:4px 0 16px;
  background:rgba(255,255,255,.02)}
.tp-film b{display:block;color:#fff;font:500 1.3rem/1.25 "Playfair Display",serif;margin-bottom:4px}
.tp-film span{color:#C9C3B8;font-size:.86rem;line-height:1.5}
.tp-film a.go{display:inline-block;cursor:pointer;white-space:nowrap;border-radius:999px;padding:10px 18px;font-weight:700;color:#111!important;text-decoration:none!important;
  background:linear-gradient(135deg,#C9A23A,#F5D370 45%,#FFF0B8 70%,#F5D370)}
.tp-films a{display:flex;justify-content:space-between;gap:10px;padding:9px 4px;border-bottom:1px solid #23211c;color:#E9E5DC!important;text-decoration:none!important}
.tp-films a small{color:#8D877D}
@media (max-width:640px){.tp-film{grid-template-columns:1fr}}
</style>"""


def _film_card(st, team):
    """Upload Data's pointer to Film Room: game and practice film tracked in the browser, for everyone on the team."""
    st.markdown(_FILM_CSS + f'''<div class="tp-film"><div><b>Track your game and practice film</b><span>Add a game or practice (a YouTube or Hudl link, or a video file) and it tracks every
player, the ball, shots and makes, passes and assists, rebounds, distance and speed, heat maps, lineups and your plays and your opponent's, right in your
browser. Everyone on {html.escape(team["name"])} can watch it.</span></div><a class="go" data-ba-nav="Film Room">Open the Film Room</a></div>''', unsafe_allow_html=True)


def _upload(st, h, team, meta):
    import smart_upload as su
    import source_examples
    _film_card(st, team)
    st.markdown(source_examples.chips_html(), unsafe_allow_html=True)
    files = st.file_uploader(f"Upload anything for {team['name']} - as many files as you like", accept_multiple_files=True, key="tp_upload",
                             help="Box scores, season stats, shot charts, lineups, rosters, schedules, league standings - from any app, "
                                  "your own sheets, PDFs or photos of paper scoresheets. Every file is read, cleaned up and sorted for you.")
    _flash(st)
    if not files:
        return
    files = files if isinstance(files, list) else [files]
    sig = "tp_read_" + "|".join(f"{f.name}:{len(f.getvalue())}" for f in files)
    if sig not in st.session_state:
        with h.loading(f"Reading {len(files)} file{'s' if len(files) != 1 else ''}"):
            got = su.read_files(files, read_any)
            existing = {(m["title"], m.get("n_rows") or 0) for m in meta}
            items = su.organize([(f, l, d) for f, l, d, e in got if d is not None], classify, existing)
            st.session_state[sig] = ([(f, e) for f, l, d, e in got if e], items)
    errors, items = st.session_state[sig]
    for f, e in errors:
        st.error(f"{f}: {e}")
    if not items:
        return
    # what was found
    summ = su.summary(items)
    tiles = []
    if "box" in summ:
        b = summ["box"]
        tiles += [(len(b["games"]) or b["tables"], "games of box scores"), (len(b["players"]), "players")]
    for k, lbl in (("shots", "shots"), ("lineups", "lineups"), ("roster", "players on rosters"), ("schedule", "games on schedules"),
                   ("league", "rows of league stats"), ("passes", "passing rows"), ("other", "other rows")):
        if k in summ:
            tiles.append((summ[k]["rows"] if k != "roster" else len(summ[k]["players"]) or summ[k]["rows"], lbl))
    dates = [d for v in summ.values() for d in v["dates"]]
    span = f"{min(dates):%b %d, %Y} - {max(dates):%b %d, %Y}" if dates else ""
    st.markdown('<div class="tp-k" style="margin-top:14px">What we found</div><div class="tp-found">'
                + "".join(f"<div><b>{n}</b><small>{html.escape(l)}</small></div>" for n, l in tiles)
                + (f"<div><b style='font-size:1rem;padding-top:6px'>{span}</b><small>dates</small></div>" if span else "") + "</div>",
                unsafe_allow_html=True)
    av = su.box_averages(items)
    if av is not None:
        tab, rep = av
        st.markdown('<div class="tp-k" style="margin:12px 0 6px">Per game, across everything you uploaded</div>', unsafe_allow_html=True)
        show = tab.copy()
        for c in show.columns:
            if c.endswith("%"):
                show[c] = show[c].map(lambda v: "-" if pd.isna(v) else f"{v:.1%}")
        st.dataframe(show.round(1), use_container_width=True)
    # every table, organized
    st.markdown(f'<div class="tp-k" style="margin:18px 0 8px">Each table ({len(items)})</div>', unsafe_allow_html=True)
    plan = []
    for i, it in enumerate(items):
        k = f"{sig}_{i}"
        tag = f'<span class="tp-tag">{html.escape(KINDS[it["kind"]].split(" (")[0])}</span>'
        dup = f'<span class="tp-tag grey">{html.escape(it["dup"])}</span>' if it["dup"] else ""
        with st.expander(f'{it["title"]}  ·  {len(it["df"])} rows', expanded=False):
            st.markdown(f'<div style="margin-bottom:6px">{html.escape(it["file"])}{tag}{dup}</div>'
                        + "".join(f'<div class="tp-note">• {html.escape(n)}</div>' for n in it["notes"]), unsafe_allow_html=True)
            st.dataframe(it["df"].head(15), use_container_width=True)
            c1, c2, c3 = st.columns([2, 3, 1.2], vertical_alignment="bottom")
            kind = c1.selectbox("This is:", list(KINDS), index=list(KINDS).index(it["kind"]), format_func=KINDS.get, key=f"{k}_kind")
            title = c2.text_input("Name it:", value=it["title"], key=f"{k}_title", max_chars=80)
            keep = c3.checkbox("Save it", value=not it["dup"], key=f"{k}_keep")
            if kind == "other":
                st.caption("Kept as it is: it's saved, but no chart reads it yet.")
        plan.append((keep, kind, title or it["title"], it))
    n = sum(1 for p in plan if p[0])
    if st.button(f"Save {n} table{'s' if n != 1 else ''} to {team['name']}", key=f"{sig}_saveall", type="primary", disabled=not n):
        saved = 0
        for keep, kind, title, it in plan:
            if not keep:
                continue
            try:
                save_data(team["id"], kind, title, it["file"], it["df"])
                saved += 1
            except yt.SiteError as e:
                st.error(f"Couldn't save {title}: {e}")
        forget(team["id"])
        st.session_state.pop(sig, None)
        st.session_state.pop("tp_upload", None)
        st.session_state["_tp_msg"] = f"Saved {saved} table{'s' if saved != 1 else ''} to {team['name']}. Every chart and section now uses them."
        st.rerun()


def _team_data(st, team, meta):
    if not meta:
        _empty(st, "Nothing saved yet", "Upload Data reads any file and saves it here; the Shot and Lineup Trackers save here too.")
        return
    for m in meta:
        c1, c2 = st.columns([6, 1], vertical_alignment="center")
        c1.markdown(f'<div class="tp-row"><div><div class="tp-k">{html.escape(KINDS.get(m["kind"], m["kind"]).split(" (")[0])}</div>'
                    f'{html.escape(m["title"])}</div><small>{m.get("n_rows") or 0} rows &middot; {html.escape((m.get("created_at") or "")[:10])}</small></div>',
                    unsafe_allow_html=True)
        if c2.button("Delete", key=f"tp_del_{m['id']}"):
            try:
                delete_data(m["id"])
                forget(team["id"])
                st.rerun()
            except yt.SiteError as e:
                st.error(str(e))


def _charts(st, h, frames, only_player):
    have = [k for k in ("box", "shots", "lineups", "league") if frames.get(k) is not None and not frames[k].empty]
    if not have:
        _empty(st, "No stats saved yet", "A coach adds them in Upload Data, the Shot Tracker or the Lineup Tracker."
               if not only_player else "They show up here once your games are saved.")
        return
    set_presets(frames, only_player)
    views = []
    if "box" in have:
        views.append("Players & Games")
    if "shots" in have:
        views.append("Shot Charts")
    if "league" in have and not only_player:
        views.append("League")
    view = st.radio("Charts:", views, horizontal=True, key="tp_view")
    if view == "Players & Games":
        up._team_tab(st, h)
    elif view == "Shot Charts":
        up._player_tab(st, h)
    else:
        up._league_tab(st, h)


def _mine(st, h, team, frames, role):
    names = player_names(frames)
    me = team.get("player_name")
    if role == "player":
        if names:
            pick = st.selectbox("Which player are you?", names, index=names.index(me) if me in names else None, key="tp_me",
                                placeholder="Pick your name")
            if pick and pick != me:
                try:
                    set_my_player(team["id"], pick)
                    team["player_name"] = me = pick
                except yt.SiteError as e:
                    st.error(str(e))
    if not me:
        _empty(st, "Your player isn't set yet" if role == "player" else "Your player shows here soon",
               "Pick your name above once your team's stats are saved." if role == "player" else
               "Once the coach approves you and your player's stats are saved.")
        return
    st.markdown(f'<div class="tp-k">{"My stats" if role == "player" else "My player"}</div><h3 style="margin-top:4px">{html.escape(me)}</h3>',
                unsafe_allow_html=True)
    _charts(st, h, frames, me)


def _members(st, team):
    try:
        reqs = requests_list(team["id"]) if team.get("kind") == "team" else []
        ppl = people(team["id"])
    except yt.SiteError as e:
        st.error(str(e))
        return
    st.markdown(f'<div class="tp-row"><div><div class="tp-k">Join code</div><b style="color:#F5D370;letter-spacing:.1em">{html.escape(team.get("player_code") or "")}</b>'
                f'</div><small>Players join with it. Family & Friends use it too, and wait for your approval. Teams and leagues joining this one use it too.</small></div>'
                f'<div class="tp-row"><div><div class="tp-k">Coach code</div><b style="color:#F5D370;letter-spacing:.1em">{html.escape(team.get("coach_code") or "")}</b>'
                f'</div><small>Only for other coaches and admins.</small></div>', unsafe_allow_html=True)
    if team.get("kind") == "team":
        st.subheader(f"Family & Friends waiting ({len(reqs)})")
        if not reqs:
            st.caption("No one waiting.")
        for r in reqs:
            c1, c2, c3 = st.columns([5, 1, 1], vertical_alignment="center")
            who = r.get("display_name") or r.get("username") or "Someone"
            c1.markdown(f'<div class="tp-row"><div>{html.escape(who)} <small>following</small> <b>{html.escape(r["child"])}</b></div>'
                        f'<small>{html.escape(r.get("note") or "")}</small></div>', unsafe_allow_html=True)
            if c2.button("Approve", key=f"tp_ok_{r['id']}", type="primary"):
                answer(r["id"], True)
                forget(team["id"])
                st.rerun()
            if c3.button("Deny", key=f"tp_no_{r['id']}"):
                answer(r["id"], False)
                st.rerun()
    st.markdown(f'<div class="tp-sub">Members ({len(ppl)})</div>', unsafe_allow_html=True)
    _people_rows(st, ppl)


def _joined(st, team):
    """Profiles joining profiles: a player profile joins a team, a team a league, a league another league."""
    tid, kind = team["id"], team.get("kind") or "team"
    lk = links(tid)
    target = {"player": "a team", "team": "a league", "league": "another league"}[kind]
    st.markdown(f'<div class="tp-k" style="margin:4px 0 8px">Join {target}</div>', unsafe_allow_html=True)
    c1, c2 = st.columns([3, 1], vertical_alignment="bottom")
    code = c1.text_input("Its join code:", key=f"tp_link_code_{tid}", max_chars=12,
                         help=f"Ask {target}'s coach or admin for its join code. They approve it, and you decide whether your data is shared with it.")
    if c2.button("Ask to join", key=f"tp_link_go_{tid}", type="primary", use_container_width=True):
        try:
            r = request_link(tid, (code or "").strip())
            st.session_state.pop(f"tp_link_code_{tid}", None)
            st.session_state["_tp_msg"] = f"Asked to join {r.get('name', 'it')} - its coach or admin approves it."
            forget(tid)
            st.rerun()
        except yt.SiteError as e:
            st.error(str(e))
    _flash(st)
    joined = [x for x in lk if x.get("side") == "joined"]
    members = [x for x in lk if x.get("side") == "member"]
    st.markdown(f'<div class="tp-k" style="margin:18px 0 8px">{team["name"]} joined ({len(joined)})</div>', unsafe_allow_html=True)
    if not joined:
        st.caption(f"Not part of {target} yet.")
    for x in joined:
        c1, c2, c3 = st.columns([4, 2, 1], vertical_alignment="center")
        status = {"pending": "waiting for approval", "approved": "joined", "denied": "not approved"}.get(x.get("status"), x.get("status"))
        c1.markdown(f'<div class="tp-row"><div>{html.escape(x.get("other_name") or "")}</div><small>{yt.KIND_NAME.get(x.get("other_kind"), "")} · {status}</small></div>',
                    unsafe_allow_html=True)
        share = c2.toggle("Share my data with it", value=bool(x.get("share")), key=f"tp_share_{x['id']}")
        if share != bool(x.get("share")):
            try:
                set_link_share(x["id"], share)
                forget(tid)
                st.rerun()
            except yt.SiteError as e:
                st.error(str(e))
        if c3.button("Leave", key=f"tp_leave_{x['id']}"):
            remove_link(x["id"])
            forget(tid)
            st.rerun()
    if kind != "player":
        st.markdown(f'<div class="tp-k" style="margin:18px 0 8px">Joined {team["name"]} ({len(members)})</div>', unsafe_allow_html=True)
        if not members:
            st.caption("No one has asked to join yet. Share the join code on the Members tab.")
        for x in members:
            c1, c2, c3 = st.columns([4, 1, 1], vertical_alignment="center")
            shared = "sharing its data" if x.get("share") else "not sharing its data"
            status = {"pending": "wants to join", "approved": f"joined · {shared}", "denied": "declined"}.get(x.get("status"), x.get("status"))
            c1.markdown(f'<div class="tp-row"><div>{html.escape(x.get("other_name") or "")}</div><small>{yt.KIND_NAME.get(x.get("other_kind"), "")} · {status}</small></div>',
                        unsafe_allow_html=True)
            if x.get("status") == "pending":
                if c2.button("Approve", key=f"tp_lok_{x['id']}", type="primary"):
                    answer_link(x["id"], True)
                    forget(tid)
                    st.rerun()
                if c3.button("Decline", key=f"tp_lno_{x['id']}"):
                    answer_link(x["id"], False)
                    forget(tid)
                    st.rerun()
            elif c3.button("Remove", key=f"tp_lrm_{x['id']}"):
                remove_link(x["id"])
                forget(tid)
                st.rerun()
    st.caption("Shared data shows up in the joined profile's charts and sections next to its own. Only the profile that joined "
               "decides whether its data is shared, and can stop sharing at any time.")


# ----------------------------------------------------------------------------------------------------- the sidebar sections
def _section_title(st, title, team):
    if _IN_WINDOW:
        st.markdown(f'<div class="tp-win-h"><span>{html.escape(title)}</span><a data-ba-nav="{html.escape(title)}">Open {html.escape(title)} &rsaquo;</a></div>',
                    unsafe_allow_html=True)
        return
    st.title(title)
    st.caption(f"{team['name']}")
    dim_notice(st)


def dim_notice(st):
    """What a page is waiting for (\"Needs box scores...\"), under its title (not above it)."""
    msg = st.session_state.pop("_dim_msg", None)
    if msg:
        st.info(msg)


def assignments_page(st, team):
    st.markdown(CSS, unsafe_allow_html=True)
    _section_title(st, "Assignments", team)
    _assignments(st, team, team.get("role") or "player")


def _assignments(st, team, role):
    try:
        items = assignments(team["id"])
        done = my_status() if role == "player" else {}
    except yt.SiteError as e:
        st.error(str(e))
        return
    if role == "coach":
        with st.expander("New assignment", expanded=not items):
            t = st.text_input("Title:", key="tp_as_title", max_chars=80, placeholder="ex. Watch the 4th quarter and the shot chart before practice")
            b = st.text_area("Details:", key="tp_as_body", max_chars=2000, placeholder="What to look at, and what the next practice is about")
            c1, c2 = st.columns(2)
            due = c1.date_input("Due (optional):", value=None, key="tp_as_due")
            chart = c2.text_input("Chart or stat to look at (optional):", key="tp_as_chart", max_chars=30, placeholder="ex. Shot Chart")
            if st.button("Post to the team", key="tp_as_go", type="primary"):
                if len((t or "").strip()) < 2:
                    st.error("Give it a title.")
                else:
                    add_assignment(team["id"], t.strip(), (b or "").strip(), due, (chart or "").strip())
                    for k in ("tp_as_title", "tp_as_body", "tp_as_chart", "tp_as_due"):
                        st.session_state.pop(k, None)
                    forget(team["id"])
                    st.rerun()
    if not items:
        _empty(st, "No assignments yet", "Your coach posts them here: stats and charts to look at, and what the next practice is about."
               if role != "coach" else "Post the first one above.")
    for a in items:
        is_done = bool((done.get(a["id"]) or {}).get("done_at"))
        due = f" &middot; due {html.escape(a['due_on'])}" if a.get("due_on") else ""
        st.markdown(f'<div class="tp-row" style="display:block"><div class="tp-k">{"Done" if is_done else "Assignment"}{due}</div>'
                    f'<b>{html.escape(a["title"])}</b><div style="color:#C9C3B8;margin-top:4px;white-space:pre-wrap">{html.escape(a.get("body") or "")}</div>'
                    + (f'<small>Look at: {html.escape(a["chart"])}</small>' if a.get("chart") else "") + "</div>", unsafe_allow_html=True)
        if role == "player":
            if st.button("Mark not done" if is_done else "Mark done", key=f"tp_done_{a['id']}"):
                mark_done(a["id"], not is_done)
                st.rerun()
        elif role == "coach" and st.button("Delete", key=f"tp_asdel_{a['id']}"):
            _call("DELETE", "/rest/v1/team_assignments", params={"id": f"eq.{a['id']}"})
            forget(team["id"])
            st.rerun()


def film_page(st, team):
    """Film Room: the Film Room app itself (docs/film-app.html, in a frame that grows with it) -- the Celtics demo, the
    team's saved film (tracked games and practices, and plain links), and + Add Film (a YouTube or Hudl link, or a
    video file: 1. Film, 2. Calibrate, 3. Track, 4. Review, 5. Save). Then the Shot and Lineup Trackers (coaches)."""
    import urllib.parse
    st.markdown(CSS, unsafe_allow_html=True)
    _section_title(st, "Film Room", team)
    st.iframe("/film-app.html?embed=1&team=" + urllib.parse.quote(str(team["id"])), height="content")
    _film_trackers(st, team)


def _recent_film(st, team):
    """My Team: the team's three most recent films, as cards (a click opens the film in Film Room)."""
    tid = team["id"]
    def fetch():
        try:
            return yt._call("GET", "/rest/v1/film_sessions", params={"team_id": f"eq.{tid}", "select": "id,title,kind,played_on,opponent,youtube_id,duration,summary",
                                                                      "order": "created_at.desc", "limit": "3"}) or []
        except Exception:  # noqa: BLE001 -- (the Film Room's tables aren't set up yet)
            return []
    rows = _cached(st, f"_tp_recent_{tid}", fetch, [])
    if not rows:
        _empty(st, "No film yet", "Add a game or a practice in Film Room: a YouTube or Hudl link, or a video file. Its tracking, box score and plays show up for the whole team.")
        return
    cards = []
    for r in rows:
        sm = r.get("summary") or {}
        th = sm.get("thumb") or ""
        if r.get("youtube_id"):
            th = f"https://i.ytimg.com/vi/{urllib_quote(r['youtube_id'])}/mqdefault.jpg"
        elif not re.match(r"^data:image/jpeg;base64,[A-Za-z0-9+/=]+$", th):
            th = ""
        sc = sm.get("score") or {}
        score = f'<em>{int(sc.get("A") or 0)}–{int(sc.get("B") or 0)}</em>' if sc else ""
        img = f'<div class="rf-im" style="background-image:url({th})">' if th else '<div class="rf-im"><span>&#9654;</span>'
        meta = " · ".join(x for x in [str(r.get("played_on") or ""), ("vs " + r["opponent"]) if r.get("opponent") else ""] if x)
        cards.append(f'<a class="rf-card" data-ba-nav="Film Room" data-ba-film="{html.escape(str(r["id"]))}">{img}<b>{html.escape(r.get("kind") or "film")}</b>{score}</div>'
                     f'<div class="rf-t"><strong>{html.escape(r.get("title") or "Film")}</strong><small>{html.escape(meta)}</small></div></a>')
    st.markdown('<div class="rf-grid">' + "".join(cards) + "</div>", unsafe_allow_html=True)


def urllib_quote(v):
    import urllib.parse
    return urllib.parse.quote(str(v), safe="")


def _film_trackers(st, team):
    """The full Film Room page (not its window on My Team): the Shot Tracker and the Lineup Tracker, for coaches."""
    if _IN_WINDOW or (team.get("role") or "player") != "coach":
        return
    kind = team.get("kind") or "team"
    if kind == "league":
        return
    try:
        frames, _meta = load_frames(team)
    except yt.SiteError:
        frames = {}
    st.markdown('<div class="tp-sub" style="margin-top:30px">Shot Tracker</div>', unsafe_allow_html=True)
    _shot_tracker(st, team, frames)
    if kind == "team":
        st.markdown('<div class="tp-sub" style="margin-top:30px">Lineup Tracker</div>', unsafe_allow_html=True)
        _lineup_tracker(st, team, frames)


SMART_CART = "https://smart-cart-app.com/app/"
SMART_CART_LOGO = "https://smart-cart-app.com/app/assets/logo.svg"


def fitness_page(st, team):
    """Fitness: Smart Cart (smart-cart-app.com/app) inside the dashboard -- meal plans for your goal, the cheapest groceries
    for them, and calories and protein tracked. Each person signs in to (or makes) their own Smart Cart account inside the
    window; it stays signed in. The heading: the Smart Cart logo, "Fitness", and POWERED BY (logo) SMART CART in grey --
    beside it on a computer (centred on it), on the line under it on a phone. The logo is as tall as the F."""
    import streamlit.components.v1 as components
    st.markdown(CSS, unsafe_allow_html=True)
    logo = html.escape(SMART_CART_LOGO)
    st.markdown(f'''<style>
.sc-fit-h{{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 22px;margin:0 0 14px;padding:1.525rem 0 .35rem}}
.sc-fit-h h1,.stMarkdown .sc-fit-h h1{{display:inline-flex;align-items:baseline;gap:.26em;margin:0!important;padding:0!important;font-size:2.75rem!important;line-height:1.15!important}}
.sc-fit-h h1 img{{height:.708em;height:1cap;width:auto;flex:none;margin:0;display:block}}
/* (the size and the place of every other section's title; the small line's middle is the middle of the word "Fitness",
   whose letters are mostly the short ones: a little under the middle of the F) */
.sc-fit-pw{{position:relative;top:-.42rem;display:inline-flex;align-items:center;gap:7px;font:700 13px/1 "Helvetica Neue",Helvetica,Arial,sans-serif;letter-spacing:.08em;color:#8e8e8e;text-transform:uppercase}}
.sc-fit-pw img{{height:15px;width:auto;margin:0}}
/* Open App: on the right of the same line (smart-cart-app.com, where the App Store and Google Play buttons are) */
.sc-fit-h a.sc-fit-open,.stMarkdown .sc-fit-h a.sc-fit-open{{margin-left:auto;position:relative;top:-.34rem;display:inline-flex;align-items:center;gap:8px;padding:11px 20px;border-radius:999px;background:linear-gradient(135deg,#FFF0B8,#F5D370 45%,#D9A82B);color:#1a1405!important;-webkit-text-fill-color:#1a1405;font:700 14px/1 "Helvetica Neue",Helvetica,Arial,sans-serif;text-decoration:none!important;white-space:nowrap}}
.sc-fit-h a.sc-fit-open:hover{{filter:brightness(1.07)}}
@media (max-width:640px){{.sc-fit-h{{align-items:center;gap:8px 14px}} .sc-fit-pw{{order:3;width:100%;top:0}} .sc-fit-h a.sc-fit-open{{top:0;padding:10px 16px}}}}
</style>
<div class="sc-fit-h"><h1><img src="{logo}" alt="">Fitness</h1><div class="sc-fit-pw">Powered by <img src="{logo}" alt=""> Smart Cart</div><a class="sc-fit-open" href="https://smart-cart-app.com/" target="_blank" rel="noopener">Open App</a></div>''', unsafe_allow_html=True)
    # (no margin round the window: its right edge is the Open App button's, its left edge the title's)
    components.html(f'''<style>html,body{{margin:0;padding:0}}</style><iframe src="{SMART_CART}" title="Smart Cart" allow="camera; clipboard-write; web-share"
  style="width:100%;height:880px;border:0;border-radius:22px;background:#fff;box-shadow:0 14px 40px rgba(0,0,0,.45)"></iframe>''', height=900)


def calendar_page(st, team):
    """Calendar: assignments' due dates, games and practices. (Built out later; for now the month view and the two
    buttons that add it to Google Calendar or Apple Calendar.)"""
    import streamlit.components.v1 as components
    st.markdown(CSS, unsafe_allow_html=True)
    _section_title(st, "Calendar", team)
    tid, role = team["id"], team.get("role") or "player"
    events = []
    if role != "parent":
        for a in _cached(st, f"_tp_as_{tid}", lambda: assignments(tid), []):
            if a.get("due_on"):
                events.append({"d": a["due_on"][:10], "t": "Due: " + a["title"], "k": "due"})
    for f in _cached(st, f"_tp_film_{tid}", lambda: film(tid), []):
        if f.get("played_on"):
            events.append({"d": f["played_on"][:10], "t": f["title"], "k": f.get("kind") or "game"})
    try:
        frames, _m = load_frames(team)
    except yt.SiteError:
        frames = {}
    sch = frames.get("schedule")
    if sch is not None and not sch.empty:
        m = up.auto_map(sch.columns, {k: up.BOX_ALIASES[k] for k in ("date", "opp")})
        if m["date"]:
            for _i, r in sch.iterrows():
                d = pd.to_datetime(r[m["date"]], errors="coerce")
                if pd.notna(d):
                    events.append({"d": d.strftime("%Y-%m-%d"), "t": ("vs " + str(r[m["opp"]])) if m["opp"] else "Game", "k": "game"})
    seen, ev = set(), []
    for e in events:
        if (e["d"], e["t"]) not in seen:
            seen.add((e["d"], e["t"]))
            ev.append(e)
    icon = ('<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" '
            'height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>')
    weeks = 2 if _IN_WINDOW else 6           # My Team: this week and next (no scrolling); the Calendar page: the month
    # (as tall as the calendar itself: no empty space under it)
    st.iframe(CALENDAR.replace("__EVENTS__", json.dumps(ev)).replace("__NAME__", json.dumps(team["name"])).replace("__ICON__", icon)
              .replace("__WEEKS__", str(weeks)), height="content")


CALENDAR = """<style>
html,body{margin:0;background:transparent;color:#ececea;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-weight:300;overflow:hidden}
.ex{display:flex;gap:6px;justify-content:flex-end;margin:2px 0 10px}
.ex button{font:600 11px/1 inherit;padding:6px 10px;border-radius:999px;border:1px solid #3A362E;background:transparent;color:#C9C3B8;cursor:pointer;display:flex;gap:6px;align-items:center}
.ex button:hover{border-color:#D4AF37;color:#F5D370}
.hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.hd b{font:500 22px/1 "Playfair Display",serif;color:#fff}
.hd button{background:transparent;border:1px solid #3A362E;color:#C9C3B8;border-radius:8px;width:32px;height:28px;cursor:pointer}
.g{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}
.dw{font:700 10px/1 inherit;letter-spacing:.12em;text-transform:uppercase;color:#8D877D;padding:4px 6px}
.c{min-height:74px;border:1px solid #24221e;border-radius:8px;padding:5px 6px;font-size:12px;overflow:hidden;box-sizing:border-box}
.c.o{opacity:.35}.c.t{border-color:#D4AF37}.c .n{color:#8D877D;font-size:11px}
.e{margin-top:3px;font-size:10.5px;line-height:1.25;padding:2px 5px;border-radius:5px;background:rgba(212,175,55,.14);color:#F5D370;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.e.practice{background:rgba(143,179,255,.14);color:#b9cdfa}.e.due{background:rgba(236,236,234,.08);color:#ECECEA}
.empty{color:#8D877D;font-size:12px;margin-top:10px}
@media(max-width:600px){.c{min-height:52px}.e{font-size:9px}}
</style>
<div class="ex"><button id="gc">__ICON__ Google Calendar</button><button id="ac">__ICON__ Apple Calendar</button></div>
<div class="hd"><button id="pv">&lsaquo;</button><b id="mt"></b><button id="nx">&rsaquo;</button></div>
<div class="g" id="g"></div><div class="empty" id="em"></div>
<script>
var EV = __EVENTS__, NAME = __NAME__, WEEKS = __WEEKS__, now = new Date(), y = now.getFullYear(), m = now.getMonth(), off = 0;
function key(d){ return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2); }
function draw(){
  var first, start, h = '', title;
  if (WEEKS === 2) {          // this week and next (the arrows step two weeks)
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + 14 * off);
    var end = new Date(start); end.setDate(start.getDate() + 13);
    var f = function(d, yr){ return d.toLocaleString(undefined, yr ? {month:'short', day:'numeric', year:'numeric'} : {month:'short', day:'numeric'}); };
    title = f(start, start.getFullYear() !== end.getFullYear()) + ' – ' + f(end, true);
  } else { first = new Date(y, m, 1); start = new Date(y, m, 1 - first.getDay()); title = first.toLocaleString(undefined,{month:'long', year:'numeric'}); }
  ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(function(d){ h += '<div class="dw">'+d+'</div>'; });
  for (var i = 0; i < WEEKS * 7; i++){ var d = new Date(start); d.setDate(start.getDate()+i); var k = key(d);
    var ev = EV.filter(function(e){ return e.d === k; });
    h += '<div class="c'+(WEEKS !== 2 && d.getMonth()!==m?' o':'')+(k===key(now)?' t':'')+'"><div class="n">'+d.getDate()+'</div>'+
      ev.map(function(e){ return '<div class="e '+e.k+'" title="'+e.t.replace(/"/g,'&quot;')+'">'+e.t.replace(/</g,'&lt;')+'</div>'; }).join('')+'</div>'; }
  document.getElementById('g').innerHTML = h;
  document.getElementById('mt').textContent = title;
  document.getElementById('em').textContent = EV.length ? '' : 'Nothing on the calendar yet: assignment due dates, games and practices show up here.';
}
document.getElementById('pv').onclick = function(){ if (WEEKS === 2) off--; else { m--; if (m < 0){ m = 11; y--; } } draw(); };
document.getElementById('nx').onclick = function(){ if (WEEKS === 2) off++; else { m++; if (m > 11){ m = 0; y++; } } draw(); };
draw();
function ics(){
  var L = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Bradley Analytics//My Team//EN','X-WR-CALNAME:'+NAME];
  EV.forEach(function(e, i){ var d = e.d.replace(/-/g,''); var n = new Date(e.d+'T00:00:00'); n.setDate(n.getDate()+1);
    L.push('BEGIN:VEVENT','UID:ba-'+i+'-'+d+'@bradley-analytics.com','DTSTAMP:'+d+'T000000Z','DTSTART;VALUE=DATE:'+d,
           'DTEND;VALUE=DATE:'+key(n).replace(/-/g,''),'SUMMARY:'+e.t.replace(/[,;]/g,' '),'END:VEVENT'); });
  L.push('END:VCALENDAR'); return L.join('\\r\\n');
}
function download(){ var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics()], {type:'text/calendar'}));
  a.download = NAME.replace(/[^\\w]+/g,'-')+'.ics'; document.body.appendChild(a); a.click(); a.remove(); }
document.getElementById('ac').onclick = function(){ download(); };
document.getElementById('gc').onclick = function(){ download(); window.open('https://calendar.google.com/calendar/r/settings/export', '_blank'); };
</script>"""


def messages_page(st, team):
    """Messages: the team chat and direct messages, delivered live (Supabase Realtime), in a chat window."""
    import streamlit.components.v1 as components
    st.markdown(CSS, unsafe_allow_html=True)
    _section_title(st, "Messages", team)
    acct, sb = yt._site()
    tid, role = team["id"], team.get("role") or "player"
    ppl = _cached(st, f"_tp_ppl_{tid}", lambda: people(tid), [])
    me = next((p for p in ppl if p.get("user_id") == acct["user_id"]), {"role": role, "player_name": team.get("player_name")})

    def can_dm(a, b):          # the same rule as the database's can_dm()
        if a.get("user_id") == b.get("user_id"):
            return False
        if a.get("role") != "parent" and b.get("role") != "parent":
            return True
        par, other = (a, b) if a.get("role") == "parent" else (b, a)
        return other.get("role") == "coach" or (other.get("role") == "player" and (other.get("player_name") or "").lower() == (par.get("player_name") or "").lower())
    people_ = [{"id": p["user_id"], "name": p.get("display_name") or ("@" + p["username"] if p.get("username") else "Member"),
                "role": yt.ROLE_NAME.get(p.get("role"), ""), "avatar": p.get("avatar_url") or ""}
               for p in ppl if p.get("user_id") and can_dm(me, p)]
    cfg = {"url": sb["url"], "key": sb["key"], "token": acct["access_token"], "team": tid, "me": acct["user_id"],
           "teamChat": role != "parent", "teamName": team["name"], "people": people_}
    if not people_ and role == "parent":
        _empty(st, "No one to message yet", "Your player and the coaches show up here once they're on the team.")
        return
    components.html(MESSAGES.replace("__CFG__", json.dumps(cfg)), height=620)


MESSAGES = """<style>
html,body{margin:0;background:transparent;color:#ececea;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-weight:300;height:100%}
.w{display:flex;height:600px;border:1px solid #3A362E;border-radius:14px;overflow:hidden;background:rgba(13,13,13,.55)}
.l{width:230px;flex:0 0 230px;border-right:1px solid #3A362E;overflow-y:auto}
.it{display:flex;gap:10px;align-items:center;padding:11px 12px;cursor:pointer;border-bottom:1px solid #1d1c19;position:relative}
.it:hover{background:rgba(212,175,55,.05)}.it.on{background:rgba(212,175,55,.1)}
.av{width:34px;height:34px;border-radius:50%;flex:0 0 34px;background:#24221e center/cover;display:flex;align-items:center;justify-content:center;
  font:700 13px/1 inherit;color:#F5D370;border:1px solid #3A362E}
.it b{display:block;font-weight:600;font-size:13.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.it small{color:#8D877D;font-size:11px}
.un{position:absolute;right:12px;top:50%;transform:translateY(-50%);min-width:18px;height:18px;border-radius:9px;background:#D4AF37;color:#0d0d0d;
  font:700 10px/18px inherit;text-align:center;padding:0 5px;box-sizing:border-box}
.r{flex:1;display:flex;flex-direction:column;min-width:0}
.top{padding:12px 16px;border-bottom:1px solid #3A362E;display:flex;align-items:center;gap:10px}.top b{color:#fff;font-weight:600}
.top .bk{display:none;background:none;border:0;color:#F5D370;font-size:20px;cursor:pointer;padding:0 6px 0 0}
.live{margin-left:auto;font-size:10.5px;color:#8D877D;display:flex;align-items:center;gap:6px}.live i{width:7px;height:7px;border-radius:50%;background:#555}
.live.on i{background:#3fb950;box-shadow:0 0 6px #3fb950}
.ms{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.m{max-width:72%;padding:8px 12px;border-radius:16px;font-size:14px;line-height:1.35;white-space:pre-wrap;word-wrap:break-word;align-self:flex-start;background:#24221e}
.m.me{align-self:flex-end;background:linear-gradient(135deg,#B8860B,#D4AF37);color:#0d0d0d;font-weight:400}
.m small{display:block;font-size:10px;opacity:.65;margin-top:3px}.who{font-size:11px;color:#D4AF37;margin:6px 0 -2px 4px}
.f{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #3A362E}
.f textarea{flex:1;resize:none;height:40px;background:#14130f;color:#fff;border:1px solid #3A362E;border-radius:20px;padding:10px 14px;font:14px/1.3 inherit;outline:none}
.f textarea:focus{border-color:#D4AF37}
.f button{border:0;border-radius:20px;padding:0 18px;background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B);color:#0d0d0d;font:700 13px/1 inherit;cursor:pointer}
.e{margin:auto;color:#8D877D;font-size:13px;text-align:center}
.m[data-m]{cursor:pointer}.fl{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 6px 4px}.fl span{flex-basis:100%;font-size:12px;color:#8D877D}
.fl button{border:1px solid #3A362E;background:#14130f;color:#ececea;border-radius:16px;padding:9px 14px;font:500 12.5px/1 inherit;cursor:pointer}.top .mo{display:none;margin-left:auto;background:none;border:0;color:#F5D370;font:500 12.5px/1 inherit;padding:8px 0 8px 10px;cursor:pointer}.top .mo+.live{margin-left:12px}
@media(max-width:640px){.l{width:100%;flex:1 1 auto;border-right:0}.r{display:none}.w.chat .l{display:none}.w.chat .r{display:flex}.top .bk{display:block}.m{max-width:85%}}
</style>
<div class="w" id="w"><div class="l" id="list"></div>
<div class="r"><div class="top"><button class="bk" id="bk">&lsaquo;</button><b id="title"></b><button class="mo" id="mo" type="button">Block</button><span class="live" id="live"><i></i><span>connecting</span></span></div>
<div class="ms" id="ms"></div>
<div class="f"><textarea id="tx" placeholder="Message..." maxlength="2000"></textarea><button id="send">Send</button></div></div></div>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script>
var C = __CFG__, msgs = [], cur = C.teamChat ? 'team' : (C.people[0] && C.people[0].id), unread = {}, seen = {};
var names = {}; C.people.forEach(function(p){ names[p.id] = p.name; }); names[C.me] = 'You';
function tok(){                      // the freshest sign-in the page has (the website refreshes it), else the one handed over
  try { var w = window.top || window.parent; var a = w.BAAccount && w.BAAccount.token && w.BAAccount.token(); if (a) return a; } catch (e) {}
  try { var s = window.parent.localStorage; for (var i = 0; i < s.length; i++){ var k = s.key(i);
    if (/^sb-.*-auth-token$/.test(k)) { var o = JSON.parse(s.getItem(k) || 'null'); if (o && o.access_token) return o.access_token; } } } catch (e) {}
  return C.token; }
function H(){ return { apikey: C.key, Authorization: 'Bearer ' + tok(), 'Content-Type': 'application/json' }; }
function esc(t){ return String(t).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
// report a message or block a person (supabase/schema-18.sql): what you report and whom you block is gone from your screen at once
var gone = {}, blocked = {};
function api(path, body, extra){ return fetch(C.url + '/rest/v1/' + path, {method:'POST', headers: Object.assign(H(), extra || {}), body: JSON.stringify(body)}).then(function(r){ if (!r.ok) return r.json().then(function(j){ throw new Error(j.message || 'try again'); }); }); }
function report(id, why){ return api('rpc/report_message', {m: id, why: why}).then(function(){ gone[id] = 1; list(); show(); note("Reported. You won't see it again."); }).catch(function(e){ note("Couldn't report it: " + e.message); }); }
function block(who){ return api('user_blocks?on_conflict=blocker,blocked', {blocked: who}, {Prefer:'resolution=ignore-duplicates'}).then(function(){ blocked[who] = 1; list(); show(); note('Blocked ' + (names[who] || 'this member') + '.'); }).catch(function(e){ note("Couldn't block them: " + e.message); }); }
function unblock(who){ return fetch(C.url + '/rest/v1/user_blocks?blocked=eq.' + who, {method:'DELETE', headers: H()}).then(function(r){ if (!r.ok) throw 0; delete blocked[who]; return load(); }).then(function(){ list(); show(); note('Unblocked ' + (names[who] || 'this member') + '.'); }).catch(function(){ note("Couldn't unblock them. Try again."); }); }
function blocks(){ return fetch(C.url + '/rest/v1/user_blocks?select=blocked', {headers: H()}).then(function(r){ return r.ok ? r.json() : []; }).then(function(rows){ (rows || []).forEach(function(x){ blocked[x.blocked] = 1; }); }).catch(function(){}); }
function note(t){ var b = document.getElementById('ms'), d = document.createElement('div'); d.className = 'e'; d.style.margin = '6px auto'; d.textContent = t; b.appendChild(d); b.scrollTop = b.scrollHeight; }
function flag(el){
  var had = document.querySelector('.fl'); if (had) { var same = had.previousSibling === el; had.remove(); if (same) return; }
  var id = +el.getAttribute('data-m'), m = msgs.filter(function(x){ return x.id === id; })[0]; if (!m) return;
  var d = document.createElement('div'); d.className = 'fl';
  d.innerHTML = '<button data-r>Report message</button><button data-b>Block ' + esc(names[m.sender] || 'this member') + '</button><button data-c>Cancel</button>';
  d.onclick = function(e){ var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-c')) return d.remove();
    if (b.hasAttribute('data-r')) { d.innerHTML = '<span>Why are you reporting it?</span>' + ['Spam','Harassment or hate','Nudity or violence','Something else'].map(function(w){ return '<button data-w="' + w + '">' + w + '</button>'; }).join('') + '<button data-c>Cancel</button>'; return; }
    d.querySelectorAll('button').forEach(function(x){ x.disabled = true; });
    if (b.hasAttribute('data-w')) report(id, b.getAttribute('data-w')); else block(m.sender); };
  el.after(d); d.scrollIntoView({block:'nearest'});
}
function convOf(m){ return m.recipient ? (m.sender === C.me ? m.recipient : m.sender) : 'team'; }
function initials(n){ return esc((n || '?').replace('@','').split(/\\s+/).map(function(x){ return x[0]; }).join('').slice(0,2).toUpperCase()); }
function list(){
  var items = (C.teamChat ? [{id:'team', name: C.teamName, role:'Team chat', avatar:''}] : []).concat(C.people);
  document.getElementById('list').innerHTML = items.map(function(p){
    var last = msgs.filter(function(m){ return convOf(m) === p.id && !hid(m); }).slice(-1)[0];
    return '<div class="it'+(p.id===cur?' on':'')+'" data-id="'+p.id+'"><div class="av" style="'+(p.avatar?'background-image:url('+esc(p.avatar)+')':'')+'">'+
      (p.avatar ? '' : (p.id==='team' ? '&#9673;' : initials(p.name)))+'</div><div style="min-width:0"><b>'+esc(p.name)+'</b><small>'+
      esc(last ? (last.sender===C.me?'You: ':'')+last.body.slice(0,40) : p.role)+'</small></div>'+(unread[p.id]?'<span class="un">'+unread[p.id]+'</span>':'')+'</div>'; }).join('');
  [].forEach.call(document.querySelectorAll('.it'), function(el){ el.onclick = function(){ cur = el.getAttribute('data-id'); unread[cur] = 0;
    document.getElementById('w').classList.add('chat'); list(); show(); }; });
}
function show(){
  var p = cur === 'team' ? {name: C.teamName + ' · team chat'} : (C.people.filter(function(x){ return x.id === cur; })[0] || {name:''});
  document.getElementById('title').textContent = p.name;
  var box = document.getElementById('ms'), mine = msgs.filter(function(m){ return convOf(m) === cur && !hid(m); }), prev = null, mo = document.getElementById('mo');
  mo.style.display = cur === 'team' ? 'none' : 'block'; mo.textContent = blocked[cur] ? 'Unblock' : 'Block';
  box.innerHTML = mine.length ? mine.map(function(m){
    var t = new Date(m.created_at), who = (cur === 'team' && m.sender !== C.me && m.sender !== prev) ? '<div class="who">'+esc(names[m.sender] || 'Member')+'</div>' : '';
    prev = m.sender;
    return who + '<div class="m'+(m.sender===C.me?' me"':'" data-m="'+m.id+'" title="Report or block"')+'>'+esc(m.body)+'<small>'+t.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+'</small></div>'; }).join('')
    : '<div class="e">No messages yet - say hi.</div>';
  box.scrollTop = box.scrollHeight;
  [].forEach.call(box.querySelectorAll('[data-m]'), function(el){ el.onclick = function(){ if (!String(window.getSelection())) flag(el); }; });
}
function hid(m){ return m.sender !== C.me && (gone[m.id] || blocked[m.sender]); }
function add(m){ if (seen[m.id]) return; seen[m.id] = 1; msgs.push(m); msgs.sort(function(a,b){ return a.id - b.id; });
  var c = convOf(m); if (c !== cur && m.sender !== C.me && !hid(m)) unread[c] = (unread[c] || 0) + 1; }
function load(){
  return fetch(C.url + '/rest/v1/messages?team_id=eq.' + C.team + '&select=id,sender,recipient,body,created_at&order=id.asc&limit=500', {headers: H()})
    .then(function(r){ return r.ok ? r.json() : []; }).then(function(rows){ var n = msgs.length; (rows || []).forEach(add); if (msgs.length !== n || !n) { list(); show(); } })
    .catch(function(){});
}
function send(){
  var tx = document.getElementById('tx'), body = tx.value.trim(); if (!body || !cur) return;
  tx.value = '';
  fetch(C.url + '/rest/v1/messages', {method:'POST', headers: Object.assign(H(), {Prefer:'return=representation'}),
    body: JSON.stringify({team_id: C.team, recipient: cur === 'team' ? null : cur, body: body})})
    .then(function(r){ return r.json().then(function(j){ if (!r.ok) throw new Error(j.message || 'not sent'); return j; }); })
    .then(function(rows){ (rows || []).forEach(add); list(); show(); })
    .catch(function(e){ tx.value = body; alert("Couldn't send it: " + e.message); });
}
document.getElementById('send').onclick = send;
document.getElementById('mo').onclick = function(){ if (cur === 'team') return; if (blocked[cur]) unblock(cur); else block(cur); };
document.getElementById('tx').addEventListener('keydown', function(e){ if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
document.getElementById('bk').onclick = function(){ document.getElementById('w').classList.remove('chat'); };
var live = false, poll = null;
function setLive(on){ live = on; var el = document.getElementById('live'); el.className = 'live' + (on ? ' on' : ''); el.lastChild.textContent = on ? 'live' : 'updating';
  clearInterval(poll); poll = setInterval(load, on ? 60000 : 4000); }
blocks().then(load).then(function(){ list(); show(); });
setLive(false);
try {
  var sbc = window.supabase.createClient(C.url, C.key, {auth: {persistSession: false, autoRefreshToken: false}});
  sbc.realtime.setAuth(tok());
  setInterval(function(){ try { sbc.realtime.setAuth(tok()); } catch (e) {} }, 300000);
  sbc.channel('messages-' + C.team).on('postgres_changes', {event: 'INSERT', schema: 'public', table: 'messages', filter: 'team_id=eq.' + C.team},
    function(p){ if (p && p.new) { add(p.new); list(); show(); } })
    .subscribe(function(status){ setLive(status === 'SUBSCRIBED'); });
} catch (e) {}
</script>"""


# ===================================================================================================== the trackers
def _inbox(st, key, on_value):
    """A hidden box the tracker (an embedded page) fills in when it's saved; Python then saves what it holds."""
    def got():
        raw = st.session_state.get(key) or ""
        if raw:
            try:
                on_value(json.loads(raw))
            except Exception as e:  # noqa: BLE001
                st.session_state["_tp_err"] = str(e)
        st.session_state[key] = ""
    st.text_input("inbox", key=key, on_change=got, label_visibility="collapsed")


def _shot_tracker(st, team, frames):
    import streamlit.components.v1 as components

    def save(payload):
        shots = payload.get("shots") or []
        if shots:
            df = pd.DataFrame(shots, columns=["player", "x", "y", "made", "period", "game", "date"])
            save_data(team["id"], "shots", f"Shot Tracker - {payload.get('game') or 'game'}", "Shot Tracker", df)
            forget(team["id"])
            st.session_state["_tp_msg"] = f"Saved {len(shots)} shots to the team."
    _inbox(st, "tp_shot_inbox", save)
    _flash(st)
    st.caption("Tap the court where each shot was taken. Pick the shooter first; tap Made or Missed to switch. Shots are saved to "
               "the team as shot locations, so Search by Player's shot charts and heat maps can use them.")
    st.iframe(SHOT_TRACKER.replace("__ROSTER__", json.dumps(player_names(frames))), height="content")   # (as tall as the tracker: no empty space)


def _lineup_tracker(st, team, frames):
    import streamlit.components.v1 as components

    def save(payload):
        rows = payload.get("lineups") or []
        if rows:
            df = pd.DataFrame(rows, columns=["lineup", "min", "plus_minus", "pts_for", "pts_against", "game"])
            save_data(team["id"], "lineups", f"Lineup Tracker - {payload.get('game') or 'game'}", "Lineup Tracker", df)
            forget(team["id"])
            st.session_state["_tp_msg"] = f"Saved {len(rows)} lineups to the team."
    _inbox(st, "tp_lu_inbox", save)
    _flash(st)
    st.caption("Pick the five on the floor, start the clock, and tap the points as they're scored. Tap a player on the floor "
               "and then one on the bench to sub. Every five-man group's minutes and +/- are saved for the Lineup Network.")
    st.iframe(LINEUP_TRACKER.replace("__ROSTER__", json.dumps(player_names(frames))), height="content")   # (as tall as the tracker: no empty space under "End & save lineups")


def _flash(st):
    if st.session_state.get("_tp_msg"):
        st.success(st.session_state.pop("_tp_msg"))
    if st.session_state.get("_tp_err"):
        st.error("Couldn't save: " + st.session_state.pop("_tp_err"))


_TRACK_CSS = """
<style>
html,body{margin:0;background:transparent;color:#ececea;font-family:"Source Sans","Source Sans Pro",Helvetica Neue, Helvetica, Arial, sans-serif}
.w{padding:4px 2px}
.top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
input,select{background:#14130f;color:#fff;border:1px solid #3A362E;border-radius:8px;padding:8px 10px;font-size:14px}
button{cursor:pointer;border-radius:999px;padding:8px 14px;font:700 13px/1 inherit;border:1px solid rgba(212,175,55,.55);background:transparent;color:#F5D370}
button.on{background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B);color:#0d0d0d;border-color:transparent}
button.ghost{border-color:#3A362E;color:#C9C3B8}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px}
.chip{padding:6px 11px;border-radius:999px;border:1px solid #3A362E;color:#C9C3B8;cursor:pointer;font-size:13px;user-select:none}
.chip.on{border-color:#F5D370;color:#F5D370;background:rgba(212,175,55,.08)}
.k{font:700 10.5px/1 sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#D4AF37;margin:8px 0 4px}
.save{width:100%;margin-top:10px;padding:12px}
.note{color:#8D877D;font-size:12px}
</style>"""

_SEND = """
function sendToDashboard(key, payload){
  try{ var app = window.parent && window.parent.BADash && window.parent.BADash._app;
    if(app){ app.changed(key, JSON.stringify(payload)); return true; } }catch(e){}
  alert('Saving from the tracker works on bradley-analytics.com.'); return false; }
"""

SHOT_TRACKER = _TRACK_CSS + """
<div class="w">
 <div class="top"><input id="game" placeholder="Game (ex. vs Lincoln)" style="flex:1;min-width:160px">
  <select id="per"><option>Q1</option><option>Q2</option><option>Q3</option><option>Q4</option><option>OT</option></select>
  <button id="mk" class="on">Made</button><button id="ms">Missed</button></div>
 <div class="k">Shooter</div><div class="chips" id="roster"></div>
 <div style="display:flex;gap:6px"><input id="newp" placeholder="Add a player" style="flex:1"><button class="ghost" id="add">Add</button></div>
 <svg id="court" viewBox="-250 -52.5 500 470" style="width:100%;max-width:620px;display:block;margin:12px auto 0;background:rgba(255,255,255,.02);border-radius:10px;cursor:crosshair">
  <g fill="none" stroke="#5a564c" stroke-width="2">
   <rect x="-250" y="-47.5" width="500" height="470"/><rect x="-80" y="-47.5" width="160" height="190"/><rect x="-60" y="-47.5" width="120" height="190"/>
   <circle cx="0" cy="142.5" r="60"/><circle cx="0" cy="0" r="7.5"/><line x1="-30" y1="-7.5" x2="30" y2="-7.5"/>
   <path d="M-40 0 A40 40 0 0 0 40 0"/><line x1="-220" y1="-47.5" x2="-220" y2="92.5"/><line x1="220" y1="-47.5" x2="220" y2="92.5"/>
   <path d="M-220 92.5 A237.5 237.5 0 0 0 220 92.5"/><path d="M-60 422.5 A60 60 0 0 1 60 422.5"/></g>
  <g id="dots"></g></svg>
 <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
  <span class="note" id="count">0 shots</span><button class="ghost" id="undo">Undo last</button></div>
 <button class="save on" id="save">Save shots to the team</button>
</div>
<script>
var roster = __ROSTER__, who = roster[0] || '', made = 1, shots = [];
var R = document.getElementById('roster');
function drawRoster(){ R.innerHTML = roster.map(function(n){ return '<span class="chip'+(n===who?' on':'')+'">'+n.replace(/[<&]/g,'')+'</span>'; }).join('') || '<span class="note">Add your players below.</span>';
  [].forEach.call(R.children,function(c,i){ c.onclick=function(){ who=roster[i]; drawRoster(); }; }); }
drawRoster();
document.getElementById('add').onclick=function(){ var v=document.getElementById('newp').value.trim(); if(v&&roster.indexOf(v)<0){roster.push(v); who=v; drawRoster();} document.getElementById('newp').value=''; };
document.getElementById('mk').onclick=function(){made=1;this.className='on';document.getElementById('ms').className='';};
document.getElementById('ms').onclick=function(){made=0;this.className='on';document.getElementById('mk').className='';};
var svg=document.getElementById('court'), dots=document.getElementById('dots');
function draw(){ dots.innerHTML = shots.map(function(s){ return s[3] ? '<circle cx="'+s[1]+'" cy="'+s[2]+'" r="7" fill="#F5D370" stroke="#0d0d0d" stroke-width="1.5"/>'
  : '<path d="M'+(s[1]-6)+' '+(s[2]-6)+'L'+(s[1]+6)+' '+(s[2]+6)+'M'+(s[1]+6)+' '+(s[2]-6)+'L'+(s[1]-6)+' '+(s[2]+6)+'" stroke="#8D877D" stroke-width="2.5"/>'; }).join('');
  var m = shots.filter(function(s){return s[3];}).length; document.getElementById('count').textContent = shots.length+' shots, '+m+' made'; }
svg.addEventListener('click',function(e){ if(!who){ alert('Pick or add the shooter first.'); return; }
  var p=svg.createSVGPoint(); p.x=e.clientX; p.y=e.clientY; var c=p.matrixTransform(svg.getScreenCTM().inverse());
  shots.push([who, Math.round(c.x*10)/10, Math.round(c.y*10)/10, made, document.getElementById('per').value, document.getElementById('game').value || 'Game', new Date().toISOString().slice(0,10)]); draw(); });
document.getElementById('undo').onclick=function(){ shots.pop(); draw(); };
""" + _SEND + """
document.getElementById('save').onclick=function(){ if(!shots.length) return;
  if(sendToDashboard('tp_shot_inbox',{game:document.getElementById('game').value,shots:shots})){ shots=[]; draw(); } };
</script>"""

LINEUP_TRACKER = _TRACK_CSS + """
<div class="w">
 <div class="top"><input id="game" placeholder="Game (ex. vs Lincoln)" style="flex:1;min-width:160px">
  <span id="clock" style="font:700 22px/1 monospace;color:#fff;min-width:70px;text-align:center">0:00</span>
  <button id="go" class="on">Start clock</button></div>
 <div class="k">On the floor (pick 5)</div><div class="chips" id="floor"></div>
 <div class="k">Bench</div><div class="chips" id="bench"></div>
 <div style="display:flex;gap:6px"><input id="newp" placeholder="Add a player" style="flex:1"><button class="ghost" id="add">Add</button></div>
 <div class="k" style="margin-top:14px">Score</div>
 <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">
  <div>Us <b id="us" style="font-size:22px;color:#F5D370">0</b> <button data-s="u1">+1</button> <button data-s="u2">+2</button> <button data-s="u3">+3</button></div>
  <div>Them <b id="them" style="font-size:22px">0</b> <button class="ghost" data-s="t1">+1</button> <button class="ghost" data-s="t2">+2</button> <button class="ghost" data-s="t3">+3</button></div></div>
 <div class="note" id="stints" style="margin-top:10px"></div>
 <button class="save on" id="save">End & save lineups to the team</button>
</div>
<script>
var roster=__ROSTER__, floor=[], sel=null, running=false, t0=0, acc=0, us=0, them=0, stints=[], cur=null;
function secs(){ return acc + (running ? (Date.now()-t0)/1000 : 0); }
function fmt(s){ s=Math.floor(s); return Math.floor(s/60)+':'+('0'+s%60).slice(-2); }
setInterval(function(){ document.getElementById('clock').textContent=fmt(secs()); },500);
function startStint(){ cur = floor.length===5 ? {five:floor.slice().sort(), t:secs(), us:us, them:them} : null; }
function endStint(){ if(cur){ var d=secs()-cur.t; if(d>0||us!==cur.us||them!==cur.them) stints.push({five:cur.five, s:d, pf:us-cur.us, pa:them-cur.them}); } cur=null; showStints(); }
function showStints(){ document.getElementById('stints').textContent = stints.length+' stints recorded'; }
function draw(){ var F=document.getElementById('floor'), B=document.getElementById('bench');
  F.innerHTML=floor.map(function(n){return '<span class="chip on'+(n===sel?'" style="outline:2px solid #fff':'')+'">'+n.replace(/[<&]/g,'')+'</span>';}).join('')||'<span class="note">Tap players on the bench to put them in.</span>';
  var bench=roster.filter(function(n){return floor.indexOf(n)<0;});
  B.innerHTML=bench.map(function(n){return '<span class="chip">'+n.replace(/[<&]/g,'')+'</span>';}).join('');
  [].forEach.call(F.children,function(c,i){ if(floor[i]) c.onclick=function(){ sel = sel===floor[i]?null:floor[i]; draw(); }; });
  [].forEach.call(B.children,function(c,i){ c.onclick=function(){ var n=bench[i];
     if(sel){ endStint(); floor[floor.indexOf(sel)]=n; sel=null; startStint(); }
     else if(floor.length<5){ endStint(); floor.push(n); startStint(); } draw(); }; }); }
draw();
document.getElementById('add').onclick=function(){ var v=document.getElementById('newp').value.trim(); if(v&&roster.indexOf(v)<0){roster.push(v); draw();} document.getElementById('newp').value=''; };
document.getElementById('go').onclick=function(){ if(running){ acc=secs(); running=false; this.textContent='Start clock'; this.className='on'; }
  else { t0=Date.now(); running=true; this.textContent='Stop clock'; this.className=''; if(!cur) startStint(); } };
[].forEach.call(document.querySelectorAll('[data-s]'),function(b){ b.onclick=function(){ var s=b.getAttribute('data-s'), v=+s[1];
  if(s[0]==='u') us+=v; else them+=v; document.getElementById('us').textContent=us; document.getElementById('them').textContent=them; }; });
""" + _SEND + """
document.getElementById('save').onclick=function(){ endStint(); var by={};
  stints.forEach(function(s){ var k=s.five.join(' - '); var o=by[k]||(by[k]={min:0,pf:0,pa:0}); o.min+=s.s/60; o.pf+=s.pf; o.pa+=s.pa; });
  var g=document.getElementById('game').value||'Game';
  var rows=Object.keys(by).map(function(k){ var o=by[k]; return [k, Math.round(o.min*10)/10, o.pf-o.pa, o.pf, o.pa, g]; });
  if(!rows.length){ alert('Put five players on the floor and run the clock first.'); return; }
  if(sendToDashboard('tp_lu_inbox',{game:g,lineups:rows})){ stints=[]; showStints(); startStint(); } };
</script>"""


# ===================================================================================================== the Player Roster
# The coach's list of the team's players: each one's photo, name and number (and position). It's the team's everywhere:
# My Team > Members, Front Office, the player lists of the dashboard (Search by Player...), and the Film Room -- when the
# film reads #32 on a jersey, pointing at him shows this photo and name. A player who joins links his account to his
# line ("This is me"), or the coach links it for him. Table: team_players (supabase/schema-2.sql, photos: schema-12.sql).
POSITIONS = ["", "PG", "SG", "SF", "PF", "C", "G", "F", "G/F", "F/C"]


def roster(team_id):
    q = {"team_id": f"eq.{team_id}", "order": "name.asc"}
    try:
        rows = _call("GET", "/rest/v1/team_players", params=dict(q, select="id,name,number,position,photo,user_id,active")) or []
    except yt.SiteError:                                   # (before schema-12.sql: no photos)
        rows = _call("GET", "/rest/v1/team_players", params=dict(q, select="id,name,number,position,user_id,active")) or []
    return sorted(rows, key=lambda r: (int(r["number"]) if str(r.get("number") or "").isdigit() else 999, (r.get("name") or "").lower()))


def roster_cached(st, team_id):
    return _cached(st, f"_tp_roster_{team_id}", lambda: roster(team_id), [])


def _roster_save(team_id, pid, fields):
    body = {k: v for k, v in fields.items() if v is not None or k in ("position", "photo")}
    if pid:
        _call("PATCH", "/rest/v1/team_players", params={"id": f"eq.{pid}"}, body=body, headers={"Prefer": "return=minimal"})
    else:
        _call("POST", "/rest/v1/team_players", body=dict(body, team_id=team_id), headers={"Prefer": "return=minimal"})


def _roster_photo(upload):
    """A photo, made a small square JPEG (the face kept: cropped from the top of a tall picture), as a data URL."""
    import base64
    from PIL import Image, ImageOps
    im = Image.open(io.BytesIO(upload.getvalue()))
    im = ImageOps.exif_transpose(im).convert("RGB")
    w, h = im.size
    side = min(w, h)
    left, top = (w - side) // 2, 0 if h > w * 1.15 else (h - side) // 2
    im = im.crop((left, top, left + side, top + side)).resize((320, 320), Image.LANCZOS)
    for q in (84, 74, 62):
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=q, optimize=True)
        url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
        if len(url) <= 120000:
            return url
    return url


def _roster_card(r, ppl_by_id, me_id):
    num = str(r.get("number") or "")
    photo = r.get("photo")
    pic = (f'<img alt="" src="{html.escape(photo)}">' if photo else
           f'<span>{html.escape(num and "#" + num or (r.get("name") or "?")[:1])}</span>')
    who = ppl_by_id.get(r.get("user_id")) if r.get("user_id") else None
    acct = ("You" if r.get("user_id") == me_id else "@" + (who.get("username") or who.get("display_name") or "member")) if who else (
        "Account linked" if r.get("user_id") else "No account linked yet")
    return (f'<div class="rs-card{" me" if r.get("user_id") == me_id else ""}"><div class="rs-pic">{pic}</div>'
            f'<div class="rs-num">{html.escape("#" + num if num else "#–")}</div><div class="rs-name">{html.escape(r.get("name") or "")}</div>'
            f'<div class="rs-meta">{html.escape(r.get("position") or "")}{" · " if r.get("position") else ""}'
            f'<span class="{"rs-on" if r.get("user_id") else ""}">{html.escape(acct)}</span></div></div>')


ROSTER_CSS = """<style>
.rs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin:4px 0 12px}
.rs-card{position:relative;border:1px solid #3A362E;border-radius:14px;padding:14px 12px 12px;text-align:center;
  background:linear-gradient(170deg,rgba(212,175,55,.07),rgba(0,0,0,0) 55%);transition:border-color .15s,transform .15s}
.rs-card:hover{border-color:#D4AF37;transform:translateY(-2px)}
.rs-card.me{border-color:rgba(212,175,55,.7)}
.rs-pic{width:84px;height:84px;margin:0 auto 8px;border-radius:18px;overflow:hidden;border:2px solid #D4AF37;background:#15130f;
  display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(0,0,0,.45)}
.rs-pic img{width:100%;height:100%;object-fit:cover;display:block}
.rs-pic span{font:800 1.5rem/1 Helvetica Neue,Helvetica,Arial,sans-serif;color:#F5D370}
.rs-num{font:900 1.6rem/1 Helvetica Neue,Helvetica,Arial,sans-serif;color:#F5D370;letter-spacing:-.01em}
.rs-name{font:600 .98rem/1.25 Helvetica Neue,Helvetica,Arial,sans-serif;color:#ECECEA;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rs-meta{font:400 .74rem/1.3 Helvetica Neue,Helvetica,Arial,sans-serif;color:#8D877D;margin-top:4px}
.rs-meta .rs-on{color:#3fae5a}
</style>"""


def roster_section(st, team, where="members"):
    """The Player Roster: everyone's card; the coach adds, edits, removes and links them; a player says which one is him."""
    tid, role = team["id"], team.get("role") or "player"
    k = f"rs_{where}_{tid}"
    try:
        rows = roster_cached(st, tid)
        ppl = _cached(st, f"_tp_ppl_{tid}", lambda: people(tid), [])
    except yt.SiteError as e:
        st.error(str(e))
        return
    me = next((p for p in ppl if p.get("me")), None)
    me_id = me.get("user_id") if me else None
    by_id = {p.get("user_id"): p for p in ppl}
    st.markdown(ROSTER_CSS, unsafe_allow_html=True)
    if rows:
        st.markdown('<div class="rs-grid">' + "".join(_roster_card(r, by_id, me_id) for r in rows) + "</div>", unsafe_allow_html=True)
    else:
        _empty(st, "No players on the roster yet",
               "Add each player's photo, name and number: they show everywhere - the dashboard's player lists, and the Film Room, "
               "where pointing at a player on the film shows his card." if role == "coach" else "Your coach adds the team's players here.")

    def done(msg):
        st.session_state.pop(f"_tp_roster_{tid}", None)
        st.session_state.pop(f"_tp_ppl_{tid}", None)
        st.success(msg)
        st.rerun()

    if role == "coach":
        with st.expander("+ Add a player", expanded=not rows):
            ka = f"{k}_{st.session_state.get(k + '_ver', 0)}"           # (a fresh, empty form after each player added)
            c1, c2, c3 = st.columns([3, 1, 1])
            name = c1.text_input("Name", key=f"{ka}_n", placeholder="Jake Miller")
            num = c2.text_input("Number", key=f"{ka}_no", max_chars=3, placeholder="32")
            pos = c3.selectbox("Position", POSITIONS, key=f"{ka}_p", format_func=lambda x: x or "-")
            ph = st.file_uploader("Photo (PNG, JPG or WebP)", type=["png", "jpg", "jpeg", "webp"], key=f"{ka}_ph")
            if st.button("Add to the roster", key=f"{k}_add", type="primary"):
                if not name.strip():
                    st.warning("Give the player a name.")
                elif num and not num.strip().isdigit():
                    st.warning("A number is digits only (00 to 99).")
                else:
                    try:
                        _roster_save(tid, None, {"name": name.strip()[:40], "number": num.strip() or None, "position": pos or None,
                                                 "photo": _roster_photo(ph) if ph else None})
                        st.session_state[k + "_ver"] = st.session_state.get(k + "_ver", 0) + 1
                        done(f"{name.strip()} is on the roster.")
                    except yt.SiteError as e:
                        st.error(str(e))
        if rows:
            with st.expander("Edit a player, his photo or his account"):
                lab = {r["id"]: f'#{r.get("number") or "–"} {r.get("name") or ""}' for r in rows}
                pid = st.selectbox("Player", [r["id"] for r in rows], format_func=lambda i: lab.get(i, i), key=f"{k}_e")
                r = next(x for x in rows if x["id"] == pid)
                c1, c2, c3 = st.columns([3, 1, 1])
                name = c1.text_input("Name", value=r.get("name") or "", key=f"{k}_en_{pid}")
                num = c2.text_input("Number", value=str(r.get("number") or ""), max_chars=3, key=f"{k}_eno_{pid}")
                pos0 = r.get("position") or ""
                popts = POSITIONS if pos0 in POSITIONS else POSITIONS + [pos0]
                pos = c3.selectbox("Position", popts, index=popts.index(pos0), key=f"{k}_ep_{pid}", format_func=lambda x: x or "-")
                ph = st.file_uploader("New photo", type=["png", "jpg", "jpeg", "webp"], key=f"{k}_eph_{pid}")
                players = [p for p in ppl if p.get("role") in ("player", "coach")]
                opts = [""] + [p["user_id"] for p in players]
                nm = {p["user_id"]: (p.get("member_name") or p.get("display_name") or p.get("username") or "Member") +
                      (f' (@{p["username"]})' if p.get("username") else "") for p in players}
                cur = r.get("user_id") or ""
                link = st.selectbox("His account (once he's joined the team)", opts if cur in opts else opts + [cur],
                                    index=(opts if cur in opts else opts + [cur]).index(cur),
                                    format_func=lambda u: nm.get(u, "Not linked") if u else "Not linked", key=f"{k}_el_{pid}")
                b1, b2, b3 = st.columns([1.3, 1, 3])
                if b1.button("Save changes", key=f"{k}_es_{pid}", type="primary"):
                    if num and not num.strip().isdigit():
                        st.warning("A number is digits only (00 to 99).")
                    else:
                        try:
                            f = {"name": name.strip()[:40] or r.get("name"), "number": num.strip() or None, "position": pos or None}
                            if ph:
                                f["photo"] = _roster_photo(ph)
                            else:
                                f.pop("photo", None)
                            _call("PATCH", "/rest/v1/team_players", params={"id": f"eq.{pid}"}, body=f, headers={"Prefer": "return=minimal"})
                            if (link or None) != (r.get("user_id") or None):
                                _call("POST", "/rest/v1/rpc/link_roster", body={"p": pid, "u": link or None})
                            done("Saved.")
                        except yt.SiteError as e:
                            st.error(str(e))
                if b2.button("Remove", key=f"{k}_ed_{pid}"):
                    try:
                        _call("DELETE", "/rest/v1/team_players", params={"id": f"eq.{pid}"})
                        done(f'{r.get("name")} is off the roster.')
                    except yt.SiteError as e:
                        st.error(str(e))
    elif role == "player" and rows:
        mine = next((r for r in rows if r.get("user_id") and r.get("user_id") == me_id), None)
        if mine:
            c1, c2 = st.columns([4, 1])
            c1.caption(f'You\'re #{mine.get("number") or "–"} {mine.get("name")} on the roster.')
            if c2.button("Not me", key=f"{k}_un"):
                try:
                    _call("POST", "/rest/v1/rpc/unclaim_player", body={"p": mine["id"]})
                    done("Unlinked.")
                except yt.SiteError as e:
                    st.error(str(e))
        else:
            free = [r for r in rows if not r.get("user_id")]
            if free:
                c1, c2 = st.columns([4, 1.2])
                pick = c1.selectbox("Which one is you?", [r["id"] for r in free], key=f"{k}_cl",
                                    format_func=lambda i: next(f'#{r.get("number") or "–"} {r.get("name")}' for r in free if r["id"] == i))
                c2.markdown('<div style="height:28px"></div>', unsafe_allow_html=True)
                if c2.button("This is me", key=f"{k}_clb", type="primary"):
                    try:
                        _call("POST", "/rest/v1/rpc/claim_player", body={"p": pick})
                        done("Linked: that's you.")
                    except yt.SiteError as e:
                        st.error(str(e))


def front_office(st, team):
    """Front Office, for a team: its Player Roster."""
    st.markdown(CSS + WIN_CSS, unsafe_allow_html=True)
    _section_title(st, "Front Office", team)
    st.markdown('<div class="tp-sub" style="margin-top:6px">Player Roster</div>', unsafe_allow_html=True)
    roster_section(st, team, "fo")


# ===================================================================================================== the dashboard with a profile open
NEEDS = {
    "Search by Player": ("shots", "Needs shot locations (x, y, made or missed). Upload them in My Team > Upload Data, or record "
                                  "them with the Shot Tracker."),
    "Search by Team": ("box", "Needs box scores (a row per player per game). Upload them in My Team > Upload Data."),
    "Player Stats": ("box", "Needs box scores. Upload them in My Team > Upload Data."),
    "Team Stats": ("box", "Needs box scores. Upload them in My Team > Upload Data."),
    "On/Off Lineup Network": ("lineups", "Needs lineups. Upload them, or record substitutions with the Lineup Tracker."),
}
# sections that don't read a profile's data yet: they open empty, ready for it (never with NBA data in its place)
EMPTY_SECTIONS = {"AI Search", "Search by Criteria", "Stat Formula Creator", "Coaching"}      # (Front Office: the Player Roster)


def unavailable(frames):
    """{category: what to upload} for the sections a profile's saved data can't fill yet."""
    out = {}
    for cat, (kind, msg) in NEEDS.items():
        df = frames.get(kind)
        if df is None or df.empty:
            out[cat] = msg
    return out


def sidebar_css(categories, dimmed):
    """Dims the sections a profile's data can't fill yet; hovering one shows what to upload, in a box that fits the sidebar."""
    rules = []
    for cat, msg in dimmed.items():
        if cat not in categories:
            continue
        n = categories.index(cat) + 1
        sel = f'section[data-testid="stSidebar"] .st-key-category_radio label[data-testid="stRadioOption"]:nth-of-type({n})'
        rules.append(f"{sel}{{cursor:not-allowed;position:relative}}"
                     f"{sel} > div{{opacity:.36}}"
                     f"{sel}:hover > div{{opacity:.55}}"
                     f"{sel}::after{{display:none!important}}"
                     f"{sel}:hover::before{{content:{json.dumps(msg)};display:block;position:absolute;left:0;right:0;top:calc(100% + 4px);bottom:auto;"
                     "z-index:50;box-sizing:border-box;width:auto;height:auto;max-width:100%;transform:none;background:#0d0d0d;"
                     "border:1px solid rgba(212,175,55,.6);border-radius:10px;padding:9px 11px;color:#ECECEA;"
                     "font:400 12px/1.45 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:0;white-space:normal;overflow-wrap:break-word;"
                     "text-transform:none;box-shadow:0 10px 26px rgba(0,0,0,.65);pointer-events:none}")
    return "<style>" + "".join(rules) + "</style>"


def empty_section(st, category, team, go):
    """A section that doesn't read the profile's data yet: open, empty, ready for it."""
    st.markdown(CSS, unsafe_allow_html=True)
    st.title(category)
    st.caption(team["name"])
    dim_notice(st)
    _empty(st, f"Nothing here yet for {team['name']}",
           f"{category} fills in from this profile's own data as it's added. Upload box scores, shots, lineups or anything else "
           "in My Team, and it's ready here.")
    if st.button("Upload data in My Team", key="tp_empty_up", type="primary"):
        go()


def team_home(st, team, frames, meta):
    from your_team import _badge
    kinds = sorted({m["kind"] for m in meta})
    st.markdown(f'<div style="display:flex;gap:16px;align-items:center;margin:6px 0 16px">{_badge(team)}<div>'
                f'<div class="tp-k">Sourced data</div><h1 style="margin:2px 0 0;font-family:Playfair Display,serif;font-weight:500">'
                f'{html.escape(team["name"])}</h1></div></div>', unsafe_allow_html=True)
    box = frames.get("box")
    if box is not None and not box.empty:
        try:
            mapping = up.auto_map(box.columns, up.BOX_ALIASES)
            games, _p, rep = up.build_box_frame(box_with_game(box), mapping)
            tab = up.player_table(games, "Per Game")
            c = st.columns(4)
            c[0].metric("Games", rep["games"])
            c[1].metric("Players", rep["players"])
            top = tab["PTS"].idxmax() if "PTS" in tab and len(tab) else None
            c[2].metric("Top scorer", top or "-", f"{tab.loc[top, 'PTS']:.1f} ppg" if top else None)
            c[3].metric("Points / game", f"{games.groupby('GAME')['PTS'].sum().mean():.1f}")
        except Exception:  # noqa: BLE001
            pass
    st.markdown(CSS + '<div class="tp-k" style="margin-top:14px">Saved</div>' + ("".join(
        f'<div class="tp-row"><div>{html.escape(KINDS[k].split(" (")[0])}</div><small>{sum(1 for m in meta if m["kind"] == k)} file(s)</small></div>'
        for k in kinds) if kinds else '<div class="tp-row"><div>Nothing saved yet</div><small>My Team &gt; Upload Data</small></div>'),
        unsafe_allow_html=True)
    st.caption("Every section of the sidebar now uses this data. Dimmed ones need data that hasn't been uploaded yet - hover one to see what. "
               "NBA, at the left of the Sourced Data bar at the top of the sidebar, switches back.")


def render_section(st, h, category, team, frames):
    """A sidebar section drawn from the team's data (app.py calls this when Settings say a team)."""
    st.markdown(CSS, unsafe_allow_html=True)
    set_presets(frames)
    try:                                                   # (the Player Roster: names, numbers and photos in the player lists)
        st.session_state["_up_roster"] = roster_cached(st, team["id"])
    except Exception:  # noqa: BLE001
        st.session_state["_up_roster"] = []
    st.title(f"{category}")
    st.caption(f"{team['name']} - its own saved data")
    dim_notice(st)
    if category == "Search by Player":
        up._player_tab(st, h)
    elif category in ("Search by Team", "Player Stats", "Team Stats"):
        if category == "Player Stats":
            st.session_state.setdefault("up_tm_viz", "Roster Table")
        up._team_tab(st, h)
    elif category == "On/Off Lineup Network":
        st.session_state["up_tm_viz"] = "Lineup Network"
        up._lineup_section(st, h, __import__("visuals"), _lineup_show(st, h))
    clear_presets()
    st.session_state.pop("_up_roster", None)


def _lineup_show(st, h):
    def show(fig_key, title, builder, extra, color):
        sig = up._sig(fig_key, extra, color)
        try:
            fig = up._cached(st, fig_key, sig, builder)
        except Exception as e:  # noqa: BLE001
            st.error(f"Couldn't draw this chart: {e}")
            return
        up._show(st, h, fig, title, fig_key, sig)
    return show
