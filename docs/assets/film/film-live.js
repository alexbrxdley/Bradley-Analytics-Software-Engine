/* Bradley Analytics Film Room: the LIVE GAME WINDOWS under a film (the same windows as the home page's live games,
   assets/live-strip.js). The film's own game -- everything film-analytics.js counted, up to the moment of the film on
   screen -- is written in ESPN's format (a scoreboard and a game summary), so every window works on it as it does on
   an NBA game: the score, the box score, the shot chart, the player cards, the leaders, the play-by-play... "Live"
   while the film is short of its end, and kept up as it plays.

   BAFilmLive.mount(host, opts): the windows, in `host`. opts = { result, data, teamName(k), teamLogo(k), color(k),
   nameOf(p), time() (the film's time now), id }. BAFilmLive.unmount(). */
(function () {
  "use strict";
  var cur = null;
  var CSS_V = "39", JS_V = "45";

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // the film's time -> a game clock (12-minute quarters, as the windows count them)
  function clockOf(e) {
    var Q = 720, per = Math.floor(e / Q) + 1, left = Math.max(0, Q - (e - (per - 1) * Q));
    if (per > 4) { per = 4; left = 0; }
    return { period: per, clock: Math.floor(left / 60) + ":" + pad(Math.floor(left % 60)) };
  }
  function tri(name) { return String(name || "TM").replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() || "TM"; }

  function build(o, t) {
    var R = typeof o.result === "function" ? o.result() : o.result, d = o.data, C = (window.BAFilmAnalytics || {}).court ? window.BAFilmAnalytics.court(d.meta.court) : { L: 84, W: 50 };
    var t0 = d.frames.length ? d.frames[0].t : 0, end = R.duration || 0, e = Math.max(0, Math.min(end, t - t0)), clk = clockOf(e);
    var live = e < end - 0.5, ids = { A: "1", B: "2" };
    var pl = R.players.filter(function (p) { return !p.minor && (p.team === "A" || p.team === "B"); });
    var byId = {}; pl.forEach(function (p) { byId[p.id] = p; });
    // each player's numbers up to now
    var Z = function () { return { pts: 0, reb: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0 }; };
    var S = {}, T = { A: Z(), B: Z() }, plays = [], score = { A: 0, B: 0 }, lines = { A: [0, 0, 0, 0], B: [0, 0, 0, 0] }, lead = { A: 0, B: 0 }, paint = { A: 0, B: 0 }, n = 0;
    pl.forEach(function (p) { S[p.id] = Z(); });
    var evs = R.events.filter(function (x) { return x.t != null && x.t - t0 <= e && !x.deleted; }).sort(function (a, b) { return a.t - b.t; });
    var who = function (id) { var p = byId[id]; return p ? o.nameOf(p) : "A player"; };
    var pid = function (id) { return byId[id] ? String(id) : null; };
    evs.forEach(function (x) {
      var tm = x.team, st = S[x.player], tt = T[tm]; if (!tt) return;
      var c = clockOf(x.t - t0), base = { id: "f" + (n++), period: { number: c.period }, clock: { displayValue: c.clock }, team: { id: ids[tm] } };
      var parts = [], text = "", type = "";
      if (x.type === "shot") {
        var three = !!x.three, ft = !!x.ft, val = ft ? 1 : three ? 3 : 2;
        if (ft) { tt.fta++; if (st) st.fta++; if (x.made) { tt.ftm++; if (st) st.ftm++; } }
        else { tt.fga++; if (st) st.fga++; if (three) { tt.tpa++; if (st) st.tpa++; } if (x.made) { tt.fgm++; if (st) st.fgm++; if (three) { tt.tpm++; if (st) st.tpm++; } } }
        if (x.made) {
          score[tm] += val; tt.pts += val; if (st) st.pts += val; lines[tm][c.period - 1] += val;
          if (!ft && !three && x.dist != null && x.dist < 8) paint[tm] += val;
          var other = tm === "A" ? "B" : "A"; lead[tm] = Math.max(lead[tm], score[tm] - score[other]);
        }
        var ast = x.made && x.assistedBy != null && byId[x.assistedBy] ? x.assistedBy : null;
        if (ast != null) { tt.ast++; if (S[ast]) S[ast].ast++; }
        parts = [{ athlete: { id: pid(x.player) } }].concat(ast != null ? [{ athlete: { id: String(ast) } }] : []);
        var ft2 = x.dist != null ? Math.round(x.dist) + "-foot " : "";
        text = who(x.player) + (x.made ? " makes " : " misses ") + (ft ? "free throw" : (ft2 + (three ? "three point jumper" : x.dist != null && x.dist < 5 ? "layup" : "jumper"))) + (ast != null ? " (" + who(ast) + " assists)" : "");
        type = ft ? "Free Throw" : three ? "Three Point Jump Shot" : "Jump Shot";
        var side = x.side || (x.x > 0 ? 1 : -1), coord = x.x != null && x.y != null ? { x: 25 + (side > 0 ? x.y : -x.y), y: Math.max(0, C.L / 2 - side * x.x) } : { x: -9999, y: -9999 };
        plays.push(Object.assign(base, { text: text, type: { text: type }, participants: parts, shootingPlay: true, scoringPlay: !!x.made, scoreValue: x.made ? val : 0,
          pointsAttempted: val, coordinate: coord, homeScore: score.A, awayScore: score.B }));
      } else if (x.type === "rebound") {
        tt.reb++; if (st) { st.reb++; st[x.off ? "oreb" : "dreb"]++; }
        plays.push(Object.assign(base, { text: who(x.player) + (x.off ? " offensive" : " defensive") + " rebound", type: { text: x.off ? "Offensive Rebound" : "Defensive Rebound" },
          participants: [{ athlete: { id: pid(x.player) } }], homeScore: score.A, awayScore: score.B }));
      } else if (x.type === "turnover") {
        tt.tov++; if (st) st.tov++;
        var by = x.by != null && byId[x.by] ? x.by : null;
        if (by != null) { var ot = byId[by].team; if (T[ot]) T[ot].stl++; if (S[by]) S[by].stl++; }
        plays.push(Object.assign(base, { text: who(x.player) + (by != null ? " bad pass (" + who(by) + " steals)" : " turnover"), type: { text: "Bad Pass Turnover" },
          participants: [{ athlete: { id: pid(x.player) } }].concat(by != null ? [{ athlete: { id: String(by) } }] : []), homeScore: score.A, awayScore: score.B }));
      }
    });
    function comp(k) {
      var home = k === "A";
      return { id: ids[k], homeAway: home ? "home" : "away", score: String(score[k]),
        team: { id: ids[k], abbreviation: tri(o.teamName(k)), name: o.teamName(k), shortDisplayName: o.teamName(k), location: "", logo: o.teamLogo(k) || "",
          color: String(o.color(k) || "#D4AF37").replace("#", "") },
        linescores: lines[k].slice(0, clk.period).map(function (v) { return { displayValue: String(v) }; }) };
    }
    var stState = { state: live ? "in" : "post", name: live ? "STATUS_IN_PROGRESS" : "STATUS_FINAL", shortDetail: live ? "Q" + clk.period + " " + clk.clock : "Final", detail: live ? "Q" + clk.period + " " + clk.clock : "Final" };
    var status = { type: stState, period: clk.period, displayClock: clk.clock };
    var pct = function (m, a) { return a ? String(Math.round(1000 * m / a) / 10) : "0"; };
    var minutes = function (p) {
      var on = (p.on || []).filter(function (fi) { return d.frames[fi] && d.frames[fi].t - t0 <= e; }).length;
      return String(Math.round(on / Math.max(1, d.meta.fps || 10) / 60));
    };
    var starters = {}; ["A", "B"].forEach(function (k) {
      pl.filter(function (p) { return p.team === k; }).sort(function (a, b) { return ((a.on || [])[0] || 1e9) - ((b.on || [])[0] || 1e9); }).slice(0, 5).forEach(function (p) { starters[p.id] = 1; });
    });
    var KEYS = ["minutes", "points", "fieldGoalsMade-fieldGoalsAttempted", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "freeThrowsMade-freeThrowsAttempted",
      "offensiveRebounds", "defensiveRebounds", "rebounds", "assists", "steals", "blocks", "turnovers", "fouls", "plusMinus"];
    var summary = {
      header: { id: o.id, competitions: [{ id: o.id, date: new Date().toISOString(), status: status, competitors: [comp("A"), comp("B")] }] },
      boxscore: {
        teams: ["A", "B"].map(function (k) {
          var x = T[k];
          return { team: { id: ids[k] }, statistics: [
            { name: "fieldGoalsMade-fieldGoalsAttempted", displayValue: x.fgm + "-" + x.fga }, { name: "fieldGoalPct", displayValue: pct(x.fgm, x.fga) },
            { name: "threePointFieldGoalsMade-threePointFieldGoalsAttempted", displayValue: x.tpm + "-" + x.tpa }, { name: "threePointFieldGoalPct", displayValue: pct(x.tpm, x.tpa) },
            { name: "freeThrowsMade-freeThrowsAttempted", displayValue: x.ftm + "-" + x.fta }, { name: "totalRebounds", displayValue: String(x.reb) },
            { name: "assists", displayValue: String(x.ast) }, { name: "totalTurnovers", displayValue: String(x.tov) }, { name: "steals", displayValue: String(x.stl) },
            { name: "blocks", displayValue: "0" }, { name: "pointsInPaint", displayValue: String(paint[k]) }, { name: "largestLead", displayValue: String(lead[k]) }] };
        }),
        players: ["A", "B"].map(function (k) {
          return { team: { id: ids[k] }, statistics: [{ keys: KEYS, athletes: pl.filter(function (p) { return p.team === k; }).map(function (p) {
            var x = S[p.id];
            return { starter: !!starters[p.id], athlete: { id: String(p.id), displayName: o.nameOf(p), shortName: o.nameOf(p), headshot: { href: o.photo(p) || "" },
              position: { abbreviation: p.num ? "#" + p.num : "" } },
              stats: [minutes(p), String(x.pts), x.fgm + "-" + x.fga, x.tpm + "-" + x.tpa, x.ftm + "-" + x.fta, String(x.oreb), String(x.dreb), String(x.reb), String(x.ast),
                String(x.stl), "0", String(x.tov), "0", "0"] };
          }) }] };
        })
      },
      plays: plays
    };
    return summary;
  }
  function board(o, t) {
    var s = build(o, t), c = s.header.competitions[0], today = new Date();
    return { leagues: [{ season: { year: today.getFullYear(), displayName: "Film Room" }, calendar: [today.toISOString().slice(0, 10)] }],
      events: [{ id: o.id, date: today.toISOString(), season: { type: 2 }, status: c.status,
        competitions: [{ id: o.id, competitors: c.competitors, status: c.status, notes: [],
          // (the newest play: the windows read the game again whenever it changes)
          situation: { lastPlay: { id: s.plays.length ? s.plays[s.plays.length - 1].id : "none" } } }] }] };
  }

  var MARKUP = '<section class="ls ls-film" id="live-strip" data-src="data/live/" aria-label="Live game windows">' +
    '<div class="ls-head"><span class="ls-head-l"><span class="ls-badge"><i></i><span>Live game windows</span></span><span class="ls-daypick"></span><span class="ls-sub"></span></span>' +
    '<span class="ls-hint"><span class="dk">Hover to pause · they follow the film as it plays</span><span class="tc">They follow the film as it plays</span></span></div>' +
    '<div class="ls-ticker"><div class="ls-ticker-track"></div></div><div class="ls-hl" hidden></div><div class="ls-viewport"><div class="ls-track"></div></div></section>';

  function mount(host, o) {
    unmount();
    cur = o;
    window.BA_LIVE_FILM = { json: function (url) {
      if (!cur) return {};
      var t = cur.time ? cur.time() : 0;
      if (/scoreboard/.test(url)) return board(cur, t);
      if (/summary/.test(url)) return build(cur, t);
      return {};
    } };
    if (!document.querySelector('link[href*="assets/live-strip.css"]')) {
      var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "assets/live-strip.css?v=" + CSS_V; document.head.appendChild(l);
    }
    host.innerHTML = MARKUP;
    var sc = document.createElement("script"); sc.src = "assets/live-strip.js?v=" + JS_V; sc.className = "ls-film-js"; document.body.appendChild(sc);
  }
  function unmount() {
    cur = null;
    var old = document.getElementById("live-strip"); if (old) old.id = "live-strip-old", old.remove();
    document.querySelectorAll("script.ls-film-js").forEach(function (x) { x.remove(); });
  }
  window.BAFilmLive = { mount: mount, unmount: unmount, build: build };
})();
