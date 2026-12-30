"""The Highlight Indexer, by itself, on a computer in the cloud: every NBA highlight video cut into its single plays,
each play matched to the play-by-play (who, what, when). No person and no open tab needed.

How it reads a video. The video is opened in YouTube's own embedded player, muted and paused, and stepped through two
seconds at a time. It never has to keep up with a playing video, so a slow computer only takes longer: it doesn't miss
anything (the old way filmed the video in real time, and a cloud computer caught 9 plays in an hour and a half).
At each step only numbers are kept: what the score bug's game clock says, and how much the picture changed.

  1. The clock.   Found by itself on any network's bug: the spot along the bottom that keeps reading like 7:11.
  2. The cuts.    Where the picture changes at once, narrowed down to a tenth of a second.
  3. The plays.   A new one starts wherever the game clock jumps ahead: the editor cut to a later moment.
  4. The match.   Each play's stretch of game time is looked up in ESPN's play-by-play. A stretch with two baskets in it
                  is split in two, and each play is trimmed to a few seconds around its basket, block or steal.

Nothing is downloaded or saved but those numbers. An ad is waited out, never skipped. Each video's plays go to the
site's server (/hlidx/<videoId>) as soon as it's done, so a stopped run keeps everything it finished.

    python3 scripts/auto_index.py --new                 the last three days' videos (after each night's games)
    python3 scripts/auto_index.py --shard 0/8           an eighth of everything not done yet, newest first
    python3 scripts/auto_index.py --video ID --game ID  one video
    python3 scripts/auto_index.py --count               how many are waiting (used by the workflow)
    python3 scripts/auto_index.py --track --shard 0/8   follows the players through the videos of the last two weeks (the
                                                        website's own tracker, assets/film): the highlights then play with
                                                        their players outlined on any device, with nothing to work out
What went wrong, if anything did, is also written where anyone can read it: the run's page on GitHub, under Annotations.

Run by .github/workflows/index-highlights.yml. Needs: playwright (Chrome), pytesseract, pillow, numpy.
"""
import argparse
import base64
import datetime as dt
import io
import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

SITE = os.environ.get("SITE_URL", "https://www.bradley-analytics.com").rstrip("/")
ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event="
EMBED = os.environ.get("YT_EMBED", "https://www.youtube-nocookie.com/embed/")
UA = {"User-Agent": "Mozilla/5.0 (bradley-analytics highlight indexer)"}
STEP = 2.0
GOOD = 10                       # fewer matched plays than this: indexed the old way, or badly; it's done again


def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.loads(r.read())
        except Exception:  # noqa: BLE001
            if k == tries - 1:
                raise
            time.sleep(2 + 3 * k)


# ------------------------------------------------------------------------------------------------ what's left to do
def waiting(new_only=False):
    games = get(SITE + "/data/highlights.json?t=" + str(int(time.time())))["games"]
    done = get(SITE + "/hlidx/list")
    recent = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=3)).strftime("%Y%m%d")
    out = []
    for g, v in games.items():
        d = done.get(v.get("id") or "") or {}
        if not v.get("id") or (d.get("m") or 0) >= GOOD:
            continue
        if new_only and str(v.get("day")) < recent:
            continue
        out.append({"g": g, "vid": v["id"], "day": str(v.get("day")), "teams": v.get("teams") or []})
    out.sort(key=lambda x: (x["day"], x["g"]), reverse=True)
    return out


# ------------------------------------------------------------------------------------------------ reading the clock
CLK = re.compile(r"(?<!\d)(\d{1,2})[:;](\d{2})(?!\d)")
TENTHS = re.compile(r"(?<![\d:])([0-5]?\d)\.(\d)(?!\d)")
PER = [(re.compile(r"\b1\s?ST\b|\bQ1\b|\b1Q\b|\bIST\b"), 1), (re.compile(r"\b2\s?ND\b|\bQ2\b|\b2Q\b"), 2), (re.compile(r"\b3\s?RD\b|\bQ3\b|\b3Q\b"), 3),
       (re.compile(r"\b4\s?TH\b|\bQ4\b|\b4Q\b"), 4), (re.compile(r"\b(?:1ST\s)?OT1?\b"), 5), (re.compile(r"\b(?:2OT|OT2|2ND OT)\b"), 6)]


