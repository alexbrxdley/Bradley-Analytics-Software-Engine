"""
your_team.py -- the "My Team" page (or "My Player Profile" when a player profile is open): your profiles.

Every profile is a player profile, a team or a league that you created or joined. The one that's open is the one picked
in the "Sourced Data" bar at the top of the sidebar (NBA, or one of yours), and the whole dashboard uses its data.
My Team shows the open profile's own page (team_portal.py): its header with a switcher to your other profiles (like
switching accounts on Instagram), then its sections. With NBA open it lists your profiles to open one, and a smaller
box creates or joins another.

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
ROLE_NAME = {"coach": "Coach / Admin", "player": "Player", "parent": "Family & Friends"}
KIND_NAME = {"player": "Player Profile", "team": "Team", "league": "League"}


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


def _member_rows(acct):
    last = None
    for sel in (f"role,player_name,label,teams({FIELDS})", f"role,player_name,teams({FIELDS})", f"role,teams({FIELDS})"):
        try:            # (older databases: no label before schema-7.sql, no player_name before schema-6.sql)
            return _call("GET", "/rest/v1/team_members", params={"select": sel, "user_id": f"eq.{acct['user_id']}"}) or []
        except SiteError as e:
            last = e
            if "expired" in str(e):
                raise
    raise last


def all_profiles():
    """Every profile you created or joined (players, teams and leagues), each with your role on it."""
    acct, _ = _site()
    out = []
    for r in _member_rows(acct):
        t = r.get("teams") or {}
        if t:
            t = dict(t)
            t["kind"] = t.get("kind") or "team"
            t["role"] = r.get("role")
            t["player_name"] = r.get("player_name")
            t["label"] = r.get("label")
            out.append(t)
    order = {"player": 0, "team": 1, "league": 2}
    return sorted(out, key=lambda t: (order.get(t["kind"], 3), t["name"].lower()))


def my_profiles(kind):
    return [t for t in all_profiles() if t["kind"] == kind]


def profiles(st, refresh=False):
    """all_profiles(), kept for this session (per signed-in account). [] when signed out; None when it couldn't be read."""
    acct, sb = _site()
    if not acct or not sb:
        return []
    import time as _time
    key = "_yt_all_" + str(acct.get("user_id"))
    if refresh:
        st.session_state.pop(key, None)
    got = st.session_state.get(key)
    # read again when there's nothing yet, when the last read found none (a sign-in that wasn't ready yet reads as
    # "no profiles"), and every 2 minutes (a team just joined or created somewhere else)
    if not got or not got[1] or _time.time() - got[0] > 120:
        try:
            got = (_time.time(), all_profiles())
            st.session_state[key] = got
        except Exception:  # noqa: BLE001 -- not kept: the next run tries again (an expired sign-in is refreshed by the page)
            return got[1] if got else None
    return got[1]


def forget_profiles(st):
    for k in [k for k in list(st.session_state) if str(k).startswith("_yt_all_")]:
        st.session_state.pop(k, None)


def my_username(st):
    """Your @username on the website (without the @), when the dashboard runs there and you're signed in; else None."""
    acct, sb = _site()
    if not acct or not sb:
        return None
    key = "_yt_uname_" + str(acct.get("user_id"))
    if key not in st.session_state:
        try:
            st.session_state[key] = _call("POST", "/rest/v1/rpc/my_username", body={}) or None
        except SiteError:
            return None
    return st.session_state[key]


def post_to_profile(entry_id, name, description, source, image_path, kind="chart"):
    """A community upload also shows on your profile (supabase/schema-8.sql): its picture and a post. Best effort."""
    acct, sb = _site()
    if not acct or not sb:
        return
    url = None
    try:
        if image_path:
            ext = image_path.rsplit(".", 1)[-1].lower()
            path = f"{acct['user_id']}/{entry_id}.{ext}"
            with open(image_path, "rb") as f:
                _call("POST", f"/storage/v1/object/community/{path}", raw=f.read(),
                      content_type={"gif": "image/gif", "jpg": "image/jpeg"}.get(ext, "image/png"), headers={"x-upsert": "true"})
            url = f"{sb['url'].rstrip('/')}/storage/v1/object/public/community/{path}"
        _call("POST", "/rest/v1/community_posts", body={"kind": kind, "name": name[:120], "description": (description or None) and description[:600],
                                                         "image_url": url, "source": (source or "")[:80], "ref": entry_id},
              headers={"Prefer": "return=minimal"})
    except Exception:  # noqa: BLE001
        pass


