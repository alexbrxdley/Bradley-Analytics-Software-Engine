"""The Games page's covers: one scene a game, drawn here and saved as docs/assets/covers/<name>.webp (1200 x 675).
   python3 tools/covers/covers.py            (needs playwright and pillow)"""
import math, os, random, io, sys
from playwright.sync_api import sync_playwright
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."); OUT = os.path.join(ROOT, "docs/assets/covers"); W, H = 1200, 675
GOLD = '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6cf"/><stop offset=".28" stop-color="#f7d774"/><stop offset=".5" stop-color="#c9982c"/><stop offset=".54" stop-color="#8a6212"/><stop offset=".7" stop-color="#e9c25a"/><stop offset="1" stop-color="#fff0b8"/></linearGradient>'
BASE = GOLD + '''<filter id="soft"><feGaussianBlur stdDeviation="18"/></filter><filter id="b6"><feGaussianBlur stdDeviation="6"/></filter><filter id="b3"><feGaussianBlur stdDeviation="2.6"/></filter><filter id="haze"><feGaussianBlur stdDeviation="46"/></filter>
<radialGradient id="ball" cx=".34" cy=".28" r=".85"><stop offset="0" stop-color="#ffc07a"/><stop offset=".35" stop-color="#e57a25"/><stop offset=".75" stop-color="#9a3f0c"/><stop offset="1" stop-color="#3a1403"/></radialGradient>
<filter id="grain" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .5 -.16"/></filter>
<radialGradient id="vig" cx=".5" cy=".46" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>'''
def page(defs, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}"><defs>{BASE}{defs}</defs>{body}<rect width="{W}" height="{H}" filter="url(#grain)" opacity=".22"/><rect width="{W}" height="{H}" fill="url(#vig)"/></svg>'
def metal(t, x, y, size, depth=10, fill="url(#gold)", side=("#5b3f0b", "#2a1c04"), ls=0, font="Montserrat", anchor="middle", skew=0):
    a = f'font-family="{font}" font-weight="800" font-size="{size}" text-anchor="{anchor}" letter-spacing="{ls}"'; s = f'<g transform="translate({x} {y}) skewX({skew})">'
    s += f'<text {a} y="{depth+10}" fill="#000" opacity=".75" filter="url(#b6)">{t}</text>'
    for i in range(depth, 0, -1): s += f'<text {a} y="{i}" fill="{side[0] if i < depth*.5 else side[1]}">{t}</text>'
    return s + f'<text {a} y="-2" fill="#fffbe6">{t}</text><text {a} fill="{fill}">{t}</text></g>'
def ball(x, y, r, rot=-18):
    k = max(1.6, r * .03); return f'<g transform="translate({x} {y}) rotate({rot})"><circle r="{r}" fill="url(#ball)"/><g fill="none" stroke="#1a0802" stroke-width="{k}" opacity=".85"><path d="M{-r} 0H{r}M0 {-r}V{r}"/><path d="M{-r*.72} {-r*.69}Q{-r*.18} 0 {-r*.72} {r*.69}M{r*.72} {-r*.69}Q{r*.18} 0 {r*.72} {r*.69}"/></g><ellipse cx="{-r*.34}" cy="{-r*.44}" rx="{r*.3}" ry="{r*.17}" fill="#fff" opacity=".28" filter="url(#b6)"/></g>'
def bust(x, y, k, fill, extra=""): return f'<g transform="translate({x} {y}) scale({k})"><path fill="{fill}" d="M0-150c30 0 50 23 50 57 0 15-4 29-10 40-5 9-9 14-10 20v17c20 11 62 18 88 34 27 17 36 48 40 82l4 60H-162l4-60c4-34 13-65 40-82 26-16 68-23 88-34v-17c-1-6-5-11-10-20-6-11-10-25-10-40 0-34 20-57 50-57z"/>{extra}</g>'
def rays(x, y, n, col, op, r=1500, seed=2):
    R = random.Random(seed); s = ""
    for i in range(n): a = i / n * math.tau; w = .05 + R.random() * .05; s += f'<path d="M{x} {y}L{x+r*math.cos(a-w):.0f} {y+r*math.sin(a-w):.0f}L{x+r*math.cos(a+w):.0f} {y+r*math.sin(a+w):.0f}Z" fill="{col}" opacity="{op*(.5+R.random()*.5):.3f}"/>'
    return s
def dust(n, col, seed, y0=0, y1=H, rmax=3.2):
    R = random.Random(seed); return "".join(f'<circle cx="{R.random()*W:.0f}" cy="{y0+R.random()*(y1-y0):.0f}" r="{.6+R.random()*rmax:.1f}" fill="{col}" opacity="{.15+R.random()*.75:.2f}"/>' for _ in range(n))
def persp(px, py, near=640, far=235, wn=760, wf=300, cx=W/2):       # a floor point (-1..1, 0 near .. 1 far) on the picture
    t = py / (py + (1 - py) * (wf / wn)) if py else 0; y = near + (far - near) * t; w = wn + (wf - wn) * t; return cx + px * w, y
def line(pts, **k): p = [persp(a, b, **k) for a, b in pts]; return "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in p)
def halfcourt(**k):
    d = line([(-1, 0), (-1, 1), (1, 1), (1, 0), (-1, 0)], **k) + line([(-.32, 1), (-.32, .6), (.32, .6), (.32, 1)], **k)
    d += line([(.24 * math.cos(a / 24 * math.tau), .6 + .125 * math.sin(a / 24 * math.tau)) for a in range(25)], **k)
    d += line([(-.88, 1), (-.88, .72)] + [(-.88 + 1.76 * i / 30, .72 - .36 * math.sin(math.pi * i / 30)) for i in range(31)] + [(.88, .72), (.88, 1)], **k)
    return d + line([(.24 * math.cos(math.pi + a / 20 * math.pi), .0 - .125 * math.sin(math.pi + a / 20 * math.pi)) for a in range(21)], **k)

def fantasy():
    d = '<radialGradient id="bg" cx=".5" cy=".36" r=".8"><stop offset="0" stop-color="#5a2fb0"/><stop offset=".45" stop-color="#241052"/><stop offset="1" stop-color="#07030f"/></radialGradient><linearGradient id="card" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2c2147"/><stop offset=".5" stop-color="#130c24"/><stop offset="1" stop-color="#241a3d"/></linearGradient><linearGradient id="foil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c2"/><stop offset=".3" stop-color="#d9a93c"/><stop offset=".55" stop-color="#fbe7a1"/><stop offset=".8" stop-color="#b17a14"/><stop offset="1" stop-color="#ffeeb0"/></linearGradient>'
    b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/>' + rays(600, 300, 22, "#b98cff", .16) + dust(70, "#ffe9a8", 5)
    for i, (x, r, y, c, pos, yr) in enumerate([(300, -20, 500, "#37c2ff", "PG", "1987"), (900, 20, 500, "#ff5b6e", "PF", "2013"), (445, -10, 462, "#45d98a", "SG", "1996"), (755, 10, 462, "#ffa53d", "SF", "2004"), (600, 0, 444, None, "C", "1972")]):
        edge = "url(#foil)" if c is None else c; fill = "#241604" if c is None else "url(#card)"; t = "url(#foil)" if c is None else c
        b += f'<g transform="translate({x} {y}) rotate({r})"><rect x="-96" y="-136" width="192" height="276" rx="16" fill="#000" opacity=".6" filter="url(#soft)"/><rect x="-96" y="-140" width="192" height="280" rx="16" fill="{fill}" stroke="{edge}" stroke-width="5"/><rect x="-84" y="-128" width="168" height="256" rx="9" fill="none" stroke="{edge}" stroke-opacity=".4" stroke-width="1.6"/><text x="-72" y="-88" font-family="Montserrat" font-weight="800" font-size="34" fill="{t}">{pos}</text><clipPath id="k{i}"><rect x="-84" y="-76" width="168" height="160"/></clipPath><g clip-path="url(#k{i})">{bust(0, 54, .74, t, "")}</g><rect x="-84" y="84" width="168" height="44" fill="#000" opacity=".55"/><text y="117" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="29" letter-spacing="3" fill="#fff">{yr}</text></g>'
    return page(d, b + '<ellipse cx="600" cy="196" rx="420" ry="90" fill="#1a0838" opacity=".55" filter="url(#haze)"/>' + metal("82\u20130", 600, 264, 250, 18, ls=-6))
def guess():
    d = '<radialGradient id="bg" cx=".5" cy=".3" r=".85"><stop offset="0" stop-color="#1c8f8a"/><stop offset=".4" stop-color="#0b3f47"/><stop offset="1" stop-color="#020a0d"/></radialGradient><linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eafffb" stop-opacity=".85"/><stop offset="1" stop-color="#8ff" stop-opacity="0"/></linearGradient><linearGradient id="sil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#04161a"/><stop offset="1" stop-color="#010607"/></linearGradient>'
    b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/><path d="M520-20H680L960 700H240Z" fill="url(#beam)" opacity=".5" filter="url(#soft)"/><path d="M570-20H630L790 700H410Z" fill="url(#beam)" opacity=".55" filter="url(#soft)"/>' + dust(90, "#d8fff8", 8)
    b += f'<g filter="url(#b6)" opacity=".95">{bust(600, 268, 1.66, "#9ffcf0")}</g>' + bust(600, 274, 1.62, "url(#sil)") + metal("?", 600, 470, 200, 12)
    for i, (c, t) in enumerate([("#2fb36b", "TEAM"), ("#e0b43c", "YEAR"), ("#26333a", "WEST"), ("#2fb36b", "GUARD"), ("#e0b43c", "No. 7")]):
        x = 180 + i * 210; b += f'<g transform="translate({x} 590)"><rect x="-92" y="-32" width="184" height="72" rx="13" fill="#000" opacity=".5" filter="url(#b6)"/><rect x="-92" y="-36" width="184" height="72" rx="13" fill="{c}"/><rect x="-92" y="-36" width="184" height="30" rx="13" fill="#fff" opacity=".14"/><text y="11" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="27" letter-spacing="1.5" fill="{"#1c1503" if c == "#e0b43c" else "#fff"}">{t}</text></g>'
    return page(d, b)
def krillion():
    d = '<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2fb4e6"/><stop offset=".25" stop-color="#0d5aa6"/><stop offset=".62" stop-color="#062a5e"/><stop offset="1" stop-color="#010714"/></linearGradient><radialGradient id="glow"><stop offset="0" stop-color="#fff2b0" stop-opacity=".95"/><stop offset=".35" stop-color="#f5c04a" stop-opacity=".45"/><stop offset="1" stop-color="#f5c04a" stop-opacity="0"/></radialGradient>'
    b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/>'; R = random.Random(3)
    for i in range(9): x = 60 + i * 135; b += f'<path d="M{x} -20h{40+R.random()*60:.0f}l{-120+R.random()*80:.0f} 620h-90z" fill="#d7f6ff" opacity="{.06+R.random()*.1:.2f}" filter="url(#soft)"/>'
    for i in range(60): x, y, r = R.random() * W, R.random() * H, 2 + R.random() ** 3 * 17; b += f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r:.1f}" fill="#bfefff" fill-opacity=".08" stroke="#d9f7ff" stroke-opacity=".5" stroke-width="1.3"/><circle cx="{x-r*.35:.0f}" cy="{y-r*.35:.0f}" r="{r*.2:.1f}" fill="#fff" opacity=".8"/>'
    b += "".join(f'<g opacity=".75"><path d="M44 {60+i*28}h{34 if i%5==0 else 17}" stroke="#d9f7ff" stroke-width="{3 if i%5==0 else 1.6}"/></g>' for i in range(21)) + '<path d="M44 60V620" stroke="#d9f7ff" stroke-width="2" opacity=".6"/><path d="M92 438l26-13v26z" fill="#f7d774"/>'
    b += '<path d="M0 675V600Q120 560 240 612T520 622T800 604T1010 626T1200 580V675Z" fill="#01040b"/><path d="M0 675V640Q200 606 420 650T860 642T1200 636V675Z" fill="#000"/>'
    for x in (180, 236, 960, 1030, 1090): b += f'<path d="M{x} 640q-18-50 4-96t-4-88" fill="none" stroke="#03233f" stroke-width="9" stroke-linecap="round"/>'
    b += '<circle cx="600" cy="452" r="290" fill="url(#glow)"/>' + "".join(f'<circle cx="{600+math.sin(i*1.7)*16:.0f}" cy="{326-i*24}" r="{9-i*.7:.1f}" fill="none" stroke="#e7fbff" stroke-width="2" opacity="{.85-i*.07:.2f}"/>' for i in range(3)) + ball(600, 470, 96, 24)
    return page(d, b + metal("GO DEEP", 600, 232, 148, 13, ls=2))
