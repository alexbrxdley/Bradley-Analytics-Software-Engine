"""
source_examples.py -- the "Any kind of data you keep" chips on My Team > Upload Data. Hover one (tap on a phone) and a
little drawing shows what that kind of file looks like, with real, readable columns: an Excel sheet, a CSV, an app's
box score export, a photo of a paper scoresheet, a PDF... Drawn in HTML/CSS, no pictures to load.
"""
from __future__ import annotations

_ROWS = [("23", "Jordan Reyes", "24", "5-11", "2-5", "3-4", "6", "4", "15"),
         ("5", "Maya Thompson", "18", "3-7", "1-2", "0-0", "3", "2", "7"),
         ("11", "Ava Kim", "22", "4-9", "0-1", "4-6", "8", "1", "12"),
         ("3", "Noah Patel", "15", "2-4", "2-3", "1-2", "2", "5", "7")]
_H = ("#", "Player", "MIN", "FG", "3PT", "FT", "REB", "AST", "PTS")


def _table(cls, head=_H, rows=_ROWS, letters=False):
    h = "".join(f"<th>{c}</th>" for c in head)
    r = "".join("<tr>" + (f"<td class='n'>{i + 2}</td>" if letters else "") + "".join(f"<td>{c}</td>" for c in row) + "</tr>" for i, row in enumerate(rows))
    lt = ("<tr class='lt'><td class='n'></td>" + "".join(f"<td>{chr(65 + i)}</td>" for i in range(len(head))) + "</tr>") if letters else ""
    first = (f"<tr class='hd'><td class='n'>1</td>{''.join(f'<td>{c}</td>' for c in head)}</tr>") if letters else f"<tr class='hd'>{h}</tr>"
    return f"<table class='{cls}'>{lt}{first}{r}</table>"


def _film():
    # the Film Room's own demo: game film tracked into players, the ball, the play-by-play, the box score and the set
    return ("<div class='mk film'><video src='/assets/film/film-demo.mp4?v=4' poster='/assets/film/film-demo.jpg?v=4' autoplay muted loop playsinline "
            "preload='none'></video></div>")


def _excel():
    return ("<div class='mk xl'><div class='bar'><b>X</b> season_stats.xlsx</div><div class='rib'>Home &nbsp; Insert &nbsp; Data &nbsp; View</div>"
            "<div class='fx'><i>fx</i> =SUM(I2:I5)</div>" + _table("grid", letters=True) +
            "<div class='tabs'><span class='on'>vs Lincoln 1-12</span><span>@ Westview 1-19</span><span>Roster</span></div></div>")


def _csv():
    lines = ["Player,MIN,FGM,FGA,3PM,3PA,FTM,FTA,REB,AST,PTS"] + [
        f"{r[1]},{r[2]},{r[3].split('-')[0]},{r[3].split('-')[1]},{r[4].split('-')[0]},{r[4].split('-')[1]},{r[5].split('-')[0]},{r[5].split('-')[1]},{r[6]},{r[7]},{r[8]}"
        for r in _ROWS]
    return ("<div class='mk txt'><div class='bar'>game_box_score.csv</div><pre>" + "\n".join(
        f"<span class='ln'>{i + 1}</span>{l}" for i, l in enumerate(lines)) + "</pre></div>")


def _app(cls, title, sub):
    head = ("Player", "PTS", "REB", "AST", "STL", "FG", "3PT", "FT")
    rows = [(r[1], r[8], r[6], r[7], s, r[3], r[4], r[5]) for r, s in zip(_ROWS, ("2", "1", "0", "3"))]
    return (f"<div class='mk {cls}'><div class='top'><b>{title}</b><span>{sub}</span></div>"
            "<div class='score'><span>HOME <b>61</b></span><span class='f'>FINAL</span><span><b>54</b> LINCOLN</span></div>"
            + _table("app", head, rows) + "</div>")


