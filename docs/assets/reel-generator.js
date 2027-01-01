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
  var W = 720, H = 1280, FPS = 30, PHONE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent), K = PHONE ? 1 : 1.5;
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
  function dist(x, y) { return Math.hypot(x, y - 52.5) / 10; }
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
      p.late = p.per >= 4; p.far = d; p.big = (s[6] === 3 ? 3 : d < 5 ? 1.6 : 1) + (d > 27 ? 1.2 : 0) + (/alley/i.test(x) ? 3.5 : /dunk/i.test(x) ? 3 : 0);
      p.clutch = p.late ? 3 + 4 * (1 - Math.min(1, margin(s[0]) / 12)) + 3 * Math.max(0, (s[0] - 2400) / 480) : 0;
    });
    return out.sort(function (p, q) { return p.shot[0] - q.shot[0]; });
  }
  // the reel's eight spots, in its order; ok: what the scene after it needs; by: how good a play is for it
  var ROLES = [
    { n: "The best play", by: function (p) { return p.big + p.clutch; }, ok: function (p) { return p.type === "score"; } },
    { n: "Over the live windows", by: function (p) { return p.big; } },
    { n: "The pass", by: function (p) { return p.big + (p.type === "pass" ? 3 : 0); }, ok: function (p) { return !!p.from; }, must: true },
    { n: "For the heat map", by: function (p) { return p.big; }, ok: function (p) { return p.type === "score"; } },
    { n: "For the trend line", by: function (p) { return p.big; } },
    { n: "The clutch play", by: function (p) { return p.clutch * 2 + p.shot[0] / 2880; }, ok: function (p) { return p.type === "score"; } },
    { n: "For the circle", by: function (p) { return (p.far > 14 ? 5 : 0) + p.big; }, ok: function (p) { return p.type === "score"; } },
    { n: "Before the lineups", by: function (p) { return p.big; } }
  ], ORDER = [2, 0, 5, 6, 3, 1, 4, 7], NEED = 7;
  // the best play for spot i that isn't taken (have: plays whose moment in the video is known already -- those first)
  function best(i, all, used, have) {
    var R = ROLES[i], L = all.filter(function (p) { return !used[p.key] && (!R.ok || R.ok(p)); });
    var v = function (p) { return R.by(p) + (have && have[p.key] != null ? 100 : 0); };
    return L.sort(function (a, b) { return v(b) - v(a); })[0] || null;
  }
  function planOf(all, have, out) {
    var used = Object.assign({}, out || {}), r = [];
    ORDER.forEach(function (i) { var p = best(i, all, used, have); if (p) used[p.key] = 1; r[i] = p; });
    return r;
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
  function known(g, M, ix) {
    var have = Object.assign({}, M.at);
    if (wasRead(ix)) ix.plays.forEach(function (p) {
      if (!sure(p)) return; var t = timeOf(p.per || 1, p.clk || 0), b = null, bd = 6;
      (g.shots || []).forEach(function (s) { if (!s[5] || (String(p.p[0][0]) !== String(s[1]) && fold(p.p[0][1]) !== fold(nameOf(g, s[1])))) return; var d = Math.abs(t - s[0]); if (d < bd) { bd = d; b = s; } });
      if (b && have[keyOf(b)] == null && !M.no[keyOf(b)]) have[keyOf(b)] = p.s + 5.5 + (b[6] === 3 ? 1.3 : 0.4);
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
          F.cuts.push({ v: v, el: whole ? 0 : i, s: whole ? p.real.s : 0, e: whole ? Math.min(p.real.e, v.duration) : v.duration, cx: [], hit: whole ? p.real.at : null });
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
      var c = F.cuts[p.slot]; if (!c) return; if (c.hit != null) { c.at = Math.max(0, Math.min(c.hit - p.dur * 0.64, c.v.duration - p.dur - 0.05)); c.e = c.v.duration; return; } var len = c.e - c.s, live = c.s + Math.min(len, Math.max(p.dur, len * 0.62)), m = pop(F.audio && F.audio[c.el], c.s, live);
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
  function warm() { return Promise.all([script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; }), script("/assets/reel-scan.js?v=2", function () { return !!window.BAReelScan; }), script("/assets/reel-scenes.js?v=8", function () { return !!window.BAReelScenes; }), script("/assets/depth.js?v=2", function () { return !!window.BADepth; })]).catch(function () {}); }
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
    b._app = !!opts.app;
    var near = function () { highlightsJson(); warm(); ["https://www.youtube-nocookie.com", "https://i.ytimg.com", "https://www.google.com"].forEach(function (u) { var l = document.createElement("link"); l.rel = "preconnect"; l.href = u; document.head.appendChild(l); }); }; b.addEventListener("pointerenter", near, { once: true }); b.addEventListener("touchstart", near, { once: true, passive: true });
    b.addEventListener("click", function (e) { e.stopPropagation(); if (busy || document.querySelector(".rg-ui")) return; open(b, getGame()); });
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
    el.classList.add("rg-ui"); if (!UP++) { TOP = scrollY; [].forEach.call(document.querySelectorAll("iframe"), function (f) { if (/youtube/.test(f.src)) try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*"); } catch (e) {} }); document.documentElement.classList.add("rg-up"); }
    document.body.appendChild(el); return el;
  }
  function lower(el) { if (!el.isConnected) return; el.remove(); setTimeout(function () { if (!--UP) { document.documentElement.classList.remove("rg-up"); scrollTo({ top: TOP, behavior: "instant" }); } }, 0); }
  var SND_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5zM14.5 4.2v2a6 6 0 0 1 0 11.6v2a8 8 0 0 0 0-15.6z"/></svg>';
  function pick(btn, g) { open(btn, g); }
  function shadeOf(html, label) {
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box" role="dialog" aria-label="' + label + '">' + html + "</div>"; shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) lower(shade); }); return raise(shade);
  }
  // his plays that were found in the video, put in the reel's eight spots -- or null when there aren't enough
  function readyWith(who, have) { return filled(planOf(who.all.filter(function (p) { return have[p.key] != null; }), have)); }
  function canRead() { return !!(window.BAReelScan && window.BAReelScan.can()); }
  function pick2(btn, g, V, shade) {
    var read = V && wasRead(V.ix), have = V ? known(g, marksOf(g, V.vid), V.ix) : {}, list = eligible(g); if (read) list = list.filter(function (x) { return readyWith(x, have); });
    var can = canRead(), ok = V && (read || can), some = V && !read && list.some(function (x) { return readyWith(x, have); });
    shade.querySelector(".rg-in").innerHTML = '<p class="rg-sub">' + esc(g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score) + " \u00b7 a reel of:</p>" +
      (list.length ? '<div class="rg-deck"><div class="rg-cards">' + list.map(function (x, i) {
        var T = g[x.side], pic = x.kind === "team" ? T.logo : x.p.img || "https://a.espncdn.com/i/headshots/nba/players/full/" + x.id + ".png";
        return '<button type="button" class="rg-card" data-i="' + i + '" style="--tc:' + esc(T.color || "#333") + '"><img alt="" class="' + (x.kind === "team" ? "logo" : "") + '" src="' + esc(pic) + '" draggable="false" onerror="this.style.visibility=\'hidden\'"><span><b>' + esc(x.name) + "</b><small>" + esc(x.sub) + "</small></span></button>"; }).join("") + "</div></div>" +
        '<button type="button" class="rg-go">Make the reel</button>' : "") +
      '<p class="rg-note">' + (!V ? "The NBA hasn\u2019t posted this game\u2019s highlight video yet. It\u2019s usually up soon after the final buzzer." : !list.length ? "Not enough highlights in this game for a reel." :
        read ? "Everyone with enough highlights in this game\u2019s NBA video." : can ? "First reel of this game: your browser asks to share this tab. Click <b>Share</b> or <b>Allow</b>. Every basket in the video is then found for you, in 2 to 4 minutes. Every other reel of this game starts right away." :
        "This game\u2019s plays haven\u2019t been found in the video yet. That\u2019s done once, on a computer: open this game there in Chrome or Edge, click the Reel Generator and make any reel (or open bradley-analytics.com/indexer). After that it works here too.") + "</p>" +
      (V && !read && list.length ? '<button type="button" class="rg-plain rg-self">Or mark the plays yourself</button>' : "") + (V && can ? '<button type="button" class="rg-plain rg-every">Get all the latest games ready (2 to 4 minutes each)</button>' : "");
    var at = function () { return dp ? dp.at() : 0; }, deck = shade.querySelector(".rg-cards"), dp = null, b = shade.querySelector(".rg-go");
    var go = function (i) {
      var x = list[i], r = V && readyWith(x, have); if (r) { lower(shade); return make(btn, g, x, r, V, have); }
      // (never a tap that does nothing: what it needs, and the other way to do it)
      if (!V) return told(shade, "The NBA hasn\u2019t posted this game\u2019s highlight video yet. It\u2019s usually up soon after the final buzzer.", function () { pick(btn, g); });
      if (!ok) return told(shade, "This game isn\u2019t ready for reels yet. Its video has to be read once, on a computer: open bradley-analytics.com/indexer there in Chrome or Edge and press Start. Then it works here too, for every player.", function () { pick(btn, g); }, ["Mark the plays myself", function () { mark(btn, g, x, V); }]);
      // (asked for straight from the click: the browser wants it that way)
      window.BAReelScan.share().then(function (cap) { lower(shade); return scan(g, V, cap).then(function (ix) { cap.stop(); V.ix = ix; have = known(g, marksOf(g, V.vid), ix); r = readyWith(x, have); if (r) return make(btn, g, x, r, V, have); return pick(btn, g); }); }).catch(function (e) { if (/stopped/.test(e && e.message)) return; told(shade, /NotAllowed|denied/i.test(String(e && (e.name + e.message))) ? "Sharing wasn\u2019t allowed, so the video can\u2019t be read. Click Make the reel again and choose Share." : (e && e.message) || "Something went wrong. Try again.", function () { pick(btn, g); }); });
    };
    if (b) b.addEventListener("click", function () { go(at()); });
    var self = shade.querySelector(".rg-self"); if (self) self.addEventListener("click", function () { var x = list[at()]; lower(shade); mark(btn, g, x, V); });
    var all = shade.querySelector(".rg-every"); if (all) all.addEventListener("click", function () { window.BAReelScan.share().then(function (cap) { lower(shade); return every(cap); }).catch(function () {}); });
    if (deck) script("/assets/depth.js?v=2", function () { return !!window.BADepth; }).then(function () { dp = window.BADepth(deck, { start: 0, onOpen: function (c, i) { go(i); } }); });
  }
  function told(shade, text, next, other) { if (shade.isConnected) lower(shade); var s = shadeOf('<div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button></div><p class="rg-sub">' + esc(text) + '</p><button type="button" class="rg-go">OK</button>' + (other ? '<button type="button" class="rg-plain rg-other">' + esc(other[0]) + "</button>" : ""), "Reel Generator"); if (other) s.querySelector(".rg-other").addEventListener("click", function () { lower(s); other[1](); }); s.querySelector(".rg-go").addEventListener("click", function () { lower(s); if (next) next(); }); }
  // reading this game's video, shown as it goes; kept on this computer, and on the site's server when the admin is signed in
  function scan(g, V, cap, label) {
    var box = document.createElement("div"), off = false; box.className = "rg-scan"; raise(box);
    box.innerHTML = '<div class="rg-sv"></div><div class="rg-st"><b>' + esc(label || "Finding every basket in " + g.away.tri + " at " + g.home.tri) + '</b><i></i><small>Keep this tab in front. This is done once for each game.</small><button type="button" class="rg-plain">Cancel</button></div>';
    box.querySelector("button").addEventListener("click", function () { off = true; });
    var bar = box.querySelector("i"), small = box.querySelector("small");
    return script("/assets/hl-index.js?v=5", function () { return !!window.BAHLIndex; }).then(function () { return window.BAReelScan.read({ vid: V.vid, g: g.id, periods: Math.max(4, g.period || 4), home: g.home.tri, cap: cap, box: box.querySelector(".rg-sv"), player: player, stopped: function () { return off; }, on: function (p, n) { bar.style.setProperty("--p", Math.round(p * 100) + "%"); if (n) small.textContent = Math.round(p * 100) + "% \u00b7 keep this tab in front. This is done once for each game."; } }); }).then(function (ix) {
      if (!wasRead(ix)) throw new Error("Too few baskets could be found in this video. Mark the plays yourself instead.");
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
  function player(host, vid, o) {
    var f = document.createElement("iframe"), P = { f: f, t: 0, at: 0, state: -1, dur: 0, rate: 1, ok: false, muted: true }; f.allow = "autoplay; encrypted-media"; f.title = "Highlights";
    P.cmd = function (fn, a) { try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: fn, args: a || [] }), "*"); } catch (e) {} };
    P.now = function () { return P.state === 1 && P.at ? P.t + (performance.now() - P.at) / 1000 * P.rate : P.t; };
    P.seek = function (t) { P.t = t; P.at = 0; P.state = 3; P.cmd("seekTo", [t, true]); P.cmd("playVideo"); };
    P.on = function (e) {
      if (e.source !== f.contentWindow) return; var d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; }
      if (!d) return; if (d.event === "onReady" || d.event === "initialDelivery") P.ok = true; if (d.event === "onError") P.err = d.info || 1;
      var q = d.info; if (q && typeof q === "object") { P.ok = true; if (typeof q.playbackRate === "number") P.rate = q.playbackRate; if (typeof q.duration === "number" && q.duration > 0) P.dur = q.duration; if (typeof q.currentTime === "number") { P.t = q.currentTime; P.at = performance.now(); } if (typeof q.playerState === "number") { if (P.state !== q.playerState && P.at) P.at = performance.now(); P.state = q.playerState; } if (o.change) o.change(P); }
    };
    addEventListener("message", P.on);
    f.addEventListener("load", function () { var n = 0, hi = setInterval(function () { if (P.ok || n++ > 20 || !f.isConnected) return clearInterval(hi); try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "rg", channel: "widget" }), "*"); } catch (e) {} }, 250); });
    f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(vid) + "?autoplay=" + (o.play ? 1 : 0) + "&mute=1&controls=" + (o.controls ? 1 : 0) + "&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1&start=" + Math.max(0, Math.floor(o.start || 0)) + "&origin=" + encodeURIComponent(location.origin);
    host.appendChild(f); P.end = function () { removeEventListener("message", P.on); f.remove(); };
    return P;
  }

  // ------------------------------------------------------------ marking the plays: this game's highlight video, one play at a time
  // The best eight plays are chosen already. For each, the video jumps to about where it is, and one tap as the ball goes
  // in says exactly when. Kept on this device, for every reel of this game.
  function mark(btn, g, who, V, redo) {
    var M = marksOf(g, V.vid), have = known(g, M, V.ix), all = who.all, plan = planOf(all, have, M.no), cur = -1, team = g[who.side];
    var every = (g.shots || []).filter(function (s) { return s[5]; }).sort(function (a, b) { return a[0] - b[0]; }).map(keyOf);
    var box = document.createElement("div"); box.className = "rg-mark";
    box.innerHTML = '<div class="rg-mh"><div><b>' + esc(who.name) + '</b><small></small></div><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button></div><div class="rg-mv"></div>' +
      '<div class="rg-mc"><button type="button" data-s="-10">\u221210s</button><button type="button" data-s="-3">\u22123s</button><button type="button" data-p="1">Pause</button><button type="button" data-s="3">+3s</button><button type="button" data-s="10">+10s</button><button type="button" data-r="1">1\u00d7</button></div>' +
      '<div class="rg-mb"><div class="rg-dots"></div><div class="rg-now"></div>' +
      '<div class="rg-side"><span>1st quarter: ' + esc(team.tri) + ' shoot at the</span><button type="button" data-d="L">Left basket</button><button type="button" data-d="R">Right basket</button></div>' +
      '<div class="rg-alt"></div></div>';
    raise(box);
    var q = function (x) { return box.querySelector(x); }, P = player(q(".rg-mv"), V.vid, { play: true, controls: true, start: 0, change: function (p) { q("[data-p]").textContent = p.state === 1 || p.state === 3 ? "Pause" : "Play"; } });
    var what = function (p) { var s = p.shot, d = Math.round(p.far), x = s[6] === 3 ? "3-pointer" : d < 5 ? (/dunk/i.test(s[9] || "") ? "dunk" : "at the rim") : d + "-footer"; return lastName(nameOf(g, p.by)) + ", " + x + (p.from ? " (pass: " + lastName(nameOf(g, p.from)) + ")" : ""); };
    var when = function (p) { return (p.per > 4 ? "OT" : "Q" + p.per) + " " + clockOf(p.shot); };
    var mmss = function (t) { t = Math.max(0, Math.round(t)); return Math.floor(t / 60) + ":" + ("0" + t % 60).slice(-2); };
    // about where a play is: the video runs in the game's order, so between the plays already marked around it
    function guess(p) {
      var dur = P.dur || 600, A = [[0, 6], [every.length, dur - 15]], i = every.indexOf(p.key);
      every.forEach(function (k, j) { if (have[k] != null && k !== p.key) A.push([j, have[k]]); }); A.sort(function (a, b) { return a[0] - b[0]; });
      for (var j = 1; j < A.length; j++) if (i <= A[j][0]) { var a = A[j - 1], b = A[j]; return a[1] + (b[1] - a[1]) * (b[0] === a[0] ? 0 : (i - a[0]) / (b[0] - a[0])); }
      return dur / 2;
    }
    function go(i) { cur = i; var p = plan[i]; if (p && P.ok) P.seek(Math.max(0, have[p.key] != null ? have[p.key] - 3 : guess(p) - 6)); draw(); }
    function next() { for (var k = 1; k <= 8; k++) { var i = (cur + k + 8) % 8; if (plan[i] && have[plan[i].key] == null) return go(i); } draw(); }
    function setPlay(i, p) { plan.forEach(function (x, j) { if (j !== i && x && x.key === p.key) plan[j] = plan[i]; }); plan[i] = p; go(i); }
    function done() { return filled(plan.map(function (p) { return p && have[p.key] != null ? p : null; })) || readyWith(who, have); }
    function draw() {
      var n = plan.filter(function (p) { return p && have[p.key] != null; }).length, p = plan[cur], ok = p && have[p.key] != null, r = done();
      q(".rg-mh small").textContent = n + " of 8 plays marked";
      q(".rg-dots").innerHTML = plan.map(function (x, i) { return '<button type="button" data-i="' + i + '" class="' + (x && have[x.key] != null ? "ok" : "") + (i === cur ? " on" : "") + '" aria-label="' + esc(ROLES[i].n) + '">' + (i + 1) + "</button>"; }).join("");
      q(".rg-now").innerHTML = (p ? "<small>" + esc((cur + 1) + ". " + ROLES[cur].n) + "</small><b>" + esc(what(p)) + "</b><i>Look for " + esc(when(p)) + " on the score bug" + (ok ? " \u00b7 marked at " + mmss(have[p.key]) : "") + "</i>" +
        '<button type="button" class="rg-tap' + (ok ? " ok" : "") + '">' + (ok ? "Mark it again" : "Tap as the ball goes in") + '</button><button type="button" class="rg-skip">Not in the video: give me another</button>' : "<b>Pick a play below</b>") +
        (r ? '<button type="button" class="rg-go rg-make">Make the reel</button>' : "");
      [].forEach.call(box.querySelectorAll(".rg-side button"), function (b) { b.classList.toggle("on", b.getAttribute("data-d") === sideNow()); });
      var R = ROLES[cur] || ROLES[1], L = all.filter(function (x) { return !R.ok || R.ok(x); });
      q(".rg-alt").innerHTML = "<small>Or choose a different play for this spot</small>" + L.map(function (x) { return '<button type="button" data-k="' + esc(x.key) + '" class="' + (p && x.key === p.key ? "on" : "") + '"><i>' + when(x) + "</i><span>" + esc(what(x)) + "</span>" + (have[x.key] != null ? "<em>" + mmss(have[x.key]) + "</em>" : "") + "</button>"; }).join("");
    }
    // (kept as the home team's: the other team shoots at the other basket)
    function sideNow() { return !M.side ? null : who.side === "home" ? M.side : M.side === "L" ? "R" : "L"; }
    function close() { P.end(); lower(box); }
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var p = plan[cur], a = function (k) { return b.getAttribute(k); };
      if (b.classList.contains("rg-x")) return close();
      if (a("data-s")) { var t = P.now() + +a("data-s"); return P.seek(Math.max(0, t)); }
      if (a("data-p")) return P.cmd(P.state === 1 || P.state === 3 ? "pauseVideo" : "playVideo");
      if (a("data-r")) { var v = P.rate >= 2 ? 1 : 2; b.textContent = v + "\u00d7"; P.rate = v; return P.cmd("setPlaybackRate", [v]); }
      if (a("data-i")) return go(+a("data-i"));
      if (a("data-k")) { var x = all.filter(function (y) { return y.key === a("data-k"); })[0]; if (x) { delete M.no[x.key]; setPlay(Math.max(0, cur), x); } return; }
      if (a("data-d")) { var d = a("data-d"); M.side = who.side === "home" ? d : d === "L" ? "R" : "L"; keep(g, M); return draw(); }
      if (b.classList.contains("rg-tap")) { if (!P.at) return; have[p.key] = M.at[p.key] = Math.max(0, Math.round((P.now() - 0.3 * P.rate) * 10) / 10); delete M.no[p.key]; keep(g, M); return next(); }
      if (b.classList.contains("rg-skip")) {
        M.no[p.key] = 1; delete M.at[p.key]; delete have[p.key]; keep(g, M);
        var used = Object.assign({}, M.no); plan.forEach(function (y) { if (y) used[y.key] = 1; }); plan[cur] = best(cur, all, used, have); return plan[cur] && have[plan[cur].key] == null ? go(cur) : next();
      }
      if (b.classList.contains("rg-make")) { var r = done(); close(); make(btn, g, who, r, V, have); }
    });
    draw(); var n = 0, w = setInterval(function () { if (!box.isConnected || n++ > 60) return clearInterval(w); if (P.ok && P.dur) { clearInterval(w); if (redo) { cur = 0; go(0); } else { cur = -1; next(); if (cur < 0) go(0); } } }, 250);
  }

  // ------------------------------------------------------------ the reel
  // (have: each play's moment in the video. files: your own video file, or clips, for a video to keep)
  function make(btn, g, who, slots, V, have, files, drawn) {
    who = Object.assign({}, who, { slots: slots.map(function (p) { var t = have[p.key]; return Object.assign({}, p, { real: t != null ? { s: Math.max(0, t - 7), e: t + 2.5, at: t } : null }); }) });
    busy = true; btn.classList.add("busy"); btn.style.setProperty("--p", "0");
    var wait = document.createElement("div"); wait.className = "rg-wait"; wait.innerHTML = '<div><i></i><b>Getting ' + esc(who.name) + "\u2019s reel ready</b><small></small></div>"; raise(wait);
    var set = function (p) { p = Math.round(p * 100); btn.style.setProperty("--p", String(p)); wait.querySelector("i").style.setProperty("--p", p + "%"); };
    var opp = g[who.side === "home" ? "away" : "home"], F = null, D, draw, own = files || drawn; set(0.02);
    script("/assets/reel-scenes.js?v=8", function () { return !!window.BAReelScenes; }).then(function () { return Promise.all([gather(g, who, set), filmFrom(files, who.slots)]); }).then(function (r) {
      D = r[0]; F = r[1]; set(own ? 0.1 : 0.9); if (F) D.clip = clipper(F); draw = window.BAReelScenes.plan(D);
      if (!own) { set(1); return watch(draw, D, g, who, V, { again: function () { mark(btn, g, who, V, true); }, save: function () { saveAs(btn, g, who, slots, V, have); } }); }
      return (F ? (cutTo(F, draw), frameIt(F, draw, D.who, g, function (p) { set(0.1 + 0.2 * p); })) : Promise.resolve()).then(function () { return soundtrack(F, draw); }).then(function (snd) {
        var from = F ? 0.3 : 0.1, prog = function (p) { set(from + (1 - from) * p); };
        return encodeFast(draw, prog, F, snd).catch(function (e) { if (window.console) console.warn("reel: recording instead", e); return record(draw, prog, F, snd); });
      }).then(function (blob) {
        var nm = (who.name + "-vs-" + opp.tri + "-bradley-analytics").toLowerCase().replace(/[^a-z0-9]+/g, "-");
        return poster(draw).then(function (pic) { done(blob, nm, pic, g, who, opp); });
      });
    }).catch(function (e) { alert((e && e.message) || "Couldn't make the reel."); })
      .then(function () { lower(wait); busy = false; btn.classList.remove("busy"); btn.classList.add("done"); setTimeout(function () { btn.classList.remove("done"); }, 2500); });
  }
  // a video to keep: what can be in it
  function saveAs(btn, g, who, slots, V, have) {
    var shade = shadeOf('<div class="rg-h"><b>Save a video</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<p class="rg-sub">The highlights play from YouTube, and a website can\u2019t put YouTube\u2019s video in a file. Add footage you have the right to use, and the same plays are cut from it.</p>' +
      '<label class="rg-clips"><input type="file" accept="video/*" multiple><span>One file: this game\u2019s full highlight video. Or eight clips, in the reel\u2019s order.</span></label>' +
      '<button type="button" class="rg-go" disabled>Make the video</button><button type="button" class="rg-plain">Save it with the plays drawn on a court instead</button>', "Save a video"), files = [], go = shade.querySelector(".rg-go");
    shade.querySelector("input").addEventListener("change", function () { files = [].slice.call(this.files || [], 0, 8); go.disabled = !files.length; this.nextElementSibling.textContent = files.length === 1 ? files[0].name : files.length + " clips, in this order: " + files.map(function (f) { return f.name; }).join(", "); });
    shade.addEventListener("click", function (e) {
            if (e.target === go && files.length) { lower(shade); make(btn, g, who, slots, V, have, files); }
      if (e.target.closest(".rg-plain")) { lower(shade); make(btn, g, who, slots, V, have, null, true); }
    });
  }
  function clipEls(files) {
    return Promise.all(files.map(function (f) {
      return new Promise(function (res) {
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
      '<div class="rg-acts"><button type="button" class="rg-save">Save video</button><button type="button" class="rg-post">Post to Community</button></div></div>';
    raise(shade);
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
  function watch(draw, D, g, who, V, next) {
    var LEAD = 4.5, OVER = 1.12, box = document.createElement("div"); box.className = "rg-watch";
    box.innerHTML = '<div class="rg-wf"><div class="rg-yt"></div><div class="rg-yt"></div><canvas width="' + W + '" height="' + H + '"></canvas></div><button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button><button type="button" class="rg-snd" hidden aria-label="Sound on">' + SND_SVG + "Sound on</button>";
    raise(box);
    var wf = box.querySelector(".rg-wf"), cv = box.querySelector("canvas"), c = cv.getContext("2d"), holes = box.querySelectorAll(".rg-yt"), TOUCH = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent), loud = !TOUCH, raf = 0, over = false;
    var side = sideOf(marksOf(g, V.vid), V.ix), Q = draw.plays.map(function (x) {
      var p = who.slots[x.slot], t = p.real.at, from = Math.max(0, t - x.dur * (x.box[2] < W ? 0.45 : 0.7)), at1 = who.side === "home" ? side : side === "L" ? "R" : side === "R" ? "L" : null, flip = p.per > 2;
      return { at: x.at, dur: x.dur, box: x.box, slot: x.slot, from: from, hit: t - from, to: !at1 ? 0 : (at1 === "L") !== flip ? -1 : 1 };
    });
    // (player i % 2 has play i)
    // (the first one loads alone, so the reel starts sooner; the second once it's playing)
    var mk = function (k) { return player(holes[k], V.vid, { play: true, start: Math.max(0, Q[k].from - (k ? LEAD : 3)) }); }, Y = [mk(0), null], T = 0, last = 0, on = -1, held = 0, prep = [0], PAINT = 0;
    D.clip = function () { return { hole: true }; };
    function place(i, u) {
      var q = Q[i], h = holes[i % 2], f = Y[i % 2].f, k = wf.clientWidth / W, b = q.box.map(function (v) { return v * k; }), ih = Math.max(b[3], b[2] * 9 / 16) * OVER, iw = ih * 16 / 9, pan = 0;
      if (b[3] > b[2]) { var e = Math.max(0, Math.min(1, (u - q.hit * 0.25) / (q.hit * 0.6))); pan = q.to * 0.13 * e * e * (3 - 2 * e); }
      var x = Math.min(0, Math.max(b[2] - iw, b[2] / 2 - (0.5 + pan) * iw));
      h.style.cssText = "left:" + b[0] + "px;top:" + b[1] + "px;width:" + b[2] + "px;height:" + b[3] + "px;border-radius:" + (q.box[2] < W ? 16 * k : 0) + "px"; f.style.cssText = "width:" + iw + "px;height:" + ih + "px;transform:translate(" + x + "px," + (b[3] - ih) / 2 + "px)";
    }
    function quiet(P, m) { if (P.muted !== m) { P.muted = m; P.cmd(m ? "mute" : "unMute"); } }
    function tick() {
      raf = requestAnimationFrame(tick); var n = performance.now(), dt = Math.min(0.1, (n - last) / 1000); last = n; if (over) return;
      var i = -1; Q.forEach(function (q, k) { if (T >= q.at && T < q.at + q.dur) i = k; });
      if (i >= 0 && on !== i) {
        // is it there? its player running, and at the play
        var P = Y[i % 2], q = Q[i], late = q.from - P.now(); place(i, 0); held = held || n;
        if (!(P.state === 1 && P.at && late < 0.25 && late > -2.5) && n - held < 25000) {
          if (P.state === 1 && P.at && late <= -2.5 && n - (P.back || 0) > 4000) { P.back = n; P.seek(q.from); }          // (it ran past: back to the play)
          if (P.state !== 1 && n - (P.ask || 0) > 2500) { if (P.ask) P.cmd("playVideo"); P.ask = n; } if (P.err) return fail();
          if (i === 0) { c.fillStyle = "#000"; c.fillRect(0, 0, W, H); if (D.pics.coin) { c.globalAlpha = 0.65 + 0.35 * Math.sin(n / 300); c.drawImage(D.pics.coin, W / 2 - 110, H / 2 - 110, 220, 220); c.globalAlpha = 1; } } return;
        }
        if (late > 20) return fail();
        on = i; held = 0; if (!Y[1]) Y[1] = mk(1); holes[i % 2].classList.add("on"); holes[1 - i % 2].classList.remove("on"); if (loud) quiet(P, false); dt = 0;
      }
      // the next play's player: put at its play, a few seconds early
      var nx = on + 1; if (nx < 8 && nx > 0 && prep.indexOf(nx) < 0 && (i < 0 || i % 2 !== nx % 2) && Q[nx].at - T < LEAD + 0.4) { prep.push(nx); quiet(Y[nx % 2], true); place(nx, 0); Y[nx % 2].seek(Math.max(0, Q[nx].from - Math.max(0.6, Q[nx].at - T - 0.4))); }
      if (i < 0 && on >= 0) { quiet(Y[on % 2], true); if (holes[on % 2].classList.contains("on")) holes[on % 2].classList.remove("on"); }
      T += dt;
      if (T >= draw.total) return end();
      if (i >= 0 && on === i) place(i, T - Q[i].at);
      if (n - PAINT < 29) return; PAINT = n; c.clearRect(0, 0, W, H); draw(c, T);
    }
    // (from the top)
    function restart() { over = false; on = -1; T = 0; held = 0; prep = [0]; [0, 1].forEach(function (k) { if (!Y[k]) return; quiet(Y[k], true); Y[k].seek(Math.max(0, Q[k].from - (k ? LEAD : 3))); }); var e = box.querySelector(".rg-end"); if (e) e.remove(); }
    function panel(html) { over = true; Y.forEach(function (P) { if (P) P.cmd("pauseVideo"); }); var e = document.createElement("div"); e.className = "rg-end"; e.innerHTML = html; wf.appendChild(e); }
    function end() { draw(c, draw.total - 0.01); panel('<button type="button" class="rg-go" data-a="re">Watch again</button><button type="button" data-a="again">Change the plays</button><button type="button" data-a="save">Save a video</button><button type="button" data-a="x">Done</button>'); }
    function fail() { panel('<p>YouTube\u2019s player isn\u2019t answering.</p><button type="button" class="rg-go" data-a="re">Try again</button><button type="button" data-a="x">Close</button>'); }
    function close() { cancelAnimationFrame(raf); D.clip = null; Y.forEach(function (P) { if (P) P.end(); }); lower(box); }
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return; var a = b.getAttribute("data-a");
      if (b.classList.contains("rg-snd")) { loud = true; if (on >= 0) quiet(Y[on % 2], false); b.hidden = true; return; }
      if (a === "re") return restart(); close(); if (a === "again") next.again(); if (a === "save") next.save();
    });
    box.querySelector(".rg-snd").hidden = !TOUCH; last = performance.now(); tick();
  }

  function community() {
    try { if (window.top !== window && window.top.BACommunity) return Promise.resolve(window.top.BACommunity); } catch (e) {}
    if (window.BACommunity) return Promise.resolve(window.BACommunity);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = "/assets/community.js?v=5"; sc.onload = function () { res(window.BACommunity); }; sc.onerror = rej; document.head.appendChild(sc); });
  }

  window.BAReel = { button: button, eligible: eligible, _plan: planOf, _watch: watch, _gather: gather, _film: filmFrom, _cut: cutTo, _clipper: clipper, _ready: ready, _frame: frameIt, _sound: soundtrack, _make: make, _mark: mark, _open: open, _known: known, _with: readyWith, _scan: scan, _read: wasRead, _index: indexOf, _record: record, _encode: encodeFast };
})();
