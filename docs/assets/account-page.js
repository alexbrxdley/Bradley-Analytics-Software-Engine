/* The Account page (account.html): sign in or create an account (Google, or email and password), then your profile
   (leaderboard name, favorite team), your live game alert settings and your saved game scores. Uses assets/account.js. */
(function () {
  "use strict";
  var app = document.getElementById("acct-app");
  if (!app) return;
  var A = window.BAAccount;
  var TEAMS = ["ATL","BOS","BKN","CHA","CHI","CLE","DAL","DEN","DET","GS","HOU","IND","LAC","LAL","MEM","MIA","MIL","MIN","NO","NY","OKC","ORL","PHI","PHX","POR","SAC","SA","TOR","UTAH","WSH"];
  var GAMES = { "todays-play": "Daily Play", "fantasy-draft": "82-0 Fantasy Draft", "gm-challenge": "GM Daily Challenge", "guess-the-analytics": "Guess the Analytics" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function msg(el, text, bad) { el.textContent = text; el.className = "acct-msg" + (bad ? " bad" : ""); }
  var GOOGLE = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

  if (!A || !A.configured) {
    app.innerHTML = '<div class="acct-card"><h2>Accounts are coming soon</h2><p class="acct-sub">Sign-in isn\'t switched on yet.</p></div>';
    return;
  }
  app.innerHTML = '<div class="acct-card acct-load">Loading your account&hellip;</div>';
  A.ready.then(function () { A.onChange(draw); }, function () {
    app.innerHTML = '<div class="acct-card"><h2>Couldn\'t reach accounts</h2><p class="acct-sub">Check your connection and reload the page.</p></div>';
  });

  var drawn = null;
  function draw(st) {
    var key = A.recovering ? "recover" : st.user ? "in:" + st.user.id + ":" + (st.profile ? "p" : "") : "out";
    if (key === drawn) return;
    drawn = key;
    if (A.recovering) return recover();
    if (!st.user) return signedOut();
    if (!st.profile) { app.innerHTML = '<div class="acct-card acct-load">Loading your account&hellip;</div>'; return; }
    signedIn(st);
  }

  // ------------------------------------------------------------ signed out: sign in / create an account
  function signedOut() {
    var mode = "in";
    app.innerHTML =
      '<div class="acct-card acct-auth">' +
        '<h2>Your Bradley Analytics account</h2>' +
        '<p class="acct-sub">Save your game scores, keep your leaderboard name and alert settings on every device.</p>' +
        '<button type="button" class="acct-google">' + GOOGLE + '<span>Continue with Google</span></button>' +
        '<div class="acct-or"><span>or with email</span></div>' +
        '<div class="acct-tabs"><button type="button" data-m="in" class="on">Sign in</button><button type="button" data-m="up">Create account</button></div>' +
        '<form class="acct-form" novalidate>' +
          '<label>Email<input type="email" name="email" autocomplete="email" required></label>' +
          '<label>Password<input type="password" name="pw" autocomplete="current-password" minlength="8" required></label>' +
          '<button type="submit" class="acct-btn">Sign in</button>' +
          '<button type="button" class="acct-link acct-forgot">Forgot your password?</button>' +
          '<p class="acct-msg" aria-live="polite"></p>' +
        '</form>' +
        '<p class="acct-legal">By signing in you agree to the <a href="terms.html">Terms of Service</a> and <a href="privacy.html">Privacy Policy</a>.</p>' +
      '</div>';
    var f = app.querySelector(".acct-form"), m = f.querySelector(".acct-msg"), go = f.querySelector(".acct-btn");
    app.querySelector(".acct-google").addEventListener("click", function () {
      A.client.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/account.html" } })
        .then(function (r) { if (r.error) msg(m, r.error.message, true); });
    });
    app.querySelectorAll(".acct-tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        mode = b.getAttribute("data-m");
        app.querySelectorAll(".acct-tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
        go.textContent = mode === "in" ? "Sign in" : "Create account";
        f.pw.setAttribute("autocomplete", mode === "in" ? "current-password" : "new-password");
        f.querySelector(".acct-forgot").hidden = mode !== "in";
        msg(m, mode === "up" ? "Passwords need at least 8 characters." : "");
      });
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = f.email.value.trim(), pw = f.pw.value;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return msg(m, "Enter your email address.", true);
      if (pw.length < 8) return msg(m, "Passwords need at least 8 characters.", true);
      go.disabled = true; msg(m, mode === "in" ? "Signing in…" : "Creating your account…");
      var p = mode === "in" ? A.client.auth.signInWithPassword({ email: email, password: pw })
        : A.client.auth.signUp({ email: email, password: pw, options: { emailRedirectTo: location.origin + "/account.html" } });
      p.then(function (r) {
        go.disabled = false;
        if (r.error) return msg(m, r.error.message, true);
        if (mode === "up" && !r.data.session) msg(m, "Almost done: we sent you an email. Click the link in it to confirm your account, then sign in.");
      });
    });
    f.querySelector(".acct-forgot").addEventListener("click", function () {
      var email = f.email.value.trim();
      if (!email) return msg(m, "Type your email above first, then click this again.", true);
      A.client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/account.html" }).then(function (r) {
        msg(m, r.error ? r.error.message : "We sent you an email with a link to choose a new password.", !!r.error);
      });
    });
  }

  // a password reset link: choose the new password
  function recover() {
    app.innerHTML = '<div class="acct-card"><h2>Choose a new password</h2><form class="acct-form"><label>New password<input type="password" name="pw" autocomplete="new-password" minlength="8" required></label>' +
      '<button type="submit" class="acct-btn">Save password</button><p class="acct-msg" aria-live="polite"></p></form></div>';
    var f = app.querySelector("form"), m = f.querySelector(".acct-msg");
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (f.pw.value.length < 8) return msg(m, "Passwords need at least 8 characters.", true);
      A.client.auth.updateUser({ password: f.pw.value }).then(function (r) {
        if (r.error) return msg(m, r.error.message, true);
        A.recovering = false; drawn = null; draw({ user: A.user(), profile: A.profile() });
      });
    });
  }

  // ------------------------------------------------------------ signed in
  function signedIn(st) {
    var p = st.profile || {}, u = st.user, meta = u.user_metadata || {};
    var suggest = p.username || String(meta.full_name || meta.name || "").trim().slice(0, 24);
    var notify = null; try { notify = JSON.parse(localStorage.getItem("ba-notify") || "null"); } catch (e) {}
    var alertsText = notify && notify.on ? "On" + ((notify.teams || []).length ? ", following " + notify.teams.length + " team" + (notify.teams.length === 1 ? "" : "s") : "") +
      ((notify.players || []).length ? " and " + notify.players.length + " player" + (notify.players.length === 1 ? "" : "s") : "") : "Off";
    app.innerHTML =
      '<div class="acct-card">' +
        '<div class="acct-head"><span class="acct-av">' + esc((suggest || u.email || "?").charAt(0).toUpperCase()) + '</span>' +
          '<div><h2>' + esc(p.username || "Welcome") + '</h2><p class="acct-sub">' + esc(u.email || "") + '</p></div>' +
          (p.is_admin ? '<a class="acct-btn acct-admin" href="admin.html">Admin</a>' : "") + '</div>' +
        '<form class="acct-form acct-prof">' +
          '<label>Leaderboard name<input name="username" maxlength="24" minlength="2" value="' + esc(suggest) + '" placeholder="e.g. Alex B." required></label>' +
          '<label>Favorite team<select name="team"><option value="">None</option>' + TEAMS.map(function (t) { return '<option' + (p.favorite_team === t ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select></label>" +
          '<button type="submit" class="acct-btn">Save</button><p class="acct-msg" aria-live="polite">' + (p.username ? "" : "Pick your leaderboard name to finish setting up your account.") + "</p>" +
        "</form>" +
      "</div>" +
      '<div class="acct-card"><h3>Live game alerts</h3><p class="acct-sub">' + esc(alertsText) + '. Your alert settings are saved to your account, so they follow you to any device you sign in on.</p>' +
        '<button type="button" class="acct-btn acct-ghost acct-alerts">Change alert settings</button></div>' +
      '<div class="acct-card"><h3>Your game scores</h3><div class="acct-scores">Loading&hellip;</div></div>' +
      '<div class="acct-card acct-row"><button type="button" class="acct-btn acct-ghost acct-out">Sign out</button></div>';
    var f = app.querySelector(".acct-prof"), m = f.querySelector(".acct-msg");
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = f.username.value.trim().replace(/\s+/g, " ");
      if (name.length < 2) return msg(m, "Your name needs at least 2 characters.", true);
      msg(m, "Saving…");
      A.client.from("profiles").update({ username: name, favorite_team: f.team.value || null }).eq("id", u.id).then(function (r) {
        if (r.error) return msg(m, /duplicate|unique/i.test(r.error.message) ? "That name is taken. Try another one." : r.error.message, true);
        try { localStorage.setItem("bag:name", JSON.stringify(name)); } catch (er) {}
        A.refresh().then(function () { drawn = null; draw({ user: A.user(), profile: A.profile() }); });
      });
    });
    app.querySelector(".acct-alerts").addEventListener("click", function () { var b = document.querySelector(".ba-bell"); if (b && !b.hidden) b.click(); else location.href = "index.html"; });
    app.querySelector(".acct-out").addEventListener("click", function () { A.signOut().then(function () { location.href = "index.html"; }); });
    var since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    A.client.from("game_scores").select("game,day,score,extra").eq("user_id", u.id).gte("day", since).order("day", { ascending: false }).limit(100).then(function (r) {
      var box = app.querySelector(".acct-scores"), rows = (r.data || []).filter(function (x) { return x.game.indexOf("~") < 0; });
      if (!rows.length) { box.innerHTML = '<p class="acct-sub">No scores yet. <a href="games.html">Play a game</a> while you\'re signed in and your scores are saved here.</p>'; return; }
      box.innerHTML = '<table class="acct-table"><thead><tr><th>Day</th><th>Game</th><th>Score</th></tr></thead><tbody>' + rows.map(function (x) {
        var ex = x.extra || {}, note = ex.record || ex.right || ex.grade || "";
        return "<tr><td>" + esc(x.day) + "</td><td>" + esc(GAMES[x.game] || x.game) + "</td><td>" + esc(Number(x.score).toLocaleString()) + (note ? ' <span class="acct-note">' + esc(note) + "</span>" : "") + "</td></tr>";
      }).join("") + "</tbody></table>";
    });
  }
})();