def clock_of(text, tenths=True):
    t = text.upper().replace("O", "0").replace("|", "").replace("L", "1")
    m = CLK.search(t)
    if m and int(m[1]) <= 12 and int(m[2]) < 60:
        return int(m[1]) * 60 + int(m[2])
    m = TENTHS.search(t) if tenths else None
    return int(m[1]) + int(m[2]) / 10 if m else None


def period_of(text):
    t = re.sub(r"[^A-Z0-9 ]", " ", text.upper())
    for rx, p in PER[::-1]:
        if rx.search(t):
            return p
    return None


class Bug:
    """The score bug's clock: where it is, then what it says."""

    def __init__(self):
        self.box = None                 # (x, y, w, h) of the clock in the strip, in its pixels
        self.hits = []

    @staticmethod
    def prep(im, scale):
        from PIL import ImageOps
        g = ImageOps.autocontrast(im.convert("L").resize((int(im.width * scale), int(im.height * scale)), 3), cutoff=1)
        return g

    @staticmethod
    def ink(c, scale, hard):
        """Big, black on white: the easiest thing there is to read."""
        import numpy as np
        from PIL import ImageOps
        g = ImageOps.autocontrast(c.resize((max(8, int(c.width * scale)), max(8, int(c.height * scale))), 3), cutoff=2)
        if np.asarray(g).mean() < 128:
            g = ImageOps.invert(g)
        if hard:                                                  # (Otsu's threshold: the split that parts ink from paper best)
            n = np.bincount(np.asarray(g).ravel(), minlength=256) / (g.width * g.height)
            w, m = n.cumsum(), (n * np.arange(256)).cumsum()
            th = int(((m[-1] * w - m) ** 2 / (w * (1 - w) + 1e-9)).argmax())
            g = g.point(lambda v: 255 if v > th else 0)
        return ImageOps.expand(g, 20, fill=255)

    def look(self, im):
        """A clock anywhere in the strip (slow; used until its place is known)."""
        import numpy as np
        import pytesseract
        from PIL import Image, ImageFilter, ImageOps
        found, z = [], 2.0
        g = im.convert("L").resize((int(im.width * z), int(im.height * z)), 3)
        a = np.asarray(g).astype(np.float32) - np.asarray(g.filter(ImageFilter.BoxBlur(18))).astype(np.float32)
        for v in (ImageOps.invert(ImageOps.autocontrast(g, cutoff=1)), Image.fromarray(np.where(a > 22, 0, 255).astype(np.uint8)), Image.fromarray(np.where(a < -22, 0, 255).astype(np.uint8))):
            d = pytesseract.image_to_data(v, config="--psm 11", output_type=pytesseract.Output.DICT)
            for i, w in enumerate(d["text"]):
                if CLK.search((w or "").upper().replace("O", "0")) and clock_of(w, False) is not None:
                    found.append(tuple(d[k][i] / z for k in ("left", "top", "width", "height")))
                    break
            if found:
                break
        return found

    def learn(self, im):
        self.hits += self.look(im)
        best = []
        for h in self.hits:
            near = [q for q in self.hits if abs(q[0] + q[2] / 2 - h[0] - h[2] / 2) < 22 and abs(q[1] + q[3] / 2 - h[1] - h[3] / 2) < 10]
            if len(near) > len(best):
                best = near
        if len(best) >= 4:
            import numpy as np
            self.box = tuple(float(np.median([b[k] for b in best])) for k in range(4))

    def read(self, im):
        """(clock in seconds or None, period or None)"""
        import pytesseract
        from PIL import ImageOps
        x, y, w, h = self.box
        c = im.crop((max(0, int(x - w * 0.25)), max(0, int(y - h * 0.15)), min(im.width, int(x + w * 1.22)), min(im.height, int(y + h * 1.17)))).convert("L")
        clk = None
        for size, hard in ((60, True), (40, True), (60, False)):
            clk = clock_of(pytesseract.image_to_string(self.ink(c, size / max(6, h), hard), config="--psm 7 -c tessedit_char_whitelist=0123456789:."))
            if clk is not None:
                break
        if clk is None:
            return None, None
        r = im.crop((max(0, int(x - w * 2.2)), max(0, int(y - h * 1.6)), min(im.width, int(x + w * 3.2)), min(im.height, int(y + h * 3.0))))
        g2 = self.prep(r, max(2.0, 30 / max(6, h)) * 1.4)
        per = period_of(pytesseract.image_to_string(g2, config="--psm 11")) or period_of(pytesseract.image_to_string(ImageOps.invert(g2), config="--psm 11"))
        return clk, per


