"""docs/data/positions.json: the spots each player can play, best spot first ("SF/PF/PG" for LeBron James).

Used by the 82-0 Fantasy Draft (which spots he can be drafted into) and the Database's player pages (the header line).
Keyed by name (lowercase, no accents or Jr./III): either "SF/PF" for his whole career, or {"<first season>": "..."} when
it changed. Three layers, each overriding the one before:
  1. what was already in the file (NBA.com's G/F/C listing narrowed by height and box score, 1996-97 on),
  2. the order: his main spot first (ESPN's listing, else his box score: assists make a guard a PG, rebounds and blocks
     make a forward a PF), then the spots nearest it,
  3. CURATED below: positions checked by hand (and HAND, the ones Alex fills in himself: scripts/positions_by_hand.csv).
Run: python scripts/make_positions.py   (prints the players still worth a look by hand with --unsure)
"""
import collections
import csv
import glob
import json
import os
import re
import sys
import unicodedata

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "docs", "data", "positions.json")
ORDER = ["PG", "SG", "SF", "PF", "C"]


def nkey(n):
    n = unicodedata.normalize("NFKD", str(n or ""))
    n = "".join(c for c in n if not unicodedata.combining(c)).lower().replace("-", " ")
    n = re.sub(r"[^a-z ]", "", n).strip()
    n = re.sub(r"\s+(jr|sr|ii|iii|iv)$", "", n)
    return re.sub(r"\s+", " ", n)