def user_link(user):
    """@username, linking to their profile on the website (opens the whole page, not inside the dashboard)."""
    u = html.escape(str(user).lstrip("@"))
    return f'<a href="/profile.html?u={u}" target="_top" data-ba-user="{u}" style="color:#F5D370;text-decoration:none;font-weight:600">@{u}</a>'


def short_label(t):
    """The profile's name in the Sourced Data bar: your own short name for it, else its abbreviation, else its name."""
    n = (t.get("label") or t.get("short_name") or t.get("name") or "?").strip()
    return n if len(n) <= 16 else n[:15].rstrip() + "…"


def set_label(team_id, label):
    _call("POST", "/rest/v1/rpc/set_profile_label", body={"t": team_id, "label": (label or "").strip()[:16]})


def role_name(t):
    if t.get("role") == "coach":
        return {"player": "Owner", "league": "Admin"}.get(t.get("kind"), "Coach / Admin")
    return ROLE_NAME.get(t.get("role"), "Member")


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


def set_member_profile(team_id, me):
    """Your own profile on a team or league (supabase/schema-11.sql); quietly skipped before that's set up."""
    try:
        _call("POST", "/rest/v1/rpc/set_member_profile", body={"t": team_id, "name": me.get("name") or "", "jersey": me.get("jersey") or "",
                                                              "pos": me.get("position") or "", "title": me.get("title") or ""})
    except SiteError:
        pass


POSITIONS = ["", "PG", "SG", "SF", "PF", "C", "G", "F", "G/F", "F/C"]
TITLES = {"team": ["Head Coach", "Assistant Coach", "Manager", "Athletic Director", "Trainer"],
          "league": ["League Admin", "Commissioner", "Scorekeeper", "Organizer"],
          "player": ["Player (me)", "Parent / Guardian", "Trainer", "Coach"]}


def _me_form(st, p, role, kind):
    """Your profile on this team / league: your name there, and as a player your number and position, as a coach or
    admin your title."""
    st.markdown('<div class="mt-k" style="margin:14px 0 6px">Your profile on this ' + {"team": "team", "league": "league", "player": "profile"}[kind] + "</div>",
                unsafe_allow_html=True)
    me = {"name": st.text_input("Your name here:", key=f"{p}_me_name", max_chars=60, placeholder="ex. Coach Smith / Jordan Smith")}
    if role == "player":
        # a player's basic profile: his photo, number, hometown, height and weight (his position is the coach's to set)
        c1, c2 = st.columns(2)
        me["jersey"] = c1.text_input("Jersey number:", key=f"{p}_me_num", max_chars=3, placeholder="ex. 23")
        me["hometown"] = c2.text_input("Hometown:", key=f"{p}_me_home", max_chars=60, placeholder="ex. Boston, MA")
        c3, c4 = st.columns(2)
        me["height"] = c3.text_input("Height:", key=f"{p}_me_ht", max_chars=8, placeholder="ex. 6-2")
        me["weight"] = c4.text_input("Weight (lb):", key=f"{p}_me_wt", max_chars=5, placeholder="ex. 185")
        me["photo_upload"] = st.file_uploader("Your photo (optional):", type=["png", "jpg", "jpeg", "webp"], key=f"{p}_me_photo")
        st.caption("Your coach sets your position. If your coach already added you to the roster, they link your account to it.")
    elif role == "coach":
        me["title"] = st.selectbox("Your title:", TITLES.get(kind, TITLES["team"]), key=f"{p}_me_title")
    return me


def join_as_player(team_id, me):
    """A player who just joined: his profile on the team, and his place on its roster (supabase/schema-13.sql):
    'linked' (the coach already linked a roster line to him), 'coach links' (a line with his name is waiting for the
    coach to link), or 'added' (a new roster line, his). Quietly skipped before schema-13 is set up."""
    photo = None
    if me.get("photo_upload") is not None:
        try:
            import team_portal
            photo = team_portal._roster_photo(me["photo_upload"])
        except Exception:  # noqa: BLE001 -- (a picture that won't open: the profile without it)
            photo = None
    try:
        r = _call("POST", "/rest/v1/rpc/join_as_player", body={"t": team_id, "p_name": me.get("name") or "", "p_number": me.get("jersey") or "",
                                                             "p_photo": photo, "p_hometown": me.get("hometown") or "",
                                                             "p_height": me.get("height") or "", "p_weight": me.get("weight") or ""})
        return (r or {}).get("roster")
    except SiteError:
        return None