# ------------------------------------------------------------------------------------------------ stepping through the video
JS_SETUP = r"""
() => {
  const W = window.__ix = {};
  W.v = () => document.querySelector("video");
  W.ad = () => { const p = document.querySelector("#movie_player"); return !!(p && /\bad-(showing|interrupting)\b/.test(p.className)); };
  W.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  W.err = () => { const e = document.querySelector(".ytp-error"); return e && e.offsetParent !== null ? e.innerText.slice(0, 160) : ""; };
  W.strip = document.createElement("canvas"); W.th = document.createElement("canvas"); W.th.width = 64; W.th.height = 36;
  W.tx = W.th.getContext("2d", { willReadFrequently: true });
  // an ad plays through (muted) before the video goes on
  W.clear = async () => { let n = 0; while (W.ad() && n < 400) { const v = W.v(); if (v && v.paused) v.play().catch(() => {}); await W.sleep(500); n++; } if (n) { await W.sleep(900); const v = W.v(); if (v) v.pause(); } return n > 0; };
  W.seek = async (t) => {
    for (let k = 0; k < 4; k++) {
      if (W.ad()) await W.clear();
      const v = W.v(); if (!v) { await W.sleep(500); continue; }
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - t) < 0.02 && v.readyState >= 2 && !v.seeking) return true;
      const ok = await new Promise((res) => { let d = 0; const f = (x) => { if (!d) { d = 1; v.removeEventListener("seeked", on); res(x); } }; const on = () => f(true); v.addEventListener("seeked", on); v.currentTime = t; setTimeout(() => f(false), 7000); });
      if (ok && !W.ad() && v.readyState >= 2) return true;
      if (!ok) { try { v.play(); await W.sleep(600); v.pause(); } catch (e) {} }
    }
    return false;
  };
  W.thumb = () => { W.tx.drawImage(W.v(), 0, 0, 64, 36); const d = W.tx.getImageData(0, 0, 64, 28).data, o = new Uint8Array(64 * 28 * 3); for (let i = 0, j = 0; i < d.length; i += 4) { o[j++] = d[i]; o[j++] = d[i + 1]; o[j++] = d[i + 2]; } return o; };
  W.diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  W.prev = null; W.prevT = 0;
  // one step: the strip along the bottom at time t, and any cut since the last step (to a tenth of a second)
  W.step = async (t, width) => {
    if (!(await W.seek(t))) return { t, bad: 1 };
    const v = W.v(), h = Math.round(width * v.videoHeight / v.videoWidth), y0 = Math.round(h * 0.68);
    W.strip.width = width; W.strip.height = h - y0;
    W.strip.getContext("2d").drawImage(v, 0, v.videoHeight * 0.68, v.videoWidth, v.videoHeight * 0.32, 0, 0, width, h - y0);
    const im = W.strip.toDataURL("image/jpeg", 0.92).slice(23), th = W.thumb();
    let d = null, cuts = [];
    if (W.prev && t - W.prevT < 4) {
      d = W.diff(W.prev, th);
      if (d > 17) cuts = await W.between(W.prevT, t, W.prev, th);
    }
    W.prev = th; W.prevT = t;
    return { t, im, d, cuts };
  };
  // where between a and b the picture changes at once (there can be two cuts)
  W.between = async (a, b, ta, tb) => {
    const n = Math.max(4, Math.round((b - a) / 0.2)), T = [a], F = [ta];
    for (let k = 1; k < n; k++) { const x = a + (b - a) * k / n; if (await W.seek(x)) { T.push(x); F.push(W.thumb()); } }
    T.push(b); F.push(tb);
    const D = []; for (let k = 1; k < T.length; k++) D.push([W.diff(F[k - 1], F[k]), (T[k - 1] + T[k]) / 2]);
    const med = D.map((x) => x[0]).sort((x, y) => x - y)[D.length >> 1];
    return D.filter((x) => x[0] > 15 && x[0] > 2.6 * med).map((x) => Math.round(x[1] * 100) / 100);
  };
}
"""


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def note(kind_, text):
    """A line on the run's own page (GitHub shows ten of each kind)."""
    if os.environ.get("GITHUB_ACTIONS"):
        print(f"::{kind_} title=Highlight indexer::" + str(text).replace("%", "%25").replace("\r", " ").replace("\n", "%0A"), flush=True)


