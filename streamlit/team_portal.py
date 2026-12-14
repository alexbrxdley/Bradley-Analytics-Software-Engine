"""
team_portal.py -- a team's own space on the dashboard (Your Team > The Team), different for each role, the way a
school's course site is different for teachers and students:

  Coach / admin  Upload Data (any file: Excel, CSV, GameChanger, iScore, MaxPreps, Hudl, your own sheets, photos of
                 paper scoresheets) -> organized and saved to the team; Team Data; Charts; Shot Tracker; Lineup
                 Tracker; Assignments; Members (codes, parents waiting for approval)
  Player         Charts, My Stats, Assignments
  Parent         Team Stats, My Player (their child's stats only; never assignments)

Joining: coaches use the coach code, players the player code; a parent uses the player code with their child's name
and waits for a coach to approve them (supabase/schema-6.sql).

Saved data (`team_data`: kind, title, columns, rows) is what the dashboard's other sections use when the sidebar's
Settings say "My team's data" (see sources_for / app.py).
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
def load_frames(team_id, kinds=None):
    """{kind: DataFrame} with every saved dataset of that kind stacked together (cached for this session)."""
    import streamlit as st
    key = f"_tp_frames_{team_id}"
    if key not in st.session_state:
        meta = list_data(team_id)
        got = get_rows([m["id"] for m in meta if m["kind"] != "other"])
        frames = {}
        for g in got:
            try:
                df = pd.DataFrame(g.get("rows") or [], columns=g.get("cols") or None)
            except Exception:  # noqa: BLE001
                continue
            frames.setdefault(g["kind"], []).append(df)
        st.session_state[key] = ({k: pd.concat(v, ignore_index=True, sort=False) for k, v in frames.items()}, meta)
    frames, meta = st.session_state[key]
    return ({k: v for k, v in frames.items() if not kinds or k in kinds}), meta


def forget(team_id):
    import streamlit as st
    st.session_state.pop(f"_tp_frames_{team_id}", None)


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
.tp-src{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 2px}
.tp-src span{font:700 11px/1 'Source Sans',sans-serif;letter-spacing:.05em;padding:6px 10px;border-radius:999px;color:#F5D370;
  border:1px solid rgba(212,175,55,.4);background:rgba(212,175,55,.06)}
.tp-row{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:10px 12px;border:1px solid #24221e;border-radius:10px;margin-bottom:8px}
.tp-row small{color:#9c988e}
.tp-k{font:700 10px/1 'Source Sans',sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#D4AF37}
.st-key-tp_shot_inbox,.st-key-tp_lu_inbox{display:none!important}
</style>"""


def render(st, h, team):
    st.markdown(CSS, unsafe_allow_html=True)
    role = team.get("role") or "player"
    tid = team["id"]
    sections = {"coach": ["Upload Data", "Team Data", "Charts", "Shot Tracker", "Lineup Tracker", "Assignments", "Members"],
                "player": ["Charts", "My Stats", "Assignments"],
                "parent": ["Team Stats", "My Player"]}.get(role, ["Charts"])
    sec = st.radio("Section:", sections, horizontal=True, key=f"tp_sec_{role}")
    try:
        frames, meta = load_frames(tid)
    except yt.SiteError as e:
        st.error(str(e))
        return
    clear_presets()
    if sec == "Upload Data":
        _upload(st, h, team)
    elif sec == "Team Data":
        _team_data(st, team, meta)
    elif sec in ("Charts", "Team Stats"):
        _charts(st, h, frames, None)
    elif sec in ("My Stats", "My Player"):
        _mine(st, h, team, frames, role)
    elif sec == "Shot Tracker":
        _shot_tracker(st, team, frames)
    elif sec == "Lineup Tracker":
        _lineup_tracker(st, team, frames)
    elif sec == "Assignments":
        _assignments(st, team, role)
    elif sec == "Members":
        _members(st, team)