# checked by hand: main spot first
CURATED = {
    # 1960s
    "Bill Russell": "C", "Wilt Chamberlain": "C", "Oscar Robertson": "PG/SG", "Jerry West": "SG/PG", "Elgin Baylor": "SF/PF",
    "Bob Pettit": "PF/C", "John Havlicek": "SF/SG", "Sam Jones": "SG/PG", "Hal Greer": "SG/PG", "Willis Reed": "C/PF",
    "Walt Bellamy": "C", "Nate Thurmond": "C/PF", "Jerry Lucas": "PF/C", "Lenny Wilkens": "PG", "Bob Cousy": "PG",
    "Dave DeBusschere": "PF/SF", "Bill Bradley": "SF/SG", "Gail Goodrich": "SG/PG", "Wes Unseld": "C/PF", "Elvin Hayes": "PF/C",
    "Billy Cunningham": "SF/PF", "Dave Bing": "PG/SG", "Earl Monroe": "SG/PG", "Walt Frazier": "PG/SG", "Zelmo Beaty": "C",
    # 1970s
    "Kareem Abdul-Jabbar": "C", "Julius Erving": "SF/PF", "Pete Maravich": "SG/PG", "Rick Barry": "SF/SG", "George Gervin": "SG/SF",
    "Bob McAdoo": "C/PF", "Dave Cowens": "C/PF", "Bob Lanier": "C", "Moses Malone": "C/PF", "Bill Walton": "C", "Artis Gilmore": "C",
    "Nate Archibald": "PG", "Tiny Archibald": "PG", "Dan Issel": "C/PF", "Paul Westphal": "SG/PG", "Gus Williams": "PG/SG",
    "Dennis Johnson": "SG/PG", "Jo Jo White": "PG/SG", "Calvin Murphy": "PG/SG", "Walter Davis": "SG/SF", "Bob Dandridge": "SF/PF",
    "Spencer Haywood": "PF/C", "Marques Johnson": "SF/PF", "David Thompson": "SG/SF", "World B. Free": "SG/PG", "Lloyd Free": "SG/PG",
    "Jamaal Wilkes": "SF/PF", "Phil Chenier": "SG/PG", "Norm Van Lier": "PG", "Jack Sikma": "C/PF",
    # 1980s
    "Magic Johnson": "PG/SF/PF", "Larry Bird": "SF/PF", "Michael Jordan": "SG/SF", "Isiah Thomas": "PG", "Kevin McHale": "PF/C",
    "Robert Parish": "C", "James Worthy": "SF/PF", "Dominique Wilkins": "SF/PF", "Karl Malone": "PF", "John Stockton": "PG",
    "Hakeem Olajuwon": "C", "Patrick Ewing": "C", "Charles Barkley": "PF/SF", "Clyde Drexler": "SG/SF", "Alex English": "SF",
    "Bernard King": "SF/PF", "Joe Dumars": "SG/PG", "Kevin Johnson": "PG", "Mark Price": "PG", "Mark Aguirre": "SF/PF",
    "Kiki Vandeweghe": "SF", "Tom Chambers": "PF/SF", "Rolando Blackman": "SG", "Ralph Sampson": "C/PF", "Chris Mullin": "SF/SG",
    "Reggie Miller": "SG", "Scottie Pippen": "SF/SG/PF", "Bill Laimbeer": "C/PF", "Byron Scott": "SG", "Maurice Cheeks": "PG",
    "Andrew Toney": "SG", "Tim Hardaway": "PG", "David Robinson": "C", "Brad Daugherty": "C", "Terry Cummings": "PF/SF",
    "Kevin Willis": "PF/C", "Sidney Moncrief": "SG/PG", "Michael Cooper": "SG/SF", "Xavier McDaniel": "SF/PF", "Dale Ellis": "SG/SF",
    # 1990s
    "Shaquille O'Neal": "C", "Gary Payton": "PG", "Anfernee Hardaway": "PG/SG/SF", "Penny Hardaway": "PG/SG/SF", "Grant Hill": "SF/PG",
    "Chris Webber": "PF/C", "Alonzo Mourning": "C", "Shawn Kemp": "PF", "Glen Rice": "SF/SG", "Mitch Richmond": "SG",
    "Latrell Sprewell": "SG/SF", "Jason Kidd": "PG", "Allen Iverson": "PG/SG", "Kevin Garnett": "PF/C/SF", "Tim Duncan": "PF/C",
    "Dikembe Mutombo": "C", "Vin Baker": "PF", "Larry Johnson": "PF/SF", "Derrick Coleman": "PF", "Horace Grant": "PF",
    "Toni Kukoc": "SF/PF/PG", "Dennis Rodman": "PF/SF/C", "Detlef Schrempf": "SF/PF", "Mark Jackson": "PG", "Rod Strickland": "PG",
    "Nick Van Exel": "PG", "Kenny Anderson": "PG", "Steve Smith": "SG/SF", "Eddie Jones": "SG/SF", "Jamal Mashburn": "SF/PF",
    "Juwan Howard": "PF/C", "Rasheed Wallace": "PF/C", "Antoine Walker": "PF/SF", "Stephon Marbury": "PG", "Ray Allen": "SG",
    "Kobe Bryant": "SG/SF", "Vince Carter": "SG/SF", "Paul Pierce": "SF/SG/PF", "Sam Cassell": "PG", "Tim Thomas": "PF/SF",
    # 2000s
    "Dirk Nowitzki": "PF/C", "Steve Nash": "PG", "Tracy McGrady": "SF/SG", "Pau Gasol": "PF/C", "Amar'e Stoudemire": "PF/C",
    "Yao Ming": "C", "Dwyane Wade": "SG/PG", "Chris Paul": "PG", "Dwight Howard": "C", "Carmelo Anthony": "SF/PF", "Chris Bosh": "PF/C",
    "Tony Parker": "PG", "Manu Ginobili": "SG/SF", "Ben Wallace": "C/PF", "Jermaine O'Neal": "PF/C", "Elton Brand": "PF",
    "Shawn Marion": "SF/PF", "Peja Stojakovic": "SF", "Baron Davis": "PG", "Gilbert Arenas": "PG/SG", "Deron Williams": "PG",
    "Brandon Roy": "SG", "Joe Johnson": "SG/SF", "Rashard Lewis": "SF/PF", "Andrei Kirilenko": "SF/PF", "Lamar Odom": "PF/SF",
    "Ron Artest": "SF", "Metta World Peace": "SF", "Richard Hamilton": "SG", "Chauncey Billups": "PG", "Michael Redd": "SG",
    "Kevin Martin": "SG", "Rajon Rondo": "PG", "Derrick Rose": "PG", "Russell Westbrook": "PG", "Kevin Durant": "SF/PF",
    "Al Horford": "C/PF", "Josh Smith": "PF/SF", "LeBron James": "SF/PF/PG", "Tayshaun Prince": "SF", "Ben Gordon": "SG",
    # 2010s
    "Stephen Curry": "PG", "Klay Thompson": "SG/SF", "Draymond Green": "PF/C", "Kawhi Leonard": "SF/PF", "Paul George": "SF/SG",
    "James Harden": "SG/PG", "Kyrie Irving": "PG/SG", "Damian Lillard": "PG", "Anthony Davis": "PF/C", "Giannis Antetokounmpo": "PF/C/SF",
    "Joel Embiid": "C", "Karl-Anthony Towns": "C/PF", "Jimmy Butler": "SF/SG/PF", "Kemba Walker": "PG", "Kyle Lowry": "PG",
    "DeMar DeRozan": "SG/SF", "Blake Griffin": "PF", "DeMarcus Cousins": "C", "Kevin Love": "PF/C", "LaMarcus Aldridge": "PF/C",
    "Bradley Beal": "SG", "John Wall": "PG", "Ben Simmons": "PG/PF", "Nikola Jokic": "C", "Rudy Gobert": "C", "Devin Booker": "SG",
    "Donovan Mitchell": "SG/PG", "Kristaps Porzingis": "PF/C", "Andre Drummond": "C", "Gordon Hayward": "SF/SG", "Khris Middleton": "SF/SG",
    # 2020s
    "Luka Doncic": "PG/SG", "Jayson Tatum": "SF/PF", "Jaylen Brown": "SG/SF", "Shai Gilgeous-Alexander": "PG/SG", "Ja Morant": "PG",
    "Zion Williamson": "PF", "Trae Young": "PG", "Anthony Edwards": "SG", "Victor Wembanyama": "C/PF", "Bam Adebayo": "C/PF",
    "Jalen Brunson": "PG", "Tyrese Haliburton": "PG", "De'Aaron Fox": "PG", "Paolo Banchero": "PF/SF", "Scottie Barnes": "SF/PF/PG",
    "Cade Cunningham": "PG", "Evan Mobley": "PF/C", "Chet Holmgren": "C/PF", "Jamal Murray": "PG", "Domantas Sabonis": "C/PF",
    "Pascal Siakam": "PF/SF", "Jrue Holiday": "PG/SG", "Mikal Bridges": "SF/SG", "Lauri Markkanen": "PF/SF", "Jalen Williams": "SF/SG",
    "Franz Wagner": "SF/PF", "Alperen Sengun": "C", "LaMelo Ball": "PG", "Tyrese Maxey": "PG/SG",
}

