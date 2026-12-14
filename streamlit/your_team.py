"""
your_team.py -- the first step of the "Your Team" page: whose data this is.

"This data is for:" The Player / The Team / The League. Each one first needs its profile: a team (or a player's
profile, or a league) that you created or joined. Pick one of yours, or Create / Join one; the upload tools open once
one is chosen.

Profiles live in the website's accounts (Supabase: the `teams` table, with kind = player / team / league; joining uses
the same codes as the website's teams: the player code makes you a member, the coach code a coach). The dashboard on
the website knows who is signed in (dashboard/py/ba_web.py); anywhere else this page asks you to sign in on the website.
"""
from __future__ import annotations

import datetime as _dt
import html
import json
import time

LEVELS = ["High school", "College", "AAU / Club", "Middle school", "Rec / Adult", "Pro", "Other"]
NOUN = {"player": "Player Profile", "team": "Team", "league": "League"}
FIELDS = "id,name,short_name,level,season,logo_url,color_primary,color_secondary,kind,player_code,coach_code"


class SiteError(Exception):
    pass


# ----------------------------------------------------------------------------------------------------- the website
def _site():
    """(account, supabase) when the dashboard runs on the website and someone is signed in, else (None, settings)."""
    try:
        import ba_web
    except ImportError:
        return None, None
    return ba_web.account(), ba_web.supabase()


def _call(method, path, *, body=None, params=None, headers=None, raw=None, content_type=None):
    import requests
    acct, sb = _site()
    if not acct or not sb:
        raise SiteError("Sign in on the website first.")
    h = {"apikey": sb["key"], "Authorization": f"Bearer {acct['access_token']}"}
    h.update(headers or {})
    if raw is not None:
        h["Content-Type"] = content_type or "application/octet-stream"
        data = raw
    elif body is not None:
        h["Content-Type"] = "application/json"
        data = json.dumps(body)
    else:
        data = None
    r = requests.request(method, sb["url"].rstrip("/") + path, params=params, data=data, headers=h, timeout=30)
    if r.status_code >= 400:
        try:
            j = r.json()
            msg = j.get("message") or j.get("error_description") or j.get("error") or r.text
        except Exception:  # noqa: BLE001
            msg = r.text
        if r.status_code == 401:
            msg = "Your sign-in has expired - reload the page (or sign in again) and try once more."
        raise SiteError(str(msg)[:300])
    try:
        return r.json()
    except Exception:  # noqa: BLE001
        return None


def my_profiles(kind):
    acct, _ = _site()
    rows = _call("GET", "/rest/v1/team_members", params={"select": f"role,teams({FIELDS})", "user_id": f"eq.{acct['user_id']}"}) or []
    out = []
    for r in rows:
        t = r.get("teams") or {}
        if t and (t.get("kind") or "team") == kind:
            t = dict(t)
            t["role"] = r.get("role")
            out.append(t)
    return sorted(out, key=lambda t: t["name"].lower())


def create_profile(kind, values, logo=None):
    row = _call("POST", "/rest/v1/teams", body=dict(values, kind=kind), headers={"Prefer": "return=representation"})
    t = (row or [{}])[0]
    if logo is not None and t.get("id"):
        name = getattr(logo, "name", "logo.png")
        ext = (name.rsplit(".", 1)[-1] or "png").lower()
        ctype = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp", "svg": "image/svg+xml"}.get(ext, "image/png")
        path = f"{t['id']}/logo-{int(time.time())}.{ext}"
        _call("POST", f"/storage/v1/object/team-logos/{path}", raw=logo.getvalue(), content_type=ctype, headers={"x-upsert": "true"})
        _, sb = _site()
        url = f"{sb['url'].rstrip('/')}/storage/v1/object/public/team-logos/{path}"
        _call("PATCH", "/rest/v1/teams", params={"id": f"eq.{t['id']}"}, body={"logo_url": url})
        t["logo_url"] = url
    return t


def join_profile(code):
    return _call("POST", "/rest/v1/rpc/join_team", body={"code": code}) or {}


def _season_now():
    d = _dt.date.today()
    y = d.year if d.month >= 8 else d.year - 1
    return f"{y}-{str(y + 1)[2:]}"


# ----------------------------------------------------------------------------------------------------- the page
def _badge(t):
    c1, c2 = t.get("color_primary") or "#D4AF37", t.get("color_secondary") or "#111111"
    short = html.escape((t.get("short_name") or t.get("name") or "?")[:4].upper())
    logo = (f'<img src="{html.escape(t["logo_url"])}" alt="" style="width:100%;height:100%;object-fit:contain">'
            if t.get("logo_url") else f'<span style="color:{c2};font-weight:700;font-size:.8rem">{short}</span>')
    return (f'<span style="display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;'
            f'border-radius:50%;background:{c1};border:2px solid {c2};overflow:hidden;flex:0 0 42px">{logo}</span>')


