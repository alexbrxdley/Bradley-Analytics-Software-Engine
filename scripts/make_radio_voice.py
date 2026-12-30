"""Records Bradley Radio's announcer: an original broadcast voice, saved as short clips the radio strings together (the
way a basketball video game's commentary works), so the call sounds the same on every phone and computer.

  docs/assets/radio-voice/index.json      what is where
  docs/assets/radio-voice/phrases.bin     the calls, the numbers and the team names (mp3 clips back to back)
  docs/assets/radio-voice/names-<x>.bin   the players, by the first letter of the last name: four ways of saying each
                                          (full name going on, last name going on, last name shouted, full name ending)

    python3 scripts/make_radio_voice.py --names names.txt [--out docs/assets/radio-voice] [--model DIR]

names.txt: one player a line. Without --names it reads today's rosters from ESPN and records only the players who
aren't recorded yet (.github/workflows/radio-voice.yml, once a week). Voice: Kokoro (Apache 2.0), a blend of two of
its stock voices; it isn't modelled on any real broadcaster.
"""
import argparse
import io
import json
import os
import re
import subprocess
import sys
import unicodedata
import urllib.request
from concurrent.futures import ProcessPoolExecutor

SR = 24000
TEAMS = "Hawks Celtics Nets Hornets Bulls Cavaliers Mavericks Nuggets Pistons Warriors Rockets Pacers Clippers Lakers Grizzlies Heat Bucks Timberwolves Pelicans Knicks Thunder Magic 76ers Suns Blazers Kings Spurs Raptors Jazz Wizards".split()
SAY_TEAM = {"76ers": "Sixers", "Blazers": "Trail Blazers"}
# how a name is said when its spelling misleads
SAY = {"jokic": "Yokitch", "doncic": "Donchitch", "antetokounmpo": "Ahn teh toe koon po", "giannis": "Yahniss", "wembanyama": "Wemban yahma", "sengun": "Shen goon", "alperen": "Al peren",
       "vucevic": "Voochevitch", "porzingis": "Porzingis", "valanciunas": "Valan choonas", "schroder": "Shrooder", "zubac": "Zoobatz", "gobert": "Go bear", "batum": "Bah toom",
       "capela": "Ka pella", "siakam": "See ah kam", "achiuwa": "Ah chew wah", "adebayo": "Adda by oh", "anunoby": "Anna no bee", "nikola": "Nee kola", "luka": "Looka", "dejounte": "De john tay",
       "quickley": "Quickly", "sochan": "So han", "jaquez": "Hah kez", "jaime": "Hymie", "risacher": "Ree zah shay", "sarr": "Sar", "coulibaly": "Koo lee bah lee", "poeltl": "Pertle",
       "towns": "Towns", "mathurin": "Math er in", "nembhard": "Nem hard", "okongwu": "Oh kong woo", "ivica": "Ee veetsa", "domantas": "Doe mahn tas", "sabonis": "Sa boe nis", "bouknight": "Book night",
       "kuminga": "Koo ming ga", "podziemski": "Poe jem skee", "giddey": "Giddy", "vassell": "Va sell", "olynyk": "Oh lin ick", "wiseman": "Wise man", "dosunmu": "Doe soon moo", "ayo": "Eye oh",
       "embiid": "Em beed", "joel": "Jo ell", "maxey": "Maxy", "pascal": "Pass cal", "tyrese": "Tie reese", "haliburton": "Hal ee burton", "shai": "Shay", "gilgeous-alexander": "Gill jiss Alexander",
       "jrue": "Drew", "cade": "Kade", "deandre": "Dee Andre", "de'aaron": "Dee Aaron", "de'andre": "Dee Andre", "og": "O G", "cj": "C J", "rj": "R J", "pj": "P J", "tj": "T J", "aj": "A J", "gg": "G G", "kj": "K J", "jt": "J T", "bub": "Bub"}