HAND_CSV = os.path.join(REPO, "scripts", "positions_by_hand.csv")
# every player, with the position the site shows: fill in "Your position" (e.g. SG/SF) to change one (data/player_positions.csv)
ALL_CSV = os.path.join(REPO, "data", "player_positions.csv")
SPOT = re.compile(r"(PG|SG|SF|PF|C)(/(PG|SG|SF|PF|C))*")


def read_all_csv():
    """data/player_positions.csv's rows -- saved by Excel as "CSV UTF-8" or as plain "CSV" (Windows' own encoding)."""
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            with open(ALL_CSV, newline="", encoding=enc) as f:
                return list(csv.DictReader(f))
        except UnicodeDecodeError:
            continue
    return []


def hand():
    """Alex's own answers (scripts/positions_by_hand.csv: Player, ..., Your positions; and data/player_positions.csv:
    Player, Seasons, Site position, Your position): they win over everything, the second file over the first."""
    out = {}
    if os.path.exists(HAND_CSV):
        with open(HAND_CSV, newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                # (until he fills a player in, the guess next to it is used)
                v = (row.get("Your positions") or row.get("My guess") or "").strip().upper().replace(" ", "")
                if row.get("Player") and re.fullmatch(r"(PG|SG|SF|PF|C)(/(PG|SG|SF|PF|C))*", v or "-"):
                    out[nkey(row["Player"])] = v
    if os.path.exists(ALL_CSV):
        for row in read_all_csv():
                v = (row.get("Your position") or "").strip().upper().replace(" ", "").replace(",", "/").replace("-", "/")
                if row.get("Player") and SPOT.fullmatch(v or "-"):
                    out[nkey(row["Player"])] = v
    return out


def season_stats():
    """name -> (ESPN listing counted by games, career per-game assists, rebounds, blocks), 1996-97 on."""
    pos, tot = collections.defaultdict(collections.Counter), collections.defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])
    for f in sorted(glob.glob(os.path.join(REPO, "docs", "data", "seasons", "*.json"))):
        d = json.load(open(f))
        F = d["fields"]
        for r in d["players"]:
            x = dict(zip(F, r))
            gp = x.get("gp") or 0
            k = nkey(x["name"])
            pos[k][str(x.get("pos") or "")] += gp or 1
            t = tot[k]
            t[0] += gp; t[1] += (x.get("ast") or 0) * gp; t[2] += (x.get("reb") or 0) * gp; t[3] += (x.get("blk") or 0) * gp; t[4] += (x.get("pts") or 0) * gp
    return pos, tot