def play():
    d = '<radialGradient id="bg" cx=".5" cy=".45" r=".85"><stop offset="0" stop-color="#1f6b49"/><stop offset=".55" stop-color="#0f3d2a"/><stop offset="1" stop-color="#04140d"/></radialGradient><filter id="chalk"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4.5"/></filter><linearGradient id="rt" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff8a2b"/><stop offset="1" stop-color="#ffe08a"/></linearGradient><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto"><path d="M0 0L10 5L0 10L3 5Z" fill="#ffe08a"/></marker><marker id="aw" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4.4" markerHeight="4.4" orient="auto"><path d="M0 0L10 5L0 10L3 5Z" fill="#f4f1ea"/></marker>'
    K = dict(near=655, far=120, wn=640, wf=330); b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/>'; R = random.Random(11)
    for i in range(26): b += f'<path d="M{R.random()*W:.0f} {R.random()*H:.0f}q{R.random()*240-120:.0f} {R.random()*60-30:.0f} {R.random()*420-210:.0f} {R.random()*90-45:.0f}" stroke="#eafff3" stroke-width="{20+R.random()*46:.0f}" opacity=".022" fill="none" stroke-linecap="round"/>'
    b += f'<path d="{halfcourt(**K)}" fill="none" stroke="#f4f1ea" stroke-width="5" opacity=".9" filter="url(#chalk)" stroke-linejoin="round"/>'
    P = lambda a, c: persp(a, c, **K)
    hx, hy = P(0, .93); b += f'<g filter="url(#chalk)"><ellipse cx="{hx:.0f}" cy="{hy:.0f}" rx="34" ry="13" fill="none" stroke="#ff8a2b" stroke-width="7"/></g>'
    def path(a, c1, c2, e, **k): q = [P(*z) for z in (a, c1, c2, e)]; return f'M{q[0][0]:.0f} {q[0][1]:.0f}C{q[1][0]:.0f} {q[1][1]:.0f} {q[2][0]:.0f} {q[2][1]:.0f} {q[3][0]:.0f} {q[3][1]:.0f}'
    main = path((-.05, .2), (-.75, .3), (-.5, .75), (-.1, .86)); b += f'<path d="{main}" fill="none" stroke="#ff7a18" stroke-width="30" opacity=".5" filter="url(#soft)"/><path d="{main}" fill="none" stroke="url(#rt)" stroke-width="12" stroke-linecap="round" marker-end="url(#ar)"/>'
    b += f'<g fill="none" stroke="#f4f1ea" stroke-width="7" stroke-linecap="round" filter="url(#chalk)"><path d="{path((.72,.42),(.6,.62),(.35,.7),(.2,.66))}" marker-end="url(#aw)"/><path d="{path((-.05,.24),(.2,.34),(.45,.4),(.62,.42))}" stroke-dasharray="4 20"/><path d="{path((-.82,.5),(-.7,.3),(-.45,.18),(-.3,.16))}" marker-end="url(#aw)"/></g>'
    for a, c, t in ((-.05, .17, "1"), (.74, .4, "2"), (-.84, .52, "3"), (.3, .72, "4"), (-.34, .6, "5")): x, y = P(a, c); b += f'<g transform="translate({x:.0f} {y:.0f})"><circle r="35" fill="#0c2e20" stroke="{"#ffc14d" if t=="1" else "#f4f1ea"}" stroke-width="7" filter="url(#chalk)"/><text y="14" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="40" fill="{"#ffc14d" if t=="1" else "#f4f1ea"}">{t}</text></g>'
    for a, c in ((.1, .33), (.55, .53), (-.56, .47), (.1, .74), (-.08, .55)): x, y = P(a, c); b += f'<path transform="translate({x:.0f} {y:.0f})" d="M-20-20L20 20M20-20L-20 20" stroke="#ff6a5c" stroke-width="10" stroke-linecap="round" filter="url(#chalk)"/>'
    return page(d, b)