class Watch:
    def __init__(self, pw):
        ch = os.environ.get("CHROME_CHANNEL", "chrome")
        self.b = pw.chromium.launch(channel=ch or None, headless=os.environ.get("HEADLESS") == "1",
                                    args=["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--disable-background-timer-throttling", "--window-size=1320,800"] + os.environ.get("CHROME_ARGS", "").split())
        self.page = self.b.new_page(viewport={"width": 1280, "height": 720})
        # (an empty page at the site's own address to hold the player)
        self.page.route(SITE + "/__index", lambda r: r.fulfill(status=200, content_type="text/html", body="<!doctype html><title>Highlight indexer</title><body></body>"))
        self.page.route(SITE + "/track/**", lambda r: r.continue_(headers={**r.request.headers, **pass_()}) if r.request.method == "POST" else r.continue_())

    def nap(self, s):
        """Waits, listening: with time.sleep() the browser's news (a frame has opened...) isn't heard until the next call,
        and the player "never opened" on any video."""
        self.page.wait_for_timeout(s * 1000)

    def open(self, vid):
        self.page.goto(SITE + "/__index", wait_until="domcontentloaded")
        self.page.evaluate("""(vid) => { document.body.innerHTML = ''; const f = document.createElement('iframe'); f.allow = 'autoplay; encrypted-media'; f.referrerPolicy = 'strict-origin-when-cross-origin';
          f.src = '""" + EMBED + """' + vid + '?autoplay=1&mute=1&controls=0&rel=0&iv_load_policy=3&playsinline=1&enablejsapi=1&origin=' + encodeURIComponent(location.origin);
          f.style.cssText = 'position:fixed;inset:0;width:1280px;height:720px;border:0'; document.body.appendChild(f); }""", vid)
        fr = None
        for _ in range(60):
            fr = next((f for f in self.page.frames if "/embed/" in f.url), None)
            if fr:
                try:
                    if fr.evaluate("() => !!document.querySelector('video') || !!document.querySelector('.ytp-error')"):
                        break
                except Exception:  # noqa: BLE001
                    pass
            self.nap(0.5)
        if not fr:
            raise RuntimeError("the player didn't open (frames: " + ", ".join(f.url[:60] or "empty" for f in self.page.frames) + ")")
        return self.ready(fr)

    def ready(self, fr):
        fr.evaluate(JS_SETUP)
        dur = 0
        for _ in range(240):
            st = fr.evaluate("() => { const v = __ix.v(); if (v && v.paused && !__ix.ready) v.play().catch(() => {}); return { d: v ? v.duration || 0 : 0, r: v ? v.readyState : 0, t: v ? v.currentTime : 0, ad: __ix.ad(), err: __ix.err() }; }")
            if st["err"]:
                raise RuntimeError("YouTube: " + st["err"].replace("\n", " "))
            if not st["ad"] and st["d"] > 20 and st["r"] >= 2 and st["t"] > 0.3:
                dur = st["d"]
                break
            self.nap(0.5)
        if not dur:
            raise RuntimeError(f"the video never started ({st})")
        fr.evaluate("() => { const p = document.querySelector('#movie_player'); try { p.setPlaybackQualityRange('hd720', 'hd720'); } catch (e) {} __ix.ready = 1; __ix.v().pause(); }")
        self.nap(1)
        return fr, dur

    def close(self):
        self.b.close()