def _maxpreps():
    head = ("#", "Athlete", "GP", "PPG", "RPG", "APG", "FG%", "3P%")
    rows = [("23", "Jordan Reyes", "14", "16.4", "5.9", "3.8", "48.2", "37.5"), ("5", "Maya Thompson", "14", "8.1", "2.9", "2.4", "41.0", "35.1"),
            ("11", "Ava Kim", "13", "11.7", "7.6", "1.2", "45.9", "0.0"), ("3", "Noah Patel", "14", "6.3", "2.2", "4.9", "39.4", "40.0")]
    return ("<div class='mk web'><div class='url'>maxpreps.com &rsaquo; team &rsaquo; stats</div><div class='top'><b>Season Stats</b>"
            "<span>Varsity Boys &middot; 2026-27</span></div>" + _table("app", head, rows) + "</div>")


def _hudl():
    head = ("Player", "PTS", "FGM-A", "3PM-A", "FTM-A", "OREB", "DREB", "AST", "TO")
    rows = [(r[1], r[8], r[3], r[4], r[5], "2", str(int(r[6]) - 2), r[7], "1") for r in _ROWS]
    return ("<div class='mk hudl'><div class='top'><b>Game Report</b><span>vs Lincoln &middot; Jan 12</span></div>"
            "<div class='vid'><span>&#9654;</span> Q1 7:42 &nbsp;&middot;&nbsp; Reyes 3PT make</div>" + _table("app", head, rows) + "</div>")


def _gsheets():
    return ("<div class='mk gs'><div class='bar'><b>&#9638;</b> Team Stats 2026-27 <small>Shared</small></div>"
            "<div class='rib'>File &nbsp; Edit &nbsp; View &nbsp; Insert &nbsp; Format &nbsp; Data</div>" + _table("grid", letters=True) + "</div>")


def _own():
    head = ("Date", "Opponent", "Player", "Points", "Boards", "Dimes", "Notes")
    rows = [("1/12", "Lincoln", "Jordan", "15", "6", "4", "hot from corner"), ("1/12", "Lincoln", "Maya", "7", "3", "2", "2 charges"),
            ("1/19", "Westview", "Jordan", "17", "5", "3", ""), ("1/19", "Westview", "Ava", "12", "8", "1", "foul trouble")]
    return "<div class='mk own'><div class='bar'>my stats sheet</div>" + _table("grid own", head, rows) + "</div>"


def _paper():
    head = ("No.", "Player", "1Q", "2Q", "3Q", "4Q", "FT", "PF", "TP")
    rows = [("23", "Reyes", "4", "5", "2", "4", "3/4", "II", "15"), ("5", "Thompson", "2", "0", "3", "2", "0/0", "I", "7"),
            ("11", "Kim", "5", "2", "3", "2", "4/6", "III", "12"), ("3", "Patel", "0", "3", "2", "2", "1/2", "", "7")]
    return ("<div class='mk paper'><div class='hand'>Home: Eagles &nbsp; vs &nbsp; Lincoln &nbsp;&nbsp; 1/12</div>" + _table("hw", head, rows)
            + "<div class='hand sm'>Final 61 - 54</div><div class='cam'>&#128247;</div></div>")


def _pdf():
    return ("<div class='mk pdf'><div class='bar'><b>PDF</b> box_score_jan12.pdf <small>1 / 2</small></div><div class='page'>"
            "<div class='ph'>OFFICIAL BOX SCORE</div><div class='ps'>Eagles 61, Lincoln 54 &middot; Jan 12</div>" + _table("app", rows=_ROWS) + "</div></div>")


def _iscore():
    head = ("Player", "MIN", "PTS", "FG", "3P", "FT", "REB", "A", "S")
    rows = [(r[1], r[2], r[8], r[3], r[4], r[5], r[6], r[7], s) for r, s in zip(_ROWS, ("2", "1", "0", "3"))]
    return ("<div class='mk isc'><div class='top'><b>Box Score</b><span>Final &middot; Eagles 61 - 54 Lincoln</span></div>"
            + _table("app", head, rows) + "<div class='foot'>Exported as CSV / PDF</div></div>")


