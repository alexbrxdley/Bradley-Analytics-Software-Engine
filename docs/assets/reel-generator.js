/* The Reel Generator: an Instagram reel (9:16, 1080 x 1920, about a minute) of one player -- or one team -- from a game,
   built shot for shot like the Kyrie reel (assets/ba-reel-2.mp4). This picks the plays, gets the numbers and makes the
   video; assets/reel-scenes.js draws it.

   In order: his best play · LIVE SHOT CHARTS (the season's shots, that one pointed at) · the app, scrolling to the live
   windows, every one of them, with more of his plays above · a pass · LIVE TRACKING PASSING WEBS · a basket · the heat
   map and hex chart, its area pointed at · a play · the season trend and calendar, this game pointed at · a clutch play ·
   the clutch clock and archetype radar · SEARCH SHOTS BY AREA WITH DRAWING · a play from inside the circle · the team's
   two-man lineups (top eight) · a play · the three-, four- and five-man lineups · AND SO MUCH MORE · the coin, the site,
   the Instagram, and the app on the App Store and Google Play.

   Where the plays come from: this game's own NBA highlight video on YouTube, and nothing else. The first time, on a computer,
   the video is read (assets/reel-scan.js): the game clock on the score bug says when every basket goes in, and which end
   each team shoots at. That's kept (the site's server when the admin is signed in, and this browser), so every other reel
   of the game, on any device, starts right away. Who can be picked: the two teams and the players with at least seven plays
   in the video; the best play for each spot is chosen by itself. (Without that, the plays can be marked by hand: mark below.)

   The reel then plays here, each highlight filling the frame in YouTube's own player (watch below). A video to keep can't
   have YouTube's footage in it: it's made from a file or clips that are yours to use, cut at the same plays, or with the
   plays drawn.

   BAReel.button(getGame, { pill, app }) */