def scan(fr, dur, say=log):
    """Every two seconds of the video: [t, clock, period], and the cuts."""
    from PIL import Image
    bug, wait, S, cuts, jobs = Bug(), [], [], [], []
    ex = ThreadPoolExecutor(max_workers=os.cpu_count() or 2)
    t, bad, t0, gave_up = 0.4, 0, time.time(), False
    while t < dur - 0.3:
        r = fr.evaluate("([t, w]) => __ix.step(t, w)", [round(t, 2), 1280])
        if r.get("bad"):
            bad += 1
            if bad > 12:
                raise RuntimeError("the video stopped answering at %ds" % t)
        else:
            bad = 0
            im = Image.open(io.BytesIO(base64.b64decode(r["im"]))).convert("RGB")
            cuts += r["cuts"]
            if bug.box:
                jobs.append((r["t"], ex.submit(bug.read, im)))
            else:
                wait.append((r["t"], im))
                if len(wait) >= 2:
                    bug.learn(im)
                if bug.box:
                    jobs += [(tt, ex.submit(bug.read, q)) for tt, q in wait]
                    wait = []
                elif len(wait) > 110:
                    gave_up = True
                    break
        if int(t / 120) != int((t + STEP) / 120):
            say(f"  {int(t)}s of {int(dur)}s, {len(cuts)} cuts, {'reading the clock' if bug.box else 'looking for the clock'} ({int(time.time() - t0)}s)")
        t += STEP
    if gave_up or not bug.box:
        raise RuntimeError("no game clock found on the score bug")
    for tt, j in jobs:
        try:
            clk, per = j.result()
        except Exception:  # noqa: BLE001
            clk, per = None, None
        S.append([tt, clk, per])
    ex.shutdown()
    return S, sorted(set(cuts))


# ------------------------------------------------------------------------------------------------ from readings to plays
def elapsed(per, clk):
    return (per - 1) * 720 + 720 - clk if per <= 4 else 2880 + (per - 5) * 300 + 300 - clk


def game_time(S, max_per):
    """The game's elapsed time at each reading: the period worked out from the whole run of clocks (it can only go
    forward) with what the bug says as a hint, so a misread here and there drops out."""
    R = [(i, s[1], s[2]) for i, s in enumerate(S) if s[1] is not None]
    if not R:
        return {}
    pers = range(1, max_per + 1)
    SKIP = 3.0
    best = [{} for _ in R]                                 # best[i][per] = (cost, previous (index, period) or None): reading i kept
    for i, (_si, clk, hint) in enumerate(R):
        for p in pers:
            if p > 4 and clk > 300:
                continue
            el, miss = elapsed(p, clk), (2.0 if hint and hint != p else 0.0 if hint else 0.4)
            c = (i * SKIP + el / 2880 * 1.0 + miss, None)
            for j in range(max(0, i - 14), i):
                for q, (cj, _b) in best[j].items():
                    gap = el - elapsed(q, R[j][1])
                    if gap < -1.5:
                        continue
                    v = cj + (i - j - 1) * SKIP + miss + min(3.0, max(0, gap - 60) / 200)
                    if v < c[0]:
                        c = (v, (j, q))
            best[i][p] = c
    end = min(((best[i][p][0] + (len(R) - 1 - i) * SKIP, i, p) for i in range(len(R)) for p in best[i]), default=None)
    out, cur = {}, (end[1], end[2]) if end else None
    while cur:
        i, p = cur
        out[R[i][0]] = (p, elapsed(p, R[i][1]))
        cur = best[i][p][1]
    return out


WEIGHT = {"3": 6, "dunk": 7, "oop": 8, "lay": 5, "2": 5, "ft": 1, "blk": 5, "stl": 4, "o": 0}


def kind(p):
    low = (((p.get("type") or {}).get("text") or "") + " " + (p.get("text") or "")).lower()
    if "block" in low and "blocking" not in low:
        return "blk"
    if "steal" in low:
        return "stl"
    if p.get("scoringPlay"):
        if "free throw" in low:
            return "ft"
        if "alley oop" in low:
            return "oop"
        if "dunk" in low:
            return "dunk"
        if (p.get("scoreValue") or 0) >= 3 or "three point" in low:
            return "3"
        return "lay" if "layup" in low else "2"
    return "o"


