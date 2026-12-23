/* Award Races: who leads the MVP, Defensive Player of the Year, Rookie of the Year and Sixth Man races right now, from
   this season's numbers (ESPN's public NBA feeds) -- the home page's League Season Leaderboard (assets/live-boards.js)
   and the app's Personal Dashboard (app/widgets.js) both use it.

   Each race is our own model, not a betting line: the candidates' numbers are turned into z-scores (how far above the
   league's typical candidate they are), weighted, added up, and the top ten's scores are turned into each one's share of
   the race (a softmax), shown as a percentage. The weights:
     MVP     points 1.0, assists .6, rebounds .45, steals + blocks .3, FG% .2, turnovers -.25, team win% 1.1
             (eligible: 75% of the most games played so far, 20+ minutes a game)
     DPOY    blocks 1.0, steals .8, rebounds .4, the team's points allowed (fewer is better) .6
             (60% of the most games played, 20+ minutes)
     ROY     points 1.0, assists .5, rebounds .4, steals + blocks .3, minutes .3 -- this season's rookies (the newest
             class in the Database), 40% of the most games played
     6MOY    points 1.0, assists .4, rebounds .3, team win% .3 -- players who start at most 30% of their games
             (only when ESPN's numbers include games started)

   BARaces.compute(players, standings, teams, index) -> { mvp: [...], dpoy: [...], roy: [...], smoy: [...] }
     players: rows { name, team, head, gp, gs, min, pts, reb, ast, stl, blk, to, fgp } (live-boards' shape)
     standings: [{ entries: [{ team: { abbreviation }, st: { winPercent } }] }]
     teams: rows { tri, opp }      index: the Database's db/index.json (for the rookies), or null
   BARaces.load() -> the same, fetching everything itself (the app)
   BARaces.players() -> every player's season rows (the app's League Leaders widget)
   BARaces.RACES   [[key, name, long name]] */
