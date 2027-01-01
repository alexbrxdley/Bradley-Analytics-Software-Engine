/* The Reel Generator: an Instagram reel (9:16, 1080 x 1920, about a minute) of one player -- or one team -- from a game,
   built shot for shot like the Kyrie reel (assets/ba-reel-2.mp4). This picks the plays, gets the numbers and makes the
   video; assets/reel-scenes.js draws it.

   In order: his best play · LIVE SHOT CHARTS (the season's shots, that one pointed at) · the app, scrolling to the live
   windows, every one of them, with more of his plays above · a pass · LIVE TRACKING PASSING WEBS · a basket · the heat
   map and hex chart, its area pointed at · a play · the season trend and calendar, this game pointed at · a clutch play ·
   the clutch clock and archetype radar · SEARCH SHOTS BY AREA WITH DRAWING · a play from inside the circle · the team's
   two-man lineups (top eight) · a play · the three-, four- and five-man lineups · AND SO MUCH MORE · the coin, the site,
   the Instagram, and the app on the App Store and Google Play.

   Where the plays come from: the NBA's highlights on YouTube, this game's and the rest of his season's (library below): every
   indexed highlight video his team is in (assets/hl-index.js knows where each play is in it) and the single highlights the NBA
   and its teams post (/shorts). Each scene then points at that very play: its spot, its game, its date.

   Who can be picked: only those with a different real highlight for every one of the eight play spots -- seven baskets, one of
   them in the fourth quarter or overtime, and an assist. (When nobody has all eight yet, it says so, and offers a reel with the
   plays drawn.)

   The film, three ways:
     - the game's highlight video as a file you have (yours to use): one file, cut by itself -- the Highlight Index knows
       where each of his plays starts and ends; the crowd's loudest moment lands where the basket should; and Bradley
       Video Tracking keeps him in the upright frame. Its sound goes into the reel too;
     - your own clips, one a play, in order;
     - no film: each play is drawn, the shot from his spot to the rim. And "Watch it with the real highlights" plays the
       reel here with YouTube's own player in its place (YouTube's video can't be put in a file by a web page, and the
       NBA's footage isn't ours to hand out: that's the one thing the saved file leaves to you).

   BAReel.button(getGame, { pill, app }) */
