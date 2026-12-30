"""Records Bradley Radio's announcer: an original broadcast voice (it isn't modelled on any real broadcaster), saved as
short clips the radio strings together, the way a basketball video game's commentary works.

Every clip is a whole phrase said in one breath -- "Tatum, for three..." then "Got it!" -- cut only where an announcer
would stop anyway. (Single words recorded one by one and glued together is what sounded like a robot.) Names are said by
sound, not by spelling: scripts/names_said.py.

   docs/assets/radio-voice/index.json      what is where
   docs/assets/radio-voice/c/<file>.bin    the shared calls (mp3 clips back to back), in files small enough to be fetched as
                                           they're needed: "calls", one a team, one for every ten points of a score
   docs/assets/radio-voice/p/<name>.bin    one small file a player: eleven phrases with his name in them (KINDS)

   python3 scripts/make_radio_voice.py [--names names.txt] [--out docs/assets/radio-voice] [--model DIR] [--voice am_fenrir] [--minutes 300]
names.txt: one player a line, the most wanted first. Without --names it reads today's rosters from ESPN. Only what isn't
recorded yet is recorded (.github/workflows/radio-voice.yml: after each change here, and once a week for new players).
Voice: Kokoro (Apache 2.0).
"""
import argparse
import io
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from names_said import SAID, WHOLE  # noqa: E402

SR, VERSION = 24000, 4
TEAMS = "Hawks Celtics Nets Hornets Bulls Cavaliers Mavericks Nuggets Pistons Warriors Rockets Pacers Clippers Lakers Grizzlies Heat Bucks Timberwolves Pelicans Knicks Thunder Magic 76ers Suns Blazers Kings Spurs Raptors Jazz Wizards".split()
SAY_TEAM = {"76ers": "Sixers", "Blazers": "Trail Blazers"}
SINGULAR = {"Heat", "Thunder", "Magic", "Jazz"}

# a player's calls: {N} his full name, {L} his last name. Each is one whole sentence, said in one breath -- the shot AND
# what became of it -- so nothing is glued together in the middle of a call. (mood: n even, u up, x the big call)
KINDS = [("3a", "{L}, for three... got it!", "x"), ("3b", "{L} from deep... and it's good!", "x"), ("3c", "Open look for {L}... he buries the three!", "x"),
         ("3x", "{L}, for three... no good.", "u"),
         ("ja", "{L} pulls up... and knocks it down.", "u"), ("jb", "{L}, with the jumper... good!", "u"), ("jx", "{L} pulls up... it won't go.", "n"),
         ("la", "{L} drives inside, and lays it in!", "u"), ("lb", "{L} gets to the rim, and scores!", "u"), ("lx", "{L} drives inside, and can't finish.", "n"),
         ("dk", "{L} throws it down!", "x"), ("al", "The lob... and {L} slams it home!", "x"),
         ("fy", "{L} makes the free throw.", "n"), ("fn", "{L} misses the free throw.", "n"),
         ("rb", "{L} with the rebound.", "n"), ("ob", "Offensive rebound, {L}!", "u"), ("st", "Stolen away by {L}!", "x"), ("bk", "Blocked by {L}!", "x"),
         ("as", "With the assist from {L}.", "n"), ("to", "And {L} turns it over.", "n"), ("fl", "The foul is on {L}.", "n")]


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower().replace("\u2019", "'").strip()


def key(name):
    return re.sub(r"[^a-z]", "", re.sub(r"\s+(jr|sr|ii|iii|iv|v)\.?$", "", fold(name)))


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()