def set_member_kind(team_id, kind):
    try:
        _call("POST", "/rest/v1/rpc/set_member_kind", body={"t": team_id, "p_kind": kind})
    except SiteError:
        pass


def _season_now():
    d = _dt.date.today()
    y = d.year if d.month >= 8 else d.year - 1
    return f"{y}-{str(y + 1)[2:]}"




# ----------------------------------------------------------------------------------------------------- the page
def switch_to(st, profile_id):
    """Opens a profile (or "NBA"): the Sourced Data bar picks it on the next run, and the whole dashboard follows."""
    st.session_state["_pending_source"] = profile_id
    st.rerun()


def _badge(t, size=46):
    """The logo itself (no circle around it); without a logo, the abbreviation in the team's colors."""
    if t.get("logo_url"):
        return (f'<img src="{html.escape(t["logo_url"])}" alt="" '
                f'style="width:{size}px;height:{size}px;object-fit:contain;flex:0 0 {size}px">')
    c1 = t.get("color_primary") or "#FFFFFF"
    if c1.upper() in ("#FFFFFF", "#111111", "#000000"):
        c1 = "#F5D370"
    short = html.escape((t.get("short_name") or t.get("name") or "?")[:4].upper())
    fs = max(12, int(size * (0.34 if len(short) > 2 else 0.42)))
    return (f'<span style="width:{size}px;height:{size}px;flex:0 0 {size}px;border-radius:50%;display:inline-flex;align-items:center;'
            f'justify-content:center;border:1.5px solid {c1};color:{c1};font:700 {fs}px/1 Helvetica Neue,Helvetica,Arial,sans-serif;'
            f'letter-spacing:.03em">{short}</span>')


CSS = """<style>
.st-key-mt_head{margin-top:0}
@media (min-width:641px){.st-key-mt_head{margin-top:34px}}
.mt-head{display:flex;gap:26px;align-items:center;margin:4px 0 6px}
.mt-name{font-family:"Playfair Display",serif;font-weight:500;font-size:2.1rem;line-height:1.1;color:#fff;margin:0}
.mt-meta{color:#C9C3B8;font-size:.92rem;margin-top:0}
.st-key-mt_switch{margin-top:-4px}
.mt-stats a{color:inherit!important;text-decoration:none!important;cursor:pointer;border-bottom:1px dotted rgba(245,211,112,.45)}
.mt-stats a:hover{color:#F5D370!important}
.stMarkdown a.mt-go{display:flex;width:max-content;align-items:center;min-height:46px;margin-top:16px;padding:0 24px;border-radius:999px;font-weight:700;font-size:1rem;color:#1a1408!important;text-decoration:none!important;cursor:pointer;background:linear-gradient(135deg,#C9A23A,#F5D370 50%,#FFF0B8)}
.stMarkdown a.mt-go:hover{filter:brightness(1.07)}
.mt-stats{display:flex;gap:22px;margin-top:10px;flex-wrap:wrap}
.mt-stats div{color:#C9C3B8;font-size:.9rem}.mt-stats b{color:#fff;font-weight:700;margin-right:4px}
.mt-k{font:700 10.5px/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#D4AF37}
.mt-code{display:inline-block;margin:8px 14px 0 0;font-size:.82rem;color:#8D877D}.mt-code b{color:#F5D370;letter-spacing:.1em}
.st-key-mt_switch{max-width:100%}
.st-key-mt_switch .stSelectbox [role="group"],.st-key-mt_switch .stSelectbox [role="group"] *,.st-key-mt_switch .stSelectbox input{border-color:transparent!important;background:transparent!important;box-shadow:none!important}
.st-key-mt_switch .stSelectbox [role="group"]{padding:0!important;min-height:0!important}
.st-key-mt_switch .stSelectbox input{font-family:"Playfair Display",serif!important;font-weight:500!important;line-height:1.15!important;
  color:#fff!important;-webkit-text-fill-color:#fff!important;padding:0!important;height:auto!important;cursor:pointer;caret-color:transparent;font-size:2.75rem!important}
.st-key-mt_switch .stSelectbox:hover input{color:#F5D370!important;-webkit-text-fill-color:#F5D370!important}
.st-key-mt_switch .stSelectbox button{color:#D4AF37!important}
.mt-card{display:flex;gap:14px;align-items:center;padding:12px 14px;border:1px solid #3A362E;border-radius:12px;margin-bottom:4px}
.mt-card small{color:#8D877D;display:block;margin-top:3px}
@media (max-width:640px){
  .st-key-mt_head [data-testid="stHorizontalBlock"]{flex-wrap:nowrap!important;gap:14px!important;align-items:center!important}
  .st-key-mt_head [data-testid="stColumn"]:first-child{flex:0 0 78px!important;min-width:78px!important;width:78px!important}
  .st-key-mt_head [data-testid="stColumn"]:first-child span,.st-key-mt_head [data-testid="stColumn"]:first-child img{width:74px!important;height:74px!important;
    flex-basis:74px!important;font-size:22px!important}
  .st-key-mt_head [data-testid="stColumn"]:last-child{flex:1 1 auto!important;min-width:0!important}
  .mt-stats{gap:12px}.mt-stats div{font-size:.8rem}
  .mt-head{gap:16px}.mt-name,.st-key-mt_switch .stSelectbox input{font-size:1.55rem!important}}
</style>"""