(function () {
  "use strict";
  if (window.BAReel) return;
  var W = 720, H = 1280, FPS = 30, PHONE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent), K = PHONE ? 1 : 1.5;
  var GOLD = "#F5D370", GOLD2 = "#D4AF37", INK = "#0b0a0c";
  var API = ((window.BA_PUSH || {}).worker || "").replace(/\/+$/, "");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function img(u) {
    return new Promise(function (res) {
      if (!u) return res(null);
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { res(im); }; im.onerror = function () { res(null); };
      im.src = /^https:\/\/(a\.espncdn\.com|cdn\.nba\.com|www\.2kratings\.com)\//.test(u) && API ? API + "/img?u=" + encodeURIComponent(u) : u;
    });
  }
  function script(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function within(p, ms, dflt) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(dflt); }, ms); })]).catch(function () { return dflt; }); }

  // ------------------------------------------------------------ who can have a reel, and the plays for its eight spots
  function dist(x, y) { return Math.hypot(x, y - 52.5) / 10; }
  // (the Highlight Index keeps a clock as ESPN writes it, "8:13" or "17.1": the seconds left)
  function secs(c) { if (typeof c !== "string") return c || 0; var q = c.split(":"); return q.length > 1 ? +q[0] * 60 + +q[1] : +c || 0; }
  function timeOf(per, clk) { clk = secs(clk); return per <= 4 ? per * 720 - clk : 2880 + (per - 4) * 300 - clk; }
  function clockOf(s) { var t = s[0] || 0, per = s[7] || Math.min(4, Math.floor(t / 720) + 1), left = Math.max(0, timeOf(per, 0) - t); return Math.floor(left / 60) + ":" + ("0" + Math.floor(left % 60)).slice(-2); }
  // The single highlights the NBA and its teams post by themselves (their Shorts, found by the site's server minutes after
  // they go up: /shorts). One is a play's own when its title names him, says that kind of play, and it's the only basket
  // like that he made in the quarter of an hour before it was posted. Otherwise it's left out: never the wrong play.
  var SINGLES = {};
  var shortsP = null;
  function shortsAll() {
    if (!shortsP) { shortsP = fetch("/shorts").then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { return fetch("/data/shorts.json").then(function (r) { return r.json(); }); }).then(function (d) { return (d && d.items) || []; }).catch(function () { return []; }); setTimeout(function () { shortsP = null; }, 3e5); }
    return shortsP;
  }
  function singlesFor(g) {
    return fetch("/shorts").then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { return fetch("/data/shorts.json").then(function (r) { return r.json(); }); })
      .then(function (d) { SINGLES[g.id] = ((d && d.items) || []).filter(function (c) { return String(c.g) === String(g.id); }); }).catch(function () {});
  }
  function fits(k, s) {
    var d = dist(s[3], s[4]), x = s[9] || "";
    return k === "THREE" ? s[6] === 3 : k === "ALLEY-OOP" ? /alley/i.test(x) || (!x && d < 5) : k === "DUNK" || k === "POSTER" ? (x ? /dunk/i.test(x) : s[6] === 2 && d < 5) : k === "AND-ONE" ? d < 27 : k !== "BLOCK" && k !== "STEAL" && k !== "ASSIST";
  }
  function singleMap(g) {
    var m = {}, made = (g.shots || []).filter(function (s) { return s[5]; });
    (SINGLES[g.id] || []).forEach(function (c) {
      var x = " " + String(c.x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ") + " ", at = Date.parse(c.at) + 6e4;
      var L = made.filter(function (s) {
        if (!s[8] || !fits(c.k, s) || at - s[8] < 0 || at - s[8] > 22 * 6e4) return false;
        return nameOf(g, s[1]).split(/\s+/).some(function (w) { w = fold(w); return w.length > 2 && !/^(iii|jr|sr)$/.test(w) && x.indexOf(" " + w + " ") >= 0; });
      });
      if (L.length > 1) L = L.filter(function (s) { return at - s[8] < 7 * 6e4; });          // (they post within minutes: the one just before)
      if (L.length === 1) { var key = L[0][0] + ":" + L[0][1]; if (!m[key]) m[key] = { vid: c.id, up: 1, s: 0, e: c.d || 12, k: c.k === "DUNK" || c.k === "POSTER" ? "dunk" : c.k === "ALLEY-OOP" ? "oop" : "" }; }
    });
    return m;
  }
  function mine(who, id) { return who.kind === "team" ? who.ids[String(id)] : String(id) === who.id; }
  // ---- the season's highlights: every other game of these two teams with an indexed highlight video or single highlights
  // -> { away: [{ g, ix, side }], home: [...] }, newest first. side: which side the team was on in that game.
  function tri(t) { t = String(t || "").toUpperCase(); return TRI_NBA[t] || t; }
  function seasonOf(day) { var y = +String(day).slice(0, 4), m = +String(day).slice(4, 6); return m >= 9 ? y : y - 1; }
  function library(g) {
    var none = { away: [], home: [] }, load = window.BALive && window.BALive.full;
    if (!load) return Promise.resolve(none);
    return Promise.all([highlightsJson(), shortsAll(), script("/assets/hl-index.js?v=4", function () { return !!window.BAHLIndex; }).then(function () { return window.BAHLIndex.list(); }).catch(function () { return {}; })]).then(function (r) {
      var games = (r[0] && r[0].games) || {}, list = r[2] || {}, posted = {}, inx = {}, w = new Date(g.when || Date.now()), now = seasonOf(w.getFullYear() * 100 + w.getMonth() + 1 + "01"), want = {};
      r[1].forEach(function (c) { if (c.g) (posted[c.g] = posted[c.g] || []).push(c); });
      Object.keys(list).forEach(function (v) { var q = list[v]; if (q && q.g && q.m >= 2 && (!inx[q.g] || inx[q.g].m < q.m)) inx[q.g] = { vid: v, m: q.m }; });
      ["away", "home"].forEach(function (sd) {
        var T = tri(g[sd].tri), C = [];
        Object.keys(games).forEach(function (id) { var q = games[id]; if (id !== String(g.id) && q && (q.teams || []).map(tri).indexOf(T) >= 0 && seasonOf(q.day) === now && (inx[id] || posted[id])) C.push({ id: id, day: q.day, n: (inx[id] ? inx[id].m : 0) + (posted[id] ? 2 : 0) }); });
        Object.keys(posted).forEach(function (id) { if (!games[id] && id !== String(g.id) && (posted[id][0].t || []).map(tri).indexOf(T) >= 0) C.push({ id: id, day: String(posted[id][0].at).slice(0, 10).replace(/-/g, ""), n: 2 }); });
        // (the twelve with the most in them, the newest first among equals)
        C.sort(function (a, b) { return b.n - a.n || (a.day < b.day ? 1 : -1); }); C.slice(0, 12).forEach(function (q) { (want[q.id] = want[q.id] || []).push(sd); });
      });
      return Promise.all(Object.keys(want).map(function (id) {
        return within(Promise.all([load(id), inx[id] ? window.BAHLIndex.get(inx[id].vid) : null]), 9000, null).then(function (x) {
          if (!x || !x[0] || !x[0].shots) return; var og = x[0], ix = x[1] && x[1].plays && x[1].plays.length ? { vid: inx[id].vid, plays: x[1].plays } : null;
          SINGLES[og.id] = posted[id] || [];
          want[id].forEach(function (sd) { var T = tri(g[sd].tri), side = tri(og.home.tri) === T ? "home" : tri(og.away.tri) === T ? "away" : null; if (side) none[sd].push({ g: og, ix: ix, side: side }); });
        });
      })).then(function () { return none; });
    }).catch(function () { return none; });
  }
  // his plays in those games that have a highlight of their own
  function fromSeason(who, lib) {
    var out = [];
    ((lib && lib[who.side]) || []).forEach(function (L) {
      var w = who; if (who.kind === "team") { w = { kind: "team", ids: {} }; L.g.players.forEach(function (p) { if (p.team === L.side) w.ids[String(p.id)] = 1; }); }
      playsFor(L.g, w, L.ix).forEach(function (p) { if (p.real || p.one) { p.side = L.side; out.push(p); } });
    });
    return out;
  }
  // every play that could be his: his baskets, and the baskets he set up; with where it is in the highlight video, if it's in it
  function playsFor(g, who, ix) {
    var one = singleMap(g), out = [], real = ix ? ix.plays.filter(function (p) { return p.p && p.p[0] && p.k !== "ft"; }).map(function (p) { return { p: p, t: timeOf(p.per || 1, p.clk || 0) }; }) : [];
    var find = function (s) { var best = null, bd = 14; real.forEach(function (r) { if (String(r.p.p[0][0]) !== String(s[1]) && fold(r.p.p[0][1]) !== fold(nameOf(g, s[1]))) return; var d = Math.abs(r.t - s[0]); if (d < bd) { bd = d; best = r.p; } }); return best; };
    (g.shots || []).forEach(function (s) {
      if (!s[5]) return;
      var a = (g.assists || []).filter(function (q) { return String(q[1]) === String(s[1]) && q[3] === s[3] && q[4] === s[4]; })[0];
      if (mine(who, s[1])) out.push({ type: "score", shot: s, per: s[7] || 1, by: s[1], from: a ? a[0] : null, real: find(s), one: one[s[0] + ":" + s[1]], g: g, vid: ix && ix.vid });
      if (a && mine(who, a[0])) out.push({ type: "pass", shot: s, per: s[7] || 1, by: s[1], from: a[0], real: find(s), one: one[s[0] + ":" + s[1]], g: g, vid: ix && ix.vid });
    });
    return out;
  }
  function nameOf(g, id) { var p = (g.players || []).filter(function (q) { return String(q.id) === String(id); })[0]; return p ? p.name : ""; }
  // the eight spots, a different play in each: the best, one over the app, a pass, a basket, another, the clutch one, one from the circle, another
  // (lib: his season's highlights count too, and then every spot has to be a real one; tonight's come first among equals)
  function slotsOf(g, who, ix, lib) {
    var all = playsFor(g, who, ix); if (lib) all = all.filter(function (p) { return p.real || p.one; }).concat(fromSeason(who, lib)); else if (ix) all = all.filter(function (p) { return p.real; });
    if (all.length < 8) return null;
    var margin = function (g, t) { var h = 0, a = 0; (g.flow || []).forEach(function (f) { if (f[0] <= t) { h = f[1]; a = f[2]; } }); return Math.abs(h - a); };
    all.forEach(function (p) {
      var s = p.shot, d = dist(s[3], s[4]), k = (p.real || p.one || {}).k;
      p.late = p.per >= 4; p.big = (s[6] === 3 ? 3 : d < 5 ? 1.6 : 1) + (d > 27 ? 1.2 : 0) + (k === "dunk" ? 3 : k === "oop" ? 3.5 : 0) + (p.one ? 2.5 : 0);
      p.clutch = p.late ? 3 + 4 * (1 - Math.min(1, margin(p.g, s[0]) / 12)) + 3 * Math.max(0, (s[0] - 2400) / 480) : 0; p.v = p.big + p.clutch + (p.pop || 0) * 4; if (lib && p.g === g) { p.v += 2; p.big += 0.8; if (p.clutch) p.clutch += 1.5; }
    });
    var used = [], key = function (p) { return p.g.id + ":" + p.shot[0] + ":" + p.shot[1]; }, take = function (type, by, f) {
      var L = all.filter(function (p) { return p.type === type && used.indexOf(key(p)) < 0 && (!f || f(p)); }).sort(function (a, b) { return b[by] - a[by]; }); if (L[0]) used.push(key(L[0])); return L[0] || null;
    };
    var pass = take("pass", "big"), best = take("score", "v"), clutch = take("score", "clutch", function (p) { return p.late; }), circle = take("score", "big", function (p) { return dist(p.shot[3], p.shot[4]) > 14; }) || take("score", "big"),
      three = take("score", "big"), r = [best, take("score", "big"), pass, three, take("score", "big"), clutch, circle, take("score", "big")];
    return r.every(Boolean) ? r : null;
  }
  function eligible(g, ix, lib) {
    var out = [];
    ["away", "home"].forEach(function (sd) {
      var T = g[sd], ids = {}; (g.players || []).forEach(function (p) { if (p.team === sd) ids[String(p.id)] = 1; });
      var w = { kind: "team", side: sd, id: "team-" + sd, ids: ids, name: T.name || T.tri, short: T.name || T.tri, p: { pts: T.score, reb: 0, ast: 0 }, sub: T.score + " points \u00b7 the whole team" };
      w.slots = slotsOf(g, w, ix, lib); if (w.slots) { if (lib) w.tonight = slotsOf(g, w, ix); out.push(w); }
    });
    var P = []; (g.players || []).forEach(function (p) {
      var w = { kind: "player", side: p.team, id: String(p.id), name: p.name, short: p.short || p.name, p: p, sub: (p.pts || 0) + " PTS \u00b7 " + (p.reb || 0) + " REB \u00b7 " + (p.ast || 0) + " AST" };
      w.slots = slotsOf(g, w, ix, lib); if (w.slots) { if (lib) w.tonight = slotsOf(g, w, ix); P.push(w); }
    });
    P.sort(function (a, b) { return (b.p.pts || 0) - (a.p.pts || 0); });
    return P.concat(out);
  }

  // ------------------------------------------------------------ the game's highlight video, cut into its plays
  // (the Highlight Index: assets/hl-index.js -- every play of the NBA's highlight video, who and what, its start and end)
  var hlJson = null;
  function highlightsJson() {
    if (!hlJson) { hlJson = Promise.all([fetch("/data/highlights.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).catch(function () { return {}; }), fetch("/highlights").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })]).then(function (r) { var d = r[0] || {}; d.games = Object.assign({}, (r[1] || {}).games, d.games || {}); return d; }); setTimeout(function () { hlJson = null; }, 60e3); }
    return hlJson;
  }
  function indexFor(g) {
    return highlightsJson().then(function (d) {
      var v = d && d.games && d.games[g.id]; if (!v || !v.id) return null;
      return script("/assets/hl-index.js?v=4", function () { return !!window.BAHLIndex; }).then(function () { return window.BAHLIndex.get(v.id); })
        .then(function (ix) { return ix && ix.plays && ix.plays.length ? { vid: v.id, plays: ix.plays } : null; });
    }).catch(function () { return null; });
  }
  // ------------------------------------------------------------ the season (the NBA's numbers through the site's server)
  function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, ""); }
  var TRI_NBA = { GS: "GSW", NY: "NYK", SA: "SAS", NO: "NOP", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BKN: "BKN" };
  function season(g, who) {
    var team = g[who.side];
    return script("/assets/dash/nba.js?v=1", function () { return window.BADash && window.BADash.nba; }).then(function () {
      var N = window.BADash.nba, S = N.currentSeason ? N.currentSeason() : null;
      return N.staticData().then(function (st) {
        var tri = TRI_NBA[team.tri] || team.tri, tm = (st.teams || []).filter(function (t) { return t.abbreviation === tri; })[0], idOf = function (nm) { var p = st.players.filter(function (q) { return fold(q.full_name) === fold(nm); }); return (p.filter(function (q) { return q.is_active; })[0] || p[0] || {}).id; };
        var isT = who.kind === "team", tid = tm ? tm.id : 0, pid = isT ? 0 : idOf(who.name), out = { season: S, teamFull: tm && tm.full_name, pid: pid, tid: tid, byId: {} };
        if (!isT && !pid) throw new Error("no id");
        // (the passing web of a team: whoever set up the most baskets tonight)
        var lead = isT ? (g.players || []).filter(function (p) { return p.team === who.side; }).sort(function (a, b) { return (b.ast || 0) - (a.ast || 0); })[0] : null, passer = isT ? lead && idOf(lead.name) : pid;
        if (lead) out.passer = { id: String(passer), name: lead.name, last: lastName(lead.name) };
        var c = function (ep, kw) { return within(N.call(ep, kw), 12000, null); }, logs = function (kw) { return c(isT ? "teamgamelogs" : "playergamelogs", Object.assign(isT ? { team_id_nullable: tid, season_nullable: S } : { player_id_nullable: pid, season_nullable: S }, kw || {})); };
        var lu = function (n) { return tid ? c("teamdashlineups", { team_id: tid, group_quantity: n, season: S, measure_type_detailed_defense: "Advanced", per_mode_detailed: "Totals" }) : null; };
        return Promise.all([c("shotchartdetail", { team_id: isT ? tid : 0, player_id: pid || 0, season_nullable: S, context_measure_simple: "FGA" }), passer ? c("playerdashptpass", { team_id: tid, player_id: passer, season: S, per_mode_simple: "Totals" }) : null, logs(), lu(2), lu(3), lu(4), lu(5), logs({ period_nullable: "1" }), logs({ period_nullable: "2" }), logs({ period_nullable: "3" }), logs({ period_nullable: "4" }), isT ? null : c("commonteamroster", { team_id: tid, season: S })]).then(function (r) {
          var rows = function (x, name, i) { return x ? (x.sets && x.sets[name]) || (x.frames && x.frames[i || 0]) || [] : []; };
          rows(r[11], "CommonTeamRoster").forEach(function (q) { if (String(q.PLAYER_ID) === String(pid)) out.num = String(q.NUM); });
          out.shots = rows(r[0], "Shot_Chart_Detail").map(function (s) { return { x: +s.LOC_X, y: +s.LOC_Y + 52.5, made: +s.SHOT_MADE_FLAG, v: /3PT/.test(s.SHOT_TYPE) ? 3 : 2, per: +s.PERIOD, min: +s.MINUTES_REMAINING }; }).filter(function (s) { return s.y < 420; });
          // the league from each area, to compare
          var Z = {}, ZK = { "Left Corner 3": "lc", "Right Corner 3": "rc", "In The Paint (Non-RA)": "pt", "Restricted Area": "pt" }; rows(r[0], "LeagueAverages", 1).forEach(function (q) { var b = q.SHOT_ZONE_BASIC, a = String(q.SHOT_ZONE_AREA || ""), k = ZK[b] || (/Above/.test(b) ? (/\(LC\)|\(L\)/.test(a) ? "lw" : /\(RC\)|\(R\)/.test(a) ? "rw" : /\(C\)/.test(a) ? "tk" : null) : /Mid/.test(b) ? (/\(L/.test(a) ? "lm" : /\(R/.test(a) ? "rm" : null) : null); if (!k) return; var o = Z[k] || (Z[k] = [0, 0]); o[0] += +q.FGM; o[1] += +q.FGA; }); out.zones = {}; Object.keys(Z).forEach(function (k) { if (Z[k][1]) out.zones[k] = Z[k][0] / Z[k][1]; });
          out.passes = rows(r[1], "PassesMade").map(function (x) { var nm = String(x.PASS_TO || "").split(", ").reverse().join(" "); return { id: String(x.PASS_TEAMMATE_PLAYER_ID), name: nm, last: lastName(nm), n: +x.PASS, ast: +x.AST, fgm: +x.FGM, fga: +x.FGA }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
          var log = function (x) { return (x && x.frames[0] || []).map(function (q) { return { date: new Date(String(q.GAME_DATE).slice(0, 10) + "T12:00:00"), pts: +q.PTS, reb: +q.REB, ast: +q.AST, fgm: +q.FGM, fga: +q.FGA, pm: +q.PLUS_MINUS }; }).filter(function (q) { return !isNaN(q.date); }).sort(function (a, b) { return a.date - b.date; }); };
          out.log = log(r[2]); out.quarters = {}; [1, 2, 3, 4].forEach(function (q) { var L = log(r[6 + q]); if (!L.length) return; var sum = function (k) { return L.reduce(function (s, x) { return s + (x[k] || 0); }, 0); }; out.quarters[q] = { pts: sum("pts") / L.length, fgp: sum("fga") ? sum("fgm") / sum("fga") : 0, pm: sum("pm") / L.length, games: L.map(function (x) { return x.pts; }) }; });
          var note = function (id, nm) { if (!out.byId[id]) { var f = st.players.filter(function (p) { return String(p.id) === id; })[0], full = f ? f.full_name : nm; out.byId[id] = { id: id, name: full, last: lastName(full) }; } };
          var lin = function (x) { return rows(x, "Lineups", 1).map(function (q) { var ids = String(q.GROUP_ID || "").split("-").filter(Boolean), nm = String(q.GROUP_NAME || "").split(" - "); ids.forEach(function (id, i) { note(id, nm[i]); }); return { ids: ids, names: nm, min: +q.MIN, net: q.NET_RATING != null ? +q.NET_RATING : +q.PLUS_MINUS / Math.max(1, +q.MIN) * 48 }; }).filter(function (q) { return q.min > 0; }); };
          out.l2 = lin(r[3]); var mins = {}; out.l2.forEach(function (q) { q.ids.forEach(function (id) { mins[id] = (mins[id] || 0) + q.min; }); });
          out.top8 = Object.keys(mins).sort(function (a, b) { return (b === String(pid) ? 1e9 : mins[b]) - (a === String(pid) ? 1e9 : mins[a]); }).slice(0, 8).map(function (id) { return out.byId[id]; });
          // the best of the ones that have really played together (his own, for a player)
          ["l3", "l4", "l5"].forEach(function (k, i) { var L = lin(r[4 + i]); if (!isT) { var H0 = L.filter(function (q) { return q.ids.indexOf(String(pid)) >= 0; }); if (H0.length) L = H0; } L.sort(function (a, b) { return b.min - a.min; }); L = L.slice(0, Math.max(2, Math.min(8, Math.ceil(L.length * 0.25)))); L.sort(function (a, b) { return b.net - a.net; }); L.forEach(function (q) { var j = q.ids.indexOf(String(pid)); if (j > 0) { q.ids.unshift(q.ids.splice(j, 1)[0]); q.names.unshift(q.names.splice(j, 1)[0]); } }); out[k] = L; });
          return out;
        });
      });
    });
  }
  function lastName(n) { var w = String(n || "").split(" ").filter(function (x) { return !/^(Jr\.?|Sr\.?|II|III|IV)$/.test(x); }); return w[w.length - 1] || ""; }
  // the radar: where his season numbers rank among the league's (ESPN's season numbers, assets/award-races.js)
  function radar(who) {
    if (who.kind === "team") return Promise.resolve(null);
    return script("/assets/award-races.js?v=2", function () { return window.BARaces && window.BARaces.players; }).then(function () { return window.BARaces.players(); }).then(function (rows) {
      var mx = rows.reduce(function (m, r) { return Math.max(m, r.gp || 0); }, 0), pool = rows.filter(function (r) { return r.gp >= mx * 0.4 && r.min >= 12; });
      var me = rows.filter(function (r) { return fold(r.name) === fold(who.name); })[0]; if (!me) return null;
      var pr = function (k) { var v = me[k] || 0, below = pool.filter(function (r) { return (r[k] || 0) < v; }).length; return below / Math.max(1, pool.length); };
      return { ax: [["Scoring", pr("pts")], ["Playmaking", pr("ast")], ["Rebounding", pr("reb")], ["Defense", (pr("stl") + pr("blk")) / 2], ["Efficiency", pr("fgp")]], dots: rows.map(function (r) { return r.pts || 0; }), v: me.pts };
    }).catch(function () { return null; });
  }

  // his season on Basketball Reference (docs/data/bbref/, scripts/fetch_sources.py), once it's been read: shown in the reel with its name
  function bbref(g, who) {
    if (who.kind === "team") return Promise.resolve(null);
    var w = new Date(g.when || Date.now()), y = w.getFullYear() - (w.getMonth() < 8 ? 1 : 0);
    return fetch("/data/bbref/" + y + "-" + String((y + 1) % 100).padStart(2, "0") + ".json").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      var k = d && Object.keys(d.adv || {}).filter(function (n) { return fold(n) === fold(who.name); })[0]; return k ? d.adv[k] : null;
    }).catch(function () { return null; });
  }

  // ------------------------------------------------------------ everything the scenes need, in one place
  function bright(hex, min) { var n = parseInt(String(hex || "#D4AF37").replace("#", ""), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255], L = function () { return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }, i = 0; while (L() < min && i++ < 30) c = c.map(function (v) { return v + (255 - v) * 0.06 + 2; }); return "#" + c.map(function (v) { return ("0" + Math.min(255, Math.round(v)).toString(16)).slice(-2); }).join(""); }
  function gather(g, who, set) {
    var team = g[who.side], opp = g[who.side === "home" ? "away" : "home"], face = function (id) { return img("https://cdn.nba.com/headshots/nba/latest/260x190/" + id + ".png"); };
    return Promise.all([window.BAReelScenes.fonts(), who.kind === "team" ? img(team.logo) : img(who.p.img), img(g.away.logo), img(g.home.logo), img("/assets/icon-512.png"), null, within(season(g, who), 30000, null), within(radar(who), 9000, null), within(bbref(g, who), 6000, null)]).then(function (r) {
      set(0.07); var sea = r[6] || {}; sea.bbref = r[8]; var rad = r[7], need = {}, heads = {};
      (sea.passes || []).concat(sea.top8 || [], sea.passer ? [sea.passer] : []).forEach(function (p) { need[p.id] = p; }); ["l3", "l4", "l5"].forEach(function (k) { var L = (sea[k] || [])[0]; if (L) L.ids.forEach(function (id) { need[id] = sea.byId[id]; }); });
      var small = (g.players || []).filter(function (p) { return p.team === who.side; }).slice(0, 14);
      return Promise.all(Object.keys(need).map(function (id) { return within(face(id), 7000, null).then(function (im) { if (need[id]) need[id].img = im; if (sea.byId && sea.byId[id]) sea.byId[id].img = im; }); }).concat(small.map(function (p) { return within(img(p.img), 7000, null).then(function (im) { heads[p.id] = im; }); }))).then(function () {
        var S = sea.season || (function () { var d = new Date(g.when || Date.now()), y = d.getFullYear() - (d.getMonth() < 8 ? 1 : 0); return y + "-" + String((y + 1) % 100).padStart(2, "0"); })(), full = sea.teamFull || team.name || team.tri;
        // (the season can't be reached: the game's own shots stand in, and the scenes that need the season are left out)
        if (!sea.shots || !sea.shots.length) sea.shots = (g.shots || []).filter(function (s) { return mine(who, s[1]); }).map(function (s) { return { x: s[3], y: s[4], made: s[5], v: s[6], per: s[7] }; });
        if (!(sea.passes || []).length) { var by = {}; (g.assists || []).forEach(function (a) { if (mine(who, a[0])) by[a[1]] = (by[a[1]] || 0) + 1; }); sea.passes = Object.keys(by).map(function (id) { return { id: id, name: nameOf(g, id), n: by[id], ast: by[id], img: heads[id] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5); }
        if (!sea.quarters || !Object.keys(sea.quarters).length) { sea.quarters = {}; [1, 2, 3, 4].forEach(function (q) { var L = (g.shots || []).filter(function (s) { return mine(who, s[1]) && Math.min(4, s[7] || 1) === q; }), m = L.filter(function (s) { return s[5]; }); sea.quarters[q] = { pts: m.reduce(function (z, s) { return z + s[6]; }, 0), fgp: L.length ? m.length / L.length : 0, pm: 0 }; }); }
        if (rad) { sea.radar = rad.ax; sea.dots = rad.dots; sea.scoring = { v: rad.v }; }
        var won = team.score > opp.score, line = Math.max(team.score, opp.score) + "-" + Math.min(team.score, opp.score) + " \u00b7 vs " + opp.tri, c = bright(team.color && /^#?[0-9a-f]{6}$/i.test(team.color) ? team.color : "#D4AF37", 0.17), oc = bright(opp.color && /^#?[0-9a-f]{6}$/i.test(opp.color) ? opp.color : "#c9ced4", 0.17), colors = {}; colors[who.side] = bright(c, 0.24); colors[who.side === "home" ? "away" : "home"] = bright(oc, 0.24);
        return { g: g, side: who.side, color: c, bright: bright(c, 0.32), colors: colors, date: new Date(g.when || Date.now()), won: won, teamFull: full, sea: sea,
          who: { kind: who.kind, id: who.id, num: sea.num, nba: sea.pid, p: who.p, pts: who.p.pts, name: who.name, short: who.short, last: who.kind === "team" ? who.name : lastName(who.name), sub: who.kind === "team" ? "Team" : full, season: S, photo: r[1], logo: who.kind === "team" ? null : (who.side === "home" ? r[3] : r[2]) },
          plays: who.slots.map(function (p, i) { var s = p.shot, d = Math.round(dist(s[3], s[4])), G = p.g || g, own = G === g, by = nameOf(G, p.by), sd = own ? who.side : p.side, t1 = G[sd], t2 = G[sd === "home" ? "away" : "home"], line = Math.max(t1.score, t2.score) + "-" + Math.min(t1.score, t2.score) + " \u00b7 vs " + t2.tri; return { date: new Date(G.when || Date.now()), won: t1.score > t2.score, shot: s, per: p.per, clock: clockOf(s), res: line, pass: p.type === "pass" || (i === 2 && p.from), real: p.real, line: p.type === "pass" ? lastName(nameOf(G, p.from)) + " to " + lastName(by) + " \u00b7 " + (s[6] === 3 ? "3PT" : d < 5 ? "at the rim" : d + " ft") : lastName(by) + " \u00b7 " + (s[6] === 3 ? d + " ft three" : d < 5 ? "at the rim" : d + " ft jumper"), when: (p.per > 4 ? "OT" : "Q" + p.per) + " \u00b7 " + clockOf(s) + " \u00b7 vs " + t2.tri }; }),
          pics: { logo: { away: r[2], home: r[3] }, coin: r[4], banner: r[5], heads: heads } };
      });
    });
  }

  // ------------------------------------------------------------ the film: files of yours, cut and framed for the reel
  // one file and the game's index: his plays are found in it. More than one: a clip a play, in order.
  function filmFrom(files, plays, note) {
    if (!files || !files.length) return Promise.resolve(null);
    return clipEls(files).then(function (els) {
      els = els.filter(Boolean); if (!els.length) throw new Error("Your browser can't play that file. An MP4 works everywhere.");
      var whole = els.length === 1 && plays.some(function (p) { return p.real; }), F = { cuts: [], els: els, audio: null };
      if (els.length === 1 && !whole && els[0].duration > 60) throw new Error("This game's highlight video isn't indexed yet, so one long file can't be cut by itself. Add eight clips, one for each play.");
      // (a different cut of the game than the one that was indexed: its plays wouldn't be where the index says)
      if (whole && plays.some(function (p) { return p.real && p.real.s + 1 > els[0].duration; })) throw new Error("That file is shorter than this game's highlight video, so its plays can't be found in it. Add the full highlight video, or eight clips.");
      return sound(files, whole).then(function (au) {
        F.audio = au;
        for (var i = 0; i < 8; i++) {
          var p = plays[i], v = whole ? els[0] : els[i]; if (!v || (whole && !p.real)) { F.cuts.push(null); continue; }
          F.cuts.push({ v: v, el: whole ? 0 : i, s: whole ? p.real.s : 0, e: whole ? Math.min(p.real.e, v.duration) : v.duration, cx: [] });
        }
        return F;
      });
    });
  }
  function sound(files, whole) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!AC) return Promise.resolve([]);
    return Promise.all(files.slice(0, whole ? 1 : 8).map(function (f) { if (f.size > 7e8) return null; return f.arrayBuffer().then(function (b) { return new AC(2, 44100, 44100).decodeAudioData(b); }).catch(function () { return null; }); }));
  }
  // when the crowd is loudest between a and b (seconds): the moment of the play
  function pop(buf, a, b) {
    if (!buf) return null; var d = buf.getChannelData(0), sr = buf.sampleRate, st = 0.1, best = null, bv = 0, run = 0;
    for (var t = a; t < b - st; t += st) { var s = 0, n = 0; for (var i = Math.floor(t * sr), e = Math.min(d.length, i + st * sr); i < e; i += 6) { s += d[i] * d[i]; n++; } s = Math.sqrt(s / Math.max(1, n)); run = 0.72 * run + 0.28 * s; if (run > bv) { bv = run; best = t; } }
    return best;
  }
  // each play's cut: ending just after its loudest moment (the broadcast shows replays after that: not those)
  function cutTo(F, draw) {
    draw.plays.forEach(function (p) {
      var c = F.cuts[p.slot]; if (!c) return; var len = c.e - c.s, live = c.s + Math.min(len, Math.max(p.dur, len * 0.62)), m = pop(F.audio && F.audio[c.el], c.s, live);
      c.at = m != null ? m - p.dur * 0.62 : c.s + len * 0.55 - p.dur * 0.6; c.at = Math.max(c.s, Math.min(c.at, Math.max(c.s, c.e - p.dur - 0.05)));
    });
  }
  function seek(v, t) { return new Promise(function (res) { if (Math.abs(v.currentTime - t) < 0.004 && v.readyState >= 2) return res(); var done = false, fin = function () { if (done) return; done = true; v.removeEventListener("seeked", fin); res(); }; v.addEventListener("seeked", fin); v.currentTime = t; setTimeout(fin, 900); }); }
  // an upright frame shows a third of a wide picture: which third, through each play. The tracking engine finds the floor,
  // the ten and the ball; the frame stays with him (his number, once it's read), else with the ball, gliding
  function frameIt(F, draw, who, g, prog) {
    var wide = draw.plays.filter(function (p) { var c = F.cuts[p.slot]; return c && !(p.box[2] / p.box[3] > 1) && c.v.videoWidth / c.v.videoHeight > 1; }); if (!wide.length || !window.Worker || !window.OffscreenCanvas) return Promise.resolve();
    return script("/assets/film/ba-track.js?v=13", function () { return !!window.BATrack; }).then(function () { return within(window.BATrack.engine({ wide: true, fps: 5 }), 60000, null); }).then(function (E) {
      if (!E) return; var i = 0, num = who.num, n = 0, tot = wide.reduce(function (s, p) { return s + Math.ceil(p.dur * 5) + 1; }, 0);
      var one = function (msg, tr) { return new Promise(function (res) { E.w.onmessage = function (e) { var m = e.data || {}; if (m.type === "result" || m.type === "error") res(m); }; E.w.postMessage(msg, tr || []); setTimeout(function () { res({}); }, 6000); }); };
      return wide.reduce(function (pr, p) {
        return pr.then(function () {
          var c = F.cuts[p.slot], k = Math.min(1, 1280 / c.v.videoWidth), list = [], steps = Math.ceil(p.dur * 5) + 1, j = 0; E.w.postMessage({ type: "reset", auto: true, fps: 5 });
          return (function next() {
            if (j >= steps) { c.cx = glide(list); return; }
            var t = j++ / 5; return seek(c.v, c.at + t).then(function () { return createImageBitmap(c.v, { resizeWidth: Math.round(c.v.videoWidth * k), resizeHeight: Math.round(c.v.videoHeight * k) }); }).then(function (bm) { return one({ type: "frame", bitmap: bm, i: i++, t: t, fw: 1000, fh: 562 }, [bm]); }).then(function (m) {
              prog(++n / tot); var w = c.v.videoWidth * k, x = null, P = (m.P || []).filter(function (q) { return m.T && m.T[q[0]] && m.T[q[0]] !== "ref"; }), him = num && P.filter(function (q) { return m.N && m.N[q[0]] === String(num); })[0];
              if (him) x = (him[1] + him[3]) / 2 / w; if (m.B) x = x == null ? m.B[0] / w : 0.6 * x + 0.4 * m.B[0] / w; if (x == null && P.length) { var xs = P.map(function (q) { return (q[1] + q[3]) / 2 / w; }).sort(function (a, b) { return a - b; }); x = xs[xs.length >> 1]; } list.push([t, x]); return next();
            });
          })();
        });
      }, Promise.resolve());
    }).catch(function () {});
  }
  function glide(L) { var last = null; L.forEach(function (q) { if (q[1] == null) q[1] = last; else last = q[1]; }); last = null; for (var i = L.length - 1; i >= 0; i--) { if (L[i][1] == null) L[i][1] = last == null ? 0.5 : last; else last = L[i][1]; } for (var k = 0; k < 6; k++) L = L.map(function (q, i) { var a = L[Math.max(0, i - 1)][1], b = L[Math.min(L.length - 1, i + 1)][1]; return [q[0], (a + 2 * q[1] + b) / 4]; }); return L; }
  function clipper(F) {
    return function (slot, t) {
      var c = F && F.cuts[slot]; if (!c || !c.v.videoWidth || c.at == null) return null; var x = 0.5, L = c.cx; if (L && L.length) { x = L[L.length - 1][1]; for (var i = 1; i < L.length; i++) if (t < L[i][0]) { var f = (t - L[i - 1][0]) / (L[i][0] - L[i - 1][0]); x = L[i - 1][1] + (L[i][1] - L[i - 1][1]) * Math.max(0, f); break; } }
      return { src: c.v, w: c.v.videoWidth, h: c.v.videoHeight, cx: x };
    };
  }
  // the picture for time t ready in its video element (the reel is drawn frame by frame: nothing has to play in time)
  function ready(F, draw, t) { if (!F) return null; var p = null; draw.plays.forEach(function (q) { if (t >= q.at - 0.21 && t < q.at + q.dur + 0.01) p = q; }); var c = p && F.cuts[p.slot]; if (!c || c.at == null) return null; return seek(c.v, Math.min(c.e - 0.03, c.at + Math.max(0, t - p.at))); }
  // the reel's sound: each play's own, faded in and out; quiet under the charts
  // the highlights' own sound where they play (their file's), over the reel's own beat (reel-music.js)
  function soundtrack(F, draw, beat) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!AC) return Promise.resolve(null);
    var ac = new AC(2, Math.ceil(draw.total * 44100), 44100), n = 0, film = !!(F && F.audio && F.audio.some(Boolean));
    if (film) { draw.plays.forEach(function (p) { var c = F.cuts[p.slot], b = c && F.audio[c.el]; if (!b || c.at == null) return; var s = ac.createBufferSource(), v = ac.createGain(), full = p.box[2] > 700 ? 1 : 0.45, tail = p.box[2] > 700 ? 1.6 : 0.2, d = Math.min(p.dur + tail, b.duration - c.at); s.buffer = b; s.connect(v); v.connect(ac.destination); v.gain.setValueAtTime(0, p.at); v.gain.linearRampToValueAtTime(full, p.at + 0.12); v.gain.setValueAtTime(full, p.at + p.dur - 0.05); v.gain.linearRampToValueAtTime(0, p.at + d); s.start(p.at, Math.max(0, c.at), d); n++; p.heard = true; }); }
    return (beat === false ? Promise.resolve() : script("/assets/reel-music.js?v=1", function () { return !!window.BAReelMusic; }).then(function () { window.BAReelMusic.make({ total: draw.total, starts: draw.starts, plays: draw.plays }, ac, ac.destination, film); n++; }).catch(function () {}))
      .then(function () { return n ? ac.startRendering().catch(function () { return null; }) : null; });
  }

  // ------------------------------------------------------------ making the video
  // fast: drawn frame by frame and encoded to MP4 (WebCodecs), far faster than real time
  function encodeFast(draw, onProgress, F, snd) {
    if (!window.VideoEncoder || !window.VideoFrame) return Promise.reject(new Error("no encoder"));
    var OW = Math.round(W * K), OH = Math.round(H * K);
    return script("/assets/vendor/mp4-muxer.js?v=1", function () { return !!window.Mp4Muxer; }).then(function () {
      var cfgs = [["avc1.640028", K > 1 ? 10e6 : 5e6], ["avc1.4d0028", K > 1 ? 10e6 : 5e6], ["avc1.42e028", 6e6]].map(function (q) { return { codec: q[0], width: OW, height: OH, bitrate: q[1], framerate: FPS, avc: { format: "avc" } }; });
      var pickCfg = cfgs.reduce(function (p, c) { return p.then(function (got) { return got || VideoEncoder.isConfigSupported(c).then(function (s) { return s && s.supported ? c : null; }, function () { return null; }); }); }, Promise.resolve(null));
      var acfg = { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 2, bitrate: 160000 }, pickA = snd && window.AudioEncoder ? AudioEncoder.isConfigSupported(acfg).then(function (s) { return s && s.supported; }, function () { return false; }) : Promise.resolve(false);
      return Promise.all([pickCfg, pickA]).then(function (ok) {
        if (!ok[0]) throw new Error("no h264");
        var opt = { target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: "avc", width: OW, height: OH }, fastStart: "in-memory" }; if (ok[1]) opt.audio = { codec: "aac", sampleRate: 44100, numberOfChannels: 2 };
        var target = opt.target, mux = new Mp4Muxer.Muxer(opt), err = null, enc = new VideoEncoder({ output: function (ch, meta) { mux.addVideoChunk(ch, meta); }, error: function (e) { err = e; } });
        enc.configure(ok[0]);
        var aud = ok[1] ? sing(mux, acfg, snd) : Promise.resolve(), cv = document.createElement("canvas"); cv.width = OW; cv.height = OH; var c = cv.getContext("2d"); c.imageSmoothingQuality = "high";
        var n = Math.round(draw.total * FPS), i = 0;
        var step = function () {
          if (err) return Promise.reject(err); if (i >= n) return Promise.resolve();
          return Promise.resolve(ready(F, draw, i / FPS)).then(function () {
            c.setTransform(K, 0, 0, K, 0, 0); draw(c, i / FPS);
            var vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close(); i++;
            if (i % 5 === 0) onProgress(i / n);
          }).then(function () { return enc.encodeQueueSize > 5 || i % 4 === 0 ? new Promise(function (r) { (function w() { if (enc.encodeQueueSize > 5) setTimeout(w, 4); else setTimeout(r, 0); })(); }) : null; });
        };
        // (a loop, not a chain: two thousand frames of promises would pile up)
        return (async function () { while (i < n) await step(); await aud; await enc.flush(); mux.finalize(); return new Blob([target.buffer], { type: "video/mp4" }); })();
      });
    });
  }
  function sing(mux, cfg, buf) {
    var e = null, enc = new AudioEncoder({ output: function (ch, meta) { mux.addAudioChunk(ch, meta); }, error: function (x) { e = x; } }); enc.configure(cfg); var L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L, N = 4410;
    return (async function () { for (var i = 0; i < L.length && !e; i += N) { var m = Math.min(N, L.length - i), d = new Float32Array(m * 2); d.set(L.subarray(i, i + m), 0); d.set(R.subarray(i, i + m), m); var a = new AudioData({ format: "f32-planar", sampleRate: 44100, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(i / 44100 * 1e6), data: d }); enc.encode(a); a.close(); if (enc.encodeQueueSize > 30) await new Promise(function (r) { setTimeout(r, 5); }); } await enc.flush(); })();
  }
  // real time: recorded as it plays (your own clips have to play; or a browser that can't encode itself)
  function record(draw, onProgress, F, snd) {
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d"), DUR = draw.total;
    var types = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.640028", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
    var type = types.filter(function (t) { return window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0];
    if (!type) return Promise.reject(new Error("This browser can't make videos. Try Chrome, Edge or Safari."));
    var stream = cv.captureStream(FPS), ac = null; if (snd) try { ac = new (window.AudioContext || window.webkitAudioContext)(); var src = ac.createBufferSource(), dst = ac.createMediaStreamDestination(); src.buffer = snd; src.connect(dst); dst.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); }); src.start(); } catch (e) {}
    var rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5e6 }), chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    return new Promise(function (res, rej) {
      rec.onstop = function () { if (ac) ac.close(); res(new Blob(chunks, { type: type.split(";")[0] })); };
      rec.onerror = function (e) { rej(e.error || new Error("Recording failed.")); };
      draw(c, 0); rec.start(500);
      var t0 = performance.now(), on = -1;
      (function tick() {
        var t = (performance.now() - t0) / 1000, now = -1; draw.plays.forEach(function (p, k) { if (t >= p.at && t < p.at + p.dur) now = k; });
        if (now !== on) { if (on >= 0 && F && F.cuts[draw.plays[on].slot]) F.cuts[draw.plays[on].slot].v.pause(); on = now; var q = now >= 0 && F && F.cuts[draw.plays[now].slot]; if (q) { q.v.currentTime = q.at; q.v.play().catch(function () {}); } }
        draw(c, Math.min(DUR, t)); onProgress(Math.min(1, t / DUR));
        if (t < DUR) requestAnimationFrame(tick); else setTimeout(function () { rec.stop(); stream.getTracks().forEach(function (x) { x.stop(); }); }, 150);
      })();
    });
  }
  function fileOf(blob, name) { var ext = /mp4/.test(blob.type) ? "mp4" : "webm"; try { return new File([blob], name + "." + ext, { type: blob.type }); } catch (e) { return null; } }
  // Save: the file was made ready beforehand, so the phone's share sheet opens straight from the tap
  function deliver(file, blob, name) {
    var touch = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    try { if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: "Bradley Analytics reel" }).catch(function () {}); } catch (e) {}
    download(blob, name + (/mp4/.test(blob.type) ? ".mp4" : ".webm"));
    return Promise.resolve();
  }
  function download(blob, file) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }

  // ------------------------------------------------------------ the button and the picker
  var CLAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="rgSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#c9ced4"/><stop offset=".7" stop-color="#8f969f"/><stop offset="1" stop-color="#eef1f4"/></linearGradient></defs>' +
    '<path fill="url(#rgSilver)" d="M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm1.2-6.1 14.6-1.7a1 1 0 0 1 1.1.9L20.2 6 4.6 7.9 4.3 5a1 1 0 0 1 .9-1.1zM7.1 4.6l1.6 2.9 2.3-.3-1.6-2.9zm4.6-.5 1.6 2.9 2.3-.3-1.6-2.9z"/></svg>';
  var busy = false;
  function button(getGame, opts) {
    opts = opts || {};
    var b = document.createElement("button");
    b.type = "button"; b.className = "ba-reel-gen" + (opts.pill ? " pill" : ""); b.title = "Reel Generator"; b.setAttribute("aria-label", "Make an Instagram reel of this game");
    b.innerHTML = '<i class="rg-ring"></i><span class="rg-core">' + CLAP + (opts.pill ? '<span class="rg-l">REEL GENERATOR</span>' : "") + "</span>";
    b._app = !!opts.app;
    b.addEventListener("click", function (e) { e.stopPropagation(); if (busy) return; Promise.resolve(getGame()).then(function (g) { pick(b, g); }).catch(function () {}); });
    return b;
  }
  var X_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg>';
  function pick(btn, g) {
    if (!g) return;
    busy = true; btn.classList.add("busy"); btn.style.setProperty("--p", "0"); var n = 0, turn = setInterval(function () { n += (92 - n) * 0.06; btn.style.setProperty("--p", String(Math.round(n))); }, 120);
    Promise.all([within(Promise.all([indexFor(g), within(singlesFor(g), 3000)]), 5000, [null]), within(library(g), 14000, null)]).then(function (r) { pick2(btn, g, r[0][0], r[1]); }).catch(function (e) { if (window.console) console.warn("reel", e); })
      .then(function () { clearInterval(turn); busy = false; btn.classList.remove("busy"); });
  }
  function pick2(btn, g, ix, lib, drawn) {
    // only those with a real highlight for every spot, from tonight and the rest of the season
    // (drawn: nobody has them yet, and a reel with drawn plays was asked for)
    var list = lib && !drawn ? eligible(g, ix, lib) : [], full = list.length > 0;
    if (!full && drawn) list = eligible(g, ix);
    // (too few of the game's plays found in its highlight video: the reel is made without it, each play drawn or clipped)
    if (drawn && !list.length && ix) { ix = null; list = eligible(g, null); }
    var from = function (x) { var G = {}; x.slots.forEach(function (p) { G[p.g.id] = 1; }); var k = Object.keys(G).length; return "8 highlights" + (k > 1 ? ", " + k + " games" : ""); };
    var shade = document.createElement("div");
    shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box" role="dialog" aria-label="Reel Generator"><div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<p class="rg-sub">' + esc(g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score) + " \u00b7 a reel of:</p>" +
      (list.length ? '<div class="rg-deck"><div class="rg-cards">' + list.map(function (x, i) {
        var T = g[x.side], n = x.slots.filter(function (q) { return q.one || q.real; }).length, pic = x.kind === "team" ? T.logo : x.p.img || "https://a.espncdn.com/i/headshots/nba/players/full/" + x.id + ".png";
        return '<button type="button" class="rg-card" data-i="' + i + '" style="--tc:' + esc(T.color || "#333") + '">' + (full ? "<em>" + from(x) + "</em>" : n ? "<em>" + n + (n > 1 ? " highlights" : " highlight") + " found</em>" : "") + '<img alt="" class="' + (x.kind === "team" ? "logo" : "") + '" src="' + esc(pic) + '" draggable="false" onerror="this.style.visibility=\'hidden\'"><span><b>' + esc(x.name) + "</b><small>" + esc(x.sub) + "</small></span></button>"; }).join("") + '</div></div><button type="button" class="rg-go">Make this reel</button>'
        : '<p class="rg-note">' + (drawn ? "No one in this game has the plays for a full reel yet." : "No one in this game has eight NBA highlights on YouTube yet. Players and teams show up here as the videos are split into plays.") + "</p>" + (drawn ? "" : '<button type="button" class="rg-go rg-drawn">Make one with drawn plays</button>')) +
      '<label class="rg-clips"><input type="file" accept="video/*" multiple><span>' + (ix ? "<b>Add the highlight video</b> (a file you have the right to use): each play is cut out, framed and put in its place by itself. Or add eight clips of your own, in order." : "<b>Add eight clips</b> (yours to use), in order: the best play, one for over the app, a pass, a basket, another, the clutch play, one from the circle, another.") + " Without film, each play is drawn.</span></label>" +
      '<label class="rg-mus"><input type="checkbox" class="rg-beat" checked> Add a beat (made here, free to post)</label>' +
      '<p class="rg-note">' + (full ? "Listed: everyone with a different NBA highlight on YouTube for each of the reel\u2019s eight spots, from this game and the rest of the season" : !drawn ? "A full reel needs seven baskets, one of them in the fourth quarter, and an assist" : "These reels draw the plays. Listed: everyone with a different play for each spot, a pass and a fourth-quarter basket among them" + (ix ? ", all in this game\u2019s highlight video" : "")) + ". The ring around the button fills while the reel is made.</p></div>";
    document.body.appendChild(shade);
    var files = [];
    shade.querySelector(".rg-clips input").addEventListener("change", function () { files = Array.prototype.slice.call(this.files || []).slice(0, 8); this.nextElementSibling.textContent = files.length === 1 ? files[0].name + (ix ? " added: his plays will be cut from it." : " added.") : files.length + " clips added, in this order: " + files.map(function (f) { return f.name; }).join(", "); });
    var close = function () { shade.remove(); }, dr = shade.querySelector(".rg-drawn"); if (dr) dr.addEventListener("click", function () { close(); pick2(btn, g, ix, lib, true); });
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    var go = function (i) { close(); make(btn, g, list[i], files, ix, shade.querySelector(".rg-beat").checked); }, deck = shade.querySelector(".rg-cards"), dp = null; if (!deck) return;
    script("/assets/depth.js?v=2", function () { return !!window.BADepth; }).then(function () { dp = window.BADepth(deck, { start: 0, onOpen: function (c, i) { go(i); } }); });
    shade.querySelector(".rg-go").addEventListener("click", function () { go(dp ? dp.at() : 0); });
  }
  function clipEls(files) {
    return Promise.all(files.map(function (f) {
      return new Promise(function (res) {
        var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(f);
        v.onloadeddata = function () { res(v); }; v.onerror = function () { res(null); }; setTimeout(function () { res(v.readyState >= 2 ? v : null); }, 6000);
      });
    }));
  }
  function make(btn, g, who, files, ix, beat) {
    // (one long file is this game's video: then the plays have to be this game's)
    if (files && files.length === 1 && who.tonight) who = Object.assign({}, who, { slots: who.tonight });
    else if (files && files.length === 1 && who.slots.some(function (p) { return p.g !== g; })) { alert("These highlights come from several games, so one video can't hold them all. Add eight clips, one for each play, or none."); return; }
    var real = { vid: ix ? ix.vid : "", slots: who.slots.map(function (p) { return p.one || (p.real ? { vid: p.vid, s: p.real.s, e: p.real.e, k: p.real.k } : null); }) }; if (!real.slots.some(Boolean)) real = null;
    busy = true; btn.classList.add("busy"); btn.style.setProperty("--p", "0");
    var set = function (p) { btn.style.setProperty("--p", String(Math.round(p * 100))); };
    var team = g[who.side], opp = g[who.side === "home" ? "away" : "home"], draw = null, F = null;
    set(0.02);
    script("/assets/reel-scenes.js?v=6", function () { return !!window.BAReelScenes; }).then(function () { return Promise.all([gather(g, who, set), filmFrom(files, who.slots)]); }).then(function (r) {
      var D = r[0]; F = r[1]; set(0.1); if (F) D.clip = clipper(F); draw = window.BAReelScenes.plan(D);
      // every spot has its highlight: it plays straight away, with them; the file to save is made after
      if (!F && real && real.slots.every(Boolean)) return new Promise(function (res) { watch(draw, real, res); }).then(function () { return soundtrack(null, draw, beat); });
      if (!F) return soundtrack(null, draw, beat);
      cutTo(F, draw); return frameIt(F, draw, D.who, g, function (p) { set(0.1 + 0.2 * p); }).then(function () { return soundtrack(F, draw, beat); });
    }).then(function (snd) {
      var from = F ? 0.3 : 0.1, prog = function (p) { set(from + (1 - from) * p); };
      return encodeFast(draw, prog, F, snd).catch(function (e) { if (window.console) console.warn("reel: recording instead", e); return record(draw, prog, F, snd); });
    }).then(function (blob) {
      var nm = (who.name + "-vs-" + opp.tri + "-bradley-analytics").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return poster(draw).then(function (pic) { done(blob, nm, pic, g, who, team, opp, draw, F ? null : real); });
    }).catch(function (e) { alert((e && e.message) || "Couldn't make the reel."); })
      .then(function () { busy = false; btn.classList.remove("busy"); btn.classList.add("done"); setTimeout(function () { btn.classList.remove("done"); }, 2500); });
  }
  function poster(draw) {
    return new Promise(function (res) {
      try { var cv = document.createElement("canvas"); cv.width = W; cv.height = H; draw(cv.getContext("2d"), draw.starts[1] + 3.2); cv.toBlob(function (b) { res(b); }, "image/jpeg", 0.82); }
      catch (e) { res(null); }
    });
  }
  function done(blob, nm, pic, g, who, team, opp, draw, real) {
    var url = URL.createObjectURL(blob), file = fileOf(blob, nm);
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box rg-done" role="dialog" aria-label="Your reel"><div class="rg-h"><b>Your reel is ready</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<video class="rg-vid" src="' + url + '" playsinline autoplay muted loop controls></video>' +
      (real ? '<button type="button" class="rg-real">\u25B6 Watch it with the real highlights</button>' : "") +
      '<div class="rg-acts"><button type="button" class="rg-save">Save video</button><button type="button" class="rg-post">Post to Community</button></div></div>';
    document.body.appendChild(shade);
    var close = function () { shade.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelector(".rg-save").addEventListener("click", function () { deliver(file, blob, nm); });
    if (real) shade.querySelector(".rg-real").addEventListener("click", function () { watch(draw, real); });
    shade.querySelector(".rg-post").addEventListener("click", function () {
      var title = who.name + " vs " + opp.tri + (g.final ? "" : " (live)");
      community().then(function (C) { close(); C.share({ kind: "reel", title: title, video: blob, poster: pic, game_id: g.id }); }).catch(function () { alert("Couldn't open Community."); });
    });
  }
  // ------------------------------------------------------------ watching the reel with the real highlights
  // The reel plays here, drawn as it goes, and at each of its plays the NBA's own highlight video (YouTube's player)
  // shows that very play -- his, from the Highlight Index -- in the middle of the frame. Nothing is copied: the video is
  // YouTube's, played where it is.
  function watch(draw, real, after) {
    var box = document.createElement("div"); box.className = "rg-watch";
    box.innerHTML = '<div class="rg-wf"><canvas width="' + W + '" height="' + H + '"></canvas><div class="rg-yt"><iframe allow="autoplay; encrypted-media" title="Highlights"></iframe></div>' +
      '<button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button><button type="button" class="rg-snd" hidden>Tap for sound</button></div>';
    document.body.appendChild(box);
    var c = box.querySelector("canvas").getContext("2d"), yt = box.querySelector(".rg-yt"), f = yt.querySelector("iframe"), state = -1, raf = 0, on = -1, ahead = false, loud = false;
    var TOUCH = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    var first = real.slots.filter(Boolean)[0], now = first.vid || real.vid;
    f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(now) + "?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1" + "&start=" + Math.floor(first.s) + "&origin=" + encodeURIComponent(location.origin);
    var cmd = function (fn, a) { try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: fn, args: a || [] }), "*"); } catch (e) {} };
    f.addEventListener("load", function () { try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "rg", channel: "widget" }), "*"); } catch (e) {} });
    var onMsg = function (e) {
      if (e.source !== f.contentWindow) return;
      var d; try { d = JSON.parse(e.data); } catch (er) { return; }
      if (d && d.event === "onReady") { cmd("pauseVideo"); if (!TOUCH) { loud = true; cmd("unMute"); } else box.querySelector(".rg-snd").hidden = false; }
      if (d && d.info && typeof d.info.playerState === "number") { state = d.info.playerState; if (state === 1 && on >= 0) yt.classList.add("on"); if (state === 1 && ahead) { ahead = false; cmd("pauseVideo"); } }
    };
    addEventListener("message", onMsg);
    var t0 = 0, started = false;
    // (a play's moment: its last stretch of live action -- the basket -- before the replays)
    var startOf = function (p, dur) { return Math.max(p.s, p.s + (p.e - p.s) * 0.55 - dur * 0.6); };
    function tick() {
      raf = requestAnimationFrame(tick);
      if (!started) { if (state === -1 && performance.now() - t0 < 4000) { draw(c, 0); return; } started = true; t0 = performance.now(); }
      var t = (performance.now() - t0) / 1000;
      if (t >= draw.total) { close(); return; }
      draw(c, t);
      var q = null; draw.plays.forEach(function (x) { if (t >= x.at && t < x.at + x.dur) q = x; });
      var sc = q ? q.scene : -1, p = q ? real.slots[q.slot] : null;
      if (p && on !== sc) { on = sc; yt.classList.remove("on"); yt.classList.toggle("top", q.box[2] < 700); var dur = q.dur, v = p.vid || real.vid, st0 = startOf(p, dur); yt.classList.toggle("up", !!p.up); ahead = false; if (loud) cmd("unMute"); if (v !== now) { now = v; state = -1; cmd("loadVideoById", [{ videoId: v, startSeconds: st0 }]); } else { cmd("seekTo", [st0, true]); cmd("playVideo"); } }
      if (!p && on !== -1) {
        on = -1; yt.classList.remove("on"); cmd("pauseVideo");
        // (the next highlight is another video: loaded now, silent and out of sight, so it's there on time)
        var nx = draw.plays.filter(function (x) { return x.at > t; }).sort(function (a, b) { return a.at - b.at; })[0], np = nx && real.slots[nx.slot], nv = np && (np.vid || real.vid);
        if (nv && nv !== now) { now = nv; state = -1; ahead = true; cmd("mute"); cmd("loadVideoById", [{ videoId: nv, startSeconds: startOf(np, nx.dur) }]); }
      }
    }
    t0 = performance.now(); tick();
    function close() { if (!box.isConnected) return; cancelAnimationFrame(raf); removeEventListener("message", onMsg); box.remove(); if (after) after(); }
    box.querySelector(".rg-x").addEventListener("click", close);
    box.querySelector(".rg-snd").addEventListener("click", function () { loud = true; cmd("unMute"); if (on >= 0) cmd("playVideo"); this.hidden = true; });
  }

  function community() {
    try { if (window.top !== window && window.top.BACommunity) return Promise.resolve(window.top.BACommunity); } catch (e) {}
    if (window.BACommunity) return Promise.resolve(window.BACommunity);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = "/assets/community.js?v=5"; sc.onload = function () { res(window.BACommunity); }; sc.onerror = rej; document.head.appendChild(sc); });
  }

  window.BAReel = { button: button, eligible: eligible, library: library, _watch: watch, _gather: gather, _film: filmFrom, _cut: cutTo, _clipper: clipper, _ready: ready, _frame: frameIt, _sound: soundtrack, _record: record, _encode: encodeFast };
})();