def _upload(st, h, team):
    st.markdown('<div class="tp-k">Any kind of data you keep</div>'
                '<div class="tp-src">' + "".join(f"<span>{html.escape(s)}</span>" for s in SOURCES) + "</div>",
                unsafe_allow_html=True)
    files = st.file_uploader("Upload your team's stats - any file", accept_multiple_files=True, key="tp_upload",
                             help="Box scores, shot charts, lineups, rosters, schedules, league standings - from any app or "
                                  "your own sheets. Photos of paper scoresheets are read for you.")
    if not files:
        st.caption("Drop in anything - an Excel workbook (every sheet is read), a CSV or text export from GameChanger, iScore, "
                   "MaxPreps or Hudl, a PDF, or a photo of a paper scoresheet. Each table is sorted into box scores, shots, lineups, "
                   "rosters, schedules or league stats, and saved to the team.")
        return
    for f in files if isinstance(files, list) else [files]:
        data, name = f.getvalue(), f.name
        sig = f"tp_read_{name}_{len(data)}"
        if sig not in st.session_state:
            try:
                with h.loading(f"Reading {name}"):
                    st.session_state[sig] = ("ok", read_any(data, name))
            except Exception as e:  # noqa: BLE001
                st.session_state[sig] = ("err", str(e) if isinstance(e, up.UploadError) else f"Couldn't read it ({type(e).__name__}: {e})")
        status, got = st.session_state[sig]
        if status == "err":
            st.error(f"{name}: {got}")
            continue
        for i, (label, df) in enumerate(got):
            k = f"{sig}_{i}"
            st.markdown(f"**{html.escape(label)}** - {len(df)} rows, {len(df.columns)} columns")
            st.dataframe(df.head(12))
            guess = classify(df)
            c1, c2, c3 = st.columns([2, 2, 1])
            kind = c1.selectbox("This is:", list(KINDS), index=list(KINDS).index(guess), format_func=KINDS.get, key=f"{k}_kind")
            title = c2.text_input("Name it:", value=re.sub(r"\.[a-z0-9]+$", "", label, flags=re.I)[:80], key=f"{k}_title")
            with c3:
                st.markdown('<div style="height:28px"></div>', unsafe_allow_html=True)
                if st.session_state.get(f"{k}_saved"):
                    st.success("Saved")
                elif st.button("Save to team", key=f"{k}_save", type="primary"):
                    try:
                        save_data(team["id"], kind, title or label, name, df)
                        st.session_state[f"{k}_saved"] = True
                        forget(team["id"])
                        st.rerun()
                    except yt.SiteError as e:
                        st.error(f"Couldn't save it: {e}")
            if kind == "other":
                st.caption("Kept as it is: it's saved with the team, but no chart reads it yet.")


def _team_data(st, team, meta):
    if not meta:
        st.info("Nothing saved yet - start with Upload Data, the Shot Tracker or the Lineup Tracker.")
        return
    for m in meta:
        c1, c2 = st.columns([6, 1])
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
        st.info("No stats saved for this team yet." + (" A coach adds them in Upload Data, the Shot Tracker or the Lineup Tracker." if not only_player else ""))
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
        st.info("Your player isn't set yet." if role == "player" else
                "Your child's name will show here once the coach has approved you and their stats are uploaded.")
        return
    st.markdown(f'<div class="tp-k">{"My stats" if role == "player" else "My player"}</div><h3 style="margin-top:4px">{html.escape(me)}</h3>',
                unsafe_allow_html=True)
    _charts(st, h, frames, me)


def _members(st, team):
    st.markdown(f'<div class="tp-row"><div><div class="tp-k">Player code</div><b style="color:#F5D370;letter-spacing:.1em">{html.escape(team.get("player_code") or "")}</b>'
                f'</div><small>Players join with it. Parents use it too, and wait for your approval.</small></div>'
                f'<div class="tp-row"><div><div class="tp-k">Coach code</div><b style="color:#F5D370;letter-spacing:.1em">{html.escape(team.get("coach_code") or "")}</b>'
                f'</div><small>Only for other coaches and admins.</small></div>', unsafe_allow_html=True)
    try:
        reqs = requests_list(team["id"])
        ppl = people(team["id"])
    except yt.SiteError as e:
        st.error(str(e))
        return
    st.subheader(f"Waiting for approval ({len(reqs)})")
    if not reqs:
        st.caption("No parents waiting.")
    for r in reqs:
        c1, c2, c3 = st.columns([5, 1, 1])
        who = r.get("display_name") or r.get("username") or "A parent"
        c1.markdown(f'<div class="tp-row"><div>{html.escape(who)} <small>parent of</small> <b>{html.escape(r["child"])}</b></div>'
                    f'<small>{html.escape(r.get("note") or "")}</small></div>', unsafe_allow_html=True)
        if c2.button("Approve", key=f"tp_ok_{r['id']}", type="primary"):
            answer(r["id"], True)
            st.rerun()
        if c3.button("Deny", key=f"tp_no_{r['id']}"):
            answer(r["id"], False)
            st.rerun()
    st.subheader(f"Members ({len(ppl)})")
    for p in ppl:
        role = {"coach": "Coach / admin", "player": "Player", "parent": "Parent"}.get(p.get("role"), p.get("role"))
        extra = f' - {html.escape(p["player_name"])}' if p.get("player_name") else ""
        st.markdown(f'<div class="tp-row"><div>{html.escape(p.get("display_name") or p.get("username") or "Member")}{extra}</div>'
                    f'<small>{role}</small></div>', unsafe_allow_html=True)


