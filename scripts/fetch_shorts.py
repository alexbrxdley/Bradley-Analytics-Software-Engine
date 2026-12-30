"""The stories' highlights: every single play the NBA and its thirty teams post by themselves on YouTube (their Shorts:
one highlight, upright, a few seconds long), found within minutes and filed under its game.

These are already single highlights, cut by the people who own them, so nothing has to be cut out of a long video.
Nothing is downloaded: only each one's address, what kind of play it is, when it was posted and its game are kept, and the
app plays it in YouTube's own player.

    python3 scripts/fetch_shorts.py docs/data/shorts.json

Run every 10 minutes by .github/workflows/highlights.yml. With the YOUTUBE_API_KEY secret it asks YouTube's API (a unit a
channel; a team that isn't playing is only asked once an hour); without it, the channels' public feeds.
{ at, items: [{ id, k, x, tm, at, d, g, t: [away, home], w }] } newest first. k: the kind of play; x: its words, without tags;
tm: whose channel ("NBA" or the team); d: seconds; g: ESPN's game; w: who, when a player's whole name is in it.
"""
import datetime as dt
import json
import os
import re
import sys
import unicodedata
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_highlights import get, videos  # noqa: E402

CHANNELS = {
    "NBA": "UCWJ2lWNubArHWmf3FIHbfcQ", "BOS": "UCMfT9dr6xC_RIWoA9hI0meQ", "BKN": "UCTenKHt0h3VjdMvRWP6Lbvw", "NYK": "UC0hb8f0OXHEzDrJDUq-YVVw",
    "PHI": "UC5qJUyng_ezl0TVjVJFqtfQ", "TOR": "UCYBFE432C2AmNRDGEXE4uVg", "CHI": "UCvZi1jVVZ2yq0k5kkjzmuGw", "CLE": "UCOdS-I1sYkKWhtTjMUWP_TA",
    "DET": "UCtcSBo9EzOtXHxiPhU6RN8A", "IND": "UCUQDCnAwU-35cOo8WCzg6zA", "MIL": "UCRZDEVva3Z8h_Q0VetTgDUA", "ATL": "UCpfcwELvR1wtcRJ0UxNXHYw",
    "CHA": "UCPhFI5lIFnSggz7HgY9UuuQ", "MIA": "UC8bZbiKoPNRi3taABIaFeBw", "ORL": "UCxHFH-yfbhUrsWY4prPx3oQ", "WAS": "UChvzoBPvORuNGtHTMzjUsIQ",
    "DEN": "UCl8hzdP5wVlhuzNG3WCJa1w", "MIN": "UCXWDN5NKVFgnPt25CMh98Cg", "OKC": "UCpXdQhy6kb5CTD8hKlmOL3w", "POR": "UCXk66yyzXo7-2M1BMqLhltQ",
    "UTA": "UCv9iSdeI9IzWfV8yTDsMYWA", "GSW": "UCeYc_OjHs3QNxIjti2whKzg", "LAC": "UCoK6pw3iIVF9WAWnQd3hj-g", "LAL": "UC8CSt-oVqy8pUAoKSApTxQw",
    "PHX": "UCLxlWVVHz2a8SdCfxzVXzQw", "SAC": "UCSgFigczGdNMilV1K23JgUQ", "DAL": "UCZywaCS_y9YOSSAC9z3dIeg", "HOU": "UCVD7l69MVGFq_wzQvbk9HbQ",
    "MEM": "UCCK5EpWKYrAmILfaZThCV-Q", "NOP": "UCHvG7tf62PwI04ZRfoptRSw", "SAS": "UCEZHE-0CoHqeL1LGFa2EmQw"}
NICK = {"ATL": "Hawks", "BOS": "Celtics", "BKN": "Nets", "CHA": "Hornets", "CHI": "Bulls", "CLE": "Cavaliers|Cavs", "DAL": "Mavericks|Mavs", "DEN": "Nuggets",
        "DET": "Pistons", "GSW": "Warriors", "HOU": "Rockets", "IND": "Pacers", "LAC": "Clippers", "LAL": "Lakers", "MEM": "Grizzlies", "MIA": "Heat", "MIL": "Bucks",
        "MIN": "Timberwolves|Wolves", "NOP": "Pelicans", "NYK": "Knicks", "OKC": "Thunder", "ORL": "Magic", "PHI": "76ers|Sixers", "PHX": "Suns", "POR": "Blazers",
        "SAC": "Kings", "SAS": "Spurs", "TOR": "Raptors", "UTA": "Jazz", "WAS": "Wizards"}
