/* The dashboard's NBA data, in the browser: the same calls, in the same shapes, as the Streamlit dashboard's
   streamlit/nba_data.py (which used nba_api). Every stats.nba.com call goes through the site's own Worker
   (/nba/stats/<endpoint>, worker/src/nba.js), which reaches the NBA through the proxies and caches answers.

   A "frame" here is an array of row objects ({COLUMN: value}), the same columns pandas' DataFrame had.
   Every function returns a Promise. Answers are cached for the visit (like st.cache_data), and the same call made twice
   at once is only sent once. */
(function () {
  "use strict";
  var BA = window.BADash = window.BADash || {};
  var ENDPOINTS = null, STATIC = null, TEAMS_SNAP = null, SPANS = null;
  var memo = {}, inflight = {};

  function getJSON(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (b) { var e = new Error(b.message || ("HTTP " + r.status)); e.status = r.status; e.body = b; throw e; });
      return r.json();
    });
  }
  function once(key, fn) {
    if (key in memo) return Promise.resolve(memo[key]);
    if (inflight[key]) return inflight[key];
    var p = inflight[key] = fn().then(function (v) { memo[key] = v; delete inflight[key]; return v; }, function (e) { delete inflight[key]; throw e; });
    return p;
  }
  var DATA = "/data/dash/";
  function endpoints() { return ENDPOINTS ? Promise.resolve(ENDPOINTS) : getJSON(DATA + "endpoints.json").then(function (j) { ENDPOINTS = j; return j; }); }
  function staticData() {
    return STATIC ? Promise.resolve(STATIC) : getJSON(DATA + "static.json").then(function (j) {
      STATIC = { players: j.players.map(function (p) { return { id: p[0], full_name: p[1], first_name: p[2], last_name: p[3], is_active: !!p[4] }; }), teams: j.teams };
      return STATIC;
    });
  }

  // ------------------------------------------------------------------ one stats.nba.com call (nba_api's way)
  function NBAStatsUnavailable(msg) { var e = new Error(msg || "the NBA stats site isn't answering right now. Try again in a minute."); e.name = "NBAStatsUnavailable"; return e; }
  // call("shotchartdetail", {team_id: 0, player_id: 2544, season_nullable: "2025-26", ...}) -> {frames: [...], sets: {name: frame}}
  function call(endpoint, kwargs) {
    return endpoints().then(function (EP) {
      var spec = EP[endpoint];
      if (!spec) throw new Error("unknown endpoint " + endpoint);
      var params = {};
      Object.keys(spec.params).forEach(function (k) { params[k] = spec.params[k]; });
      Object.keys(kwargs || {}).forEach(function (kw) {
        var api = spec.kw[kw];
        if (!api) throw new Error(endpoint + ": unknown argument " + kw);
        params[api] = kwargs[kw];
      });
      var keys = Object.keys(params).sort();
      var qs = keys.filter(function (k) { return params[k] !== null && params[k] !== undefined && params[k] !== "__REQ__"; })
        .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])).replace(/%20/g, "+"); }).join("&");
      var url = "/nba/stats/" + endpoint + "?" + qs;
      return once(url, function () {
        return getJSON(url).catch(function (e) {
          if (e.status === 503 || e.status === 502 || !e.status) throw NBAStatsUnavailable();
          throw e;
        }).then(parseResponse);
      });
    });
  }
  // nba_api's get_data_frames(): resultSets (a list, or one resultSet) -> frames in order, and by name
  function parseResponse(j) {
    var sets = [];
    if (Array.isArray(j.resultSets)) sets = j.resultSets;
    else if (j.resultSets && typeof j.resultSets === "object") sets = [j.resultSets];
    else if (j.resultSet) sets = Array.isArray(j.resultSet) ? j.resultSet : [j.resultSet];
    var out = { frames: [], sets: {}, raw: j };
    sets.forEach(function (s) {
      var h = s.headers || [];
      // a few endpoints (shot locations) have two header rows: the last one names the columns
      if (h.length && typeof h[0] === "object" && h[0] && h[0].columnNames) h = h[h.length - 1].columnNames;
      var rows = (s.rowSet || []).map(function (r) { var o = {}; for (var i = 0; i < h.length; i++) o[h[i]] = r[i]; return o; });
      out.frames.push(rows);
      if (s.name) out.sets[s.name] = rows;
    });
    // the V3 endpoints (play-by-play) answer with a different shape
    if (!sets.length && j.game && j.game.actions) { out.frames.push(j.game.actions); out.sets.PlayByPlay = j.game.actions; }
    return out;
  }

  // ------------------------------------------------------------------ helpers (pandas' bits used here)
  function num(v) { if (v === null || v === undefined || v === "") return NaN; var n = Number(v); return isFinite(n) ? n : NaN; }
  function cols(frame) { var s = {}; frame.forEach(function (r) { Object.keys(r).forEach(function (k) { s[k] = 1; }); }); return Object.keys(s); }
  function hasCol(frame, c) { return frame.length ? c in frame[0] : false; }
  function mergeLeft(a, b, key) {
    var idx = {};
    b.forEach(function (r) { if (!(r[key] in idx)) idx[r[key]] = r; });
    return a.map(function (r) { var o = Object.assign({}, r), m = idx[r[key]]; if (m) Object.keys(m).forEach(function (k) { if (!(k in o)) o[k] = m[k]; }); return o; });
  }
  function parseDate(s) {           // "OCT 22, 2025", "2025-10-22", "2025-10-22T00:00:00", "20251022"
    if (s === null || s === undefined || s === "") return null;
    var str = String(s).trim(), m;
    if ((m = str.match(/^(\d{4})(\d{2})(\d{2})$/))) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if ((m = str.match(/^(\d{4})-(\d{2})-(\d{2})/))) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    var d = new Date(str + (/\d{4}$/.test(str) ? " 12:00 UTC" : ""));
    if (isNaN(d)) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  var MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  function fmtGameDate(d) { return MON[d.getUTCMonth()] + " " + ("0" + d.getUTCDate()).slice(-2) + ", " + d.getUTCFullYear(); }
  function iso(d) { return d ? d.toISOString().slice(0, 10) : null; }
  function addCalculated(df) {           // _add_calculated_stats
    return df.map(function (r) {
      var o = Object.assign({}, r);
      if ("FGA" in o) {
        var fga = num(o.FGA) > 0 ? num(o.FGA) : NaN;
        if ("PTS" in o) o.PPS = num(o.PTS) / fga;
        if ("FTA" in o) o.FT_RATE = num(o.FTA) / fga;
        if ("FG3A" in o) o.FG3A_RATE = num(o.FG3A) / fga;
      }
      if ("AST_TO" in o && !("AST_TOV" in o)) o.AST_TOV = o.AST_TO;
      return o;
    });
  }

  // ------------------------------------------------------------------ seasons
  function currentSeasonStartYear(d) { d = d || new Date(); return d.getMonth() >= 9 ? d.getFullYear() : d.getFullYear() - 1; }   // replaced by stats_config's rule (BA.cfg) when loaded
  function currentSeason() { if (BA.cfg && BA.cfg.current_season) return BA.cfg.current_season(); var y = currentSeasonStartYear(); return y + "-" + String(y + 1).slice(2); }

  // ------------------------------------------------------------------ bundled snapshots (data/player_teams.json, player_spans.json)
  function bundledTeams() {
    if (TEAMS_SNAP) return Promise.resolve(TEAMS_SNAP);
    return getJSON(DATA + "player_teams.json").then(function (raw) {
      var out = { seasons: {}, current: {} };
      Object.keys(raw.seasons || {}).forEach(function (s) { var m = out.seasons[s] = {}; Object.keys(raw.seasons[s]).forEach(function (t) { raw.seasons[s][t].forEach(function (p) { m[p] = t; }); }); });
      Object.keys(raw.current || {}).forEach(function (t) { raw.current[t].forEach(function (p) { out.current[p] = t; }); });
      return (TEAMS_SNAP = out);
    }).catch(function () { return (TEAMS_SNAP = { seasons: {}, current: {} }); });
  }
  function bundledSpans() {
    if (SPANS) return Promise.resolve(SPANS);
    return getJSON(DATA + "player_spans.json").then(function (rows) { var o = {}; rows.forEach(function (r) { o[r[0]] = [+r[1], +r[2]]; }); return (SPANS = o); })
      .catch(function () { return (SPANS = {}); });
  }

  // ------------------------------------------------------------------ the data functions (same names as nba_data.py)
  var N = BA.nba = {
    call: call, NBAStatsUnavailable: NBAStatsUnavailable, staticData: staticData, currentSeason: currentSeason,
    parseDate: parseDate, iso: iso, fmtGameDate: fmtGameDate, num: num, cols: cols, addCalculated: addCalculated,
    bundledTeams: bundledTeams, bundledSpans: bundledSpans,
    status: function () { return N._down > Date.now() ? "down" : "ok"; }, _down: 0,

    get_player_shots: function (pid, season) { return call("shotchartdetail", { team_id: 0, player_id: pid, season_nullable: season, context_measure_simple: "FGA" }).then(function (r) { return r.frames[0] || []; }); },
    get_team_shots: function (tid, season) { return call("shotchartdetail", { team_id: tid, player_id: 0, season_nullable: season, context_measure_simple: "FGA" }).then(function (r) { return r.frames[0] || []; }); },
    get_league_shots: function (season) { return call("shotchartdetail", { team_id: 0, player_id: 0, season_nullable: season, context_measure_simple: "FGA" }).then(function (r) { return r.frames[0] || []; }); },
    get_zone_league_averages: function (season, pid, tid) {
      return call("shotchartdetail", { team_id: tid || 0, player_id: pid || 0, season_nullable: season, context_measure_simple: "FGA" })
        .then(function (r) { return r.frames[1] || []; }, function () { return []; });
    },
    get_player_stats: function (season, perMode) {
      perMode = perMode || "Totals";
      return once("ps|" + season + "|" + perMode, function () {
        return Promise.all([
          call("leaguedashplayerstats", { season: season, measure_type_detailed_defense: "Base", per_mode_detailed: perMode }),
          call("leaguedashplayerstats", { season: season, measure_type_detailed_defense: "Advanced", per_mode_detailed: perMode })
        ]).then(function (r) {
          var base = r[0].frames[0] || [], adv = r[1].frames[0] || [], bc = {}; cols(base).forEach(function (c) { bc[c] = 1; });
          var advOnly = adv.map(function (a) { var o = { PLAYER_ID: a.PLAYER_ID }; Object.keys(a).forEach(function (k) { if (!bc[k]) o[k] = a[k]; }); return o; });
          return addCalculated(mergeLeft(base, advOnly, "PLAYER_ID"));
        });
      });
    },
    get_team_stats: function (season, perMode) {
      perMode = perMode || "Totals";
      return once("ts|" + season + "|" + perMode, function () {
        return Promise.all([
          call("leaguedashteamstats", { season: season, measure_type_detailed_defense: "Base", per_mode_detailed: perMode }),
          call("leaguedashteamstats", { season: season, measure_type_detailed_defense: "Advanced", per_mode_detailed: perMode })
        ]).then(function (r) {
          var base = r[0].frames[0] || [], adv = r[1].frames[0] || [], bc = {}; cols(base).forEach(function (c) { bc[c] = 1; });
          var advOnly = adv.map(function (a) { var o = { TEAM_ID: a.TEAM_ID }; Object.keys(a).forEach(function (k) { if (!bc[k]) o[k] = a[k]; }); return o; });
          return addCalculated(mergeLeft(base, advOnly, "TEAM_ID"));
        });
      });
    },
    get_player_bio_stats: function (season) {
      return call("leaguedashplayerbiostats", { season: season }).then(function (r) {
        var df = r.frames[0] || [];
        if (df.length && "PLAYER_HEIGHT" in df[0] && !("PLAYER_HEIGHT_INCHES" in df[0])) df = df.map(function (row) {
          var o = Object.assign({}, row), p = String(row.PLAYER_HEIGHT).split("-");
          o.PLAYER_HEIGHT_INCHES = p.length === 2 && isFinite(+p[0]) && isFinite(+p[1]) ? +p[0] * 12 + +p[1] : null; return o;
        });
        return df;
      });
    },
    // static lists (nba_api.stats.static), no network
    players: function () { return staticData().then(function (s) { return s.players; }); },
    teams: function () { return staticData().then(function (s) { return s.teams; }); },
    search_players: function (q) { q = String(q || "").toLowerCase(); return N.players().then(function (ps) { return ps.filter(function (p) { return p.full_name.toLowerCase().indexOf(q) >= 0; }); }); },
    search_players_prefix: function (prefix) {
      if (!prefix) return Promise.resolve([]);
      prefix = prefix.toLowerCase().trim();
      return N.players().then(function (ps) {
        var rank = function (n) { var w = n.toLowerCase().split(/\s+/), last = w[w.length - 1] || "", first = w[0] || ""; return last === prefix ? 0 : last.indexOf(prefix) === 0 ? 1 : first.indexOf(prefix) === 0 ? 2 : 3; };
        return ps.filter(function (p) { return p.full_name.toLowerCase().split(/\s+/).some(function (w) { return w.indexOf(prefix) === 0; }); })
          .sort(function (a, b) { return rank(a.full_name) - rank(b.full_name) || (a.full_name < b.full_name ? -1 : a.full_name > b.full_name ? 1 : 0); });
      });
    },
    search_teams: function (q) { q = String(q || "").toLowerCase(); return N.teams().then(function (ts) { return ts.filter(function (t) { return t.full_name.toLowerCase().indexOf(q) >= 0; }); }); },
    search_teams_prefix: function (prefix) {
      if (!prefix) return Promise.resolve([]);
      prefix = prefix.toLowerCase().trim();
      return N.teams().then(function (ts) {
        var rank = function (n) { var w = n.toLowerCase().split(/\s+/), nick = w[w.length - 1] || ""; return nick === prefix ? 0 : nick.indexOf(prefix) === 0 ? 1 : 2; };
        return ts.filter(function (t) { return t.full_name.toLowerCase().split(/\s+/).some(function (w) { return w.indexOf(prefix) === 0; }); })
          .sort(function (a, b) { return rank(a.full_name) - rank(b.full_name) || (a.full_name < b.full_name ? -1 : 1); });
      });
    },
    _common_player_info: function (pid) { return call("commonplayerinfo", { player_id: pid }).then(function (r) { return r.frames[0] || []; }); },

    // the seasons a player has regular-season games in, newest first (bundled snapshot + live career for new seasons)
    get_player_career_seasons: function (pid) {
      pid = +pid;
      var current = currentSeason();
      return Promise.all([bundledTeams(), bundledSpans()]).then(function (r) {
        var snap = r[0], spans = r[1];
        var latest = Object.keys(snap.seasons).sort().pop() || "0000-00";
        var needLive = current > latest && (pid in snap.current || (N._liveCurrent && pid in N._liveCurrent));
        var fromSnap = function () {
          var seasons = Object.keys(snap.seasons).filter(function (s) { return pid in snap.seasons[s] && s <= current; });
          var span = spans[pid];
          if (span) for (var y = span[0]; y <= Math.min(span[1], 1995); y++) seasons.push(y + "-" + String(y + 1).slice(2));
          if (!seasons.length && span) { var last = Math.min(span[1], +current.slice(0, 4)); for (var y2 = span[0]; y2 <= last; y2++) seasons.push(y2 + "-" + String(y2 + 1).slice(2)); }
          seasons = Array.from(new Set(seasons)).sort().reverse();
          return seasons.length ? seasons : null;
        };
        if (!needLive || N.status() !== "ok") return fromSnap();
        var live = N._player_career_frames(pid).then(function (f) {
          var rows = f.season_totals_regular_season || [], played = {};
          rows.forEach(function (x) { if ((num(x.GP) || 0) > 0) played[String(x.SEASON_ID)] = 1; });
          var s = Object.keys(played).filter(function (sid) { return /^\d{4}-\d{2}$/.test(sid) && sid <= current; }).sort().reverse();
          return s.length ? s : fromSnap();
        }, fromSnap);
        // waits at most 2 s for the live list, like the Streamlit version
        return Promise.race([live, new Promise(function (res) { setTimeout(function () { res(null); }, 2000); })]).then(function (v) { return v || fromSnap(); });
      });
    },
    _overallByQuarter: function (endpoint, kw, setName) {
      var rows = [];
      return [1, 2, 3, 4].reduce(function (p, q) {
        return p.then(function () {
          var k = Object.assign({}, kw, { period: String(q), per_mode_detailed: "PerGame" });
          return call(endpoint, k).then(function (r) { var o = (r.sets[setName] || [])[0]; if (o) { o = Object.assign({}, o, { QUARTER: q }); rows.push(o); } });
        });
      }, Promise.resolve()).then(function () { return rows; }, function () { return []; });
    },
    get_player_stats_by_quarter: function (pid, season) { return N._overallByQuarter("playerdashboardbygeneralsplits", { player_id: pid, season: season }, "OverallPlayerDashboard"); },
    get_team_stats_by_quarter: function (tid, season) { return N._overallByQuarter("teamdashboardbygeneralsplits", { team_id: tid, season: season }, "OverallTeamDashboard"); },
    _logs: function (mode, id, season, extra) {
      return mode === "team" ? call("teamgamelogs", Object.assign({ team_id_nullable: id, season_nullable: season }, extra || {}))
        : call("playergamelogs", Object.assign({ player_id_nullable: id, season_nullable: season }, extra || {}));
    },
    get_quarter_game_logs: function (mode, id, season) {
      var out = {};
      return Promise.all([1, 2, 3, 4].map(function (q) {
        return N._logs(mode, id, season, { period_nullable: String(q) }).then(function (r) {
          var df = r.frames[0] || [];
          if (!df.length || !("PTS" in df[0]) || !("GAME_DATE" in df[0])) return;
          df = df.map(function (x) { return { r: x, d: parseDate(x.GAME_DATE) }; }).filter(function (x) { return x.d; }).sort(function (a, b) { return a.d - b.d; })
            .map(function (x) { var o = {}; ["GAME_DATE", "MATCHUP", "WL", "PTS"].forEach(function (c) { if (c in x.r) o[c] = x.r[c]; }); return o; });
          out[q] = df;
        }, function () {});
      })).then(function () { return out; });
    },
    get_period_game_log: function (mode, id, season, period) {
      return N._logs(mode, id, season, { period_nullable: String(+period) }).then(function (r) {
        var df = r.frames[0] || [];
        if (!df.length || !("GAME_DATE" in df[0])) return [];
        return df.map(function (x) { return { r: x, d: parseDate(x.GAME_DATE) }; }).filter(function (x) { return x.d; }).sort(function (a, b) { return a.d - b.d; }).map(function (x) { return x.r; });
      });
    },
    get_player_current_team: function (pid) {
      pid = +pid;
      return bundledTeams().then(function (snap) {
        if (N._liveCurrent && pid in N._liveCurrent) return N._liveCurrent[pid];
        if (pid in snap.current) return snap.current[pid];
        if (N.status() !== "ok") return null;
        return N._common_player_info(pid).then(function (f) { return f[0] ? f[0].TEAM_ABBREVIATION : null; }, function () { return null; });
      });
    },
    _player_career_frames: function (pid, perMode) {
      return call("playercareerstats", { player_id: pid, per_mode36: perMode || "Totals" }).then(function (r) {
        var f = {
          season_totals_regular_season: r.sets.SeasonTotalsRegularSeason, career_totals_regular_season: r.sets.CareerTotalsRegularSeason,
          season_totals_post_season: r.sets.SeasonTotalsPostSeason, career_totals_post_season: r.sets.CareerTotalsPostSeason
        };
        Object.keys(f).forEach(function (k) { if (!f[k]) delete f[k]; });
        if (!f.season_totals_regular_season) f.season_totals_regular_season = r.frames[0] || [];
        return f;
      });
    },
    get_player_career_stats: function (pid, perMode) { return N._player_career_frames(pid, perMode || "PerGame"); },
    _season_rows_for: function (pid, season) {
      return N._player_career_frames(pid).then(function (f) {
        return (f.season_totals_regular_season || []).filter(function (r) { return String(r.SEASON_ID).indexOf(season.slice(0, 4)) === 0 && r.TEAM_ABBREVIATION !== "TOT"; });
      });
    },
    get_player_team_id_for_season: function (pid, season) {
      return N._season_rows_for(pid, season).then(function (rows) { return rows.length ? +rows[rows.length - 1].TEAM_ID : null; }, function () { return null; });
    },
    get_player_team_for_season: function (pid, season) {
      return bundledTeams().then(function (snap) {
        var s = snap.seasons[String(season)];
        if (s) return s[+pid] || null;
        var latest = Object.keys(snap.seasons).sort().pop() || "0000-00";
        if (String(season) > latest) return N.get_player_current_team(pid);
        if (N.status() !== "ok") return null;
        return N._season_rows_for(pid, season).then(function (rows) { return rows.length ? rows[rows.length - 1].TEAM_ABBREVIATION : null; }, function () { return null; });
      });
    },
    _live_team_roster: function (tid, season) { return call("commonteamroster", { team_id: tid, season: season }).then(function (r) { return r.frames[0] || []; }); },
    get_team_roster: function (tid, season) {
      return N._live_team_roster(tid, season).catch(function (err) {
        return Promise.all([bundledTeams(), N.teams(), N.players()]).then(function (r) {
          var snap = r[0], abbr = (r[1].filter(function (t) { return +t.id === +tid; })[0] || {}).abbreviation;
          var src = snap.seasons[String(season)];
          if (!src && String(season) >= currentSeason()) src = N._liveCurrent || snap.current;
          var names = {}; r[2].forEach(function (p) { names[p.id] = p.full_name; });
          var ids = Object.keys(src || {}).filter(function (p) { return src[p] === abbr && names[p]; });
          if (!ids.length) throw err;
          return ids.map(function (i) { return { TeamID: +tid, SEASON: String(season).slice(0, 4), PLAYER: names[i], PLAYER_ID: +i, NUM: "", POSITION: "", HEIGHT: "", WEIGHT: "", AGE: NaN, EXP: "" }; });
        });
      });
    },
    get_team_lineup_combos: function (tid, season, n, measure) {
      return call("teamdashlineups", { team_id: tid, season: season, group_quantity: n || 2, measure_type_detailed_defense: measure || "Base" }).then(function (r) { return r.frames.length > 1 ? r.frames[1] : (r.frames[0] || []); });
    },
    get_team_player_on_court: function (tid, season) {
      return call("teamplayeronoffdetails", { team_id: tid, season: season, per_mode_detailed: "Totals" }).then(function (r) { return r.sets.PlayersOnCourtTeamPlayerOnOffDetails || r.frames[1] || []; });
    },
    get_league_lineup_combos: function (season, n, measure) {
      return call("leaguedashlineups", { season: season, group_quantity: n || 3, measure_type_detailed_defense: measure || "Advanced" }).then(function (r) { return r.frames.length > 1 ? r.frames[1] : (r.frames[0] || []); });
    },
    get_player_defense_stats: function (season) { return call("leaguedashptdefend", { season: season, defense_category: "Overall" }).then(function (r) { return r.frames[0] || []; }); },
    get_player_hustle_stats: function (season) { return call("leaguehustlestatsplayer", { season: season }).then(function (r) { return r.frames[0] || []; }); },
    get_player_clutch_stats: function (season) { return call("leaguedashplayerclutch", { season: season }).then(function (r) { return r.frames[0] || []; }); },
    get_player_positions: function (season) {
      return call("playerindex", { season: season }).then(function (r) { return (r.frames[0] || []).map(function (x) { return { PLAYER_ID: x.PERSON_ID, POSITION: x.POSITION }; }); });
    },
    get_player_vs_player_onoff: function (pid, vs, season) { return call("playervsplayer", { player_id: pid, vs_player_id: vs, season: season }).then(function (r) { return r.sets.OnOffCourt || []; }); },
    get_player_playtype_stats: function (season, playType) { return call("synergyplaytypes", { season: season, player_or_team_abbreviation: "P", play_type_nullable: playType || "" }).then(function (r) { return r.frames[0] || []; }); },
    get_player_vs_player: function (pid, vs, season) { return call("playervsplayer", { player_id: pid, vs_player_id: vs, season: season }).then(function (r) { return r.frames[0] || []; }); },
    get_player_game_log: function (pid, season) { return call("playergamelog", { player_id: pid, season: season }).then(function (r) { return r.frames[0] || []; }); },
    get_team_game_log: function (tid, season) { return call("teamgamelog", { team_id: tid, season: season }).then(function (r) { return r.frames[0] || []; }); },
    TREND_FIELDS: ["PTS", "FGM", "FGA", "FG_PCT", "FG3M", "FG3A", "FG3_PCT", "FTM", "FTA", "FT_PCT", "PPS", "FT_RATE", "FG3A_RATE", "PFD", "BLKA", "OFF_RATING", "TS_PCT", "EFG_PCT", "USG_PCT",
      "AST", "TOV", "AST_PCT", "AST_TOV", "AST_RATIO", "TM_TOV_PCT", "REB", "OREB", "DREB", "REB_PCT", "OREB_PCT", "DREB_PCT", "DEF_RATING", "STL", "BLK", "PF",
      "NET_RATING", "PIE", "PLUS_MINUS", "MIN", "GP", "PACE", "DD2", "TD3", "W", "L", "W_PCT"],
    get_full_game_log: function (mode, id, season) {
      return once("fgl|" + mode + "|" + id + "|" + season, function () {
        var base;
        return N._logs(mode, id, season, { season_type_nullable: "Regular Season" }).then(function (r) { return r.frames[0] || []; }, function () { return null; }).then(function (b) {
          if (!b || !b.length || !("GAME_ID" in b[0])) {
            return (mode === "team" ? N.get_team_game_log(id, season) : N.get_player_game_log(id, season)).then(function (old) {
              return old.map(function (x) { var o = Object.assign({}, x); if ("Game_ID" in o) { o.GAME_ID = o.Game_ID; delete o.Game_ID; } if ("Player_ID" in o) { o.PLAYER_ID = o.Player_ID; delete o.Player_ID; } if ("Team_ID" in o) { o.TEAM_ID = o.Team_ID; delete o.Team_ID; } return o; });
            });
          }
          return b;
        }).then(function (b) {
          base = b || [];
          if (!base.length) return [];
          var kw = { season_type_nullable: "Regular Season" };
          kw[mode === "team" ? "measure_type_player_game_logs_nullable" : "measure_type_player_game_logs_nullable"] = "Advanced";
          return N._logs(mode, id, season, kw).then(function (r) { return r.frames[0] || []; }, function () { return []; });
        }).then(function (adv) {
          if (!base.length) return [];
          var df = base;
          if (adv && adv.length && "GAME_ID" in adv[0]) {
            var have = {}; Object.keys(df[0]).forEach(function (c) { have[c] = 1; });
            var seen = {}, advRows = adv.filter(function (a) { if (seen[a.GAME_ID]) return false; seen[a.GAME_ID] = 1; return true; })
              .map(function (a) { var o = { GAME_ID: a.GAME_ID }; Object.keys(a).forEach(function (k) { if (!have[k] && !/_RANK$/.test(k)) o[k] = a[k]; }); return o; });
            df = mergeLeft(df, advRows, "GAME_ID");
          }
          df = df.map(function (r) { return { r: Object.assign({}, r), d: parseDate(r.GAME_DATE) }; }).filter(function (x) { return x.d; }).sort(function (a, b) { return a.d - b.d; });
          var wins = 0;
          return df.map(function (x, i) {
            var o = x.r;
            ["PTS", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "REB", "AST", "STL", "BLK", "TOV", "OREB", "DREB", "PF", "MIN"].forEach(function (c) { if (c in o) o[c] = num(o[c]); });
            if ("FGA" in o) {
              var fga = o.FGA > 0 ? o.FGA : NaN, fta = "FTA" in o ? o.FTA : 0;
              o.PPS = o.PTS / fga; o.FT_RATE = fta / fga;
              if ("FG3A" in o) o.FG3A_RATE = o.FG3A / fga;
              if (!("EFG_PCT" in o) && "FG3M" in o) o.EFG_PCT = (o.FGM + 0.5 * o.FG3M) / fga;
              if (!("TS_PCT" in o)) { var den = 2 * (o.FGA + 0.44 * fta); o.TS_PCT = o.PTS / (den > 0 ? den : NaN); }
            }
            if ("AST_TO" in o && !("AST_TOV" in o)) o.AST_TOV = num(o.AST_TO);
            else if (!("AST_TOV" in o) && "AST" in o && "TOV" in o) o.AST_TOV = o.AST / (o.TOV > 0 ? o.TOV : NaN);
            if (!("TM_TOV_PCT" in o) && "E_TOV_PCT" in o) o.TM_TOV_PCT = num(o.E_TOV_PCT);
            o.GP = 1;
            if (!("DD2" in o) || !("TD3" in o)) {
              var tens = ["PTS", "REB", "AST", "STL", "BLK"].filter(function (c) { return c in o && o[c] >= 10; }).length;
              o.DD2 = tens >= 2 ? 1 : 0; o.TD3 = tens >= 3 ? 1 : 0;
            }
            if ("WL" in o) { var w = String(o.WL).toUpperCase() === "W" ? 1 : 0; o.W = w; o.L = String(o.WL).toUpperCase() === "L" ? 1 : 0; wins += w; o.W_PCT = wins / (i + 1); }
            N.TREND_FIELDS.forEach(function (c) { if (c in o) o[c] = num(o[c]); });
            o.GAME_DATE = fmtGameDate(x.d);
            return o;
          });
        });
      });
    },
    get_player_passes: function (pid, season) {
      return N.get_player_team_id_for_season(pid, season).then(function (tid) {
        if (tid !== null) return tid;
        return N._common_player_info(pid).then(function (f) { return +f[0].TEAM_ID; });
      }).then(function (tid) { return call("playerdashptpass", { team_id: tid, player_id: pid, season: season }).then(function (r) { return r.frames[0] || []; }); });
    },
    // ---------------------------------------------------------------- assisted shots (play-by-play)
    _clock_seconds: function (c) {
      var s = String(c || ""), m = s.match(/PT(\d+)M([\d.]+)S/);
      if (m) return +m[1] * 60 + parseFloat(m[2]);
      m = s.match(/(\d+):(\d+(?:\.\d+)?)/);
      return m ? +m[1] * 60 + parseFloat(m[2]) : null;
    },
    _assisted_row: function (a, gid, shooter) {
      var n = function (v) { var f = parseFloat(v); return v === null || v === undefined || v === "" || isNaN(f) ? null : f; };
      return { GAME_ID: String(gid), PLAYER_ID: +shooter, PERIOD: +(a.period || 0), CLOCK_SEC: N._clock_seconds(a.clock), X_LEGACY: n(a.xLegacy), Y_LEGACY: n(a.yLegacy),
        SHOT_VALUE: String(a.actionType || "").toLowerCase().indexOf("3") === 0 || String(a.description || "").indexOf("3PT") >= 0 ? 3 : 2, ACTION_NUMBER: a.actionNumber };
    },
    _live_actions: function (gid) { return getJSON("/nba/cdn/static/json/liveData/playbyplay/playbyplay_" + gid + ".json").then(function (d) { return (d.game || {}).actions || []; }); },
    get_passer_assisted_shots: function (passerId, season, gameIds) {
      var ids = (gameIds || []).filter(Boolean).map(String);
      return once("pas|" + passerId + "|" + season + "|" + ids.join(","), function () {
        if (!ids.length) return Promise.resolve([]);
        var one = function (gid) {
          return N._live_actions(gid).then(function (acts) {
            return acts.filter(function (a) { return a.isFieldGoal && String(a.shotResult || "").toLowerCase() === "made" && +(a.assistPersonId || 0) === +passerId && +(a.personId || 0); })
              .map(function (a) { return N._assisted_row(a, gid, a.personId); });
          }, function () { return null; });
        };
        return one(ids[0]).then(function (first) {
          return (first ? Promise.resolve(first) : one(ids[ids.length - 1])).then(function (second) {
            if (!first && !second) throw new Error("NBA play-by-play feed unreachable");
            return pool(ids, 8, one).then(function (res) {
              if (res.filter(function (r) { return r; }).length < Math.max(3, Math.floor(ids.length / 3))) throw new Error("NBA play-by-play feed mostly unreachable");
              return [].concat.apply([], res.filter(Boolean));
            });
          });
        });
      });
    },
    // pbpstats.com
    _pbp: function (path, params) {
      var qs = Object.keys(params).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]); }).join("&");
      return once("pbp|" + path + "?" + qs, function () { return getJSON("/nba/pbp/" + path + "?" + qs); });
    },
    PBPSTATS_SHOT_TYPES: ["AtRim", "ShortMidRange", "LongMidRange", "Corner3", "Arc3"],
    get_assisted_shots_between: function (rid, passerId, season, seasonType) {
      return N._pbp("get-shots/nba", { Season: season, SeasonType: seasonType || "Regular Season", EntityType: "Player", EntityId: String(+rid), AssistPlayerId: String(+passerId) }).then(function (d) {
        return ((d || {}).results || []).filter(function (r) { return r.made; }).map(function (r) {
          if (r.assist_player_id !== null && r.assist_player_id !== undefined && +r.assist_player_id !== +passerId) return null;
          var x = parseFloat(r.x), y = parseFloat(r.y); if (isNaN(x) || isNaN(y)) return null;
          var st = String(r.shot_type || ""), v = parseInt(r.shot_value || 0, 10) || 0;
          if (v !== 2 && v !== 3) v = /3$/.test(st) ? 3 : 2;
          return { GAME_ID: String(r.gid || ""), PERIOD: r.period, X: x, Y: y, SHOT_VALUE: v, SHOT_TYPE: st };
        }).filter(Boolean);
      });
    },
    get_assisted_shots_for_receivers: function (passerId, receiverIds, season, seasonType) {
      var ids = (receiverIds || []).filter(Boolean).map(Number), out = {};
      return pool(ids, 3, function (rid) { return N.get_assisted_shots_between(rid, passerId, season, seasonType).then(function (d) { out[rid] = d; }, function () { out[rid] = null; }); }).then(function () { return out; });
    },
    get_team_assist_network: function (tid, season, seasonType) {
      return N._pbp("get-assist-networks/nba", { Season: season, SeasonType: seasonType || "Regular Season", EntityType: "Team", EntityId: String(+tid) }).then(function (d) {
        var res = (d || {}).results || {}, names = {};
        (res.nodes || []).forEach(function (n) { names[String(n.id)] = n.name; });
        return (res.links || []).map(function (l) {
          var row = { TEAM_ID: +tid, PASSER_ID: +(l.source || 0), RECEIVER_ID: +(l.target || 0), PASSER: names[String(l.source)] || "", RECEIVER: names[String(l.target)] || "", AST: +(l.value || 0), AST_PTS: +(l.AssistPts || 0) };
          N.PBPSTATS_SHOT_TYPES.forEach(function (t) { row[t] = +(l[t] || 0); });
          return row;
        });
      });
    },
    get_league_passing_totals: function (season, seasonType) {
      var n0 = function (v) { var f = parseFloat(v); return isNaN(f) ? 0 : f; };
      return N._pbp("get-totals/nba", { Season: season, SeasonType: seasonType || "Regular Season", Type: "Player" }).then(function (d) {
        var rows = ((d || {}).multi_row_table_data || []).map(function (r) {
          var pid = parseInt(r.EntityId, 10); if (isNaN(pid)) return null;
          var rec = { PLAYER_ID: pid, NAME: r.Name || "", TEAM_ID: Math.trunc(n0(r.TeamId)), TEAM: r.TeamAbbreviation || "", AST: n0(r.Assists) };
          N.PBPSTATS_SHOT_TYPES.forEach(function (t) {
            var fgm = n0(r[t + "FGM"]); rec[t + "_AST"] = n0(r[t + "Assists"]); rec[t + "_FGM"] = fgm; rec[t + "_FGA"] = n0(r[t + "FGA"]);
            rec[t + "_ASTD"] = Math.round(fgm * n0(r[t + "PctAssisted"]));
          });
          return rec;
        }).filter(Boolean);
        if (!rows.length) throw new Error("pbpstats.com returned no player totals");
        return rows;
      });
    },
    get_league_assist_networks: function (season, seasonType) {
      return N.teams().then(function (ts) {
        var frames = [];
        return pool(ts.map(function (t) { return t.id; }), 3, function (tid) { return N.get_team_assist_network(tid, season, seasonType).then(function (f) { frames.push(f); }, function () { frames.push(null); }); }).then(function () {
          var good = frames.filter(Boolean);
          if (good.length < ts.length - 3) throw new Error("pbpstats.com assist networks unreachable");
          return [].concat.apply([], good);
        });
      });
    },
    // players on a roster right now: {player_id: team_id}
    _liveCurrent: null,
    _kick_live_current: function () {
      if (N._lcAt && Date.now() - N._lcAt < 6 * 3600e3) return;
      N._lcAt = Date.now();
      call("commonallplayers", { is_only_current_season: 1, league_id: "00" }).then(function (r) {
        var out = {};
        (r.frames[0] || []).forEach(function (x) { if (typeof x.TEAM_ABBREVIATION === "string" && x.TEAM_ABBREVIATION.trim()) out[+x.PERSON_ID] = x.TEAM_ABBREVIATION.trim(); });
        if (Object.keys(out).length > 300) N._liveCurrent = out;
      }, function () { N._lcAt = Date.now() - 6 * 3600e3 + 600e3; });
    },
    get_current_player_teams: function () {
      N._kick_live_current();
      return Promise.all([N.teams(), bundledTeams()]).then(function (r) {
        var by = {}; r[0].forEach(function (t) { by[t.abbreviation] = t.id; });
        var src = N._liveCurrent || r[1].current, out = {};
        Object.keys(src).forEach(function (p) { if (src[p] in by) out[p] = by[src[p]]; });
        return out;
      });
    },
    get_player_spans: function () {
      if (!N._lsAt || Date.now() - N._lsAt > 86400e3) {
        N._lsAt = Date.now();
        call("commonallplayers", { is_only_current_season: 0, league_id: "00" }).then(function (r) {
          var out = {};
          (r.frames[0] || []).forEach(function (x) { var a = parseInt(x.FROM_YEAR, 10), b = parseInt(x.TO_YEAR, 10); if (!isNaN(a) && !isNaN(b)) out[+x.PERSON_ID] = [a, b]; });
          if (Object.keys(out).length > 1000) N._liveSpans = out;
        }, function () {});
      }
      return bundledSpans().then(function (s) { var o = Object.assign({}, s); if (N._liveSpans) Object.assign(o, N._liveSpans); return o; });
    },
    get_game_context_lookup: function (mode, id, season) {
      var key = function (v) { var d = parseDate(v); return d ? iso(d) : null; };
      if (mode === "team") return N.get_team_game_log(id, season).then(function (log) {
        var out = {};
        log.forEach(function (r) { var k = key(r.GAME_DATE); if (!k) return; var tp = parseFloat(r.PTS), pm = parseFloat(r.PLUS_MINUS); if (isNaN(tp) || isNaN(pm)) return;
          out[k] = { win: r.WL === "W", team_pts: tp, opp_pts: tp - pm, opponent: String(r.MATCHUP).split(" ").pop() }; });
        return out;
      });
      return N.get_player_game_log(id, season).then(function (plog) {
        if (!plog.length) return {};
        return N.get_player_team_id_for_season(id, season).then(function (tid) { return tid ? N.get_team_game_log(tid, season) : []; }).catch(function () { return []; }).then(function (tlog) {
          var tb = {}, out = {};
          tlog.forEach(function (r) { var k = key(r.GAME_DATE); if (!k) return; var tp = parseFloat(r.PTS), pm = parseFloat(r.PLUS_MINUS); if (!isNaN(tp) && !isNaN(pm)) tb[k] = [tp, tp - pm]; });
          plog.forEach(function (r) { var k = key(r.GAME_DATE); if (!k) return; var t = tb[k] || [null, null];
            out[k] = { win: r.WL === "W", team_pts: t[0], opp_pts: t[1], opponent: String(r.MATCHUP).split(" ").pop() }; });
          return out;
        });
      });
    },
    game_context_date_key: function (v) { var d = parseDate(v); return d ? iso(d) : null; }
  };
  // a few at a time
  function pool(items, size, fn) {
    var out = new Array(items.length), i = 0;
    function next() { if (i >= items.length) return Promise.resolve(); var k = i++; return Promise.resolve(fn(items[k])).then(function (v) { out[k] = v; return next(); }); }
    var runners = []; for (var r = 0; r < Math.min(size, items.length); r++) runners.push(next());
    return Promise.all(runners).then(function () { return out; });
  }
  N.pool = pool;
})();