def fold(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower().replace("\u2019", "'").strip()


def key(name):
    return re.sub(r"[^a-z]", "", re.sub(r"\s+(jr|sr|ii|iii|iv|v)\.?$", "", fold(name)))


def spoken(word):
    w = fold(word).rstrip(".").replace(".", "")
    if w in SAY:
        return SAY[w]
    plain = "".join(c for c in unicodedata.normalize("NFD", word) if not unicodedata.combining(c)).replace(".", "")
    if re.search(r"(ic|ić)$", fold(word)) and len(w) > 4:
        return re.sub(r"ic$", "itch", plain).replace("ovitch", "ovich")
    return plain


def split_name(name):
    base = re.sub(r"\s+(Jr|Sr|II|III|IV|V)\.?$", "", name.strip())
    parts = base.split()
    first, last = (parts[0], " ".join(parts[1:])) if len(parts) > 1 else ("", parts[0])
    say = lambda s: " ".join(spoken(w) for w in s.split())  # noqa: E731
    return say(first), say(last)


ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()


def words(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("-" + ONES[n % 10] if n % 10 else "")
    r = n % 100
    return "one hundred" if not r else "one oh " + ONES[r] if r < 10 else "one " + words(r)


# id: (text, mood)   mood: n even, u up and quick, x the big call, f settling at the end
P = {}


def add(group, mood, *lines):
    for i, t in enumerate(lines):
        P[f"{group}{i}"] = (t, mood)


add("set3_", "u", "from downtown,", "for three,", "from way outside,", "pulls up for three,", "lets it fly from deep,")
add("make3_", "x", "It's good!", "Got it!", "Knocks it down!", "Buries the three!", "Yes! From long range!", "And it drops!", "Puts it in from deep!")
add("big3_", "x", "Oh, what a shot!", "He is on fire!", "Are you kidding me!", "From another zip code!")
add("miss3_", "n", "No good.", "Off the rim.", "Won't go.", "Rims out.", "Just short.", "Long, off the back iron.")
add("setdrive_", "u", "drives to the basket,", "attacks the rim,", "takes it inside,", "gets into the lane,", "puts it on the floor,")
add("makelay_", "u", "and lays it in!", "gets it to go!", "finishes at the rim!", "up and in!", "and the layup is good!", "drops it in!")
add("setdunk_", "u", "going up,", "to the rim,", "rises up,")
add("dunk_", "x", "Throws it down!", "With the slam!", "Oh my, what a dunk!", "Hammers it home!", "Slams it through!")
add("oop_", "x", "The alley oop! Slams it home!", "Up top, throws it down!")
add("setjump_", "u", "with the jumper,", "pulls up,", "from mid range,", "off the dribble,", "steps back,", "turns and shoots,")
add("makejump_", "u", "and it's good!", "knocks it down!", "got it!", "right through the net!", "hits the jumper!", "yes!")
add("missj_", "n", "No good.", "Off the mark.", "Can't get it to fall.", "Hits the iron.", "Misses.", "That one's short.")
add("misslay_", "n", "Can't finish.", "Won't fall.", "Misses at the rim.", "Off the glass, no good.")
add("ast_", "n", "On the feed from", "Nice pass by", "Set up by", "The assist to", "Beautiful dish from")
add("blk_", "x", "Rejected!", "Blocked!", "Get that out of here!", "Oh, what a block!", "Swatted away!")
add("blkby_", "u", "by", "Blocked by")
add("stl_", "u", "Stolen by", "Picked off by", "It's taken away by", "The steal by")
add("tov_", "n", "Turnover,", "Gives it away,", "Loses the ball,", "And a turnover on")
add("oreb_", "u", "Offensive rebound,", "Second chance,", "Kept alive by")
add("dreb_", "n", "Rebound,", "Pulled down by", "The board goes to", "Rebounded by")
add("foul_", "n", "The whistle blows. Foul on", "And there's a foul on", "They'll call it on", "Foul,")
add("ftgo_", "n", "He'll go to the line.", "Two shots coming.", "To the free throw line.")
add("and1_", "x", "And the foul!", "Count it, and one!")
add("ftset_", "n", "at the line,", "at the stripe,")
add("ftmake_", "n", "makes the first.", "good.", "hits it.", "and it's good.", "knocks it down.")
add("ftlast_", "n", "makes the last one.", "gets them both.", "and that one's good too.")
add("ftmiss_", "n", "no good.", "misses.", "off the rim.")
add("tech_", "u", "And a technical foul is called.")
add("sub_", "n", "checks in.", "comes into the game.")
add("to_", "n", "Timeout on the floor.", "They'll talk it over. Timeout.", "And we have a timeout.")
add("tothe_", "n", "Timeout,")
add("jump_", "u", "And we are underway!", "The ball is up, and here we go!")
add("rev_", "n", "They're going to take another look at that one.")
add("lead_", "u", "And there's a lead change!", "They take the lead!", "And they go in front!")
add("tie_", "x", "And we are all tied up!", "It's a tie ball game!", "All even!")
add("run_", "u", "on a run!", "And the run continues!")
add("biglead_", "n", "That's their biggest lead of the night.", "They're starting to pull away.")
add("close_", "u", "What a finish we have here!", "This one is going down to the wire!", "Every possession matters now.")
add("start_", "u", "Here we go in the first quarter.", "The second quarter is underway.", "Here's the start of the second half.", "And we begin the fourth quarter.", "We're headed to overtime!", "Another overtime!")
add("end_", "n", "And that's the end of the first quarter.", "And that will take us to halftime.", "And that's the end of the third.", "And that is the end of regulation.", "That's the end of overtime.")
add("time_", "n", "Midway through the first.", "Midway through the second.", "Midway through the third.", "Midway through the fourth.")
add("left_", "u", "Five minutes to go in this one.", "Three minutes left in the game.", "Under two minutes to play!", "Inside the final minute!", "Thirty seconds to go!", "Ten seconds left!")
add("fill_", "n", "What a night of basketball.", "Good ball movement there.", "The crowd is into it tonight.", "Great tempo in this one.", "The defense has to get back.", "Listen to this building!", "Tough shot.", "He makes it look easy.", "They're finding a rhythm.", "That's how you play this game.")
add("intro_", "u", "Hello again everybody, and welcome to Bradley Radio.", "Good evening everyone, you're listening to Bradley Radio.")
add("introt_", "u", "Tonight, it's the", "We've got the")
add("at_", "u", "taking on the", "visiting the")
add("arch_", "n", "Let's go back to the opening tip.")
add("pre_", "n", "We're not underway just yet. Stay right here, we'll have the call from the opening tip.")
add("catch_", "u", "Let's catch you up.")
add("final_", "u", "And that's the ball game!", "And that will do it!")
add("fscore_", "n", "Your final score,")
add("bye_", "n", "Thanks for listening to Bradley Radio.")
add("score_", "n", "It's", "That makes it", "The score,")
add("now_", "n", "And now it's")
for i in range(8, 26):
    P[f"rn{i}"] = (f"A {words(i)} nothing run!", "u")
for t in TEAMS:
    s = SAY_TEAM.get(t, t)
    P["tA" + t] = (f"{s},", "n")
    P["tB" + t] = (f"the {s}.", "f")
    P["tC" + t] = (f"the {s},", "u")
for i in range(0, 171):
    P[f"nA{i}"] = (words(i) + ",", "n")
    P[f"nB{i}"] = (words(i) + ".", "f")

_K = None
MOOD = {"n": (1.12, 1.03, 1.0), "u": (1.17, 1.08, 1.25), "x": (1.16, 1.15, 1.6), "f": (1.08, 1.0, 1.0)}


def _init(model):
    global _K
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    so = rt.SessionOptions()
    so.intra_op_num_threads = 1
    _K = Kokoro.from_session(rt.InferenceSession(os.path.join(model, "kokoro-v1.0.onnx"), so, providers=["CPUExecutionProvider"]), os.path.join(model, "voices-v1.0.bin"))


def record(job):
    """One clip: spoken, trimmed, then the broadcast sound (a little pitch and drive for the big calls, compression)."""
    import numpy as np
    cid, text, mood = job
    speed, pitch, drive = MOOD[mood]
    style = _K.get_voice_style("am_fenrir") * 0.55 + _K.get_voice_style("am_michael") * 0.45
    a, _sr = _K.create(text, voice=style, speed=speed, lang="en-us")
    a = np.asarray(a, dtype=np.float32)
    loud = np.where(np.abs(a) > 0.012)[0]
    if len(loud):
        a = a[max(0, loud[0] - 240): loud[-1] + 1200]
    tail = f"afade=t=out:st={max(0, len(a) / SR - 0.04):.3f}:d=0.04"
    af = (f"rubberband=pitch={pitch},highpass=f=85,equalizer=f=180:t=q:w=1:g=2.5,equalizer=f=3200:t=q:w=0.9:g=3.5,volume={drive},"
          f"acompressor=threshold=-20dB:ratio=4:attack=4:release=90:makeup=2.2,alimiter=limit=0.9:level=false,{tail}")
    r = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-af", af, "-ar", str(SR), "-c:a", "libmp3lame", "-b:a", "48k",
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
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 2)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    ixp = os.path.join(a.out, "index.json")
    ix = json.load(open(ixp)) if os.path.exists(ixp) else {"p": {}, "n": {}, "v": 1}
    names = [x.strip() for x in open(a.names, encoding="utf-8") if x.strip()] if a.names else rosters()
    jobs = [("p:" + k, t, m) for k, (t, m) in P.items() if k not in ix["p"]]
    if jobs:
        jobs = [("p:" + k, t, m) for k, (t, m) in P.items()]
    todo = []
    for nm in names:
        k = key(nm)
        if k and k not in ix["n"] and k not in [x[0] for x in todo]:
            f, l = split_name(nm)
            todo.append((k, l))
            jobs += [(f"n:{k}:0", f"{f} {l},", "u"), (f"n:{k}:1", f"{l},", "u"), (f"n:{k}:2", f"{l}!", "x"), (f"n:{k}:3", f"{f} {l}.", "f")]
    print(len(jobs), "clips to record", flush=True)
    if not jobs:
        return
    got = {}
    with ProcessPoolExecutor(a.jobs, initializer=_init, initargs=(a.model,)) as ex:
        for i, (cid, mp3, dur) in enumerate(ex.map(record, jobs, chunksize=4)):
            got[cid] = (mp3, dur)
            if i % 200 == 0:
                print(i, flush=True)
    if any(c.startswith("p:") for c in got):
        buf = io.BytesIO()
        ix["p"] = {}
        for k in P:
            mp3, dur = got["p:" + k]
            ix["p"][k] = [buf.tell(), len(mp3), dur]
            buf.write(mp3)
        open(os.path.join(a.out, "phrases.bin"), "wb").write(buf.getvalue())
    for k, l in todo:
        pack = "names-" + (re.sub(r"[^a-z]", "", fold(l)) or "x")[0] + ".bin"
        path = os.path.join(a.out, pack)
        with open(path, "ab") as f:
            row = [pack[6]]
            for j in range(4):
                mp3, dur = got[f"n:{k}:{j}"]
                row += [f.tell(), len(mp3)]
                f.write(mp3)
        ix["n"][k] = row
    ix["v"] = ix.get("v", 0) + 1
    json.dump(ix, open(ixp, "w"), separators=(",", ":"))
    print("done:", len(ix["p"]), "phrases,", len(ix["n"]), "players")


if __name__ == "__main__":
    sys.exit(main())
