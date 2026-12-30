/* Guess the Player: name the NBA player in eight guesses, using his career: the years he played and the teams he
   played for.

   Each guess is a player, the years you think the answer played (from - to, e.g. 1996 - 2010) and one team you think he
   played for. They start filled in with the player you typed's own career and first team, and you can change any of them.
   Every guess is laid out in a row of boxes, each saying how it compares with the answer:
     From / To   green: his first (or last) year exactly · gold: inside his career · grey: outside it (the arrow: earlier / later)
     Team        green: the team he played the most seasons for · gold: a team he played for (it says which: "1st team",
                 "3rd of 4") · grey: never played there
     Teams       how many teams the player you guessed played for, against the answer's (gold: one off)
     Pos         his position (gold: they share one)
     All-Star    All-Star selections (gold: within 2)
   The daily one is the same for everyone and goes on the leaderboard (80 points for one guess, 10 fewer for each guess
   after); Practice is as many as you like. Hints (up to 3 a game, -15 points each): his first year, his last year, his
   main team, his position or his All-Star selections.

   Data: data/guess-player.json, written with the Database pages every night (scripts/make_database_pages.py, from the
   NBA's stats): every player-season since 1979-80 with 8+ points a game or an All-Star nod, and each of those players'
   whole career ("careers": first year, last year, every team in order, main team). Possible answers are the All-Stars
   and the 16-points-a-game regulars. */
