/* A public profile (profile.html?u=alexbradley), laid out like an Instagram profile: the picture, @username, follow
   button, posts / followers / following / points, name and bio; then tabs: Uploads (their community uploads, in a grid)
   and Game Scores (every game's stats: plays, best and the day, average, the last 30 results as a line, the play streak,
   the latest posted scores; with a friend, your scores next to theirs). Followers and following open as lists. Anyone
   can open a profile; the database's profile_page() shares only public things (scores and points can be private). */
(function () {
  "use strict";
  var app = document.getElementById("profile-app");
  if (!app) return;
  var A = window.BAAccount;
  var GAMES = [["todays-play", "Daily Play", "todays-play.html"], ["fantasy-draft", "82-0 Fantasy Draft", "fantasy-draft.html"],
    ["gm-challenge", "GM Daily Challenge", "gm-challenge.html"], ["guess-the-analytics", "Analytics Quiz", "guess-the-analytics.html"], ["guess-the-player", "Guess the Player", "guess-the-player.html"], ["nba-krillion", "NBA Krillion", "nba-krillion.html"]];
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
    var mine = !!d.is_me || (A.username && A.username() === d.username);
    var recent = d.recent || [], byGame = {};
    recent.slice().reverse().forEach(function (r) { (byGame[r.game] = byGame[r.game] || []).push(Number(r.score)); });
    var played = (d.games || []).reduce(function (s, g) { return s + Number(g.plays || 0); }, 0);
    var posts = d.posts || [];
    document.title = "@" + d.username + " - Bradley Analytics";
    var signedIn = !!(A.user && A.user());
    var followBtn = mine ? '<a class="acct-btn acct-ghost" href="account.html">Edit profile</a>' :
      '<button type="button" class="acct-btn pf3-follow' + (d.i_follow ? " acct-ghost on" : "") + '">' + (d.i_follow ? "Following" : (d.follows_me ? "Follow back" : "Follow")) + "</button>";
    var stat = function (v, label, cls) { return '<button type="button" class="pf3-stat' + (cls ? " " + cls : "") + '"><b>' + (v == null ? "–" : Number(v).toLocaleString()) + "</b><span>" + esc(label) + "</span></button>"; };
    app.innerHTML =
      '<div class="pf3-head">' +
        '<div class="pf2-av pf3-av">' + (d.avatar_url ? '<img alt="" src="' + esc(d.avatar_url) + '" referrerpolicy="no-referrer">' : "<span>" + esc(d.username.charAt(0).toUpperCase()) + "</span>") + "</div>" +
        '<div class="pf3-main">' +
          '<div class="pf3-top"><h1 data-ba-user="' + esc(d.username) + '">' + esc(d.username) + "</h1>" +
            '<div class="pf3-acts">' + followBtn + '<button type="button" class="acct-btn acct-ghost pf2-share">Share</button></div></div>' +
          '<div class="pf3-stats">' + stat(posts.length, posts.length === 1 ? "upload" : "uploads", "posts") + stat(d.followers, "followers", "fl") +
            stat(d.following, "following", "fg") +
            (d.points != null ? '<div class="pf3-stat pts"><b>' + window.BACoin.html(24) + Number(d.points).toLocaleString() + "</b><span>points</span></div>" : "") + "</div>" +
          '<div class="pf3-bio">' + (d.display_name ? "<b>" + esc(d.display_name) + "</b>" : "") + (d.bio ? "<p>" + esc(d.bio) + "</p>" : "") +
            ((d.teams || []).length ? '<p class="pf2-teams">' + d.teams.map(function (t) {
              return '<span class="pf2-chip">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : "") + esc(t.name) + ' <i>' + esc(t.role === "coach" ? "Coach" : t.role === "parent" ? "Family & Friends" : "Player") + "</i></span>";
            }).join("") + "</p>" : "") +
            '<p class="pf3-joined">Joined ' + esc(nice(String(d.joined).slice(0, 10))) + (d.follows_me && !mine ? " · Follows you" : "") + "</p></div>" +
        "</div>" +
      "</div>" +
      '<div class="pf3-tabs" role="tablist"><button type="button" class="on" data-t="up">' + GRID + "Uploads</button>" +
        '<button type="button" data-t="sc">' + TROPHY + "Game Scores</button></div>" +
      '<div class="pf3-pane" data-p="up">' + uploads(posts, mine) + "</div>" +
      '<div class="pf3-pane" data-p="sc" hidden>' + scores(d, mine, played, byGame, recent) + "</div>";
    // tabs
    app.querySelectorAll(".pf3-tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        app.querySelectorAll(".pf3-tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
        app.querySelectorAll(".pf3-pane").forEach(function (p) { p.hidden = p.getAttribute("data-p") !== b.getAttribute("data-t"); });
      });
    });
    app.querySelector(".pf3-stat.posts").addEventListener("click", function () { app.querySelector('.pf3-tabs [data-t="up"]').click(); });
    app.querySelector(".pf3-stat.fl").addEventListener("click", function () { people(d.username, "followers"); });
    app.querySelector(".pf3-stat.fg").addEventListener("click", function () { people(d.username, "following"); });
    // follow / unfollow
    var fb = app.querySelector(".pf3-follow");
    if (fb) fb.addEventListener("click", function () {
      if (!signedIn) { location.href = "account.html"; return; }
      var on = !d.i_follow;
      fb.disabled = true;
      A.client.rpc("follow_user", { u: d.username, on_: on }).then(function (r) {
        fb.disabled = false;
        if (r.error) return;
        d.i_follow = on; d.followers = r.data.followers;
        fb.className = "acct-btn pf3-follow" + (on ? " acct-ghost on" : ""); fb.textContent = on ? "Following" : (d.follows_me ? "Follow back" : "Follow");
        app.querySelector(".pf3-stat.fl b").textContent = Number(d.followers).toLocaleString();
        if (on && d.follows_me) compareWith(d);
      });
    });
    app.querySelector(".pf2-share").addEventListener("click", function (e) {
      var url = location.origin + "/profile.html?u=" + encodeURIComponent(d.username), b = e.currentTarget;
      if (navigator.share) navigator.share({ title: "@" + d.username + " on Bradley Analytics", url: url }).catch(function () {});
      else navigator.clipboard.writeText(url).then(function () { b.textContent = "Link copied"; setTimeout(function () { b.textContent = "Share"; }, 1800); });
    });
    app.querySelectorAll(".pf3-post").forEach(function (el) { el.addEventListener("click", function () { openPost(posts[+el.getAttribute("data-i")], d.username); }); });
    if (!mine && d.i_follow && d.follows_me) compareWith(d);
  }

  var GRID = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="1"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>';
  var TROPHY = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6"/></svg>';

  // their community uploads, three across like Instagram's grid
  function uploads(posts, mine) {
    if (!posts.length) return '<div class="pf3-empty"><b>No uploads yet</b><p class="acct-sub">' + (mine ?
      'Charts and invented stats you share to Community Uploads in the <a href="/#dashboard">dashboard</a> show up here.' :
      "Charts and stats they share to Community Uploads show up here.") + "</p></div>";
    return '<div class="pf3-grid">' + posts.map(function (p, i) {
      return '<button type="button" class="pf3-post" data-i="' + i + '" title="' + esc(p.name) + '">' + (p.image_url ? '<img alt="" loading="lazy" src="' + esc(p.image_url) + '">' :
        '<span class="pf3-stat-card"><i>' + ({ stat: "Invented stat", text: "Take", window: "Live window", reel: "Reel", image: "Picture" }[p.kind] || "Chart") + "</i><b>" + esc(p.name) + "</b></span>") +
        '<span class="pf3-cap">' + esc(p.name) + "</span></button>";
    }).join("") + "</div>";
  }
  function openPost(p, user) {
    var sh = document.createElement("div");
    sh.className = "pf3-shade";
    sh.innerHTML = '<div class="pf3-modal" role="dialog"><button type="button" class="pf3-x" aria-label="Close">&times;</button>' +
      (p.image_url ? '<img alt="" src="' + esc(p.image_url) + '">' : "") + '<div class="pf3-mt"><a href="profile.html?u=' + encodeURIComponent(user) + '">@' + esc(user) + "</a>" +
      "<h3>" + esc(p.name) + "</h3>" + (p.description ? "<p>" + esc(p.description) + "</p>" : "") +
      '<p class="acct-note">' + esc(p.source || (p.kind === "stat" ? "Stat Formula Creator" : "")) + " · " + esc(nice(String(p.created).slice(0, 10))) + "</p>" +
      (p.id ? '<p class="acct-note"><a href="community.html?post=' + encodeURIComponent(p.id) + '">' + (p.kind === "reel" ? "Watch it" : "Likes and comments") + " in Community</a></p>" : "") + "</div></div>";
    document.body.appendChild(sh);
    var close = function () { sh.remove(); };
    sh.addEventListener("click", function (e) { if (e.target === sh || e.target.closest(".pf3-x")) close(); });
    document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  }
  // followers / following, as a list
  function people(u, which) {
    var sh = document.createElement("div");
    sh.className = "pf3-shade";
    sh.innerHTML = '<div class="pf3-modal pf3-list" role="dialog"><button type="button" class="pf3-x" aria-label="Close">&times;</button><h3>' +
      (which === "followers" ? "Followers" : "Following") + '</h3><div class="pf3-ppl"><p class="acct-sub">Loading&hellip;</p></div></div>';
    document.body.appendChild(sh);
    sh.addEventListener("click", function (e) { if (e.target === sh || e.target.closest(".pf3-x")) sh.remove(); });
    A.ready.then(function (c) { return c.rpc("follow_list", { u: u, which: which }); }).then(function (r) {
      var rows = r.data || [];
      sh.querySelector(".pf3-ppl").innerHTML = rows.length ? rows.map(function (x) {
        return '<a class="pf3-person" href="profile.html?u=' + encodeURIComponent(x.username) + '"><span class="av">' + (x.avatar_url ? '<img alt="" src="' + esc(x.avatar_url) + '">' : esc(x.username.charAt(0).toUpperCase())) +
          "</span><span><b>" + esc(x.username) + "</b><small>" + esc(x.display_name || "") + "</small></span></a>";
      }).join("") : '<p class="acct-sub">No one yet.</p>';
    });
  }
  // game scores (as before), or a note when they're private
  function scores(d, mine, played, byGame, recent) {
    if (d.scores_hidden) return '<div class="pf3-empty"><b>Game scores are private</b><p class="acct-sub">@' + esc(d.username) + " keeps their game scores to themselves.</p></div>";
    return '<div class="pf3-compare"></div>' +
      '<div class="pf2-kpis">' +
        kpi(played, "games played") + kpi(d.days_played, "days played") + kpi(d.streak, "day streak", d.streak >= 3 ? ' <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" style="vertical-align:-2px"><defs><linearGradient id="flsi" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#c9ced4"/><stop offset=".7" stop-color="#8f969f"/><stop offset="1" stop-color="#e4e7ea"/></linearGradient></defs><path fill="url(#flsi)" d="M12 2c1 3.5 5 5.6 5 10.2A5.1 5.1 0 0 1 12 17.5c-2.9 0-5-2.2-5-5 0-2.4 1.3-3.9 2.6-5.1-.1 1.7.4 3 1.6 3.7C11 8.6 10.9 5.2 12 2zm0 20a7 7 0 0 1-7-7c0-1 .2-1.9.5-2.7.7 3.6 3.3 6.2 6.5 6.2s5.8-2.6 6.5-6.2c.3.8.5 1.7.5 2.7a7 7 0 0 1-7 7z"/></svg>' : "") + kpi((d.games || []).length, "of 4 games tried") +
      "</div>" +
      '<div class="pf2-games">' + GAMES.map(function (G) {
        var g = (d.games || []).filter(function (x) { return x.game === G[0]; })[0];
        if (!g) return '<div class="acct-card pf2-game off"><h3>' + esc(G[1]) + '</h3><p class="acct-sub">Not played yet.' + (mine ? ' <a href="' + G[2] + '">Play now</a>' : "") + "</p></div>";
        return '<div class="acct-card pf2-game"><h3>' + esc(G[1]) + ' <a class="acct-mini" href="' + G[2] + '">Play</a></h3>' +
          '<div class="pf2-row"><div><b>' + n(g.best) + "</b><span>best · " + esc(nice(g.best_day)) + "</span></div>" +
          "<div><b>" + n(g.avg) + "</b><span>average</span></div><div><b>" + n(g.plays) + "</b><span>played</span></div></div>" +
          spark((byGame[G[0]] || []).slice(-30)) + '<p class="acct-note">Last played ' + esc(nice(g.last)) + "</p></div>";
      }).join("") + "</div>" +
      drafts(d) +
      '<div class="acct-card"><h3>Posted scores</h3>' + (recent.length ? '<table class="acct-table"><thead><tr><th>Day</th><th>Game</th><th class="num">Score</th></tr></thead><tbody>' +
        recent.slice(0, 30).map(function (r) {
          var ex = r.extra || {}, note = ex.record || ex.right || ex.grade || "";
          return "<tr><td>" + esc(nice(r.day)) + "</td><td>" + esc(gname(r.game)) + '</td><td class="num">' + n(r.score) + (note ? ' <span class="acct-note">' + esc(note) + "</span>" : "") + "</td></tr>";
        }).join("") + "</tbody></table>" : '<p class="acct-sub">No scores posted yet.</p>') + "</div>";
  }
  // every 82-0 team posted: its record, then its eight players (with the team and season each came from)
  function drafts(d) {
    var list = d.drafts || [];
    if (!list.length) return "";
    var SL = ["PG", "SG", "SF", "PF", "C", "6th", "7th", "8th"];
    return '<div class="acct-card pf3-drafts"><h3>82-0 teams <span class="acct-note">' + list.length + " posted</span></h3>" +
      list.slice(0, 30).map(function (t) {
        var rows = t.team || [];
        return '<details class="pf3-draft"><summary><b>' + esc(t.record || (t.wins + "-" + (82 - t.wins))) + "</b><span>" + esc(nice(t.day)) + "</span>" +
          '<span class="pf3-draft-logos">' + rows.slice(0, 8).map(function (r) { return r.l ? '<img alt="" loading="lazy" src="' + esc(r.l) + '">' : ""; }).join("") + "</span></summary>" +
          '<table class="acct-table"><tbody>' + rows.map(function (r, i) {
            var yr = r.y ? (r.y - 1) + "-" + String(r.y).slice(2) : "";
            return "<tr><td>" + esc(r.s || SL[i] || "") + "</td><td>" + esc(r.n || "") + '</td><td class="num">' + (r.l ? '<img class="pf3-dl" alt="" src="' + esc(r.l) + '"> ' : "") + esc((r.t || "") + " " + yr) + "</td></tr>";
          }).join("") + "</tbody></table></details>";
      }).join("") + "</div>";
  }
  // friends (you follow each other): your best and average next to theirs, game by game
  function compareWith(d) {
    var box = app.querySelector(".pf3-compare"), me = A.username && A.username();
    if (!box || !me || d.scores_hidden) return;
    A.client.rpc("profile_page", { u: me }).then(function (r) {
      var m = r.data; if (!m) return;
      var rows = GAMES.map(function (G) {
        var a = (m.games || []).filter(function (x) { return x.game === G[0]; })[0], b = (d.games || []).filter(function (x) { return x.game === G[0]; })[0];
        if (!a && !b) return "";
        var cell = function (x, y) { return '<td class="num' + (x != null && (y == null || +x > +y) ? " win" : "") + '">' + (x == null ? "–" : n(x)) + "</td>"; };
        return "<tr><td>" + esc(G[1]) + "</td>" + cell(a && a.best, b && b.best) + cell(b && b.best, a && a.best) + cell(a && a.avg, b && b.avg) + cell(b && b.avg, a && a.avg) + "</tr>";
      }).join("");
      if (!rows) return;
      box.innerHTML = '<div class="acct-card"><h3>You vs @' + esc(d.username) + ' <span class="acct-note">friends</span></h3><table class="acct-table pf3-vs"><thead><tr><th>Game</th>' +
        '<th class="num">Your best</th><th class="num">Their best</th><th class="num">Your avg</th><th class="num">Their avg</th></tr></thead><tbody>' + rows + "</tbody></table>" +
        '<p class="acct-note">Friends leaderboards: pick "Friends" on any game\'s leaderboard.</p></div>';
    });
  }
  function kpi(v, label, extra) { return '<div class="acct-card pf2-kpi"><b>' + n(v || 0) + "</b><span>" + esc(label) + (extra || "") + "</span></div>"; }
})();
