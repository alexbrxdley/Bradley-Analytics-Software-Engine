/* Guess the Player: name the NBA player AND the season (1979-80 on) in eight guesses.

   Pick a player, then one of his seasons. Every guess is laid out in a row of boxes -- the season, his team, his position,
   his age, points / rebounds / assists a game, All-Star or not, and how far his team went in the playoffs -- and each box
   says how it compares with the answer: green (right, or close enough: the answer's range shows, e.g. "25-27 PPG"),
   gold (close: the arrow says higher or lower) or grey. The daily one is the same for everyone and goes on the
   leaderboard (80 points for one guess, 10 fewer for each guess after); Practice is as many as you like.
   Hints (up to 3 a game, the button at the top): pick a column and the answer's value for it shows in the gold row above
   your guesses (his team, his season, his points a game as a 2-point range...). Each one costs 15 points.

   Data: data/guess-player.json, written with the Database pages every night (scripts/make_database_pages.py, from the
   NBA's stats): every player-season since 1979-80 with 8+ points a game or an All-Star nod. Possible answers are the
   All-Stars and the 16-points-a-game regulars. */
(function () {
  "use strict";
  var B = window.BAG, root = document.getElementById("gtp-app");
  if (!B || !root) return;
  var GAME = "guess-the-player", DAY = B.day(), MAX = 8;
  var esc = B.esc;
  var DEPTH = ["Missed playoffs", "1st round", "2nd round", "Conf. finals", "Lost Finals", "Champion"];
  var DEPTH_S = ["Missed", "1st Rd", "2nd Rd", "Conf F", "Finals", "Champ"];
  var D = null, ANS = null, guesses = [], done = false, mode = "daily", hints = [], HINTS = 3, HINT_COST = 15;

  // ------------------------------------------------------------ the data
  function load() {
    return B.getJSON("data/guess-player.json", {}).then(function (d) {
      var F = d.fields, at = function (k) { return F.indexOf(k); };
      var rows = d.rows.map(function (r) {
        var o = {}; F.forEach(function (k, i) { o[k] = r[i]; }); o.key = o.pid + "|" + o.season; o.fold = B.fold(o.name); o.yr = +o.season.slice(0, 4) + 1; return o;
      });
      var byP = {};
      rows.forEach(function (r) { (byP[r.pid] = byP[r.pid] || { pid: r.pid, name: r.name, fold: r.fold, seasons: [] }).seasons.push(r); });
      Object.keys(byP).forEach(function (k) { byP[k].seasons.sort(function (a, b) { return a.yr - b.yr; }); });
      D = { rows: rows, players: Object.keys(byP).map(function (k) { return byP[k]; }), teams: d.teams || {}, targets: rows.filter(function (r) { return r.target; }) };
      D.players.sort(function (a, b) { return b.seasons.length - a.seasons.length; });
    });
  }
  function pickAnswer(seed) {
    var rnd = B.seeded(seed), list = D.targets;
    // (the daily ones lean to the well-known: All-Stars twice as often)
    var weighted = [];
    list.forEach(function (r) { weighted.push(r); if (r.allstar) weighted.push(r); });
    return weighted[Math.floor(rnd() * weighted.length)];
  }

  // ------------------------------------------------------------ comparing a guess with the answer
  function band(v, w) { var lo = Math.floor(v - w / 2), hi = lo + w; return lo + "–" + hi; }
  function cmpNum(g, a, green, gold, w, unit) {
    var d = g - a, abs = Math.abs(d);
    if (abs <= green + 1e-9) return { c: "g", t: band(a, w) + (unit ? " " + unit : ""), sub: g.toFixed(1) };
    return { c: abs <= gold ? "y" : "n", t: g.toFixed(1), arrow: d > 0 ? "down" : "up" };
  }
  function posSet(p) {
    var out = {};
    String(p || "").split("/").forEach(function (x) {
      x = x.trim(); if (!x) return;
      if (x === "G") { out.PG = out.SG = 1; } else if (x === "F") { out.SF = out.PF = 1; } else out[x] = 1;
    });
    return out;
  }
  function compare(g, a) {
    var out = {};
    out.name = { c: g.pid === a.pid ? "g" : "n", t: g.name };
    var dy = g.yr - a.yr;
    out.season = dy === 0 ? { c: "g", t: g.season } : { c: Math.abs(dy) <= 2 ? "y" : "n", t: g.season, arrow: dy > 0 ? "down" : "up" };
    out.team = g.team === a.team ? { c: "g", t: g.team, logo: g.team } : { c: g.conf && g.conf === a.conf ? "y" : "n", t: g.team, logo: g.team, sub: g.conf && g.conf === a.conf ? "Same conf." : "" };
    var gp = posSet(g.pos), ap = posSet(a.pos), main = String(g.pos).split("/")[0] === String(a.pos).split("/")[0];
    var overlap = Object.keys(gp).some(function (k) { return ap[k]; });
    out.pos = { c: main ? "g" : overlap ? "y" : "n", t: g.pos || "–" };
    var da = g.age - a.age;
    out.age = da === 0 ? { c: "g", t: g.age } : { c: Math.abs(da) <= 2 ? "y" : "n", t: g.age, arrow: da > 0 ? "down" : "up" };
    out.pts = cmpNum(g.pts, a.pts, 1.0, 3, 2, "");
    out.reb = cmpNum(g.reb, a.reb, 0.5, 1.5, 1, "");
    out.ast = cmpNum(g.ast, a.ast, 0.5, 1.5, 1, "");
    out.allstar = { c: g.allstar === a.allstar ? "g" : "n", t: g.allstar ? "Yes" : "No" };
    var dd = g.playoffs - a.playoffs;
    out.playoffs = dd === 0 ? { c: "g", t: DEPTH_S[g.playoffs] } : { c: Math.abs(dd) === 1 ? "y" : "n", t: DEPTH_S[g.playoffs], arrow: dd > 0 ? "down" : "up" };
    return out;
  }
  var COLS = [["name", "Player"], ["season", "Season"], ["team", "Team"], ["pos", "Pos"], ["age", "Age"], ["pts", "PPG"], ["reb", "RPG"], ["ast", "APG"], ["allstar", "All-Star"], ["playoffs", "Playoffs"]];

  // ------------------------------------------------------------ drawing
  var ARROW = { up: '<svg class="gtp-ar" viewBox="0 0 12 12" aria-label="higher"><path d="M6 2 10.5 8h-9z"/></svg>', down: '<svg class="gtp-ar" viewBox="0 0 12 12" aria-label="lower"><path d="M6 10 1.5 4h9z"/></svg>' };
  function cell(k, v, i) {
    var inner = "";
    if (k === "name") inner = '<img class="gtp-face" alt="" loading="lazy" src="' + esc(B.nbaFace(v.pid)) + '" onerror="this.style.visibility=\'hidden\'"><b>' + esc(v.t) + "</b>";
    else if (k === "team") inner = '<img class="gtp-logo" alt="" src="' + esc(B.logo(espnTri(v.logo))) + '" onerror="this.style.display=\'none\'"><b>' + esc(v.t) + "</b>" + (v.sub ? "<small>" + esc(v.sub) + "</small>" : "");
    else inner = "<b>" + esc(v.t) + "</b>" + (v.sub ? "<small>" + esc(v.sub) + "</small>" : "");
    return '<div class="gtp-c ' + v.c + (k === "name" ? " nm" : "") + '" style="animation-delay:' + (i * 70) + 'ms">' + inner + (v.arrow ? ARROW[v.arrow] : "") + "</div>";
  }
  // (the logos' own abbreviations, ESPN's: GSW is GS, NYK is NY...)
  var TRI_ESPN = { GSW: "GS", NYK: "NY", NOP: "NO", SAS: "SA", UTA: "UTAH", WAS: "WSH", PHO: "PHX", BKN: "BKN", NJN: "BKN", SEA: "OKC", VAN: "MEM", CHH: "CHA", NOH: "NO", NOK: "NO", WSB: "WSH", KCK: "SAC", SDC: "LAC" };
  function espnTri(t) { return TRI_ESPN[t] || t; }
  function grid() {
    var head = '<div class="gtp-row gtp-head">' + COLS.map(function (c) { return "<div>" + c[1] + "</div>"; }).join("") + "</div>";
    var rows = guesses.map(function (g) {
      var c = compare(g, ANS), html = COLS.map(function (col, i) { var v = c[col[0]]; if (col[0] === "name") v.pid = g.pid; return cell(col[0], v, i); }).join("");
      return '<div class="gtp-row' + (g.key === ANS.key ? " win" : "") + '">' + html + "</div>";
    }).join("");
    var hintRow = hints.length ? '<div class="gtp-row gtp-hintrow"><div class="gtp-c h nm"><b>Hints</b><small>&minus;' + (hints.length * HINT_COST) + " pts</small></div>" +
      COLS.slice(1).map(function (col) { return hints.indexOf(col[0]) >= 0 ? hintCell(col[0]) : '<div class="gtp-c hq"><b>?</b></div>'; }).join("") + "</div>" : "";
    var empty = "";
    for (var i = guesses.length; i < MAX; i++) empty += '<div class="gtp-row gtp-empty">' + COLS.map(function () { return "<div></div>"; }).join("") + "</div>";
    return '<div class="gtp-grid-wrap"><div class="gtp-grid">' + head + hintRow + rows + (done ? "" : empty) + "</div></div>";
  }
  // a hint: the answer's own value for a column (the stats as the same range a right guess shows)
  function hintCell(k) {
    var a = ANS, t = "", logo = "";
    if (k === "season") t = a.season;
    else if (k === "team") { t = a.team; logo = '<img class="gtp-logo" alt="" src="' + esc(B.logo(espnTri(a.team))) + '" onerror="this.style.display=\'none\'">'; }
    else if (k === "pos") t = a.pos || "–";
    else if (k === "age") t = a.age;
    else if (k === "pts") t = band(a.pts, 2);
    else if (k === "reb" || k === "ast") t = band(a[k], 1);
    else if (k === "allstar") t = a.allstar ? "Yes" : "No";
    else if (k === "playoffs") t = DEPTH_S[a.playoffs];
    return '<div class="gtp-c h">' + logo + "<b>" + esc(t) + "</b></div>";
  }
  function hintPicker() {
    var box = root.querySelector(".gtp-hintpick"); if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.innerHTML = '<div class="gtp-k">Hint: which column? (&minus;' + HINT_COST + " points)</div><div class=\"gtp-hcols\">" +
      COLS.slice(1).map(function (c) { return '<button type="button" data-hc="' + c[0] + '"' + (hints.indexOf(c[0]) >= 0 ? " disabled" : "") + ">" + c[1] + "</button>"; }).join("") + "</div>";
    box.hidden = false;
  }
  function draw() {
    var won = guesses.some(function (g) { return g.key === ANS.key; });
    var top = '<div class="gtp-top"><div class="gtp-modes"><button type="button" data-m="daily" class="' + (mode === "daily" ? "on" : "") + '">Today</button>' +
      '<button type="button" data-m="practice" class="' + (mode === "practice" ? "on" : "") + '">Practice</button></div>' +
      '<div class="gtp-right">' + (done ? "" : '<button type="button" class="gtp-hint"' + (hints.length >= HINTS ? " disabled" : "") + ' aria-label="Use a hint">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/></svg>Hint <b>' + (HINTS - hints.length) + "</b></button>") +
      '<div class="gtp-count"><b>' + guesses.length + "</b> / " + MAX + " guesses</div></div></div>" +
      '<div class="gtp-hintpick" hidden></div>';
    var input = done ? "" : '<div class="gtp-ask"><div class="gtp-search"><input class="gtp-q" type="text" placeholder="Type a player…" autocomplete="off" spellcheck="false" aria-label="A player">' +
      '<div class="gtp-sugg" hidden></div></div>' +
      '<button type="button" class="gm-btn gtp-go" disabled>Guess</button></div>' +
      // (after a player: every season of his, as chips -- his team and his points that year on each -- pick the one to guess)
      '<div class="gtp-seasons" hidden><div class="gtp-k">Pick his season</div><div class="gtp-chips" role="listbox" aria-label="His seasons"></div></div>';
    var end = "";
    if (done) {
      end = '<div class="gtp-end ' + (won ? "won" : "lost") + '"><img class="gtp-big" alt="" src="' + esc(B.nbaFace(ANS.pid)) + '" onerror="this.style.visibility=\'hidden\'">' +
        "<div><div class=\"gtp-k\">" + (won ? "Got him in " + guesses.length : "The answer") + "</div><h3>" + esc(ANS.name) + " <span>" + esc(ANS.season) + "</span></h3><p>" +
        esc(D.teams[ANS.team] || ANS.team) + " · " + ANS.pts.toFixed(1) + " PPG · " + ANS.reb.toFixed(1) + " RPG · " + ANS.ast.toFixed(1) + " APG" + (ANS.allstar ? " · All-Star" : "") + " · " + DEPTH[ANS.playoffs] + "</p>" +
        '<div class="gm-row"><a class="gm-btn ghost" href="/players/' + esc(slugOf(ANS.name)) + "/" + esc(ANS.season) + '">His ' + esc(ANS.season) + " stats</a>" +
        (mode === "practice" ? '<button type="button" class="gm-btn gtp-again">Another one</button>' : '<button type="button" class="gm-btn gtp-practice">Practice</button>') + "</div></div></div>";
    }
    root.innerHTML = top + input + end + grid() + '<p class="gtp-legend"><i class="g"></i>Right <i class="y"></i>Close (the arrow: higher or lower) <i class="n"></i>Not it</p>';
    bind();
  }
  function slugOf(n) { return String(n).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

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
    var sug = root.querySelector(".gtp-sugg"), seasonsBox = root.querySelector(".gtp-seasons"), chipsBox = root.querySelector(".gtp-chips"), go = root.querySelector(".gtp-go"), hi = -1, list = [];
    var sel = { value: "" };
    function show() {
      var t = B.fold(q.value).trim();
      chosen = null; go.disabled = true; sel.value = ""; seasonsBox.hidden = true; chipsBox.innerHTML = "";
      if (t.length < 2) { sug.hidden = true; return; }
      list = D.players.filter(function (p) { return p.fold.indexOf(t) >= 0; }).sort(function (a, b) {
        var as = a.fold.indexOf(t) === 0 || a.fold.indexOf(" " + t) >= 0 ? 0 : 1, bs = b.fold.indexOf(t) === 0 || b.fold.indexOf(" " + t) >= 0 ? 0 : 1;
        return as - bs || b.seasons.length - a.seasons.length;
      }).slice(0, 8);
      hi = list.length ? 0 : -1;
      sug.innerHTML = list.map(function (p, i) {
        return '<button type="button" data-i="' + i + '" class="' + (i === hi ? "on" : "") + '"><img alt="" loading="lazy" src="' + esc(B.nbaFace(p.pid)) + '" onerror="this.style.visibility=\'hidden\'">' +
          "<span>" + esc(p.name) + "<small>" + esc(p.seasons[0].season.slice(0, 4)) + "–" + esc(String(p.seasons[p.seasons.length - 1].yr)) + "</small></span></button>";
      }).join("") || '<div class="gtp-none">No player by that name (since 1979-80, 8+ points a game)</div>';
      sug.hidden = false;
    }
    function choose(p) {
      chosen = p; q.value = p.name; sug.hidden = true;
      var used = {}; guesses.forEach(function (g) { used[g.key] = 1; });
      var ss = p.seasons.slice().reverse(), first = ss.filter(function (s) { return !used[s.key]; })[0];
      chipsBox.innerHTML = ss.map(function (s) {
        return '<button type="button" role="option" class="gtp-chip' + (first && s.key === first.key ? " on" : "") + '" data-k="' + esc(s.key) + '"' + (used[s.key] ? " disabled" : "") + ">" +
          "<b>" + esc(s.season) + "</b><span>" + esc(s.team) + " &middot; " + (+s.pts).toFixed(1) + " PPG</span></button>";
      }).join("");
      sel.value = first ? first.key : "";
      seasonsBox.hidden = false; go.disabled = !first;
      var on = chipsBox.querySelector(".gtp-chip.on"); if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    chipsBox.addEventListener("click", function (e) {
      var c = e.target.closest(".gtp-chip:not([disabled])"); if (!c) return;
      if (c.classList.contains("on")) { go.click(); return; }                  // (tapping the picked one again: guess it)
      chipsBox.querySelectorAll(".gtp-chip").forEach(function (x) { x.classList.toggle("on", x === c); });
      sel.value = c.getAttribute("data-k"); go.disabled = false;
    });
    q.addEventListener("input", show);
    q.addEventListener("keydown", function (e) {
      if (sug.hidden) return;
      var bs = sug.querySelectorAll("button");
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + bs.length) % bs.length; bs.forEach(function (b, i) { b.classList.toggle("on", i === hi); }); }
      else if (e.key === "Enter" && hi >= 0 && list[hi]) { e.preventDefault(); choose(list[hi]); }
      else if (e.key === "Escape") sug.hidden = true;
    });
    sug.addEventListener("click", function (e) { var b = e.target.closest("button[data-i]"); if (b) choose(list[+b.getAttribute("data-i")]); });
    go.addEventListener("click", function () {
      if (!chosen) return;
      var g = D.rows.filter(function (r) { return r.key === sel.value; })[0];
      if (!g || guesses.some(function (x) { return x.key === g.key; })) return;
      guesses.push(g);
      if (g.key === ANS.key || guesses.length >= MAX) finish(); else { save(); draw(); var nq = root.querySelector(".gtp-q"); if (nq) nq.focus(); }
    });
    q.focus({ preventScroll: true });
  }
  function save() { if (mode === "daily") B.store("gtp:" + DAY, { g: guesses.map(function (x) { return x.key; }), done: done, h: hints }); }
  function finish() {
    done = true; save(); draw();
    if (mode !== "daily") return;
    var won = guesses.some(function (g) { return g.key === ANS.key; }), score = won ? Math.max(5, 90 - guesses.length * 10 - hints.length * HINT_COST) : 0;
    B.askName().then(function (n) { return B.submit(GAME, DAY, { name: n, score: score, extra: { guesses: (won ? guesses.length + "/" + MAX : "X/" + MAX) + (hints.length ? " · " + hints.length + " hint" + (hints.length > 1 ? "s" : "") : "") } }); })
      .then(board).catch(function () {});
  }
  function start(m) {
    mode = m; guesses = []; done = false; chosen = null; hints = [];
    if (m === "daily") {
      ANS = pickAnswer("gtp|" + DAY);
      var s = B.store("gtp:" + DAY);
      if (s && s.g) { s.g.forEach(function (k) { var r = D.rows.filter(function (x) { return x.key === k; })[0]; if (r) guesses.push(r); }); done = !!s.done; hints = (s.h || []).slice(0, HINTS); }
    } else ANS = pickAnswer("gtp|practice|" + Date.now() + "|" + Math.random());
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