(function (root) {
  "use strict";
  var RACES = [["mvp", "MVP", "Most Valuable Player"], ["dpoy", "DPOY", "Defensive Player of the Year"], ["roy", "ROY", "Rookie of the Year"], ["smoy", "6MOY", "Sixth Man of the Year"]];
  function zs(vals) {
    var n = vals.length; if (!n) return [];
    var m = vals.reduce(function (a, b) { return a + b; }, 0) / n, sd = Math.sqrt(vals.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / n) || 1;
    return vals.map(function (v) { return (v - m) / sd; });
  }
  function num(v) { return v == null || isNaN(v) ? 0 : +v; }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, ""); }
  function race(pool, parts, line) {
    if (pool.length < 5) return [];
    var score = pool.map(function () { return 0; });
    parts.forEach(function (p) { var z = zs(pool.map(p[0])); z.forEach(function (v, i) { score[i] += p[1] * v; }); });
    var rows = pool.map(function (r, i) { return { r: r, score: score[i] }; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 10);
    var ex = rows.map(function (x) { return Math.exp(1.6 * (x.score - rows[0].score)); }), tot = ex.reduce(function (a, b) { return a + b; }, 0);
    rows.forEach(function (x, i) { x.share = 100 * ex[i] / tot; x.line = line(x.r); });
    return rows;
  }
  function compute(players, standings, teams, index) {
    var win = {}, opp = {};
    (standings || []).forEach(function (c) { (c.entries || []).forEach(function (e) {
      var t = (e.team || {}).abbreviation, w = e.st && (e.st.winPercent || {});
      if (t) win[t] = num(w.value != null ? w.value : parseFloat(w.displayValue));
    }); });
    (teams || []).forEach(function (t) { if (t.tri) opp[t.tri] = num(t.opp); });
    var maxGp = (players || []).reduce(function (m, r) { return Math.max(m, num(r.gp)); }, 0);
    var all = (players || []).filter(function (r) { return r.gp && r.min; });
    var stats = function (r) { return num(r.pts).toFixed(1) + " PTS \u00b7 " + num(r.reb).toFixed(1) + " REB \u00b7 " + num(r.ast).toFixed(1) + " AST"; };
    var out = {};
    out.mvp = race(all.filter(function (r) { return r.gp >= 0.75 * maxGp && r.min >= 20; }), [
      [function (r) { return num(r.pts); }, 1], [function (r) { return num(r.ast); }, 0.6], [function (r) { return num(r.reb); }, 0.45],
      [function (r) { return num(r.stl) + num(r.blk); }, 0.3], [function (r) { return num(r.fgp); }, 0.2], [function (r) { return num(r.to); }, -0.25],
      [function (r) { return num(win[r.team]); }, 1.1]], function (r) { return stats(r) + (win[r.team] ? " \u00b7 team " + Math.round(win[r.team] * 100) + "%" : ""); });
    out.dpoy = race(all.filter(function (r) { return r.gp >= 0.6 * maxGp && r.min >= 20; }), [
      [function (r) { return num(r.blk); }, 1], [function (r) { return num(r.stl); }, 0.8], [function (r) { return num(r.reb); }, 0.4],
      [function (r) { return -num(opp[r.team]); }, 0.6]], function (r) { return num(r.blk).toFixed(1) + " BLK \u00b7 " + num(r.stl).toFixed(1) + " STL \u00b7 " + num(r.reb).toFixed(1) + " REB"; });
    // the rookies: the newest class in the Database's index (only if it is this season's)
    var rook = {};
    if (index && index.p) {
      var d = new Date(), start = d.getMonth() >= 9 ? d.getFullYear() : d.getFullYear() - 1, newest = 0;
      index.p.forEach(function (x) { if (+x[3] > newest) newest = +x[3]; });
      if (newest === start || newest === start + 1) index.p.forEach(function (x) { if (+x[3] === newest) rook[norm(x[1])] = 1; });
    }
    out.roy = race(all.filter(function (r) { return rook[norm(r.name)] && r.gp >= 0.4 * maxGp; }), [
      [function (r) { return num(r.pts); }, 1], [function (r) { return num(r.ast); }, 0.5], [function (r) { return num(r.reb); }, 0.4],
      [function (r) { return num(r.stl) + num(r.blk); }, 0.3], [function (r) { return num(r.min); }, 0.3]], stats);
    out.smoy = all.some(function (r) { return r.gs != null; }) ? race(all.filter(function (r) { return r.gs != null && r.gs <= 0.3 * r.gp && r.gp >= 0.6 * maxGp && r.min >= 15; }), [
      [function (r) { return num(r.pts); }, 1], [function (r) { return num(r.ast); }, 0.4], [function (r) { return num(r.reb); }, 0.3],
      [function (r) { return num(win[r.team]); }, 0.3]], function (r) { return stats(r) + " \u00b7 " + Math.round(num(r.gs)) + " starts"; }) : [];
    return out;
  }

  // ------------------------------------------------------------ fetching it all (the app)
  var PLAYERS = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=1000&sort=offensive.avgPoints:desc";
  var TEAMS = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&sort=team.offensive.avgPoints:desc";
  var STANDINGS = "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings";
  function get(u) { return fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function shapePlayers(d) {
    var at = {}; (d.categories || []).forEach(function (c) { if (c.names) at[c.name] = c.names; });
    function stat(a, cat, name) { var c = (a.categories || []).filter(function (x) { return x.name === cat; })[0], i = (at[cat] || []).indexOf(name); if (!c || i < 0) return null; var v = (c.values || c.totals || [])[i]; return v == null || v === "" ? null : parseFloat(v); }
    return (d.athletes || []).map(function (a) {
      var p = a.athlete || {};
      return { id: p.id, name: p.displayName, short: p.shortName, team: p.teamShortName || "", head: (p.headshot && p.headshot.href) || "",
        gp: stat(a, "general", "gamesPlayed"), gs: stat(a, "general", "gamesStarted"), min: stat(a, "general", "avgMinutes"), pts: stat(a, "offensive", "avgPoints"),
        reb: stat(a, "general", "avgRebounds"), ast: stat(a, "offensive", "avgAssists"), stl: stat(a, "defensive", "avgSteals"), blk: stat(a, "defensive", "avgBlocks"),
        to: stat(a, "offensive", "avgTurnovers"), fgp: stat(a, "offensive", "fieldGoalPct") };
    });
  }
  function shapeStandings(d) {
    return (d.children || []).map(function (c) { return { name: c.name, entries: ((c.standings || {}).entries || []).map(function (e) { var st = {}; (e.stats || []).forEach(function (s) { st[s.name] = s; }); return { team: e.team || {}, st: st }; }) }; });
  }
  function shapeTeams(d) {
    var names = {}; (d.categories || []).forEach(function (c) { if (c.names && !names[c.name]) names[c.name] = c.names; });
    return (d.teams || []).map(function (t) {
      var c = (t.categories || []).filter(function (x) { return x.name === "offensive" && (String(x.splitId) === "900" || /^opponent/i.test(x.displayName || "")); })[0];
      var i = (names.offensive || []).indexOf("avgPoints");
      return { tri: (t.team || {}).abbreviation, opp: c && i >= 0 ? parseFloat((c.values || c.totals || [])[i]) : null };
    });
  }
  var cached = null, at = 0;
  function load() {
    if (cached && Date.now() - at < 300e3) return cached;
    at = Date.now();
    cached = Promise.all([get(PLAYERS).then(shapePlayers), get(STANDINGS).then(shapeStandings).catch(function () { return []; }),
      get(TEAMS).then(shapeTeams).catch(function () { return []; }), get("/db/index.json").catch(function () { return null; })])
      .then(function (r) { return compute(r[0], r[1], r[2], r[3]); });
    cached.catch(function () { cached = null; });
    return cached;
  }
  // every player's season numbers (the app's League Leaders widget)
  var pc = null, pat = 0;
  function players() {
    if (pc && Date.now() - pat < 300e3) return pc;
    pat = Date.now(); pc = get(PLAYERS).then(shapePlayers); pc.catch(function () { pc = null; });
    return pc;
  }
  root.BARaces = { RACES: RACES, compute: compute, load: load, players: players, shapePlayers: shapePlayers };
})(typeof window !== "undefined" ? window : globalThis);