def events(summary):
    names, teams, out = {}, {}, []
    for tp in (summary.get("boxscore") or {}).get("players") or []:
        for st in tp.get("statistics") or []:
            for a in st.get("athletes") or []:
                if a.get("athlete"):
                    names[a["athlete"]["id"]] = a["athlete"].get("displayName", "")
    for c in (((summary.get("header") or {}).get("competitions") or [{}])[0]).get("competitors") or []:
        teams[c["team"]["id"]] = c["team"].get("abbreviation")
    for p in summary.get("plays") or []:
        per, clk = (p.get("period") or {}).get("number"), str((p.get("clock") or {}).get("displayValue") or "")
        m = re.match(r"(\d+):(\d+)", clk)
        secs = int(m[1]) * 60 + int(m[2]) if m else float(clk) if re.match(r"^\d+(\.\d+)?$", clk) else None
        k = kind(p)
        if not per or secs is None or not WEIGHT[k]:
            continue
        out.append({"id": str(p["id"]), "el": elapsed(per, secs), "k": k, "x": p.get("text") or "", "per": per, "clk": clk,
                    "tm": teams.get((p.get("team") or {}).get("id")), "sc": [int(p.get("awayScore") or 0), int(p.get("homeScore") or 0)],
                    "p": [[str(q["athlete"]["id"]), names.get(q["athlete"]["id"], "")] for q in p.get("participants") or [] if (q.get("athlete") or {}).get("id")]})
    out.sort(key=lambda e: e["el"])
    return out, max([4] + [(p.get("period") or {}).get("number") or 0 for p in summary.get("plays") or []])


def plays(S, cuts, dur, evs, max_per):
    GT = game_time(S, max_per)
    live = [(S[i][0], GT[i][1], GT[i][0]) for i in sorted(GT)]
    if not live:
        return []
    # the stretches of live action: broken where the game clock jumps ahead of the video, or the bug is gone for a while
    runs, cur = [], [live[0]]
    for a, b in zip(live, live[1:]):
        if (b[1] - a[1]) - (b[0] - a[0]) > 3.2 or b[0] - a[0] > 9:
            runs.append(cur)
            cur = [b]
        else:
            cur.append(b)
    runs.append(cur)
    out, used = [], set()
    before = lambda t, lo: max([c for c in cuts if lo - 0.05 <= c <= t + 0.05], default=None)  # noqa: E731
    after = lambda t, hi: min([c for c in cuts if t - 0.05 <= c <= hi + 0.05], default=None)  # noqa: E731
    for k, r in enumerate(runs):
        t0, t1, el0, el1 = r[0][0], r[-1][0], r[0][1], r[-1][1]
        prev_t = runs[k - 1][-1][0] if k else -STEP
        next_t = runs[k + 1][0][0] if k + 1 < len(runs) else dur
        s = before(t0, max(prev_t, t0 - 3))
        s = t0 - (0.9 if t0 - prev_t > 1.8 else 0) if s is None else s + 0.05
        e = after(t1, min(next_t, t1 + 3))
        e = min(next_t - 0.3, t1 + 1.2) if e is None else e - 0.05
        s, e = max(0.0, s), min(dur, e)
        lo, hi = el0 - 2.5, el1 + 3.5
        if k and runs[k - 1][-1][1] >= lo:
            lo = runs[k - 1][-1][1] + 0.1
        if k + 1 < len(runs):
            hi = min(hi, max(el1 + 0.5, runs[k + 1][0][1] - 0.1))
        inn = [x for x in evs if lo <= x["el"] <= hi and x["id"] not in used and x["k"] != "ft"]

        def at(el, r=r, t0=t0, t1=t1):                       # (when in the video that moment of the game is)
            for (ta, ea, _), (tb, eb, _) in zip(r, r[1:]):
                if ea <= el <= eb:
                    return ta + (tb - ta) * ((el - ea) / (eb - ea) if eb > ea else 0)
            return t0 - (el0 - el) if el < el0 else t1 + (el - el1)
        # one moment for every basket, block or steal, those within a few seconds of each other counted as one play
        groups = []
        for x in inn:
            if groups and at(x["el"]) - at(groups[-1][-1]["el"]) < 5:
                groups[-1].append(x)
            else:
                groups.append([x])
        if not groups:
            if e - s >= 2:
                out.append({"s": s, "e": min(e, s + 14), "per": r[0][2]})
            continue
        mids = [(at(a[-1]["el"]) + 2.6) for a in groups[:-1]]
        for j, g in enumerate(groups):
            best = max(g, key=lambda x: (WEIGHT[x["k"]], x["el"]))
            te = min(max(at(best["el"]), s), e)
            ps = max(s if j == 0 else mids[j - 1], te - 8.5)
            pe = min(e if j == len(groups) - 1 else mids[j], max(at(g[-1]["el"]), te) + 4.0)
            if pe - ps < 2.5:
                ps, pe = max(s, pe - 3.5), min(e, max(pe, ps + 3.5))
            if pe - ps < 1.5:
                continue
            used.update(x["id"] for x in g)
            out.append({"s": ps, "e": pe, "per": best["per"], "clk": best["clk"], "ev": best["id"], "k": best["k"], "x": best["x"], "tm": best["tm"], "p": best["p"], "sc": best["sc"]})
    for p in out:
        p["s"], p["e"] = round(p["s"], 1), round(p["e"], 1)
    return [p for p in out if p["e"] > p["s"]]


