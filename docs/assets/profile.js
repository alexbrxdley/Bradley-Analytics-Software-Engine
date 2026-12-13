/* A public profile (profile.html?u=alexbrxdley): the picture, @username, name, bio and favorite team, the public teams,
   and every game's stats: plays, best (and the day), average, the last 30 results as a line, the play streak, and the
   latest posted scores. Anyone can open a profile; the database's profile_page() shares only public things. */
(function () {
  "use strict";
  var app = document.getElementById("profile-app");
  if (!app) return;
  var A = window.BAAccount;
  var GAMES = [["todays-play", "Daily Play", "todays-play.html"], ["fantasy-draft", "82-0 Fantasy Draft", "fantasy-draft.html"],
    ["gm-challenge", "GM Daily Challenge", "gm-challenge.html"], ["guess-the-analytics", "Guess the Analytics", "guess-the-analytics.html"]];
  function gname(g) { for (var i = 0; i < GAMES.length; i++) if (GAMES[i][0] === g) return GAMES[i][1]; return g; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function n(x) { var v = Number(x); return isFinite(v) ? (Math.round(v * 10) / 10).toLocaleString() : "–"; }
  function nice(d) { try { return new Date(d + (String(d).length === 10 ? "T12:00:00Z" : "")).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }); } catch (e) { return d; } }
  var u = (new URLSearchParams(location.search).get("u") || "").replace(/^@/, "").toLowerCase();

  if (!A || !A.configured) { app.innerHTML = '<div class="acct-card"><h2>Profiles are coming soon</h2></div>'; return; }
  if (!u) { app.innerHTML = '<div class="acct-card"><h2>No profile picked</h2><p class="acct-sub">Click a @username on a leaderboard to open someone\'s profile.</p></div>'; return; }
  app.innerHTML = '<div class="acct-card acct-load">Loading @' + esc(u) + "&hellip;</div>";
  A.ready.then(function (c) { return c.rpc("profile_page", { u: u }); }).then(function (r) {
    if (r.error) throw r.error;
    if (!r.data) { app.innerHTML = '<div class="acct-card"><h2>@' + esc(u) + ' doesn\'t exist</h2><p class="acct-sub">No account has this username (it may have changed).</p></div>'; return; }
    draw(r.data);
  }).catch(function () { app.innerHTML = '<div class="acct-card"><h2>Couldn\'t load this profile</h2><p class="acct-sub">Check your connection and reload the page.</p></div>'; });

  // a small line of a game's last results (oldest to newest), its best marked
  function spark(vals) {
    if (vals.length < 2) return "";
    var W = 220, H = 48, mx = Math.max.apply(null, vals), mn = Math.min.apply(null, vals), rg = mx - mn || 1;
    var pts = vals.map(function (v, i) { return [i / (vals.length - 1) * (W - 8) + 4, H - 6 - (v - mn) / rg * (H - 12)]; });
    var bi = vals.indexOf(mx);
    return '<svg class="pf2-spark" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path d="M' + pts.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" L") + ' L' + (W - 4) + " " + H + " L4 " + H + ' Z" class="a"/>' +
      '<path d="M' + pts.map(function (p) { return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" L") + '" class="l"/>' +
      '<circle cx="' + pts[bi][0].toFixed(1) + '" cy="' + pts[bi][1].toFixed(1) + '" r="3.5" class="b"/></svg>';
  }

  function draw(d) {
    var mine = A.username && A.username() === d.username;
    var recent = d.recent || [], byGame = {};
    recent.slice().reverse().forEach(function (r) { (byGame[r.game] = byGame[r.game] || []).push(Number(r.score)); });
    var played = (d.games || []).reduce(function (s, g) { return s + Number(g.plays || 0); }, 0);
    var tm = d.favorite_team;
    document.title = "@" + d.username + " - Bradley Analytics";
    app.innerHTML =
      '<div class="acct-card pf2-head"' + (tm ? ' style="--tc:' + esc(teamColor(tm)) + '"' : "") + ">" +
        (tm ? '<img class="pf2-teambg" alt="" src="' + esc(A.teamLogo(tm)) + '">' : "") +
        '<div class="pf2-av">' + (d.avatar_url ? '<img alt="" src="' + esc(d.avatar_url) + '" referrerpolicy="no-referrer">' : "<span>" + esc(d.username.charAt(0).toUpperCase()) + "</span>") + "</div>" +
        '<div class="pf2-who"><h1>@' + esc(d.username) + "</h1>" +
          (d.display_name ? '<p class="pf2-name">' + esc(d.display_name) + "</p>" : "") +
          (d.bio ? '<p class="pf2-bio">' + esc(d.bio) + "</p>" : "") +
          '<p class="pf2-meta">' + (tm ? '<span class="pf2-fav"><img alt="" src="' + esc(A.teamLogo(tm)) + '">' + esc(A.teams[tm] || tm) + "</span>" : "") +
            "<span>Joined " + esc(nice(String(d.joined).slice(0, 10))) + "</span></p>" +
          ((d.teams || []).length ? '<p class="pf2-teams">' + d.teams.map(function (t) {
            return '<span class="pf2-chip">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : "") + esc(t.name) + ' <i>' + esc(t.role === "coach" ? "Coach" : "Player") + "</i></span>";
          }).join("") + "</p>" : "") +
        "</div>" +
        '<div class="pf2-acts">' + (mine ? '<a class="acct-btn acct-ghost" href="account.html">Edit profile</a>' : "") +
          '<button type="button" class="acct-btn acct-ghost pf2-share">Share</button></div>' +
      "</div>" +
      '<div class="pf2-kpis">' +
        kpi(played, "games played") + kpi(d.days_played, "days played") + kpi(d.streak, "day streak" + (d.streak >= 3 ? " 🔥" : "")) + kpi((d.games || []).length, "of 4 games tried") +
      "</div>" +
      '<div class="pf2-games">' + GAMES.map(function (G) {
        var g = (d.games || []).filter(function (x) { return x.game === G[0]; })[0];
        if (!g) return '<div class="acct-card pf2-game off"><h3>' + esc(G[1]) + '</h3><p class="acct-sub">Not played yet.' + (mine ? ' <a href="' + G[2] + '">Play now</a>' : "") + "</p></div>";
        return '<div class="acct-card pf2-game"><h3>' + esc(G[1]) + ' <a class="acct-mini" href="' + G[2] + '">Play</a></h3>' +
          '<div class="pf2-row"><div><b>' + n(g.best) + "</b><span>best · " + esc(nice(g.best_day)) + "</span></div>" +
          "<div><b>" + n(g.avg) + "</b><span>average</span></div><div><b>" + n(g.plays) + "</b><span>played</span></div></div>" +
          spark((byGame[G[0]] || []).slice(-30)) + '<p class="acct-note">Last played ' + esc(nice(g.last)) + "</p></div>";
      }).join("") + "</div>" +
      '<div class="acct-card"><h3>Posted scores</h3>' + (recent.length ? '<table class="acct-table"><thead><tr><th>Day</th><th>Game</th><th class="num">Score</th></tr></thead><tbody>' +
        recent.slice(0, 30).map(function (r) {
          var ex = r.extra || {}, note = ex.record || ex.right || ex.grade || "";
          return "<tr><td>" + esc(nice(r.day)) + "</td><td>" + esc(gname(r.game)) + '</td><td class="num">' + n(r.score) + (note ? ' <span class="acct-note">' + esc(note) + "</span>" : "") + "</td></tr>";
        }).join("") + "</tbody></table>" : '<p class="acct-sub">No scores posted yet.</p>') + "</div>";
    app.querySelector(".pf2-share").addEventListener("click", function (e) {
      var url = location.origin + "/profile.html?u=" + encodeURIComponent(d.username), b = e.currentTarget;
      if (navigator.share) navigator.share({ title: "@" + d.username + " on Bradley Analytics", url: url }).catch(function () {});
      else navigator.clipboard.writeText(url).then(function () { b.textContent = "Link copied"; setTimeout(function () { b.textContent = "Share"; }, 1800); });
    });
  }
  function kpi(v, label) { return '<div class="acct-card pf2-kpi"><b>' + n(v || 0) + "</b><span>" + esc(label) + "</span></div>"; }
  function teamColor(t) {
    var C = { ATL: "#E03A3E", BOS: "#18A659", BKN: "#C9C9C9", CHA: "#00778B", CHI: "#E0314B", CLE: "#FDBB30", DAL: "#1E7FD6", DEN: "#FEC524", DET: "#E0314B", GS: "#FFC72C",
      HOU: "#E0314B", IND: "#FDBB30", LAC: "#3B82F6", LAL: "#FDB927", MEM: "#7D95C9", MIA: "#F25C54", MIL: "#EEE1C6", MIN: "#1F4399", NO: "#B6995A", NY: "#F58426",
      OKC: "#2E9BE6", ORL: "#2F8FE0", PHI: "#3B82F6", PHX: "#E56020", POR: "#E03A3E", SAC: "#A57FDB", SA: "#C4CED4", TOR: "#E0314B", UTAH: "#8D5BD6", WSH: "#E31837" };
    return C[t] || "#D4AF37";
  }
})();