def props():
    d = '<linearGradient id="up" x1="0" y1="1" x2=".4" y2="0"><stop offset="0" stop-color="#02170c"/><stop offset="1" stop-color="#13a45a"/></linearGradient><linearGradient id="dn" x1="1" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#1b0306"/><stop offset="1" stop-color="#c4202f"/></linearGradient><linearGradient id="gr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eafff0"/><stop offset=".5" stop-color="#4be08c"/><stop offset="1" stop-color="#0e7d40"/></linearGradient><linearGradient id="rd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe5e2"/><stop offset=".5" stop-color="#ff5d5f"/><stop offset="1" stop-color="#8f0f1c"/></linearGradient><radialGradient id="coin" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#fff8d8"/><stop offset=".35" stop-color="#f3cd62"/><stop offset=".75" stop-color="#b27d17"/><stop offset="1" stop-color="#5a3a05"/></radialGradient>'
    b = f'<rect width="{W}" height="{H}" fill="url(#up)"/><path d="M760 0H{W}V{H}H440Z" fill="url(#dn)"/>'
    for i in range(7): b += f'<path d="M{-60+i*110} 720l150-150 150 150v60l-150-150-150 150z" fill="#7dffb4" opacity="{.05+.012*i:.3f}"/><path d="M{560+i*110} -40l150 150 150-150v-60l-150 150-150-150z" fill="#ff9a9a" opacity="{.11-.012*i:.3f}"/>'
    b += '<path d="M752-10H768L448 690H432Z" fill="url(#gold)"/><path d="M752-10H768L448 690H432Z" fill="#ffe9a0" opacity=".7" filter="url(#soft)"/>'
    b += '<g transform="translate(262 196)"><path d="M0-130L104 4H46V108H-46V4H-104Z" fill="#000" opacity=".5" transform="translate(0 16)" filter="url(#b6)"/><path d="M0-130L104 4H46V108H-46V4H-104Z" fill="url(#gr)" stroke="#f2fff6" stroke-opacity=".7" stroke-width="2"/></g><g transform="translate(938 470)"><path d="M0 130L104-4H46V-108H-46V-4H-104Z" fill="#000" opacity=".5" transform="translate(0 16)" filter="url(#b6)"/><path d="M0 130L104-4H46V-108H-46V-4H-104Z" fill="url(#rd)" stroke="#fff0ef" stroke-opacity=".7" stroke-width="2"/></g>'
    b += metal("OVER", 232, 464, 128, 11, "url(#gr)", ("#0a5a30", "#02200f"), 2) + metal("UNDER", 958, 300, 108, 11, "url(#rd)", ("#6f0c16", "#260307"), 0)
    b += '<g transform="translate(600 342)"><ellipse cy="132" rx="140" ry="26" fill="#000" opacity=".6" filter="url(#soft)"/>' + "".join(f'<circle cx="{i*.8}" cy="{i*1.1}" r="124" fill="#6b4609"/>' for i in range(14, 0, -2)) + '<circle r="124" fill="url(#coin)"/><circle r="103" fill="none" stroke="#7c5410" stroke-width="5"/><circle r="103" fill="none" stroke="#fff3bd" stroke-width="1.6" transform="translate(-1.5 -2)"/>' + "".join(f'<path d="M0-122V-112" stroke="#7c5410" stroke-width="3" transform="rotate({a})"/>' for a in range(0, 360, 9)) + '<text y="28" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="76" fill="#6b4609">PTS</text><text y="25" x="-1.5" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="76" fill="#fff3bd" opacity=".85">PTS</text><text y="26" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="76" fill="#9a6c14">PTS</text></g>'
    return page(d, b)