def page(st, h):
    """The My Team page. `h` carries the app's helpers (see upload_stats.render_upload_stats_page)."""
    st.markdown(CSS, unsafe_allow_html=True)
    acct, sb = _site()
    if not acct or not sb:
        st.title("My Team")
        h.info_card("Sign in to start",
                    "My Team is where your own data lives: a player profile, a team or a league that you create or join. Sign in "
                    "(or create a free account) with the profile button at the top right of the website, then come back here.")
        return
    mine = profiles(st)
    if mine is None:
        st.title("My Team")
        st.warning("Couldn't load your profiles just now - your sign-in is being refreshed. Reload the page if this stays.")
        return
    active = next((t for t in mine if t["id"] == st.session_state.get("data_source")), None)
    if active is None:
        _home(st, h, mine)
        return
    _header(st, active, mine)
    import team_portal
    team_portal.render(st, h, active)


def join_create_page(st, h):
    """Join/Create a Team (in the sidebar, under My Team, while a profile is open): creating or joining another player
    profile, team or league."""
    st.markdown(CSS, unsafe_allow_html=True)
    st.title("Join/Create a Team")
    st.caption("Create a profile for yourself, a team or a league, or join one with the code its coach or admin gave you. "
               "It's added to the Sourced Data bar at the top of the sidebar.")
    _create_join(st, h)


def _home(st, h, mine):
    """NBA data is open: your profiles to open one (like picking an account), and creating or joining one."""
    st.title("My Team")
    if not mine:
        st.caption("Your own stats, in the same dashboard: create a profile for yourself, your team or your league - or join one "
                   "with its code - and the Sourced Data bar at the top of the sidebar switches the whole dashboard to it.")
        _create_join(st, h)
        return
    st.markdown('<div class="mt-k" style="margin:4px 0 10px">Your profiles</div>', unsafe_allow_html=True)
    for t in mine:
        c1, c2 = st.columns([5, 1], vertical_alignment="center")
        bits = [KIND_NAME.get(t["kind"], "Team"), role_name(t)] + [x for x in (t.get("level") if t["kind"] != "player" else None, t.get("season")) if x]
        c1.markdown(f'<div class="mt-card">{_badge(t)}<div><b style="color:#fff">{html.escape(t["name"])}</b>'
                    f'<small>{html.escape(" · ".join(bits))}</small></div></div>', unsafe_allow_html=True)
        if c2.button("Open", key=f"mt_open_{t['id']}", use_container_width=True):
            switch_to(st, t["id"])
    st.caption("Opening one switches the whole dashboard to its data. NBA (at the left of the Sourced Data bar) switches back.")
    st.markdown('<div style="height:18px"></div>', unsafe_allow_html=True)
    with st.expander("Create or join another player profile, team or league"):
        _create_join(st, h)