def order(spots, listed, ast, reb, blk, pts):
    """Main spot first, then the ones nearest it."""
    spots = [s for s in ORDER if s in spots]
    if not spots:
        return spots
    main = listed if listed in spots else None
    if not main:
        if "C" in spots and len(spots) == 1:
            main = "C"
        elif set(spots) <= {"PG", "SG"}:
            main = "PG" if ast >= 5 or (pts and ast >= 0.32 * pts) else "SG"
        elif set(spots) <= {"SF", "PF"}:
            main = "PF" if (reb >= 7 and ast < 4) or blk >= 1.1 else "SF"
        elif set(spots) <= {"PF", "C"}:
            main = "C" if blk >= 1.4 or reb >= 9.5 else "PF"
        elif set(spots) <= {"SG", "SF"}:
            main = "SF" if reb >= 5 else "SG"
        else:
            main = spots[len(spots) // 2]
    i = ORDER.index(main)
    return [main] + sorted([s for s in spots if s != main], key=lambda s: (abs(ORDER.index(s) - i), ORDER.index(s)))


def main():
    old = json.load(open(OUT)) if os.path.exists(OUT) else {}
    pos, tot = season_stats()
    out = {}
    for k, v in old.items():
        p = pos.get(k, collections.Counter())
        listed = next((x for x, _ in p.most_common() if x in ORDER), None)
        t = tot.get(k)
        g = t[0] if t and t[0] else 1
        ast, reb, blk, pts = (t[1] / g, t[2] / g, t[3] / g, t[4] / g) if t else (0, 0, 0, 0)
        if isinstance(v, str):
            out[k] = "/".join(order(v.split("/"), listed, ast, reb, blk, pts))
        else:
            out[k] = {yr: "/".join(order(s.split("/"), listed, ast, reb, blk, pts)) for yr, s in v.items()}
    for name, v in CURATED.items():
        out[nkey(name)] = v
    out.update(hand())
    with open(OUT, "w") as f:
        json.dump(dict(sorted(out.items())), f, separators=(",", ":"))
    print(f"{len(out)} players -> {OUT}")
    if "--csv" in sys.argv:
        write_csv(out)


def write_csv(out):
    """data/player_positions.csv: every player the site knows (his name, his seasons, the position the site shows) with
    an empty "Your position" column -- kept as it is for anyone already filled in. Run: python scripts/make_positions.py --csv"""
    names, span = {}, {}
    for f in sorted(glob.glob(os.path.join(REPO, "docs", "data", "seasons", "*.json"))):
        d = json.load(open(f))
        yr = int(os.path.basename(f)[:4])
        F = d["fields"]
        for r in d["players"]:
            x = dict(zip(F, r))
            k = nkey(x["name"])
            names.setdefault(k, x["name"])
            a, b = span.get(k, (yr, yr))
            span[k] = (min(a, yr), max(b, yr))
    for n in CURATED:
        names.setdefault(nkey(n), n)
    mine = {}
    if os.path.exists(ALL_CSV):
        for row in read_all_csv():
                if row.get("Player"):
                    k = nkey(row["Player"])
                    names.setdefault(k, row["Player"])
                    if (row.get("Your position") or "").strip():
                        mine[k] = row["Your position"].strip()
                    if row.get("Seasons") and k not in span:
                        span[k] = row["Seasons"]
    def label(v):
        if isinstance(v, dict):
            return "; ".join(f"{yr} on: {p}" for yr, p in sorted(v.items()))
        return v or ""
    def nice(k):
        return " ".join(w.capitalize() for w in k.split())
    rows = []
    for k in set(out) | set(names) | set(mine):
        sp = span.get(k)
        sn = lambda y: f"{y - 1}-{str(y)[2:]}"
        seasons = sp if isinstance(sp, str) else (sn(sp[0]) if sp and sp[0] == sp[1] else f"{sn(sp[0])} to {sn(sp[1])}" if sp else "")
        rows.append([names.get(k) or nice(k), seasons, label(out.get(k)), mine.get(k, "")])
    rows.sort(key=lambda r: (r[0].split()[-1].lower() if r[0].split() else "", r[0].lower()))
    with open(ALL_CSV, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["Player", "Seasons", "Site position", "Your position"])
        w.writerows(rows)
    print(f"{len(rows)} players -> {ALL_CSV}")


if __name__ == "__main__":
    main()