def quiz():
    d = '<radialGradient id="bg" cx=".5" cy=".62" r=".85"><stop offset="0" stop-color="#5c1238"/><stop offset=".5" stop-color="#260820"/><stop offset="1" stop-color="#080208"/></radialGradient>'
    K = dict(near=640, far=250, wn=660, wf=330); b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/>'; R = random.Random(9); P = lambda a, c: persp(a, c, **K)
    b += f'<path d="{halfcourt(**K)}" fill="none" stroke="#ff9fc4" stroke-width="3" opacity=".55"/>'
    ramp = [(70, 24, 84), (160, 32, 96), (232, 62, 72), (255, 138, 48), (255, 214, 92), (255, 250, 214)]; cells = []
    for r in range(15):
        for q in range(-12, 13):
            a, c = (q + (.5 if r % 2 else 0)) * .077, .03 + r * .066
            if abs(a) > .93: continue
            rim = math.hypot(a * 1.05, (c - .93) * 1.55); arc = abs(math.hypot(a, (c - .9) * 1.45) - .8); v = math.exp(-(rim / .2) ** 2) + .72 * math.exp(-(arc / .085) ** 2) * (.45 + .55 * R.random()) + .18 * R.random()
            if v > .17: cells.append((c, a, min(1, v)))
    for c, a, v in sorted(cells, key=lambda z: -z[0]):
        x, y = P(a, c); s = (P(a + .077, c)[0] - x) * .5; h = 6 + v ** 1.5 * 150 * s / 26; k = v * 5; i = min(4, int(k)); f = k - i; col = [ramp[i][j] + (ramp[i + 1][j] - ramp[i][j]) * f for j in range(3)]; rgb = lambda m: "rgb(" + ",".join(str(int(min(255, z * m))) for z in col) + ")"
        t = [(s * math.cos(math.pi / 6 + n * math.pi / 3), s * .5 * math.sin(math.pi / 6 + n * math.pi / 3)) for n in range(6)]; L = lambda ps: " ".join(f"{x+p[0]:.1f},{y+p[1]:.1f}" for p in ps)
        b += f'<polygon points="{L([t[2], (t[2][0], t[2][1]-h), (t[1][0], t[1][1]-h), t[1]])}" fill="{rgb(.5)}"/><polygon points="{L([t[1], (t[1][0], t[1][1]-h), (t[0][0], t[0][1]-h), t[0]])}" fill="{rgb(.72)}"/><polygon points="{L([(t[3][0], t[3][1]), (t[3][0], t[3][1]-h), (t[2][0], t[2][1]-h), t[2]])}" fill="{rgb(.6)}"/><polygon points="{L([(p[0], p[1]-h) for p in t])}" fill="{rgb(1.05)}"/>'
    b += '<ellipse cx="600" cy="120" rx="460" ry="80" fill="#1a0414" opacity=".7" filter="url(#haze)"/>'
    return page(d, b + metal("WHOSE SHOTS?", 600, 150, 112, 11, ls=1))