EXAMPLES = [("Film/Video", _film), ("Excel", _excel), ("CSV", _csv), ("GameChanger", lambda: _app("gc", "Box Score", "Eagles vs Lincoln")),
            ("iScore", _iscore), ("MaxPreps", _maxpreps), ("Hudl", _hudl), ("Google Sheets", _gsheets),
            ("Your own spreadsheet", _own), ("Photos of paper scoresheets", _paper), ("PDF box scores", _pdf)]

CSS = """<style>
.se-wrap{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px;position:relative}
.se-chip{position:static!important}
.se-chip{font:700 11px/1 "Helvetica Neue",Helvetica,Arial,sans-serif;letter-spacing:.05em;padding:7px 11px;border-radius:999px;
  color:#F5D370;border:1px solid rgba(212,175,55,.4);background:rgba(212,175,55,.06);cursor:help;outline:none;user-select:none}
.se-chip:hover,.se-chip:focus{border-color:#F5D370;background:rgba(212,175,55,.14)}
.se-pop{display:none;position:absolute;z-index:60;top:calc(100% + 8px);left:0;width:340px;max-width:82vw;filter:drop-shadow(0 14px 28px rgba(0,0,0,.6));
  letter-spacing:0;cursor:default;pointer-events:none}
.se-chip:hover .se-pop,.se-chip:focus .se-pop{display:block}
.se-cap{font:600 11px/1.35 "Helvetica Neue",Helvetica,Arial,sans-serif;color:#C9C3B8;background:#0d0d0d;border:1px solid #3A362E;border-top:0;
  border-radius:0 0 10px 10px;padding:7px 10px;white-space:normal}
.mk{border-radius:10px 10px 0 0;overflow:hidden;font:11px/1.25 "Helvetica Neue",Helvetica,Arial,sans-serif;color:#1d1d1d;background:#fff;border:1px solid #3A362E;border-bottom:0}
.mk table{border-collapse:collapse;width:100%;font-size:10px}
.mk td,.mk th{padding:3px 4px;white-space:nowrap;text-align:left}
.mk .bar{padding:6px 8px;font-weight:700;font-size:11px}
.mk .rib{padding:4px 8px;font-size:10px;color:#555;border-bottom:1px solid #ddd}
.xl .bar{background:#1d6f42;color:#fff}.xl .bar b{background:#fff;color:#1d6f42;border-radius:3px;padding:0 4px;margin-right:6px}
.xl .rib{background:#f3f3f3}.xl .fx{font-size:10px;padding:3px 8px;border-bottom:1px solid #ddd;color:#333}.xl .fx i{color:#888;margin-right:8px}
.grid td{border:1px solid #e1e1e1}.grid .lt td,.grid td.n{background:#f2f2f2;color:#777;text-align:center;font-size:9px}
.grid .hd td{font-weight:700;background:#fafafa}
.xl .tabs{display:flex;gap:2px;background:#f3f3f3;padding:3px 4px;font-size:9.5px}.xl .tabs span{padding:3px 7px;color:#555}
.xl .tabs .on{background:#fff;color:#1d6f42;font-weight:700;border-bottom:2px solid #1d6f42}
.txt{background:#1e1e1e;color:#d4d4d4}.txt .bar{background:#2d2d2d;color:#ccc;font-weight:400}
.txt pre{margin:0;padding:8px;font:10.5px/1.55 Menlo,Consolas,monospace;white-space:pre;overflow:hidden}.txt .ln{color:#6e7681;display:inline-block;width:16px}
.top{display:flex;justify-content:space-between;align-items:baseline;padding:7px 9px;gap:8px}.top span{font-size:10px;opacity:.8}
.gc{background:#0f1e33;color:#e8eef7}.gc .top{background:#1b3a66}.gc .app th{color:#8fb3e8}.gc .app tr:nth-child(even) td{background:#132844}
.score{display:flex;justify-content:space-between;padding:6px 10px;font-size:11px;background:rgba(255,255,255,.06)}.score .f{font-size:9px;opacity:.7;letter-spacing:.1em}
.app th{font-size:9px;text-transform:uppercase;letter-spacing:.04em;padding-top:5px}.app td{border-top:1px solid rgba(127,127,127,.18)}
.isc{background:#fff}.isc .top{background:#2f6db5;color:#fff}.isc .app th{color:#2f6db5}.isc .foot{font-size:9px;color:#777;padding:4px 9px}
.web{background:#fff}.web .url{font-size:9.5px;color:#666;background:#eee;padding:4px 9px}.web .top{border-bottom:3px solid #c8102e}.web .app th{color:#c8102e}
.web .app tr:nth-child(even) td{background:#f7f7f7}
.hudl{background:#191919;color:#eee}.hudl .top{background:#ff6300;color:#111}.hudl .vid{background:#000;color:#ccc;font-size:10px;padding:10px 9px}
.hudl .vid span{color:#ff6300}.hudl .app th{color:#ff8a3d}
.gs .bar{background:#fff;color:#202124;border-bottom:1px solid #e0e0e0}.gs .bar b{color:#0f9d58;margin-right:6px}.gs .bar small{float:right;color:#1a73e8;font-weight:600}
.gs .grid .hd td{background:#e6f4ea}
.own .bar{background:#fff7d6;color:#7a5c00}.grid.own .hd td{background:#ffe9a8}.grid.own tr:nth-child(odd) td{background:#fffdf4}
.paper{background:#fbf7ea;color:#1b2a6b;position:relative;padding:4px 2px 6px;transform:rotate(-1.2deg);
  background-image:repeating-linear-gradient(#fbf7ea 0 17px,#c9d6ee 17px 18px)}
.paper .hand{font:600 12px/1.4 "Comic Sans MS","Bradley Hand","Segoe Print",cursive;padding:2px 8px}.paper .hand.sm{font-size:11px;text-align:right}
.hw td,.hw th{font-family:"Comic Sans MS","Bradley Hand","Segoe Print",cursive;border:1px solid #9aa6c8;font-size:10.5px;color:#1b2a6b}
.hw th{font-size:9px}.paper .cam{position:absolute;right:6px;top:2px;font-size:14px}
.pdf{background:#525659}.pdf .bar{background:#323639;color:#eee;font-weight:400}.pdf .bar b{background:#d93025;color:#fff;border-radius:3px;padding:0 4px;margin-right:6px;font-size:9px}
.pdf .bar small{float:right;color:#aaa}.pdf .page{background:#fff;margin:8px 14px 0;padding:8px 8px 10px}.pdf .ph{font:700 11px/1 Georgia,serif;text-align:center}
.pdf .ps{font-size:9px;text-align:center;color:#555;margin:3px 0 5px}.pdf .app th{border-bottom:1px solid #000}
.film{background:#000;padding:0;line-height:0}.film video{display:block;width:100%;height:auto;aspect-ratio:16/9}
</style>"""