def _assignments(st, team, role):
    try:
        items = assignments(team["id"])
        done = my_status() if role == "player" else {}
    except yt.SiteError as e:
        st.error(str(e))
        return
    if role == "coach":
        with st.expander("New assignment", expanded=not items):
            t = st.text_input("Title:", key="tp_as_title", max_chars=80, placeholder="ex. 100 corner threes before Friday")
            b = st.text_area("Details:", key="tp_as_body", max_chars=2000)
            c1, c2 = st.columns(2)
            due_txt = c1.text_input("Due (optional):", key="tp_as_due", max_chars=10, placeholder="ex. 2027-01-15")
            try:
                import datetime as _dt
                due = _dt.date.fromisoformat(due_txt.strip()) if (due_txt or "").strip() else None
            except ValueError:
                due = None
                st.caption("Write the due date like 2027-01-15.")
            chart = c2.text_input("Chart or stat to look at (optional):", key="tp_as_chart", max_chars=30)
            if st.button("Post to the team", key="tp_as_go", type="primary"):
                if len((t or "").strip()) < 2:
                    st.error("Give it a title.")
                else:
                    add_assignment(team["id"], t.strip(), (b or "").strip(), due, (chart or "").strip())
                    for k in ("tp_as_title", "tp_as_body", "tp_as_chart", "tp_as_due"):
                        st.session_state.pop(k, None)
                    st.rerun()
    if not items:
        st.caption("No assignments yet.")
    for a in items:
        is_done = bool((done.get(a["id"]) or {}).get("done_at"))
        due = f" &middot; due {html.escape(a['due_on'])}" if a.get("due_on") else ""
        st.markdown(f'<div class="tp-row" style="display:block"><div class="tp-k">{"Done" if is_done else "Assignment"}{due}</div>'
                    f'<b>{html.escape(a["title"])}</b><div style="color:#cfc9bb;margin-top:4px;white-space:pre-wrap">{html.escape(a.get("body") or "")}</div>'
                    + (f'<small>Look at: {html.escape(a["chart"])}</small>' if a.get("chart") else "") + "</div>", unsafe_allow_html=True)
        if role == "player":
            if st.button("Mark not done" if is_done else "Mark done", key=f"tp_done_{a['id']}"):
                mark_done(a["id"], not is_done)
                st.rerun()
        elif role == "coach" and st.button("Delete", key=f"tp_asdel_{a['id']}"):
            _call("DELETE", "/rest/v1/team_assignments", params={"id": f"eq.{a['id']}"})
            st.rerun()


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
    components.html(SHOT_TRACKER.replace("__ROSTER__", json.dumps(player_names(frames))), height=780)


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
    components.html(LINEUP_TRACKER.replace("__ROSTER__", json.dumps(player_names(frames))), height=760)


def _flash(st):
    if st.session_state.get("_tp_msg"):
        st.success(st.session_state.pop("_tp_msg"))
    if st.session_state.get("_tp_err"):
        st.error("Couldn't save: " + st.session_state.pop("_tp_err"))