_PASS = [None, 0]


def pass_():
    """GitHub's own signed pass for this run (worker/src/trust.js checks it): what lets the indexer save. No secret needed."""
    u, t = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not u or not t:
        return {}
    if not _PASS[0] or time.time() - _PASS[1] > 200:
        with urllib.request.urlopen(urllib.request.Request(u + "&audience=bradley-analytics", headers={"Authorization": "bearer " + t}), timeout=30) as r:
            _PASS[0], _PASS[1] = json.loads(r.read())["value"], time.time()
    return {"X-Robot": _PASS[0]}


def save(vid, g, dur, pl):
    body = json.dumps({"vid": vid, "g": g, "dur": round(dur), "plays": pl}).encode()
    req = urllib.request.Request(SITE + "/hlidx/" + vid, data=body, headers={**UA, "Content-Type": "application/json", **pass_()}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r:
        j = json.loads(r.read() or b"{}")
    if not j.get("ok"):
        raise RuntimeError("not saved: " + str(j)[:200])


def one(w, item):
    t0 = time.time()
    summary = get(ESPN + item["g"])
    evs, max_per = events(summary)
    if not evs:
        raise RuntimeError("ESPN has no play-by-play for this game yet")
    fr, dur = w.open(item["vid"])
    S, cuts = scan(fr, dur)
    pl = plays(S, cuts, dur, evs, max_per)
    m = sum(1 for p in pl if p.get("ev"))
    log(f"  {sum(1 for s in S if s[1] is not None)} of {len(S)} clocks read, {len(cuts)} cuts, {len(pl)} plays, {m} matched, {int(time.time() - t0)}s")
    if m < 5:
        raise RuntimeError("too few plays matched to keep")
    save(item["vid"], item["g"], dur, pl)
    return len(pl), m


# ------------------------------------------------------------------------------------------------ following the players
def untracked(days=14):
    """The last two weeks' videos (already cut into plays) that nobody has tracked from start to end."""
    games = get(SITE + "/data/highlights.json?t=" + str(int(time.time())))["games"]
    done = get(SITE + "/hlidx/list")
    since = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=days)).strftime("%Y%m%d")
    out = []
    for g, v in sorted(games.items(), key=lambda x: (str(x[1].get("day")), x[0]), reverse=True):
        if not v.get("id") or str(v.get("day")) < since or ((done.get(v["id"]) or {}).get("m") or 0) < GOOD:
            continue
        try:
            t = get(SITE + "/track/" + v["id"], 1)
            if t.get("dur") and len([1 for p in (t.get("parts") or {}).values() if p[0] >= 60]) >= 0.8 * t["dur"] / 60:
                continue
        except Exception:  # noqa: BLE001
            pass
        out.append({"g": g, "vid": v["id"], "day": str(v.get("day")), "teams": v.get("teams") or []})
    return out


JS_SHOT = r"""([t, w]) => __ix.seek(t).then((ok) => { if (!ok) return null; const v = __ix.v(), c = __ix.big || (__ix.big = document.createElement("canvas")), h = Math.round(w * v.videoHeight / v.videoWidth);
  if (c.width !== w) { c.width = w; c.height = h; } c.getContext("2d").drawImage(v, 0, 0, w, h); return c.toDataURL("image/jpeg", 0.86).slice(23); })"""


