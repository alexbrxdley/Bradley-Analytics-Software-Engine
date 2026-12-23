/* The Personal Dashboard's widgets (the app's name menu > Personal Dashboard). Each is a small or wide glass card,
   filled from the same live data as the rest of the app: today's games (assets/live-strip.js, through BALive), a game's
   full play-by-play (BALive.full), ESPN's public team, schedule and standings pages, the site's news and highlights
   files, and your account (points, bets). Live ones redraw as the games move.

   BAWidgets.catalog                     [{ id, name, desc, size: "s" | "w" }]
   BAWidgets.draw(box, ids, ctx)         draws the widgets into box; ctx = { L, S, B, esc, route, story, hap }
   BAWidgets.tick()                      redraws the live ones (the app calls it when the games change) */
(function () {
  "use strict";
  var ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
  // ESPN's abbreviations (the favourite teams are kept in these) vs the windows' (GSW, NYK...)
  var TO_ESPN = { GSW: "GS", NYK: "NY", SAS: "SA", NOP: "NO", UTA: "UTAH", WAS: "WSH", PHO: "PHX", BRK: "BKN", CHO: "CHA" };
  function ab(t) { t = String(t || "").toUpperCase(); return TO_ESPN[t] || t; }
  var cache = {};
  function getJSON(u, ttl) {
    var c = cache[u];
    if (c && Date.now() - c.t < (ttl || 300e3)) return c.p;
    var p = fetch(u, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    cache[u] = { t: Date.now(), p: p }; p.catch(function () { delete cache[u]; });
    return p;
  }
  var CAT = [
    ["live", "Live score", "Your team's game right now, with the win probability", "w"],
    ["next", "Next game", "A countdown to your team's next tip-off", "s"],
    ["wp", "Win probability", "A gauge for your team's live game", "s"],
    ["close", "Close games", "Every game within 5 in the 4th or overtime", "w"],
    ["slate", "Tonight's slate", "Every game on the day shown, at a glance", "w"],
    ["cooking", "Who's cooking", "The top scorers of the day's games so far", "w"],
    ["yours", "Your players", "Your players' lines in the day's games", "w"],
    ["chart", "Shot chart", "Your team's shots in its game", "s"],
    ["flow", "Momentum", "Your team's lead, minute by minute", "w"],
    ["form", "Last 10", "Your team's last ten results and streak", "s"],
    ["race", "Standings race", "Your team's seed, and the teams around it", "w"],
    ["hl", "Latest highlights", "The newest game highlights, one tap to watch", "w"],
    ["points", "Points & bets", "Your Bradley Analytics points and open bets", "s"],
    ["daily", "Daily games", "Guess the Player, Daily Play, the Analytics Quiz", "s"],
    ["ago", "A year ago today", "Your team's game on this date last season", "s"],
    ["injuries", "Injury report", "Your teams' injuries", "w"],
    ["wire", "Trade wire", "Trades and signings for your teams", "w"],
    ["today", "Your teams today", "Your teams' games on the day shown", "w"],
    ["hubs", "Team hubs", "Record, standing and next game for each team", "w"],
    ["leaders", "League leaders", "The season's leaders: the whole league, your teams or your players", "w"],
    ["races", "Award races", "MVP, Defensive Player, Rookie and Sixth Man of the Year, as the model has them", "w"]
  ];
  // (the Add widgets gallery, in groups)
  var GROUP = { live: "Live", wp: "Live", close: "Live", slate: "Live", cooking: "Live", flow: "Live", chart: "Live",
    next: "Your teams", form: "Your teams", race: "Your teams", today: "Your teams", hubs: "Your teams", injuries: "Your teams", wire: "Your teams", ago: "Your teams", yours: "Your teams",
    leaders: "League", races: "League", hl: "Watch", points: "You", daily: "You" };
  var catalog = CAT.map(function (c) { return { id: c[0], name: c[1], desc: c[2], size: c[3], group: GROUP[c[0]] || "More" }; });
  // each widget's own choices (which stat, whose players...), kept on the phone
  function wopt(id, k, d) { try { var o = JSON.parse(localStorage.getItem("baapp:wopt") || "{}"); return o[id] && o[id][k] != null ? o[id][k] : d; } catch (er) { return d; } }
  function setOpt(id, k, v) { try { var o = JSON.parse(localStorage.getItem("baapp:wopt") || "{}"); (o[id] = o[id] || {})[k] = v; localStorage.setItem("baapp:wopt", JSON.stringify(o)); } catch (er) {} }
  function chips(id, k, list, cur) {
    return '<div class="wg-chips">' + list.map(function (x) { return '<button type="button" data-wopt="' + id + "|" + k + "|" + x[0] + '" class="' + (String(cur) === String(x[0]) ? "on" : "") + '">' + e(x[1]) + "</button>"; }).join("") + "</div>";
  }
  function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, ""); }
  var byId = {}; catalog.forEach(function (c) { byId[c.id] = c; });
  var LIVE = { live: 1, wp: 1, close: 1, slate: 1, cooking: 1, yours: 1, chart: 1, flow: 1, today: 1 };
  var X = null, boxes = {};

  function e(s) { return X.esc(s); }
  function mine(g) { var t = X.S.teams; return g && (t.indexOf(ab(g.home.tri)) >= 0 || t.indexOf(ab(g.away.tri)) >= 0); }
  function games() { return X.L ? X.L.games() : []; }
  function started(g) { return g.live || g.final; }
  function myGame() { var gs = games().filter(mine); return gs.filter(function (g) { return g.live; })[0] || gs.filter(started)[0] || gs[0] || null; }
  function mySide(g) {                                     // (both teams yours: the one you picked first)
    var h = ab(g.home.tri), a = ab(g.away.tri), t = X.S.teams.filter(function (x) { return x === h || x === a; })[0];
    return t === h ? "home" : "away";
  }
  function noTeams() { return '<p class="wg-note">Pick your teams in <b>Edit</b>.</p>'; }
  function st(g) { return g.live ? (g.tick || g.status) : g.final ? (g.status || "Final") : time(g.when); }
  function time(w) { try { return new Date(w).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (er) { return ""; } }
  function logo(t) { return t && t.logo ? t.logo : X.B.logo(ab(t && t.tri)); }
  function row(g) {
    var a = g.away, h = g.home, s = started(g), aw = a.score > h.score;
    return '<button type="button" class="wg-g" data-game="' + e(g.id) + '"><img alt="" src="' + e(logo(a)) + '"><b>' + e(a.tri) + "</b>" + (s ? '<span class="' + (g.final && !aw ? "l" : "") + '">' + e(a.score) + "</span>" : "") +
      '<i>' + (s ? "&ndash;" : "at") + "</i>" + (s ? '<span class="' + (g.final && aw ? "l" : "") + '">' + e(h.score) + "</span>" : "") + "<b>" + e(h.tri) + '</b><img alt="" src="' + e(logo(h)) + '">' +
      '<small class="' + (g.live ? "live" : "") + '">' + e(st(g)) + "</small></button>";
  }
  function teamPage(t) { return getJSON(ESPN + "teams/" + ab(t).toLowerCase()); }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim(); }
  function pct(v) { return v == null ? null : v <= 1 ? v * 100 : v; }      // (ESPN gives the home team's chance as 0-1)
  function full(g) { return X.L && X.L.full ? X.L.full(g.id).catch(function () { return null; }) : Promise.resolve(null); }

  // ------------------------------------------------------------ each widget
  var F = {
    live: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var g = myGame();
      if (!g || !started(g)) {
        var t = X.S.teams[0];
        b.innerHTML = '<p class="wg-note">No game on for your teams right now.</p>';
        return teamPage(t).then(function (d) { var n = ((d.team || {}).nextEvent || [])[0]; if (n) b.innerHTML = '<p class="wg-note">Next: <b>' + e(n.shortName) + "</b> &middot; " + e(new Date(n.date).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })) + "</p>"; }).catch(function () {});
      }
      var side = mySide(g), hp = pct(g.espnHome), wp = hp == null ? null : side === "home" ? hp : 100 - hp;
      b.innerHTML = '<button type="button" class="wg-live" data-game="' + e(g.id) + '">' +
        '<span class="t"><img alt="" src="' + e(logo(g.away)) + '"><b>' + e(g.away.tri) + "</b></span><span class=\"sc\">" + e(g.away.score) + "<i>&ndash;</i>" + e(g.home.score) + '</span><span class="t"><img alt="" src="' + e(logo(g.home)) + '"><b>' + e(g.home.tri) + "</b></span></button>" +
        '<p class="wg-st' + (g.live ? " live" : "") + '">' + e(st(g)) + "</p>" +
        (wp != null ? '<div class="wg-wp"><i style="width:' + Math.round(wp) + "%;background:" + e(g[side].color || "#D4AF37") + '"></i></div><p class="wg-note">' + e(g[side].tri) + " win probability " + Math.round(wp) + "%</p>" : "");
    },
    next: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var t = X.S.teams[0];
      return teamPage(t).then(function (d) {
        var n = ((d.team || {}).nextEvent || [])[0];
        if (!n) { b.innerHTML = '<p class="wg-note">No game scheduled.</p>'; return; }
        var at = new Date(n.date).getTime(), ms = at - Date.now();
        var c = (n.competitions || [])[0] || {}, opp = (c.competitors || []).filter(function (x) { return ab(x.team && x.team.abbreviation) !== t; })[0];
        var left = ms <= 0 ? "Now" : (ms > 864e5 ? Math.floor(ms / 864e5) + "d " : "") + Math.floor(ms % 864e5 / 36e5) + "h " + Math.floor(ms % 36e5 / 6e4) + "m";
        b.innerHTML = '<div class="wg-next">' + (opp ? '<img alt="" src="' + e(X.B.logo(ab(opp.team.abbreviation))) + '">' : "") + "<b>" + e(left) + "</b><small>" + e(n.shortName) + "</small><small>" +
          e(new Date(n.date).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + "</small></div>";
      }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach the schedule.</p>'; });
    },
    wp: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var g = myGame();
      if (!g || !g.live) { b.innerHTML = '<p class="wg-note">Shows during your team&rsquo;s games.</p>'; return; }
      var side = mySide(g), hp = pct(g.espnHome);
      var draw = function (p) {
        var a = Math.PI * (1 - p / 100), x = 50 + 40 * Math.cos(a), y = 52 - 40 * Math.sin(a);
        b.innerHTML = '<svg class="wg-gauge" viewBox="0 0 100 60"><path d="M10 52a40 40 0 0 1 80 0" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="8" stroke-linecap="round"/>' +
          '<path d="M10 52A40 40 0 0 1 ' + x.toFixed(1) + " " + y.toFixed(1) + '" fill="none" stroke="' + e(g[side].color || "#D4AF37") + '" stroke-width="8" stroke-linecap="round"/>' +
          '<text x="50" y="48" text-anchor="middle" font-size="16" font-weight="800" fill="#fff">' + Math.round(p) + '%</text></svg><p class="wg-note">' + e(g[side].tri) + " to win</p>";
      };
      if (hp != null) return draw(side === "home" ? hp : 100 - hp);
      return full(g).then(function (f) { var w = f && f.wp && f.wp[f.wp.length - 1]; if (w) draw(side === "home" ? pct(w[1]) : 100 - pct(w[1])); else b.innerHTML = '<p class="wg-note">No win probability yet.</p>'; });
    },
    close: function (b) {
      var gs = games().filter(function (g) { return g.live && g.period >= 4 && Math.abs(g.home.score - g.away.score) <= 5; });
      b.innerHTML = gs.length ? gs.map(row).join("") : '<p class="wg-note">No close games right now.</p>';
    },
    slate: function (b) { var gs = games(); b.innerHTML = gs.length ? gs.map(row).join("") : '<p class="wg-note">No games on the day shown.</p>'; },
    cooking: function (b) {
      var gs = games().filter(started);
      if (!gs.length) { b.innerHTML = '<p class="wg-note">Once the games start.</p>'; return; }
      return Promise.all(gs.map(full)).then(function (fs) {
        var ps = [];
        fs.forEach(function (f) { if (!f) return; (f.players || []).forEach(function (p) { ps.push({ p: p, g: f, t: f[p.team] }); }); });
        ps.sort(function (x, y) { return y.p.pts - x.p.pts; });
        b.innerHTML = ps.slice(0, 5).map(function (x, i) {
          return '<div class="wg-pl"><span class="n">' + (i + 1) + '</span><img alt="" src="' + e(x.p.img || logo(x.t)) + '"' + (x.p.img ? "" : ' class="lg"') + '><div><b>' + e(x.p.short || x.p.name) + "</b><small>" + e(x.t ? x.t.tri : "") + (x.g.live ? " &middot; live" : "") + "</small></div><span class=\"v\">" + x.p.pts + "<small>PTS</small></span>" +
            '<span class="ln">' + x.p.reb + " REB &middot; " + x.p.ast + " AST</span></div>";
        }).join("") || '<p class="wg-note">No box scores yet.</p>';
      });
    },
    yours: function (b) {
      var want = (X.S.players || []);
      if (!want.length) { b.innerHTML = '<p class="wg-note">Add your players in <b>Edit</b>.</p>'; return; }
      var gs = games().filter(started);
      return Promise.all(gs.map(full)).then(function (fs) {
        var out = want.map(function (w) {
          var n = norm(w.name), hit = null;
          fs.forEach(function (f) { (f && f.players || []).forEach(function (p) { if (!hit && norm(p.name) === n) hit = { p: p, f: f }; }); });
          if (!hit) return '<div class="wg-pl off"><div><b>' + e(w.name) + '</b><small>Not playing on the day shown</small></div></div>';
          var p = hit.p;
          return '<div class="wg-pl"><img alt="" src="' + e(p.img) + '"><div><b>' + e(p.name) + "</b><small>" + e(hit.f[p.team].tri) + " &middot; " + e(p.min) + " MIN" + (hit.f.live ? " &middot; live" : "") + '</small></div><span class="v">' + p.pts + "<small>PTS</small></span>" +
            '<span class="ln">' + p.reb + " REB &middot; " + p.ast + " AST &middot; " + p.fgm + "-" + p.fga + " FG</span></div>";
        });
        b.innerHTML = out.join("");
      });
    },
    chart: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var g = myGame();
      if (!g || !started(g)) { b.innerHTML = '<p class="wg-note">Shows once your team plays.</p>'; return; }
      return full(g).then(function (f) {
        if (!f) return;
        var side = mySide(g) === "home" ? 0 : 1, shots = (f.shots || []).filter(function (s) { return s[2] === side; });
        var k = 0.2, cx = 50, by = 82.5;                                     // (100 wide = 50 ft; the basket 5.25 ft off the baseline)
        var dots = shots.map(function (s) { var x = cx + s[3] * k, y = by - s[4] * k; return s[5] ? '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="1.9" fill="#F5D370"/>' : '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="1.6" fill="none" stroke="rgba(220,220,225,.6)" stroke-width=".6"/>'; }).join("");
        var made = shots.filter(function (s) { return s[5]; }).length;
        b.innerHTML = '<svg class="wg-court" viewBox="0 0 100 94"><g fill="none" stroke="rgba(245,211,112,.45)" stroke-width=".7"><rect x="1" y="1" width="98" height="92" rx="3"/><rect x="34" y="55" width="32" height="38"/>' +
          '<path d="M6 93V64.6A47.5 47.5 0 0 1 94 64.6V93"/><circle cx="50" cy="82.5" r="1.5"/></g>' + dots + '</svg><p class="wg-note">' + e(g[mySide(g)].tri) + " " + made + "/" + shots.length + " FG</p>";
      });
    },
    flow: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var g = myGame();
      if (!g || !started(g)) { b.innerHTML = '<p class="wg-note">Shows once your team plays.</p>'; return; }
      return full(g).then(function (f) {
        var fl = (f && f.flow) || []; if (fl.length < 2) { b.innerHTML = '<p class="wg-note">Not enough plays yet.</p>'; return; }
        var sg = mySide(g) === "home" ? 1 : -1, end = Math.max(2880, fl[fl.length - 1][0]), mx = 5;
        fl.forEach(function (p) { mx = Math.max(mx, Math.abs(p[1] - p[2])); });
        var pts = fl.map(function (p) { return (p[0] / end * 200).toFixed(1) + "," + (30 - sg * (p[1] - p[2]) / mx * 26).toFixed(1); }).join(" ");
        var col = g[mySide(g)].color || "#D4AF37", last = fl[fl.length - 1], lead = sg * (last[1] - last[2]);
        b.innerHTML = '<svg class="wg-flow" viewBox="0 0 200 60" preserveAspectRatio="none"><path d="M0 30H200" stroke="rgba(255,255,255,.18)" stroke-width=".6"/>' +
          [720, 1440, 2160].map(function (q) { var x = q / end * 200; return '<path d="M' + x.toFixed(1) + ' 2V58" stroke="rgba(255,255,255,.07)" stroke-width=".6"/>'; }).join("") +
          '<polyline points="' + pts + '" fill="none" stroke="' + e(col) + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg><p class="wg-note">' +
          e(g[mySide(g)].tri) + (lead > 0 ? " up " + lead : lead < 0 ? " down " + (-lead) : " tied") + " &middot; " + e(st(g)) + "</p>";
      });
    },
    form: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var t = X.S.teams[0];
      return getJSON(ESPN + "teams/" + t.toLowerCase() + "/schedule").then(function (d) {
        var res = [];
        (d.events || []).forEach(function (ev) {
          var c = (ev.competitions || [])[0] || {}; if (!((c.status || {}).type || {}).completed) return;
          var us = (c.competitors || []).filter(function (x) { return ab(x.team && x.team.abbreviation) === t; })[0];
          if (us) res.push(us.winner ? "W" : "L");
        });
        var last = res.slice(-10), s = 0, k = last[last.length - 1];
        for (var i = last.length - 1; i >= 0 && last[i] === k; i--) s++;
        b.innerHTML = '<div class="wg-form">' + last.map(function (r) { return '<i class="' + r + '">' + r + "</i>"; }).join("") + '</div><p class="wg-note">' +
          (k ? e(t) + " &middot; " + last.filter(function (r) { return r === "W"; }).length + "-" + last.filter(function (r) { return r === "L"; }).length + " in the last " + last.length + " &middot; " + k + s : "No games yet") + "</p>";
      }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach the schedule.</p>'; });
    },
    race: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var t = X.S.teams[0];
      return getJSON("https://site.api.espn.com/apis/v2/sports/basketball/nba/standings").then(function (d) {
        var conf = null, rows = [];
        (d.children || []).forEach(function (c) {
          var es = ((c.standings || {}).entries || []).map(function (en) {
            var v = {}; (en.stats || []).forEach(function (x) { v[x.name] = x.displayValue != null ? x.displayValue : x.value; });
            return { t: ab(en.team.abbreviation), w: v.wins, l: v.losses, seed: +v.playoffSeed || 99, gb: v.gamesBehind };
          }).sort(function (x, y) { return x.seed - y.seed; });
          if (es.some(function (x) { return x.t === t; })) { conf = c.abbreviation || c.name; rows = es; }
        });
        var i = rows.map(function (x) { return x.t; }).indexOf(t); if (i < 0) throw new Error("not found");
        var from = Math.max(0, Math.min(rows.length - 5, i - 2));
        b.innerHTML = '<p class="wg-note">' + e(conf || "") + "</p>" + rows.slice(from, from + 5).map(function (x) {
          return '<div class="wg-sr' + (x.t === t ? " me" : "") + '"><span>' + x.seed + '</span><img alt="" src="' + e(X.B.logo(x.t)) + '"><b>' + e(x.t) + "</b><small>" + e(x.w + "-" + x.l) + "</small><small>" + e(x.gb) + " GB</small></div>";
        }).join("");
      }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach the standings.</p>'; });
    },
    hl: function (b) {
      return getJSON("data/highlights.json?t=" + Math.floor(Date.now() / 300000), 300e3).then(function (d) {
        var gs = (d && d.games) || {}, list = Object.keys(gs).map(function (k) { return { id: k, v: gs[k] }; }).filter(function (x) { return x.v && x.v.id; })
          .sort(function (x, y) { return String(y.v.published || "") > String(x.v.published || "") ? 1 : -1; }).slice(0, 6);
        b.innerHTML = list.length ? '<div class="wg-hl">' + list.map(function (x) {
          var t = x.v.teams || [];
          return '<button type="button" data-hl="' + e(x.id) + '"><img alt="" loading="lazy" src="https://i.ytimg.com/vi/' + encodeURIComponent(x.v.id) + '/mqdefault.jpg"><span>' + e((t[0] || "") + " @ " + (t[1] || "")) + "</span></button>";
        }).join("") + "</div>" : '<p class="wg-note">No highlights yet.</p>';
      });
    },
    points: function (b) {
      var A = window.BAAccount;
      if (!A || !A.user || !A.user()) { b.innerHTML = '<p class="wg-note"><b>Sign in</b> on the Account tab to earn points.</p>'; return; }
      return Promise.all([A.points ? A.points().catch(function () { return null; }) : null,
        A.ready.then(function (c) { return c.from("bets").select("id").eq("status", "open"); }).catch(function () { return null; })]).then(function (r) {
        var tot = r[0] && r[0].total, open = r[1] && r[1].data ? r[1].data.length : 0;
        b.innerHTML = '<div class="wg-pts"><b>' + (tot != null ? Number(tot).toLocaleString() : "&hellip;") + '</b><small>points</small></div><button type="button" class="wg-link" data-games="/betting-props.html">' +
          (open ? open + " open bet" + (open === 1 ? "" : "s") : "Betting Props") + " &rsaquo;</button>";
      });
    },
    daily: function (b) {
      b.innerHTML = [["Guess the Player", "/guess-the-player.html"], ["Daily Play", "/todays-play.html"], ["Analytics Quiz", "/guess-the-analytics.html"], ["82-0 Draft", "/fantasy-draft.html"]]
        .map(function (x) { return '<button type="button" class="wg-link" data-games="' + x[1] + '">' + x[0] + " &rsaquo;</button>"; }).join("");
    },
    ago: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var t = X.S.teams[0], d = new Date(); d.setFullYear(d.getFullYear() - 1);
      var day = d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }).replace(/-/g, "");
      return getJSON(ESPN + "scoreboard?dates=" + day, 864e5).then(function (sb) {
        var hit = null;
        (sb.events || []).forEach(function (ev) { var c = (ev.competitions || [])[0] || {}; if ((c.competitors || []).some(function (x) { return ab(x.team.abbreviation) === t; })) hit = c; });
        if (!hit) { b.innerHTML = '<p class="wg-note">' + e(t) + " didn&rsquo;t play on this day last year.</p>"; return; }
        var cs = hit.competitors, us = cs.filter(function (x) { return ab(x.team.abbreviation) === t; })[0], them = cs.filter(function (x) { return x !== us; })[0];
        b.innerHTML = '<div class="wg-next"><img alt="" src="' + e(X.B.logo(ab(them.team.abbreviation))) + '"><b class="' + (us.winner ? "w" : "l") + '">' + (us.winner ? "W " : "L ") + e(us.score + "-" + them.score) +
          "</b><small>" + (us.homeAway === "home" ? "vs " : "at ") + e(them.team.abbreviation) + "</small><small>" + e(d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })) + "</small></div>";
      }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach last year&rsquo;s games.</p>'; });
    },
    injuries: function (b) { return news(b, "injuries"); },
    wire: function (b) { return news(b, "transactions"); },
    today: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      var gs = games().filter(mine);
      b.innerHTML = gs.length ? gs.map(row).join("") : '<p class="wg-note">None of your teams play on the day shown.</p>';
    },
    hubs: function (b) {
      if (!X.S.teams.length) return b.innerHTML = noTeams();
      b.innerHTML = '<div class="wg-hubs">' + X.S.teams.map(function (t) { return '<button class="wg-hub" type="button" data-team="' + e(t) + '" style="--tc:' + e(X.B.colors[t] || "#D4AF37") + '"><img alt="" src="' + e(X.B.logo(t)) + '"><b>' + e(X.B.names[t] || t) + '</b><small data-hub="' + e(t) + '">&hellip;</small></button>'; }).join("") + "</div>";
      X.S.teams.forEach(function (t) {
        teamPage(t).then(function (d) {
          var tm = d.team || {}, rec = ((tm.record || {}).items || [])[0] || {}, nx = (tm.nextEvent || [])[0] || {}, s = b.querySelector('[data-hub="' + t + '"]');
          if (s) s.textContent = [rec.summary, tm.standingSummary, nx.shortName && "Next: " + nx.shortName].filter(Boolean).join(" · ") || "Team page";
        }).catch(function () {});
      });
    }
  };
  var LSTATS = [["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["fgp", "FG%"]];
  F.leaders = function (b) {
    var R = window.BARaces; if (!R || !R.players) { b.innerHTML = '<p class="wg-note">Loading&hellip;</p>'; return; }
    var stat = wopt("leaders", "stat", "pts"), who = wopt("leaders", "who", "league");
    return R.players().then(function (rows) {
      var maxGp = rows.reduce(function (m, r) { return Math.max(m, r.gp || 0); }, 0);
      var list = rows.filter(function (r) { return r.gp && r.min && r[stat] != null && (who !== "league" || r.gp >= 0.5 * maxGp); });
      if (who === "teams") list = list.filter(function (r) { return X.S.teams.indexOf(ab(r.team)) >= 0; });
      if (who === "players") { var mineP = {}; (X.S.players || []).forEach(function (p) { mineP[fold(p.name)] = 1; }); list = list.filter(function (r) { return mineP[fold(r.name)]; }); }
      list.sort(function (a, c) { return c[stat] - a[stat]; });
      list = list.slice(0, 6);
      var top = list.length ? list[0][stat] : 1;
      b.innerHTML = chips("leaders", "who", [["league", "League"], ["teams", "Your teams"], ["players", "Your players"]], who) + chips("leaders", "stat", LSTATS, stat) +
        (list.length ? list.map(function (r, i) {
          return '<div class="wg-lb"><span class="n">' + (i + 1) + '</span><img alt="" src="' + e(r.head || X.B.logo(ab(r.team))) + '"' + (r.head ? "" : ' class="lg"') + '><div><b>' + e(r.short || r.name) + "</b><small>" + e(ab(r.team)) + " &middot; " + r.gp + ' GP</small><i style="width:' + Math.round(100 * r[stat] / (top || 1)) + '%"></i></div><span class="v">' + (+r[stat]).toFixed(1) + "</span></div>";
        }).join("") : '<p class="wg-note">' + (who === "players" ? "Add your players in <b>Edit</b>." : who === "teams" ? "Pick your teams in <b>Edit</b>." : "No numbers yet.") + "</p>");
    }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach the season&rsquo;s numbers.</p>'; });
  };
  F.races = function (b) {
    var R = window.BARaces; if (!R || !R.load) { b.innerHTML = '<p class="wg-note">Loading&hellip;</p>'; return; }
    var cur = wopt("races", "race", "mvp");
    return R.load().then(function (races) {
      var have = R.RACES.filter(function (x) { return races[x[0]] && races[x[0]].length; });
      if (!races[cur] || !races[cur].length) cur = have.length ? have[0][0] : "mvp";
      var list = (races[cur] || []).slice(0, 5), top = list.length ? list[0].share : 1;
      b.innerHTML = chips("races", "race", have.map(function (x) { return [x[0], x[1]]; }), cur) +
        (list.length ? list.map(function (x, i) {
          var r = x.r;
          return '<div class="wg-lb"><span class="n">' + (i + 1) + '</span><img alt="" src="' + e(r.head || X.B.logo(ab(r.team))) + '"' + (r.head ? "" : ' class="lg"') + '><div><b>' + e(r.short || r.name) + "</b><small>" + e(x.line) + '</small><i style="width:' + Math.round(100 * x.share / (top || 1)) + '%"></i></div><span class="v">' + x.share.toFixed(x.share < 10 ? 1 : 0) + "%</span></div>";
        }).join("") + '<p class="wg-note">The Bradley Analytics model&rsquo;s share of each race, from this season&rsquo;s numbers. Not betting odds.</p>' : '<p class="wg-note">Not enough games yet.</p>');
    }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t reach the season&rsquo;s numbers.</p>'; });
  };
  function news(b, key) {
    return getJSON("data/news.json", 600e3).then(function (d) {
      var mineT = X.S.teams, list = (d[key] || []).filter(function (x) { return !mineT.length || mineT.indexOf(ab(x.team)) >= 0; }).slice(0, 8);
      b.innerHTML = list.length ? list.map(function (x) {
        return '<div class="wg-news"><img alt=""' + (x.img && key === "injuries" ? ' class="face"' : "") + ' src="' + e(x.img || X.B.logo(ab(x.team))) + '"><div><b>' + e(key === "injuries" ? x.name + " · " + x.status : x.name || x.team) + "</b><small>" + e(key === "injuries" ? x.note || "" : x.desc || "") + "</small></div></div>";
      }).join("") : '<p class="wg-note">' + (key === "injuries" ? "No injuries listed for your teams." : "No moves for your teams lately.") + "</p>";
    }).catch(function () { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t load the news.</p>'; });
  }

  // ------------------------------------------------------------ drawing
  function draw(box, ids, ctx) {
    X = ctx; boxes = {};
    box.innerHTML = '<div class="wg-grid">' + ids.filter(function (id) { return byId[id]; }).map(function (id) {
      var c = byId[id], size = (ctx.S.wsize && ctx.S.wsize[id]) || c.size;
      return '<section class="wg glass ' + (size === "s" ? "s" : "w") + '" data-wid="' + id + '"><h3>' + e(c.name) + '</h3><div class="wb"><p class="wg-note">Loading&hellip;</p></div></section>';
    }).join("") + "</div>";
    ids.forEach(function (id) { var b = box.querySelector('[data-wid="' + id + '"] .wb'); if (b && F[id]) { boxes[id] = b; try { F[id](b); } catch (er) { b.innerHTML = '<p class="wg-note">Couldn&rsquo;t show this one.</p>'; } } });
    if (!box._wired) {
      box._wired = true;
      box.addEventListener("click", function (ev) {
        var o = ev.target.closest("[data-wopt]");
        if (o) { var bits = o.getAttribute("data-wopt").split("|"); setOpt(bits[0], bits[1], bits[2]); X.hap(); if (boxes[bits[0]] && F[bits[0]]) F[bits[0]](boxes[bits[0]]); return; }
        var g = ev.target.closest("[data-game]"); if (g) { X.hap(); X.game(g.getAttribute("data-game")); return; }
        var h = ev.target.closest("[data-hl]"); if (h) { X.hap(); X.story(h.getAttribute("data-hl")); return; }
        var gm = ev.target.closest("[data-games]"); if (gm) { X.hap(); X.route("games", gm.getAttribute("data-games")); return; }
        var t = ev.target.closest("[data-team]"); if (t) { X.hap(); X.route("db", "/teams/" + String(X.B.names[t.getAttribute("data-team")] || "").toLowerCase().replace(/[^a-z0-9]+/g, "-")); }
      });
    }
  }
  var tickT = 0;
  function tick() {
    if (!X || Date.now() - tickT < 4000) return;
    tickT = Date.now();
    Object.keys(boxes).forEach(function (id) { if (LIVE[id] && document.body.contains(boxes[id])) try { F[id](boxes[id]); } catch (er) {} });
  }
  window.BAWidgets = { catalog: catalog, draw: draw, tick: tick, ab: ab };
})();