ESPN_TRI = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS", "PHO": "PHX", "BRK": "BKN", "CHO": "CHA"}
KEEP_DAYS, MOST, LONGEST = 12, 700, 45

# what isn't a play...
NO = re.compile(r"\bvote|all-?star|christ|holiday|merry|x-?mas|vlog|santa|gift|pre-?game|post-?game|interview|\bmic\b|draft|behind the (bucks|scenes)|listen|podcast|jersey|giveaway|throwback|"
                r"vintage|history|legac|legend|birthday|react|\bfans?\b|fan ?shot|arriv|walk ?in|warmin|practice|minute with|monthly|conversation|movie|pizza|family|quarter highlights|look back|iconic|"
                r"best of|recap|\bwin!|final buzzer|nutcracker|secret|surpris|break(s)? down|on (how|what)|teach|worst|favorite|bobblehead|dance-?off|phone call|scouting|minicamp|headband|news|reunite|"
                r"welcome (back|to)|meet |told|jokes?|making fun|fun of|celly|homage|debuted|plans|wishes|love (in|for)|swap|brothers|bench|locker|tunnel|mascot|\bcost\b|belief|weekend|goodwill|community|"
                r"story|tribute|\bdub|w for you|in stores|tickets?|presented|contest|all-time list|leads? the|leading the|[\U0001F399\U0001F3A7\U0001F384\U0001F385\U0001F381\U0001F383\U0001F382\U0001F4F9\u275D\u201C]|\?$", re.I)
# ...and what is: the kind of play, the most telling word first
KINDS = [("ALLEY-OOP", r"alley|\boop\b|\blob\b"), ("GAME-WINNER", r"game-?win|for the win|walk.?off|dagger"), ("BUZZER BEATER", r"buzzer|half-?court"), ("POSTER", r"poster"),
         ("BLOCK", r"block|swat|reject|denie|denial|\U0001F6AB|protecting the (paint|rim)"), ("DUNK", r"dunk|slam|\bjam\b|throws? (it|this|one) down|throwdown|takeoff|takes flight|rises up|\U0001F4A5|\U0001F6EB"),
         ("STEAL", r"steal|swipe"), ("AND-ONE", r"and-?1|and-?one"), ("THREE", r"\bthree|\b3s?\b|triple(?! vote| double|-double)|\bdeep\b|logo|splash|\U0001F3AF|4-point|range"),
         ("ASSIST", r"dime|assist|no.look|behind-the-back|\bpass\b"), ("HANDLES", r"crossover|handles?|shifty|\bspin"),
         ("BUCKET", r"bucket|finish|layup|reverse|floater|fadeaway|put ?back|jumper|middy|step-?back|full extension|euro|fast break|hang time|pulls? up|drains|knocks down|crafty|circus|tough|tuff|clutch|"
                    r"off to the races|coast to coast|scores?|fire|cookin|insane|unreal|nasty|ice cold|wild|crazy|speeds? past|too quick|swish")]
KINDS = [(k, re.compile(r, re.I)) for k, r in KINDS]


def clean(t):
    t = re.sub(r"[#@]\S+", "", t)
    return re.sub(r"\s+", " ", t).strip(" |-/#")


def kind(title):
    t = clean(title)
    if not t or NO.search(title):
        return None
    return next((k for k, rx in KINDS if rx.search(t)), None)


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower().replace("\u2019", "'")


def players(site):
    """{folded whole name: name} of today's players (the Database's index)."""
    try:
        ps = json.load(open(os.path.join(site, "db", "index.json"), encoding="utf-8")).get("p") or []
        return {fold(x[1]): x[1] for x in ps if x[5]}
    except Exception:  # noqa: BLE001
        return {}