def words(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("-" + ONES[n % 10] if n % 10 else "")
    r = n % 100
    return "one hundred" if not r else "one oh " + ONES[r] if r < 10 else "one " + words(r)


# The shared calls. id: (text, mood)
P = {}


def add(group, mood, *lines):
    for i, t in enumerate(lines):
        P[f"{group}{i}"] = (t, mood)


add("make3_", "x", "Got it!", "Knocks it down!", "It's good! From way downtown!", "Yes! Buries the three!", "And it drops!", "Right through the net!", "That one's good!")
add("big3_", "x", "Oh, what a shot!", "Are you kidding me?", "From another zip code!", "He is on fire!")
add("miss3_", "n", "No good.", "It's off the rim.", "Won't go.", "It rims out.", "That's short.", "Long, off the back iron.")
add("makelay_", "u", "And lays it in!", "He gets it to go!", "And finishes at the rim!", "It's up, and in!", "And the layup is good!", "Nice finish!")
add("misslay_", "n", "And can't finish.", "It won't fall.", "Misses at the rim.", "It's off the glass, no good.")
add("makejump_", "u", "And it's good!", "Knocks it down!", "Got it!", "And he hits the jumper!", "That's right through the net!", "Good!")
add("missj_", "n", "No good.", "It's off the mark.", "He can't get it to fall.", "It hits the iron.", "That one's short.")
add("dunk_", "x", "And throws it down!", "With the slam!", "Oh my, what a dunk!", "And hammers it home!", "He slams it through!")
add("oop_", "x", "He catches it, and slams it home! The alley-oop!", "The lob is there! Throws it down!")
add("blk_", "x", "Oh, what a block!", "Get that out of here!", "He swats it away!")
add("ftmake_", "n", "It's good.", "He hits it.", "Right down the middle.", "That one's good.")
add("ftlast_", "n", "And he makes them both.", "And that one's good, too.")
add("ftmiss_", "n", "No good.", "He misses it.", "It's off the rim.")
add("ftgo_", "n", "He'll go to the line.", "And there will be free throws.", "Two shots coming up.")
add("tov_", "n", "And they turn it over.", "They give the ball away.", "That's a turnover.")
add("oreb_", "u", "And they keep it alive! Offensive rebound.", "A second chance here!")
add("dreb_", "n", "And they pull down the rebound.")
add("foul_", "n", "And there's a whistle on the play.", "We have a foul.")
add("tech_", "u", "And a technical foul is called!")
add("sub_", "n", "We have a substitution.")
add("to_", "n", "There's a timeout on the floor.", "They'll talk it over. Timeout.", "And we have a timeout.")
add("jump_", "u", "And we are underway!", "The ball is up, and here we go!")
add("rev_", "n", "They're going to take another look at that one.")
add("run_", "u", "And the run continues!", "They have all the momentum right now!")
add("biglead_", "n", "That's their biggest lead of the night.", "They're starting to pull away.")
add("close_", "u", "What a finish we have here!", "This one is going down to the wire!", "Every possession matters now.")
add("start_", "u", "Here we go in the first quarter.", "The second quarter is underway.", "Here's the start of the second half.", "And we begin the fourth quarter.", "We're headed to overtime!", "Another overtime!")
add("end_", "n", "And that's the end of the first quarter.", "And that will take us to halftime.", "And that's the end of the third.", "And that is the end of regulation.", "That's the end of overtime.")
add("time_", "n", "We're midway through the first.", "We're midway through the second.", "We're midway through the third.", "We're midway through the fourth.")
add("left_", "u", "Five minutes to go in this one.", "Three minutes left in the game.", "Under two minutes to play!", "We're inside the final minute!", "Thirty seconds to go!", "Ten seconds left!")
add("fill_", "n", "What a night of basketball.", "Good ball movement there.", "The crowd is into it tonight.", "There's great tempo in this one.", "The defense has to get back.", "Listen to this building!", "He makes it look easy.", "They're finding a rhythm.", "That's how you play this game.", "You love to see that kind of effort.")
add("intro_", "u", "Hello again everybody, and welcome to Bradley Radio.", "Good evening everyone, you're listening to Bradley Radio.")
add("arch_", "n", "Let's go back to the opening tip.")
add("pre_", "n", "We're not underway just yet. Stay right here, we'll have the call from the opening tip.")
add("catch_", "u", "Let's catch you up.")
add("final_", "u", "And that's the ball game!", "And that will do it!")
add("bye_", "n", "Thanks for listening to Bradley Radio.")
for _i in range(8, 26):
    P[f"rn{_i}"] = (f"That's {'an' if _i in (8, 11, 18) else 'a'} {words(_i)} to nothing run!", "u")
for _t in TEAMS:
    _s, _p = SAY_TEAM.get(_t, _t), "" if _t in SINGULAR else ""
    P["tG" + _t] = (f"Tonight, it's the {_s}...", "u")
    P["tH" + _t] = (f"taking on the {_s}.", "u")
    P["tL" + _t] = (f"The {_s} lead...", "n")
    P["tK" + _t] = (f"And the {_s} take the lead!", "u")
    P["tW" + _t] = (f"The {_s} win it...", "u")
    P["tR" + _t] = (f"Rebound, {_s}.", "n")
    P["tO" + _t] = (f"Turnover, {_s}.", "n")
    for _m in range(1, 31):
        P[f"by{_t}{_m}"] = (f"{_s} by {words(_m)}.", "n")
for _i in range(0, 161):
    P[f"hi{_i}"] = (f"{words(_i)}...", "n")
    P[f"lo{_i}"] = (f"to {words(_i)}.", "n")
    if _i > 1:
        P[f"ti{_i}"] = (f"We're tied at {words(_i)}!", "u")

# ------------------------------------------------------------------------------------------------ saying it
_K = _V = None
SPEED = {"n": 1.08, "u": 1.14, "x": 1.1}


def _init(model, voice):
    global _K, _V
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    so = rt.SessionOptions()
    so.intra_op_num_threads = 1
    _K = Kokoro.from_session(rt.InferenceSession(os.path.join(model, "kokoro-v1.0.onnx"), so, providers=["CPUExecutionProvider"]), os.path.join(model, "voices-v1.0.bin"))
    # (this voice speaks a very short line fast and high, as if it were cut out of something: its short lines take the
    #  manner of a sixty-sound one)
    _V = _K.get_voice_style(voice).copy()
    _V[:60] = _V[60]


def sound(text):
    """The words' sounds, a name at a time from names_said.py where it has it."""
    out = []
    for bit in re.split(r"(\[\[.*?\]\])", text):
        if bit.startswith("[["):
            nm = bit[2:-2]
            if fold(nm) in WHOLE:
                out.append(WHOLE[fold(nm)])
                continue
            for w in re.split(r"[\s]+", nm):
                f = fold(w)
                out.append(SAID.get(f) or " ".join(SAID.get(x) or _K.tokenizer.phonemize("".join(c for c in unicodedata.normalize("NFD", x) if not unicodedata.combining(c)), "en-us").strip() for x in f.split("-")))
        else:
            for w in re.split(r"(\b(?:%s)\b)" % "|".join(x for x in SAY_WORDS), bit):
                if w.lower() in SAID:
                    out.append(SAID[w.lower()])
                elif w.strip():
                    m = re.match(r"^([\s,.!?]*)(.*?)(\s*)$", w, re.S)
                    if m[1].strip() and out:
                        out[-1] += m[1].strip()
                    if m[2]:
                        out.append(_K.tokenizer.phonemize(m[2], "en-us").strip())
    return " ".join(out)


SAY_WORDS = sorted({w for t in TEAMS for w in SAY_TEAM.get(t, t).split()}, key=len, reverse=True)


def file_of(cid):
    m = re.match(r"(?:t[GHLKWRO]|by)(%s)\d*$" % "|".join(TEAMS), cid)
    if m:
        return m[1].lower()
    m = re.match(r"(?:hi|lo|ti)(\d+)$", cid)
    return "n%d" % (int(m[1]) // 10) if m else re.sub(r"_?\d+$", "", cid)      # (a small file for each kind of call: only what a play needs is fetched)


def put_away(out, clips):
    """{id: mp3} -> the small files; returns {id: [file, where, how long]}."""
    os.makedirs(os.path.join(out, "c"), exist_ok=True)
    bufs, ix = {}, {}
    for cid, mp3 in clips.items():
        b = bufs.setdefault(file_of(cid), io.BytesIO())
        ix[cid] = [file_of(cid), b.tell(), len(mp3)]
        b.write(mp3)
    for f, b in bufs.items():
        open(os.path.join(out, "c", f + ".bin"), "wb").write(b.getvalue())
    return ix


def names_in(t, name):
    base = re.sub(r"\s+(Jr|Sr|II|III|IV|V)\.?$", "", name.strip())
    parts = base.split()
    last = " ".join(parts[1:]) if len(parts) > 1 else parts[0]
    if fold(last) in ("da silva", "de larrea"):
        pass
    return t.replace("{N}", f"[[{base}]]").replace("{L}", f"[[{last}]]")


def record(job):
    """One clip: said, cut, and given a light broadcast sound."""
    import numpy as np
    cid, text, mood = job
    a, _sr = _K.create(sound(text), voice=_V, speed=SPEED[mood], lang="en-us", is_phonemes=True)
    a = np.asarray(a, dtype=np.float32)
    env = np.convolve(np.abs(a), np.ones(240) / 240, "same")
    loud = env > 0.012
    on = np.where(loud)[0]
    if len(on):
        a = a[max(0, on[0] - 300): on[-1] + 1800]
    a = a * (0.8 / max(0.05, float(np.abs(a).max())))
    af = ("highpass=f=75,equalizer=f=200:t=q:w=1:g=1.5,equalizer=f=3000:t=q:w=1:g=2,acompressor=threshold=-16dB:ratio=2.5:attack=8:release=120:makeup=1.5,"
          f"alimiter=limit=0.92:level=false,afade=t=in:d=0.008,afade=t=out:st={max(0, len(a) / SR - 0.05):.3f}:d=0.05")
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-af", af, "-ar", str(SR), "-c:a", "libmp3lame", "-b:a", "32k",
                        "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "-"], input=a.tobytes(), capture_output=True, check=True)
    return cid, r.stdout, round(len(a) / SR, 2)


def rosters():
    names = []
    base = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams"
    get = lambda u: json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=30))  # noqa: E731
    for t in get(base + "?limit=40")["sports"][0]["leagues"][0]["teams"]:
        for a in get(f"{base}/{t['team']['id']}/roster").get("athletes", []):
            names.append(a["displayName"])
    return names


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--names")
    ap.add_argument("--out", default="docs/assets/radio-voice")
    ap.add_argument("--model", default=os.environ.get("KOKORO_DIR", "."))
    ap.add_argument("--voice", default="am_fenrir")
    ap.add_argument("--minutes", type=float, default=300)
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    a = ap.parse_args()
    os.makedirs(os.path.join(a.out, "p"), exist_ok=True)
    ixp, end = os.path.join(a.out, "index.json"), time.time() + a.minutes * 60
    ix = json.load(open(ixp)) if os.path.exists(ixp) else {}
    if ix.get("v") != VERSION or ix.get("voice") != a.voice:
        ix = {"v": VERSION, "voice": a.voice, "k": [k[0] for k in KINDS], "p": {}, "n": {}}
    names = [x.strip() for x in open(a.names, encoding="utf-8") if x.strip()] if a.names else rosters()

    def write():
        json.dump(ix, open(ixp, "w"), separators=(",", ":"))

    with ProcessPoolExecutor(a.jobs, initializer=_init, initargs=(a.model, a.voice)) as ex:
        if any(k not in ix["p"] for k in P):
            print(len(P), "calls", flush=True)
            clips = {}
            for i, (cid, mp3, _d) in enumerate(ex.map(record, [(k, t, m) for k, (t, m) in P.items()], chunksize=8)):
                clips[cid] = mp3
                if i % 200 == 0:
                    print(" ", i, time.strftime("%H:%M:%S"), flush=True)
            ix["p"] = put_away(a.out, clips)
            write()
        todo, seen = [], set()
        for nm in names:
            k = key(nm)
            if k and k not in ix["n"] and k not in seen:
                seen.add(k)
                todo.append((k, nm))
        print(len(todo), "players", flush=True)
        # (the best-known names first, when some can't be done today: --names in that order)
        for g in range(0, len(todo), 8):
            if time.time() > end:
                print("Out of time: the next run carries on.", flush=True)
                break
            part = todo[g:g + 8]
            got = {}
            for f in as_completed([ex.submit(record, (f"{k}:{j}", names_in(t, nm), m)) for k, nm in part for j, (_c, t, m) in enumerate(KINDS)]):
                cid, mp3, _d = f.result()
                got[cid] = mp3
            for k, _nm in part:
                row, buf = [], io.BytesIO()
                for j in range(len(KINDS)):
                    row.append(len(got[f"{k}:{j}"]))
                    buf.write(got[f"{k}:{j}"])
                open(os.path.join(a.out, "p", k + ".bin"), "wb").write(buf.getvalue())
                ix["n"][k] = row
            write()
            if g % 40 == 0:
                print(" ", g, time.strftime("%H:%M:%S"), flush=True)
    print("done:", len(ix["p"]), "calls,", len(ix["n"]), "players")


if __name__ == "__main__":
    sys.exit(main())