def _header(st, t, mine):
    """The open profile's header: logo, its name with the switcher, what it is, its numbers."""
    import team_portal
    stats = team_portal.header_stats(t)
    c1, c2 = st.container(key="mt_head").columns([1, 5], vertical_alignment="top")
    c1.markdown(f'<div style="display:flex;justify-content:center">{_badge(t, 104)}</div>', unsafe_allow_html=True)
    with c2:
        # the name is the dashboard's own drop-down (the same list as every other one): your other profiles, NBA data,
        # or creating/joining another
        with st.container(key="mt_switch"):
            names = {o["id"]: f"{o['name']}  ·  {KIND_NAME.get(o['kind'], 'Team')}" for o in mine}
            names[t["id"]] = t["name"]
            opts = [t["id"]] + [o["id"] for o in mine if o["id"] != t["id"]] + ["__nba__", "__new__"]
            more = {"__nba__": "NBA data (no profile)", "__new__": "+  Create or join another"}
            wkey = f"mt_sw_sel_{t['id']}"
            pick = st.selectbox("Switch profile", opts, index=0, key=wkey, label_visibility="collapsed",
                                format_func=lambda v: more.get(v) or names.get(v, v))
            if pick != t["id"]:
                st.session_state.pop(wkey, None)
                if pick == "__new__":
                    st.session_state["pending_nav_target"] = "Join/Create a Team"
                    st.rerun()
                switch_to(st, "NBA" if pick == "__nba__" else pick)
        bits = [KIND_NAME.get(t["kind"], "Team")] + [x for x in (t.get("level") if t["kind"] != "player" else None, t.get("season")) if x]
        bits.append(role_name(t) + (f" - {t['player_name']}" if t.get("role") == "parent" and t.get("player_name") else ""))
        # the numbers take you there: members to Members (at the bottom of the page), saved files to Upload Data
        def _num(k, v):
            if k == "saved files" and t.get("role") == "coach":
                return f'<div><a data-ba-nav="Upload Data"><b>{v}</b>{html.escape(k)}</a></div>'
            if k in ("members", "people", "teams & leagues", "leagues", "teams"):
                return f'<div><a data-ba-scroll="mt-members"><b>{v}</b>{html.escape(k)}</a></div>'
            return f"<div><b>{v}</b>{html.escape(k)}</div>"
        nums = "".join(_num(k, v) for k, v in stats)
        codes = ""
        if t.get("role") == "coach":
            codes = (f'<span class="mt-code">Join code <b>{html.escape(t.get("player_code") or "")}</b></span>'
                     f'<span class="mt-code">Coach code <b>{html.escape(t.get("coach_code") or "")}</b></span>')
        go = '<a class="mt-go" data-ba-nav="Upload Data">Upload data</a>' if t.get("role") == "coach" else ""
        st.markdown(f'<div class="mt-meta">{html.escape(" · ".join(bits))}</div><div class="mt-stats">{nums}</div>{codes}{go}',
                    unsafe_allow_html=True)


def label_editor(st, t):
    """Your own short name for this profile, shown in the Sourced Data bar."""
    c1, c2 = st.columns([3, 1], vertical_alignment="bottom")
    v = c1.text_input("Its name in the Sourced Data bar (only you see it):", value=t.get("label") or "", max_chars=16,
                      placeholder=short_label(dict(t, label=None)), key=f"mt_label_{t['id']}")
    if c2.button("Save name", key=f"mt_label_go_{t['id']}", use_container_width=True):
        try:
            set_label(t["id"], v)
            forget_profiles(st)
            st.rerun()
        except SiteError as e:
            st.error(f"Couldn't save it: {e}")


def _create_join(st, h):
    kind_lbl = st.radio("Profile for:", ["A Player", "A Team", "A League"], horizontal=True, key="mt_cj_kind")
    kind = {"A Player": "player", "A Team": "team", "A League": "league"}[kind_lbl]
    noun = NOUN[kind]
    what = st.radio("I want to:", [f"Create a {noun}", f"Join a {noun}"], horizontal=True, key=f"mt_cj_what_{kind}")
    if what.startswith("Create"):
        _create_form(st, h, kind, noun)
    else:
        _join_form(st, kind, noun)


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
    # whoever creates it runs it: the coach / admin (already picked), confirmed below
    role_lbl = {"team": "Coach / Admin", "league": "League Admin", "player": "The player, or the player's parent / coach"}[kind]
    st.radio("You are:", [role_lbl], key=f"{p}_role", horizontal=True)
    me = _me_form(st, p, "coach", kind)
    ok = st.checkbox({"team": "I understand that by creating this team I'm confirming I'm its coach or manager.",
                      "league": "I understand that by creating this league I'm confirming I'm one of its admins.",
                      "player": "I understand that by creating this profile I'm confirming it's me, or a player I'm the parent, guardian or coach of."}[kind],
                     key=f"{p}_ok")
    if st.button(f"Create {noun}", key=f"{p}_go", type="primary"):
        if len((name or "").strip()) < 2:
            st.error("Give it a name (at least 2 letters).")
            return
        if not ok:
            st.error("Check the box above to confirm first.")
            return
        try:
            vals = {"name": name.strip(), "short_name": (short or "").strip().upper() or None,
                    "level": level, "season": (season or "").strip() or None,
                    "color_primary": col1.upper(), "color_secondary": col2.upper(), "creator_confirmed": True}
            try:
                t = create_profile(kind, vals, logo)
            except SiteError as e:
                if "creator_confirmed" not in str(e):
                    raise
                vals.pop("creator_confirmed")                    # (before schema-13.sql)
                t = create_profile(kind, vals, logo)
        except SiteError as e:
            st.error(f"Couldn't create it: {e}")
            return
        if t.get("id"):
            set_member_profile(t["id"], me)
            set_member_kind(t["id"], "league_admin" if kind == "league" else "coach")
        for k in ("name", "short", "season", "level", "c1", "c2", "logo", "ok", "me_name", "me_title"):
            st.session_state.pop(f"{p}_{k}", None)
        forget_profiles(st)
        switch_to(st, t.get("id") or "NBA")