def track(w, item, end):
    """Five pictures a second of the play, one a second of everything else (studio shots, graphics), each handed to the
    tracker, which answers before the next is taken. What it finds is kept a minute at a time, as a viewing's would be."""
    t0 = time.time()
    try:
        ix = get(SITE + "/hlidx/" + item["vid"])
        busy = [(p["s"] - 0.6, p["e"] + 0.6) for p in ix.get("plays") or []]
    except Exception:  # noqa: BLE001
        busy = []
    fr, dur = w.open(item["vid"])
    host = w.b.new_page()
    try:
        host.goto(SITE + "/indexer.html", wait_until="domcontentloaded")
        host.evaluate("""async (a) => { if (!window.BAHLTrack) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/assets/highlight-track.js?t=' + Date.now(); s.onload = res; s.onerror = rej; document.head.appendChild(s); });
          window.__tk = await BAHLTrack.ahead(a[0], a[1]); return __tk.about; }""", [item["vid"], dur])
        t, n, lost = 0.2, 0, 0
        while t < dur - 0.2:
            if time.time() > end - 240:
                break
            im = fr.evaluate(JS_SHOT, [round(t, 2), 1000])
            if im:
                host.evaluate("([b, t]) => __tk.frame(b, t)", [im, round(t, 2)])
                n, lost = n + 1, 0
            else:
                lost += 1
                if lost > 12:
                    raise RuntimeError("the video stopped answering at %ds" % t)
            if n and n % 300 == 0:
                host.evaluate("() => __tk.send(false)")
                log(f"  {int(t)}s of {int(dur)}s, {n} pictures ({int(time.time() - t0)}s)")
            t += 0.2 if not busy or any(s <= t <= e for s, e in busy) else 0.8
        r = host.evaluate("() => __tk.send(true)")
    finally:
        host.close()
    if not r["minutes"]:
        raise RuntimeError("no players kept: " + str(r))
    return f"tracked {r['minutes']} minutes, players in {r['seen']} of {n} pictures, {int(time.time() - t0)}s"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--new", action="store_true")
    ap.add_argument("--shard")
    ap.add_argument("--count", action="store_true")
    ap.add_argument("--track", action="store_true")
    ap.add_argument("--video")
    ap.add_argument("--game")
    ap.add_argument("--minutes", type=float, default=320)
    a = ap.parse_args()
    if a.count:
        print(len(untracked() if a.track else waiting(a.new)))
        return 0
    todo = [{"vid": a.video, "g": a.game, "teams": [], "day": ""}] if a.video else untracked() if a.track else waiting(a.new)
    if a.shard:
        i, n = map(int, a.shard.split("/"))
        todo = todo[i::n]
    log(len(todo), "videos to index")
    if not todo:
        return 0
    from playwright.sync_api import sync_playwright
    end, ok, bad, row = time.time() + a.minutes * 60, 0, 0, 0
    with sync_playwright() as pw:
        w = Watch(pw)
        for it in todo:
            if time.time() > end - 900:
                log("Out of time: the next run carries on from here.")
                break
            log(" at ".join(it["teams"]) or it["vid"], it["day"])
            try:
                if a.track:
                    note("notice", " at ".join(it["teams"]) + " " + it["day"] + ": " + track(w, it, end))
                else:
                    n, m = one(w, it)
                    log(f"  SAVED: {n} plays")
                    if ok < 3:
                        note("notice", f"SAVED {' at '.join(it['teams'])} {it['day']}: {n} plays, {m} matched")
                ok, row = ok + 1, 0
            except Exception as e:  # noqa: BLE001
                bad, row = bad + 1, row + 1
                log("  NOT DONE:", str(e)[:300])
                if bad <= 3:
                    note("warning", f"NOT DONE {' at '.join(it['teams'])} {it['day']} ({it['vid']}): {str(e)[:300]}")
                try:
                    w.close()
                except Exception:  # noqa: BLE001
                    pass
                w = Watch(pw)
                if row >= 6:
                    log("Six in a row didn't work, so something's wrong for all of them: stopping.")
                    break
        w.close()
    log(f"Finished: {ok} done, {bad} not.")
    note("notice" if ok else "error", f"Finished: {ok} done, {bad} not.")
    return 0 if ok or not bad else 1


if __name__ == "__main__":
    sys.exit(main())