_CAPS = {
    "Film/Video": "Game or practice film (a YouTube link or a video file): the Film Room tracks every player and the ball "
                  "and turns it into a box score, shot charts, heat maps and your plays. Open it from the Film Room.",
    "Excel": "Any workbook: every sheet is read. One sheet per game works - its name (\"vs Lincoln 1-12\") becomes the game.",
    "CSV": "A text export with commas, tabs or semicolons, from any app or scorebook program.",
    "GameChanger": "Export a game's or the season's box score from the app and upload the file as it is.",
    "iScore": "iScore's box score export (CSV or PDF).",
    "MaxPreps": "Season stats or a game's box score, copied into a sheet or saved as a file.",
    "Hudl": "Hudl's game reports and stat exports.",
    "Google Sheets": "File > Download > Excel or CSV, then upload it here.",
    "Your own spreadsheet": "Your own headers are fine (\"Boards\", \"Dimes\"...) - they're matched to the right stats for you.",
    "Photos of paper scoresheets": "A clear photo of the book: the numbers are read off the page for you.",
    "PDF box scores": "Official box scores and stat sheets saved as PDF.",
}


def chips_html():
    out = []
    for name, fn in EXAMPLES:
        out.append(f'<span class="se-chip" tabindex="0">{name}<span class="se-pop">{fn()}<div class="se-cap">{_CAPS[name]}</div></span></span>')
    return CSS + '<div class="tp-k">Any kind of data you keep</div><div class="se-wrap">' + "".join(out) + "</div>"
