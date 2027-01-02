/* What the four daily games share (Today's Play, GM Daily Challenge, Fantasy Draft, Analytics Quiz): the day, the
   NBA data (ESPN's public feeds, the site's ratings and salaries), a seeded random for the day's puzzle, and the
   leaderboards.

   Leaderboards are shared through the site's server (worker/, the same one as the live game alerts: push_worker_url in
   _config.yml). Until it's set up, or if it can't be reached, results are kept on this device only, and the board says so. */
(function () {
  "use strict";
  var CFG = window.BA_PUSH || {}, API = (CFG.worker || "").replace(/\/+$/, "");
  var ESPN_ATH = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=1000&sort=offensive.avgPoints:desc";
  var ESPN_TEAM = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&sort=team.offensive.avgPoints:desc";
  var SB = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?limit=200&dates=";
  var CELTICS = "https://www.2kratings.com/wp-content/uploads/Boston-Celtics-Current-Logo.svg";
  var COLORS = { ATL: "#E03A3E", BOS: "#18A659", BKN: "#C9C3B8", CHA: "#00778B", CHI: "#E0314B", CLE: "#FDBB30", DAL: "#1E7FD6", DEN: "#FEC524",
    DET: "#E0314B", GS: "#FFC72C", HOU: "#E0314B", IND: "#FDBB30", LAC: "#3B82F6", LAL: "#FDB927", MEM: "#7D95C9", MIA: "#F25C54", MIL: "#EEE1C6",
    MIN: "#1F4399", NO: "#B6995A", NY: "#F58426", OKC: "#2E9BE6", ORL: "#2F8FE0", PHI: "#3B82F6", PHX: "#E56020", POR: "#E03A3E", SAC: "#A57FDB",
    SA: "#C4CED4", TOR: "#E0314B", UTAH: "#8D5BD6", WSH: "#E31837" };
  var NAMES = { ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets", CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers",
    DAL: "Dallas Mavericks", DEN: "Denver Nuggets", DET: "Detroit Pistons", GS: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
    LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat", MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves",
    NO: "New Orleans Pelicans", NY: "New York Knicks", OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
    POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SA: "San Antonio Spurs", TOR: "Toronto Raptors", UTAH: "Utah Jazz", WSH: "Washington Wizards" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function getJSON(u, opts) { return fetch(u, opts || { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  function day(offset) {                                   // the NBA's day, in New York, rolling over at 6 a.m.
    var d = new Date(Date.now() - 6 * 3600e3 + (offset || 0) * 864e5);
    try { return d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }); } catch (e) { return d.toISOString().slice(0, 10); }
  }
  function niceDay(d) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }); } catch (e) { return d; } }
  function seeded(seed) {                                  // the day's puzzle is the same for everyone
    var h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h += 0x6D2B79F5; var t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function logo(tri) { return (window.BALogos && BALogos.tri(tri)) || (tri === "BOS" ? CELTICS : "https://a.espncdn.com/i/teamlogos/nba/500/" + String(tri).toLowerCase() + ".png"); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // ------------------------------------------------------------ data
  var cache = {};
  function once(k, f) { return cache[k] || (cache[k] = f().catch(function (e) { delete cache[k]; throw e; })); }
  // a player's picture, small and fast: ESPN's image server crops and shrinks it (w = width in px)
  function face(id, w) {
    w = w || 120;
    if (/^n\d+$/.test(String(id))) return "https://cdn.nba.com/headshots/nba/latest/260x190/" + String(id).slice(1) + ".png";   // (the 82-0 draft's older seasons: NBA ids)
    return "https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/" + id + ".png&w=" + w + "&h=" + Math.round(w * 0.727) + "&scale=crop&cquality=70";
  }
  function nbaFace(id) { return "https://cdn.nba.com/headshots/nba/latest/260x190/" + id + ".png"; }
  var preloaded = {};
  function preload(urls) { (urls || []).forEach(function (u) { if (u && !preloaded[u]) { var im = new Image(); im.decoding = "async"; im.src = u; preloaded[u] = im; } }); }
  // every player's per-game numbers for a season (season = the year it ends, e.g. 1997 for 1996-97; none = this season)
  // a request that gives up after a while (a phone on a slow connection otherwise waits forever), tried again a few times
  function patient(u, tries, ms) {
    return new Promise(function (res, rej) {
      var n = 0;
      (function go() {
        n++;
        var ctl = window.AbortController ? new AbortController() : null, t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 15000);
        fetch(u, ctl ? { cache: "no-cache", signal: ctl.signal } : { cache: "no-cache" })
          .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
          .then(function (j) { clearTimeout(t); res(j); }, function (e) { clearTimeout(t); if (n < (tries || 3)) setTimeout(go, 700 * n); else rej(e); });
      })();
    });
  }
  // a season saved on the site (data/seasons/<year>.json, scripts/fetch_fantasy_seasons.py): quick and always there
  function savedSeason(season) {
    return patient("data/seasons/" + season + ".json", 2, 12000).then(function (d) {
      var f = d.fields || [], at = function (n) { return f.indexOf(n); };
      var list = (d.players || []).map(function (r) {
        var teams = (r[at("teams")] || []).map(function (t) { return { tri: t[0], name: t[1] || NAMES[t[0]] || t[0], logo: t[2] || "" }; });
        return { id: String(r[at("id")]), name: r[at("name")], short: r[at("name")], team: (teams[0] || {}).tri || "", pos: r[at("pos")] || "", head: face(r[at("id")], 120), teams: teams,
          gp: +r[at("gp")] || 0, min: 0, pts: +r[at("pts")] || 0, reb: +r[at("reb")] || 0, ast: +r[at("ast")] || 0, stl: +r[at("stl")] || 0, blk: +r[at("blk")] || 0,
          tov: 0, fgp: 0, fga: 0, tpm: 0, tpa: 0, tpp: 0, ftp: 0, fta: 0 };
      }).filter(function (p) { return p.gp > 0; });
      if (list.length < (+season < 1997 ? 60 : 200)) throw new Error("short season file");   // (the 1960s had 8-14 teams)
      return list;
    });
  }
  function players(season, full) {
    // a past season for the 82-0 draft: the site's own copy first, ESPN if it isn't there
    if (season && !full) return once("players" + season, function () { return savedSeason(season).catch(function (e) { if (+season < 1997) throw e; return players(season, true); }); });   // (ESPN has nothing before 1996-97)
    return once("players" + (season || "") + (full ? "+" : ""), function () {
      return patient(ESPN_ATH + (season ? "&season=" + season + "&seasontype=2" : ""), 3, 20000).then(function (d) {
        var at = {}; (d.categories || []).forEach(function (c) { if (c.names) at[c.name] = c.names; });
        function v(a, cat, n) { var c = (a.categories || []).filter(function (x) { return x.name === cat; })[0], i = (at[cat] || []).indexOf(n); if (!c || i < 0) return 0; return parseFloat((c.values || c.totals || [])[i]) || 0; }
        return (d.athletes || []).map(function (a) {
          var p = a.athlete || {};
          return { id: p.id, name: p.displayName, short: p.shortName || p.displayName, team: p.teamShortName || "", pos: (p.position && p.position.abbreviation) || "",
            head: face(p.id, 120), teams: (p.teams || []).map(function (t) { return { tri: t.abbreviation, name: t.displayName, logo: ((t.logos || [])[0] || {}).href || "" }; }), gp: v(a, "general", "gamesPlayed"), min: v(a, "general", "avgMinutes"),
            pts: v(a, "offensive", "avgPoints"), reb: v(a, "general", "avgRebounds"), ast: v(a, "offensive", "avgAssists"), stl: v(a, "defensive", "avgSteals"),
            blk: v(a, "defensive", "avgBlocks"), tov: v(a, "offensive", "avgTurnovers"), fgp: v(a, "offensive", "fieldGoalPct"), fga: v(a, "offensive", "avgFieldGoalsAttempted"),
            tpm: v(a, "offensive", "avgThreePointFieldGoalsMade"), tpa: v(a, "offensive", "avgThreePointFieldGoalsAttempted"), tpp: v(a, "offensive", "threePointFieldGoalPct"),
            ftp: v(a, "offensive", "freeThrowPct"), fta: v(a, "offensive", "avgFreeThrowsAttempted") };
        }).filter(function (p) { return p.gp > 0; });
      });
    });
  }
  function teams(season) {
    return once("teams" + (season || ""), function () {
      return getJSON(ESPN_TEAM + (season ? "&season=" + season + "&seasontype=2" : "")).then(function (d) {
        var names = {}; (d.categories || []).forEach(function (c) { if (c.names && !names[c.name]) names[c.name] = c.names; });
        return (d.teams || []).map(function (t) {
          function v(cat, n, opp) {
            var c = (t.categories || []).filter(function (x) { return x.name === cat && (!!opp === (String(x.splitId) === "900" || /^opponent/i.test(x.displayName || ""))); })[0];
            var i = (names[cat] || []).indexOf(n); return c && i >= 0 ? parseFloat((c.values || [])[i]) || 0 : 0;
          }
          var tm = t.team || {};
          return { tri: tm.abbreviation, name: tm.displayName, logo: ((tm.logos || [])[0] || {}).href || "", short: tm.shortDisplayName, gp: v("general", "gamesPlayed"), pts: v("offensive", "avgPoints"),
            opp: v("offensive", "avgPoints", true), reb: v("general", "avgRebounds"), ast: v("offensive", "avgAssists"), stl: v("defensive", "avgSteals"),
            blk: v("defensive", "avgBlocks"), tov: v("offensive", "avgTurnovers"), fgp: v("offensive", "fieldGoalPct"), tpp: v("offensive", "threePointFieldGoalPct"),
            tpm: v("offensive", "avgThreePointFieldGoalsMade"), oppfgp: v("offensive", "fieldGoalPct", true), opptpp: v("offensive", "threePointFieldGoalPct", true) };
        });
      });
    });
  }
  function scoreboard(d) { return getJSON(SB + d.replace(/-/g, "")); }
  function ratings() {
    return once("ratings", function () {
      return getJSON("data/ratings.json", {}).then(function (d) {
        return d.players.map(function (r) { var o = {}; d.fields.forEach(function (f, i) { o[f] = r[i]; }); return o; });
      });
    });
  }
  function contracts() { return once("contracts", function () { return getJSON("data/contracts.json", {}); }); }
  function analytics() { return once("analytics", function () { return getJSON("data/analytics.json", {}); }); }
  function lineups() { return once("lineups", function () { return getJSON("data/lineups.json", {}).then(function (d) { return d.lineups || []; }); }); }
  function salaries() { return once("salaries", function () { return getJSON("data/salaries.json", {}).then(function (d) { return d.salaries || {}; }); }); }
  // a ratings card for an ESPN player (the ratings use "T. Maxey" and the full team name)
  function fold(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, ""); }
  function ratingFor(list, p) {
    var parts = fold(p.name).split(" "), first = parts[0] || "", last = parts.slice(1).join(" "), team = fold(NAMES[p.team] || "");
    var best = null;
    list.forEach(function (r) {
      var n = fold(r.name), rl = n.replace(/^[a-z]+ /, "");
      if (rl === last && n.charAt(0) === first.charAt(0)) { if (!best || fold(r.team) === team) best = r; }
    });
    return best;
  }

  // ------------------------------------------------------------ leaderboards
  function localKey(g, d) { return "bag:" + g + ":" + d; }
  function localBoard(g, d) { return store(localKey(g, d)) || []; }
  function submit(game, d, r) {
    // signed in: the result is also kept on your account (assets/account.js)
    if (window.BAAccount && window.BAAccount.user && window.BAAccount.user()) {
      try { window.BAAccount.saveScore(game, d, r.score, r.extra || {}); } catch (e) {}
    }
    var entry = { game: game, day: d, name: r.name, score: r.score, extra: r.extra || {}, detail: r.detail || {} };
    // (an @username is only accepted with its account's sign-in, which the server checks)
    if (String(r.name || "").charAt(0) === "@" && window.BAAccount && window.BAAccount.token) entry.token = window.BAAccount.token();
    var local = function (sent) {
      var multi = game === "fantasy-draft";                  // (82-0: every posted team is kept)
      var b = localBoard(game, d), id = "me-" + (r.name || "").toLowerCase() + (multi ? "-" + Date.now().toString(36) : "");
      var old = b.filter(function (x) { return x.id === id; })[0];
      if (multi || !old || old.score < r.score) {
        b = b.filter(function (x) { return x.id !== id; }).concat([{ id: id, name: r.name, score: r.score, extra: r.extra || {}, at: Date.now(), detail: r.detail || {}, sent: !!sent }]);
        b.sort(function (a, c) { return c.score - a.score; });
        store(localKey(game, d), b.slice(0, 50));
      }
      return { board: b, shared: false };
    };
    if (!API) return Promise.resolve(local());
    return fetch(API + "/games/score", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry) })
      .then(function (res) { if (!res.ok) throw new Error(); return res.json(); })
      .then(function (j) { local(true); return { board: j.board || [], shared: true, rank: j.rank }; })
      .catch(function () { return Object.assign(local(), { waiting: true }); });
  }
  // a result that couldn't be sent when it was posted (kept on this device): sent again by itself, the next time that
  // day's leaderboard is opened, until the server has it
  function sendWaiting(game, d, shared) {
    var mine = localBoard(game, d), A = window.BAAccount, multi = game === "fantasy-draft";
    var wait = mine.filter(function (x) {
      if (x.sent) return false;
      if (String(x.name || "").charAt(0) === "@" && !(A && A.token && A.token())) return false;          // (an @username needs its sign-in)
      return !shared.some(function (r) {
        return String(r.name || "").toLowerCase() === String(x.name || "").toLowerCase() && (multi ? r.score === x.score && (r.extra || {}).tot === (x.extra || {}).tot : r.score >= x.score);
      });
    }).slice(0, 5);
    if (!wait.length || sendWaiting.busy) return Promise.resolve(null);
    sendWaiting.busy = true; var last = null;
    return wait.reduce(function (p, x) {
      return p.then(function () {
        return fetch(API + "/games/score", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game: game, day: d, name: x.name, score: x.score, extra: x.extra || {}, detail: x.detail || {}, token: A && A.token ? A.token() : undefined }) })
          .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
          .then(function (j) { last = j.board; store(localKey(game, d), localBoard(game, d).map(function (y) { return y.id === x.id ? Object.assign({}, y, { sent: true }) : y; })); });
      });
    }, Promise.resolve()).catch(function () {}).then(function () { sendWaiting.busy = false; return last; });
  }
  // the week ("2026-W44") and month of a day, and the days of this device's own results in it
  function weekOf(day) {
    var d = new Date(day + "T12:00:00Z"), wd = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - wd + 3);
    var y = d.getUTCFullYear(), first = new Date(Date.UTC(y, 0, 4));
    var w = 1 + Math.round(((d - first) / 864e5 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
    return y + "-W" + (w < 10 ? "0" : "") + w;
  }
  var SUMS = { "todays-play": true, "gm-challenge": true, "guess-the-analytics": true };
  function localPeriod(game, d, period) {               // this device's results, added up the way the server does
    var rows = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i), m = k && k.match(/^bag:([a-z0-9~-]+):(\d{4}-\d{2}-\d{2})$/);
        if (!m || m[1] !== game) continue;
        var day2 = m[2];
        if (period === "week" && weekOf(day2) !== weekOf(d)) continue;
        if (period === "month") { var ago = Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(day2 + "T12:00:00Z")) / 864e5); if (ago < 0 || ago > 29) continue; }   // (the last 30 days)
        (store(k) || []).forEach(function (r) {
          var row = rows[r.name.toLowerCase()] || (rows[r.name.toLowerCase()] = { id: r.id, name: r.name, score: 0, extra: { days: 0 }, at: r.at, top: -1 });
          row.extra.days++;
          row.score = SUMS[game] ? Math.round((row.score + r.score) * 10) / 10 : Math.max(row.score, r.score);
          if (!SUMS[game] && row.score === r.score) row.extra = Object.assign({}, r.extra, { days: row.extra.days });
          if (r.score > row.top) { row.top = r.score; row.bd = day2; row.detail = r.detail; row.dayId = r.id; }   // (his best day: its details)
        });
      }
    } catch (e) {}
    return Object.keys(rows).map(function (k) { return rows[k]; }).sort(function (a, b) { return b.score - a.score; });
  }
  function board(game, d, period) {
    period = period || "day";
    var local = function () { return period === "day" ? localBoard(game, d) : localPeriod(game, d, period); };
    if (!API) return Promise.resolve({ board: local(), shared: false, period: period });
    return getJSON(API + "/games/board?game=" + encodeURIComponent(game) + "&day=" + encodeURIComponent(d) + "&period=" + period)
      .then(function (j) {
        var out = { board: j.board || [], shared: true, period: period }; if (period !== "day") return out;
        var A = window.BAAccount, ok = A && A.configured && A.ready ? Promise.race([A.ready, new Promise(function (r) { setTimeout(r, 2500); })]) : Promise.resolve();
        var unsent = localBoard(game, d).some(function (x) { return !x.sent; }); if (!unsent) return out;
        return ok.catch(function () {}).then(function () { return sendWaiting(game, d, out.board); }).then(function (b) { if (b) out.board = b; return out; });
      })
      .catch(function () { return { board: local(), shared: false, period: period }; });
  }
  function dayIdOf(game, d, name) {
    var txt = game + d + String(name || "").toLowerCase();
    if (!(window.crypto && crypto.subtle && window.TextEncoder)) return Promise.reject(new Error("no hashing"));
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt)).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h).slice(0, 8), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  function entry(game, d, id) {
    var mine = localBoard(game, d).filter(function (x) { return x.id === id; })[0];
    if (mine || !API) return Promise.resolve(mine || null);
    return getJSON(API + "/games/entry?game=" + encodeURIComponent(game) + "&day=" + encodeURIComponent(d) + "&id=" + encodeURIComponent(id)).catch(function () { return null; });
  }
  // the board: rank, name, score (and any extra columns); a row with details opens them
  var PERIODS = [["day", "Today"], ["week", "This week"], ["month", "Past 30 days"], ["all", "All time"]];
  function renderBoard(el, game, d, opts) {
    opts = opts || {};
    var period = el._period || "day";
    if (opts.dayOnly && !el._tabs) { el._tabs = true; el.innerHTML = '<div class="gm-board-in"></div>'; }
    if (!el._tabs) {                                    // the tabs: today, this week, this month, all time
      el._tabs = true;
      var signedIn = window.BAAccount && window.BAAccount.user && window.BAAccount.user();
      el.innerHTML = '<div class="gm-tabs" role="tablist">' + PERIODS.map(function (p) { return '<button type="button" role="tab" data-p="' + p[0] + '"' + (p[0] === period ? ' class="on" aria-selected="true"' : ' aria-selected="false"') + ">" + p[1] + "</button>"; }).join("") +
        (signedIn ? '<button type="button" class="gm-fr" aria-pressed="false" title="Only you and your friends (people you follow who follow you back)">Friends</button>' : "") + '</div><div class="gm-board-in"></div>';
      var fr = el.querySelector(".gm-fr");
      if (fr) fr.addEventListener("click", function () {
        el._friends = !el._friends; fr.classList.toggle("on", el._friends); fr.setAttribute("aria-pressed", el._friends);
        renderBoard(el, game, d, opts);
      });
      el.querySelectorAll(".gm-tabs button[data-p]").forEach(function (b) {
        b.addEventListener("click", function () {
          el._period = b.getAttribute("data-p");
          el.querySelectorAll(".gm-tabs button[data-p]").forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
          renderBoard(el, game, d, opts);
        });
      });
    }
    var box = el.querySelector(".gm-board-in");
    box.innerHTML = '<p class="gm-empty">Loading the leaderboard…</p>';
    return board(game, d, period).then(function (b) {
      if (!el._friends || !window.BAAccount || !window.BAAccount.friends) { drawBoard(box, game, d, b, opts); return b; }
      return window.BAAccount.friends().then(function (list) {   // friends only: you and the people you follow who follow you back
        var me = (window.BAAccount.username && window.BAAccount.username() || "").toLowerCase(), ok = {};
        list.concat([me]).forEach(function (x) { ok["@" + x] = 1; });
        var fb = Object.assign({}, b, { board: b.board.filter(function (r) { return ok[String(r.name || "").toLowerCase()]; }), friends: true });
        drawBoard(box, game, d, fb, opts); return b;
      });
    });
  }
  function drawBoard(el, game, d, b, opts) {
    var period = b.period || "day", long = period !== "day", sums = SUMS[game] && long;
    var cols = long ? (sums ? [["days", "Days"]] : (opts.cols || []).concat([["days", "Days"]])) : (opts.cols || []);
    var fmt = sums ? function (s) { return (+s).toFixed(1).replace(/\.0$/, ""); } : (opts.format || function (s) { return s.toFixed(1) + "%"; });
    var me = (store("bag:name") || "").toLowerCase();
    var when = { day: "Today", week: "This week", month: "Past 30 days", all: "All time" }[period];
    el.innerHTML = (b.board.length ? '<table class="gm-board"><thead><tr><th>#</th><th class="l">Name</th>' + cols.map(function (c) { return '<th class="n">' + esc(c[1]) + "</th>"; }).join("") +
      '<th class="n">' + esc(sums ? "Total" : (opts.scoreLabel || "Score")) + "</th>" + (opts.onView && !long ? "<th></th>" : "") + "</tr></thead><tbody>" +
      b.board.slice(0, opts.limit || 25).map(function (r, i) {
        return '<tr class="' + (String(r.name).toLowerCase() === me ? "me" : "") + '"><td>' + (i + 1) + '</td><td class="l">' + who(r.name) + "</td>" +
          cols.map(function (c) { var v = (r.extra || {})[c[0]]; return '<td class="n">' + esc(v == null ? "–" : (c[2] ? c[2](v) : v)) + "</td>"; }).join("") +
          '<td class="s n">' + esc(fmt(+r.score)) + "</td>" + (opts.onView ? '<td>' + (!long || r.bd || r.detail ? '<button type="button" class="gm-view" data-id="' + esc(r.id) + '">' + esc(opts.viewLabel || "View") + "</button>" : "") + "</td>" : "") + "</tr>";
      }).join("") + "</tbody></table>" : '<p class="gm-empty">No results ' + (period === "day" ? "yet today" : when.toLowerCase().replace("all time", "yet").replace("past 30 days", "in the past 30 days")) + ". Be the first.</p>") +
      '<p class="gm-board-note">' + (b.friends ? "Friends only (you and the people you follow who follow you back). " : "") + (b.shared ? when + (period === "day" ? ", " + esc(niceDay(d)) : "") + (sums ? ": every day's best score added up." : game === "fantasy-draft" ? ": every posted team." : period === "all" || long ? ": each player's best." : ".")
        : "Saved on this device. The shared leaderboard turns on once the site's server is connected.") + "</p>";
    if (opts.after) opts.after(el, b.board.slice(0, opts.limit || 25), d, long);
    // a week's, month's or all time's row opens that player's best day (the team he drafted, the plays he drew...)
    if (opts.onView) el.querySelectorAll(".gm-view").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-id"), row = b.board.filter(function (r) { return r.id === id; })[0];
        if (!row) return;
        if (row.detail) { opts.onView(Object.assign({}, row, { score: row.top != null && row.top >= 0 ? row.top : row.score })); return; }
        if (!long) { entry(game, d, id).then(function (e) { if (e) opts.onView(e); }); return; }
        if (!row.bd) return;
        if (row.eid) { entry(game, row.bd, row.eid).then(function (e) { if (e) opts.onView(e); }); return; }   // (82-0: that very team)
        dayIdOf(game, row.bd, row.name).then(function (did) { return entry(game, row.bd, did); }).then(function (e) { if (e) opts.onView(e); });
      });
    });
  }
  // a name on a leaderboard: an @username links to that person's profile
  function who(name) {
    name = String(name || "");
    if (/^@[a-z0-9._]{3,20}$/i.test(name)) return '<a class="gm-who" href="profile.html?u=' + encodeURIComponent(name.slice(1).toLowerCase()) + '">' + esc(name) + "</a>";
    return esc(name);
  }
  function askName() {
    var acct = window.BAAccount && window.BAAccount.handle && window.BAAccount.handle();
    if (acct) { store("bag:name", acct); return Promise.resolve(acct); }       // (signed in: your @username)
    var n = store("bag:name");
    if (n && String(n).charAt(0) === "@") n = null;                             // (signed out: never an @username)
    if (n) return Promise.resolve(n);
    return new Promise(function (resolve) {
      var shade = document.createElement("div");
      shade.className = "gm-shade";
      shade.innerHTML = '<form class="gm-namebox"><h3>Your name for the leaderboard</h3><input maxlength="24" required placeholder="Your name" autocomplete="nickname"><div class="gm-row"><button type="submit" class="gm-btn">Save</button></div>' +
        (window.BAAccount && window.BAAccount.configured ? '<p class="gm-namealt"><a href="account.html">Sign in</a> to play as your @username and keep your scores on your profile</p>' : "") + "</form>";
      document.body.appendChild(shade);
      var f = shade.querySelector("form"), inp = f.querySelector("input"); inp.focus();
      f.addEventListener("submit", function (e) { e.preventDefault(); var v = inp.value.trim().replace(/^@+/, "").slice(0, 24); if (!v) return; store("bag:name", v); shade.remove(); resolve(v); });
    });
  }

  window.BAG = { esc: esc, getJSON: getJSON, day: day, niceDay: niceDay, seeded: seeded, logo: logo, colors: COLORS, names: NAMES, store: store,
    players: players, teams: teams, face: face, nbaFace: nbaFace, preload: preload, contracts: contracts, analytics: analytics, lineups: lineups, scoreboard: scoreboard, ratings: ratings, salaries: salaries, ratingFor: ratingFor, fold: fold,
    submit: submit, board: board, entry: entry, renderBoard: renderBoard, drawBoard: drawBoard, askName: askName, shared: !!API };
})();