def iso(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def games(days):
    """[{g, t: [away, home], tip (datetime)}] of these days, from ESPN."""
    out = []
    for d in days:
        try:
            sb = json.loads(get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=" + d.strftime("%Y%m%d")))
        except Exception as e:  # noqa: BLE001
            print("scoreboard", d, e)
            continue
        for ev in sb.get("events") or []:
            t = {c["homeAway"]: ESPN_TRI.get(c["team"].get("abbreviation"), c["team"].get("abbreviation")) for c in ev["competitions"][0]["competitors"]}
            out.append({"g": str(ev["id"]), "t": [t.get("away"), t.get("home")], "tip": iso(ev["date"])})
    return out


def game_of(tm, title, at, gs, who_team=None):
    """The game a highlight is from: that team's last one to have tipped off when it was posted (within 20 hours)."""
    named = [t for t, n in NICK.items() if re.search(r"\b(" + n + r")\b", title, re.I)]
    teams = [tm] if tm != "NBA" else named or ([who_team] if who_team else [])
    best = None
    for g in gs:
        h = (at - g["tip"]).total_seconds() / 3600
        if -0.1 <= h <= 24 and any(t in g["t"] for t in teams) and (tm != "NBA" or len(named) < 2 or all(t in g["t"] for t in named[:2])):
            if not best or g["tip"] > best["tip"]:
                best = g
    return best


def api_list(key, ch):
    d = json.loads(get("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=30&playlistId=UUSH" + ch[2:] + "&key=" + key))
    return [{"id": (i["snippet"].get("resourceId") or {}).get("videoId"), "title": i["snippet"].get("title", ""), "published": iso(i["snippet"]["publishedAt"])} for i in d.get("items") or []]


def details(key, ids):
    """{id: seconds} of the ones that may be played on other sites."""
    out = {}
    for k in range(0, len(ids), 50):
        d = json.loads(get("https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status&id=" + ",".join(ids[k:k + 50]) + "&key=" + key))
        for v in d.get("items") or []:
            m = re.match(r"PT(?:(\d+)M)?(?:(\d+)S)?$", v["contentDetails"].get("duration", ""))
            if m and (v.get("status") or {}).get("embeddable", True):
                out[v["id"]] = int(m[1] or 0) * 60 + int(m[2] or 0)
    return out


def file_away(raw, had, gs, names, secs=None):
    """New ones [(tm, video)] -> items."""
    out = []
    for tm, v in raw:
        k = kind(v["title"])
        if not k or v["id"] in had:
            continue
        d = v.get("d") or (secs or {}).get(v["id"], 0 if secs is None else None)
        if d is None or d > LONGEST:
            continue
        x, f = clean(v["title"]), fold(v["title"])
        who = next((n for w, n in names.items() if w in f), None)
        g = game_of(tm, v["title"], v["published"], gs)
        it = {"id": v["id"], "k": k, "x": x[:110], "tm": tm, "at": v["published"].strftime("%Y-%m-%dT%H:%MZ"), "d": d}
        if g:
            it["g"], it["t"] = g["g"], g["t"]
        if who:
            it["w"] = who
        out.append(it)
    return out


def main(path):
    key = os.environ.get("YOUTUBE_API_KEY", "").strip()
    now = dt.datetime.now(dt.timezone.utc)
    try:
        data = json.load(open(path, encoding="utf-8"))
    except Exception:  # noqa: BLE001
        data = {"items": []}
    had = {i["id"] for i in data["items"]}
    today = (now - dt.timedelta(hours=5)).date()
    gs = games([today - dt.timedelta(days=n) for n in range(0, 3)])
    hot = {t for g in gs if -0.5 <= (now - g["tip"]).total_seconds() / 3600 <= 14 for t in g["t"]}
    raw, bad = [], 0
    for tm, ch in CHANNELS.items():
        if key and tm != "NBA" and tm not in hot and now.minute >= 10:
            continue
        try:
            raw += [(tm, v) for v in (api_list(key, ch) if key else videos(get("https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH" + ch[2:])))]
        except Exception as e:  # noqa: BLE001
            bad += 1
            print(tm, "not read:", str(e)[:120])
    raw = [(t, v) for t, v in raw if v["id"] and v["id"] not in had and kind(v["title"]) and (now - v["published"]).days < KEEP_DAYS]
    secs = details(key, [v["id"] for _t, v in raw]) if key and raw else None
    new = file_away(raw, had, gs, players(os.path.dirname(os.path.dirname(os.path.abspath(path)))), secs)
    late = 0                                                     # (filed before its game was known: looked at again)
    for i in data["items"]:
        if "g" not in i and (now - iso(i["at"])).days < 2:
            g = game_of(i["tm"], i["x"], iso(i["at"]), gs)
            if g:
                i["g"], i["t"], late = g["g"], g["t"], late + 1
    old = (now - dt.timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    items = sorted(new + [i for i in data["items"] if i["at"] >= old], key=lambda i: i["at"], reverse=True)[:MOST]
    print(len(new), "new,", len(items), "in all,", bad, "channels not read")
    if new or late or len(items) != len(data["items"]):
        json.dump({"at": now.strftime("%Y-%m-%dT%H:%MZ"), "items": items}, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "docs/data/shorts.json")