def _join_form(st, kind, noun):
    role = "player"
    if kind == "team":
        as_ = st.radio("I'm joining as:", ["Player", "Coach / Admin", "Family & Friends"], horizontal=True, key="yt_join_as")
        if as_ == "Family & Friends":
            _family_form(st)
            return
        role = "coach" if as_ == "Coach / Admin" else "player"
        st.caption({"Coach / Admin": "Use the team's coach code (any coach on the team sees it on the team's page).",
                    "Player": "Use the team's join code - your coach has it."}[as_])
    elif kind == "league":
        as_ = st.radio("I'm joining as:", ["League Admin", "Member"], horizontal=True, key="yt_join_as_lg")
        role = "coach" if as_ == "League Admin" else "player"
        st.caption("Admins use the league's admin (coach) code; members its join code. A whole team joins a league from its "
                   "own page: My Team > Members > Joined Profiles.")
    else:
        role = "player"
    code = st.text_input(f"{noun} code:", key=f"yt_join_{kind}", max_chars=12,
                         help=f"The {noun.lower()}'s coach or owner sees its codes on its page here. The join code makes you a member; "
                              "the coach code a coach.")
    me = _me_form(st, f"yt_join_{kind}", role if kind != "player" else "none", kind)
    if st.button(f"Join {noun}", key=f"yt_join_{kind}_go", type="primary"):
        if not (code or "").strip():
            st.error("Type the code first.")
            return
        if not (me.get("name") or "").strip():
            st.error("Add your name for your profile on the " + noun.lower() + " first.")
            return
        try:
            r = join_profile(code.strip())
        except SiteError as e:
            st.error(str(e))
            return
        if r.get("team_id"):
            got = r.get("role") or role
            if got != role:
                st.toast("That code made you a " + ("coach / admin" if got == "coach" else "player / member") + " here.")
            set_member_profile(r["team_id"], me)
            if got == "player" and kind != "player":
                where = join_as_player(r["team_id"], me)
                st.toast({"added": "You're on the roster now.", "linked": "You're on the roster.",
                          "coach links": "Your coach will link your account to your spot on the roster."}.get(where, "Welcome to the team."))
            set_member_kind(r["team_id"], "league_admin" if (got == "coach" and kind == "league") else got)
        st.session_state.pop(f"yt_join_{kind}", None)
        forget_profiles(st)
        switch_to(st, r.get("team_id") or "NBA")


def _family_form(st):
    """Family & Friends ask to follow a player: the team's join code + the player's name; a coach approves it."""
    st.caption("Family & Friends see their player's stats and the team's stats, message their player and the coaches, and see the "
               "calendar (not the coach's assignments). Use the team's join code; a coach approves you.")
    code = st.text_input("Team's join code:", key="yt_par_code", max_chars=12)
    child = st.text_input("Your player's name (as the team lists it):", key="yt_par_child", max_chars=60, placeholder="ex. Player Name")
    note = st.text_input("A note for the coach (optional):", key="yt_par_note", max_chars=300)
    if st.button("Ask to join", key="yt_par_go", type="primary"):
        if not (code or "").strip() or not (child or "").strip():
            st.error("Fill in the code and your player's name.")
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
        reqs = team_portal.my_requests()
    except Exception:  # noqa: BLE001
        reqs = []
    for r in reqs:
        st.markdown(f"- **{html.escape(r.get('team', ''))}** - following {html.escape(r.get('child', ''))}: "
                    f"{ {'pending': 'waiting for the coach', 'approved': 'approved', 'denied': 'not approved'}.get(r.get('status'), r.get('status')) }")
