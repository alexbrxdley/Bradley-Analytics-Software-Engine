/* The Account page (account.html): sign in or create an account (Google, or email and password), then your profile:
   your @username (shown on every leaderboard and everything you post), name, picture, bio and favorite team, your
   live game alert settings, your teams and your game scores. Uses assets/account.js. */
(function () {
  "use strict";
  var app = document.getElementById("acct-app");
  if (!app) return;
  var A = window.BAAccount;
  var GAMES = { "todays-play": "Daily Play", "fantasy-draft": "82-0 Fantasy Draft", "gm-challenge": "GM Daily Challenge", "guess-the-analytics": "Analytics Quiz", "guess-the-player": "Guess the Player" };
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function msg(el, text, bad) { if (el) { el.textContent = text; el.classList.add("acct-msg"); el.classList.toggle("bad", !!bad); } }
  var HANDLE = /^[a-z0-9._]{3,20}$/;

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
  function redraw() { drawn = null; draw({ user: A.user(), profile: A.profile() }); }

  // ------------------------------------------------------------ signed out: sign in / create an account
  function signedOut() {
    var mode = "in";
    app.innerHTML =
      '<div class="acct-card acct-auth">' +
        '<img class="acct-brand" src="assets/footer-icon.png" alt="" onerror="this.remove()">' +
        '<h2>Join Bradley Analytics</h2>' +
        '<p class="acct-sub">Get your own @username for every leaderboard, a profile with all your game stats, your teams, and your alert settings on every device.</p>' +
        (window.BA_STORE_APP ? '<p class="acct-sub">Made your account with Google? Tap &ldquo;Forgot your password?&rdquo; below to set a password for the app.</p>' : "") +
        '<div class="acct-gbox"></div>' +
        '<div class="acct-or"><span>or with email</span></div>' +
        '<div class="acct-tabs"><button type="button" data-m="in" class="on">Sign in</button><button type="button" data-m="up">Create account</button></div>' +
        '<form class="acct-form" novalidate>' +
          '<label><span class="acct-idlab">Username or email</span><input type="text" name="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>' +
          '<label>Password<input type="password" name="pw" autocomplete="current-password" minlength="8" required></label>' +
          '<button type="submit" class="acct-btn">Sign in</button>' +
          '<button type="button" class="acct-link acct-forgot">Forgot your password?</button>' +
          '<p class="acct-msg" aria-live="polite"></p>' +
        '</form>' +
        '<p class="acct-legal">By signing in you agree to the <a href="terms.html">Terms of Service</a> and <a href="privacy.html">Privacy Policy</a>.</p>' +
      '</div>';
    var f = app.querySelector(".acct-form"), m = f.querySelector(".acct-msg"), go = f.querySelector(".acct-btn");
    A.googleButton(app.querySelector(".acct-gbox"), function (e) { msg(m, e, true); });
    app.querySelectorAll(".acct-tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        mode = b.getAttribute("data-m");
        app.querySelectorAll(".acct-tabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
        go.textContent = mode === "in" ? "Sign in" : "Create account";
        f.pw.setAttribute("autocomplete", mode === "in" ? "current-password" : "new-password");
        f.querySelector(".acct-forgot").hidden = mode !== "in";
        // signing in takes your @username or your email; a new account is made with an email
        f.querySelector(".acct-idlab").textContent = mode === "in" ? "Username or email" : "Email";
        f.email.setAttribute("type", mode === "in" ? "text" : "email");
        f.email.setAttribute("autocomplete", mode === "in" ? "username" : "email");
        msg(m, mode === "up" ? "Passwords need at least 8 characters." : "");
      });
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = f.email.value.trim(), pw = f.pw.value;
      var isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
      if (mode === "up" && !isEmail) return msg(m, "Enter your email address.", true);
      if (mode === "in" && !isEmail && !/^@?[A-Za-z0-9._]{3,20}$/.test(email)) return msg(m, "Enter your username or your email.", true);
      if (pw.length < 8) return msg(m, "Passwords need at least 8 characters.", true);
      go.disabled = true; msg(m, mode === "in" ? "Signing in…" : "Creating your account…");
      // a username: the account's email comes back only when the password is right (supabase/schema-10.sql)
      var who = mode === "in" && !isEmail
        ? A.client.rpc("email_for_signin", { u: email.replace(/^@/, ""), pw: pw }).then(function (r) {
            if (r.error) throw new Error(/function|schema cache/i.test(r.error.message) ? "Signing in with a username isn't switched on yet. Use your email for now." : r.error.message);
            if (!r.data) throw new Error("That username and password don't match.");
            return r.data;
          })
        : Promise.resolve(email);
      var p = who.then(function (addr) {
        return mode === "in" ? A.client.auth.signInWithPassword({ email: addr, password: pw })
          : A.client.auth.signUp({ email: addr, password: pw, options: { emailRedirectTo: location.origin + "/account.html" } });
      }).catch(function (e) { return { error: { message: e && e.message || "Couldn't sign in." } }; });
      p.then(function (r) {
        go.disabled = false;
        if (r.error) return msg(m, r.error.message, true);
        if (mode === "up" && !r.data.session) msg(m, "Almost done: we sent you an email. Click the link in it to confirm your account, then sign in.");
      });
    });
    f.querySelector(".acct-forgot").addEventListener("click", function () {
      var email = f.email.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return msg(m, "Type your email above (not your username) first, then click this again.", true);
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
        A.recovering = false; redraw();
      });
    });
  }

  // a suggested username from a name or email: lowercase, letters/numbers/dots/underscores
  function suggestHandle(u) {
    var meta = u.user_metadata || {}, base = String(meta.full_name || meta.name || (u.email || "").split("@")[0] || "player");
    base = base.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, "").replace(/[^a-z0-9._]/g, "").slice(0, 20);
    return base.length >= 3 ? base : (base + "player").slice(0, 20);
  }

  // ------------------------------------------------------------ signed in: your profile
  function signedIn(st) {
    var p = st.profile || {}, u = st.user, meta = u.user_metadata || {};
    var first = !p.username || !HANDLE.test(p.username);
    var handle = HANDLE.test(p.username || "") ? p.username : suggestHandle(u);
    var team = p.favorite_team || "";
    var notify = null; try { notify = JSON.parse(localStorage.getItem("ba-notify") || "null"); } catch (e) {}
    var alertsText = notify && notify.on ? "On" + ((notify.teams || []).length ? ", following " + notify.teams.length + " team" + (notify.teams.length === 1 ? "" : "s") : "") +
      ((notify.players || []).length ? " and " + notify.players.length + " player" + (notify.players.length === 1 ? "" : "s") : "") : "Off";
    var pic = A.avatar(p, u);
    var googlePic = meta.avatar_url || meta.picture || "";
    // (an account made with Google: no password of its own yet)
    var provs = (u.app_metadata && u.app_metadata.providers) || [(u.app_metadata && u.app_metadata.provider) || ""];
    var isGoogle = provs.indexOf("email") < 0 && provs.indexOf("google") >= 0;
    app.innerHTML =
      (first ? '<div class="acct-card acct-welcome"><h2>Pick your @username</h2><p class="acct-sub">It\'s how you show up on every leaderboard, on your profile, and on everything you post. You can change it later.</p></div>' : "") +
      '<div class="acct-card">' +
        '<div class="acct-head">' +
          '<button type="button" class="acct-av acct-avbtn" title="Change your picture">' + (pic ? '<img alt="" src="' + esc(pic) + '" referrerpolicy="no-referrer">' : esc((handle || "?").charAt(0).toUpperCase())) + '<i>Edit</i></button>' +
          '<div><h2 data-ba-user="' + esc(first ? "" : p.username) + '">@' + esc(first ? handle : p.username) + '</h2><p class="acct-sub">' + esc(p.display_name || meta.full_name || "") + (p.display_name || meta.full_name ? " · " : "") + esc(u.email || "") + '</p>' +
            (first ? "" : '<a class="acct-mini" href="profile.html?u=' + encodeURIComponent(p.username) + '">View my profile &rarr;</a>') + '</div>' +
          (p.is_admin ? '<a class="acct-btn acct-admin" href="admin.html">Admin</a>' : "") +
        '</div>' +
        '<div class="acct-pic" hidden>' +
          '<label class="acct-btn acct-ghost acct-file">Upload a picture<input type="file" accept="image/*" hidden></label>' +
          (googlePic ? '<button type="button" class="acct-btn acct-ghost acct-gpic">Use my Google picture</button>' : "") +
          (p.avatar_url ? '<button type="button" class="acct-link acct-nopic">Remove my picture</button>' : "") +
          '<p class="acct-msg acct-picmsg"></p>' +
        '</div>' +
        '<form class="acct-form acct-prof" novalidate>' +
          '<label>Username<span class="acct-at"><b>@</b><input name="username" maxlength="20" value="' + esc(handle) + '" autocomplete="username" spellcheck="false" autocapitalize="none"></span>' +
            '<small class="acct-hint">3–20 characters: lowercase letters, numbers, dots and underscores.</small></label>' +
          '<label><span>Name <span class="acct-opt">(optional, shown on your profile)</span></span><input name="display_name" maxlength="40" value="' + esc(p.display_name || meta.full_name || "") + '" autocomplete="name"></label>' +
          '<label><span>Bio <span class="acct-opt">(optional)</span></span><textarea name="bio" maxlength="160" rows="2" placeholder="A little about you">' + esc(p.bio || "") + '</textarea></label>' +
          '<div class="acct-teamlbl">Favorite team <span class="acct-opt">' + (team ? esc(A.teams[team] || team) : "None") + '</span></div>' +
          '<div class="acct-teams" role="radiogroup" aria-label="Favorite team">' +
            Object.keys(A.teams).map(function (t) {
              return '<button type="button" role="radio" class="acct-team' + (t === team ? " on" : "") + '" data-t="' + t + '" aria-checked="' + (t === team) + '" title="' + esc(A.teams[t]) + '">' +
                '<img alt="' + esc(A.teams[t]) + '" loading="lazy" src="' + esc(A.teamLogo(t)) + '"></button>';
            }).join("") +
            '<button type="button" role="radio" class="acct-team acct-none' + (team ? "" : " on") + '" data-t="" aria-checked="' + !team + '">None</button>' +
          '</div>' +
          '<button type="submit" class="acct-btn">' + (first ? "Save my username" : "Save") + '</button><p class="acct-msg" aria-live="polite"></p>' +
        '</form>' +
      '</div>' +
      (first ? "" :
      '<div class="acct-grid">' +
        '<div class="acct-card"><h3>Live game alerts</h3><p class="acct-sub">' + esc(alertsText) + '. Saved to your account, so they follow you to every device you sign in on.</p>' +
          '<button type="button" class="acct-btn acct-ghost acct-alerts">Change alert settings</button></div>' +
        '<div class="acct-card"><h3>My Team</h3><div class="acct-myteams"><p class="acct-sub">Loading&hellip;</p></div></div>' +
      '</div>' +
      '<div class="acct-card acct-pts" id="settings"><h3>Points &amp; privacy</h3>' +
        '<div class="acct-ptsrow"><span class="ba-pts">' + window.BACoin.html(40) + '<b class="acct-ptsn">&hellip;</b></span><p class="acct-sub">points. You earn 25 for every ' +
          'daily game you play and 10 for every day you visit (plus 5 for each day of your streak, up to 35). Points will go toward discounts on ' +
          "Bradley Analytics' paid services when they launch.</p></div>" +
        '<label class="acct-sw"><input type="checkbox" class="acct-pub-scores"' + (p.scores_public === false ? "" : " checked") + '><i></i><span>Show my game scores on my profile</span></label>' +
        '<label class="acct-sw"><input type="checkbox" class="acct-pub-points"' + (p.points_public === false ? "" : " checked") + '><i></i><span>Show my points on my profile</span></label>' +
        '<p class="acct-msg acct-pubmsg" aria-live="polite"></p></div>' +
      '<div class="acct-card"><h3>Your game scores <a class="acct-mini" href="profile.html?u=' + encodeURIComponent(p.username) + '">All your stats &rarr;</a></h3><div class="acct-scores">Loading&hellip;</div></div>') +
      // signing in with your @username: it takes a password -- an account made with Google has none until you set one here
      (first ? "" : '<div class="acct-card acct-pwcard"><h3>Sign in with your username</h3><p class="acct-sub">Sign in anywhere with <b>@' + esc(p.username || "") +
        '</b> and a password' + (isGoogle ? " (your account was made with Google, so set a password first)" : "") + '.</p>' +
        '<form class="acct-form acct-pwform"><label>' + (isGoogle ? "Choose a password" : "New password") + '<input type="password" name="pw" autocomplete="new-password" minlength="8" required></label>' +
        '<button type="submit" class="acct-btn">Save password</button><p class="acct-msg" aria-live="polite"></p></form></div>') +
      '<div class="acct-card acct-row"><button type="button" class="acct-btn acct-ghost acct-out">Sign out</button></div>' +
      '<div class="acct-card acct-delcard" id="delete"><h3>Delete account</h3><p class="acct-sub">Removes your account, profile, posts, comments, saved scores and any team you created. It can&rsquo;t be undone.</p>' +
        '<button type="button" class="acct-btn acct-ghost acct-del">Delete my account</button><p class="acct-msg" aria-live="polite"></p></div>';
    (function () {
      var card = app.querySelector(".acct-delcard"), b = card.querySelector(".acct-del"), dm = card.querySelector(".acct-msg"), sure = false, back = 0;
      b.addEventListener("click", function () {
        if (!sure) { sure = true; b.textContent = "Yes, delete it for good"; msg(dm, "Tap again to delete everything.", true); back = setTimeout(function () { sure = false; b.textContent = "Delete my account"; msg(dm, ""); }, 8000); return; }
        clearTimeout(back); b.disabled = true; msg(dm, "Deleting…");
        var c = A.client, id = A.user().id;
        Promise.all(["avatars", "community"].map(function (bk) {           // your pictures and videos first
          return c.storage.from(bk).list(id, { limit: 1000 }).then(function (r) { var f = (r.data || []).map(function (x) { return id + "/" + x.name; }); return f.length ? c.storage.from(bk).remove(f) : null; }).catch(function () {});
        })).then(function () { return c.rpc("delete_my_account"); }).then(function (r) {
          if (r.error) throw r.error;
          msg(dm, "Your account is deleted.");
          return c.auth.signOut({ scope: "local" }).catch(function () {}).then(function () { setTimeout(function () { location.reload(); }, 1200); });
        }).catch(function (e) { b.disabled = false; sure = false; b.textContent = "Delete my account"; msg(dm, "That didn't work: " + ((e && e.message) || "try again") + ".", true); });
      });
    })();

    // the password (for signing in with your @username)
    var pwf = app.querySelector(".acct-pwform");
    if (pwf) pwf.addEventListener("submit", function (e) {
      e.preventDefault();
      var pm = pwf.querySelector(".acct-msg"), v = pwf.pw.value;
      if (v.length < 8) return msg(pm, "Passwords need at least 8 characters.", true);
      msg(pm, "Saving…");
      A.client.auth.updateUser({ password: v }).then(function (r) {
        if (r.error) return msg(pm, r.error.message, true);
        pwf.pw.value = "";
        msg(pm, "Saved. You can now sign in with @" + (p.username || "your username") + " and this password.");
      });
    });

    // the favorite team grid
    app.querySelectorAll(".acct-team").forEach(function (b) {
      b.addEventListener("click", function () {
        team = b.getAttribute("data-t");
        app.querySelectorAll(".acct-team").forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
        app.querySelector(".acct-teamlbl .acct-opt").textContent = team ? A.teams[team] : "None";
      });
    });

    // the username: checked while you type (format, then whether it's free)
    var f = app.querySelector(".acct-prof"), m = f.querySelector(".acct-msg"), uin = f.username, checkT = 0, okName = true;
    uin.addEventListener("input", function () {
      var v = uin.value.toLowerCase().replace(/^@+/, "").replace(/\s+/g, "");
      if (v !== uin.value) uin.value = v;
      clearTimeout(checkT);
      if (!HANDLE.test(v)) { okName = false; return msg(m, "3–20 characters: lowercase letters, numbers, dots and underscores.", true); }
      if (v === p.username) { okName = true; return msg(m, ""); }
      msg(m, "Checking @" + v + "…");
      checkT = setTimeout(function () {
        A.client.rpc("username_free", { u: v }).then(function (r) {
          if (uin.value !== v) return;
          okName = !!r.data;
          msg(m, r.data ? "@" + v + " is available." : "@" + v + " is taken. Try another one.", !r.data);
        });
      }, 350);
    });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = uin.value.trim().toLowerCase();
      if (!HANDLE.test(name)) return msg(m, "3–20 characters: lowercase letters, numbers, dots and underscores.", true);
      if (!okName) return msg(m, "@" + name + " is taken. Try another one.", true);
      msg(m, "Saving…");
      A.client.from("profiles").update({ username: name, display_name: f.display_name.value.trim() || null, bio: f.bio.value.trim() || null, favorite_team: team || null })
        .eq("id", u.id).then(function (r) {
          if (r.error) return msg(m, /duplicate|unique/i.test(r.error.message) ? "@" + name + " is taken. Try another one." : r.error.message, true);
          try { localStorage.setItem("bag:name", JSON.stringify("@" + name)); } catch (er) {}
          A.refresh().then(redraw);
        });
    });

    // your picture: upload one (cropped to a square and shrunk), use your Google one, or remove it
    var picBox = app.querySelector(".acct-pic"), pm = app.querySelector(".acct-picmsg");
    app.querySelector(".acct-avbtn").addEventListener("click", function () { picBox.hidden = !picBox.hidden; });
    picBox.querySelector("input[type=file]").addEventListener("change", function (e) {
      var input = e.target, file = input.files && input.files[0];
      input.value = "";                                  // so picking the same picture again still counts as a change
      if (!file) return;
      var av = app.querySelector(".acct-avbtn");
      msg(pm, "Uploading your picture…");
      squareJpeg(file, 320).then(function (blob) {
        // show it right away while it uploads
        var prev = URL.createObjectURL(blob);
        av.innerHTML = '<img alt="" src="' + prev + '"><i>Edit</i>';
        var path = u.id + "/avatar-" + Date.now() + ".jpg";
        return A.client.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false }).then(function (r) {
          if (r.error) throw new Error("The upload didn't go through (" + (r.error.message || r.error.error || "storage error") + ").");
          var url = A.client.storage.from("avatars").getPublicUrl(path).data.publicUrl;
          return A.client.from("profiles").update({ avatar_url: url }).eq("id", u.id).select("avatar_url").maybeSingle();
        }).then(function (r) {
          if (r.error) throw new Error("Your picture uploaded but couldn't be saved to your profile (" + r.error.message + ").");
          if (!r.data || !r.data.avatar_url) throw new Error("Your picture uploaded but couldn't be saved to your profile.");
        });
      }).then(function () { return A.refresh(); }).then(function () { redraw(); var m2 = app.querySelector(".acct-picmsg"), b2 = app.querySelector(".acct-pic"); if (b2) b2.hidden = false; msg(m2, "Picture saved."); })
        .catch(function (er) { picBox.hidden = false; msg(pm, (er && er.message) || "Couldn't upload that picture.", true); });
    });
    var gp = picBox.querySelector(".acct-gpic");
    if (gp) gp.addEventListener("click", function () { A.client.from("profiles").update({ avatar_url: googlePic }).eq("id", u.id).then(function () { return A.refresh(); }).then(redraw); });
    var np = picBox.querySelector(".acct-nopic");
    if (np) np.addEventListener("click", function () { A.client.from("profiles").update({ avatar_url: null }).eq("id", u.id).then(function () { return A.refresh(); }).then(redraw); });

    app.querySelector(".acct-out").addEventListener("click", function () { A.signOut().then(function () { location.href = "index.html"; }); });
    if (first) return;
    app.querySelector(".acct-alerts").addEventListener("click", function () { var b = document.querySelector(".ba-bell"); if (b && !b.hidden) b.click(); else location.href = "index.html"; });

    // points, and what's public on your profile
    A.points().then(function (pt) { var el = app.querySelector(".acct-ptsn"); if (el) el.textContent = pt ? Number(pt.total).toLocaleString() : "0"; });
    [["acct-pub-scores", "scores_public"], ["acct-pub-points", "points_public"]].forEach(function (x) {
      var box = app.querySelector("." + x[0]); if (!box) return;
      box.addEventListener("change", function () {
        var upd = {}; upd[x[1]] = box.checked;
        var msg = app.querySelector(".acct-pubmsg");
        A.client.from("profiles").update(upd).eq("id", u.id).then(function (r) {
          msg.textContent = r.error ? "Couldn't save that - run supabase/schema-8.sql first." : "Saved.";
          if (r.error) box.checked = !box.checked;
          setTimeout(function () { msg.textContent = ""; }, 2000);
        });
      });
    });
    if (location.hash === "#settings") setTimeout(function () { var el = document.getElementById("settings"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 200);

    // your teams
    A.client.from("team_members").select("role, teams(id, name, logo_url, color_primary, level)").eq("user_id", u.id).then(function (r) {
      var box = app.querySelector(".acct-myteams"), rows = (r.data || []).filter(function (x) { return x.teams; });
      box.innerHTML = (rows.length ? rows.map(function (x) {
        var t = x.teams;
        return '<a class="acct-tm" href="/?dash=My+Team#dashboard" style="--tc:' + esc(t.color_primary) + '">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : '<i>' + esc(t.name.charAt(0)) + "</i>") +
          "<b>" + esc(t.name) + '</b><span>' + esc(x.role === "coach" ? "Coach / Admin" : x.role === "parent" ? "Family & Friends" : "Player") + "</span></a>";
      }).join("") : '<p class="acct-sub">You\'re not on a team yet.</p>') + '<a class="acct-btn acct-ghost acct-tmbtn" href="/?dash=My+Team#dashboard">' + (rows.length ? "All teams" : "Create or join a team") + "</a>";
    });

    // your recent game scores
    var since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    A.client.from("game_scores").select("game,day,score,extra").eq("user_id", u.id).gte("day", since).order("day", { ascending: false }).limit(20).then(function (r) {
      var box = app.querySelector(".acct-scores"), rows = (r.data || []).filter(function (x) { return x.game.indexOf("~") < 0; });
      if (!rows.length) { box.innerHTML = '<p class="acct-sub">No scores yet. <a href="games.html">Play a game</a> while you\'re signed in and your scores are saved here.</p>'; return; }
      box.innerHTML = '<table class="acct-table"><thead><tr><th>Day</th><th>Game</th><th class="num">Score</th></tr></thead><tbody>' + rows.map(function (x) {
        var ex = x.extra || {}, note = ex.record || ex.right || ex.grade || "";
        return "<tr><td>" + esc(x.day) + "</td><td>" + esc(GAMES[x.game] || x.game) + '</td><td class="num">' + esc(Number(x.score).toLocaleString()) + (note ? ' <span class="acct-note">' + esc(note) + "</span>" : "") + "</td></tr>";
      }).join("") + "</tbody></table>";
    });
  }

  // a picture cut to a centred square and shrunk to `size` pixels, as a JPEG
  function squareJpeg(file, size) {
    var bad = function () { return new Error(/hei[cf]/i.test(file.type + file.name) ? "iPhone HEIC pictures can't be read in this browser. Save it as a JPG or PNG (or take a screenshot of it) and try again." : "That file isn't a picture we can read. Try a JPG or PNG."); };
    var draw = function (src, w, h) {
      var s = Math.min(w, h), c = document.createElement("canvas");
      c.width = c.height = size;
      var g = c.getContext("2d");
      g.fillStyle = "#111"; g.fillRect(0, 0, size, size);
      g.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
      return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(bad()); }, "image/jpeg", 0.9); });
    };
    if (file.size > 25 * 1024 * 1024) return Promise.reject(new Error("That picture is over 25 MB. Try a smaller one."));
    var viaImg = function () {
      return new Promise(function (res, rej) {
        var img = new Image(), url = URL.createObjectURL(file);
        img.onload = function () { URL.revokeObjectURL(url); draw(img, img.naturalWidth, img.naturalHeight).then(res, rej); };
        img.onerror = function () { URL.revokeObjectURL(url); rej(bad()); };
        img.src = url;
      });
    };
    // createImageBitmap keeps the phone's rotation (EXIF) and reads more formats; the <img> way is the fallback
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bm) { return draw(bm, bm.width, bm.height); }, viaImg);
    }
    return viaImg();
  }
  window.BAAccountPage = { squareJpeg: squareJpeg };
})();
