/* Teams (Upload Your Stats), for high school, college, AAU and other teams.

   teams.html  your teams, create a team (name, level, school, season, logo, team colors), or join one with a code.
   team.html?id=...  one team's own dashboard, in the team's colors and logo:
     Overview     record, team averages, points for and against by game, team leaders, last games
     Players      every player's averages (sortable), and each player's page: averages, game log, trends, shooting
     Games        results and box scores; coaches add or edit a game with a box score grid (or paste it from a sheet)
     Assignments  the coach's assignments for practice or film, each tied to a stat and its chart; players mark
                  them seen and done, with a note; coaches see who has
     Manage       (coaches) team settings and colors, join codes, the roster, and the members

   Coaches create the team and keep the stats; players join with the player code, claim their roster line, and see
   their stats and assignments. Everything is in Supabase (supabase/schema-2.sql), where the database's rules decide
   who sees and changes what. Uses assets/account.js. */
(function () {
  "use strict";
  var A = window.BAAccount;
  var listApp = document.getElementById("teams-app"), teamApp = document.getElementById("team-app");
  if (!listApp && !teamApp) return;
  var root = listApp || teamApp;
  var LEVELS = ["High school", "College", "AAU / Club", "Middle school", "Rec / Adult", "Pro", "Other"];
  var POS = ["PG", "SG", "SF", "PF", "C", "G", "F", "G/F", "F/C"];
  // the box score columns (as typed), and the stats the pages show
  var BOX = [["min", "MIN"], ["fgm", "FGM"], ["fga", "FGA"], ["tpm", "3PM"], ["tpa", "3PA"], ["ftm", "FTM"], ["fta", "FTA"], ["oreb", "OREB"], ["dreb", "DREB"],
    ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tov", "TOV"], ["pf", "PF"], ["plus_minus", "+/-"]];
  var STATS = { pts: "Points", reb: "Rebounds", oreb: "Offensive rebounds", dreb: "Defensive rebounds", ast: "Assists", stl: "Steals", blk: "Blocks",
    tov: "Turnovers", pf: "Fouls", fg_pct: "Field goal %", tp_pct: "3-point %", ft_pct: "Free throw %", ts_pct: "True shooting %", efg_pct: "Effective FG %",
    tpa: "3-point attempts", fta: "Free throw attempts", ast_tov: "Assist-to-turnover ratio", min: "Minutes" };
  var PCT = { fg_pct: 1, tp_pct: 1, ft_pct: 1, ts_pct: 1, efg_pct: 1 };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function msg(el, text, bad) { if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } }
  function f1(v) { return v == null || !isFinite(v) ? "–" : (Math.round(v * 10) / 10).toFixed(1); }
  function pct(v) { return v == null || !isFinite(v) ? "–" : (v * 100).toFixed(1) + "%"; }
  function fmt(key, v) { return PCT[key] ? pct(v) : key === "ast_tov" ? (v == null || !isFinite(v) ? "–" : v.toFixed(2)) : f1(v); }
  function nice(d) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); } catch (e) { return d; } }
  function today() { return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }); }
  function hexOk(h) { return /^#[0-9a-f]{6}$/i.test(h || ""); }
  // readable text on a colour
  function ink(hex) { var n = parseInt(String(hex).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111" : "#fff"; }

  function needSignIn() {
    root.innerHTML = '<div class="acct-card tm-gate"><h2>Teams</h2><p class="acct-sub">Upload your team\'s stats and get your own team dashboard: box scores, player stats, trends, and assignments from your coach. Sign in to create or join a team.</p>' +
      '<a class="acct-btn" href="account.html">Sign in or create an account</a></div>';
  }
  if (!A || !A.configured) { root.innerHTML = '<div class="acct-card"><h2>Teams are coming soon</h2></div>'; return; }
  root.innerHTML = '<div class="acct-card acct-load">Loading&hellip;</div>';
  var started = false;
  A.ready.then(function () {
    A.onChange(function (st) {
      if (!st.user) return needSignIn();
      if (!st.profile || started) return;
      started = true;
      if (listApp) teamsList(); else teamPage(new URLSearchParams(location.search).get("id"));
    });
  }, function () { root.innerHTML = '<div class="acct-card"><h2>Couldn\'t reach Teams</h2><p class="acct-sub">Check your connection and reload the page.</p></div>'; });

  // a logo picture: squared onto a transparent canvas (keeps its whole shape), PNG
  function logoPng(file) {
    return new Promise(function (res, rej) {
      if (file.type === "image/svg+xml") return res(file);
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = 400, c = document.createElement("canvas"), k = Math.min(s / img.naturalWidth, s / img.naturalHeight);
        c.width = c.height = s;
        var w = img.naturalWidth * k, h = img.naturalHeight * k;
        c.getContext("2d").drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res(b) : rej(new Error("Couldn't read that picture.")); }, "image/png");
      };
      img.onerror = function () { rej(new Error("That file isn't a picture we can read.")); };
      img.src = url;
    });
  }
  function uploadLogo(teamId, file) {
    return logoPng(file).then(function (blob) {
      var ext = blob.type === "image/svg+xml" ? "svg" : "png", path = teamId + "/logo-" + Date.now() + "." + ext;
      return A.client.storage.from("team-logos").upload(path, blob, { contentType: blob.type || "image/png", upsert: true }).then(function (r) {
        if (r.error) throw r.error;
        return A.client.storage.from("team-logos").getPublicUrl(path).data.publicUrl;
      });
    });
  }

  // ================================================================== teams.html: your teams, create, join
  function teamsList() {
    var uid = A.user().id;
    A.client.from("team_members").select("role, teams(id, name, short_name, level, school, season, logo_url, color_primary, color_secondary)").eq("user_id", uid).then(function (r) {
      var mine = (r.data || []).filter(function (x) { return x.teams; });
      root.innerHTML =
        '<div class="tm-intro"><h1>Teams</h1><p>Your team\'s own stats dashboard: box scores, player stats and trends, in your team\'s colors and logo. ' +
          'Coaches create the team and keep the stats. Players join with the team\'s code to see their stats and their coach\'s assignments.</p></div>' +
        '<div class="tm-cards">' + mine.map(function (x) {
          var t = x.teams;
          return '<a class="tm-card" href="team.html?id=' + esc(t.id) + '" style="--tc:' + esc(t.color_primary) + ";--tc2:" + esc(t.color_secondary) + '">' +
            '<span class="tm-logo">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : "<i>" + esc((t.short_name || t.name).slice(0, 3)) + "</i>") + "</span>" +
            "<b>" + esc(t.name) + "</b><span>" + esc([t.level, t.season].filter(Boolean).join(" · ")) + '</span><em>' + (x.role === "coach" ? "Coach" : "Player") + "</em></a>";
        }).join("") + "</div>" +
        '<div class="acct-grid">' +
          '<div class="acct-card"><h3>Join a team</h3><p class="acct-sub">Got a code from your coach? Type it here.</p>' +
            '<form class="acct-form tm-join"><label>Team code<input name="code" maxlength="8" autocapitalize="characters" spellcheck="false" placeholder="e.g. 4F9K2A"></label>' +
            '<button class="acct-btn" type="submit">Join</button><p class="acct-msg"></p></form></div>' +
          '<div class="acct-card"><h3>Create a team</h3><p class="acct-sub">For coaches (or a team manager). You\'ll get codes to invite your players and other coaches.</p>' +
            '<button type="button" class="acct-btn tm-new">Create a team</button></div>' +
        "</div>" +
        '<div class="acct-card tm-create" hidden></div>';
      var jf = root.querySelector(".tm-join");
      jf.addEventListener("submit", function (e) {
        e.preventDefault();
        var m = jf.querySelector(".acct-msg"), code = jf.code.value.trim().toUpperCase();
        if (code.length < 6) return msg(m, "Codes are 6 or 8 letters and numbers.", true);
        msg(m, "Joining…");
        A.client.rpc("join_team", { code: code }).then(function (r) {
          if (r.error) return msg(m, r.error.message, true);
          location.href = "team.html?id=" + r.data.team_id;
        });
      });
      root.querySelector(".tm-new").addEventListener("click", function () { var box = root.querySelector(".tm-create"); box.hidden = false; teamForm(box, null); box.scrollIntoView({ behavior: "smooth", block: "start" }); });
    });
  }

  // the team form (create, or a coach's settings): name, short name, level, school, city, season, colors, logo, public
  function teamForm(box, t, onSaved) {
    var c1 = t ? t.color_primary : "#7A1F2B", c2 = t ? t.color_secondary : "#F2C94C", logoFile = null, logoUrl = t ? t.logo_url : null;
    box.innerHTML = '<h3>' + (t ? "Team settings" : "Create your team") + "</h3>" +
      '<div class="tm-formgrid"><form class="acct-form tm-form" novalidate>' +
        '<label>Team name<input name="name" maxlength="60" required value="' + esc(t ? t.name : "") + '" placeholder="e.g. Boston College High School"></label>' +
        '<div class="tm-two"><label>Short name <span class="acct-opt">(on scoreboards)</span><input name="short_name" maxlength="6" value="' + esc(t ? t.short_name || "" : "") + '" placeholder="BCH"></label>' +
          '<label>Level<select name="level">' + LEVELS.map(function (l) { return "<option" + ((t ? t.level : "High school") === l ? " selected" : "") + ">" + l + "</option>"; }).join("") + "</select></label></div>" +
        '<div class="tm-two"><label>School or club <span class="acct-opt">(optional)</span><input name="school" maxlength="80" value="' + esc(t ? t.school || "" : "") + '"></label>' +
          '<label>City <span class="acct-opt">(optional)</span><input name="city" maxlength="60" value="' + esc(t ? t.city || "" : "") + '" placeholder="Boston, MA"></label></div>' +
        '<label>Season<input name="season" maxlength="20" value="' + esc(t ? t.season || "" : seasonNow()) + '"></label>' +
        '<div class="tm-two"><label>Main color<span class="tm-color"><input type="color" name="c1" value="' + esc(c1) + '"><input name="c1t" maxlength="7" value="' + esc(c1) + '"></span></label>' +
          '<label>Second color<span class="tm-color"><input type="color" name="c2" value="' + esc(c2) + '"><input name="c2t" maxlength="7" value="' + esc(c2) + '"></span></label></div>' +
        '<label>Logo <span class="acct-opt">(PNG with a clear background looks best)</span><input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label>' +
        (t ? '<label class="tm-check"><input type="checkbox" name="pub"' + (t.is_public ? " checked" : "") + '> Show the team\'s name and logo on members\' public profiles</label>' : "") +
        '<button class="acct-btn" type="submit">' + (t ? "Save team" : "Create team") + '</button><p class="acct-msg"></p>' +
      "</form>" +
      '<div class="tm-preview"><span class="acct-note">Preview</span><div class="tm-prevcard"><span class="tm-logo"></span><b></b><span class="tm-prevsub"></span><em>8-2</em></div></div></div>';
    var f = box.querySelector("form"), m = f.querySelector(".acct-msg"), prev = box.querySelector(".tm-prevcard");
    var paint = function () {
      prev.style.setProperty("--tc", c1); prev.style.setProperty("--tc2", c2);
      prev.querySelector("b").textContent = f.name.value || "Your team";
      prev.querySelector(".tm-prevsub").textContent = [f.level.value, f.season.value].filter(Boolean).join(" · ");
      var lg = prev.querySelector(".tm-logo");
      lg.innerHTML = logoUrl ? '<img alt="" src="' + esc(logoUrl) + '">' : "<i>" + esc((f.short_name.value || f.name.value || "TM").slice(0, 3).toUpperCase()) + "</i>";
    };
    [["c1", "c1t"], ["c2", "c2t"]].forEach(function (pr, i) {
      f[pr[0]].addEventListener("input", function () { f[pr[1]].value = f[pr[0]].value; if (i) c2 = f[pr[0]].value; else c1 = f[pr[0]].value; paint(); });
      f[pr[1]].addEventListener("input", function () { var v = f[pr[1]].value.trim(); if (v.charAt(0) !== "#") v = "#" + v; if (hexOk(v)) { f[pr[0]].value = v; if (i) c2 = v; else c1 = v; paint(); } });
    });
    ["name", "short_name", "level", "season"].forEach(function (k) { f[k].addEventListener("input", paint); });
    f.logo.addEventListener("change", function () { logoFile = f.logo.files[0] || null; if (logoFile) { logoUrl = URL.createObjectURL(logoFile); paint(); } });
    paint();
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = f.name.value.trim();
      if (name.length < 2) return msg(m, "Type the team's name.", true);
      if (!hexOk(c1) || !hexOk(c2)) return msg(m, "Colors need to look like #7A1F2B.", true);
      var row = { name: name, short_name: f.short_name.value.trim().toUpperCase() || null, level: f.level.value, school: f.school.value.trim() || null,
        city: f.city.value.trim() || null, season: f.season.value.trim() || null, color_primary: c1.toUpperCase(), color_secondary: c2.toUpperCase() };
      if (t) row.is_public = !!f.pub.checked;
      msg(m, t ? "Saving…" : "Creating your team…");
      var q = t ? A.client.from("teams").update(row).eq("id", t.id).select().single() : A.client.from("teams").insert(row).select().single();
      q.then(function (r) {
        if (r.error) throw r.error;
        var saved = r.data;
        if (!logoFile) return saved;
        msg(m, "Uploading the logo…");
        return uploadLogo(saved.id, logoFile).then(function (url) {
          return A.client.from("teams").update({ logo_url: url }).eq("id", saved.id).select().single().then(function (r2) { return r2.data || saved; });
        });
      }).then(function (saved) {
        if (onSaved) onSaved(saved); else location.href = "team.html?id=" + saved.id + "#manage";
      }).catch(function (er) { msg(m, (er && er.message) || "Couldn't save the team.", true); });
    });
  }
  function seasonNow() { var d = new Date(), y = d.getFullYear(); return d.getMonth() >= 7 ? y + "-" + String(y + 1).slice(2) : (y - 1) + "-" + String(y).slice(2); }

  // ================================================================== team.html: one team's dashboard
  var T = null;   // everything about the open team
  function teamPage(id) {
    if (!id) { location.href = "teams.html"; return; }
    var c = A.client, uid = A.user().id;
    Promise.all([
      c.from("teams").select("*").eq("id", id).maybeSingle(),
      c.from("team_members").select("role").eq("team_id", id).eq("user_id", uid).maybeSingle(),
      c.from("team_players").select("*").eq("team_id", id).order("number", { ascending: true }),
      c.from("team_games").select("*").eq("team_id", id).order("played_on", { ascending: true }),
      c.from("player_game_stats").select("*").eq("team_id", id),
      c.from("team_assignments").select("*").eq("team_id", id).order("created_at", { ascending: false }),
      c.from("assignment_status").select("*").eq("user_id", uid),
      c.rpc("team_people", { t: id })
    ]).then(function (r) {
      if (!r[0].data) { root.innerHTML = '<div class="acct-card"><h2>Team not found</h2><p class="acct-sub">You may not be on this team. <a href="teams.html">Your teams</a></p></div>'; return; }
      T = { team: r[0].data, role: r[1].data ? r[1].data.role : (A.isAdmin() ? "coach" : null), players: r[2].data || [], games: r[3].data || [],
        stats: r[4].data || [], assignments: r[5].data || [], myStatus: r[6].data || [], people: r[7].data || [], allStatus: [] };
      T.coach = T.role === "coach";
      T.me = T.players.filter(function (p) { return p.user_id === uid; })[0] || null;
      var go = function () { shell(); tab((location.hash || "#overview").slice(1)); };
      if (T.coach && T.assignments.length) {
        c.from("assignment_status").select("*").in("assignment_id", T.assignments.map(function (a) { return a.id; })).then(function (s) { T.allStatus = s.data || []; go(); });
      } else go();
    });
  }
  function reload(tabName) { started = true; location.hash = tabName || location.hash; teamPage(T.team.id); }

  // ------------------------------------------------------------ the numbers
  function line(s) {                                       // one box score line, with the made-up stats
    var o = {}; BOX.forEach(function (b) { o[b[0]] = Number(s[b[0]] || 0); });
    o.pts = Number(s.pts || 0); o.reb = o.oreb + o.dreb; o.started = s.started;
    return o;
  }
  function rates(t) {                                      // from totals: the percentages and ratios
    t.fg_pct = t.fga ? t.fgm / t.fga : null; t.tp_pct = t.tpa ? t.tpm / t.tpa : null; t.ft_pct = t.fta ? t.ftm / t.fta : null;
    t.ts_pct = t.fga + t.fta ? t.pts / (2 * (t.fga + 0.44 * t.fta)) : null; t.efg_pct = t.fga ? (t.fgm + 0.5 * t.tpm) / t.fga : null;
    t.ast_tov = t.tov ? t.ast / t.tov : (t.ast ? t.ast : null);
    return t;
  }
  function totals(rows) {
    var t = { gp: rows.length, pts: 0, reb: 0 }; BOX.forEach(function (b) { t[b[0]] = 0; });
    rows.forEach(function (s) { var l = line(s); Object.keys(l).forEach(function (k) { if (typeof l[k] === "number") t[k] = (t[k] || 0) + l[k]; }); });
    return rates(t);
  }
  function perGame(t) {                                    // per-game averages of the counting stats
    var g = Object.assign({}, t), n = t.gp || 1;
    ["pts", "reb", "oreb", "dreb", "ast", "stl", "blk", "tov", "pf", "min", "fgm", "fga", "tpm", "tpa", "ftm", "fta", "plus_minus"].forEach(function (k) { g[k] = t[k] / n; });
    return g;
  }
  function playerRows(pid) { return T.stats.filter(function (s) { return s.player_id === pid; }); }
  function gameRows(gid) { return T.stats.filter(function (s) { return s.game_id === gid; }); }
  function gameScore(g) { return g.team_score != null ? g.team_score : gameRows(g.id).reduce(function (a, s) { return a + Number(s.pts || 0); }, 0); }
  function result(g) { var us = gameScore(g), them = g.opp_score; if (them == null || g.kind === "Practice") return ""; return us > them ? "W" : us < them ? "L" : "T"; }
  function record() {
    var w = 0, l = 0; T.games.forEach(function (g) { var r = result(g); if (r === "W") w++; else if (r === "L") l++; });
    return w + "-" + l;
  }
  function playerName(pid) { var p = T.players.filter(function (x) { return x.id === pid; })[0]; return p ? p.name : "?"; }
  // a stat's value in each game (team total, or one player's), oldest game first
  function series(key, pid) {
    return T.games.filter(function (g) { return g.kind !== "Practice"; }).map(function (g) {
      var rows = gameRows(g.id).filter(function (s) { return !pid || s.player_id === pid; });
      if (pid && !rows.length) return null;
      var t = totals(rows);
      var v = key === "pts" && !pid ? gameScore(g) : PCT[key] || key === "ast_tov" ? t[key] : t[key];
      return { label: nice(g.played_on), opp: g.opponent, v: v == null ? null : Number(v) };
    }).filter(Boolean);
  }

  // ------------------------------------------------------------ charts (SVG)
  function lineChart(pts, opts) {
    opts = opts || {};
    var vals = pts.map(function (p) { return p.v; }).filter(function (v) { return v != null; });
    if (vals.length < 1) return '<p class="acct-sub">Not enough games yet.</p>';
    var W = 760, H = 220, L = 34, R = 26, Tp = 14, B = 28, mx = Math.max.apply(null, vals.concat(opts.alt ? opts.alt.map(function (p) { return p.v || 0; }) : [])), mn = 0;
    if (PCT[opts.key]) mx = Math.max(mx, 0.6);
    mx = mx || 1;
    var x = function (i) { return L + (pts.length === 1 ? (W - L - R) / 2 : i / (pts.length - 1) * (W - L - R)); };
    var y = function (v) { return Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - B); };
    var path = function (arr) { var d = "", first = true; arr.forEach(function (p, i) { if (p.v == null) { first = true; return; } d += (first ? "M" : " L") + x(i).toFixed(1) + " " + y(p.v).toFixed(1); first = false; }); return d; };
    var grid = [0, 0.5, 1].map(function (f) { var v = mn + (mx - mn) * f; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" class="ax" text-anchor="end">' + (PCT[opts.key] ? Math.round(v * 100) + "%" : Math.round(v)) + "</text>"; }).join("");
    var every = Math.ceil(pts.length / 8);
    var labels = pts.map(function (p, i) { return i % every && i !== pts.length - 1 ? "" : '<text x="' + x(i) + '" y="' + (H - 8) + '" class="ax" text-anchor="' + (i === pts.length - 1 && pts.length > 1 ? "end" : i === 0 && pts.length > 1 ? "start" : "middle") + '">' + esc(p.label) + "</text>"; }).join("");
    var dots = pts.map(function (p, i) { return p.v == null ? "" : '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="3.5" class="d"><title>' + esc(p.label + (p.opp ? " vs " + p.opp : "") + ": " + fmt(opts.key || "", p.v)) + "</title></circle>"; }).join("");
    var alt = opts.alt ? '<path d="' + path(opts.alt) + '" class="l2"/>' + opts.alt.map(function (p, i) { return p.v == null ? "" : '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="3" class="d2"><title>' + esc(p.label + ": " + p.v) + "</title></circle>"; }).join("") : "";
    var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    return '<svg class="tm-chart" viewBox="0 0 ' + W + " " + H + '" role="img">' + grid +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(avg) + '" y2="' + y(avg) + '" class="avg"/>' + alt + '<path d="' + path(pts) + '" class="l"/>' + dots + labels + "</svg>" +
      (opts.legend ? '<p class="tm-legend">' + opts.legend + "</p>" : "");
  }
  function barList(rows, key) {                           // leaders: horizontal bars
    var mx = Math.max.apply(null, rows.map(function (r) { return r.v || 0; }).concat([PCT[key] ? 0.01 : 1]));
    return '<table class="acct-table tm-bars">' + rows.map(function (r) {
      return "<tr><td>" + r.label + '</td><td class="num">' + fmt(key, r.v) + '</td><td class="bar"><i style="width:' + Math.max(2, Math.round((r.v || 0) / mx * 100)) + '%"></i></td></tr>';
    }).join("") + "</table>";
  }

  // ------------------------------------------------------------ the page frame: header and tabs
  function shell() {
    var t = T.team, c1 = t.color_primary, c2 = t.color_secondary;
    document.title = t.name + " - Bradley Analytics";
    root.style.setProperty("--tc", c1); root.style.setProperty("--tc2", c2); root.style.setProperty("--tci", ink(c1));
    var tabs = [["overview", "Overview"], ["players", "Players"], ["games", "Games"], ["assignments", "Assignments"]].concat(T.coach ? [["manage", "Manage"]] : []);
    var todo = T.assignments.filter(function (a) { var s = T.myStatus.filter(function (x) { return x.assignment_id === a.id; })[0]; return !(s && s.done_at); }).length;
    root.innerHTML =
      '<div class="tm-head">' +
        '<span class="tm-logo big">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : "<i>" + esc((t.short_name || t.name).slice(0, 3)) + "</i>") + "</span>" +
        '<div class="tm-title"><h1>' + esc(t.name) + '</h1><p>' + esc([t.level, t.school && t.school !== t.name ? t.school : "", t.city, t.season].filter(Boolean).join(" · ")) + "</p></div>" +
        '<div class="tm-rec"><b>' + record() + '</b><span>record</span></div>' +
        '<span class="tm-role">' + (T.coach ? "Coach view" : "Player view") + "</span>" +
      "</div>" +
      '<nav class="tm-tabs">' + tabs.map(function (x) { return '<a href="#' + x[0] + '" data-t="' + x[0] + '">' + x[1] + (x[0] === "assignments" && todo && !T.coach ? ' <i class="tm-badge">' + todo + "</i>" : "") + "</a>"; }).join("") + "</nav>" +
      '<div class="tm-body"></div>';
    root.querySelectorAll(".tm-tabs a").forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); history.replaceState(null, "", "#" + a.getAttribute("data-t")); tab(a.getAttribute("data-t")); }); });
  }
  function tab(name) {
    var parts = String(name || "overview").split("/"), body = root.querySelector(".tm-body");
    root.querySelectorAll(".tm-tabs a").forEach(function (a) { a.classList.toggle("on", a.getAttribute("data-t") === parts[0]); });
    ({ overview: overview, players: players, games: games, assignments: assignments, manage: T.coach ? manage : overview }[parts[0]] || overview)(body, parts[1]);
    window.scrollTo({ top: 0 });
  }
  function emptyNote(body) {
    body.innerHTML = '<div class="acct-card tm-empty"><h2>No games yet</h2><p class="acct-sub">' + (T.coach ?
      "Start by adding your roster (Manage), then add your first game and its box score (Games). Every chart here fills in from those." :
      "Your coach hasn't added any games yet. Your stats show up here as soon as they do.") + "</p>" +
      (T.coach ? '<a class="acct-btn" href="#manage" data-go="manage">Add your roster</a> <a class="acct-btn acct-ghost" href="#games/new" data-go="games/new">Add a game</a>' : "") + "</div>";
    body.querySelectorAll("[data-go]").forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); history.replaceState(null, "", "#" + a.getAttribute("data-go")); tab(a.getAttribute("data-go")); }); });
  }

  // ------------------------------------------------------------ Overview
  function overview(body) {
    var played = T.games.filter(function (g) { return g.kind !== "Practice"; });
    if (!played.length) return emptyNote(body);
    var all = totals(T.stats), n = played.length;
    var pf = played.reduce(function (a, g) { return a + gameScore(g); }, 0) / n;
    var withOpp = played.filter(function (g) { return g.opp_score != null; });
    var pa = withOpp.length ? withOpp.reduce(function (a, g) { return a + g.opp_score; }, 0) / withOpp.length : null;
    var kp = [["Points", f1(pf)], ["Allowed", f1(pa)], ["Margin", pa == null ? "–" : (pf - pa > 0 ? "+" : "") + f1(pf - pa)], ["FG%", pct(all.fg_pct)], ["3P%", pct(all.tp_pct)],
      ["FT%", pct(all.ft_pct)], ["Rebounds", f1(all.reb / n)], ["Assists", f1(all.ast / n)], ["Turnovers", f1(all.tov / n)], ["Steals", f1(all.stl / n)]];
    var leaders = ["pts", "reb", "ast", "stl", "blk", "tpm"].map(function (k) {
      var best = T.players.map(function (p) { var rows = playerRows(p.id); return { p: p, v: rows.length ? totals(rows)[k] / rows.length : null }; })
        .filter(function (x) { return x.v != null; }).sort(function (a, b) { return b.v - a.v; })[0];
      return best ? '<div class="tm-leader"><span>' + esc({ pts: "Points", reb: "Rebounds", ast: "Assists", stl: "Steals", blk: "Blocks", tpm: "3-pointers" }[k]) + '</span><b>' + f1(best.v) +
        '</b><a href="#players/' + esc(best.p.id) + '" data-go="players/' + esc(best.p.id) + '">' + esc(best.p.name) + (best.p.number ? " #" + esc(best.p.number) : "") + "</a></div>" : "";
    }).join("");
    var forP = series("pts"), against = played.map(function (g) { return { label: nice(g.played_on), v: g.opp_score }; });
    var last = played.slice(-5).reverse();
    body.innerHTML =
      '<div class="tm-kpis">' + kp.map(function (k) { return '<div class="tm-kpi"><b>' + k[1] + "</b><span>" + k[0] + (/Points|Allowed|Rebounds|Assists|Turnovers|Steals/.test(k[0]) ? " per game" : "") + "</span></div>"; }).join("") + "</div>" +
      '<div class="acct-card"><h3>Points for and against</h3>' + lineChart(forP, { key: "pts", alt: against, legend: '<i class="a"></i> your points <i class="b"></i> opponent <i class="c"></i> your average' }) + "</div>" +
      '<div class="acct-grid"><div class="acct-card"><h3>Team leaders <span class="acct-note">per game</span></h3><div class="tm-leaders">' + leaders + "</div></div>" +
      '<div class="acct-card"><h3>Last games</h3><table class="acct-table">' + last.map(function (g) {
        var r = result(g);
        return '<tr class="tm-click" data-go="games/' + esc(g.id) + '"><td>' + esc(nice(g.played_on)) + "</td><td>" + (g.site === "Away" ? "@ " : "vs ") + esc(g.opponent) + '</td><td class="num"><b class="tm-r ' + r + '">' + r + "</b> " + gameScore(g) + (g.opp_score != null ? "-" + g.opp_score : "") + "</td></tr>";
      }).join("") + "</table></div></div>";
    wireGo(body);
  }
  function wireGo(body) {
    body.querySelectorAll("[data-go]").forEach(function (a) {
      a.addEventListener("click", function (e) { e.preventDefault(); var to = a.getAttribute("data-go"); history.replaceState(null, "", "#" + to); tab(to); });
    });
  }

  // ------------------------------------------------------------ Players
  var sortKey = "pts";
  function players(body, pid) {
    if (pid) return player(body, pid);
    var cols = [["gp", "GP"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tov", "TOV"], ["fg_pct", "FG%"], ["tp_pct", "3P%"], ["ft_pct", "FT%"], ["ts_pct", "TS%"]];
    var rows = T.players.map(function (p) { var r = playerRows(p.id); return { p: p, s: r.length ? perGame(totals(r)) : null }; });
    rows.sort(function (a, b) { var av = a.s ? a.s[sortKey] : -1, bv = b.s ? b.s[sortKey] : -1; return (bv == null ? -1 : bv) - (av == null ? -1 : av); });
    body.innerHTML = '<div class="acct-card"><h3>Player stats <span class="acct-note">per game · click a column to sort, a player for his page</span></h3>' +
      (T.players.length ? '<div class="tm-scroll"><table class="acct-table tm-stats"><thead><tr><th>Player</th>' + cols.map(function (c) { return '<th class="num' + (c[0] === sortKey ? " on" : "") + '" data-k="' + c[0] + '">' + c[1] + "</th>"; }).join("") + "</tr></thead><tbody>" +
        rows.map(function (x) {
          var p = x.p, s = x.s;
          return '<tr class="tm-click' + (T.me && T.me.id === p.id ? " me" : "") + '" data-go="players/' + esc(p.id) + '"><td><span class="tm-num">' + esc(p.number || "") + "</span>" + esc(p.name) + (p.position ? ' <span class="acct-note">' + esc(p.position) + "</span>" : "") + "</td>" +
            cols.map(function (c) { return '<td class="num">' + (!s ? "–" : c[0] === "gp" ? s.gp : fmt(c[0], s[c[0]])) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>" : '<p class="acct-sub">No players on the roster yet.' + (T.coach ? ' Add them under <a href="#manage" data-go="manage">Manage</a>.' : "") + "</p>") + "</div>";
    body.querySelectorAll("th[data-k]").forEach(function (th) { th.addEventListener("click", function () { sortKey = th.getAttribute("data-k"); players(body); }); });
    wireGo(body);
  }
  function player(body, pid) {
    var p = T.players.filter(function (x) { return x.id === pid; })[0];
    if (!p) return players(body);
    var rows = playerRows(pid), t = totals(rows), g = perGame(t);
    var linked = T.people.filter(function (x) { return x.user_id === p.user_id; })[0];
    var log = T.games.map(function (gm) { var s = rows.filter(function (r) { return r.game_id === gm.id; })[0]; return s ? { g: gm, s: line(s) } : null; }).filter(Boolean).reverse();
    var mineToClaim = T.role === "player" && !p.user_id && !T.me;
    var asg = T.assignments.filter(function (a) { return a.player_id === pid; });
    body.innerHTML =
      '<a class="acct-mini tm-back" href="#players" data-go="players">&larr; All players</a>' +
      '<div class="acct-card tm-phead"><span class="tm-jersey">' + esc(p.number || "–") + '</span><div><h2>' + esc(p.name) + "</h2><p class=\"acct-sub\">" +
        esc([p.position, p.height, p.grad_year ? "Class of " + p.grad_year : ""].filter(Boolean).join(" · ")) +
        (linked && linked.username ? ' · <a href="profile.html?u=' + encodeURIComponent(linked.username) + '">@' + esc(linked.username) + "</a>" : "") + "</p></div>" +
        (mineToClaim ? '<button type="button" class="acct-btn tm-claim">This is me</button>' : "") + "</div>" +
      (rows.length ? '<div class="tm-kpis">' + [["PTS", f1(g.pts)], ["REB", f1(g.reb)], ["AST", f1(g.ast)], ["STL", f1(g.stl)], ["BLK", f1(g.blk)], ["TOV", f1(g.tov)],
        ["FG%", pct(t.fg_pct)], ["3P%", pct(t.tp_pct)], ["FT%", pct(t.ft_pct)], ["TS%", pct(t.ts_pct)]].map(function (k) { return '<div class="tm-kpi"><b>' + k[1] + "</b><span>" + k[0] + "</span></div>"; }).join("") + "</div>" +
        '<div class="acct-card"><h3>Trend <select class="tm-trend">' + Object.keys(STATS).map(function (k) { return '<option value="' + k + '"' + (k === "pts" ? " selected" : "") + ">" + STATS[k] + "</option>"; }).join("") +
          '</select></h3><div class="tm-trendbox"></div></div>' +
        '<div class="acct-grid"><div class="acct-card"><h3>Shooting</h3>' + barList([
          { label: "Field goals " + t.fgm + "/" + t.fga, v: t.fg_pct }, { label: "3-pointers " + t.tpm + "/" + t.tpa, v: t.tp_pct }, { label: "Free throws " + t.ftm + "/" + t.fta, v: t.ft_pct },
          { label: "True shooting", v: t.ts_pct }, { label: "Effective FG", v: t.efg_pct }], "fg_pct") + "</div>" +
        '<div class="acct-card"><h3>Season totals</h3><div class="tm-tot">' + [["Games", t.gp], ["Starts", rows.filter(function (r) { return r.started; }).length], ["Points", t.pts], ["Rebounds", t.reb],
          ["Assists", t.ast], ["Steals", t.stl], ["Blocks", t.blk], ["Turnovers", t.tov]].map(function (k) { return "<div><b>" + k[1] + "</b><span>" + k[0] + "</span></div>"; }).join("") + "</div></div></div>" +
        '<div class="acct-card"><h3>Game log</h3><div class="tm-scroll"><table class="acct-table tm-stats"><thead><tr><th>Date</th><th>Opponent</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">TOV</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">+/-</th></tr></thead><tbody>' +
          log.map(function (x) { var s = x.s; return '<tr class="tm-click" data-go="games/' + esc(x.g.id) + '"><td>' + esc(nice(x.g.played_on)) + "</td><td>" + (x.g.site === "Away" ? "@ " : "vs ") + esc(x.g.opponent) + ' <b class="tm-r ' + result(x.g) + '">' + result(x.g) + "</b></td>" +
            ["min", "pts", "reb", "ast", "stl", "blk", "tov"].map(function (k) { return '<td class="num">' + (s[k] || 0) + "</td>"; }).join("") +
            '<td class="num">' + s.fgm + "-" + s.fga + '</td><td class="num">' + s.tpm + "-" + s.tpa + '</td><td class="num">' + s.ftm + "-" + s.fta + '</td><td class="num">' + (x.s.plus_minus || x.s.plus_minus === 0 ? (x.s.plus_minus > 0 ? "+" : "") + x.s.plus_minus : "–") + "</td></tr>"; }).join("") +
        "</tbody></table></div></div>" : '<div class="acct-card"><p class="acct-sub">No games played yet.</p></div>') +
      (asg.length ? '<div class="acct-card"><h3>Assignments for ' + esc(p.name.split(" ")[0]) + "</h3>" + asg.map(function (a) { return '<p><a href="#assignments" data-go="assignments">' + esc(a.title) + "</a></p>"; }).join("") + "</div>" : "");
    var tb = body.querySelector(".tm-trendbox");
    if (tb) {
      var draw = function (k) { tb.innerHTML = lineChart(series(k, pid), { key: k, legend: '<i class="a"></i> ' + esc(STATS[k]) + ' by game <i class="c"></i> his average' }); };
      draw("pts"); body.querySelector(".tm-trend").addEventListener("change", function (e) { draw(e.target.value); });
    }
    var cl = body.querySelector(".tm-claim");
    if (cl) cl.addEventListener("click", function () { A.client.rpc("claim_player", { p: pid }).then(function (r) { if (r.error) alert(r.error.message); else reload("players/" + pid); }); });
    wireGo(body);
  }

  // ------------------------------------------------------------ Games
  function games(body, gid) {
    if (gid === "new") return gameForm(body, null);
    if (gid && gid.indexOf("edit:") === 0) return gameForm(body, T.games.filter(function (g) { return g.id === gid.slice(5); })[0]);
    if (gid) return boxScore(body, gid);
    body.innerHTML = '<div class="acct-card"><h3>Games ' + (T.coach ? '<a class="acct-btn tm-add" href="#games/new" data-go="games/new">+ Add a game</a>' : "") + "</h3>" +
      (T.games.length ? '<table class="acct-table">' + T.games.slice().reverse().map(function (g) {
        var r = result(g);
        return '<tr class="tm-click" data-go="games/' + esc(g.id) + '"><td>' + esc(nice(g.played_on)) + "</td><td>" + (g.site === "Away" ? "@ " : g.site === "Neutral" ? "vs " : "vs ") + esc(g.opponent) +
          (g.kind !== "Game" ? ' <span class="acct-note">' + esc(g.kind) + "</span>" : "") + '</td><td class="num">' + (r ? '<b class="tm-r ' + r + '">' + r + "</b> " : "") + gameScore(g) + (g.opp_score != null ? "-" + g.opp_score : "") + "</td></tr>";
      }).join("") + "</table>" : '<p class="acct-sub">No games yet.</p>') + "</div>";
    wireGo(body);
  }
  function boxScore(body, gid) {
    var g = T.games.filter(function (x) { return x.id === gid; })[0];
    if (!g) return games(body);
    var rows = gameRows(gid).map(function (s) { return { p: s.player_id, s: line(s) }; }).sort(function (a, b) { return (b.s.started - a.s.started) || b.s.pts - a.s.pts; });
    var tot = totals(gameRows(gid)), r = result(g);
    body.innerHTML = '<a class="acct-mini tm-back" href="#games" data-go="games">&larr; All games</a>' +
      '<div class="acct-card"><div class="tm-score"><div><b>' + esc(T.team.short_name || T.team.name) + "</b><span>" + gameScore(g) + "</span></div><em>" + (r ? '<b class="tm-r ' + r + '">' + r + "</b>" : esc(g.kind)) +
        "<small>" + esc(nice(g.played_on)) + " · " + esc(g.site) + "</small></em><div><b>" + esc(g.opponent) + "</b><span>" + (g.opp_score == null ? "–" : g.opp_score) + "</span></div></div>" +
        (g.notes ? '<p class="acct-sub tm-notes">' + esc(g.notes) + "</p>" : "") +
        (T.coach ? '<p class="tm-acts"><a class="acct-btn acct-ghost" href="#games/edit:' + esc(g.id) + '" data-go="games/edit:' + esc(g.id) + '">Edit game</a> <button type="button" class="acct-link tm-del">Delete game</button></p>' : "") + "</div>" +
      '<div class="acct-card"><h3>Box score</h3><div class="tm-scroll"><table class="acct-table tm-stats"><thead><tr><th>Player</th><th class="num">MIN</th><th class="num">PTS</th><th class="num">FG</th><th class="num">3P</th><th class="num">FT</th><th class="num">OREB</th><th class="num">DREB</th><th class="num">REB</th><th class="num">AST</th><th class="num">STL</th><th class="num">BLK</th><th class="num">TOV</th><th class="num">PF</th><th class="num">+/-</th></tr></thead><tbody>' +
        rows.map(function (x) { var s = x.s; return '<tr class="tm-click" data-go="players/' + esc(x.p) + '"><td>' + esc(playerName(x.p)) + (s.started ? ' <span class="acct-note">starter</span>' : "") + "</td>" +
          [s.min, s.pts, s.fgm + "-" + s.fga, s.tpm + "-" + s.tpa, s.ftm + "-" + s.fta, s.oreb, s.dreb, s.reb, s.ast, s.stl, s.blk, s.tov, s.pf, s.plus_minus == null ? "–" : (s.plus_minus > 0 ? "+" : "") + s.plus_minus]
            .map(function (v) { return '<td class="num">' + esc(v) + "</td>"; }).join("") + "</tr>"; }).join("") +
        '<tr class="tm-total"><td>Team</td><td class="num">' + Math.round(tot.min) + '</td><td class="num">' + tot.pts + '</td><td class="num">' + tot.fgm + "-" + tot.fga + '</td><td class="num">' + tot.tpm + "-" + tot.tpa + '</td><td class="num">' + tot.ftm + "-" + tot.fta +
          '</td><td class="num">' + tot.oreb + '</td><td class="num">' + tot.dreb + '</td><td class="num">' + tot.reb + '</td><td class="num">' + tot.ast + '</td><td class="num">' + tot.stl + '</td><td class="num">' + tot.blk + '</td><td class="num">' + tot.tov + '</td><td class="num">' + tot.pf + "</td><td></td></tr>" +
      "</tbody></table></div><p class=\"acct-note\">FG " + pct(tot.fg_pct) + " · 3P " + pct(tot.tp_pct) + " · FT " + pct(tot.ft_pct) + " · TS " + pct(tot.ts_pct) + "</p></div>";
    var del = body.querySelector(".tm-del");
    if (del) del.addEventListener("click", function () { if (confirm("Delete this game and its box score? This can't be undone.")) A.client.from("team_games").delete().eq("id", gid).then(function () { reload("games"); }); });
    wireGo(body);
  }

  // the coach's game form: the game, then a box score grid for every active player (blank lines = didn't play)
  function gameForm(body, g) {
    if (!T.coach) return games(body);
    var roster = T.players.filter(function (p) { return p.active || (g && gameRows(g.id).some(function (s) { return s.player_id === p.id; })); });
    var have = {}; if (g) gameRows(g.id).forEach(function (s) { have[s.player_id] = s; });
    body.innerHTML = '<a class="acct-mini tm-back" href="#games" data-go="games">&larr; All games</a>' +
      '<div class="acct-card"><h3>' + (g ? "Edit game" : "Add a game") + '</h3><form class="acct-form tm-gform" novalidate>' +
        '<div class="tm-four"><label>Date<input type="date" name="played_on" value="' + esc(g ? g.played_on : today()) + '" required></label>' +
          '<label>Opponent<input name="opponent" maxlength="60" value="' + esc(g ? g.opponent : "") + '" required placeholder="e.g. Xaverian"></label>' +
          '<label>Where<select name="site">' + ["Home", "Away", "Neutral"].map(function (s) { return "<option" + (g && g.site === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label>" +
          '<label>Type<select name="kind">' + ["Game", "Scrimmage", "Tournament", "Playoff", "Practice"].map(function (s) { return "<option" + (g && g.kind === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + "</select></label></div>" +
        '<div class="tm-four"><label>Your score <span class="acct-opt">(blank = add up the box score)</span><input type="number" name="team_score" min="0" max="300" value="' + esc(g && g.team_score != null ? g.team_score : "") + '"></label>' +
          '<label>Their score<input type="number" name="opp_score" min="0" max="300" value="' + esc(g && g.opp_score != null ? g.opp_score : "") + '"></label>' +
          '<label class="tm-span2">Notes <span class="acct-opt">(optional)</span><input name="notes" maxlength="500" value="' + esc(g ? g.notes || "" : "") + '"></label></div>' +
        '<h3 class="tm-gap">Box score <button type="button" class="acct-link tm-pastebtn">Paste from a spreadsheet</button></h3>' +
        '<div class="tm-paste" hidden><p class="acct-sub">Copy the rows from Excel, Google Sheets or your scorebook app (with a header row naming the columns: Name or #, MIN, FGM, FGA, 3PM, 3PA, FTM, FTA, OREB, DREB, AST, STL, BLK, TOV, PF, +/-) and paste them here.</p>' +
          '<textarea rows="5" class="tm-pastebox"></textarea><button type="button" class="acct-btn acct-ghost tm-pastego">Fill in the box score</button><p class="acct-msg tm-pastemsg"></p></div>' +
        (roster.length ? '<div class="tm-scroll"><table class="tm-grid"><thead><tr><th>Player</th><th title="Started">GS</th>' + BOX.map(function (b) { return "<th>" + b[1] + "</th>"; }).join("") + "<th>PTS</th></tr></thead><tbody>" +
          roster.map(function (p) {
            var s = have[p.id] || {};
            return '<tr data-p="' + esc(p.id) + '"><td><span class="tm-num">' + esc(p.number || "") + "</span>" + esc(p.name) + '</td><td><input type="checkbox" data-k="started"' + (s.started ? " checked" : "") + "></td>" +
              BOX.map(function (b) { var v = s[b[0]]; return '<td><input type="number" inputmode="numeric" data-k="' + b[0] + '" value="' + (v == null || (v === 0 && b[0] !== "plus_minus" && !have[p.id]) ? "" : esc(v)) + '"' + (b[0] === "plus_minus" ? "" : ' min="0"') + "></td>"; }).join("") +
              '<td class="tm-pts">0</td></tr>';
          }).join("") + "</tbody></table></div>" : '<p class="acct-sub">Add players to the roster first (Manage), then their box score lines show here.</p>') +
        '<button class="acct-btn" type="submit">' + (g ? "Save game" : "Add game") + '</button><p class="acct-msg tm-gmsg"></p></form></div>';
    var f = body.querySelector("form"), m = body.querySelector(".tm-gmsg");
    var recalc = function (tr) {
      var v = function (k) { return Number((tr.querySelector('[data-k="' + k + '"]') || {}).value || 0); };
      var pts = 2 * (v("fgm") - v("tpm")) + 3 * v("tpm") + v("ftm");
      tr.querySelector(".tm-pts").textContent = pts;
      var bad = v("fgm") > v("fga") || v("tpm") > v("tpa") || v("ftm") > v("fta") || v("tpm") > v("fgm");
      tr.classList.toggle("bad", bad);
      return pts;
    };
    body.querySelectorAll(".tm-grid tbody tr").forEach(function (tr) { recalc(tr); tr.addEventListener("input", function () { recalc(tr); }); });
    body.querySelector(".tm-pastebtn").addEventListener("click", function () { var b = body.querySelector(".tm-paste"); b.hidden = !b.hidden; });
    body.querySelector(".tm-pastego").addEventListener("click", function () { pasteBox(body, roster, recalc); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!f.played_on.value || !f.opponent.value.trim()) return msg(m, "Add the date and the opponent.", true);
      if (body.querySelector(".tm-grid tr.bad")) return msg(m, "A box score line has more makes than attempts (or more 3s than field goals). It's marked in red.", true);
      var lines = [];
      body.querySelectorAll(".tm-grid tbody tr").forEach(function (tr) {
        var row = { player_id: tr.getAttribute("data-p"), team_id: T.team.id, started: tr.querySelector('[data-k="started"]').checked }, any = row.started;
        BOX.forEach(function (b) { var raw = tr.querySelector('[data-k="' + b[0] + '"]').value; if (raw !== "") any = true; row[b[0]] = raw === "" ? (b[0] === "min" || b[0] === "plus_minus" ? null : 0) : Number(raw); });
        row.pts = recalc(tr);
        if (any) lines.push(row);
      });
      var gameRow = { team_id: T.team.id, played_on: f.played_on.value, opponent: f.opponent.value.trim(), site: f.site.value, kind: f.kind.value,
        team_score: f.team_score.value === "" ? null : Number(f.team_score.value), opp_score: f.opp_score.value === "" ? null : Number(f.opp_score.value), notes: f.notes.value.trim() || null };
      msg(m, "Saving…");
      var q = g ? A.client.from("team_games").update(gameRow).eq("id", g.id).select().single() : A.client.from("team_games").insert(gameRow).select().single();
      q.then(function (r) {
        if (r.error) throw r.error;
        var id = r.data.id, keep = lines.map(function (l) { l.game_id = id; return l.player_id; });
        var gone = g ? Object.keys(have).filter(function (pid) { return keep.indexOf(pid) < 0; }) : [];
        return Promise.all([
          lines.length ? A.client.from("player_game_stats").upsert(lines, { onConflict: "game_id,player_id" }) : Promise.resolve({}),
          gone.length ? A.client.from("player_game_stats").delete().eq("game_id", id).in("player_id", gone) : Promise.resolve({})
        ]).then(function (rs) { rs.forEach(function (x) { if (x.error) throw x.error; }); return id; });
      }).then(function (id) { reload("games/" + id); }).catch(function (er) { msg(m, (er && er.message) || "Couldn't save the game.", true); });
    });
    wireGo(body);
  }
  // pasted rows (tabs or commas, a header row first) into the box score grid, matched by name or jersey number
  function pasteBox(body, roster, recalc) {
    var m = body.querySelector(".tm-pastemsg"), text = body.querySelector(".tm-pastebox").value.trim();
    if (!text) return msg(m, "Paste the rows first.", true);
    var rows = text.split(/\r?\n/).map(function (l) { return l.split(l.indexOf("\t") >= 0 ? "\t" : ","); });
    var head = rows.shift().map(function (h) { return h.trim().toUpperCase().replace(/\s+/g, ""); });
    var ALIAS = { MIN: "min", MINS: "min", FGM: "fgm", FGA: "fga", "3PM": "tpm", "3FGM": "tpm", TPM: "tpm", "3PA": "tpa", "3FGA": "tpa", TPA: "tpa", FTM: "ftm", FTA: "fta",
      OREB: "oreb", OR: "oreb", DREB: "dreb", DR: "dreb", AST: "ast", A: "ast", STL: "stl", ST: "stl", BLK: "blk", BS: "blk", TOV: "tov", TO: "tov", PF: "pf", F: "pf", "+/-": "plus_minus", PM: "plus_minus" };
    var ni = head.findIndex(function (h) { return /^(NAME|PLAYER)$/.test(h); }), ji = head.findIndex(function (h) { return /^(#|NO|NUM|NUMBER|JERSEY)$/.test(h); });
    var matched = 0, missed = [];
    rows.forEach(function (r) {
      var name = ni >= 0 ? String(r[ni] || "").trim().toLowerCase() : "", num = ji >= 0 ? String(r[ji] || "").trim() : "";
      if (!num && /^\d{1,3}$/.test(name)) { num = name; name = ""; }
      var p = roster.filter(function (x) { return (num && String(x.number) === num) || (name && x.name.toLowerCase() === name); })[0] ||
        roster.filter(function (x) { return name && name.length > 2 && x.name.toLowerCase().indexOf(name.split(" ").pop()) >= 0; })[0];
      if (!p) { if (name || num) missed.push(name || "#" + num); return; }
      var tr = body.querySelector('.tm-grid tr[data-p="' + p.id + '"]');
      head.forEach(function (h, i) { var k = ALIAS[h]; if (!k) return; var v = String(r[i] || "").trim(); var el = tr.querySelector('[data-k="' + k + '"]'); if (el && v !== "") el.value = Number(v) || 0; });
      recalc(tr); matched++;
    });
    msg(m, matched + " player" + (matched === 1 ? "" : "s") + " filled in." + (missed.length ? " Not on the roster: " + missed.join(", ") + "." : ""), !!missed.length);
  }

  // ------------------------------------------------------------ Assignments
  function assignments(body) {
    var my = function (a) { return T.myStatus.filter(function (x) { return x.assignment_id === a.id; })[0]; };
    var forMe = function (a) { return !a.player_id || (T.me && T.me.id === a.player_id); };
    var list = T.coach ? T.assignments : T.assignments.filter(forMe);
    var nPlayers = T.people.filter(function (x) { return x.role === "player"; }).length;
    body.innerHTML = (T.coach ? '<div class="acct-card tm-anew"><h3>New assignment</h3><form class="acct-form tm-aform" novalidate>' +
        '<label>Title<input name="title" maxlength="80" required placeholder="e.g. Crash the offensive glass"></label>' +
        '<label>Message <span class="acct-opt">(what to watch, what to work on)</span><textarea name="body" rows="3" maxlength="2000" placeholder="We gave up 14 offensive boards Friday. Watch the clips, then we\'ll drill box-outs first thing at practice."></textarea></label>' +
        '<div class="tm-four"><label>Stat to look at<select name="stat_key"><option value="">None</option>' + Object.keys(STATS).map(function (k) { return '<option value="' + k + '">' + STATS[k] + "</option>"; }).join("") + "</select></label>" +
          '<label>Chart<select name="chart"><option value="trend">By game (trend)</option><option value="leaders">Team leaders</option></select></label>' +
          '<label>For<select name="player_id"><option value="">The whole team</option>' + T.players.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + "</option>"; }).join("") + "</select></label>" +
          '<label>Due <span class="acct-opt">(optional)</span><input type="date" name="due_on"></label></div>' +
        '<button class="acct-btn" type="submit">Post assignment</button><p class="acct-msg"></p></form></div>' : "") +
      (list.length ? list.map(function (a) {
        var s = my(a), done = s && s.done_at, who = a.player_id ? playerName(a.player_id) : "Whole team";
        var st = T.allStatus.filter(function (x) { return x.assignment_id === a.id; });
        var chart = "";
        if (a.stat_key && STATS[a.stat_key]) {
          if (a.chart === "leaders") {
            var lead = T.players.map(function (p) { var r = playerRows(p.id); if (!r.length) return null; var t = totals(r); return { label: esc(p.name), v: PCT[a.stat_key] || a.stat_key === "ast_tov" ? t[a.stat_key] : t[a.stat_key] / r.length }; })
              .filter(function (x) { return x && x.v != null; }).sort(function (x, y) { return y.v - x.v; }).slice(0, 8);
            chart = lead.length ? barList(lead, a.stat_key) : "";
          } else chart = lineChart(series(a.stat_key, a.player_id), { key: a.stat_key, legend: '<i class="a"></i> ' + esc(STATS[a.stat_key]) + " by game" + (a.player_id ? " (" + esc(playerName(a.player_id)) + ")" : " (team)") + ' <i class="c"></i> average' });
        }
        return '<div class="acct-card tm-asg' + (done ? " done" : "") + '" data-a="' + esc(a.id) + '"><div class="tm-asgh"><h2>' + esc(a.title) + "</h2>" +
            '<span class="acct-note">' + esc(who) + " · posted " + esc(nice(String(a.created_at).slice(0, 10))) + (a.due_on ? " · due " + esc(nice(a.due_on)) : "") + "</span></div>" +
          (a.body ? '<p class="tm-asgb">' + esc(a.body).replace(/\n/g, "<br>") + "</p>" : "") +
          (a.stat_key && STATS[a.stat_key] ? '<div class="tm-asgc"><span class="tm-chip">' + esc(STATS[a.stat_key]) + "</span>" + chart + "</div>" : "") +
          (T.coach ? '<p class="acct-note">' + st.filter(function (x) { return x.done_at; }).length + " of " + (a.player_id ? 1 : nPlayers) + " done · " + st.filter(function (x) { return x.seen_at; }).length + " seen" +
              (st.filter(function (x) { return x.note; }).length ? '</p><div class="tm-notes2">' + st.filter(function (x) { return x.note; }).map(function (x) {
                var pp = T.people.filter(function (y) { return y.user_id === x.user_id; })[0];
                return "<p><b>" + esc(pp && pp.username ? "@" + pp.username : "A player") + ":</b> " + esc(x.note) + "</p>"; }).join("") + "</div>" : "</p>") +
              '<p><button type="button" class="acct-link tm-adel">Delete</button></p>'
            : '<div class="tm-asgme"><label class="tm-check"><input type="checkbox" class="tm-done"' + (done ? " checked" : "") + "> Done</label>" +
              '<input class="tm-note" maxlength="500" placeholder="Add a note for your coach (optional)" value="' + esc(s && s.note || "") + '"><button type="button" class="acct-btn acct-ghost tm-save">Save</button></div>') +
        "</div>";
      }).join("") : '<div class="acct-card"><p class="acct-sub">' + (T.coach ? "No assignments yet. Post one above: tie it to a stat and its chart, and your players see it here and on their team page." : "No assignments from your coach yet.") + "</p></div>");
    // a player opening the tab marks his assignments as seen
    if (!T.coach) list.forEach(function (a) { if (!my(a)) A.client.from("assignment_status").upsert({ assignment_id: a.id, user_id: A.user().id, seen_at: new Date().toISOString() }, { onConflict: "assignment_id,user_id" }).then(function () {}); });
    body.querySelectorAll(".tm-asg").forEach(function (card) {
      var id = card.getAttribute("data-a"), sv = card.querySelector(".tm-save"), del = card.querySelector(".tm-adel");
      if (sv) sv.addEventListener("click", function () {
        var done = card.querySelector(".tm-done").checked;
        A.client.from("assignment_status").upsert({ assignment_id: id, user_id: A.user().id, seen_at: new Date().toISOString(), done_at: done ? new Date().toISOString() : null, note: card.querySelector(".tm-note").value.trim() || null }, { onConflict: "assignment_id,user_id" })
          .then(function (r) { if (r.error) alert(r.error.message); else reload("assignments"); });
      });
      if (del) del.addEventListener("click", function () { if (confirm("Delete this assignment?")) A.client.from("team_assignments").delete().eq("id", id).then(function () { reload("assignments"); }); });
    });
    var af = body.querySelector(".tm-aform");
    if (af) af.addEventListener("submit", function (e) {
      e.preventDefault();
      var m = af.querySelector(".acct-msg");
      if (af.title.value.trim().length < 2) return msg(m, "Give it a title.", true);
      msg(m, "Posting…");
      A.client.from("team_assignments").insert({ team_id: T.team.id, title: af.title.value.trim(), body: af.body.value.trim() || null, stat_key: af.stat_key.value || null,
        chart: af.chart.value, player_id: af.player_id.value || null, due_on: af.due_on.value || null }).then(function (r) { if (r.error) return msg(m, r.error.message, true); reload("assignments"); });
    });
  }

  // ------------------------------------------------------------ Manage (coaches)
  function manage(body) {
    var t = T.team;
    body.innerHTML =
      '<div class="acct-grid"><div class="acct-card"><h3>Invite your team</h3>' +
        '<div class="tm-code"><span>Player code</span><b>' + esc(t.player_code) + '</b><button type="button" class="acct-btn acct-ghost" data-copy="' + esc(t.player_code) + '">Copy</button></div>' +
        '<p class="acct-sub">Players make an account, open <b>Teams</b>, and type this code to join.</p>' +
        '<div class="tm-code"><span>Coach code</span><b>' + esc(t.coach_code) + '</b><button type="button" class="acct-btn acct-ghost" data-copy="' + esc(t.coach_code) + '">Copy</button></div>' +
        '<p class="acct-sub">Only for other coaches: it lets them add and change stats.</p></div>' +
      '<div class="acct-card"><h3>Members <span class="acct-note">' + T.people.length + "</span></h3>" + '<table class="acct-table">' + T.people.map(function (x) {
        return "<tr><td>" + (x.username ? '<a href="profile.html?u=' + encodeURIComponent(x.username) + '">@' + esc(x.username) + "</a>" : '<span class="acct-note">(no username yet)</span>') +
          "</td><td>" + (x.role === "coach" ? "Coach" : "Player") + '</td><td class="num">' + (x.user_id !== A.user().id ? '<button type="button" class="acct-link tm-kick" data-u="' + esc(x.user_id) + '">Remove</button>' : '<span class="acct-note">you</span>') + "</td></tr>";
      }).join("") + "</table></div></div>" +
      '<div class="acct-card"><h3>Roster</h3><div class="tm-scroll"><table class="tm-grid tm-roster"><thead><tr><th>#</th><th>Name</th><th>Position</th><th>Height</th><th>Class of</th><th>Account</th><th>Active</th><th></th></tr></thead><tbody>' +
        T.players.map(function (p) { return rosterRow(p); }).join("") + rosterRow(null) + "</tbody></table></div>" +
        '<p class="acct-note">Players who join with the code tap "This is me" on their own line to link their account to it.</p><p class="acct-msg tm-rmsg"></p></div>' +
      '<div class="acct-card tm-settings"></div>' +
      '<div class="acct-card tm-danger"><h3>Delete team</h3><p class="acct-sub">Deletes the team, its roster, games, box scores and assignments for everyone. This can\'t be undone.</p><button type="button" class="acct-btn acct-ghost tm-deltm">Delete this team</button></div>';
    teamForm(body.querySelector(".tm-settings"), t, function () { reload("manage"); });
    body.querySelectorAll("[data-copy]").forEach(function (b) { b.addEventListener("click", function () { navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy"; }, 1500); }); }); });
    body.querySelectorAll(".tm-kick").forEach(function (b) { b.addEventListener("click", function () { if (confirm("Remove this person from the team?")) A.client.from("team_members").delete().eq("team_id", t.id).eq("user_id", b.getAttribute("data-u")).then(function () { reload("manage"); }); }); });
    var rm = body.querySelector(".tm-rmsg");
    body.querySelectorAll(".tm-roster tbody tr").forEach(function (tr) {
      var save = tr.querySelector(".tm-rsave"), del = tr.querySelector(".tm-rdel"), id = tr.getAttribute("data-p");
      save.addEventListener("click", function () {
        var v = function (k) { var el = tr.querySelector('[data-k="' + k + '"]'); return el.type === "checkbox" ? el.checked : el.value.trim(); };
        if (!v("name")) return msg(rm, "Each player needs a name.", true);
        var row = { team_id: t.id, name: v("name"), number: v("number") || null, position: v("position") || null, height: v("height") || null, grad_year: v("grad_year") ? Number(v("grad_year")) : null, active: v("active") };
        (id ? A.client.from("team_players").update(row).eq("id", id) : A.client.from("team_players").insert(row)).then(function (r) { if (r.error) return msg(rm, r.error.message, true); reload("manage"); });
      });
      if (del) del.addEventListener("click", function () { if (confirm("Delete this player and all his box score lines? (To keep his stats, untick Active instead.)")) A.client.from("team_players").delete().eq("id", id).then(function () { reload("manage"); }); });
    });
    body.querySelector(".tm-deltm").addEventListener("click", function () {
      var typed = prompt("Type the team's name to delete it for everyone:");
      if (typed && typed.trim() === t.name) A.client.from("teams").delete().eq("id", t.id).then(function () { location.href = "teams.html"; });
    });
  }
  function rosterRow(p) {
    var linked = p && p.user_id ? T.people.filter(function (x) { return x.user_id === p.user_id; })[0] : null;
    return '<tr data-p="' + esc(p ? p.id : "") + '"' + (p ? "" : ' class="tm-newrow"') + '><td><input data-k="number" maxlength="3" value="' + esc(p ? p.number || "" : "") + '" class="tm-n"></td>' +
      '<td><input data-k="name" maxlength="40" value="' + esc(p ? p.name : "") + '" placeholder="' + (p ? "" : "Add a player") + '"></td>' +
      '<td><select data-k="position"><option value=""></option>' + POS.map(function (x) { return "<option" + (p && p.position === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></td>" +
      '<td><input data-k="height" maxlength="8" value="' + esc(p ? p.height || "" : "") + '" placeholder="6\'2&quot;" class="tm-h"></td>' +
      '<td><input data-k="grad_year" type="number" min="2000" max="2100" value="' + esc(p ? p.grad_year || "" : "") + '" class="tm-y"></td>' +
      "<td>" + (linked && linked.username ? "@" + esc(linked.username) : p && p.user_id ? "linked" : '<span class="acct-note">–</span>') + "</td>" +
      '<td><input type="checkbox" data-k="active"' + (!p || p.active ? " checked" : "") + "></td>" +
      '<td class="tm-racts"><button type="button" class="acct-btn acct-ghost tm-rsave">' + (p ? "Save" : "Add") + "</button>" + (p ? '<button type="button" class="acct-link tm-rdel">Delete</button>' : "") + "</td></tr>";
  }
})();
