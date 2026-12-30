/* NBA Krillion: five questions a day, each asking for one player who fits (played for the Spurs and won a ring, a
   #1 pick, went to Duke and played for the Bulls...). Any player who fits is right, but the less known he is, the
   more he's worth: the best-known right answer scores 1, the most obscure 100. After each answer the score counts
   up, the rarity bar fills, and the best-known answers are shown with where yours ranks among every right one.

   The daily five are the same for everyone and go on the leaderboard (out of 500); Practice draws a new five.
   Data: data/krillion.json, written with the Database pages every night (scripts/make_database_pages.py). */
(function () {
  "use strict";
  var B = window.BAG, root = document.getElementById("kr-app");
  if (!B || !root) return;
  var GAME = "nba-krillion", DAY = B.day(), N = 5, esc = B.esc;
  var D = null, Q = [], qi = 0, answers = [], mode = "daily", busy = false;
  // (the site's logos use ESPN's abbreviations)
  var ESPN = { GSW: "GS", NOP: "NO", SAS: "SA", UTA: "UTAH", WAS: "WSH", NYK: "NY", PHO: "PHX", BRK: "BKN" };
  var REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ------------------------------------------------------------ the data
  function load() {
    return B.getJSON("data/krillion.json", {}).then(function (d) {
      var ps = d.players.map(function (r) {
        return { id: r[0], name: r[1], from: r[2], to: r[3], teams: r[4], rings: r[5], stars: r[6], mvps: r[7], aw: r[8],
          pick: r[9], school: r[10], country: r[11], ht: r[12], pts: r[13], gp: r[14], yrs: r[15], pos: r[16], pop: r[17], spans: r[18] || [], fold: B.fold(r[1]) };
      });
      var cur = Object.keys(d.teams).filter(function (k) { return d.teams[k][2]; }).map(Number);
      D = { players: ps, teams: d.teams, current: cur };
    });
  }
  function tname(t) { var x = D.teams[t]; return x ? x[0] : "?"; }
  function tlogo(t) { var x = D.teams[t]; return x ? B.logo(ESPN[x[1]] || x[1]) : ""; }
  function has(p, t) { return p.teams.indexOf(t) >= 0; }
  function there(p, t, y1, y2) {          // played for that team in a season starting between y1 and y2
    return p.spans.some(function (s) { return s[0] === t && s[1] <= y2 && s[2] >= y1; });
  }

  // ------------------------------------------------------------ the questions
  // Each kind makes a question from the day's random numbers; a question is kept only if 10+ players fit it.
  var AWARDS = { mvp: "won an MVP", dpoy: "won Defensive Player of the Year", "6moy": "won Sixth Man of the Year",
    mip: "won Most Improved Player", roy: "won Rookie of the Year", fmvp: "won a Finals MVP", gold: "won Olympic gold", allnba: "made an All-NBA team", alldef: "made an All-Defensive team" };
  var dayTeams = {};
  function pickTeam(rnd) {               // (a team is in at most one of the day's questions)
    for (var i = 0; i < 20; i++) { var t = D.current[Math.floor(rnd() * D.current.length)]; if (!dayTeams[t]) return t; }
    return D.current[0];
  }
  var KINDS = [
    function (rnd) { var t = pickTeam(rnd), u = pickTeam(rnd); if (t === u) return null;
      return { text: "Played for the <b>" + tname(t) + "</b> and the <b>" + tname(u) + "</b>", logos: [t, u], ok: function (p) { return has(p, t) && has(p, u); } }; },
    function (rnd) { var t = pickTeam(rnd);
      return { text: "Played for the <b>" + tname(t) + "</b> and won an NBA championship", logos: [t], ok: function (p) { return has(p, t) && p.rings > 0; } }; },
    function (rnd) { var t = pickTeam(rnd);
      return { text: "Was an <b>All-Star</b> and played for the <b>" + tname(t) + "</b>", logos: [t], ok: function (p) { return has(p, t) && p.stars > 0; } }; },
    function (rnd) { var t = pickTeam(rnd), dec = [1980, 1990, 2000, 2010][Math.floor(rnd() * 4)];
      return { text: "Played for the <b>" + tname(t) + "</b> in the <b>" + dec + "s</b>", logos: [t], ok: function (p) { return there(p, t, dec, dec + 9); } }; },
    function (rnd) { var k = ["mvp", "dpoy", "6moy", "mip", "roy", "fmvp", "gold"][Math.floor(rnd() * 7)];
      return { text: "Has <b>" + AWARDS[k] + "</b>", ok: function (p) { return p.aw.indexOf(k) >= 0; } }; },
    function (rnd) { var top = [1, 3, 5][Math.floor(rnd() * 3)];
      return { text: top === 1 ? "Was a <b>#1 overall pick</b>" : "Was a <b>top-" + top + " pick</b> who never made an All-Star team", ok: function (p) { return top === 1 ? p.pick === 1 : (p.pick > 0 && p.pick <= top && !p.stars); } }; },
    function (rnd) { var ss = ["Kentucky", "Duke", "North Carolina", "Kansas", "UCLA", "Michigan State", "Arizona", "Connecticut", "Syracuse", "Georgetown", "Villanova", "Indiana", "Florida", "Texas"];
      var s = ss[Math.floor(rnd() * ss.length)];
      return { text: "Played college ball at <b>" + s + "</b>", ok: function (p) { return p.school === s; } }; },
    function (rnd) { var cs = ["France", "Canada", "Australia", "Serbia", "Spain", "Germany", "Nigeria", "Brazil", "Croatia", "Lithuania", "Argentina", "Greece", "Turkey"];
      var c = cs[Math.floor(rnd() * cs.length)];
      return { text: "Was born in <b>" + c + "</b>", ok: function (p) { return p.country === c; } }; },
    function (rnd) { var t = pickTeam(rnd);
      return { text: "Is <b>7 feet or taller</b> and played for the <b>" + tname(t) + "</b>", logos: [t], ok: function (p) { return has(p, t) && p.ht >= 84; } }; },
    function (rnd) { var v = [15000, 20000][Math.floor(rnd() * 2)];
      return { text: "Scored <b>" + v.toLocaleString() + "+ career points</b>", ok: function (p) { return p.pts >= v; } }; },
    function () { return { text: "Played <b>15+ seasons</b> and never made an All-Star team", ok: function (p) { return p.yrs >= 15 && !p.stars; } }; },
    function (rnd) { var t = pickTeam(rnd);
      return { text: "Played for <b>5 or more teams</b>, one of them the <b>" + tname(t) + "</b>", logos: [t], ok: function (p) { return has(p, t) && p.teams.length >= 5; } }; },
    function (rnd) { var t = pickTeam(rnd);
      return { text: "A <b>guard</b> who played for the <b>" + tname(t) + "</b> and averaged 15+ points over his career", logos: [t],
        ok: function (p) { return has(p, t) && /guard/i.test(p.pos) && p.gp && p.pts / p.gp >= 15; } }; }
  ];
  function makeQuestions(seed) {
    var rnd = B.seeded(seed), out = [], used = {}, tries = 0; dayTeams = {};
    while (out.length < N && tries++ < 400) {
      var k = Math.floor(rnd() * KINDS.length);
      if (used[k] && tries < 200) continue;
      var q = KINDS[k](rnd);
      if (!q || out.some(function (o) { return o.text === q.text; })) continue;
      var fits = D.players.filter(q.ok);
      if (fits.length < 10) continue;
      fits.sort(function (a, b) { return b.pop - a.pop || a.id - b.id; });     // best known first
      q.fits = fits; q.rank = {}; fits.forEach(function (p, i) { q.rank[p.id] = i; });
      used[k] = 1; out.push(q); (q.logos || []).forEach(function (t) { dayTeams[t] = 1; });
    }
    return out;
  }
  function pointsFor(q, p) {
    var i = q.rank[p.id];
    if (i == null) return 0;
    var n = q.fits.length;
    return Math.max(1, Math.round(1 + 99 * Math.pow(i / Math.max(1, n - 1), 0.8)));
  }

  // ------------------------------------------------------------ drawing
  function total() { return answers.reduce(function (s, a) { return s + (a ? a.pts : 0); }, 0); }
  function dots() {
    var h = '<div class="kr-dots">';
    for (var i = 0; i < N; i++) {
      var a = answers[i], c = a ? (a.pts ? (a.pts >= 80 ? "hot" : "ok") : "miss") : (i === qi ? "now" : "");
      h += '<span class="kr-dot ' + c + '">' + (a ? (a.pts || "&times;") : i + 1) + '</span>';
    }
    return h + '<span class="kr-total">' + total() + '<small> / ' + N * 100 + '</small></span></div>';
  }
  function head() {
    return '<div class="kr-head"><div class="gm-tabs kr-tabs"><button data-mode="daily" class="' + (mode === "daily" ? "on" : "") + '">Daily &middot; ' + esc(B.niceDay(DAY)) +
      '</button><button data-mode="practice" class="' + (mode === "practice" ? "on" : "") + '">Practice</button></div>' + dots() + '</div>';
  }
  function draw() {
    if (qi >= N) return drawEnd();
    var q = Q[qi];
    var logos = (q.logos || []).map(function (t) { return '<img src="' + esc(tlogo(t)) + '" alt="" loading="lazy">'; }).join("");
    root.innerHTML = head() +
      '<div class="kr-card kr-in"><div class="kr-qn">Question ' + (qi + 1) + ' of ' + N + '</div>' +
      (logos ? '<div class="kr-logos">' + logos + '</div>' : '') +
      '<div class="kr-q">Name a player who&hellip;<br><span>' + q.text + '</span></div>' +
      '<div class="kr-in-wrap"><input class="kr-input" type="text" autocomplete="off" spellcheck="false" placeholder="Type a player\u2019s name" aria-label="Your answer">' +
      '<div class="kr-sugg" role="listbox"></div></div>' +
      '<p class="kr-tip">' + q.fits.length + ' players fit. The less known yours is, the more it&rsquo;s worth.</p>' +
      '<button class="kr-skip" type="button">Give up on this one</button></div>';
    var inp = root.querySelector(".kr-input");
    if (matchMedia("(pointer: fine)").matches) inp.focus();
    bindInput(inp);
    root.querySelector(".kr-skip").onclick = function () { answer(null); };
    bindTabs();
  }
  function bindTabs() {
    root.querySelectorAll(".kr-tabs button").forEach(function (b) {
      b.onclick = function () { if (busy) return; start(b.getAttribute("data-mode")); };
    });
  }
  function bindInput(inp) {
    var box = root.querySelector(".kr-sugg"), list = [], sel = 0;
    function show() {
      var v = B.fold(inp.value).trim();
      if (v.length < 2) { box.innerHTML = ""; list = []; return; }
      var parts = v.split(/\s+/);
      list = D.players.filter(function (p) { return parts.every(function (w) { return p.fold.indexOf(w) >= 0; }); })
        .sort(function (a, b) { return (b.fold.indexOf(v) === 0) - (a.fold.indexOf(v) === 0) || b.pop - a.pop; }).slice(0, 8);
      sel = 0;
      box.innerHTML = list.map(function (p, i) {
        return '<button type="button" role="option" class="' + (i === sel ? "sel" : "") + '" data-i="' + i + '">' + esc(p.name) + '<small>' + p.from + '&ndash;' + p.to + '</small></button>';
      }).join("");
    }
    inp.addEventListener("input", show);
    inp.addEventListener("keydown", function (e) {
      if (!list.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
        box.querySelectorAll("button").forEach(function (b, i) { b.classList.toggle("sel", i === sel); });
      } else if (e.key === "Enter") { e.preventDefault(); answer(list[sel]); }
    });
    box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) answer(list[+b.getAttribute("data-i")]); });
  }

  // ------------------------------------------------------------ answering, and the animation after
  function answer(p) {
    if (busy || qi >= N) return;
    busy = true;
    var q = Q[qi], pts = p ? pointsFor(q, p) : 0;
    answers[qi] = { id: p ? p.id : null, name: p ? p.name : "", pts: pts };
    save();
    var card = root.querySelector(".kr-card"), n = q.fits.length, rank = p && q.rank[p.id] != null ? q.rank[p.id] : -1;
    var top = q.fits.slice(0, 5).map(function (f, i) {
      return '<li class="' + (p && f.id === p.id ? "me" : "") + '"><span>' + (i + 1) + '</span>' + esc(f.name) + '<b>' + pointsFor(q, f) + '</b></li>';
    }).join("");
    var verdict = !p ? "No answer" : pts ? (pts >= 90 ? "Deep cut!" : pts >= 70 ? "Obscure!" : pts >= 40 ? "Nice pick" : "Right, but well known") : "Doesn\u2019t fit";
    card.className = "kr-card kr-res " + (pts ? (pts >= 80 ? "hot" : "ok") : "miss");
    card.innerHTML = '<div class="kr-qn">Question ' + (qi + 1) + ' of ' + N + '</div>' +
      '<div class="kr-q small">' + q.text + '</div>' +
      (p ? '<div class="kr-you"><img src="' + esc(B.nbaFace(p.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'">' + esc(p.name) + '</div>' : '') +
      '<div class="kr-score"><span class="kr-num">0</span><small>points</small></div>' +
      '<div class="kr-verdict">' + verdict + '</div>' +
      '<div class="kr-meter"><i></i></div>' +
      '<div class="kr-rank">' + (rank >= 0 ? 'Your answer: <b>#' + (rank + 1) + '</b> best known of <b>' + n + '</b> right answers' : n + ' players fit this one') + '</div>' +
      '<div class="kr-toph">Most common answers</div><ol class="kr-top">' + top + '</ol>' +
      (rank >= 5 ? '<p class="kr-rare">The rarest right answer: <b>' + esc(q.fits[n - 1].name) + '</b> (100)</p>' : '') +
      '<button class="gm-btn kr-next" type="button">' + (qi + 1 < N ? "Next question" : "See your score") + '</button>';
    var num = card.querySelector(".kr-num"), bar = card.querySelector(".kr-meter i");
    if (pts && !REDUCE) burst(card, pts);
    roll(num, bar, pts, function () {
      root.querySelector(".kr-dots").outerHTML = dots();
      busy = false;
    });
    card.querySelector(".kr-next").onclick = function () { if (busy) return; qi++; draw(); };
  }
  function roll(num, bar, pts, done) {
    if (REDUCE || !pts) { num.textContent = pts; bar.style.width = pts + "%"; done(); return; }
    var t0 = null, dur = 900 + pts * 9;
    (function f(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      num.textContent = Math.round(pts * e); bar.style.width = (pts * e).toFixed(1) + "%";
      if (k < 1) requestAnimationFrame(f); else { num.parentNode.classList.add("pop"); done(); }
    })(performance.now());
  }
  function burst(card, pts) {           // gold sparks out of the score; more of them the rarer the answer
    var host = card.querySelector(".kr-score"), n = Math.round(6 + pts / 5);
    for (var i = 0; i < n; i++) {
      var s = document.createElement("i"); s.className = "kr-spark";
      var a = Math.random() * Math.PI * 2, r = 50 + Math.random() * (40 + pts);
      s.style.setProperty("--x", (Math.cos(a) * r).toFixed(0) + "px"); s.style.setProperty("--y", (Math.sin(a) * r).toFixed(0) + "px");
      s.style.animationDelay = (Math.random() * 0.5 + 0.2).toFixed(2) + "s";
      host.appendChild(s);
    }
  }

  // ------------------------------------------------------------ the end
  function drawEnd() {
    var sc = total();
    root.innerHTML = head() + '<div class="kr-card kr-end"><div class="kr-qn">' + (mode === "daily" ? "Today\u2019s score" : "Practice score") + '</div>' +
      '<div class="kr-score big pop"><span class="kr-num">' + sc + '</span><small>of ' + N * 100 + '</small></div>' +
      '<ul class="kr-sum">' + Q.map(function (q, i) {
        var a = answers[i];
        return '<li><span class="kr-sq">' + q.text + '</span><span class="kr-sa">' + (a && a.name ? esc(a.name) : "&mdash;") + '</span><b class="' + (a && a.pts ? (a.pts >= 80 ? "hot" : "ok") : "miss") + '">' + (a ? a.pts : 0) + '</b></li>';
      }).join("") + '</ul>' +
      '<div class="gm-row c"><button class="gm-btn kr-share" type="button">Share</button>' + (mode === "practice" ? '<button class="gm-btn ghost kr-again" type="button">New five</button>' : '<button class="gm-btn ghost kr-again" type="button">Practice</button>') + '</div></div>';
    bindTabs();
    root.querySelector(".kr-again").onclick = function () { start("practice", true); };
    root.querySelector(".kr-share").onclick = function () {
      var t = "NBA Krillion " + (mode === "daily" ? DAY : "practice") + ": " + sc + "/" + N * 100 + "\n" +
        answers.map(function (a) { return a && a.pts ? (a.pts >= 80 ? "\uD83D\uDFE8" : "\uD83D\uDFE9") : "\u2B1B"; }).join("") + "\nbradley-analytics.com/nba-krillion";
      if (navigator.share) navigator.share({ text: t }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { root.querySelector(".kr-share").textContent = "Copied"; });
    };
    if (mode === "daily" && !B.store("kr:sent:" + DAY)) {
      B.store("kr:sent:" + DAY, 1);
      B.askName().then(function (n) {
        return B.submit(GAME, DAY, { name: n, score: sc, extra: { answers: answers.map(function (a) { return a && a.pts ? a.pts : 0; }).join("-") } });
      }).then(board, function () {});
    }
  }
  function board() { B.renderBoard(document.getElementById("kr-board"), GAME, DAY, { cols: [["answers", "Points per question"]], format: function (s) { return String(Math.round(s)); } }); }

  // ------------------------------------------------------------ saving today's game on this device
  function save() { if (mode === "daily") B.store("kr:" + DAY, answers); }
  function start(m, fresh) {
    mode = m || "daily"; qi = 0; answers = [];
    if (mode === "daily") {
      Q = makeQuestions("krillion:" + DAY);
      var s = B.store("kr:" + DAY);
      if (s && s.length) { answers = s; qi = s.length; }
    } else Q = makeQuestions("krillion:p:" + Date.now() + (fresh ? Math.random() : ""));
    draw();
  }

  root.innerHTML = '<p class="kr-loading">Loading every player in NBA history&hellip;</p>';
  load().then(function () { start("daily"); board(); }, function () {
    root.innerHTML = '<p class="kr-loading">The players couldn\u2019t be loaded. Try again in a minute.</p>';
  });
})();