def gm():
    d = '<radialGradient id="bg" cx=".5" cy=".42" r=".85"><stop offset="0" stop-color="#2f4f8f"/><stop offset=".45" stop-color="#13244a"/><stop offset="1" stop-color="#03060f"/></radialGradient><linearGradient id="j1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb15c"/><stop offset="1" stop-color="#c2410c"/></linearGradient><linearGradient id="j2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ef0e2"/><stop offset="1" stop-color="#0e7f86"/></linearGradient><linearGradient id="desk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a3315"/><stop offset=".1" stop-color="#3a1f0c"/><stop offset="1" stop-color="#120802"/></linearGradient><marker id="ga" viewBox="0 0 10 10" refX="4" refY="5" markerWidth="2.7" markerHeight="2.7" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#ffe9a6"/></marker>'
    b = f'<rect width="{W}" height="{H}" fill="url(#bg)"/>'; R = random.Random(21)
    for i in range(17): x = i * 74 - 10; h = 120 + R.random() * 230; b += f'<rect x="{x}" y="{520-h:.0f}" width="62" height="{h:.0f}" fill="#0a1430"/>' + "".join(f'<rect x="{x+9+c*16}" y="{532-h+r*20:.0f}" width="8" height="10" fill="#ffd98a" opacity="{R.random()*.8 if R.random()>.45 else .04:.2f}"/>' for c in range(3) for r in range(int(h // 20) - 1))
    b += "".join(f'<rect x="{x}" y="0" width="12" height="520" fill="#060a16"/>' for x in (292, 896)) + f'<rect y="512" width="{W}" height="170" fill="url(#desk)"/><rect y="512" width="{W}" height="4" fill="#d9a65a" opacity=".6"/>'
    jersey = "M-58-150C-52-118-30-100 0-100S52-118 58-150L96-136C98-92 108-70 138-52V150H-138V-52C-108-70-98-92-96-136Z"
    for x, f, n, c, r in ((330, "url(#j1)", "24", "#fff4e6", -5), (870, "url(#j2)", "8", "#effffd", 5)): b += f'<g transform="translate({x} 322) rotate({r})"><path d="{jersey}" fill="#000" opacity=".55" transform="translate(6 20)" filter="url(#soft)"/><path d="{jersey}" fill="{f}"/><path d="M-58-150C-52-118-30-100 0-100S52-118 58-150M-96-136C-98-92-108-70-138-52M96-136C98-92 108-70 138-52" fill="none" stroke="{c}" stroke-width="10"/><path d="M-138 128H138" stroke="{c}" stroke-width="8"/><path d="M40-96Q70 20 30 150H138V-52C108-70 98-92 96-136Z" fill="#000" opacity=".13"/><text y="92" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="150" fill="{c}" letter-spacing="-5">{n}</text></g>'
    for p in ("M478 236Q600 150 716 226", "M722 404Q600 490 484 414"): b += f'<path d="{p}" fill="none" stroke="#ffd25e" stroke-width="44" opacity=".4" filter="url(#soft)"/><path d="{p}" fill="none" stroke="url(#gold)" stroke-width="24" stroke-linecap="round" marker-end="url(#ga)"/>'
    b += metal("TRADE", 600, 346, 70, 8, ls=0)
    b += '<g transform="translate(600 596) rotate(-4)"><rect x="-170" y="-46" width="340" height="110" rx="5" fill="#000" opacity=".5" filter="url(#b6)"/><rect x="-170" y="-54" width="340" height="110" rx="4" fill="#f4efe3"/><path d="M-148-30H60M-148-12H120M-148 6H90" stroke="#b9b09c" stroke-width="5"/><path d="M10 40H148" stroke="#6d6555" stroke-width="2.5"/><path d="M22 36c14-30 22-28 18-8s10-26 20-18-4 20 8 12 12-16 22-10 8 10 34 2" fill="none" stroke="#1d3f9e" stroke-width="4" stroke-linecap="round"/><g transform="translate(112 -18) rotate(-12)"><rect x="-52" y="-19" width="104" height="38" rx="6" fill="none" stroke="#c4202f" stroke-width="4"/><text y="8" text-anchor="middle" font-family="Montserrat" font-weight="800" font-size="21" fill="#c4202f">GRADE A</text></g></g>'
    return page(d, b)
C = {"fantasy-draft": fantasy, "guess-the-player": guess, "nba-krillion": krillion, "todays-play": play, "betting-props": props, "guess-the-analytics": quiz, "gm-challenge": gm}
if __name__ == "__main__":
    F = os.path.abspath(os.path.join(ROOT, "docs/assets/fonts/montserrat-800.woff2")); import base64; font = base64.b64encode(open(F, "rb").read()).decode()
    with sync_playwright() as p:
        b = p.chromium.launch(); g = b.new_page(viewport={"width": W, "height": H})
        for n, f in C.items():
            if len(sys.argv) > 1 and n not in sys.argv[1:]: continue
            g.set_content(f'<style>@font-face{{font-family:Montserrat;font-weight:800;src:url(data:font/woff2;base64,{font})}}body{{margin:0;background:#000}}svg{{display:block}}</style>{f()}'); g.evaluate("document.fonts.load('800 40px Montserrat').then(()=>document.fonts.ready)"); g.wait_for_timeout(150)
            im = Image.open(io.BytesIO(g.screenshot())).convert("RGB"); im.save(os.path.join(OUT, n + ".webp"), quality=84, method=6)
        b.close()