_TRACK_CSS = """
<style>
html,body{margin:0;background:transparent;color:#ececea;font-family:"Source Sans","Source Sans Pro",Arial,sans-serif}
.w{padding:4px 2px}
.top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
input,select{background:#14130f;color:#fff;border:1px solid #3a372f;border-radius:8px;padding:8px 10px;font-size:14px}
button{cursor:pointer;border-radius:999px;padding:8px 14px;font:700 13px/1 inherit;border:1px solid rgba(212,175,55,.55);background:transparent;color:#F5D370}
button.on{background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B);color:#0d0d0d;border-color:transparent}
button.ghost{border-color:#3a372f;color:#cfc9bb}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px}
.chip{padding:6px 11px;border-radius:999px;border:1px solid #3a372f;color:#cfc9bb;cursor:pointer;font-size:13px;user-select:none}
.chip.on{border-color:#F5D370;color:#F5D370;background:rgba(212,175,55,.08)}
.k{font:700 10.5px/1 sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#D4AF37;margin:8px 0 4px}
.save{width:100%;margin-top:10px;padding:12px}
.note{color:#9c988e;font-size:12px}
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
  : '<path d="M'+(s[1]-6)+' '+(s[2]-6)+'L'+(s[1]+6)+' '+(s[2]+6)+'M'+(s[1]+6)+' '+(s[2]-6)+'L'+(s[1]-6)+' '+(s[2]+6)+'" stroke="#9c988e" stroke-width="2.5"/>'; }).join('');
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


# ===================================================================================================== the dashboard's Settings
NEEDS = {
    "Search by Player": ("shots", "Not enough data available to generate shot charts. Upload shot locations (x, y and made or "
                                  "missed) in Your Team > Upload Data, or record them with the Shot Tracker."),
    "Search by Team": ("box", "Not enough data available for team charts. Upload box scores (a row per player per game) in "
                              "Your Team > Upload Data."),
    "Player Stats": ("box", "Not enough data available for player pages. Upload box scores in Your Team > Upload Data."),
    "Team Stats": ("box", "Not enough data available for the team page. Upload box scores in Your Team > Upload Data."),
    "Season Stats": ("league", "Not enough data available for league pages. Upload every team's season stats in Your Team > "
                               "Upload Data."),
    "On/Off Lineup Network": ("lineups", "Not enough data available for lineup networks. Upload lineups, or record substitutions "
                                         "with the Lineup Tracker."),
}
NBA_ONLY = {"AI Search", "Search by Criteria", "Stat Formula Creator", "Front Office", "Coaching", "Draft & Leaders"}
NBA_ONLY_MSG = "Uses NBA data only for now - switch Settings (bottom of the sidebar) back to NBA to open it."


def unavailable(frames):
    """{category: reason} for the sections a team's saved data can't fill."""
    out = {c: NBA_ONLY_MSG for c in NBA_ONLY}
    for cat, (kind, msg) in NEEDS.items():
        df = frames.get(kind)
        if df is None or df.empty:
            out[cat] = msg
    return out


def sidebar_css(categories, dimmed):
    rules = []
    for cat, msg in dimmed.items():
        if cat not in categories:
            continue
        n = categories.index(cat) + 1
        sel = f'section[data-testid="stSidebar"] label[data-testid="stRadioOption"]:nth-of-type({n})'
        rules.append(f"{sel}{{cursor:not-allowed;position:relative}}"
                     f"{sel} > div{{opacity:.36}}"
                     f"{sel}:hover > div{{opacity:.55}}"
                     f"{sel}:hover::after{{content:{json.dumps(msg)};position:absolute;left:0;width:230px;top:100%;z-index:50;"
                     "background:#0d0d0d;border:1px solid rgba(212,175,55,.6);border-radius:8px;padding:8px 10px;color:#ececea;"
                     "font-size:12px;line-height:1.4;white-space:normal;box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:none}")
    return "<style>" + "".join(rules) + "</style>"


def team_home(st, team, frames, meta):
    from your_team import _badge
    kinds = sorted({m["kind"] for m in meta})
    st.markdown(f'<div style="display:flex;gap:16px;align-items:center;margin:6px 0 16px">{_badge(team)}<div>'
                f'<div class="tp-k">Your team\'s data</div><h1 style="margin:2px 0 0;font-family:Playfair Display,serif;font-weight:500">'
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
            c[3].metric("Team points / game", f"{games.groupby('GAME')['PTS'].sum().mean():.1f}")
        except Exception:  # noqa: BLE001
            pass
    st.markdown('<div class="tp-k" style="margin-top:14px">Saved</div>' + "".join(
        f'<div class="tp-row"><div>{html.escape(KINDS[k].split(" (")[0])}</div><small>{sum(1 for m in meta if m["kind"] == k)} file(s)</small></div>'
        for k in kinds) if kinds else '<div class="tp-row"><div>Nothing saved yet</div><small>Your Team &gt; Upload Data</small></div>',
        unsafe_allow_html=True)
    st.caption("The sidebar's sections now use this team's data. Dimmed ones need data that hasn't been uploaded yet - hover one to see what.")


def render_section(st, h, category, team, frames):
    """A sidebar section drawn from the team's data (app.py calls this when Settings say a team)."""
    st.markdown(CSS, unsafe_allow_html=True)
    set_presets(frames)
    st.title(f"{category}")
    st.caption(f"{team['name']} - your team's saved data")
    if category == "Search by Player":
        up._player_tab(st, h)
    elif category in ("Search by Team", "Player Stats", "Team Stats"):
        if category == "Player Stats":
            st.session_state.setdefault("up_tm_viz", "Roster Table")
        up._team_tab(st, h)
    elif category == "Season Stats":
        up._league_tab(st, h)
    elif category == "On/Off Lineup Network":
        st.session_state["up_tm_viz"] = "Lineup Network"
        up._lineup_section(st, h, __import__("visuals"), _lineup_show(st, h))
    clear_presets()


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
