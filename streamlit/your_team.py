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

LEVELS = ["High School", "College / University", "AAU", "Little League", "Middle School", "Rec / Adult", "Pro", "Other"]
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
    try:
        rows = _call("GET", "/rest/v1/team_members", params={"select": f"role,player_name,teams({FIELDS})", "user_id": f"eq.{acct['user_id']}"}) or []
    except SiteError:       # (before supabase/schema-6.sql: no player_name yet)
        rows = _call("GET", "/rest/v1/team_members", params={"select": f"role,teams({FIELDS})", "user_id": f"eq.{acct['user_id']}"}) or []
    out = []
    for r in rows:
        t = r.get("teams") or {}
        if t and (t.get("kind") or "team") == kind:
            t = dict(t)
            t["role"] = r.get("role")
            t["player_name"] = r.get("player_name")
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
    """The logo itself (no circle around it); without a logo, the abbreviation in the team's colors."""
    if t.get("logo_url"):
        return (f'<img src="{html.escape(t["logo_url"])}" alt="" '
                f'style="width:46px;height:46px;object-fit:contain;flex:0 0 46px">')
    c1 = t.get("color_primary") or "#FFFFFF"
    short = html.escape((t.get("short_name") or t.get("name") or "?")[:6].upper())
    return f'<span style="color:{c1};font-weight:700;font-size:1.05rem;letter-spacing:.04em;flex:0 0 auto">{short}</span>'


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
        f'{" - " + {"coach": "Coach / admin", "parent": "Parent"}.get(t.get("role"), "Player" if kind == "team" else "Member")}</div>{codes}</div></div>',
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
                         placeholder={"player": "ex. Player Name", "team": "ex. High School Varsity Team", "league": "ex. Summer League"}[kind])
    c1, c2 = st.columns(2)
    short = c1.text_input("Abbreviation:", key=f"{p}_short", max_chars=6)
    season = c2.text_input("Season:", value=_season_now(), key=f"{p}_season", max_chars=20)
    level = st.selectbox("Level:", LEVELS, key=f"{p}_level") if kind != "player" else "Other"
    c3, c4 = st.columns(2)
    col1 = c3.color_picker("Main color:", "#FFFFFF", key=f"{p}_c1")
    col2 = c4.color_picker("Second color:", "#FFFFFF", key=f"{p}_c2")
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
    if kind == "team":
        as_ = st.radio("I'm joining as:", ["Coach / Admin", "Player", "Parent"], horizontal=True, key="yt_join_as")
        if as_ == "Parent":
            _parent_form(st)
            return
        st.caption({"Coach / Admin": "Use the team's coach code (any coach on the team sees it on the team's card).",
                    "Player": "Use the team's player code - your coach has it."}[as_])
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


def _parent_form(st):
    """A parent asks to see their child's stats: the team's player code + the child's name; a coach approves it."""
    st.caption("Parents see their child's stats and the team's stats (not the coach's assignments). Use the team's player code; "
               "a coach approves you.")
    code = st.text_input("Team's player code:", key="yt_par_code", max_chars=12)
    child = st.text_input("Your child's name (as the team lists it):", key="yt_par_child", max_chars=60, placeholder="ex. Player Name")
    note = st.text_input("A note for the coach (optional):", key="yt_par_note", max_chars=300)
    if st.button("Ask to join", key="yt_par_go", type="primary"):
        if not (code or "").strip() or not (child or "").strip():
            st.error("Fill in the code and your child's name.")
        else:
            try:
                import team_portal
                r = team_portal.request_parent(code.strip(), child.strip(), (note or "").strip() or None)
                st.success(f"Sent - a coach of {r.get('name', 'the team')} will approve you. The team shows up here once they do.")
                for k in ("yt_par_code", "yt_par_child", "yt_par_note"):
                    st.session_state.pop(k, None)
            except SiteError as e:
                st.error(str(e))
    try:
        import team_portal
        mine = team_portal.my_requests()
    except Exception:  # noqa: BLE001
        mine = []
    for r in mine:
        st.markdown(f"- **{html.escape(r.get('team', ''))}** - parent of {html.escape(r.get('child', ''))}: "
                    f"{ {'pending': 'waiting for the coach', 'approved': 'approved', 'denied': 'not approved'}.get(r.get('status'), r.get('status')) }")
