/* The admin page (admin.html), for admin accounts only: who's on the site right now and where (live), today's visits,
   visits per day, the most-opened pages, phones vs computers, where visitors came from, accounts, and the games.
   The live part is Supabase Realtime presence (assets/account.js); the rest is admin_overview() in the database
   (supabase/schema.sql), which refuses anyone who isn't an admin. */
(function () {
  "use strict";
  var app = document.getElementById("admin-app");
  if (!app) return;
  var A = window.BAAccount;
  var GAMES = { "todays-play": "Daily Play", "fantasy-draft": "82-0 Fantasy Draft", "gm-challenge": "GM Daily Challenge", "guess-the-analytics": "Analytics Quiz", "guess-the-player": "Guess the Player" };
  var PAGES = { "/": "Home", "/games.html": "Games", "/todays-play.html": "Daily Play", "/fantasy-draft.html": "82-0 Fantasy Draft",
    "/gm-challenge.html": "GM Daily Challenge", "/guess-the-analytics.html": "Analytics Quiz", "/guess-the-player.html": "Guess the Player", "/nba-krillion.html": "NBA Krillion", "/portfolio.html": "Portfolio",
    "/consulting.html": "Consulting", "/overview.html": "Website Overview and Coding", "/author.html": "Author", "/account.html": "Account",
    "/app-game.html": "App: game", "/ba-app/": "App", "/app/": "App (old page)" };
  function pageName(p) { return PAGES[p] || (/^\/games\//.test(p) ? "Blacktop" : p); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(x) { return Number(x || 0).toLocaleString(); }
  function ago(t) { if (!t) return "never"; var s = (Date.now() - Date.parse(t)) / 1000; if (s < 90) return "just now"; if (s < 5400) return Math.round(s / 60) + " min ago"; if (s < 129600) return Math.round(s / 3600) + " h ago"; return Math.round(s / 86400) + " days ago"; }

  if (!A || !A.configured) { app.innerHTML = '<div class="acct-card"><h2>Accounts aren\'t switched on yet</h2></div>'; return; }
  app.innerHTML = '<div class="acct-card acct-load">Loading&hellip;</div>';
  var started = false;
  A.ready.then(function () {
    A.onChange(function (st) {
      if (!st.user) { app.innerHTML = '<div class="acct-card"><h2>Admins only</h2><p class="acct-sub"><a href="account.html">Sign in</a> with your admin account.</p></div>'; return; }
      if (!st.profile) return;
      if (!st.profile.is_admin) { app.innerHTML = '<div class="acct-card"><h2>Admins only</h2><p class="acct-sub">This account isn\'t an admin.</p></div>'; return; }
      if (!started) { started = true; build(); }
    });
  });

  function build() {
    app.innerHTML =
      '<div class="adm-grid">' +
        '<div class="acct-card adm-live"><h3><i class="adm-dot"></i>On the site right now</h3><div class="adm-big" id="adm-now">0</div><div id="adm-where"></div></div>' +
        '<div class="acct-card"><h3>Today</h3><div class="adm-kpis" id="adm-today"></div></div>' +
        '<div class="acct-card"><h3>Accounts</h3><div class="adm-kpis" id="adm-accts"></div></div>' +
      '</div>' +
      '<div class="acct-card"><h3>Visits per day <span class="acct-note">last 14 days, Eastern time</span></h3><div id="adm-daily" class="adm-chart"></div></div>' +
      '<div class="adm-grid two">' +
        '<div class="acct-card"><h3>Most opened pages <span class="acct-note">14 days</span></h3><div id="adm-pages"></div></div>' +
        '<div class="acct-card"><h3>Games <span class="acct-note">14 days, signed-in players</span></h3><div id="adm-games"></div></div>' +
        '<div class="acct-card"><h3>Devices</h3><div id="adm-dev"></div><h3 class="adm-gap">Came from</h3><div id="adm-ref"></div></div>' +
        '<div class="acct-card"><h3>Newest accounts</h3><div id="adm-new"></div></div>' +
      '</div>' +
      '<p class="acct-note adm-foot">Updates live; the numbers below the top row refresh every minute. Your own visits while signed in to this page aren\'t counted.</p>';
    live(); numbers(); setInterval(numbers, 60000);
  }

  // everyone on the site right now (each open tab shares where it is), grouped by page and part of the home page
  function live() {
    var ch = A.client.channel("site-presence", { config: { presence: { key: "admin-" + A.visitor() } } });
    var paint = function () {
      var st = ch.presenceState(), rows = [];
      Object.keys(st).forEach(function (k) { if (k.indexOf("admin-") === 0) return; var m = st[k][st[k].length - 1]; if (m && m.path) rows.push(m); });
      document.getElementById("adm-now").textContent = rows.length;
      var by = {};
      rows.forEach(function (r) { var k = pageName(r.path) + (r.section ? " · " + r.section : ""); (by[k] = by[k] || []).push(r); });
      var keys = Object.keys(by).sort(function (a, b) { return by[b].length - by[a].length; });
      document.getElementById("adm-where").innerHTML = keys.length ? '<table class="acct-table">' + keys.map(function (k) {
        var who = by[k].map(function (r) { return r.user; }).filter(Boolean);
        var dev = { phone: 0, tablet: 0, computer: 0 }; by[k].forEach(function (r) { dev[r.device] = (dev[r.device] || 0) + 1; });
        return "<tr><td>" + esc(k) + (who.length ? ' <span class="acct-note">' + esc(who.join(", ")) + "</span>" : "") + '</td><td class="num">' + by[k].length +
          ' <span class="acct-note">' + (dev.phone ? dev.phone + " phone " : "") + (dev.tablet ? dev.tablet + " tablet " : "") + (dev.computer ? dev.computer + " computer" : "") + "</span></td></tr>";
      }).join("") + "</table>" : '<p class="acct-sub">Nobody else is on the site right now.</p>';
    };
    ch.on("presence", { event: "sync" }, paint).on("presence", { event: "join" }, paint).on("presence", { event: "leave" }, paint).subscribe();
  }

  function bars(list, label, val, max) {
    max = max || Math.max.apply(null, list.map(val).concat([1]));
    return '<table class="acct-table adm-bars">' + list.map(function (x) {
      return "<tr><td>" + label(x) + '</td><td class="num">' + n(val(x)) + '</td><td class="bar"><i style="width:' + Math.max(2, Math.round(val(x) / max * 100)) + '%"></i></td></tr>';
    }).join("") + "</table>";
  }
  function numbers() {
    A.client.rpc("admin_overview", { days: 14 }).then(function (r) {
      if (r.error) { document.getElementById("adm-daily").innerHTML = '<p class="acct-msg bad">' + esc(r.error.message) + "</p>"; return; }
      var d = r.data || {};
      document.getElementById("adm-today").innerHTML = kpi(d.visitors_today, "visitors") + kpi(d.views_today, "page views");
      document.getElementById("adm-accts").innerHTML = kpi(d.accounts, "total") + kpi(d.new_accounts, "new this week") + kpi(d.active_7d, "active this week");
      // visits per day: the 14 days, empty days included
      var days = [], byDay = {}; (d.daily || []).forEach(function (x) { byDay[x.day] = x; });
      for (var i = 13; i >= 0; i--) { var k = new Date(Date.now() - i * 864e5).toLocaleDateString("en-CA", { timeZone: "America/New_York" }); days.push(byDay[k] || { day: k, views: 0, visitors: 0 }); }
      var mx = Math.max.apply(null, days.map(function (x) { return x.views; }).concat([1]));
      document.getElementById("adm-daily").innerHTML = days.map(function (x) {
        return '<div class="adm-col" title="' + esc(x.day) + ": " + n(x.views) + " views, " + n(x.visitors) + ' visitors"><b>' + n(x.visitors) + '</b><i style="height:' + Math.round(x.views / mx * 100) + '%"></i><i class="v" style="height:' + Math.round(x.visitors / mx * 100) + '%"></i><span>' + esc(x.day.slice(5).replace("-", "/")) + "</span></div>";
      }).join("") + '<p class="acct-note adm-legend"><i></i> page views <i class="v"></i> visitors (the number on top)</p>';
      document.getElementById("adm-pages").innerHTML = (d.pages || []).length ? bars(d.pages, function (x) { return esc(pageName(x.path)); }, function (x) { return x.views; }) : '<p class="acct-sub">No visits yet.</p>';
      document.getElementById("adm-games").innerHTML = (d.games || []).length ? '<table class="acct-table"><tr><th>Game</th><th class="num">Plays</th><th class="num">Players</th><th class="num">Best</th></tr>' + d.games.map(function (g) {
        return "<tr><td>" + esc(GAMES[g.game] || g.game) + '</td><td class="num">' + n(g.plays) + '</td><td class="num">' + n(g.players) + '</td><td class="num">' + n(g.best) + "</td></tr>";
      }).join("") + "</table>" : '<p class="acct-sub">No games played by signed-in players yet.</p>';
      var dev = d.devices || {}, devList = Object.keys(dev).map(function (k) { return { k: k, v: dev[k] }; }).sort(function (a, b) { return b.v - a.v; });
      document.getElementById("adm-dev").innerHTML = devList.length ? bars(devList, function (x) { return esc(x.k); }, function (x) { return x.v; }) : '<p class="acct-sub">No visits yet.</p>';
      document.getElementById("adm-ref").innerHTML = (d.referrers || []).length ? bars(d.referrers, function (x) { return esc(x.from); }, function (x) { return x.views; }) : '<p class="acct-sub">Nothing yet (direct visits aren\'t listed).</p>';
      document.getElementById("adm-new").innerHTML = (d.recent_accounts || []).length ? '<table class="acct-table"><tr><th>Name</th><th>Team</th><th>Joined</th><th>Last seen</th></tr>' + d.recent_accounts.map(function (a) {
        return "<tr><td>" + esc(a.username) + "</td><td>" + esc(a.team || "") + "</td><td>" + esc(ago(a.joined)) + "</td><td>" + esc(ago(a.last_seen)) + "</td></tr>";
      }).join("") + "</table>" : '<p class="acct-sub">No accounts yet.</p>';
    });
  }
  function kpi(v, label) { return '<div class="adm-kpi"><b>' + n(v) + "</b><span>" + esc(label) + "</span></div>"; }
})();