(function () {
  "use strict";
  var B = window.BAG, root = document.getElementById("gtp-app");
  if (!B || !root) return;
  var GAME = "guess-the-player", DAY = B.day(), MAX = 8;
  var esc = B.esc;
  var D = null, ANS = null, guesses = [], done = false, mode = "daily", hints = [], HINTS = 3, HINT_COST = 15;
  var ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];

  // ------------------------------------------------------------ the data: one entry per player, with his career
  function load() {
    return B.getJSON("data/guess-player.json", {}).then(function (d) {
      var F = d.fields, C = d.careers || {}, byP = {};
      d.rows.forEach(function (r) {
        var o = {}; F.forEach(function (k, i) { o[k] = r[i]; }); o.yr = +o.season.slice(0, 4);
        var p = byP[o.pid] = byP[o.pid] || { pid: o.pid, name: o.name, fold: B.fold(o.name), seasons: [], target: 0, stars: 0, pos: {} };
        p.seasons.push(o); if (o.target) p.target = 1; if (o.allstar) p.stars++; if (o.pos) p.pos[o.pos] = (p.pos[o.pos] || 0) + o.gp;
      });
      var players = Object.keys(byP).map(function (k) {
        var p = byP[k]; p.seasons.sort(function (a, b) { return a.yr - b.yr; });
        p.posMain = Object.keys(p.pos).sort(function (a, b) { return p.pos[b] - p.pos[a]; })[0] || "";
        var c = C[p.pid];
        if (c) { p.from = c[0]; p.to = c[1]; p.teams = c[2]; p.main = c[3]; }
        else {          // (the nightly file from before careers were added: worked out from the seasons it has)
          p.from = p.seasons[0].yr; p.to = p.seasons[p.seasons.length - 1].yr + 1; p.teams = []; var n = {};
          p.seasons.forEach(function (s) { if (p.teams.indexOf(s.team) < 0) p.teams.push(s.team); n[s.team] = (n[s.team] || 0) + 1; });
          p.main = p.teams.slice().sort(function (a, b) { return n[b] - n[a]; })[0];
        }
        return p;
      });
      players.sort(function (a, b) { return b.seasons.length - a.seasons.length; });
      D = { players: players, byId: byP, teams: d.teams || {}, targets: players.filter(function (p) { return p.target; }) };
    });
  }
  function pickAnswer(seed) {
    var rnd = B.seeded(seed), weighted = [];
    // (the daily ones lean to the well-known: All-Stars count twice)
    D.targets.forEach(function (p) { weighted.push(p); if (p.stars) weighted.push(p); });
    return weighted[Math.floor(rnd() * weighted.length)];
  }

  // ------------------------------------------------------------ comparing a guess with the answer
  function posSet(p) {
    var out = {};
    String(p || "").split("/").forEach(function (x) { x = x.trim(); if (!x) return; if (x === "G") { out.PG = out.SG = 1; } else if (x === "F") { out.SF = out.PF = 1; } else out[x] = 1; });
    return out;
  }
  function yearCell(v, edge, a) {          // a year: exact (green), inside his career (gold), outside (grey), with the arrow
    if (v === edge) return { c: "g", t: v };
    var inside = v >= a.from && v <= a.to;
    return { c: inside ? "y" : "n", t: v, arrow: v > edge ? "down" : "up", sub: inside ? "in his career" : "" };
  }
  function teamCell(t, a) {
    var i = a.teams.indexOf(t);
    if (i < 0) return { c: "n", t: t, logo: t };
    var which = i === 0 ? "his 1st team" : ORD[i] + " of " + a.teams.length;
    return { c: t === a.main ? "g" : "y", t: t, logo: t, sub: t === a.main ? "main team · " + which : which };
  }
  // the Team column: only the teams the two have both played for, in colour; none shared: all the guessed player's
  // teams, without colour. Green when they're every team the answer played for; otherwise gold, "TEAM 2 OF 3".
  function sharedTeams(p, a) {
    var common = p.teams.filter(function (t) { return a.teams.indexOf(t) >= 0; });
    if (!common.length) return { c: "n", logos: p.teams.map(function (t) { return { t: t, on: false }; }) };
    var all = common.length === a.teams.length, sub;
    if (common.length === 1) sub = "team " + (a.teams.indexOf(common[0]) + 1) + " of " + a.teams.length;
    else sub = common.length + " of his " + a.teams.length + " teams";
    return { c: all ? "g" : "y", logos: common.map(function (t) { return { t: t, on: true }; }), sub: all && a.teams.length === 1 ? "his only team" : all ? "every team he played for" : sub };
  }
  function compare(g, a) {
    var p = D.byId[g.pid], out = {};
    out.name = { c: g.pid === a.pid ? "g" : "n", t: p.name };
    out.from = yearCell(p.from, a.from, a);
    out.to = yearCell(p.to, a.to, a);
    out.team = sharedTeams(p, a);
    var dn = p.teams.length - a.teams.length;
    out.nteams = dn === 0 ? { c: "g", t: p.teams.length } : { c: Math.abs(dn) === 1 ? "y" : "n", t: p.teams.length, arrow: dn > 0 ? "down" : "up" };
    var gp = posSet(p.posMain), ap = posSet(a.posMain), same = String(p.posMain).split("/")[0] === String(a.posMain).split("/")[0];
    out.pos = { c: same ? "g" : Object.keys(gp).some(function (k) { return ap[k]; }) ? "y" : "n", t: p.posMain || "–" };
    var ds = p.stars - a.stars;
    out.stars = ds === 0 ? { c: "g", t: p.stars } : { c: Math.abs(ds) <= 2 ? "y" : "n", t: p.stars, arrow: ds > 0 ? "down" : "up" };
    return out;
  }
  var COLS = [["name", "Player"], ["from", "From"], ["to", "To"], ["team", "Team"], ["nteams", "Teams"], ["pos", "Pos"], ["stars", "All-Star"]];

  // ------------------------------------------------------------ drawing
  var ARROW = { up: '<svg class="gtp-ar" viewBox="0 0 12 12" aria-label="later"><path d="M6 2 10.5 8h-9z"/></svg>', down: '<svg class="gtp-ar" viewBox="0 0 12 12" aria-label="earlier"><path d="M6 10 1.5 4h9z"/></svg>' };
  var TRI_ESPN = { GSW: "GS", NYK: "NY", NOP: "NO", SAS: "SA", UTA: "UTAH", WAS: "WSH", PHO: "PHX", BKN: "BKN", NJN: "BKN", SEA: "OKC", VAN: "MEM", CHH: "CHA", NOH: "NO", NOK: "NO", WSB: "WSH", KCK: "SAC", SDC: "LAC" };
  function espnTri(t) { return TRI_ESPN[t] || t; }
  function logoImg(t) { return '<img class="gtp-logo" alt="" src="' + esc(B.logo(espnTri(t))) + '" onerror="this.style.display=\'none\'">'; }
  function shape(logos) {
    // (each logo's place and size, in % of the box, worked out so that none ever touch or stick out, however many)
    var n = logos.length, pts = [], sz;
    var rows = { 1: [1], 2: [2], 3: [1, 2], 4: [2, 2], 5: null, 6: null, 7: null, 8: [3, 2, 3], 9: [3, 3, 3], 10: [3, 4, 3], 11: [4, 3, 4], 12: [4, 4, 4] }[n];
    if (rows === undefined) { rows = []; for (var left = n; left > 0; left -= 4) rows.push(Math.min(4, left)); }
    if (rows) {
      var most = Math.max.apply(null, rows), step = 100 / Math.max(most, rows.length);
      sz = n === 1 ? 62 : step * 0.84;
      rows.forEach(function (c, r) { for (var k = 0; k < c; k++) pts.push([50 + (k - (c - 1) / 2) * step, 50 + (r - (rows.length - 1) / 2) * step]); });
    } else {                                                   // (five: a pentagon; six and seven: a ring with one in the middle)
      var ring = n === 5 ? 5 : n - 1, r2 = 35;
      sz = n === 5 ? 29 : n === 6 ? 27 : 26;
      for (var j = 0; j < ring; j++) { var ang = -Math.PI / 2 + j * 2 * Math.PI / ring; pts.push([50 + r2 * Math.cos(ang), (n === 5 ? 53 : 50) + r2 * Math.sin(ang)]); }
      if (n >= 6) pts.push([50, 50]);
    }
    return '<div class="gtp-shape" data-n="' + n + '">' + logos.map(function (l, k) {
      return '<span class="gtp-sl' + (l.on ? " on" : "") + '" style="left:' + pts[k][0].toFixed(1) + "%;top:" + pts[k][1].toFixed(1) + "%;width:" + sz.toFixed(1) + "%;height:" + sz.toFixed(1) + '%" title="' + esc(D.teams[l.t] || l.t) + '">' + logoImg(l.t) + "</span>";
    }).join("") + "</div>";
  }
  function cell(k, v, i, pid) {
    var inner;
    if (k === "team" && v.logos) inner = shape(v.logos) + (v.sub ? "<small>" + esc(v.sub) + "</small>" : "");
    else if (k === "name") inner = '<img class="gtp-face" alt="" loading="lazy" src="' + esc(B.nbaFace(pid)) + '" onerror="this.style.visibility=\'hidden\'"><b>' + esc(v.t) + "</b>";
    else if (k === "team") inner = logoImg(v.logo) + "<b>" + esc(v.t) + "</b>" + (v.sub ? "<small>" + esc(v.sub) + "</small>" : "");
    else inner = "<b>" + esc(v.t) + "</b>" + (v.sub ? "<small>" + esc(v.sub) + "</small>" : "");
    return '<div class="gtp-c ' + v.c + (k === "name" ? " nm" : "") + '" style="animation-delay:' + (i * 70) + 'ms">' + inner + (v.arrow ? ARROW[v.arrow] : "") + "</div>";
  }
  function grid() {
    var head = '<div class="gtp-row gtp-head">' + COLS.map(function (c) { return "<div>" + c[1] + "</div>"; }).join("") + "</div>";
    var rows = guesses.map(function (g) {
      var c = compare(g, ANS);
      return '<div class="gtp-row' + (g.pid === ANS.pid ? " win" : "") + '">' + COLS.map(function (col, i) { return cell(col[0], c[col[0]], i, g.pid); }).join("") + "</div>";
    }).join("");
    var hintRow = hints.length ? '<div class="gtp-row gtp-hintrow"><div class="gtp-c h nm"><b>Hints</b><small>&minus;' + (hints.length * HINT_COST) + " pts</small></div>" +
      COLS.slice(1).map(function (col) { return hints.indexOf(col[0]) >= 0 ? hintCell(col[0]) : '<div class="gtp-c hq"><b>?</b></div>'; }).join("") + "</div>" : "";
    var empty = "";
    for (var i = guesses.length; i < MAX; i++) empty += '<div class="gtp-row gtp-empty">' + COLS.map(function () { return "<div></div>"; }).join("") + "</div>";
    return '<div class="gtp-grid-wrap"><div class="gtp-grid">' + head + hintRow + rows + (done ? "" : empty) + "</div></div>";
  }
  var HINTABLE = { from: "His first year", to: "His last year", team: "His main team", pos: "His position", stars: "His All-Star picks" };
  function hintCell(k) {
    var a = ANS, t = "", logo = "";
    if (k === "from") t = a.from; else if (k === "to") t = a.to;
    else if (k === "team") { t = a.main; logo = logoImg(a.main); }
    else if (k === "nteams") t = a.teams.length;
    else if (k === "pos") t = a.posMain || "–"; else if (k === "stars") t = a.stars;
    return '<div class="gtp-c h">' + logo + "<b>" + esc(t) + "</b></div>";
  }
  function hintPicker() {
    var box = root.querySelector(".gtp-hintpick"); if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.innerHTML = '<div class="gtp-k">Hint: which one? (&minus;' + HINT_COST + " points)</div><div class=\"gtp-hcols\">" +
      Object.keys(HINTABLE).map(function (k) { return '<button type="button" data-hc="' + k + '"' + (hints.indexOf(k) >= 0 ? " disabled" : "") + ">" + HINTABLE[k] + "</button>"; }).join("") + "</div>";
    box.hidden = false;
  }
  function yearOpts(sel) { var h = ""; for (var y = 2027; y >= 1946; y--) h += '<option value="' + y + '"' + (y === sel ? " selected" : "") + ">" + y + "</option>"; return h; }
  function teamOpts(sel) {
    return Object.keys(D.teams).sort(function (a, b) { return String(D.teams[a]).localeCompare(String(D.teams[b])); })
      .map(function (t) { return '<option value="' + esc(t) + '"' + (t === sel ? " selected" : "") + ">" + esc(D.teams[t]) + " (" + esc(t) + ")</option>"; }).join("");
  }
  function draw() {
    var won = guesses.some(function (g) { return g.pid === ANS.pid; });
    var top = '<div class="gtp-top"><div class="gtp-modes"><button type="button" data-m="daily" class="' + (mode === "daily" ? "on" : "") + '">Today</button>' +
      '<button type="button" data-m="practice" class="' + (mode === "practice" ? "on" : "") + '">Practice</button></div>' +
      '<div class="gtp-right">' + (done ? "" : '<button type="button" class="gtp-hint"' + (hints.length >= HINTS ? " disabled" : "") + ' aria-label="Use a hint">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/></svg>Hint <b>' + (HINTS - hints.length) + "</b></button>") +
      '<div class="gtp-count"><b>' + guesses.length + "</b> / " + MAX + " guesses</div></div></div>" +
      '<div class="gtp-hintpick" hidden></div>';
    var input = done ? "" : '<div class="gtp-ask"><div class="gtp-search"><input class="gtp-q" type="text" placeholder="Type a player, then pick him to guess…" autocomplete="off" spellcheck="false" aria-label="A player">' +
      '<div class="gtp-sugg" hidden></div></div></div>';
    var end = "";
    if (done) {
      var tl = ANS.teams.map(function (t, i) { return '<span class="gtp-tl' + (t === ANS.main ? " main" : "") + '">' + logoImg(t) + "<b>" + esc(t) + "</b><small>" + ORD[i] + "</small></span>"; }).join("");
      end = '<div class="gtp-end ' + (won ? "won" : "lost") + '"><img class="gtp-big" alt="" src="' + esc(B.nbaFace(ANS.pid)) + '" onerror="this.style.visibility=\'hidden\'">' +
        "<div><div class=\"gtp-k\">" + (won ? "Got him in " + guesses.length : "The answer") + "</div><h3>" + esc(ANS.name) + " <span>" + ANS.from + "–" + ANS.to + "</span></h3>" +
        '<div class="gtp-tline">' + tl + "</div><p>" + (ANS.posMain ? esc(ANS.posMain) + " · " : "") + ANS.stars + " All-Star selection" + (ANS.stars === 1 ? "" : "s") + " · main team: " + esc(D.teams[ANS.main] || ANS.main) + "</p>" +
        '<div class="gm-row"><a class="gm-btn ghost" href="/players/' + esc(slugOf(ANS.name)) + '">His career</a>' +
        (mode === "practice" ? '<button type="button" class="gm-btn gtp-again">Another one</button>' : '<button type="button" class="gm-btn gtp-practice">Practice</button>') + "</div></div></div>";
    }
    root.innerHTML = top + input + end + grid() + '<p class="gtp-legend"><i class="g"></i>Right <i class="y"></i>Close: inside his career (the arrow: earlier or later), some of his teams <i class="n"></i>Not it</p>';
    root.classList.add("v2");
    bind();
  }
  function slugOf(n) { return String(n).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  // ------------------------------------------------------------ guessing
  var chosen = null;
  function bind() {
    root.querySelectorAll(".gtp-modes button").forEach(function (b) { b.addEventListener("click", function () { start(b.getAttribute("data-m")); }); });
    var hb = root.querySelector(".gtp-hint"); if (hb) hb.addEventListener("click", hintPicker);
    var hp = root.querySelector(".gtp-hintpick");
    if (hp) hp.addEventListener("click", function (e) {
      var b = e.target.closest("[data-hc]:not([disabled])"); if (!b || hints.length >= HINTS || done) return;
      hints.push(b.getAttribute("data-hc")); save(); draw();
    });
    var again = root.querySelector(".gtp-again"); if (again) again.addEventListener("click", function () { start("practice"); });
    var pr = root.querySelector(".gtp-practice"); if (pr) pr.addEventListener("click", function () { start("practice"); });
    var q = root.querySelector(".gtp-q"); if (!q) return;
    var sug = root.querySelector(".gtp-sugg"), hi = -1, list = [];
    function show() {
      var t = B.fold(q.value).trim();
      if (t.length < 2) { sug.hidden = true; return; }
      list = D.players.filter(function (p) { return p.fold.indexOf(t) >= 0; }).sort(function (a, b) {
        var as = a.fold.indexOf(t) === 0 || a.fold.indexOf(" " + t) >= 0 ? 0 : 1, bs = b.fold.indexOf(t) === 0 || b.fold.indexOf(" " + t) >= 0 ? 0 : 1;
        return as - bs || b.seasons.length - a.seasons.length;
      }).slice(0, 8);
      hi = list.length ? 0 : -1;
      sug.innerHTML = list.map(function (p, i) {
        var was = guesses.some(function (g) { return g.pid === p.pid; });
        return '<button type="button" data-i="' + i + '" class="' + (i === hi ? "on" : "") + (was ? " was" : "") + '"' + (was ? " disabled" : "") + '><img alt="" loading="lazy" src="' + esc(B.nbaFace(p.pid)) + '" onerror="this.style.visibility=\'hidden\'">' +
          "<span>" + esc(p.name) + "<small>" + p.from + "–" + p.to + (was ? " · guessed" : "") + "</small></span></button>";
      }).join("") || '<div class="gtp-none">No player by that name (since 1979-80, 8+ points a game)</div>';
      sug.hidden = false;
    }
    // picking a player is the guess: his own career (first and last year) and his teams are compared with the answer's
    function choose(p) {
      if (!p || guesses.some(function (g) { return g.pid === p.pid; })) return;
      sug.hidden = true; q.value = "";
      guesses.push({ pid: p.pid, from: p.from, to: p.to });
      if (p.pid === ANS.pid || guesses.length >= MAX) finish(); else { save(); draw(); var nq = root.querySelector(".gtp-q"); if (nq) nq.focus(); }
    }
    q.addEventListener("input", show);
    q.addEventListener("keydown", function (e) {
      if (sug.hidden) return;
      var bs = sug.querySelectorAll("button");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length; bs.forEach(function (b, i) { b.classList.toggle("on", i === hi); }); }
      else if (e.key === "Enter" && hi >= 0 && list[hi]) { e.preventDefault(); choose(list[hi]); }
      else if (e.key === "Escape") sug.hidden = true;
    });
    sug.addEventListener("click", function (e) { var b = e.target.closest("button[data-i]:not([disabled])"); if (b) choose(list[+b.getAttribute("data-i")]); });
    q.focus({ preventScroll: true });
  }
  function save() { if (mode === "daily") B.store("gtp2:" + DAY, { g: guesses, done: done, h: hints }); }
  function finish() {
    done = true; save(); draw();
    if (mode !== "daily") return;
    var won = guesses.some(function (g) { return g.pid === ANS.pid; }), score = won ? Math.max(5, 90 - guesses.length * 10 - hints.length * HINT_COST) : 0;
    B.askName().then(function (n) { return B.submit(GAME, DAY, { name: n, score: score, extra: { guesses: (won ? guesses.length + "/" + MAX : "X/" + MAX) + (hints.length ? " · " + hints.length + " hint" + (hints.length > 1 ? "s" : "") : "") } }); })
      .then(board).catch(function () {});
  }
  function start(m) {
    mode = m; guesses = []; done = false; chosen = null; hints = [];
    if (m === "daily") {
      ANS = pickAnswer("gtp2|" + DAY);
      var s = B.store("gtp2:" + DAY);
      if (s && s.g) { guesses = s.g.filter(function (g) { return D.byId[g.pid]; }); done = !!s.done; hints = (s.h || []).filter(function (k) { return HINTABLE[k]; }).slice(0, HINTS); }
    } else ANS = pickAnswer("gtp2|practice|" + Date.now() + "|" + Math.random());
    draw();
  }
  function board() { B.renderBoard(document.getElementById("gtp-board"), GAME, DAY, { cols: [["guesses", "Guesses"]], format: function (s) { return String(Math.round(s)); } }); }

  root.innerHTML = '<p class="gm-loading">Loading every player since 1979-80…</p>';
  load().then(function () {
    if (!D.targets.length) throw new Error("no data");
    start("daily"); board();
  }).catch(function () {
    root.innerHTML = '<p class="gm-loading">Guess the Player opens once the site has built its Database (the nightly "Database" job). Try again a little later.</p>';
  });
})();