(function () {
  "use strict";
  if (window.BAReel) return;
  var W = 720, H = 1280, FPS = 30, PHONE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent), K = 1.5;
  var GOLD = "#F5D370", GOLD2 = "#D4AF37", INK = "#0b0a0c";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function img(u) {
    return new Promise(function (res) {
      if (!u) return res(null);
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { res(im); }; im.onerror = function () { res(null); };
      im.src = /^https:\/\/(a\.espncdn\.com|cdn\.nba\.com|www\.2kratings\.com)\//.test(u) ? ((window.BA_PUSH || {}).worker || "").replace(/\/+$/, "") + "/img?u=" + encodeURIComponent(u) : u;
    });
  }
  function script(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function within(p, ms, dflt) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(dflt); }, ms); })]).catch(function () { return dflt; }); }

  // ------------------------------------------------------------ who can have a reel, and the plays for its eight spots
  function dist(x, y) { return Math.hypot(x, y - 7.5) / 10; }
  function floorShot(s) { var q = s.slice(); q[4] = s[4] + 45; return q; }
  // (the Highlight Index keeps a clock as ESPN writes it, "8:13" or "17.1": the seconds left)
  function secs(c) { if (typeof c !== "string") return c || 0; var q = c.split(":"); return q.length > 1 ? +q[0] * 60 + +q[1] : +c || 0; }
  function timeOf(per, clk) { clk = secs(clk); return per <= 4 ? per * 720 - clk : 2880 + (per - 4) * 300 - clk; }
  function clockOf(s) { var t = s[0] || 0, per = s[7] || Math.min(4, Math.floor(t / 720) + 1), left = Math.max(0, timeOf(per, 0) - t); return Math.floor(left / 60) + ":" + ("0" + Math.floor(left % 60)).slice(-2); }
  function mine(who, id) { return who.kind === "team" ? who.ids[String(id)] : String(id) === who.id; }
  function nameOf(g, id) { var p = (g.players || []).filter(function (q) { return String(q.id) === String(id); })[0]; return p ? p.name : ""; }
  function keyOf(s) { return [s[0], s[1], s[3], s[4]].join(":"); }
  // every play that could be his, in the order they happened: his baskets, and the baskets he set up
  function playsFor(g, who) {
    var out = [];
    (g.shots || []).forEach(function (s) {
      if (!s[5]) return;
      var a = (g.assists || []).filter(function (q) { return String(q[1]) === String(s[1]) && q[3] === s[3] && q[4] === s[4]; })[0];
      if (mine(who, s[1])) out.push({ type: "score", shot: s, per: s[7] || 1, by: s[1], from: a ? a[0] : null, g: g, key: keyOf(s) });
      else if (a && mine(who, a[0])) out.push({ type: "pass", shot: s, per: s[7] || 1, by: s[1], from: a[0], g: g, key: keyOf(s) });
    });
    var margin = function (t) { var h = 0, a = 0; (g.flow || []).forEach(function (f) { if (f[0] <= t) { h = f[1]; a = f[2]; } }); return Math.abs(h - a); };
    out.forEach(function (p) {
      var s = p.shot, d = dist(s[3], s[4]), x = s[9] || "";
      p.late = p.per >= 4; p.far = d; p.big = (s[6] === 3 ? 3 : d < 5 ? 1.6 : 1) + (d > 27 ? 1.2 : 0) + (/alley/i.test(x) ? 3.5 : /dunk/i.test(x) ? 3 : 0) + (/driving dunk|step ?back/i.test(x) ? 0.6 : 0);
      p.clutch = p.late ? 3 + 4 * (1 - Math.min(1, margin(s[0]) / 12)) + 3 * Math.max(0, (s[0] - 2400) / 480) : 0;
    });
    return out.sort(function (p, q) { return p.shot[0] - q.shot[0]; });
  }
  // the reel's eight spots, in its order; ok: what the scene after it needs; by: how good a play is for it
  var ROLES = [
    { n: "The best play", by: function (p) { return p.big * 1.6 + Math.max(0, p.clutch - 3); }, ok: function (p) { return p.type === "score"; } },
    { n: "Over the live windows", by: function (p) { return p.big; } },
    { n: "The pass", by: function (p) { return p.big + (p.type === "pass" ? 6 : 0); }, ok: function (p) { return !!p.from; }, must: true },
    { n: "For the heat map", by: function (p) { return p.big; }, ok: function (p) { return p.type === "score"; } },
    { n: "For the trend line", by: function (p) { return p.big; } },
    { n: "The clutch play", by: function (p) { return p.clutch * 2 + p.shot[0] / 2880; }, ok: function (p) { return p.type === "score"; } },
    { n: "For the circle", by: function (p) { return (p.far > 14 ? 5 : 0) + p.big; }, ok: function (p) { return p.type === "score"; } },
    { n: "Before the lineups", by: function (p) { return p.big; } }
  ], ORDER = [0, 2, 5, 6, 3, 1, 4, 7], NEED = 7;
  // the best play for spot i that isn't taken (have: plays whose moment in the video is known already -- those first)
  function best(i, all, used, have) {
    var R = ROLES[i], L = all.filter(function (p) { return !used[p.key] && (!R.ok || R.ok(p)); });
    var v = function (p) { return R.by(p) + (have && have[p.key] != null ? 100 : 0); };
    return L.sort(function (a, b) { return v(b) - v(a); })[0] || null;
  }
  function planOf(all, have, out) {
    // (the reel opens with the best basket of the game: it's picked before anything else. Only when that would leave no pass at all is the pass picked first)
    var go = function (L) { var used = Object.assign({}, out || {}), r = []; L.forEach(function (i) { var p = best(i, all, used, have); if (p) used[p.key] = 1; r[i] = p; }); return r; }, r = go(ORDER);
    return r[2] ? r : go([2].concat(ORDER.filter(function (i) { return i !== 2; })));
  }
  // all eight (or seven: then the best play is over the live windows too)
  function filled(r) {
    r = r.slice(); var n = 0; for (var i = 0; i < 8; i++) if (r[i]) n++;
    if (n < NEED) return null;
    for (i = 0; i < 8; i++) if (!r[i]) { if (i === 0 || ROLES[i].must) return null; r[i] = r[0]; }
    return r;
  }
  // who can be picked: the two teams, always first; then the players with enough plays of their own in this game
  function eligible(g) {
    var T = [], P = [];
    ["away", "home"].forEach(function (sd) {
      var t = g[sd], ids = {}; (g.players || []).forEach(function (p) { if (p.team === sd) ids[String(p.id)] = 1; });
      T.push({ kind: "team", side: sd, id: "team-" + sd, ids: ids, name: t.name || t.tri, short: t.name || t.tri, p: { pts: t.score, reb: 0, ast: 0 }, sub: t.score + " points \u00b7 the whole team" });
    });
    (g.players || []).forEach(function (p) {
      P.push({ kind: "player", side: p.team, id: String(p.id), name: p.name, short: p.short || p.name, p: p, sub: (p.pts || 0) + " PTS \u00b7 " + (p.reb || 0) + " REB \u00b7 " + (p.ast || 0) + " AST" });
    });
    P.sort(function (a, b) { return (b.p.pts || 0) - (a.p.pts || 0); });
    return T.concat(P).filter(function (w) { w.all = playsFor(g, w); w.slots = filled(planOf(w.all)); return !!w.slots; });
  }

  // ------------------------------------------------------------ where each play is in this game's highlight video
  // kept on this device: the moment each basket goes in (seconds into the video), marked in the picker below
  function marksOf(g, vid) { var m = null; try { m = JSON.parse(localStorage.getItem("ba-reel-marks:" + g.id) || "null"); } catch (e) {} return m && m.vid === vid ? m : { vid: vid, at: {}, side: null, no: {} }; }
  function keep(g, m) { try { localStorage.setItem("ba-reel-marks:" + g.id, JSON.stringify(m)); } catch (e) {} }
  // the video as it was read (assets/reel-scan.js): every play of it is ten seconds long, the ball in the basket at 5.5.
  // (ESPN's clock is the shot's: a three is in the air a little longer)
  function sure(p) { return p.ev && p.p && p.p[0] && p.k !== "ft" && Math.abs(p.e - p.s - 10) < 0.06; }
  function wasRead(ix) { return !!(ix && ix.plays && ix.plays.filter(sure).length >= 8); }
  // (near the end of a quarter the clock stands still after a basket, sometimes for many seconds of the video: the moment read
  //  from it can be the close-up afterwards, not the shot. Those plays are only used when a reel can't be made without them)
  function stopped(p) { var c = clkOf(p.clk); return p.per >= 4 ? c <= 121 : c <= 61; }
  function clkOf(d) { var m = /(\d+):(\d+)/.exec(String(d || "")); return m ? +m[1] * 60 + +m[2] : parseFloat(d) || 0; }
  // (when the ball goes in, in seconds from the moment the clock shows the play's time: each arena's scorer writes a play down a little sooner
  //  or later. Measured on the videos themselves: [at the rim and jumpers, threes]. Where none was measured: the usual)
  var ARENA = { CHA: [0.4, 1.3], WAS: [-2, 0.5], UTA: [0, 1], OKC: [-0.1, 0.9], MIL: [-0.3, 0.8], HOU: [-0.4, 0.8], NOP: [-0.6, 0.7], PHX: [-0.9, 0.6], TOR: [-1, 0.6] }, USUAL = [-0.4, 0.8];
  function arena(g) { var t = (g.home && g.home.tri) || ""; return ARENA[{ WSH: "WAS", UTAH: "UTA", NO: "NOP", PHO: "PHX" }[t] || t] || USUAL; }
  var LOOSE = {};
  function known(g, M, ix) {
    var have = Object.assign({}, M.at), A = arena(g);
    // (a foul, a timeout or a whistle on the play: the clock stands still, and the moment read from it can be the close-up afterwards)
    var whistles = (g.pbp || []).filter(function (e) { return /foul|free throw|timeout|violation|challenge|review/i.test(e[3] || ""); }).map(function (e) { return timeOf(e[1] || 1, e[2] || 0); });
    if (wasRead(ix)) ix.plays.forEach(function (p) {
      if (!sure(p)) return; var t = timeOf(p.per || 1, p.clk || 0), b = null, bd = 6;
      (g.shots || []).forEach(function (s) { if (!s[5] || (String(p.p[0][0]) !== String(s[1]) && fold(p.p[0][1]) !== fold(nameOf(g, s[1])))) return; var d = Math.abs(t - s[0]); if (d < bd) { bd = d; b = s; } });
      if (b && have[keyOf(b)] == null && !M.no[keyOf(b)]) { have[keyOf(b)] = p.s + 5.5 + A[b[6] === 3 ? 1 : 0]; if (stopped(p) || whistles.some(function (w) { return Math.abs(w - t) <= 2; })) LOOSE[keyOf(b)] = 1; }
    });
    return have;
  }
  // which basket (in the picture) the home team shoots at in the first half: read with the plays
  function sideOf(M, ix) { var q = ((ix && ix.plays) || []).filter(function (p) { return /^side:[LR]$/.test(p.x || ""); })[0]; return M.side || (q ? q.x.slice(5) : null); }
  var MEM = {};
  function indexOf(vid) {
    if (MEM[vid]) return Promise.resolve(MEM[vid]); try { var l = JSON.parse(localStorage.getItem("ba-reel-ix:" + vid) || "null"); if (wasRead(l)) return Promise.resolve(MEM[vid] = l); } catch (e) {}
    var get = function (u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).then(function (ix) { return wasRead(ix) ? ix : null; }).catch(function () { return null; }); };
    return get("/hlidx/" + encodeURIComponent(vid)).then(function (ix) { return ix || get("/data/reel/" + encodeURIComponent(vid) + ".json"); }).then(function (ix) { if (ix) MEM[vid] = ix; return ix; });
  }

  // ------------------------------------------------------------ the game's highlight video, cut into its plays
  // (the Highlight Index: assets/hl-index.js -- every play of the NBA's highlight video, who and what, its start and end)
  var hlJson = null;
  function highlightsJson() {
    if (!hlJson) { hlJson = Promise.all([fetch("/data/highlights.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).catch(function () { return {}; }), fetch("/highlights").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })]).then(function (r) { var d = r[0] || {}; d.games = Object.assign({}, (r[1] || {}).games, d.games || {}); return d; }); setTimeout(function () { hlJson = null; }, 60e3); }
    return hlJson;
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
        var run = 0, line = [], turnOf = function () { while (run < (PHONE ? 3 : 12) && line.length) { run++; line.shift()(); } }, c = function (ep, kw) { return new Promise(function (ok) { line.push(function () { within(N.call(ep, kw), 12000, null).then(function (x) { run--; ok(x); turnOf(); }); }); turnOf(); }); }, logs = function (kw) { return c(isT ? "teamgamelogs" : "playergamelogs", Object.assign(isT ? { team_id_nullable: tid, season_nullable: S } : { player_id_nullable: pid, season_nullable: S }, kw || {})); };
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
          var hot = out.passes[0]; if (!hot) return out;
          return c("shotchartdetail", { team_id: 0, player_id: +hot.id, season_nullable: S, context_measure_simple: "FGA" }).then(function (x) {
            var Q = rows(x, "Shot_Chart_Detail"), z = {}; Q.forEach(function (q) { var k = window.BAReelScenes.zone(+q.LOC_X, +q.LOC_Y + 52.5, /3PT/.test(q.SHOT_TYPE) ? 3 : 2), o = z[k] || (z[k] = [0, 0]); o[1]++; if (+q.SHOT_MADE_FLAG) o[0]++; }); if (Q.length > 9) out.mate = { id: hot.id, n: Q.length, z: z }; return out;
          }).catch(function () { return out; });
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
  // the team's front office pages: its players' season numbers and its contracts (the site's own files)
  function smallPic(p) { return p.id && /espncdn/.test(p.img || "") ? "https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/" + p.id + ".png&w=220&h=160" : p.img; }
  function deep(c) { var n = parseInt(c.slice(1), 16), q = [n >> 16 & 255, n >> 8 & 255, n & 255], l = (0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2]) / 255, k = l > 0.36 ? 0.36 / l : 1; return "#" + q.map(function (v) { return ("0" + Math.round(v * k).toString(16)).slice(-2); }).join(""); }
  function front(g, who) {
    var mineP = (g.players || []).filter(function (p) { return p.team === who.side; }), T0 = g[who.side].tri, tri = { GSW: "GS", NYK: "NY", SAS: "SA", NOP: "NO", UTA: "UTAH", WAS: "WSH" }[T0] || T0;
    return Promise.all([script("/assets/award-races.js?v=2", function () { return window.BARaces && window.BARaces.players; }).then(function () { return window.BARaces.players(); }).catch(function () { return []; }), fetch("/data/contracts.json").then(function (r) { return r.json(); }).catch(function () { return null; })]).then(function (r) {
      var by = {}; (r[0] || []).forEach(function (q) { by[fold(q.name)] = q; }); var pic = {}; mineP.forEach(function (p) { pic[fold(p.name)] = p; });
      var ro = mineP.map(function (p) { var q = by[fold(p.name)] || {}; return { id: p.id, name: p.name, pos: p.pos, gp: q.gp, min: q.min, pts: q.pts, reb: q.reb, ast: q.ast, stl: q.stl, blk: q.blk }; }).sort(function (a, b) { return (b.pts || 0) - (a.pts || 0); });
      var c = r[1], rows = c ? c.players.filter(function (p) { return p.team === tri && p.years && p.years[0] && p.years[0][0]; }).sort(function (a, b) { return b.years[0][0] - a.years[0][0]; }) : [];
      return { roster: ro, next: c && c.seasons[1], pay: { cap: c ? c.cap : {}, total: rows.reduce(function (z, p) { return z + p.years[0][0]; }, 0), rows: rows.map(function (p) { return { name: p.name, age: p.age, y: p.years, id: (pic[fold(p.name)] || {}).id, nba: p.id }; }) } };
    });
  }
  function gather(g, who, set) {
    var team = g[who.side], opp = g[who.side === "home" ? "away" : "home"], face = function (id) { return img("https://cdn.nba.com/headshots/nba/latest/260x190/" + id + ".png"); };
    return Promise.all([window.BAReelScenes.fonts(), who.kind === "team" ? img(team.logo) : img(who.p.img), img(g.away.logo), img(g.home.logo), img("/assets/icon-512.png"), null, within(season(g, who), 30000, null), within(radar(who), 9000, null), within(bbref(g, who), 6000, null), within(front(g, who), 9000, null)]).then(function (r) {
      var more = r[9] || { roster: [], pay: null };
      set(0.07); var sea = r[6] || {}; sea.bbref = r[8]; var rad = r[7], need = {}, heads = {};
      (sea.passes || []).concat(sea.top8 || [], sea.passer ? [sea.passer] : []).forEach(function (p) { need[p.id] = p; }); ["l3", "l4", "l5"].forEach(function (k) { var L = (sea[k] || [])[0]; if (L) L.ids.forEach(function (id) { need[id] = sea.byId[id]; }); });
      var top = (g.players || []).slice().sort(function (a, b) { return (b.pts || 0) - (a.pts || 0); }).slice(0, 8), small = (g.players || []).filter(function (p) { return p.team === who.side || top.indexOf(p) >= 0; }).slice(0, 24);
      return Promise.all(Object.keys(need).map(function (id) { return within(face(id), 7000, null).then(function (im) { if (need[id]) need[id].img = im; if (sea.byId && sea.byId[id]) sea.byId[id].img = im; }); }).concat(small.map(function (p) { return within(img(smallPic(p)), 7000, null).then(function (im) { heads[p.id] = im; }); }))).then(function () {
        (sea.passes || []).concat(sea.top8 || [], sea.passer ? [sea.passer] : []).forEach(function (p) { if (!p.img && need[p.id]) p.img = need[p.id].img; });
        (more.roster || []).concat(more.pay ? more.pay.rows : []).forEach(function (p) { p.img = heads[p.id] || p.img; });
        var S = sea.season || (function () { var d = new Date(g.when || Date.now()), y = d.getFullYear() - (d.getMonth() < 8 ? 1 : 0); return y + "-" + String((y + 1) % 100).padStart(2, "0"); })(), full = sea.teamFull || team.name || team.tri;
        // (the season can't be reached: the game's own shots stand in, and the scenes that need the season are left out)
        if (!sea.shots || !sea.shots.length) sea.shots = (g.shots || []).filter(function (s) { return mine(who, s[1]); }).map(function (s) { return { x: s[3], y: s[4] + 45, made: s[5], v: s[6], per: s[7] }; });
        if (!(sea.passes || []).length) { var by = {}; (g.assists || []).forEach(function (a) { if (mine(who, a[0])) by[a[1]] = (by[a[1]] || 0) + 1; }); sea.passes = Object.keys(by).map(function (id) { return { id: id, name: nameOf(g, id), n: by[id], ast: by[id], img: heads[id] }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5); }
        if (!sea.quarters || !Object.keys(sea.quarters).length) { sea.quarters = {}; [1, 2, 3, 4].forEach(function (q) { var L = (g.shots || []).filter(function (s) { return mine(who, s[1]) && Math.min(4, s[7] || 1) === q; }), m = L.filter(function (s) { return s[5]; }); sea.quarters[q] = { pts: m.reduce(function (z, s) { return z + s[6]; }, 0), fgp: L.length ? m.length / L.length : 0, pm: 0 }; }); }
        if (rad) { sea.radar = rad.ax; sea.dots = rad.dots; sea.scoring = { v: rad.v }; }
        var won = team.score > opp.score, line = Math.max(team.score, opp.score) + "-" + Math.min(team.score, opp.score) + " \u00b7 vs " + opp.tri, c = bright(team.color && /^#?[0-9a-f]{6}$/i.test(team.color) ? team.color : "#D4AF37", 0.17), oc = bright(opp.color && /^#?[0-9a-f]{6}$/i.test(opp.color) ? opp.color : "#c9ced4", 0.17), colors = {}; colors[who.side] = bright(c, 0.24); colors[who.side === "home" ? "away" : "home"] = bright(oc, 0.24);
        var gf = Object.assign({}, g, { shots: (g.shots || []).map(floorShot) });
        return { g: gf, roster: more.roster, pay: more.pay, next: more.next, deep: deep(c), side: who.side, color: c, bright: bright(c, 0.32), colors: colors, date: new Date(g.when || Date.now()), won: won, teamFull: full, sea: sea,
          who: { kind: who.kind, id: who.id, num: sea.num, nba: sea.pid, p: who.p, pts: who.p.pts, name: who.name, short: who.short, last: who.kind === "team" ? who.name : lastName(who.name), sub: who.kind === "team" ? "Team" : full, season: S, photo: r[1], logo: who.kind === "team" ? null : (who.side === "home" ? r[3] : r[2]) },
          plays: who.slots.map(function (p, i) { var s = p.shot, d = Math.round(dist(s[3], s[4])), G = p.g || g, own = G === g, by = nameOf(G, p.by), sd = own ? who.side : p.side, t1 = G[sd], t2 = G[sd === "home" ? "away" : "home"], line = Math.max(t1.score, t2.score) + "-" + Math.min(t1.score, t2.score) + " \u00b7 vs " + t2.tri; return { date: new Date(G.when || Date.now()), won: t1.score > t2.score, shot: floorShot(s), per: p.per, clock: clockOf(s), res: line, pass: p.type === "pass" || (i === 2 && p.from), real: p.real, line: p.type === "pass" ? lastName(nameOf(G, p.from)) + " to " + lastName(by) + " \u00b7 " + (s[6] === 3 ? "3PT" : d < 5 ? "at the rim" : d + " ft") : lastName(by) + " \u00b7 " + (s[6] === 3 ? d + " ft three" : d < 5 ? "at the rim" : d + " ft jumper"), when: (p.per > 4 ? "OT" : "Q" + p.per) + " \u00b7 " + clockOf(s) + " \u00b7 vs " + t2.tri }; }),
          pics: { logo: { away: r[2], home: r[3] }, coin: r[4], banner: r[5], heads: heads } };
      });
    });
  }

  // ------------------------------------------------------------ the film: files of yours, cut and framed for the reel
  // one file and the game's index: his plays are found in it. More than one: a clip a play, in order.
  function filmFrom(files, plays, note) {
    if (!files || !files.length) return Promise.resolve(null);
    if (files.length > 1) return clipEls(files).then(function (els) {
      if (!els.some(Boolean)) throw new Error("Your phone can't play those files. An MP4 works everywhere.");
      return sound(files, false).then(function (au) { return { els: els, audio: au, cuts: els.map(function (v, i) { return v ? { v: v, el: i, s: 0, e: v.duration, cx: [], hit: null } : null; }) }; });
    });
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
          F.cuts.push({ v: v, el: whole ? 0 : i, s: whole ? p.real.s : 0, e: whole ? Math.min(p.real.e, v.duration) : v.duration, cx: [], hit: whole ? p.real.at : null });
        }
        return F;
      });
    });
  }
  function sound(files, whole) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!AC) return Promise.resolve([]);
    return Promise.all(files.slice(0, whole ? 1 : 8).map(function (f) { if (!f || f.size > 7e8) return null; return f.arrayBuffer().then(function (b) { return new AC(2, 44100, 44100).decodeAudioData(b); }).catch(function () { return null; }); }));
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
      var c = F.cuts[p.slot]; if (!c) return; if (c.hit != null) { c.at = Math.max(0, Math.min(c.hit - p.dur + TAIL, c.v.duration - p.dur - 0.05)); c.e = c.v.duration; return; } var len = c.e - c.s, live = c.s + Math.min(len, Math.max(p.dur, len * 0.62)), m = pop(F.audio && F.audio[c.el], c.s, live);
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
  // the highlights' own sound where they play (their file's); no music
  function soundtrack(F, draw) {
    var AC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!AC) return Promise.resolve(null);
    var ac = new AC(2, Math.ceil(draw.total * 44100), 44100), n = 0, film = !!(F && F.audio && F.audio.some(Boolean));
    if (film) { draw.plays.forEach(function (p) { var c = F.cuts[p.slot], b = c && F.audio[c.el]; if (!b || c.at == null) return; var s = ac.createBufferSource(), v = ac.createGain(), full = p.box[2] > 700 ? 1 : 0.45, tail = p.box[2] > 700 ? 1.6 : 0.2, d = Math.min(p.dur + tail, b.duration - c.at); s.buffer = b; s.connect(v); v.connect(ac.destination); v.gain.setValueAtTime(0, p.at); v.gain.linearRampToValueAtTime(full, p.at + 0.12); v.gain.setValueAtTime(full, p.at + p.dur - 0.05); v.gain.linearRampToValueAtTime(0, p.at + d); s.start(p.at, Math.max(0, c.at), d); n++; p.heard = true; }); }
    return Promise.resolve(n ? ac.startRendering().catch(function () { return null; }) : null);
  }

  // ------------------------------------------------------------ making the video
  // fast: drawn frame by frame and encoded to MP4 (WebCodecs), far faster than real time
  function encodeFast(draw, onProgress, F, snd) {
    if (!window.VideoEncoder || !window.VideoFrame) return Promise.reject(new Error("no encoder"));
    var OW = Math.round(W * K), OH = Math.round(H * K);
    return script("/assets/vendor/mp4-muxer.js?v=1", function () { return !!window.Mp4Muxer; }).then(function () {
      var cfgs = [["avc1.640028", 12e6], ["avc1.4d0028", 12e6], ["avc1.42e028", 9e6]].map(function (q) { return { codec: q[0], width: OW, height: OH, bitrate: q[1], framerate: FPS, avc: { format: "avc" } }; });
      var pickCfg = cfgs.reduce(function (p, c) { return p.then(function (got) { return got || VideoEncoder.isConfigSupported(c).then(function (s) { return s && s.supported ? c : null; }, function () { return null; }); }); }, Promise.resolve(null));
      var acfg = { codec: "mp4a.40.2", sampleRate: 44100, numberOfChannels: 2, bitrate: 160000 }, pickA = snd && window.AudioEncoder ? AudioEncoder.isConfigSupported(acfg).then(function (s) { return s && s.supported; }, function () { return false; }) : Promise.resolve(false);
      return Promise.all([pickCfg, pickA]).then(function (ok) {
        if (!ok[0]) throw new Error("no h264");
        var opt = { target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: "avc", width: OW, height: OH }, fastStart: "in-memory" }; if (ok[1]) opt.audio = { codec: "aac", sampleRate: 44100, numberOfChannels: 2 };
        var target = opt.target, mux = new Mp4Muxer.Muxer(opt), err = null, enc = new VideoEncoder({ output: function (ch, meta) { mux.addVideoChunk(ch, tvRange(meta)); }, error: function (e) { err = e; } });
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
  // (an iPhone writes the picture in video levels but labels the file as full range: every player then shows its blacks grey and its
  //  whites dull. The label on the file says what the video's own header says, whichever that is)
  function tvRange(m) { var d = m && m.decoderConfig, c = d && d.colorSpace; if (!c || !c.fullRange || fullInside(d.description) !== false) return m; return Object.assign({}, m, { decoderConfig: { codec: d.codec, codedWidth: d.codedWidth, codedHeight: d.codedHeight, description: d.description, colorSpace: { primaries: c.primaries || "bt709", transfer: c.transfer || "bt709", matrix: c.matrix && c.matrix !== "rgb" ? c.matrix : "bt709", fullRange: false } } }); }
  // the video's own header: full range (true), video levels (false; also when it doesn't say, which means just that), or unreadable (null)
  function fullInside(desc) {
    try {
      var A = desc instanceof ArrayBuffer ? new Uint8Array(desc) : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength); if ((A[5] & 31) < 1) return null; var len = A[6] << 8 | A[7], B = [], z = 0;
      for (var i = 0; i < len; i++) { var v = A[8 + i]; if (z >= 2 && v === 3) { z = 0; continue; } z = v ? 0 : z + 1; B.push(v); }
      var p = 8, bit = function () { if (p >> 3 >= B.length) throw 0; var b = B[p >> 3] >> 7 - (p & 7) & 1; p++; return b; }, u = function (n) { var r = 0; while (n--) r = r * 2 + bit(); return r; }, ue = function () { var n = 0; while (!bit()) if (++n > 31) throw 0; return Math.pow(2, n) - 1 + u(n); };
      var prof = u(8); u(16); ue(); if ([100, 110, 122, 244, 44, 83, 86, 118, 128].indexOf(prof) >= 0) { if (ue() === 3) bit(); ue(); ue(); bit(); if (bit()) return null; }
      ue(); var poc = ue(); if (poc === 0) ue(); else if (poc === 1) return null; ue(); bit(); ue(); ue(); if (!bit()) bit(); bit(); if (bit()) { ue(); ue(); ue(); ue(); }
      if (!bit()) return false; if (bit()) { if (u(8) === 255) u(32); } if (bit()) bit(); if (!bit()) return false; u(3); return !!bit();
    } catch (e) { return null; }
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
  var busy = false, CUR = null;
  // while a reel is being made the page stays usable: every Reel Generator button shows how far it is (also one drawn meanwhile)
  function paint(b) {
    var l = b.querySelector(".rg-l"), n = b.querySelector(".rg-n"), on = !!CUR; b.classList.toggle("busy", on); b.setAttribute("aria-busy", on ? "true" : "false"); b.style.setProperty("--p", on ? String(CUR.p) : "0");
    if (l) l.textContent = on ? "GENERATING " + CUR.p + "%" : "REEL GENERATOR"; else if (on && !n) { n = document.createElement("span"); n.className = "rg-n"; b.querySelector(".rg-core").appendChild(n); } if (!l && n) { if (on) n.textContent = CUR.p + "%"; else n.remove(); }
  }
  function making() { [].forEach.call(document.querySelectorAll(".ba-reel-gen"), paint); }
  function warm() { return Promise.all([script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; }), script("/assets/reel-scan.js?v=3", function () { return !!window.BAReelScan; }), script("/assets/reel-scenes.js?v=12", function () { return !!window.BAReelScenes; }), script("/assets/depth.js?v=2", function () { return !!window.BADepth; })]).catch(function () {}); }
  // the sheet is up at once; the game and its video are filled in as they come
  function open(b, game) {
    var shade = shadeOf('<div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button></div><div class="rg-in"><div class="rg-load"></div></div>', "Reel Generator");
    Promise.all([within(Promise.resolve(game), 20000, null), within(warm(), 8000, null)]).then(function (r) { var g = r[0]; if (!g || !g.shots) throw new Error(); return videoFor(g).then(function (V) { if (shade.isConnected) pick2(b, g, V, shade); }); })
      .catch(function () { if (shade.isConnected) shade.querySelector(".rg-in").innerHTML = '<p class="rg-sub">This game couldn\u2019t be loaded. Close this and try again.</p>'; });
  }
  function button(getGame, opts) {
    opts = opts || {};
    var b = document.createElement("button");
    b.type = "button"; b.className = "ba-reel-gen" + (opts.pill ? " pill" : ""); b.title = "Reel Generator"; b.setAttribute("aria-label", "Make an Instagram reel of this game");
    b.innerHTML = '<i class="rg-ring"></i><span class="rg-core">' + CLAP + (opts.pill ? '<span class="rg-l">REEL GENERATOR</span>' : "") + "</span>";
    b._app = !!opts.app; if (CUR) paint(b);
    var near = function () { highlightsJson(); warm(); ["https://www.youtube.com", "https://i.ytimg.com", "https://www.google.com"].forEach(function (u) { var l = document.createElement("link"); l.rel = "preconnect"; l.href = u; document.head.appendChild(l); }); }; b.addEventListener("pointerenter", near, { once: true }); b.addEventListener("touchstart", near, { once: true, passive: true });
    b.addEventListener("click", function (e) { e.stopPropagation(); if (busy || document.querySelector(".rg-ui:not(.rg-pre)")) return; open(b, getGame()); });
    return b;
  }
  var X_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg>';
  // which video is this game's, and what's known of it
  function videoFor(g) {
    return highlightsJson().then(function (d) {
      var v = d && d.games && d.games[g.id]; if (!v || !v.id) return null;
      return within(indexOf(v.id), 5000, null).then(function (ix) { return { vid: v.id, ix: ix }; });
    }).catch(function () { return null; });
  }
  // while the reel's screens are up the rest of the page isn't drawn at all: everything goes to the reel
  var UP = 0, TOP = 0;
  function raise(el) {
    el.classList.add("rg-ui"); if (!UP++) { TOP = scrollY; [].forEach.call(document.querySelectorAll("iframe"), function (f) { if (/youtube/.test(f.src) && !el.contains(f)) try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*"); } catch (e) {} }); document.documentElement.classList.add("rg-up"); }
    if (!el.isConnected) document.body.appendChild(el); return el;
  }
  function lower(el) { if (!el.isConnected) return; el.remove(); if (PAGE) setTimeout(function () { if (PAGE && !document.querySelector(".rg-ui") && !busy) PAGE.leave(); }, 120); setTimeout(function () { if (!--UP) { document.documentElement.classList.remove("rg-up"); scrollTo({ top: TOP, behavior: "instant" }); } }, 0); }
  var SND_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5zM14.5 4.2v2a6 6 0 0 1 0 11.6v2a8 8 0 0 0 0-15.6z"/></svg>';
  function pick(btn, g) { open(btn, g); }
  function shadeOf(html, label) {
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box" role="dialog" aria-label="' + label + '">' + html + "</div>"; shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) lower(shade); }); return raise(shade);
  }
  // his plays that were found in the video, put in the reel's eight spots -- or null when there aren't enough
  function readyWith(who, have) {
    var all = who.all.filter(function (p) { return have[p.key] != null; }), go = function (L) { return filled(planOf(L, have)); };
    return go(all.filter(function (p) { return !LOOSE[p.key]; })) || go(all);
  }
  function canRead() { return !!(window.BAReelScan && window.BAReelScan.can()); }
  function pick2(btn, g, V, shade) {
    var read = V && wasRead(V.ix), have = V ? known(g, marksOf(g, V.vid), V.ix) : {}, list = eligible(g); if (read) list = list.filter(function (x) { return readyWith(x, have); });
    var can = canRead(), ok = V && (read || can), some = V && !read && list.some(function (x) { return readyWith(x, have); });
    shade.querySelector(".rg-in").innerHTML = '<p class="rg-sub">' + esc(g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score) + " \u00b7 a reel of:</p>" +
      (list.length && ok ? '<div class="rg-deck"><div class="rg-cards">' + list.map(function (x, i) {
        var T = g[x.side], pic = x.kind === "team" ? T.logo : x.p.img || "https://a.espncdn.com/i/headshots/nba/players/full/" + x.id + ".png";
        return '<button type="button" class="rg-card" data-i="' + i + '" style="--tc:' + esc(T.color || "#333") + '"><img alt="" class="' + (x.kind === "team" ? "logo" : "") + '" src="' + esc(pic) + '" draggable="false" onerror="this.style.visibility=\'hidden\'"><span><b>' + esc(x.name) + "</b><small>" + esc(x.sub) + "</small></span></button>"; }).join("") + "</div></div>" +
        '<button type="button" class="rg-go">Make the reel</button>' : "") +
      '<p class="rg-note">' + (!V ? "The NBA hasn\u2019t posted this game\u2019s highlight video yet. It\u2019s usually up soon after the final buzzer." : !list.length ? "Not enough highlights in this game for a reel." :
        read ? "Everyone with enough highlights in this game. Pick one and the reel makes itself." : can ? "This game\u2019s video hasn\u2019t been read yet. Click Make the reel, then <b>Share</b> or <b>Allow</b>. Every basket is found for you in 2 to 4 minutes, once. After that, every reel of this game starts right away." :
        "This game\u2019s video hasn\u2019t been read yet.") + "</p>" + (read ? "" : '<div class="rg-ready"></div>') +
      (V && !read && can ? '<button type="button" class="rg-plain rg-every">Get all the latest games ready (2 to 4 minutes each)</button>' : "");
    if (!read) readyGames(g).then(function (L) {
      var el = shade.querySelector(".rg-ready"); if (!el || !L.length || !window.BALive || !BALive.full) return;
      el.innerHTML = "<b>Ready right now</b><div>" + L.map(function (x, i) { return '<button type="button" data-g="' + i + '">' + esc(x.t.join(" at ")) + "<small>" + esc(dayOf(x.day)) + "</small></button>"; }).join("") + "</div>";
      el.addEventListener("click", function (e) { var q = e.target.closest("[data-g]"); if (!q) return; var x = L[+q.getAttribute("data-g")]; lower(shade); open(btn, window.BALive.full(x.id)); });
    });
    var at = function () { return dp ? dp.at() : 0; }, deck = shade.querySelector(".rg-cards"), dp = null, b = shade.querySelector(".rg-go");
    var go = function (i) {
      var x = list[i], r = V && readyWith(x, have); if (r) { lower(shade); return make(btn, g, x, r, V, have); }
      // (never a tap that does nothing: what it needs, and the other way to do it)
      if (!V) return told(shade, "The NBA hasn\u2019t posted this game\u2019s highlight video yet. It\u2019s usually up soon after the final buzzer.", function () { pick(btn, g); });
      if (!ok) return told(shade, "This game\u2019s video hasn\u2019t been read yet. Pick one of the games that are ready, or read this one on a computer: open bradley-analytics.com/indexer in Chrome or Edge and press Start.", function () { pick(btn, g); });
      // (asked for straight from the click: the browser wants it that way)
      window.BAReelScan.share().then(function (cap) { lower(shade); return scan(g, V, cap).then(function (ix) { cap.stop(); V.ix = ix; have = known(g, marksOf(g, V.vid), ix); r = readyWith(x, have); if (r) return make(btn, g, x, r, V, have); return pick(btn, g); }); }).catch(function (e) { if (/stopped/.test(e && e.message)) return; told(shade, /NotAllowed|denied/i.test(String(e && (e.name + e.message))) ? "Sharing wasn\u2019t allowed, so the video can\u2019t be read. Click Make the reel again and choose Share." : (e && e.message) || "Something went wrong. Try again.", function () { pick(btn, g); }); });
    };
    if (b) b.addEventListener("click", function () { go(at()); });
    var all = shade.querySelector(".rg-every"); if (all) all.addEventListener("click", function () { window.BAReelScan.share().then(function (cap) { lower(shade); return every(cap); }).catch(function () {}); });
    if (deck) script("/assets/depth.js?v=2", function () { return !!window.BADepth; }).then(function () { dp = window.BADepth(deck, { start: 0, onOpen: function (c, i) { go(i); } }); });
    // whoever is in front: his numbers and his first highlight are fetched while you're still looking, so the reel starts at once
    if (read && list.length && !PHONE) {
      var was = -1, held = 0, got = -1; prep(V);
      var iv = setInterval(function () {
        if (!shade.isConnected) { clearInterval(iv); if (PRE && !PRE.used) drop(); return; } var i = at(); if (i !== was) { was = i; held = 0; return; } if (++held < 2 || got === i || !list[i]) return; got = i;
        var x = list[i], r = readyWith(x, have); if (!r) return; aim(realOf(x, r, have), g, V); gathered(g, realOf(x, r, have), function () {}).catch(function () {});
      }, 300);
    }
  }
  // the games whose videos have been read: the ones kept with the site, and the ones the site's server has
  var rdy = null;
  function readyGames(g) {
    if (!rdy) rdy = Promise.all([highlightsJson(), fetch("/data/reel/ready.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }), fetch("/hlidx/list").then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })]).then(function (r) {
      var G = (r[0] && r[0].games) || {}, on = {}, kept = r[2] || {}; (r[1] || []).forEach(function (v) { on[v] = 1; }); Object.keys(kept).forEach(function (v) { if (kept[v] && Date.parse(kept[v].at || 0) > Date.parse("2027-01-01T04:20Z") && (kept[v].n || 0) >= 20) on[v] = 1; });
      return Object.keys(G).filter(function (id) { return G[id] && on[G[id].id]; }).map(function (id) { return { id: id, day: String(G[id].day || ""), t: G[id].teams || [] }; }).sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : a.id - b.id; }).slice(0, 12);
    });
    return rdy.then(function (L) { return L.filter(function (x) { return x.id !== String(g.id); }); }).catch(function () { return []; });
  }
  function dayOf(d) { return d.length === 8 ? new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""; }
  function told(shade, text, next, other) { if (shade.isConnected) lower(shade); var s = shadeOf('<div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button></div><p class="rg-sub">' + esc(text) + '</p><button type="button" class="rg-go">OK</button>' + (other ? '<button type="button" class="rg-plain rg-other">' + esc(other[0]) + "</button>" : ""), "Reel Generator"); if (other) s.querySelector(".rg-other").addEventListener("click", function () { lower(s); other[1](); }); s.querySelector(".rg-go").addEventListener("click", function () { lower(s); if (next) next(); }); }
  // reading this game's video, shown as it goes; kept on this computer, and on the site's server when the admin is signed in
  function scan(g, V, cap, label) {
    var box = document.createElement("div"), off = false; box.className = "rg-scan"; raise(box);
    box.innerHTML = '<div class="rg-sv"></div><div class="rg-st"><b>' + esc(label || "Finding every basket in " + g.away.tri + " at " + g.home.tri) + '</b><i></i><small>Keep this tab in front. This is done once for each game.</small><button type="button" class="rg-plain">Cancel</button></div>';
    box.querySelector("button").addEventListener("click", function () { off = true; });
    var bar = box.querySelector("i"), small = box.querySelector("small");
    return script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; }).then(function () { return window.BAReelScan.read({ vid: V.vid, g: g.id, periods: Math.max(4, g.period || 4), home: g.home.tri, cap: cap, box: box.querySelector(".rg-sv"), player: player, stopped: function () { return off; }, on: function (p, n) { bar.style.setProperty("--p", Math.round(p * 100) + "%"); if (n) small.textContent = Math.round(p * 100) + "% \u00b7 keep this tab in front. This is done once for each game."; } }); }).then(function (ix) {
      if (!wasRead(ix)) throw new Error("Too few baskets could be found in this video. Try again.");
      MEM[V.vid] = ix; try { localStorage.setItem("ba-reel-ix:" + V.vid, JSON.stringify(ix)); } catch (e) {}
      return script("/assets/account.js?v=10", function () { return !!window.BAAccount; }).then(function () { return script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; }); }).then(function () { return within(window.BAHLIndex.save(ix).then(function () { ix.kept = true; try { localStorage.setItem("ba-reel-ix:" + V.vid, JSON.stringify(ix)); } catch (e) {} }), 9000, null); }).catch(function () {}).then(function () { return ix; });
    }).then(function (ix) { lower(box); return ix; }, function (e) { lower(box); if (off) cap.stop(); throw e; });
  }
  // the latest games, one after the other
  function every(cap) {
    return Promise.all([highlightsJson(), script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; })]).then(function (r) {
      var G = (r[0] && r[0].games) || {}, L = Object.keys(G).map(function (id) { return { id: id, vid: G[id].id, day: G[id].day, t: G[id].teams || [] }; }).filter(function (x) { return x.vid; }).sort(function (a, b) { return a.day < b.day ? 1 : a.day > b.day ? -1 : a.id - b.id; }), days = {}, n = 0, bad = 0, kept = true;
      L = L.filter(function (x) { if (!days[x.day] && Object.keys(days).length >= 2) return false; return (days[x.day] = 1); });
      return Promise.all(L.map(function (x) { return indexOf(x.vid).then(function (ix) { x.ix = ix; }); })).then(function () {
        L = L.filter(function (x) { return !x.ix; }); var i = 0;
        return (function next() { var x = L[i++]; if (!x) return; return scan({ id: x.id, away: { tri: x.t[0] }, home: { tri: x.t[1] } }, { vid: x.vid }, cap, "Game " + i + " of " + L.length + ": " + x.t.join(" at ")).then(function (ix) { n++; if (!ix.kept) kept = false; }, function (e) { if (/stopped|Sharing was/.test(e && e.message)) { i = L.length; return; } bad++; }).then(next); })();
      }).then(function () { cap.stop(); told(document.createElement("div"), (L.length ? n + (n === 1 ? " game is" : " games are") + " ready." + (bad ? " " + bad + " couldn\u2019t be read." : "") + (n && !kept ? " They\u2019re kept on this computer only: sign in with your admin account first to have them in the app too." : "") : "All the latest games are ready already.")); });
    });
  }

  // ------------------------------------------------------------ YouTube's player, driven by messages
  // (the same player as the app's stories, asked the same way: that one is known to play on an iPhone. It counts as playing when its
  //  clock moves, whatever it says of itself, and it's called on until it answers)
  function player(host, vid, o) {
    var f = document.createElement("iframe"), P = { f: f, t: 0, at: 0, state: -1, raw: null, dur: 0, rate: 1, ok: false, muted: true, ct: null, mv: 0, moves: 0, born: performance.now(), re: 0 }; f.title = "Highlights"; f.setAttribute("allow", "autoplay; encrypted-media"); f.referrerPolicy = "strict-origin-when-cross-origin";
    P.cmd = function (fn, a) { if (fn === "pauseVideo") P.rest = true; else if (fn === "playVideo") P.rest = false; try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: fn, args: a || [] }), "*"); } catch (e) {} };
    P.now = function () { return P.state === 1 && P.at ? P.t + Math.min(1.2, (performance.now() - P.at) / 1000) * P.rate : P.t; };
    P.seek = function (t) { P.goal = t; P.t = t; P.at = 0; P.state = 3; P.ct = null; P.seeking = performance.now(); P.cmd("seekTo", [t, true]); P.cmd("playVideo"); };
    P.src = function (t) { return "https://www.youtube.com/embed/" + encodeURIComponent(vid) + "?autoplay=" + (o.play ? 1 : 0) + "&mute=1&controls=" + (o.controls ? 1 : 0) + "&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1&start=" + Math.max(0, Math.floor(t || 0)) + "&origin=" + encodeURIComponent(location.origin); };
    // (nothing came of it: loaded afresh, at the play)
    P.fresh = function (t) { P.re++; P.ok = false; P.ct = null; P.state = -1; P.raw = null; P.sk = true; P.clr = 0; P.goal = P.t = t; P.at = 0; P.born = performance.now(); P.seeking = 0; P.want = 1; f.src = P.src(t) + "&r=" + P.re; };
    P.on = function (e) {
      if (e.source !== f.contentWindow) return; var d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; } if (!d) return;
      var n = performance.now(); if (d.event === "onError") { P.err = d.info || 1; return; }
      if (!P.ok) { P.ok = true; P.okAt = n; if (o.play) { P.cmd("mute"); P.cmd("playVideo"); } }
      var q = d.event === "onStateChange" && typeof d.info === "number" ? { playerState: d.info } : d.info; if (!q || typeof q !== "object") return;
      if (typeof q.playbackRate === "number") P.rate = q.playbackRate; if (typeof q.duration === "number" && q.duration > 0) P.dur = q.duration; if (typeof q.playerState === "number") P.raw = q.playerState;
      var ct = q.currentTime;
      if (typeof ct === "number") {
        // (just sent somewhere else, it first tells where it was)
        if (P.seeking && P.goal != null && n - P.seeking < 6000 && (ct < P.goal - 2.5 || ct > P.goal + 14)) return; P.seeking = 0;
        if (P.ct != null && ct > P.ct + 0.02 && ct < P.ct + 3) { P.mv = n; P.moves++; if (P.raw !== 2 && !P.rest) P.state = 1; } P.ct = ct; P.t = ct; P.at = n;
      }
      if (typeof q.playerState === "number" && !P.seeking) { if (q.playerState === 1) { if (P.state !== 1) { P.state = 1; P.at = n; } } else P.state = q.playerState; }
      if (o.change) o.change(P);
    };
    addEventListener("message", P.on);
    f.addEventListener("load", function () { var n = 0, src = f.src; (function hello() { if (P.ok || ++n > 120 || !f.isConnected || f.src !== src) return; try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "rg", channel: "widget" }), "*"); } catch (e) {} setTimeout(hello, 100); })(); });
    f.src = P.src(o.start); host.appendChild(f); P.end = function () { removeEventListener("message", P.on); f.src = "about:blank"; f.remove(); };
    return P;
  }

  // ------------------------------------------------------------ the reel
  // (have: each play's moment in the video. files: your own video file, or clips, for a video to keep)
  function realOf(who, slots, have) { return Object.assign({}, who, { slots: slots.map(function (p) { var t = have[p.key]; return Object.assign({}, p, { real: t != null ? { s: Math.max(0, t - 7), e: t + 2.5, at: t } : null }); }) }); }
  // his numbers and pictures, asked for once
  var GOT = {};
  function gathered(g, who, set) {
    var k = g.id + ":" + who.id + ":" + who.slots.map(function (p) { return p.key; }).join(), q = GOT[k]; if (!q) { q = GOT[k] = { on: [], v: 0 }; q.p = script("/assets/reel-scenes.js?v=12", function () { return !!window.BAReelScenes; }).then(function () { return gather(g, who, function (v) { q.v = v; q.on.forEach(function (f) { f(v); }); }); }); q.p.catch(function () { delete GOT[k]; }); }
    q.on.push(set); set(q.v); return q.p;
  }
  // On a phone the reel is made on a page of its own (reel.html), with nothing else of the app on it: the app, its live games and
  // its stories together with a reel are more than an iPhone gives one page, and it shuts such a page down in the middle.
  // TRY: how many times that page was shut down anyway; each time it asks for less, and the reel still comes.
  var PAGE = window.BA_REEL_PAGE || null, TRY = PAGE ? PAGE.again || 0 : 0, NP = TRY > 1 ? 1 : 2;       // (two players take turns; one, if the phone has shut the page down before)
  function ownPage(g, who, V) {
    if (!PHONE || PAGE) return false; var w = window; try { if (window.top !== window && window.top.location.origin === location.origin) w = window.top; } catch (e) {}
    try { sessionStorage.setItem("ba:reel", JSON.stringify({ g: g, who: who.id, vid: V.vid, at: Date.now() })); } catch (e) { return false; }
    // (in the app it comes up over the app, which is put away meanwhile: closing it is instant, and nothing starts over)
    try { if (w.BAApp && w.BAApp.reel) { w.BAApp.reel(w === window ? TOP : null); return true; } } catch (e) {}
    w.location.assign("/reel.html"); return true;
  }
  function make(btn, g, who, slots, V, have, files, drawn) {
    if (!files && !drawn && ownPage(g, who, V)) return;
    who = realOf(who, slots, have);
    busy = true; CUR = { p: 1 }; making();
    // (the number keeps moving while it waits for the numbers, the pictures and the video)
    var to = 0.02, sh = 0.01, mv = setInterval(function () { sh = Math.max(sh, sh + (Math.max(to, Math.min(0.94, sh + 0.02)) - sh) * (to > sh ? 0.22 : 0.05)); var q = Math.max(1, Math.min(99, Math.round(sh * 100))); if (CUR && CUR.p !== q) { CUR.p = q; making(); } }, 120), ok = false;
    var set = function (p) { to = Math.max(to, p); };
    var opp = g[who.side === "home" ? "away" : "home"], F = null, D, draw, own = files || drawn; set(0.02);
    script("/assets/reel-scenes.js?v=12", function () { return !!window.BAReelScenes; }).then(function () { return Promise.all([gathered(g, who, function (v) { set(Math.max(0.02, v * (own ? 1 : 6))); }), filmFrom(files, who.slots)]); }).then(function (r) {
      D = r[0]; F = r[1]; set(own ? 0.1 : 0.9); if (F) D.clip = clipper(F); D.has = F ? F.cuts.map(Boolean) : null; D.chartsOnly = !!drawn; draw = window.BAReelScenes.plan(D);
      if (!own) { return watch(draw, D, g, who, V, { set: set, again: function () { open(btn, g); }, save: function (back, shut) { saveAs(btn, g, who, slots, V, have, back, shut); } }).then(function () { ok = true; }); }
      return (F ? (cutTo(F, draw), frameIt(F, draw, D.who, g, function (p) { set(0.1 + 0.2 * p); })) : Promise.resolve()).then(function () { return soundtrack(F, draw); }).then(function (snd) {
        var from = F ? 0.3 : 0.1, prog = function (p) { set(from + (1 - from) * p); };
        return encodeFast(draw, prog, F, snd).catch(function (e) { if (window.console) console.warn("reel: recording instead", e); return record(draw, prog, F, snd); });
      }).then(function (blob) {
        var nm = (who.name + "-vs-" + opp.tri + "-bradley-analytics").toLowerCase().replace(/[^a-z0-9]+/g, "-");
        return poster(draw).then(function (pic) { ok = true; done(blob, nm, pic, g, who, opp); });
      });
    }).catch(function (e) { alert((e && e.message) || "Couldn't make the reel."); })
      .then(function () { clearInterval(mv); busy = false; CUR = null; making(); if (ok) [].forEach.call(document.querySelectorAll(".ba-reel-gen"), function (b) { b.classList.add("done"); setTimeout(function () { b.classList.remove("done"); }, 2500); }); });
  }
  // a video to keep: a real file, for the camera roll or the share sheet (Instagram, Messages...). It's the same reel, in the same
  // order; its highlights are clips of yours, one for each spot (a spot without one is left out)
  function saveAs(btn, g, who, slots, V, have, back, shut) {
    var got = [null, null, null, null, null, null, null, null], all = null, WHAT = ["The best highlight", "Over the live windows", "The pass", "Before the heat map", "Before the trend line", "The clutch highlight", "From inside the circle", "Before the 3\u20135 man lineups"];
    var say = function (p) { var G = p.g || g, s = p.shot, d = Math.round(dist(s[3], s[4])), w = lastName(nameOf(G, p.by)), f = p.type === "pass" ? lastName(nameOf(G, p.from)) + " to " + w : w; return f + " \u00b7 " + (s[6] === 3 ? d + " ft three" : d < 5 ? "at the rim" : d + " ft jumper") + " \u00b7 " + (p.per > 4 ? "OT" : "Q" + p.per) + " " + clockOf(s); };
    var esc2 = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var shade = shadeOf('<div class="rg-h"><b>Save the video</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<p class="rg-sub">The same reel, as a video file for your camera roll, Instagram or Messages. YouTube\u2019s highlights can\u2019t be copied into a file, so add a clip of your own for each spot. A spot without one is left out.</p>' +
      '<div class="rg-slots">' + slots.map(function (p, i) { return '<label class="rg-slot" data-i="' + i + '"><b>' + (i + 1) + '</b><span><em>' + WHAT[i] + "</em><small>" + esc2(say(p)) + '</small></span><i>Add</i><input type="file" accept="video/*"></label>'; }).join("") + "</div>" +
      '<label class="rg-clips"><input type="file" accept="video/*" multiple><span>Add several at once, in this order</span></label>' +
      '<button type="button" class="rg-go rg-charts">Save without highlights</button>', "Save the video"), go = shade.querySelector(".rg-go"), gone = false; shade.style.zIndex = 2147483400;
    var draw = function () { var n = 0; got.forEach(function (f, i) { var r = shade.querySelector('.rg-slot[data-i="' + i + '"]'); r.classList.toggle("in", !!f); r.querySelector("i").textContent = f ? "\u2713" : "Add"; if (f) n++; }); go.textContent = all ? "Save it with this video" : n === 8 ? "Save the full reel" : n ? "Save it with " + n + (n === 1 ? " clip" : " clips") : "Save without highlights"; shade.querySelector(".rg-clips span").textContent = all ? all.name : "Add several at once, in this order"; };
    shade.addEventListener("change", function (e) {
      var r = e.target.closest(".rg-slot"), L = [].slice.call(e.target.files || []); if (!L.length) return;
      if (r) { got[+r.getAttribute("data-i")] = L[0]; all = null; } else if (L.length === 1) { all = L[0]; } else { all = null; var k = 0; L.slice(0, 8).forEach(function (f) { while (k < 8 && got[k]) k++; if (k < 8) got[k] = f; }); if (L.length >= 8) got = L.slice(0, 8); }
      draw();
    });
    shade.addEventListener("click", function (e) {
      if (e.target === go) { gone = true; lower(shade); if (shut) shut(); var any = got.some(Boolean); make(btn, g, who, slots, V, have, all ? [all] : any ? got : null, !all && !any); return; }
      if (e.target === shade || e.target.closest(".rg-x")) { lower(shade); if (!gone && back) back(); }
    });
  }
  function clipEls(files) {
    return Promise.all(files.map(function (f) {
      if (!f) return null; return new Promise(function (res) {
        var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(f);
        v.onloadeddata = function () { res(v); }; v.onerror = function () { res(null); }; setTimeout(function () { res(v.readyState >= 2 ? v : null); }, 6000);
      });
    }));
  }
  function poster(draw) {
    return new Promise(function (res) {
      try { var cv = document.createElement("canvas"); cv.width = W; cv.height = H; draw(cv.getContext("2d"), draw.starts[1] + 3.2); cv.toBlob(function (b) { res(b); }, "image/jpeg", 0.82); }
      catch (e) { res(null); }
    });
  }
  function done(blob, nm, pic, g, who, opp) {
    var url = URL.createObjectURL(blob), file = fileOf(blob, nm);
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box rg-done" role="dialog" aria-label="Your reel"><div class="rg-h"><b>Your reel is ready</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<video class="rg-vid" src="' + url + '" playsinline autoplay muted loop controls></video>' +
      '<div class="rg-acts"><button type="button" class="rg-save">' + (PHONE ? "Save or share" : "Download again") + '</button><button type="button" class="rg-post">Post to Community</button></div></div>';
    raise(shade); if (!PHONE) download(blob, nm + (/mp4/.test(blob.type) ? ".mp4" : ".webm"));
    var close = function () { lower(shade); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelector(".rg-save").addEventListener("click", function () { deliver(file, blob, nm); });
    shade.querySelector(".rg-post").addEventListener("click", function () {
      var title = who.name + " vs " + opp.tri + (g.final ? "" : " (live)");
      community().then(function (C) { close(); C.share({ kind: "reel", title: title, video: blob, poster: pic, game_id: g.id }); }).catch(function () { alert("Couldn't open Community."); });
    });
  }
  // ------------------------------------------------------------ the reel, with the highlights
  // Like the Kyrie reel: each highlight fills the frame, edge to edge. YouTube's own player is under the drawing, and the
  // drawing has a hole where a highlight goes. Two players take turns: while one plays, the other is already running, a few
  // seconds before its play, so each highlight starts on time and with nothing of YouTube's buttons over it. When a play
  // isn't there yet, the reel waits for it. Nothing is copied: the video is YouTube's, played where it is.
  // YouTube shows its title and buttons for the first seconds after a player starts or jumps. So no player is ever shown
  // until that's over (CLEAR), and each one is sent to its next play as early as it can be, out of sight.
  var CLEAR = 3900, PRE = null;
  function prep(V) { if (PRE && PRE.vid === V.vid && !PRE.used && PRE.box.isConnected) return; drop(); var box = stageOf(); box.classList.add("rg-pre", "rg-ui"); document.body.appendChild(box); PRE = { vid: V.vid, box: box, Y: [null, null], from: [0, 0] }; }
  function drop() { if (!PRE) return; clearInterval(PRE.iv); if (!PRE.used) { PRE.Y.forEach(function (P) { if (P) P.end(); }); PRE.box.remove(); } PRE = null; }
  function stageOf() { var box = document.createElement("div"); box.className = "rg-watch"; box.innerHTML = '<div class="rg-wf"><div class="rg-yt on"></div><div class="rg-yt"></div><canvas width="' + W + '" height="' + H + '"></canvas></div><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button><button type="button" class="rg-snd" hidden aria-label="Sound on">' + SND_SVG + "Sound on</button>"; return box; }
  function startsOf(draw, who) { return draw.plays.map(function (x) { var t = who.slots[x.slot].real.at; return Math.max(0, x.box[2] < W ? t - x.dur * 0.6 : t - x.dur + TAIL); }); }
  // (the basket goes in TAIL seconds before the highlight ends: the NBA's editor cuts to the next play 1.0 to 1.6 seconds after it)
  var TAIL = 1.3;
  // Where the play is in the wide picture, from its middle (-0.5 .. 0.5), x seconds from the basket: measured on 146 plays whose players and rims
  // were tracked. With the shooter until the ball leaves his hand, then in with it to the rim. d: the side the basket is on; dp: feet out from it
  var RIM = { 3: [0.196, 0.196, 0.18, 0.176, 0.169, 0.162, 0.154, 0.14], m: [0.2, 0.188, 0.186, 0.159, 0.153, 0.12, 0.11, 0.107], c: [0.2, 0.176, 0.154, 0.142, 0.122, 0.113, 0.1, 0.1] }, RAT = [-4, -3, -2.4, -1.8, -1.2, -0.6, 0, 0.6];
  function rimAt(k, x) { var R = RIM[k]; if (x <= RAT[0]) return R[0]; for (var i = 1; i < RAT.length; i++) if (x <= RAT[i]) return R[i - 1] + (R[i] - R[i - 1]) * (x - RAT[i - 1]) / (RAT[i] - RAT[i - 1]); return R[7]; }
  function playAt(d, k, dp, x) { var rim = rimAt(k, x), up = k === "3" ? -1.45 : k === "m" ? -1.05 : -0.55, far = k === "c" ? Math.max(dp, Math.min(15, -5.2 * (x + 0.45))) : dp, from = rim - 0.0205 * far, e = Math.max(0, Math.min(1, (x - up) / (-0.12 - up))); e = e * e * (3 - 2 * e); return d * Math.max(-0.33, from + (rim - 0.02 - from) * e); }
  function jump(P, t) { P.sk = true; P.clr = 0; P.want = 1; P.cmd("setPlaybackRate", [1]); P.seek(Math.max(0, t)); }
  function speed(P, r) { var n = performance.now(); if (P.want !== r && (r === 1 || n - (P.rt || 0) > 900)) { P.rt = n; P.want = r; P.cmd("setPlaybackRate", [r]); } }
  function clear(P, n) { if (P.state === 1 && P.at && P.sk !== false) { P.sk = false; P.clr = n + CLEAR; } return P.sk === false && P.clr && n >= P.clr; }
  // his first two highlights, running out of sight and waiting just before the play
  function aim(who, g, V) {
    var X = PRE; if (!X || X.used || !window.BAReelScenes) return; X.from = startsOf({ plays: BAReelScenes.first() }, who);
    X.from.forEach(function (f, k) { if (X.Y[k]) jump(X.Y[k], f - 4.4); }); if (!X.Y[0]) X.Y[0] = mkp(X.box, 0, V.vid, X.from[0] - 4.4);
    if (!X.iv) X.iv = setInterval(function () { if (X.used) return; var n = performance.now(); if (!X.Y[1] && X.Y[0] && X.Y[0].state === 1) X.Y[1] = mkp(X.box, 1, V.vid, X.from[1] - 4.4); X.Y.forEach(function (P, k) { if (P) wait(P, X.from[k], n); }); }, 120);
  }
  function wait(P, from, n) {
    if (P.ok && P.state !== 1 && P.state !== 3 && n - (P.ask || 0) > 1500) { P.ask = n; P.cmd("playVideo"); }
    var ok = clear(P, n), left = from - P.now(); if (P.state !== 1) return; if (left < -0.1) return jump(P, from - 4.4); if (ok && left < 1.3) speed(P, 0.25); else speed(P, 1);
  }
  var LAID = "width:854px;height:480px;transform-origin:0 0;will-change:transform;transform:";
  function mkp(box, k, vid, t) { var h = box.querySelectorAll(".rg-yt")[k], P = player(h, vid, { play: true, start: Math.max(0, Math.floor(t)) }); P.sk = true; P.want = 1; var w = box.querySelector(".rg-wf"), ih = w.clientHeight * 1.12, iw = ih * 16 / 9; P.f.style.cssText = LAID + "translate3d(" + (w.clientWidth - iw) / 2 + "px," + (w.clientHeight - ih) / 2 + "px,0) scale(" + ih / 480 + ")"; return P; }
  function watch(draw, D, g, who, V, next) {
    var pre = PRE && PRE.vid === V.vid && !PRE.used && PRE.box.isConnected ? PRE : null, OVER = 1.2, box = pre ? pre.box : stageOf(), up = false, started = null, begun = new Promise(function (r) { started = r; });
    if (pre) { pre.used = true; clearInterval(pre.iv); PRE = null; } else drop();
    box.classList.add("rg-pre", "rg-ui"); if (!box.isConnected) document.body.appendChild(box);
    // (its first highlight is running: the reel pops up, with Share and Save on it)
    function show() { if (up) return; up = true; if (PAGE) PAGE.shown(); box.classList.remove("rg-pre"); raise(box); if (next.set) next.set(1); if (started) { started(); started = null; } }
    var acts = document.createElement("div"); acts.className = "rg-bar"; acts.innerHTML = '<button type="button" class="rg-save" data-a="share">Share</button><button type="button" class="rg-save" data-a="save">' + (PHONE ? "Save video" : "Download video") + "</button>"; box.appendChild(acts);
    var wf = box.querySelector(".rg-wf"), cv = box.querySelector("canvas"), c = cv.getContext("2d"), holes = box.querySelectorAll(".rg-yt"), TOUCH = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent), loud = !TOUCH, raf = 0, over = false; holes[0].classList.remove("on");
    var side = sideOf(marksOf(g, V.vid), V.ix), from = startsOf(draw, who); draw.plays.forEach(function (x, k) { var y = draw.plays[k + 1]; if (NP === 1 && y && Math.abs(x.at + x.dur - y.at) < 0.05) from[k] = Math.max(0, from[k + 1] - x.dur); });      // (one player, and the next highlight comes straight after: the same stretch of video, played on)
    var Q = draw.plays.map(function (x, k) {
      var p = who.slots[x.slot], t = p.real.at, at1 = who.side === "home" ? side : side === "L" ? "R" : side === "R" ? "L" : null, flip = p.per > 2;
      return { at: x.at, dur: x.dur, out: x.out || 0, box: x.box, slot: x.slot, from: from[k], hit: t - from[k], ft: dist(p.shot[3], p.shot[4]), dp: Math.max(0, p.shot[4] / 10), cl: p.shot[6] === 3 ? "3" : dist(p.shot[3], p.shot[4]) > 8 ? "m" : "c", to: !at1 ? 0 : (at1 === "L") !== flip ? -1 : 1 };
    });
    // (how long before its play a player is sent there: the small window's has to lose its button first)
    function lead(q) { return q.box[3] > q.box[2] ? 0.9 : 4.4; }
    // (player i % NP has play i: two take turns, or on a phone one does them all)
    var Y = pre ? pre.Y : [null, null], T = 0, last = 0, on = -1, held = 0, played = 0, missed = 0, stall = 0, PAINT = 0, t00 = performance.now(), next2 = [0, 1].slice(0, NP);
    [0, 1].slice(0, NP).forEach(function (k) { if (Y[k] && Math.abs(Q[k].from - Y[k].now() - 1) > 4.5) jump(Y[k], Q[k].from - lead(Q[k])); }); if (!Y[0]) Y[0] = mkp(box, 0, V.vid, Q[0].from - lead(Q[0]));
    try { wf.style.background = "#050505 url(" + draw.wall().toDataURL("image/jpeg", 0.9) + ") 0 0/100% 100%"; } catch (e) {}
    D.clip = function () { return { hole: true }; };
    function place(i, u) {
      if (!Y[i % NP] || Y[i % NP].lay) return;
      var q = Q[i], h = holes[i % NP], f = Y[i % NP].f, k = wf.clientWidth / W, b = q.box.map(function (v) { return v * k; }), ih = Math.max(b[3], b[2] * 9 / 16) * OVER, iw = ih * 16 / 9, pan = 0;
      if (b[3] > b[2]) {
        // (until YouTube's buttons are gone, the middle of the picture, where they are, stays outside the frame)
        var n = performance.now(), P = Y[i % NP], ok = P.sk === false && P.clr && n >= P.clr + 200, go = q.to ? playAt(q.to, q.cl, q.dp, u - q.hit) : 0, no = 0.5 * b[2] / iw + 0.04, d = Math.min(0.1, (n - (q.pn || 0)) / 1000);
        if (!ok) { if (Math.abs(go) < no) go = (q.sd || (go < 0 ? -1 : go > 0 ? 1 : q.to || 1)) * no; else q.sd = go < 0 ? -1 : 1; } q.px = q.px == null || !u || !ok && q.px * go < 0 ? go : q.px + (go - q.px) * (1 - Math.exp(-d / 0.24)); q.pn = n; pan = q.px;
      }
      var x = Math.min(0, Math.max(b[2] - iw, b[2] / 2 - (0.5 + pan) * iw));
      h.style.cssText = "left:" + b[0] + "px;top:" + b[1] + "px;width:" + b[2] + "px;height:" + b[3] + "px;border-radius:" + (q.box[2] < W ? 16 * k : 0) + "px"; f.style.cssText = LAID + "translate3d(" + x + "px," + (b[3] - ih) / 2 + "px,0) scale(" + ih / 480 + ")";
      // (the first play leaves as it does in the Kyrie reel: the picture tips back into the court that's drawn around it)
      var out = q.out ? (u - q.dur + q.out) / q.out : 0; if (out > 0) { out = Math.min(1, out); var e = out * out * (3 - 2 * out); h.style.transformOrigin = "50% 60%"; h.style.transform = "perspective(" + Math.round(b[2] * 2.2) + "px) translate(" + (b[2] * 0.22 * e).toFixed(1) + "px," + (b[3] * 0.06 * e).toFixed(1) + "px) rotateY(" + (-26 * e).toFixed(2) + "deg) scale(" + (1 - 0.5 * e).toFixed(3) + ")"; h.style.opacity = (1 - Math.pow(out, 2.2)).toFixed(3); }
    }
    function wait0() { if (performance.now() - PAINT < 40) return; PAINT = performance.now(); c.clearRect(0, 0, W, H); c.save(); c.globalAlpha = 1; draw(c, Q[0].at + Q[0].dur + 2.6); c.restore(); }
    function quiet(P, m) { if (P.muted !== m) { P.muted = m; P.cmd(m ? "mute" : "unMute"); } }
    // a play that's over: its player goes straight to the one after next
    function release(o) {
      var k = o % NP, j = o + NP, R = Y[k]; if (next2[k] !== o || !R) return; next2[k] = j; if (NP === 1 && Q[j] && Math.abs(Q[o].at + Q[o].dur - Q[j].at) < 0.05) return; quiet(R, true); holes[k].classList.remove("on");
      if (Q[j]) { place(j, 0); jump(R, Q[j].from - Math.max(lead(Q[j]), Math.min(12, Q[j].at - T - 0.6))); } else R.cmd("pauseVideo");
    }
    function tick() {
      raf = requestAnimationFrame(tick); var n = performance.now(), dt = Math.min(0.1, (n - last) / 1000); last = n; if (over) return;
      var i = -1; Q.forEach(function (q, k) { if (T >= q.at && T < q.at + q.dur) i = k; });
      if (NP > 1 && !Y[1] && Y[0] && (Y[0].state === 1 || missed) && !tapped) { var q1 = Q[next2[1]] || Q[1]; Y[1] = mkp(box, 1, V.vid, q1.from - Math.max(lead(q1), Math.min(12, q1.at - T - 0.6))); }
      // the players out of sight: on their way to their next play, arriving as its turn comes
      Y.forEach(function (P, k) {
        if (!P) return; if (P.err) return; var j = next2[k], q = Q[j]; if (!q || on === j) return; var due = Math.max(0, q.at - T), ok = clear(P, n), left = q.from - P.now();
        if (P.ok && P.state !== 1 && n - Math.max(P.ask || 0, P.seeking || 0) > 1200) { P.ask = n; P.cmd("mute"); P.cmd("playVideo"); } if (!P.moves && n - P.born > 9000 && P.re < 2) P.fresh(q.from - 2);
        if (P.state !== 1) return; if (left < -0.6 && due > 0.2) return jump(P, q.from - Math.max(lead(q), Math.min(12, due)));
        if (due > 0.05) speed(P, left - due > 0.5 ? 2 : left - due < -0.5 ? (ok ? 0.5 : 1) : Math.abs(left - due) < 0.2 ? 1 : P.want); else speed(P, left > 1.2 && ok ? 2 : 1);
      });
      if (on >= 0 && i !== on) { release(on); on = -1; }                       // (over: its player goes to its next play at once)
      if (i >= 0 && on !== i) {
        // is it there? its player running, at the play (and, in the small window that shows the whole picture, its button gone)
        var P = Y[i % NP], q = Q[i], tall = q.box[3] > q.box[2], runs = P && P.state === 1 && P.at, ok = P && clear(P, n), late = P ? q.from - P.now() : 9; place(i, 0); held = held || n;
        var ready = runs && (tall || ok) && late < 0.35 && late > -2, waited = n - held;
        // (the first one takes its time out of sight, as far as the picture "Generating" goes. A phone that won't start a video by itself
        //  gets the video to tap, once. A highlight is always waited for: a reel is its highlights)
        if (!ready && !(runs && !tall && late < 0.35 && late > -2 && waited > 2500)) {
          var R = P && P.re || 0, still = P ? n - Math.max(P.born, P.mv || 0) : 0;
          if (runs && (late <= -2 || late > 8) && n - (P.jp || 0) > 2600) { P.jp = n; jump(P, q.from - 0.5); }
          if (P && !runs && n - (P.ask || 0) > 700) { P.ask = n; P.cmd("mute"); P.cmd("playVideo"); }
          if (P && !runs && !P.moves && P.ok && n - P.okAt > 4200 && !tapped && i === 0) { askTap(P); return; }
          if (P && !runs && !tapped && R < 3 && still > (P.ok ? 7000 : 9000)) P.fresh(q.from - (tall ? 0.9 : 2));
          if (i === 0 && next.set) next.set(0.9 + 0.1 * Math.min(0.9, (n - t00) / 9000));
          if (!up && !tapped && waited > 32000) { show(); return fail(P); } if (!up) return;
          box.classList.toggle("rg-hold", waited > 700 && !tapped);
          if (tapped || waited < 20000) { if (i > 0) { c.clearRect(0, 0, W, H); draw(c, Math.max(0, q.at - 0.02)); } else if (!tapped) wait0(); return; }
          if (!played) return fail(P); box.classList.remove("rg-hold");
          missed++; if (Y[i % NP]) { if (next2[i % NP] === i) release(i); } held = 0; T = q.at + q.dur + 0.001; on = -1; return;
        }
        played++; untap(); box.classList.remove("rg-hold");
        if (on >= 0 && on !== i) release(on); on = i; held = 0; speed(P, 1); show(); holes[i % NP].classList.add("on"); (NP > 1 && holes[1 - i % NP].classList.remove("on")); if (loud) quiet(P, false); dt = 0;
      }
      if (on >= 0 && i !== on) release(on);
      // (while a highlight plays the reel goes by the video's own clock: the chart comes in right after the basket, however the video runs)
      var VP = on >= 0 && on === i ? Y[on % NP] : null;
      if (VP && dt) { var vt = Q[on].at + VP.now() - Q[on].from; if (VP.state === 3 && (stall += dt) < 4) dt = 0; else if (VP.state === 1) { stall = 0; if (vt > T + 0.5 && vt < T + 8) { T = Math.min(vt, Q[on].at + Q[on].dur); dt = 0; } else if (Math.abs(vt - T) < 2.5) dt = Math.max(0, dt + (vt - T) * 0.07); } } else stall = 0;
      T += dt;
      if (T >= draw.total) return end();
      if (i >= 0 && on === i) place(i, T - Q[i].at);
      if (n - PAINT < 29) return; PAINT = n; c.clearRect(0, 0, W, H); draw(c, T);
    }
    // YouTube's own picture with its play button: a tap on it starts it, and from then on the reel runs by itself, with that one player
    var tapped = false; 
    function askTap(P) {
      if (tapped) return; tapped = true; if (NP > 1) { if (Y[1]) { Y[1].end(); Y[1] = null; } NP = 1; next2 = [0]; } show(); c.clearRect(0, 0, W, H); var iw = wf.clientWidth, ih = iw * 9 / 16, h = holes[0]; h.classList.add("on");
      h.style.cssText = "left:0;top:" + (wf.clientHeight - ih) / 2 + "px;width:" + iw + "px;height:" + ih + "px;z-index:4;pointer-events:auto"; P.f.style.cssText = LAID + "scale(" + ih / 480 + ")"; P.lay = 1; box.classList.add("rg-tapme");
      var t = document.createElement("div"); t.className = "rg-tapt"; t.innerHTML = "<b>Tap the video to start the reel</b><span>Your phone wants one tap before it plays video. Low Power Mode does this: Settings &rsaquo; Battery.</span>"; wf.appendChild(t);
    }
    function untap() { if (!box.classList.contains("rg-tapme")) return; box.classList.remove("rg-tapme"); tapped = false; var t = wf.querySelector(".rg-tapt"); if (t) t.remove(); if (Y[0]) Y[0].lay = 0; }
    function fail(P) { box.classList.remove("rg-hold"); panel("<p>YouTube\u2019s video for this game didn\u2019t load. Check your connection and try again. <small>(" + (P ? P.err ? "error " + P.err : (P.ok ? "answered" : "no answer") + ", state " + P.raw + ", moved " + P.moves + ", tries " + P.re : "no player") + ")</small></p>" + '<button type="button" class="rg-go" data-a="retry">Try again</button><button type="button" data-a="x">Done</button>'); }
    // (from the top)
    function restart() { over = false; played = missed = 0; on = -1; T = 0; held = 0; next2 = [0, 1].slice(0, NP); last = performance.now(); [0, 1].slice(0, NP).forEach(function (k) { if (!Y[k]) return; quiet(Y[k], true); holes[k].classList.remove("on"); jump(Y[k], Q[k].from - Math.max(lead(Q[k]), Math.min(12, Q[k].at - 0.6))); }); var e = box.querySelector(".rg-end"); if (e) e.remove(); }
    function panel(html) { over = true; Y.forEach(function (P) { if (P) P.cmd("pauseVideo"); }); var e = document.createElement("div"); e.className = "rg-end"; e.innerHTML = html; wf.appendChild(e); }
    function end() { if (PAGE) PAGE.done(); draw(c, draw.total - 0.01); panel((missed ? "<p>" + (played ? missed + (missed === 1 ? " highlight" : " highlights") + " didn\u2019t load in time." : "YouTube\u2019s clips didn\u2019t start on this phone. If Low Power Mode is on, turn it off in Settings > Battery.") + " <small>(" + played + "/" + Q.length + ", " + (Y[0] ? Y[0].err ? "e" + Y[0].err : "s" + Y[0].state : "-") + ")</small></p>" : "") + '<button type="button" class="rg-go" data-a="re">Watch again</button><button type="button" data-a="again">Another player</button><button type="button" data-a="x">Done</button>'); }
    function close() { cancelAnimationFrame(raf); cancelAnimationFrame(raf + 1); D.clip = null; if (started) { started(); started = null; } Y.forEach(function (P) { if (P) P.end(); }); lower(box); }
    box._off = function () { if (box.isConnected) close(); };
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var a = b.getAttribute("data-a");
      if (b.classList.contains("rg-snd")) { loud = true; if (on >= 0) quiet(Y[on % NP], false); b.hidden = true; return; }
      if (a === "retry") { var e0 = box.querySelector(".rg-end"); if (e0) e0.remove(); t00 = performance.now(); over = false; held = 0; Y.forEach(function (P, k) { if (P) { P.err = 0; P.moves = 0; P.fresh(Q[next2[k]] ? Q[next2[k]].from - 1 : 0); } }); return; } if (a === "re") return restart(); if (a === "share" || a === "save") { Y.forEach(function (P) { if (P) P.cmd("pauseVideo"); }); var was = over; over = true; return next.save(function () { over = was; last = performance.now(); if (!was) Y.forEach(function (P) { if (P) P.cmd("playVideo"); }); }, close); } close(); if (a === "x" || b.classList.contains("rg-x")) { if (PAGE) PAGE.leave(); return; } if (a === "again") next.again();
    });
    box.querySelector(".rg-snd").hidden = !TOUCH; last = performance.now(); tick(); return begun;
  }

  // a link that opens this same reel, through the phone's own share sheet (a computer copies it)
  function share(g, who, b) {
    var url = "https://bradley-analytics.com/?reel=" + encodeURIComponent(g.id) + "&who=" + encodeURIComponent(who.id), t = who.name + (/s$/.test(who.name) ? "\u2019" : "\u2019s") + " reel \u00b7 " + g.away.tri + " at " + g.home.tri;
    if (PHONE && navigator.share) return navigator.share({ title: t, text: t, url: url }).catch(function () {});
    var said = function () { var o = b.textContent; b.textContent = "Link copied"; setTimeout(function () { b.textContent = o; }, 1800); };
    return (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(said).catch(function () { window.prompt("Copy this link", url); });
  }
  // such a link, opened: the reel is got ready and comes up
  function linked() {
    var m; try { m = new URLSearchParams(location.search); } catch (e) { return; } var id = m.get("reel"), w = m.get("who"); if (!/^\d+$/.test(id || "")) return; var n = 0;
    (function look() {
      if (!window.BALive || !BALive.full) { if (n++ < 80) setTimeout(look, 250); return; }
      var box = document.createElement("div"); box.className = "rg-wait rg-ui"; box.innerHTML = "<div><i></i><b>Getting the reel ready</b></div>"; document.body.appendChild(box); var bar = setInterval(function () { box.querySelector("i").style.setProperty("--p", (CUR ? CUR.p : 1) + "%"); }, 200), b = document.createElement("button");
      Promise.all([within(Promise.resolve(BALive.full(id)), 20000, null), within(warm(), 8000, null)]).then(function (r) { var g = r[0]; if (!g || !g.shots) throw 0; return videoFor(g).then(function (V) {
        var x = eligible(g).filter(function (q) { return q.id === w; })[0], have = V && V.ix ? known(g, marksOf(g, V.vid), V.ix) : {}, s = x && readyWith(x, have); if (!s) { open(b, g); return; } return make(b, g, x, s, V, have);
      }); }).catch(function () {}).then(function () { clearInterval(bar); box.remove(); });
    })();
  }
  // reel.html: the reel that was asked for in the app
  function page(set) {
    PAGE = window.BA_REEL_PAGE || null; var q = null, iv = 0; try { q = JSON.parse(sessionStorage.getItem("ba:reel") || "null"); } catch (e) {} if (!q || !q.g) return Promise.reject(new Error("none"));
    var g = q.g, b = document.createElement("button"); return within(warm(), 9000, null).then(function () { return indexOf(q.vid); }).then(function (ix) {
      var V = { vid: q.vid, ix: ix }, x = eligible(g).filter(function (z) { return z.id === q.who; })[0], have = known(g, marksOf(g, q.vid), ix), r = x && readyWith(x, have); if (!r) throw new Error("none");
      if (PAGE && PAGE.gone) return; set(x); iv = setInterval(function () { if (CUR) set(null, CUR.p); }, 150); return make(b, g, x, r, V, have);
    }).then(function () { clearInterval(iv); }, function (e) { clearInterval(iv); throw e; });
  }
  // (the app takes the reel away: nothing of it stays)
  function off() { PAGE = null; }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", linked); else setTimeout(linked, 0);

  function community() {
    try { if (window.top !== window && window.top.BACommunity) return Promise.resolve(window.top.BACommunity); } catch (e) {}
    if (window.BACommunity) return Promise.resolve(window.BACommunity);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = "/assets/community.js?v=5"; sc.onload = function () { res(window.BACommunity); }; sc.onerror = rej; document.head.appendChild(sc); });
  }

  window.BAReel = { page: page, off: off, button: button, eligible: eligible, _plan: planOf, _watch: watch, _gather: gather, _film: filmFrom, _cut: cutTo, _clipper: clipper, _ready: ready, _frame: frameIt, _sound: soundtrack, _make: make, _open: open, _known: known, _with: readyWith, _scan: scan, _read: wasRead, _index: indexOf, _record: record, _encode: encodeFast };
})();