def _card(st, t, kind):
    bits = [x for x in (t.get("level") if kind != "player" else None, t.get("season")) if x]
    codes = ""
    if t.get("role") == "coach":
        codes = (f'<div style="margin-top:6px;font-size:.8rem;color:#9a9a9a">Invite codes - player: '
                 f'<b style="color:#F5D370;letter-spacing:.08em">{html.escape(t.get("player_code") or "")}</b> &nbsp; '
                 f'coach: <b style="color:#F5D370;letter-spacing:.08em">{html.escape(t.get("coach_code") or "")}</b></div>')
    st.markdown(
        f'<div class="bq-info-card" style="display:flex;gap:14px;align-items:center">{_badge(t)}<div>'
        f'<div class="bq-info-card-title" style="margin:0">{html.escape(t["name"])}</div>'
        f'<div class="bq-info-card-body" style="font-size:.85rem">{html.escape(" - ".join(bits) or NOUN[kind])}'
        f'{" - " + ("Coach" if t.get("role") == "coach" else "Member")}</div>{codes}</div></div>',
        unsafe_allow_html=True)


def gate(st, h, kind):
    """Draws the "whose data" step. Returns the chosen profile (a dict) once there is one, else None."""
    noun = NOUN[kind]
    create, join = f"Create a {noun}", f"Join a {noun}"
    acct, sb = _site()
    if not acct or not sb:
        h.info_card(f"Sign in to start",
                    f"Your {noun.lower()} keeps your uploads together. Sign in (or create a free account) with the "
                    "profile button at the top right of the website, then come back here to create or join one.")
        return None
    cache_key = f"_yt_mine_{kind}"
    if cache_key not in st.session_state:
        try:
            st.session_state[cache_key] = my_profiles(kind)
        except SiteError as e:
            st.error(str(e))
            return None
    mine = st.session_state[cache_key]
    names = [t["name"] for t in mine]
    pick_key = f"yt_pick_{kind}"
    if st.session_state.get(f"_yt_select_{kind}"):
        st.session_state[pick_key] = st.session_state.pop(f"_yt_select_{kind}")
    choice = st.radio(f"{noun}:", names + [create, join], horizontal=True, key=pick_key)

    if choice == create:
        _create_form(st, h, kind, noun)
        return None
    if choice == join:
        _join_form(st, kind, noun)
        return None
    t = next((x for x in mine if x["name"] == choice), None)
    if t is None:
        return None
    _card(st, t, kind)
    return t


def _refresh(st, kind, select=None):
    st.session_state.pop(f"_yt_mine_{kind}", None)
    if select:
        st.session_state[f"_yt_select_{kind}"] = select
    st.rerun()


def _create_form(st, h, kind, noun):
    p = f"yt_new_{kind}"
    name = st.text_input(f"{noun} name:", key=f"{p}_name", max_chars=60,
                         placeholder={"player": "e.g. Jordan Smith", "team": "e.g. Lincoln High Varsity", "league": "e.g. Metro Summer League"}[kind])
    c1, c2 = st.columns(2)
    short = c1.text_input("Short name (up to 6 letters):", key=f"{p}_short", max_chars=6)
    season = c2.text_input("Season:", value=_season_now(), key=f"{p}_season", max_chars=20)
    level = st.selectbox("Level:", LEVELS, key=f"{p}_level") if kind != "player" else "Other"
    c3, c4 = st.columns(2)
    col1 = c3.color_picker("Main color:", "#7A1F2B", key=f"{p}_c1")
    col2 = c4.color_picker("Second color:", "#F2C94C", key=f"{p}_c2")
    logo = st.file_uploader("Logo or picture (optional):", type=["png", "jpg", "jpeg", "webp", "svg"], key=f"{p}_logo")
    if st.button(f"Create {noun}", key=f"{p}_go", type="primary"):
        if len((name or "").strip()) < 2:
            st.error("Give it a name (at least 2 letters).")
            return
        try:
            t = create_profile(kind, {"name": name.strip(), "short_name": (short or "").strip().upper() or None,
                                      "level": level, "season": (season or "").strip() or None,
                                      "color_primary": col1.upper(), "color_secondary": col2.upper()}, logo)
        except SiteError as e:
            st.error(f"Couldn't create it: {e}")
            return
        for k in ("name", "short", "season", "level", "c1", "c2", "logo"):
            st.session_state.pop(f"{p}_{k}", None)
        _refresh(st, kind, t.get("name"))


def _join_form(st, kind, noun):
    code = st.text_input(f"{noun} code:", key=f"yt_join_{kind}", max_chars=12,
                         help=f"The {noun.lower()}'s coach or owner finds its codes on its card here. The player code "
                              "makes you a member; the coach code a coach.")
    if st.button(f"Join {noun}", key=f"yt_join_{kind}_go", type="primary"):
        if not (code or "").strip():
            st.error("Type the code first.")
            return
        try:
            r = join_profile(code.strip())
        except SiteError as e:
            st.error(str(e))
            return
        st.session_state.pop(f"yt_join_{kind}", None)
        _refresh(st, kind, r.get("name"))
