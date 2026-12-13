/* The dashboard, rebuilt into the site on the database (dashboard.html), one section at a time.

   It looks and works like the Streamlit dashboard on the home page: the same sidebar (Home, Your Team, AI Search,
   Search by Player, ...), titles, gold buttons, radio pickers, file uploader, tables and charts. Sections not rebuilt
   yet say so and point to the Streamlit dashboard; the home page keeps the Streamlit dashboard until every section is
   rebuilt, then this replaces it.

   Rebuilt so far
     Your Team (the dashboard's old "Upload Stats", moved under Home): create a team, or join one with a code.
       Create a Team   name, level, season, the team's two colors and logo (the team's canvas), then upload your stats
       Upload Your Stats  (coaches) a season of box scores, CSV or Excel, read the same way the Streamlit section reads
                       them (columns found automatically, change anything that's wrong), saved to the team
       Team Stats      Roster Table, Leaders Bar Chart, Season Trend, Archetype Radar, Game Log
       My Stats        (players) your own numbers, trends and game log
       Assignments     a coach's assignment tied to a stat and its chart; players mark it done and leave a note
       Team Settings   (coaches) codes to invite players and coaches, members, roster, colors and logo
   Data: Supabase tables from supabase/schema-2.sql and schema-3.sql (the database's rules decide who sees and changes
   what). Uses assets/account.js for your account. */
(function () {
  "use strict";
  var root = document.getElementById("bd-app");
  if (!root) return;
  var A = window.BAAccount;

  var SECTIONS = ["Home", "Your Team", "AI Search", "Search by Player", "Search by Team", "Search by Criteria", "On/Off Lineup Network",
    "Stat Formula Creator", "Front Office", "Coaching", "Tableau Dashboard", "Community Uploads", "Glossary"];
  var GAP_ABOVE = { "Search by Player": 1, "Front Office": 1, "Tableau Dashboard": 1 };      // the gold lines, as in the dashboard
  var REBUILT = { "Your Team": yourTeam };
  var LEVELS = ["High school", "College", "AAU / Club", "Middle school", "Rec / Adult", "Pro", "Other"];
  var POS = ["PG", "SG", "SF", "PF", "C", "G", "F", "G/F", "F/C"];

  // the box score stats: the dashboard's names, and the database's column for each
  var COL = { MIN: "min", PTS: "pts", FGM: "fgm", FGA: "fga", FG3M: "tpm", FG3A: "tpa", FTM: "ftm", FTA: "fta", OREB: "oreb", DREB: "dreb", REB: "reb",
    AST: "ast", STL: "stl", BLK: "blk", TOV: "tov", PF: "pf", PLUS_MINUS: "plus_minus" };
  var COUNT = Object.keys(COL);
  var PCTS = { "FG%": 1, "3P%": 1, "FT%": 1, "eFG%": 1, "TS%": 1 };
  var TREND = { "Points": ["PTS"], "Rebounds": ["REB"], "Assists": ["AST"], "Steals": ["STL"], "Blocks": ["BLK"], "Turnovers": ["TOV"], "Minutes": ["MIN"],
    "Plus/minus": ["PLUS_MINUS"], "Field goal %": ["FGM", "FGA"], "3-point %": ["FG3M", "FG3A"], "Free throw %": ["FTM", "FTA"] };
  var COLORS = { "Team color": null, "Second team color": null, "Gold": "#D4AF37", "White": "#FFFFFF", "Green": "#2ECC71", "Red": "#E74C3C", "Blue": "#3498DB", "Purple": "#9B59B6", "Orange": "#F39C12" };

  // ------------------------------------------------------------ the upload: same column names the Streamlit section knows
  var BOX_ALIASES = {
    player: ["player", "player_name", "name", "athlete", "full_name"], date: ["date", "game_date", "match_date", "session_date"],
    game: ["game", "game_id", "game_number", "game_no", "gm", "game_num"], opp: ["opp", "opponent", "vs", "opp_team", "against", "matchup"],
    period: ["period", "quarter", "qtr", "q"], min: ["min", "minutes", "mins", "mp", "time_played", "minutes_played"], pts: ["pts", "points", "pt", "point"],
    fgm: ["fgm", "fg_made", "field_goals_made", "fg"], fga: ["fga", "fg_att", "fg_attempts", "field_goals_attempted"],
    fg3m: ["fg3m", "3pm", "3p_made", "threes_made", "tpm", "three_pm", "3fgm", "fg3_made"], fg3a: ["fg3a", "3pa", "3p_att", "threes_attempted", "tpa", "three_pa", "3fga", "fg3_att"],
    ftm: ["ftm", "ft_made", "free_throws_made", "ft"], fta: ["fta", "ft_att", "free_throws_attempted"], oreb: ["oreb", "off_reb", "offensive_rebounds", "orb"],
    dreb: ["dreb", "def_reb", "defensive_rebounds", "drb"], reb: ["reb", "rebounds", "trb", "tot_reb", "total_rebounds"], ast: ["ast", "assists", "asst"],
    stl: ["stl", "steals", "st"], blk: ["blk", "blocks", "bl"], tov: ["tov", "to", "turnovers", "tovs"], pf: ["pf", "fouls", "personal_fouls"], pm: ["plus_minus", "pm", "plusminus"]
  };
  var BOX_LABELS = { player: "Player name", pts: "Points", date: "Game date", game: "Game # / id", opp: "Opponent", period: "Quarter (optional)", min: "Minutes",
    fgm: "FG made", fga: "FG attempted", fg3m: "3P made", fg3a: "3P attempted", ftm: "FT made", fta: "FT attempted", oreb: "Off. rebounds", dreb: "Def. rebounds",
    reb: "Rebounds", ast: "Assists", stl: "Steals", blk: "Blocks", tov: "Turnovers", pf: "Fouls", pm: "Plus/minus" };
  var FIELD_STAT = { pts: "PTS", fgm: "FGM", fga: "FGA", fg3m: "FG3M", fg3a: "FG3A", ftm: "FTM", fta: "FTA", oreb: "OREB", dreb: "DREB", reb: "REB", ast: "AST",
    stl: "STL", blk: "BLK", tov: "TOV", pf: "PF", pm: "PLUS_MINUS", min: "MIN" };
  var TEMPLATE = "date,opponent,player,min,pts,fgm,fga,fg3m,fg3a,ftm,fta,reb,ast,stl,blk,tov,plus_minus\n2026-01-10,Hawks,Player One,24,12,5,11,1,4,1,2,4,3,1,0,2,4\n2026-01-10,Hawks,Player Two,20,8,3,9,0,3,2,4,6,1,0,1,1,-2\n";

  // ------------------------------------------------------------ little helpers
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(sel, el) { return (el || root).querySelector(sel); }
  function $$(sel, el) { return Array.prototype.slice.call((el || root).querySelectorAll(sel)); }
  function num(v) { if (v == null || v === "") return null; var n = Number(String(v).replace(/,/g, "").trim()); return isFinite(n) ? n : null; }
  function f1(v) { return v == null || !isFinite(v) ? "-" : (Math.round(v * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function pct(v) { return v == null || !isFinite(v) ? "-" : (v * 100).toFixed(1) + "%"; }
  function show(col, v) { return PCTS[col] ? pct(v) : col === "GP" ? (v == null ? "-" : String(v)) : col === "AST/TOV" ? (v == null || !isFinite(v) ? "-" : v.toFixed(2)) : f1(v); }
  function hexOk(h) { return /^#[0-9a-f]{6}$/i.test(h || ""); }
  function ink(hex) { var n = parseInt(String(hex || "#D4AF37").slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111" : "#fff"; }
  function niceDate(d) { try { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "2-digit", timeZone: "UTC" }); } catch (e) { return d; } }
  function card(title, body, bad) { return '<div class="bd-card' + (bad ? " bad" : "") + '"><div class="bd-card-t">' + esc(title) + '</div><div class="bd-card-b">' + body + "</div></div>"; }
  function btn(label, cls, attrs) { return '<button type="button" class="bd-btn ' + (cls || "") + '" ' + (attrs || "") + "><span>" + esc(label) + "</span></button>"; }
  function radio(label, key, options, value) {
    return '<div class="bd-w"><span class="bd-lbl">' + esc(label) + '</span><div class="bd-radio" data-radio="' + key + '">' +
      options.map(function (o) { return '<button type="button" data-v="' + esc(o) + '"' + (o === value ? ' class="on"' : "") + ">" + esc(o) + "</button>"; }).join("") + "</div></div>";
  }
  function select(label, key, options, value, fmt) {
    return '<div class="bd-w"><label class="bd-lbl" for="bd-' + key + '">' + label + '</label><select id="bd-' + key + '" data-k="' + key + '">' +
      options.map(function (o) { return '<option value="' + esc(o) + '"' + (o === value ? " selected" : "") + ">" + esc(fmt ? fmt(o) : o) + "</option>"; }).join("") + "</select></div>";
  }
  function setMsg(el, text, kind) { if (!el) return; el.textContent = text || ""; el.className = "bd-msg" + (kind ? " " + kind : ""); }
  function download(name, text, type) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type || "text/csv" })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ------------------------------------------------------------ where you are (kept in the address, so a link reopens it)
  var qs = new URLSearchParams(location.search);
  var S = { page: SECTIONS.indexOf(qs.get("page")) >= 0 ? qs.get("page") : "Your Team", team: qs.get("team") || "", sec: qs.get("sec") || "", w: {} };
  function remember() {
    var p = new URLSearchParams(); p.set("page", S.page);
    if (S.page === "Your Team") { if (S.team) p.set("team", S.team); if (S.sec) p.set("sec", S.sec); }
    history.replaceState(null, "", location.pathname + "?" + p.toString());
  }

  // ------------------------------------------------------------ the frame: sidebar + page
  root.innerHTML = '<div class="bd"><aside class="bd-side"><div class="bd-head"><img alt="" src="assets/dash-icon.png"><div class="bd-title"><span>Bradley</span><span>Analytics</span></div></div>' +
    '<div class="bd-rule"></div><nav class="bd-nav" aria-label="Dashboard sections">' +
    SECTIONS.map(function (s) { return '<button type="button" data-p="' + esc(s) + '"' + (GAP_ABOVE[s] ? ' class="gap"' : "") + "><span>" + esc(s) + "</span></button>"; }).join("") +
    '</nav></aside><main class="bd-main" id="bd-main"></main></div>';
  var main = $("#bd-main");
  $(".bd-rule").style.width = Math.max(150, $(".bd-nav").offsetWidth) + "px";
  $$(".bd-nav button").forEach(function (b) { b.addEventListener("click", function () { S.page = b.getAttribute("data-p"); go(); }); });
  function go() {
    $$(".bd-nav button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-p") === S.page); });
    remember();
    (REBUILT[S.page] || notYet)();
  }
  function notYet() {
    main.innerHTML = "<h1>" + esc(S.page) + "</h1>" +
      card("Being rebuilt into the site", "<p>This section still runs in the Streamlit dashboard on the home page while the dashboard is rebuilt here, one section at a time. " +
        "When every section is rebuilt, this dashboard replaces the Streamlit one.</p>") +
      '<a class="bd-btn" href="index.html#dashboard"><span>Open the dashboard on the home page</span></a>';
  }

  // ================================================================== YOUR TEAM
  var T = null;          // the open team: { team, role, coach, players, games, stats, rows, assignments, myStatus, allStatus, people, me }
  var mine = null;       // your teams: [{ role, teams: {...} }]
  var upload = null;     // the file being uploaded: { name, sample, rows, cols, mapping, parsed }

  function yourTeam() {
    main.innerHTML = "<h1>Your Team</h1>";
    if (!A || !A.configured) { main.innerHTML += card("Coming soon", "<p>Team accounts aren't switched on yet.</p>"); return; }
    main.innerHTML += '<p class="bd-cap">Loading…</p>';
    A.ready.then(function () {
      if (!A.user()) return signedOutTeam();
      return loadMine().then(teamPicker);
    }, function () { main.innerHTML = "<h1>Your Team</h1>" + card("Couldn't reach your teams", "<p>Check your connection and reload the page.</p>", true); });
  }
  function intro() {
    return "<h1>Your Team</h1><p class=\"bd-cap\">Create your team and upload its stats, or join a team your coach already made. Your team gets its own dashboard in its logo and colors: " +
      "roster tables, team leaders, season trends and archetype radars, and assignments from your coach. CSV or Excel files up to 15 MB.</p>";
  }
  function signedOutTeam() {
    main.innerHTML = intro() + card("Sign in to make or join a team", "<p>Your team's stats are saved to your account, so your coaches and players see the same numbers on every device. Teams are private to their members.</p>") +
      '<a class="bd-btn" href="account.html"><span>Sign in or create an account</span></a>';
  }
  function loadMine() {
    return A.client.from("team_members").select("role, teams(id, name, short_name, logo_url, color_primary, color_secondary)").eq("user_id", A.user().id).then(function (r) {
      mine = (r.data || []).filter(function (x) { return x.teams; });
    });
  }

  // "Team:" one of your teams, Create a Team, or Join a Team
  function teamPicker() {
    var names = mine.map(function (x) { return x.teams.name; });
    var opts = names.concat(["Create a Team", "Join a Team"]);
    var current = S.team === "create" ? "Create a Team" : S.team === "join" ? "Join a Team" : null;
    if (!current) {
      var hit = mine.filter(function (x) { return x.teams.id === S.team; })[0] || mine[0];
      current = hit ? hit.teams.name : "Create a Team";
      S.team = hit ? hit.teams.id : "create";
    }
    main.innerHTML = intro() + radio(mine.length ? "Team:" : "What do you want to do?", "team", opts, current) + '<div id="bd-team"></div>';
    $$('[data-radio="team"] button').forEach(function (b) {
      b.addEventListener("click", function () {
        var v = b.getAttribute("data-v");
        S.team = v === "Create a Team" ? "create" : v === "Join a Team" ? "join" : mine[names.indexOf(v)].teams.id;
        S.sec = ""; upload = null; remember(); teamPicker();
      });
    });
    remember();
    var box = $("#bd-team");
    if (S.team === "create") return createTeam(box);
    if (S.team === "join") return joinTeam(box);
    openTeam(box, S.team);
  }

  // ------------------------------------------------------------ Create a Team
  function teamForm(box, t, done) {
    var v = { c1: t ? t.color_primary : "#7A1F2B", c2: t ? t.color_secondary : "#F2C94C", logo: null, logoUrl: t ? t.logo_url : null };
    box.innerHTML =
      (t ? "" : '<p class="bd-cap">Step 1 of 2: your team. Its logo and colors are its canvas: your team\'s dashboard, charts and assignments are drawn in them. Step 2: upload your stats.</p>') +
      '<div class="bd-banner bd-prev"></div>' +
      '<div class="bd-w"><label class="bd-lbl" for="bd-tname">Team name</label><input class="bd-in" id="bd-tname" maxlength="60" value="' + esc(t ? t.name : "") + '" placeholder="e.g. Boston College High School"></div>' +
      '<div class="bd-cols"><div class="bd-w"><label class="bd-lbl" for="bd-tshort">Short name <small>(on scoreboards)</small></label><input class="bd-in" id="bd-tshort" maxlength="6" value="' + esc(t ? t.short_name || "" : "") + '" placeholder="BCH"></div>' +
        select("Level", "tlevel", LEVELS, t ? t.level : "High school") + "</div>" +
      '<div class="bd-cols"><div class="bd-w"><label class="bd-lbl" for="bd-tschool">School or club <small>(optional)</small></label><input class="bd-in" id="bd-tschool" maxlength="80" value="' + esc(t ? t.school || "" : "") + '"></div>' +
        '<div class="bd-w"><label class="bd-lbl" for="bd-tcity">City <small>(optional)</small></label><input class="bd-in" id="bd-tcity" maxlength="60" value="' + esc(t ? t.city || "" : "") + '" placeholder="Boston, MA"></div></div>' +
      '<div class="bd-w"><label class="bd-lbl" for="bd-tseason">Season</label><input class="bd-in" id="bd-tseason" maxlength="20" value="' + esc(t ? t.season || "" : seasonNow()) + '"></div>' +
      '<div class="bd-cols"><div class="bd-w"><span class="bd-lbl">Main color</span><div class="bd-color"><input type="color" id="bd-c1" value="' + esc(v.c1) + '"><input class="bd-in" id="bd-c1t" maxlength="7" value="' + esc(v.c1) + '"></div></div>' +
        '<div class="bd-w"><span class="bd-lbl">Second color</span><div class="bd-color"><input type="color" id="bd-c2" value="' + esc(v.c2) + '"><input class="bd-in" id="bd-c2t" maxlength="7" value="' + esc(v.c2) + '"></div></div></div>' +
      '<div class="bd-w"><span class="bd-lbl">Logo <small>(a PNG with a clear background looks best)</small></span>' +
        '<label class="bd-drop" id="bd-logodrop"><b>&#8682; Upload</b><span id="bd-logoname">Drag and drop a picture here &bull; PNG, JPG, WEBP, SVG</span><input type="file" id="bd-logo" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label></div>' +
      (t ? '<label class="bd-check"><input type="checkbox" id="bd-tpub"' + (t.is_public ? " checked" : "") + "> Show the team's name and logo on members' public profiles</label>" : "") +
      btn(t ? "Save team" : "Create team", "run", 'id="bd-tsave"') + '<p class="bd-msg" id="bd-tmsg"></p>';
    var prev = $(".bd-prev", box);
    function paint() {
      prev.style.setProperty("--tc", v.c1); prev.style.setProperty("--tc2", v.c2);
      var name = $("#bd-tname", box).value.trim() || "Your team", short = ($("#bd-tshort", box).value.trim() || name).slice(0, 3).toUpperCase();
      prev.innerHTML = '<span class="bd-logo">' + (v.logoUrl ? '<img alt="" src="' + esc(v.logoUrl) + '">' : "<i>" + esc(short) + "</i>") + "</span>" +
        "<div><h2>" + esc(name) + "</h2><p>" + esc([$("#bd-tlevel", box).value, $("#bd-tseason", box).value].filter(Boolean).join(" · ")) + "</p></div>" +
        '<div class="bd-rec"><b>0-0</b><span>record</span></div>';
    }
    [["c1", "c1t"], ["c2", "c2t"]].forEach(function (pr) {
      var pick = $("#bd-" + pr[0], box), txt = $("#bd-" + pr[1], box);
      pick.addEventListener("input", function () { txt.value = pick.value.toUpperCase(); v[pr[0]] = pick.value; paint(); });
      txt.addEventListener("input", function () { var h = txt.value.trim(); if (h.charAt(0) !== "#") h = "#" + h; if (hexOk(h)) { pick.value = h; v[pr[0]] = h; paint(); } });
    });
    ["tname", "tshort", "tlevel", "tseason"].forEach(function (k) { $("#bd-" + k, box).addEventListener("input", paint); });
    dropzone($("#bd-logodrop", box), function (file) { v.logo = file; v.logoUrl = URL.createObjectURL(file); $("#bd-logoname", box).innerHTML = "<em>" + esc(file.name) + "</em>"; paint(); });
    paint();
    $("#bd-tsave", box).addEventListener("click", function () {
      var m = $("#bd-tmsg", box), name = $("#bd-tname", box).value.trim();
      if (name.length < 2) return setMsg(m, "Type your team's name.", "bad");
      if (!hexOk(v.c1) || !hexOk(v.c2)) return setMsg(m, "Colors need to look like #7A1F2B.", "bad");
      var row = { name: name, short_name: $("#bd-tshort", box).value.trim().toUpperCase() || null, level: $("#bd-tlevel", box).value,
        school: $("#bd-tschool", box).value.trim() || null, city: $("#bd-tcity", box).value.trim() || null, season: $("#bd-tseason", box).value.trim() || null,
        color_primary: v.c1.toUpperCase(), color_secondary: v.c2.toUpperCase() };
      if (t) row.is_public = $("#bd-tpub", box).checked;
      setMsg(m, t ? "Saving…" : "Creating your team…");
      var q = t ? A.client.from("teams").update(row).eq("id", t.id).select().single() : A.client.from("teams").insert(row).select().single();
      q.then(function (r) {
        if (r.error) throw r.error;
        if (!v.logo) return r.data;
        setMsg(m, "Uploading the logo…");
        return uploadLogo(r.data.id, v.logo).then(function (url) {
          return A.client.from("teams").update({ logo_url: url }).eq("id", r.data.id).select().single().then(function (r2) { if (r2.error) throw r2.error; return r2.data; });
        });
      }).then(function (saved) { done(saved); }).catch(function (er) { setMsg(m, (er && er.message) || "Couldn't save the team.", "bad"); });
    });
  }
  function createTeam(box) {
    teamForm(box, null, function (saved) { S.team = saved.id; S.sec = "Upload Your Stats"; loadMine().then(teamPicker); });
  }
  function seasonNow() { var d = new Date(), y = d.getFullYear(); return d.getMonth() >= 7 ? y + "-" + String(y + 1).slice(2) : (y - 1) + "-" + String(y).slice(2); }
  function logoPng(file) {
    return new Promise(function (res, rej) {
      if (file.type === "image/svg+xml") return res(file);
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = 400, c = document.createElement("canvas"), k = Math.min(s / img.naturalWidth, s / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
        c.width = c.height = s; c.getContext("2d").drawImage(img, (s - w) / 2, (s - h) / 2, w, h); URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? res(b) : rej(new Error("Couldn't read that picture.")); }, "image/png");
      };
      img.onerror = function () { rej(new Error(/hei[cf]/i.test(file.type + file.name) ? "HEIC pictures can't be read in this browser. Save the logo as a PNG or JPG." : "That file isn't a picture we can read.")); };
      img.src = url;
    });
  }
  function uploadLogo(teamId, file) {
    return logoPng(file).then(function (blob) {
      var svg = blob.type === "image/svg+xml", path = teamId + "/logo-" + Date.now() + (svg ? ".svg" : ".png");
      return A.client.storage.from("team-logos").upload(path, blob, { contentType: svg ? "image/svg+xml" : "image/png", upsert: false }).then(function (r) {
        if (r.error) throw new Error("The logo didn't upload (" + r.error.message + ").");
        return A.client.storage.from("team-logos").getPublicUrl(path).data.publicUrl;
      });
    });
  }
  function dropzone(zone, onFile) {
    var input = $("input[type=file]", zone);
    input.addEventListener("change", function () { var f = input.files && input.files[0]; input.value = ""; if (f) onFile(f); });
    ["dragenter", "dragover"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove("over"); }); });
    zone.addEventListener("drop", function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) onFile(f); });
  }

  // ------------------------------------------------------------ Join a Team
  function joinTeam(box) {
    box.innerHTML = '<p class="bd-cap">Your coach has a code for your team (the player code). Type it here to join: you\'ll see the team\'s stats, your own numbers, and your coach\'s assignments.</p>' +
      '<div class="bd-w"><label class="bd-lbl" for="bd-code">Team code</label><input class="bd-in" id="bd-code" maxlength="8" autocapitalize="characters" spellcheck="false" placeholder="e.g. 4F9K2A"></div>' +
      btn("Join team", "run", 'id="bd-join"') + '<p class="bd-msg" id="bd-jmsg"></p>';
    var go = function () {
      var m = $("#bd-jmsg", box), code = $("#bd-code", box).value.trim().toUpperCase();
      if (code.length < 6) return setMsg(m, "Codes are 6 or 8 letters and numbers.", "bad");
      setMsg(m, "Joining…");
      A.client.rpc("join_team", { code: code }).then(function (r) {
        if (r.error) return setMsg(m, r.error.message, "bad");
        S.team = r.data.team_id; S.sec = ""; loadMine().then(teamPicker);
      });
    };
    $("#bd-join", box).addEventListener("click", go);
    $("#bd-code", box).addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
  }

  // ------------------------------------------------------------ one team
  function openTeam(box, id) {
    box.innerHTML = '<p class="bd-cap">Loading your team…</p>';
    var c = A.client, uid = A.user().id;
    Promise.all([
      c.from("teams").select("*").eq("id", id).maybeSingle(),
      c.from("team_members").select("role").eq("team_id", id).eq("user_id", uid).maybeSingle(),
      c.from("team_players").select("*").eq("team_id", id).order("name", { ascending: true }),
      c.from("team_games").select("*").eq("team_id", id),
      c.from("player_game_stats").select("*").eq("team_id", id),
      c.from("team_assignments").select("*").eq("team_id", id).order("created_at", { ascending: false }),
      c.from("assignment_status").select("*").eq("user_id", uid),
      c.rpc("team_people", { t: id })
    ]).then(function (r) {
      var bad = r.filter(function (x) { return x && x.error; })[0];
      if (bad) { box.innerHTML = card("Couldn't load your team", "<p>" + esc(bad.error.message) + "</p>", true); return; }
      if (!r[0].data) { box.innerHTML = card("Team not found", "<p>You may not be on this team anymore.</p>", true); return; }
      T = { team: r[0].data, role: r[1].data ? r[1].data.role : null, players: r[2].data || [], games: sortGames(r[3].data || []), stats: r[4].data || [],
        assignments: r[5].data || [], myStatus: r[6].data || [], people: r[7].data || [], allStatus: [] };
      T.coach = T.role === "coach";
      T.me = T.players.filter(function (p) { return p.user_id === uid; })[0] || null;
      T.rows = gameRows();
      var after = function () { teamView(box); };
      if (T.coach && T.assignments.length) c.from("assignment_status").select("*").in("assignment_id", T.assignments.map(function (a) { return a.id; })).then(function (s) { T.allStatus = s.data || []; after(); });
      else after();
    });
  }
  function sortGames(gs) {
    gs.sort(function (a, b) {
      if (a.played_on && b.played_on && a.played_on !== b.played_on) return a.played_on < b.played_on ? -1 : 1;
      if (a.played_on && !b.played_on) return -1; if (b.played_on && !a.played_on) return 1;
      return (a.game_no || 0) - (b.game_no || 0) || String(a.created_at).localeCompare(String(b.created_at));
    });
    gs.forEach(function (g, i) { g.idx = i; g.lab = g.played_on ? niceDate(g.played_on) : (g.label || "Game " + (i + 1)); });
    return gs;
  }
  // one row per player per game, with the dashboard's stat names (like the Streamlit section's "games" table)
  function gameRows() {
    var gi = {}, pi = {};
    T.games.forEach(function (g) { gi[g.id] = g; }); T.players.forEach(function (p) { pi[p.id] = p; });
    return T.stats.filter(function (s) { return gi[s.game_id] && pi[s.player_id]; }).map(function (s) {
      var o = { PLAYER: pi[s.player_id].name, pid: s.player_id, GAME: s.game_id, GAME_IDX: gi[s.game_id].idx, LABEL: gi[s.game_id].lab, started: s.started };
      COUNT.forEach(function (k) { o[k] = s[COL[k]] == null ? null : Number(s[COL[k]]); });
      if (o.REB == null && o.OREB != null && o.DREB != null) o.REB = o.OREB + o.DREB;
      return o;
    }).sort(function (a, b) { return a.PLAYER.localeCompare(b.PLAYER) || a.GAME_IDX - b.GAME_IDX; });
  }
  function teamScore(g) {
    if (g.team_score != null) return g.team_score;
    var rows = T.rows.filter(function (r) { return r.GAME === g.id && r.PTS != null; });
    return rows.length ? rows.reduce(function (a, r) { return a + r.PTS; }, 0) : null;
  }
  function result(g) { var us = teamScore(g), them = g.opp_score; if (us == null || them == null || g.kind === "Practice") return ""; return us > them ? "W" : us < them ? "L" : "T"; }
  function record() {
    var w = 0, l = 0, any = false;
    T.games.forEach(function (g) { var r = result(g); if (r) any = true; if (r === "W") w++; else if (r === "L") l++; });
    return any ? w + "-" + l : null;
  }

  function teamView(box) {
    var t = T.team;
    root.style.setProperty("--tc", t.color_primary); root.style.setProperty("--tc2", t.color_secondary); root.style.setProperty("--tci", ink(t.color_primary));
    var secs = T.coach ? ["Upload Your Stats", "Team Stats", "Assignments", "Team Settings"] : ["Team Stats", "My Stats", "Assignments"];
    if (secs.indexOf(S.sec) < 0) S.sec = T.coach && !T.games.length ? "Upload Your Stats" : "Team Stats";
    remember();
    var rec = record(), todo = T.coach ? 0 : T.assignments.filter(function (a) { return forMe(a) && !doneByMe(a); }).length;
    box.innerHTML = '<div class="bd-banner" style="--tc:' + esc(t.color_primary) + ";--tc2:" + esc(t.color_secondary) + '">' +
        '<span class="bd-logo">' + (t.logo_url ? '<img alt="" src="' + esc(t.logo_url) + '">' : "<i>" + esc((t.short_name || t.name).slice(0, 3).toUpperCase()) + "</i>") + "</span>" +
        "<div><h2>" + esc(t.name) + '<span class="bd-role">' + (T.coach ? "Coach" : "Player") + "</span></h2><p>" + esc([t.level, t.school && t.school !== t.name ? t.school : "", t.city, t.season].filter(Boolean).join(" · ")) + "</p></div>" +
        (rec ? '<div class="bd-rec"><b>' + rec + "</b><span>record</span></div>" : "<span></span>") + "</div>" +
      radio("Section:", "sec", secs.map(function (s) { return s === "Assignments" && todo ? s + " (" + todo + ")" : s; }), S.sec === "Assignments" && todo ? S.sec + " (" + todo + ")" : S.sec) +
      '<div id="bd-sec"></div>';
    $$('[data-radio="sec"] button').forEach(function (b) { b.addEventListener("click", function () { S.sec = b.getAttribute("data-v").replace(/ \(\d+\)$/, ""); teamView(box); }); });
    var sec = $("#bd-sec", box);
    ({ "Upload Your Stats": uploadStats, "Team Stats": teamStats, "My Stats": myStats, "Assignments": assignments, "Team Settings": settings }[S.sec])(sec, box);
  }
  function reloadTeam(sec) { if (sec) S.sec = sec; openTeam($("#bd-team"), T.team.id); }

  // ------------------------------------------------------------ Upload Your Stats (coaches)
  function uploadStats(sec, box) {
    var t = T.team;
    sec.innerHTML =
      (T.games.length ? "" : card("Step 2: upload your stats", "<p>Upload a season of box scores (one row per player per game) from your scorebook, Excel or Google Sheets, or try the sample data first. " +
        "Every player in the file is added to your roster, and your team's dashboard fills in from it.</p>")) +
      (t.last_upload_name ? '<p class="bd-cap">Last upload: ' + esc(t.last_upload_name) + (t.last_upload_at ? ", " + esc(new Date(t.last_upload_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })) : "") +
        ". Uploading the same games again updates them instead of adding them twice.</p>" : "") +
      '<div class="bd-w"><span class="bd-lbl">Upload box scores (CSV or Excel)</span><label class="bd-drop" id="bd-boxdrop" title="One row per player per game.">' +
        '<b>&#8682; Upload</b><span id="bd-boxname">15MB per file &bull; CSV, TSV, TXT, XLSX</span><input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv"></label></div>' +
      '<div class="bd-btns">' + btn("Use sample data", "", 'id="bd-sample"') + btn("Download a blank template", "", 'id="bd-tpl"') + "</div>" +
      '<div id="bd-up"></div>';
    dropzone($("#bd-boxdrop", sec), function (file) {
      $("#bd-boxname", sec).innerHTML = "<em>" + esc(file.name) + "</em> &bull; " + Math.max(1, Math.round(file.size / 1024)) + " KB";
      readFile(file).then(function (tbl) { upload = { name: file.name, sample: false, cols: tbl.cols, rows: tbl.rows, mapping: autoMap(tbl.cols) }; drawUpload(sec); },
        function (er) { upload = null; $("#bd-up", sec).innerHTML = card("Couldn't read that file", "<p>" + esc(er.message) + "</p>", true); });
    });
    $("#bd-sample", sec).addEventListener("click", function () { var tbl = parseDelimited(sampleCsv()); upload = { name: "sample_box_scores.csv", sample: true, cols: tbl.cols, rows: tbl.rows, mapping: autoMap(tbl.cols) }; drawUpload(sec); });
    $("#bd-tpl", sec).addEventListener("click", function () { download("box_scores_template.csv", TEMPLATE); });
    if (upload) drawUpload(sec); else $("#bd-up", sec).innerHTML = '<p class="bd-cap">Upload a season of box scores, or try the sample data, for a roster table, season trends, archetype radars and more.</p>';
  }
  function drawUpload(sec) {
    var u = upload, out = $("#bd-up", sec), parsed, err = null;
    try { parsed = buildBox(u); } catch (e) { err = e.message; }
    var opts = ["(none)"].concat(u.cols), need = !u.mapping.player || !u.mapping.pts;
    var fields = Object.keys(BOX_LABELS);
    out.innerHTML = (u.sample ? '<p class="bd-cap">Showing made-up sample data. Upload your own file above to replace it.</p>' : "") +
      '<details class="bd-exp"><summary>Preview your file</summary><div>' + rawTable(u) + "</div></details>" +
      '<details class="bd-exp"' + (need ? " open" : "") + "><summary>Column mapping (detected automatically - change anything that's wrong)</summary><div><div class=\"bd-cols\">" +
        fields.map(function (f) { return select(esc(BOX_LABELS[f]) + (f === "player" || f === "pts" ? " *" : ""), "map-" + f, opts, u.mapping[f] || "(none)"); }).join("") + "</div></div></details>" +
      (err ? card("Something in the file needs fixing", "<p>" + esc(err) + "</p>", true) :
        '<p class="bd-cap">' + parsed.players.length + " players across " + parsed.games.length + " games" + (parsed.quarters ? " - quarter-by-quarter rows were added up into each game." : ".") +
          (parsed.newPlayers.length ? " New to your roster: " + esc(parsed.newPlayers.slice(0, 12).join(", ")) + (parsed.newPlayers.length > 12 ? " and " + (parsed.newPlayers.length - 12) + " more" : "") + "." : "") +
          (parsed.undated ? " There's no date column, so games are numbered in the order they appear." : "") + "</p>" +
        (parsed.problems.length ? card("Check these lines", "<p>" + parsed.problems.slice(0, 6).map(esc).join("<br>") + (parsed.problems.length > 6 ? "<br>…and " + (parsed.problems.length - 6) + " more" : "") +
          "</p><p>Fix them in the file (or the column mapping) and upload it again.</p>", true) :
          btn("Save to " + T.team.name, "run", 'id="bd-save"') + '<p class="bd-msg" id="bd-savemsg"></p>'));
    fields.forEach(function (f) {
      var s = $("#bd-map-" + f, out);
      s.addEventListener("change", function () {
        var v = s.value === "(none)" ? null : s.value;
        Object.keys(u.mapping).forEach(function (k) { if (k !== f && v && u.mapping[k] === v) u.mapping[k] = null; });   // a column is used for one thing
        u.mapping[f] = v; drawUpload(sec);
        var ex = $$(".bd-exp", out)[1]; if (ex) ex.open = true;
      });
    });
    var sv = $("#bd-save", out);
    if (sv) sv.addEventListener("click", function () { saveUpload(parsed, $("#bd-savemsg", out), sv); });
  }
  function rawTable(u) {
    return '<div class="bd-table" style="max-height:340px"><table><thead><tr><th></th>' + u.cols.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      u.rows.slice(0, 15).map(function (r, i) { return '<tr><td style="color:#a3a8b8">' + i + "</td>" + u.cols.map(function (c) { return '<td class="l">' + esc(r[c]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div>";
  }

  // reading the file: CSV/TSV/TXT here; Excel with SheetJS (loaded only when an Excel file is picked)
  function readFile(file) {
    if (file.size > 15 * 1024 * 1024) return Promise.reject(new Error("That file is " + Math.round(file.size / 1e6) + " MB - the limit is 15 MB."));
    if (!file.size) return Promise.reject(new Error("That file is empty."));
    if (/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
      return loadSheetJS().then(function (X) {
        return file.arrayBuffer().then(function (buf) {
          var wb = X.read(buf, { type: "array", cellDates: true }), ws = wb.Sheets[wb.SheetNames[0]];
          return tableFrom(X.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: "yyyy-mm-dd", defval: "" }));
        });
      });
    }
    return file.text().then(function (txt) { return parseDelimited(txt.replace(/^﻿/, "")); });
  }
  var sheetJS = null;
  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!sheetJS) sheetJS = new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      s.onload = function () { res(window.XLSX); }; s.onerror = function () { sheetJS = null; rej(new Error("Couldn't load the Excel reader. Save the sheet as CSV and upload that instead.")); };
      document.head.appendChild(s);
    });
    return sheetJS;
  }
  function parseDelimited(text) {
    var first = text.split(/\r?\n/)[0] || "", seps = [",", "\t", ";", "|"], sep = ",", best = 0;
    seps.forEach(function (c) { var n = first.split(c).length; if (n > best) { best = n; sep = c; } });
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"' && cell === "") { q = true; continue; }
      if (ch === sep) { row.push(cell); cell = ""; continue; }
      if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; continue; }
      cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return tableFrom(rows);
  }
  function tableFrom(rows) {
    rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ""; }); });
    if (rows.length < 2) throw new Error("Couldn't read that file as a table. Is it a CSV or Excel sheet with a header row?");
    var head = rows[0].map(function (h) { return String(h).trim(); }), cols = [], seen = {};
    head.forEach(function (h, i) { if (!h || /^unnamed:/i.test(h)) return; var n = h; while (seen[n]) n += "_"; seen[n] = 1; cols.push({ n: n, i: i }); });
    var keep = cols.filter(function (c) { return rows.slice(1).some(function (r) { return String(r[c.i] == null ? "" : r[c.i]).trim() !== ""; }); });
    if (rows.length - 1 > 250000) throw new Error("That file has more than 250,000 rows.");
    return { cols: keep.map(function (c) { return c.n; }), rows: rows.slice(1).map(function (r) { var o = {}; keep.forEach(function (c) { o[c.n] = r[c.i] == null ? "" : String(r[c.i]).trim(); }); return o; }) };
  }
  function normName(s) { return String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
  function autoMap(cols) {
    var norm = {}, used = {}, m = {};
    cols.forEach(function (c) { norm[c] = normName(c); });
    Object.keys(BOX_ALIASES).forEach(function (f) {
      m[f] = null;
      BOX_ALIASES[f].some(function (a) { var hit = cols.filter(function (c) { return norm[c] === a && !used[c]; })[0]; if (hit) { m[f] = hit; used[hit] = 1; return true; } return false; });
    });
    Object.keys(BOX_ALIASES).forEach(function (f) {
      if (m[f]) return;
      BOX_ALIASES[f].some(function (a) {
        if (a.length < 4) return false;
        var re = new RegExp("(^|_)" + a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|_)");
        var hit = cols.filter(function (c) { return !used[c] && re.test(norm[c]); })[0];
        if (hit) { m[f] = hit; used[hit] = 1; return true; } return false;
      });
    });
    return m;
  }
  function minutes(v) {
    var s = String(v == null ? "" : v).trim(), mm = s.match(/^(\d+):(\d{1,2})(?::\d+)?$/);
    if (mm) return Number(mm[1]) + Number(mm[2]) / 60;
    return num(s);
  }
  function parseDate(v) {
    var s = String(v || "").trim(), m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) { var y = m[3].length === 2 ? "20" + m[3] : m[3]; return y + "-" + ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2); }
    var d = Date.parse(s); if (!isNaN(d) && /[a-z]/i.test(s)) return new Date(d).toISOString().slice(0, 10);
    return null;
  }
  // the Streamlit section's build_box_frame, plus what the database needs: games keyed so a re-upload updates them
  function buildBox(u) {
    var m = u.mapping;
    if (!m.player) throw new Error("Pick the column that holds each player's name.");
    if (!m.pts) throw new Error("Pick the points column.");
    var src = u.rows.filter(function (r) { var n = String(r[m.player] || "").trim(); return n && n.toLowerCase() !== "nan"; });
    if (!src.length) throw new Error("No rows with a player's name in them.");
    if (!src.some(function (r) { return num(r[m.pts]) != null; })) throw new Error("The points column has no numbers in it.");
    var dates = m.date ? src.map(function (r) { return parseDate(r[m.date]); }) : [];
    var useDate = m.date && dates.filter(Boolean).length >= 0.6 * src.length;
    var quarters = false;
    if (m.period) { var ps = {}; src.forEach(function (r) { var q = String(r[m.period]).match(/\d+/); if (q) ps[q[0]] = 1; }); quarters = Object.keys(ps).length >= 2; }
    if (quarters && !m.date && !m.game && !m.opp) throw new Error("Quarter-by-quarter rows need a date, game or opponent column so they can be grouped into games.");
    var games = {}, order = [], lines = {}, perPlayer = {};
    src.forEach(function (r, i) {
      var name = String(r[m.player]).trim().replace(/\s+/g, " ").slice(0, 40), parts = [];
      if (m.date) parts.push(useDate ? (dates[i] || String(r[m.date])) : String(r[m.date]));
      if (m.game) parts.push(String(r[m.game]));
      if (m.opp) parts.push(String(r[m.opp]));
      var key;
      if (parts.length) key = parts.join(" | ");
      else { perPlayer[name] = (perPlayer[name] || 0) + 1; key = "G" + perPlayer[name]; }
      key = key.slice(0, 200);
      if (!games[key]) {
        games[key] = { key: key, date: useDate ? dates[i] : null, opp: m.opp ? String(r[m.opp]).trim().slice(0, 60) || null : null, first: i };
        order.push(key);
      }
      var lk = key + "\u0000" + name.toLowerCase(), L = lines[lk];
      if (!L) { L = lines[lk] = { key: key, name: name }; }
      Object.keys(FIELD_STAT).forEach(function (f) {
        if (!m[f]) return;
        var v = f === "min" ? minutes(r[m[f]]) : num(r[m[f]]);
        if (v == null) return;
        L[FIELD_STAT[f]] = (L[FIELD_STAT[f]] || 0) + v;
      });
    });
    var list = order.map(function (k) { return games[k]; });
    list.sort(function (a, b) { if (a.date && b.date && a.date !== b.date) return a.date < b.date ? -1 : 1; return a.first - b.first; });
    list.forEach(function (g, i) { g.no = i + 1; g.label = g.date ? null : (m.game ? ("Game " + String(g.key.split(" | ")[m.date ? 1 : 0] || i + 1)).slice(0, 40) : "Game " + (i + 1)); });
    var L2 = Object.keys(lines).map(function (k) { return lines[k]; });
    var problems = [];
    L2.forEach(function (l) {
      var where = l.name + " (" + (games[l.key].date ? niceDate(games[l.key].date) : games[l.key].key) + ")";
      [["FGM", "FGA", "field goals"], ["FG3M", "FG3A", "3-pointers"], ["FTM", "FTA", "free throws"]].forEach(function (p) {
        if (l[p[0]] != null && l[p[1]] != null && l[p[0]] > l[p[1]]) problems.push(where + ": more " + p[2] + " made than attempted.");
      });
      if (l.FG3M != null && l.FGM != null && l.FG3M > l.FGM) problems.push(where + ": more 3-pointers made than field goals made.");
      if (l.PTS != null && (l.PTS < 0 || l.PTS > 200)) problems.push(where + ": " + l.PTS + " points.");
      if (l.MIN != null && (l.MIN < 0 || l.MIN > 80)) problems.push(where + ": " + l.MIN + " minutes.");
      ["FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "OREB", "DREB", "REB", "AST", "STL", "BLK", "TOV", "PF"].forEach(function (k) {
        if (l[k] != null && (l[k] < 0 || l[k] !== Math.round(l[k]))) problems.push(where + ": " + k + " should be a whole number (" + l[k] + ").");
      });
    });
    var known = {}; T.players.forEach(function (p) { known[p.name.toLowerCase()] = 1; });
    var players = {}; L2.forEach(function (l) { players[l.name] = 1; });
    return { games: list, lines: L2, players: Object.keys(players), newPlayers: Object.keys(players).filter(function (n) { return !known[n.toLowerCase()]; }),
      quarters: quarters, undated: !useDate, problems: problems, byKey: games };
  }
  function saveUpload(P, m, sv) {
    var c = A.client, t = T.team;
    sv.disabled = true;
    setMsg(m, "Adding players to your roster…");
    var ids = {}; T.players.forEach(function (p) { ids[p.name.toLowerCase()] = p.id; });
    var add = P.newPlayers.map(function (n) { return { team_id: t.id, name: n }; });
    (add.length ? c.from("team_players").insert(add).select("id,name") : Promise.resolve({ data: [] })).then(function (r) {
      if (r.error) throw r.error;
      r.data.forEach(function (p) { ids[p.name.toLowerCase()] = p.id; });
      setMsg(m, "Saving " + P.games.length + " games…");
      var rows = P.games.map(function (g) { return { team_id: t.id, source_key: g.key, played_on: g.date, opponent: g.opp, game_no: g.no, label: g.label }; });
      return chunks(rows, 400, function (part) { return c.from("team_games").upsert(part, { onConflict: "team_id,source_key" }).select("id,source_key"); });
    }).then(function (saved) {
      var gid = {}; saved.forEach(function (g) { gid[g.source_key] = g.id; });
      setMsg(m, "Saving " + P.lines.length + " box score lines…");
      var lines = P.lines.map(function (l) {
        var o = { game_id: gid[l.key], player_id: ids[l.name.toLowerCase()], team_id: t.id };
        COUNT.forEach(function (k) { var v = l[k]; o[COL[k]] = v == null ? null : (k === "MIN" ? Math.round(v * 10) / 10 : Math.round(v)); });
        return o;
      });
      return chunks(lines, 500, function (part) { return c.from("player_game_stats").upsert(part, { onConflict: "game_id,player_id" }).select("game_id"); });
    }).then(function () {
      return c.from("teams").update({ last_upload_name: upload.name.slice(0, 200), last_upload_at: new Date().toISOString() }).eq("id", t.id);
    }).then(function () {
      upload = null;
      setMsg(m, "Saved.", "good");
      reloadTeam("Team Stats");
    }).catch(function (er) { sv.disabled = false; setMsg(m, "Couldn't save: " + ((er && er.message) || "something went wrong") + ".", "bad"); });
  }
  function chunks(rows, n, fn) {
    var out = [], i = 0;
    function next() {
      if (i >= rows.length) return Promise.resolve(out);
      var part = rows.slice(i, i + n); i += n;
      return fn(part).then(function (r) { if (r.error) throw r.error; out = out.concat(r.data || []); return next(); });
    }
    return next();
  }
  // made-up sample box scores: 9 players, 14 games (the same kind of file the Streamlit section's sample is)
  function sampleCsv() {
    var seed = 11, rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var P = [["Jordan Reyes", 30, 11, .3, 3, 3, 10], ["Maya Thompson", 33, 12, .25, 4, 4, 7], ["Ava Kim", 32, 6, .45, 8, 2, 4], ["Noah Patel", 29, 5, .05, 2, 1, 11],
      ["Sofia Alvarez", 27, 4, .4, 4, 2, 4], ["Liam O'Connor", 26, 4, .35, 3, 2, 6], ["Zoe Carter", 22, 3, .5, 3, 2, 3], ["Ethan Brooks", 24, 3, .2, 1, 1, 8], ["Mia Johnson", 14, 2, .4, 1, 1, 2]];
    var opp = ["Hawks", "Eagles", "Lions", "Tigers", "Panthers", "Wolves", "Bears", "Falcons", "Knights", "Rams", "Hornets", "Spartans", "Titans", "Cougars"];
    var out = ["date,opponent,player,min,pts,fgm,fga,fg3m,fg3a,ftm,fta,oreb,dreb,ast,stl,blk,tov,pf,plus_minus"];
    for (var g = 0; g < 14; g++) {
      var d = new Date(Date.UTC(2026, 10, 28 + g * 4)).toISOString().slice(0, 10), pm = Math.round((rnd() - .45) * 24);
      P.forEach(function (p) {
        if (rnd() < .06) return;
        var min = Math.max(4, Math.round(p[1] + (rnd() - .5) * 10)), k = min / p[1];
        var fga = Math.max(1, Math.round((p[2] * .85 + rnd() * p[2] * .6) * k)), fgm = Math.min(fga, Math.round(fga * (.36 + rnd() * .22)));
        var tpa = Math.min(fga, Math.round(fga * p[3] * (.6 + rnd() * .8))), tpm = Math.min(tpa, fgm, Math.round(tpa * (.25 + rnd() * .2)));
        var fta = Math.round(rnd() * 6 * k), ftm = Math.min(fta, Math.round(fta * (.6 + rnd() * .3)));
        var reb = Math.round(p[6] * (.6 + rnd() * .8) * k), oreb = Math.round(reb * (.2 + rnd() * .2));
        out.push([d, opp[g], '"' + p[0] + '"', min, 2 * (fgm - tpm) + 3 * tpm + ftm, fgm, fga, tpm, tpa, ftm, fta, oreb, reb - oreb,
          Math.round(p[4] * (.5 + rnd()) * k), Math.round(p[5] * rnd() * k), Math.round(rnd() * 1.4), Math.round(rnd() * 3), Math.round(rnd() * 4), Math.round(pm + (rnd() - .5) * 10)].join(","));
      });
    }
    return out.join("\n") + "\n";
  }

  // ------------------------------------------------------------ the numbers (the Streamlit section's player_table and radar)
  function playerTable(rows, per) {
    var by = {};
    rows.forEach(function (r) { (by[r.PLAYER] = by[r.PLAYER] || []).push(r); });
    var has = {}; COUNT.forEach(function (k) { has[k] = rows.some(function (r) { return r[k] != null; }); });
    var cols = ["GP"].concat(has.MIN ? ["MIN"] : [], ["PTS", "REB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "OREB", "DREB", "PLUS_MINUS"].filter(function (k) { return has[k]; }));
    if (has.FGM && has.FGA) cols.push("FG%"); if (has.FG3M && has.FG3A) cols.push("3P%"); if (has.FTM && has.FTA) cols.push("FT%");
    if (has.FGM && has.FG3M && has.FGA) cols.push("eFG%"); if (has.PTS && has.FGA && has.FTA) cols.push("TS%"); if (has.AST && has.TOV) cols.push("AST/TOV");
    var out = Object.keys(by).map(function (name) {
      var g = by[name], tot = {}, o = { Player: name, pid: g[0].pid };
      COUNT.forEach(function (k) { var vals = g.map(function (r) { return r[k]; }).filter(function (v) { return v != null; }); tot[k] = vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null; });
      var gp = g.length; o.GP = gp;
      cols.forEach(function (c) {
        if (c === "GP" || /%|\//.test(c)) return;
        if (c === "MIN") { o.MIN = tot.MIN == null ? null : per === "Totals" ? tot.MIN : tot.MIN / gp; return; }
        if (tot[c] == null) { o[c] = null; return; }
        o[c] = per === "Totals" ? tot[c] : per === "Per 36" && tot.MIN ? tot[c] / tot.MIN * 36 : tot[c] / gp;
      });
      var r = function (a, b) { return a == null || !b ? null : a / b; };
      o["FG%"] = r(tot.FGM, tot.FGA); o["3P%"] = r(tot.FG3M, tot.FG3A); o["FT%"] = r(tot.FTM, tot.FTA);
      o["eFG%"] = tot.FGM == null || tot.FG3M == null ? null : r(tot.FGM + .5 * tot.FG3M, tot.FGA);
      o["TS%"] = tot.PTS == null || tot.FGA == null || tot.FTA == null ? null : r(tot.PTS, 2 * (tot.FGA + .44 * tot.FTA));
      o["AST/TOV"] = r(tot.AST, tot.TOV);
      return o;
    });
    out.sort(function (a, b) { return (b.PTS || 0) - (a.PTS || 0); });
    return { cols: cols, rows: out };
  }
  var RADAR = ["Scoring", "Playmaking", "Rebounding", "Defense", "Efficiency"];
  function radarPct(tab, minGames) {
    var t = tab.rows.filter(function (r) { return r.GP >= minGames; }), cats = {};
    if (tab.cols.indexOf("PTS") >= 0) cats.Scoring = function (r) { return r.PTS; };
    if (tab.cols.indexOf("AST") >= 0) cats.Playmaking = function (r) { return r.AST; };
    if (tab.cols.indexOf("REB") >= 0) cats.Rebounding = function (r) { return r.REB; };
    if (tab.cols.indexOf("STL") >= 0 || tab.cols.indexOf("BLK") >= 0) cats.Defense = function (r) { return (r.STL || 0) + (r.BLK || 0); };
    if (tab.cols.indexOf("TS%") >= 0 && t.some(function (r) { return r["TS%"] != null; })) cats.Efficiency = function (r) { return r["TS%"]; };
    else if (tab.cols.indexOf("FG%") >= 0) cats.Efficiency = function (r) { return r["FG%"]; };
    var keys = RADAR.filter(function (k) { return cats[k]; });
    if (keys.length < 3 || t.length < 3) throw new Error("The radar needs at least 3 players with enough games, and at least 3 of: points, assists, rebounds, steals/blocks, shooting.");
    var out = {};
    t.forEach(function (r) { out[r.Player] = {}; });
    keys.forEach(function (k) {          // percentile rank within the roster (ties share the average rank), like pandas' rank(pct=True)
      var vals = t.map(function (r) { return { p: r.Player, v: cats[k](r) }; }).filter(function (x) { return x.v != null; }), n = vals.length;
      vals.forEach(function (x) {
        var less = vals.filter(function (y) { return y.v < x.v; }).length, eq = vals.filter(function (y) { return y.v === x.v; }).length;
        out[x.p][k] = (less + (eq + 1) / 2) / n * 100;
      });
      t.forEach(function (r) { if (out[r.Player][k] == null) out[r.Player][k] = 0; });
    });
    return { keys: keys, by: out, players: t.map(function (r) { return r.Player; }) };
  }
  function trendSeries(player, stat) {
    var col = TREND[stat], rows = T.rows.filter(function (r) { return r.PLAYER === player; }).sort(function (a, b) { return a.GAME_IDX - b.GAME_IDX; });
    var pts = [];
    rows.forEach(function (r) {
      var v = col.length === 2 ? (r[col[0]] == null || !r[col[1]] ? null : r[col[0]] / r[col[1]]) : r[col[0]];
      if (v != null) pts.push({ label: r.LABEL, v: v });
    });
    return { pts: pts, pct: col.length === 2 };
  }
  function trendStats() { return Object.keys(TREND).filter(function (k) { return TREND[k].every(function (c) { return T.rows.some(function (r) { return r[c] != null; }); }); }); }
  function seasonText() {
    var d = T.games.filter(function (g) { return g.played_on; }).map(function (g) { return g.played_on; });
    if (!d.length) return T.team.season || "season";
    var f = function (s) { return new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }); };
    return f(d[0]) === f(d[d.length - 1]) ? f(d[0]) : f(d[0]) + " - " + f(d[d.length - 1]);
  }

  // ------------------------------------------------------------ charts (SVG, drawn like the dashboard's dark charts)
  function chartColor(key) {
    var v = S.w[key + "-c"] || "Team color";
    if (v === "Team color") return visible(T.team.color_primary); if (v === "Second team color") return visible(T.team.color_secondary);
    if (v === "Custom") return hexOk(S.w[key + "-hex"]) ? S.w[key + "-hex"] : "#D4AF37";
    return COLORS[v] || "#D4AF37";
  }
  function colorPicker(key) {
    var v = S.w[key + "-c"] || "Team color";
    return '<div class="bd-cols"><div class="bd-w"><label class="bd-lbl" for="bd-' + key + '-c">Color:</label><select id="bd-' + key + '-c" data-w="' + key + '-c">' +
      Object.keys(COLORS).concat(["Custom"]).map(function (o) { return "<option" + (o === v ? " selected" : "") + ">" + o + "</option>"; }).join("") + "</select></div>" +
      '<div class="bd-w"><label class="bd-lbl" for="bd-' + key + '-hex">&nbsp;</label><input class="bd-in" id="bd-' + key + '-hex" data-w="' + key + '-hex" maxlength="7" placeholder="...or enter a color code instead." value="' + esc(S.w[key + "-hex"] || "") + '"></div></div>';
  }
  function niceStep(raw) { var p = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
  // a team color too dark to see on the black chart is lightened (the team's own color stays everywhere else)
  function visible(hex) {
    if (!hexOk(hex)) return hex; var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, l = (r * 299 + g * 587 + b * 114) / 1000;
    if (l >= 95) return hex; var k = (95 - l) / (255 - l) + .12; var m = function (c) { return Math.round(c + (255 - c) * k); };
    return "#" + [m(r), m(g), m(b)].map(function (c) { return ("0" + c.toString(16)).slice(-2); }).join("");
  }
  function svgWrap(w, h, title, sub, body) {
    return '<div class="bd-chart"><svg viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(title) + '"><text x="' + w / 2 + '" y="26" text-anchor="middle" class="t">' + esc(title) + "</text>" +
      (sub ? '<text x="' + w / 2 + '" y="48" text-anchor="middle" class="st">' + esc(sub) + "</text>" : "") + body + "</svg></div>";
  }
  function lineChart(pts, opt) {
    var W = 820, H = 430, L = 58, R = 24, Tp = 70, B = 56, vals = pts.map(function (p) { return p.v; });
    if (!vals.length) return '<p class="bd-cap">Not enough games yet.</p>';
    var mx = Math.max.apply(null, vals), mn = Math.min(0, Math.min.apply(null, vals));
    if (opt.pct) mx = Math.max(mx, .6); if (mx === mn) mx = mn + 1;
    var step = niceStep((mx - mn) / 4); mx = Math.ceil(mx / step) * step; mn = Math.floor(mn / step) * step;
    var ticks = []; for (var tv = mn; tv <= mx + step / 2; tv += step) ticks.push(tv);
    var x = function (i) { return L + (pts.length === 1 ? (W - L - R) / 2 : i / (pts.length - 1) * (W - L - R)); };
    var y = function (v) { return Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - B); };
    var fmt = function (v) { return opt.pct ? Math.round(v * 100) + "%" : Math.round(v * 10) / 10; };
    var grid = ticks.map(function (v) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="g"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="ax">' + fmt(v) + "</text>"; }).join("");
    var every = Math.ceil(pts.length / 10);
    var labels = pts.map(function (p, i) { return i % every && i !== pts.length - 1 ? "" : '<text x="' + x(i) + '" y="' + (H - B + 22) + '" text-anchor="middle" class="ax">' + esc(p.label) + "</text>"; }).join("");
    var path = pts.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.v).toFixed(1); }).join(" ");
    var roll = "";
    if (opt.win && pts.length >= opt.win) {
      var rp = pts.map(function (p, i) { if (i < opt.win - 1) return null; var s = 0; for (var j = i - opt.win + 1; j <= i; j++) s += pts[j].v; return s / opt.win; });
      roll = '<path d="' + rp.map(function (v, i) { return v == null ? "" : (i === opt.win - 1 ? "M" : "L") + x(i).toFixed(1) + " " + y(v).toFixed(1); }).join(" ") + '" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="6 5" opacity=".85"/>';
    }
    var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    var dots = pts.map(function (p, i) { return '<circle cx="' + x(i) + '" cy="' + y(p.v) + '" r="4.5" fill="' + opt.color + '" stroke="#0b0b0b" stroke-width="1.5"><title>' + esc(p.label + ": " + fmt(p.v)) + "</title></circle>"; }).join("");
    var lg = '<g transform="translate(' + (L + 4) + "," + (H - 12) + ')"><rect width="16" height="3" y="-4" fill="' + opt.color + '"/><text x="22" class="lg">' + esc(opt.stat) + " by game</text>" +
      (roll ? '<line x1="150" x2="168" y1="-3" y2="-3" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/><text x="174" class="lg">' + opt.win + "-game rolling average</text>" : "") +
      '<line x1="' + (roll ? 340 : 150) + '" x2="' + (roll ? 358 : 168) + '" y1="-3" y2="-3" stroke="#F5D370" stroke-width="1.2" stroke-dasharray="2 4"/><text x="' + (roll ? 364 : 174) + '" class="lg">average ' + fmt(avg) + "</text></g>";
    return svgWrap(W, H, opt.title, opt.sub, grid + '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(avg) + '" y2="' + y(avg) + '" stroke="#F5D370" stroke-width="1.2" stroke-dasharray="2 4"/>' +
      '<path d="' + path + '" fill="none" stroke="' + opt.color + '" stroke-width="2.5"/>' + roll + dots + labels + lg);
  }
  function barChart(items, opt) {
    var W = 820, row = 34, Tp = 66, L = 170, R = 70, H = Tp + items.length * row + 24;
    var mx = Math.max.apply(null, items.map(function (i) { return Math.abs(i.v); }).concat([opt.pct ? .01 : 1]));
    var body = items.map(function (it, i) {
      var yy = Tp + i * row, w = Math.abs(it.v) / mx * (W - L - R), hl = !opt.hl.length || opt.hl.indexOf(it.label) >= 0;
      return '<text x="' + (L - 10) + '" y="' + (yy + 21) + '" text-anchor="end" class="lb">' + esc(it.label) + "</text>" +
        '<rect x="' + L + '" y="' + (yy + 6) + '" width="' + Math.max(2, w) + '" height="' + (row - 12) + '" rx="3" fill="' + (hl ? opt.color : "#4a4a4a") + '"/>' +
        '<text x="' + (L + w + 8) + '" y="' + (yy + 21) + '" class="lb">' + esc(opt.fmt(it.v)) + "</text>";
    }).join("");
    return svgWrap(W, H, opt.title, opt.sub, body);
  }
  function radarChart(keys, a, b, opt) {
    var W = 620, H = 560, cx = W / 2, cy = 310, R = 190, n = keys.length;
    var pt = function (i, v) { var ang = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(ang) * R * v / 100, cy + Math.sin(ang) * R * v / 100]; };
    var rings = [25, 50, 75, 100].map(function (v) { return '<polygon points="' + keys.map(function (k, i) { return pt(i, v).join(","); }).join(" ") + '" fill="none" class="g"/>'; }).join("");
    var spokes = keys.map(function (k, i) { var p = pt(i, 100), l = pt(i, 118); return '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" class="g"/><text x="' + l[0] + '" y="' + (l[1] + 5) + '" text-anchor="middle" class="lb">' + k + "</text>"; }).join("");
    var poly = function (vals, color, dash) {
      return '<polygon points="' + keys.map(function (k, i) { return pt(i, vals[k]).join(","); }).join(" ") + '" fill="' + color + '" fill-opacity="' + (dash ? 0 : .3) + '" stroke="' + color + '" stroke-width="2.5"' + (dash ? ' stroke-dasharray="7 5"' : "") + "/>" +
        keys.map(function (k, i) { var p = pt(i, vals[k]); return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4" fill="' + color + '"><title>' + k + ": " + Math.round(vals[k]) + "</title></circle>"; }).join("");
    };
    var lg = '<g transform="translate(20,' + (H - 14) + ')"><rect width="16" height="10" y="-9" fill="' + opt.color + '" opacity=".8"/><text x="22" class="lg">' + esc(opt.a) + "</text>" +
      (b ? '<line x1="' + (40 + opt.a.length * 7) + '" x2="' + (58 + opt.a.length * 7) + '" y1="-4" y2="-4" stroke="#fff" stroke-width="2" stroke-dasharray="5 4"/><text x="' + (64 + opt.a.length * 7) + '" class="lg">' + esc(opt.b) + "</text>" : "") + "</g>";
    return svgWrap(W, H, opt.title, "Percentile on your roster (100 = best on the team)", rings + spokes + poly(a, opt.color) + (b ? poly(b, "#ffffff", true) : "") + lg);
  }

  // ------------------------------------------------------------ Team Stats
  function teamStats(sec) {
    if (!T.rows.length) {
      sec.innerHTML = card("No stats yet", T.coach ? "<p>Upload your box scores and this fills in: roster table, team leaders, season trends, archetype radars and every game's box score.</p>" :
        "<p>Your coach hasn't uploaded the team's stats yet. They show up here as soon as they do.</p>") + (T.coach ? btn("Upload your stats", "", 'id="bd-goup"') : "");
      var g = $("#bd-goup", sec); if (g) g.addEventListener("click", function () { S.sec = "Upload Your Stats"; teamView($("#bd-team")); });
      return;
    }
    var gamesN = T.games.filter(function (g) { return T.rows.some(function (r) { return r.GAME === g.id; }); }).length;
    var opts = ["Roster Table", "Leaders Bar Chart", "Season Trend", "Archetype Radar", "Game Log"];
    var viz = opts.indexOf(S.w.viz) >= 0 ? S.w.viz : "Roster Table";
    sec.innerHTML = '<p class="bd-cap">' + new Set(T.rows.map(function (r) { return r.PLAYER; })).size + " players across " + gamesN + " games.</p>" + radio("Visualization:", "viz", opts, viz) + '<div id="bd-viz"></div>';
    $$('[data-radio="viz"] button', sec).forEach(function (b) { b.addEventListener("click", function () { S.w.viz = b.getAttribute("data-v"); teamStats(sec); }); });
    var box = $("#bd-viz", sec);
    ({ "Roster Table": rosterTable, "Leaders Bar Chart": leaders, "Season Trend": trend, "Archetype Radar": radarView, "Game Log": gameLog }[viz])(box);
  }
  function bindW(box, redraw) {        // keeps every widget's value in S.w, and redraws the view when one changes
    $$("[data-w]", box).forEach(function (el) {
      el.addEventListener(el.tagName === "INPUT" && el.type !== "range" ? "change" : "input", function () { S.w[el.getAttribute("data-w")] = el.type === "checkbox" ? el.checked : el.value; if (redraw) redraw(); });
    });
  }
  function rosterTable(box) {
    var per = S.w.per || "Per Game", tab = playerTable(T.rows, per), sk = S.w.sort || null;
    if (sk) tab.rows.sort(function (a, b) { var x = a[sk], y = b[sk]; if (sk === "Player") return String(x).localeCompare(String(y)); return (y == null ? -1e9 : y) - (x == null ? -1e9 : x); });
    box.innerHTML = radio("Stat mode:", "per", ["Per Game", "Per 36"].concat(["Totals"]), per) +
      '<div class="bd-table"><table><thead><tr><th data-s="Player"' + (sk === "Player" ? ' class="on"' : "") + ">Player</th>" + tab.cols.map(function (c) { return '<th data-s="' + c + '"' + (sk === c ? ' class="on"' : "") + ">" + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      tab.rows.map(function (r) { return '<tr class="' + (T.me && T.me.id === r.pid ? "me" : "") + '"><td>' + esc(r.Player) + "</td>" + tab.cols.map(function (c) { return "<td>" + show(c, r[c]) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>" + btn("Download roster table (CSV)", "", 'id="bd-dl"');
    $$('[data-radio="per"] button', box).forEach(function (b) { b.addEventListener("click", function () { S.w.per = b.getAttribute("data-v"); rosterTable(box); }); });
    $$("th[data-s]", box).forEach(function (th) { th.addEventListener("click", function () { S.w.sort = th.getAttribute("data-s"); rosterTable(box); }); });
    $("#bd-dl", box).addEventListener("click", function () {
      var lines = [["Player"].concat(tab.cols).join(",")].concat(tab.rows.map(function (r) { return ['"' + r.Player.replace(/"/g, '""') + '"'].concat(tab.cols.map(function (c) { return r[c] == null ? "" : (Math.round(r[c] * 1000) / 1000); })).join(","); }));
      download("roster_table.csv", lines.join("\n") + "\n");
    });
  }
  function leaders(box) {
    var tab = playerTable(T.rows, "Per Game"), stats = tab.cols.filter(function (c) { return c !== "GP"; });
    var stat = stats.indexOf(S.w.bstat) >= 0 ? S.w.bstat : (stats.indexOf("PTS") >= 0 ? "PTS" : stats[0]);
    var topN = Math.min(Math.max(1, Number(S.w.bn) || Math.min(10, tab.rows.length)), tab.rows.length), hl = S.w.bhl || [];
    box.innerHTML = select("Stat:", "bstat", stats, stat) +
      '<div class="bd-w"><label class="bd-lbl" for="bd-bn">Show the top __ players:</label><input class="bd-in" type="number" id="bd-bn" data-w="bn" min="1" max="' + tab.rows.length + '" value="' + topN + '"></div>' +
      '<div class="bd-w"><span class="bd-lbl">Highlight:</span><div class="bd-chips">' + tab.rows.map(function (r) { return '<button type="button" data-p="' + esc(r.Player) + '"' + (hl.indexOf(r.Player) >= 0 ? ' class="on"' : "") + ">" + esc(r.Player) + "</button>"; }).join("") + "</div></div>" +
      colorPicker("bar") + btn("Run", "run", 'id="bd-run"') + '<div id="bd-out"></div>';
    $("#bd-bstat", box).addEventListener("change", function (e) { S.w.bstat = e.target.value; });
    bindW(box);
    $$(".bd-chips button", box).forEach(function (b) { b.addEventListener("click", function () { var p = b.getAttribute("data-p"), i = hl.indexOf(p); if (i >= 0) hl.splice(i, 1); else hl.push(p); S.w.bhl = hl; b.classList.toggle("on"); }); });
    var run = function () {
      var st = S.w.bstat && stats.indexOf(S.w.bstat) >= 0 ? S.w.bstat : stat, n = Math.min(Math.max(1, Number(S.w.bn) || topN), tab.rows.length), low = /TOV|PF/.test(st);
      var items = tab.rows.filter(function (r) { return r[st] != null; }).map(function (r) { return { label: r.Player, v: r[st] }; }).sort(function (a, b) { return low ? a.v - b.v : b.v - a.v; }).slice(0, n);
      var isPct = !!PCTS[st];
      $("#bd-out", box).innerHTML = barChart(items, { title: "Team leaders - " + st, sub: (/^(PTS|REB|AST|STL|BLK|TOV|PF|MIN)$/.test(st) ? st + " per game" : st) + " · " + seasonText(),
        color: chartColor("bar"), hl: hl, pct: isPct, fmt: isPct ? function (v) { return Math.round(v * 100) + "%"; } : function (v) { return f1(v); } });
      S.w.bran = true;
    };
    $("#bd-run", box).addEventListener("click", run);
    if (S.w.bran) run();
  }
  function trend(box) {
    var players = Array.from(new Set(T.rows.map(function (r) { return r.PLAYER; }))).sort(), stats = trendStats();
    var who = players.indexOf(S.w.tw) >= 0 ? S.w.tw : (T.me && players.indexOf(T.me.name) >= 0 ? T.me.name : players[0]);
    var stat = stats.indexOf(S.w.ts) >= 0 ? S.w.ts : stats[0], win = Number(S.w.twin) || 5;
    box.innerHTML = select("Player:", "tw", players, who) + select("Stat:", "ts", stats, stat) +
      '<div class="bd-w"><span class="bd-lbl">Rolling average (games):</span><div class="bd-rangev" id="bd-winv">' + win + '</div><input type="range" class="bd-range" id="bd-twin" min="2" max="10" value="' + win + '"></div>' +
      colorPicker("trend") + btn("Run", "run", 'id="bd-run"') + '<div id="bd-out"></div>';
    $("#bd-tw", box).addEventListener("change", function (e) { S.w.tw = e.target.value; });
    $("#bd-ts", box).addEventListener("change", function (e) { S.w.ts = e.target.value; });
    $("#bd-twin", box).addEventListener("input", function (e) { S.w.twin = e.target.value; $("#bd-winv", box).textContent = e.target.value; });
    bindW(box);
    var run = function () {
      var p = S.w.tw || who, s = S.w.ts || stat, w = Number(S.w.twin) || win, d = trendSeries(p, s);
      $("#bd-out", box).innerHTML = d.pts.length < 2 ? card("Not enough games", "<p>That player has fewer than two games with this stat.</p>") :
        lineChart(d.pts, { title: "Season trend - " + p, sub: s + " · " + seasonText(), stat: s, pct: d.pct, win: w, color: chartColor("trend") });
      S.w.tran = true;
    };
    $("#bd-run", box).addEventListener("click", run);
    if (S.w.tran) run();
  }
  function radarView(box) {
    var tab = playerTable(T.rows, "Per Game"), maxGp = Math.max.apply(null, tab.rows.map(function (r) { return r.GP; }));
    var gamesN = new Set(T.rows.map(function (r) { return r.GAME; })).size, def = Math.min(Math.max(1, Math.round(.25 * gamesN)), maxGp);
    var minG = Math.min(Math.max(1, Number(S.w.rmin) || def), maxGp), rp;
    try { rp = radarPct(tab, minG); } catch (e) {
      box.innerHTML = '<div class="bd-w"><label class="bd-lbl" for="bd-rmin">Only rank players with at least __ games:</label><input class="bd-in" type="number" id="bd-rmin" data-w="rmin" min="1" max="' + maxGp + '" value="' + minG + '"></div>' + card("Not enough to rank yet", "<p>" + esc(e.message) + "</p>");
      bindW(box, function () { radarView(box); }); return;
    }
    var who = rp.players.indexOf(S.w.rw) >= 0 ? S.w.rw : (T.me && rp.players.indexOf(T.me.name) >= 0 ? T.me.name : rp.players[0]);
    var others = ["(nobody)"].concat(rp.players.filter(function (p) { return p !== who; })), other = others.indexOf(S.w.ro) >= 0 ? S.w.ro : "(nobody)";
    box.innerHTML = '<div class="bd-w"><label class="bd-lbl" for="bd-rmin">Only rank players with at least __ games:</label><input class="bd-in" type="number" id="bd-rmin" data-w="rmin" min="1" max="' + maxGp + '" value="' + minG + '"></div>' +
      select("Player:", "rw", rp.players, who) + select("Compare with (optional):", "ro", others, other) + colorPicker("radar") +
      '<p class="bd-cap">Percentiles compare this player with teammates on your roster (not the league): 100 = best on the team in that category.</p>' +
      btn("Run", "run", 'id="bd-run"') + '<div id="bd-out"></div>';
    $("#bd-rw", box).addEventListener("change", function (e) { S.w.rw = e.target.value; radarView(box); });
    $("#bd-ro", box).addEventListener("change", function (e) { S.w.ro = e.target.value; });
    bindW(box);
    $("#bd-rmin", box).addEventListener("change", function () { radarView(box); });
    var run = function () {
      var o = S.w.ro && S.w.ro !== "(nobody)" && S.w.ro !== who ? S.w.ro : null;
      $("#bd-out", box).innerHTML = radarChart(rp.keys, rp.by[who], o ? rp.by[o] : null, { title: "Archetype radar - " + who, a: who, b: o, color: chartColor("radar") });
      S.w.rran = true;
    };
    $("#bd-run", box).addEventListener("click", run);
    if (S.w.rran) run();
  }
  function gameLog(box) {
    var gid = S.w.game, g = T.games.filter(function (x) { return x.id === gid; })[0];
    if (g) return boxScore(box, g);
    var played = T.games.filter(function (x) { return T.rows.some(function (r) { return r.GAME === x.id; }); }).slice().reverse();
    box.innerHTML = '<p class="bd-cap">Click a game for its box score.</p><div class="bd-table"><table><thead><tr><th>Game</th><th>Opponent</th><th>Result</th><th>Points</th><th>Players</th></tr></thead><tbody>' +
      played.map(function (x) {
        var r = result(x), us = teamScore(x), n = T.rows.filter(function (y) { return y.GAME === x.id; }).length;
        return '<tr class="click" data-g="' + esc(x.id) + '"><td>' + esc(x.lab) + '</td><td class="l">' + esc(x.opponent || "-") + "</td><td>" + (r ? r + " " + us + "-" + x.opp_score : "-") + "</td><td>" + (us == null ? "-" : us) + "</td><td>" + n + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    $$("tr[data-g]", box).forEach(function (tr) { tr.addEventListener("click", function () { S.w.game = tr.getAttribute("data-g"); gameLog(box); }); });
  }
  function boxScore(box, g) {
    var rows = T.rows.filter(function (r) { return r.GAME === g.id; }).sort(function (a, b) { return (b.PTS || 0) - (a.PTS || 0); });
    var cols = ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TOV", "PF", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "PLUS_MINUS"].filter(function (k) { return rows.some(function (r) { return r[k] != null; }); });
    var us = teamScore(g);
    box.innerHTML = '<button type="button" class="bd-link" id="bd-back">&larr; All games</button><h2>' + esc(g.lab) + (g.opponent ? " vs " + esc(g.opponent) : "") + "</h2>" +
      (T.coach ? '<div class="bd-cols"><div class="bd-w"><label class="bd-lbl" for="bd-gopp">Their score <small>(for your record)</small></label><input class="bd-in" type="number" min="0" max="300" id="bd-gopp" value="' + (g.opp_score == null ? "" : g.opp_score) + '"></div>' +
        '<div class="bd-w"><label class="bd-lbl" for="bd-gus">Your score <small>(blank = add up the box score' + (us != null && g.team_score == null ? ": " + us : "") + ')</small></label><input class="bd-in" type="number" min="0" max="300" id="bd-gus" value="' + (g.team_score == null ? "" : g.team_score) + '"></div></div>' +
        btn("Save score", "", 'id="bd-gsave"') + '<p class="bd-msg" id="bd-gmsg"></p>' : (g.opp_score != null ? '<p class="bd-cap">' + result(g) + " " + us + "-" + g.opp_score + "</p>" : "")) +
      '<div class="bd-table"><table><thead><tr><th>Player</th>' + cols.map(function (c) { return "<th>" + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { return '<tr class="' + (T.me && T.me.id === r.pid ? "me" : "") + '"><td>' + esc(r.PLAYER) + "</td>" + cols.map(function (c) { return "<td>" + (r[c] == null ? "-" : c === "MIN" ? f1(r[c]) : r[c]) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>" + (T.coach ? btn("Delete this game", "danger", 'id="bd-gdel"') : "");
    $("#bd-back", box).addEventListener("click", function () { S.w.game = null; gameLog(box); });
    var sv = $("#bd-gsave", box);
    if (sv) sv.addEventListener("click", function () {
      var o = $("#bd-gopp", box).value, u = $("#bd-gus", box).value;
      A.client.from("team_games").update({ opp_score: o === "" ? null : Number(o), team_score: u === "" ? null : Number(u) }).eq("id", g.id).then(function (r) {
        if (r.error) return setMsg($("#bd-gmsg", box), r.error.message, "bad");
        reloadTeam("Team Stats");
      });
    });
    var del = $("#bd-gdel", box);
    if (del) del.addEventListener("click", function () {
      if (!confirm("Delete this game and its box score? This can't be undone.")) return;
      A.client.from("team_games").delete().eq("id", g.id).then(function () { S.w.game = null; reloadTeam("Team Stats"); });
    });
  }

  // ------------------------------------------------------------ My Stats (players)
  function myStats(sec) {
    if (!T.me) {
      var open = T.players.filter(function (p) { return !p.user_id; }).map(function (p) { return p.name; }).sort();
      sec.innerHTML = card("Which player are you?", "<p>Pick your name from your team's roster to link it to your account. Then your stats show up here, and on the team's tables they're highlighted for you.</p>") +
        (open.length ? select("Your name on the roster:", "claim", open, open[0]) + btn("This is me", "run", 'id="bd-claimgo"') + '<p class="bd-msg" id="bd-cmsg"></p>' :
          '<p class="bd-cap">Your name isn\'t on the roster yet. Ask your coach to upload the team\'s stats (or add you in Team Settings).</p>');
      var b = $("#bd-claimgo", sec);
      if (b) b.addEventListener("click", function () {
        var name = $("#bd-claim", sec).value;
        var p = T.players.filter(function (x) { return x.name === name && !x.user_id; })[0];
        A.client.rpc("claim_player", { p: p.id }).then(function (r) { if (r.error) return setMsg($("#bd-cmsg", sec), r.error.message, "bad"); reloadTeam("My Stats"); });
      });
      return;
    }
    var rows = T.rows.filter(function (r) { return r.pid === T.me.id; }).sort(function (a, b) { return b.GAME_IDX - a.GAME_IDX; });
    if (!rows.length) { sec.innerHTML = card("No games yet", "<p>You're linked to " + esc(T.me.name) + " on the roster. Your numbers show up here once your coach uploads games you played in.</p>"); return; }
    var me = playerTable(rows, "Per Game").rows[0];
    var met = [["Games", me.GP, "GP"], ["Points", me.PTS, "PTS"], ["Rebounds", me.REB, "REB"], ["Assists", me.AST, "AST"], ["FG%", me["FG%"], "FG%"], ["3P%", me["3P%"], "3P%"], ["TS%", me["TS%"], "TS%"]]
      .filter(function (m) { return m[1] != null; });
    var cols = ["MIN", "PTS", "REB", "AST", "STL", "BLK", "TOV", "FGM", "FGA", "FG3M", "FG3A", "FTM", "FTA", "PLUS_MINUS"].filter(function (k) { return rows.some(function (r) { return r[k] != null; }); });
    var stats = trendStats(), stat = stats.indexOf(S.w.ms) >= 0 ? S.w.ms : stats[0];
    sec.innerHTML = "<h2>" + esc(T.me.name) + (T.me.number ? " #" + esc(T.me.number) : "") + '</h2><p class="bd-cap">Per game, this season.</p>' +
      '<div class="bd-metrics">' + met.map(function (m) { return '<div class="bd-metric"><span>' + m[0] + "</span><b>" + show(m[2], m[1]) + "</b></div>"; }).join("") + "</div>" +
      select("Stat:", "ms", stats, stat) + '<div id="bd-mtrend"></div><h3>Game log</h3>' +
      '<div class="bd-table"><table><thead><tr><th>Game</th>' + cols.map(function (c) { return "<th>" + c + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r) { var g = T.games.filter(function (x) { return x.id === r.GAME; })[0]; return "<tr><td>" + esc(r.LABEL + (g && g.opponent ? " vs " + g.opponent : "")) + "</td>" + cols.map(function (c) { return "<td>" + (r[c] == null ? "-" : c === "MIN" ? f1(r[c]) : r[c]) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>";
    var draw = function () { var s = S.w.ms || stat, d = trendSeries(T.me.name, s); $("#bd-mtrend", sec).innerHTML = d.pts.length < 2 ? "" : lineChart(d.pts, { title: "Season trend - " + T.me.name, sub: s + " · " + seasonText(), stat: s, pct: d.pct, win: 3, color: visible(T.team.color_primary) }); };
    $("#bd-ms", sec).addEventListener("change", function (e) { S.w.ms = e.target.value; draw(); });
    draw();
  }

  // ------------------------------------------------------------ Assignments
  function forMe(a) { return !a.player_id || (T.me && T.me.id === a.player_id); }
  function myStatusOf(a) { return T.myStatus.filter(function (x) { return x.assignment_id === a.id; })[0]; }
  function doneByMe(a) { var s = myStatusOf(a); return !!(s && s.done_at); }
  function asgChart(a) {
    if (!a.stat_key || !TREND[a.stat_key] || !T.rows.length) return "";
    if (a.chart === "Team leaders") {
      var tab = playerTable(T.rows, "Per Game"), col = TREND[a.stat_key], key = col.length === 2 ? { FGM: "FG%", FG3M: "3P%", FTM: "FT%" }[col[0]] : col[0];
      var items = tab.rows.filter(function (r) { return r[key] != null; }).map(function (r) { return { label: r.Player, v: r[key] }; }).sort(function (x, y) { return y.v - x.v; }).slice(0, 10);
      return items.length ? barChart(items, { title: "Team leaders - " + a.stat_key, sub: seasonText(), color: visible(T.team.color_primary), hl: T.me ? [T.me.name] : [], pct: !!PCTS[key], fmt: PCTS[key] ? function (v) { return Math.round(v * 100) + "%"; } : f1 }) : "";
    }
    var who = a.player_id ? (T.players.filter(function (p) { return p.id === a.player_id; })[0] || {}).name : (!T.coach && T.me ? T.me.name : null);
    if (who) { var d = trendSeries(who, a.stat_key); return d.pts.length < 2 ? "" : lineChart(d.pts, { title: a.stat_key + " - " + who, sub: seasonText(), stat: a.stat_key, pct: d.pct, win: 3, color: visible(T.team.color_primary) }); }
    // the whole team, game by game
    var col2 = TREND[a.stat_key], pts = T.games.map(function (g) {
      var rs = T.rows.filter(function (r) { return r.GAME === g.id; }); if (!rs.length) return null;
      var s0 = 0, s1 = 0, any = false; rs.forEach(function (r) { if (r[col2[0]] != null) { s0 += r[col2[0]]; any = true; } if (col2[1] && r[col2[1]] != null) s1 += r[col2[1]]; });
      if (!any) return null; return { label: g.lab, v: col2.length === 2 ? (s1 ? s0 / s1 : null) : s0 };
    }).filter(function (p) { return p && p.v != null; });
    return pts.length < 2 ? "" : lineChart(pts, { title: a.stat_key + " - team", sub: "By game · " + seasonText(), stat: a.stat_key, pct: col2.length === 2, win: 3, color: visible(T.team.color_primary) });
  }
  function assignments(sec) {
    var list = T.coach ? T.assignments : T.assignments.filter(forMe), nPlayers = T.people.filter(function (x) { return x.role === "player"; }).length;
    sec.innerHTML = (T.coach ? '<details class="bd-exp"' + (T.assignments.length ? "" : " open") + "><summary>New assignment</summary><div>" +
        '<div class="bd-w"><label class="bd-lbl" for="bd-at">Title</label><input class="bd-in" id="bd-at" maxlength="80" placeholder="e.g. Crash the offensive glass"></div>' +
        '<div class="bd-w"><label class="bd-lbl" for="bd-ab">Message <small>(what to watch, what to work on)</small></label><textarea id="bd-ab" maxlength="2000" placeholder="We gave up 14 offensive boards Friday. Watch the clips, then we\'ll drill box-outs first thing at practice."></textarea></div>' +
        '<div class="bd-cols">' + select("Stat to look at:", "as", ["(none)"].concat(Object.keys(TREND)), "(none)") + select("Chart:", "ac", ["By game", "Team leaders"], "By game") + "</div>" +
        '<div class="bd-cols">' + select("For:", "ap", ["The whole team"].concat(T.players.map(function (p) { return p.name; })), "The whole team") +
          '<div class="bd-w"><label class="bd-lbl" for="bd-ad">Due <small>(optional)</small></label><input class="bd-in" type="date" id="bd-ad"></div></div>' +
        btn("Post assignment", "run", 'id="bd-apost"') + '<p class="bd-msg" id="bd-amsg"></p></div></details>' : "") +
      (list.length ? list.map(function (a) {
        var s = myStatusOf(a), done = s && s.done_at, who = a.player_id ? (T.players.filter(function (p) { return p.id === a.player_id; })[0] || { name: "A player" }).name : "Whole team";
        var st = T.allStatus.filter(function (x) { return x.assignment_id === a.id; });
        return '<div class="bd-asg' + (done ? " done" : "") + '" data-a="' + esc(a.id) + '"><h3>' + esc(a.title) + '</h3><div class="meta">' + esc(who) + " · posted " + esc(niceDate(String(a.created_at).slice(0, 10))) +
            (a.due_on ? " · due " + esc(niceDate(a.due_on)) : "") + "</div>" + (a.body ? '<div class="body">' + esc(a.body) + "</div>" : "") +
            (a.stat_key ? '<span class="bd-tag">' + esc(a.stat_key) + "</span>" + asgChart(a) : "") +
            (T.coach ? '<p class="bd-cap" style="margin:10px 0 6px">' + st.filter(function (x) { return x.done_at; }).length + " of " + (a.player_id ? 1 : nPlayers) + " done · " + st.filter(function (x) { return x.seen_at; }).length + " seen</p>" +
                st.filter(function (x) { return x.note; }).map(function (x) { var pp = T.people.filter(function (y) { return y.user_id === x.user_id; })[0]; return '<p style="font-size:14px;color:#d9d4ca;margin:0 0 4px"><b>' + esc(pp && pp.username ? "@" + pp.username : "A player") + ":</b> " + esc(x.note) + "</p>"; }).join("") +
                '<button type="button" class="bd-link bd-adel">Delete</button>'
              : '<div style="margin-top:12px"><label class="bd-check"><input type="checkbox" class="bd-done"' + (done ? " checked" : "") + "> Done</label>" +
                '<div class="bd-w"><input class="bd-in bd-note" maxlength="500" placeholder="A note for your coach (optional)" value="' + esc(s && s.note || "") + '"></div>' + btn("Save", "", 'data-save="1"') + "</div>") +
          "</div>";
      }).join("") : card("No assignments yet", T.coach ? "<p>Post one above: tie it to a stat and its chart, and your players see it here with the chart right inside it.</p>" : "<p>No assignments from your coach yet.</p>"));
    if (!T.coach) list.forEach(function (a) { if (!myStatusOf(a)) A.client.from("assignment_status").upsert({ assignment_id: a.id, user_id: A.user().id, seen_at: new Date().toISOString() }, { onConflict: "assignment_id,user_id" }).then(function () {}); });
    $$(".bd-asg", sec).forEach(function (cardEl) {
      var id = cardEl.getAttribute("data-a"), sv = $("[data-save]", cardEl), del = $(".bd-adel", cardEl);
      if (sv) sv.addEventListener("click", function () {
        var done = $(".bd-done", cardEl).checked;
        A.client.from("assignment_status").upsert({ assignment_id: id, user_id: A.user().id, seen_at: new Date().toISOString(), done_at: done ? new Date().toISOString() : null, note: $(".bd-note", cardEl).value.trim() || null }, { onConflict: "assignment_id,user_id" })
          .then(function (r) { if (r.error) alert(r.error.message); else reloadTeam("Assignments"); });
      });
      if (del) del.addEventListener("click", function () { if (confirm("Delete this assignment?")) A.client.from("team_assignments").delete().eq("id", id).then(function () { reloadTeam("Assignments"); }); });
    });
    var post = $("#bd-apost", sec);
    if (post) post.addEventListener("click", function () {
      var m = $("#bd-amsg", sec), title = $("#bd-at", sec).value.trim(), pn = $("#bd-ap", sec).value, p = T.players.filter(function (x) { return x.name === pn; })[0];
      if (title.length < 2) return setMsg(m, "Give it a title.", "bad");
      setMsg(m, "Posting…");
      A.client.from("team_assignments").insert({ team_id: T.team.id, title: title, body: $("#bd-ab", sec).value.trim() || null, stat_key: $("#bd-as", sec).value === "(none)" ? null : $("#bd-as", sec).value,
        chart: $("#bd-ac", sec).value, player_id: p ? p.id : null, due_on: $("#bd-ad", sec).value || null }).then(function (r) { if (r.error) return setMsg(m, r.error.message, "bad"); reloadTeam("Assignments"); });
    });
  }

  // ------------------------------------------------------------ Team Settings (coaches)
  function settings(sec) {
    var t = T.team, uid = A.user().id;
    sec.innerHTML = "<h2>Invite your team</h2>" +
      '<div class="bd-code"><span class="bd-lbl" style="margin:0;min-width:96px">Player code</span><b>' + esc(t.player_code) + "</b>" + btn("Copy", "", 'data-copy="' + esc(t.player_code) + '"') + "</div>" +
      '<p class="bd-cap">Players make an account, open Your Team, choose Join a Team, and type this code.</p>' +
      '<div class="bd-code"><span class="bd-lbl" style="margin:0;min-width:96px">Coach code</span><b>' + esc(t.coach_code) + "</b>" + btn("Copy", "", 'data-copy="' + esc(t.coach_code) + '"') + "</div>" +
      '<p class="bd-cap">Only for other coaches: it lets them upload and change the team\'s stats.</p>' +
      "<h2>Members</h2>" + '<div class="bd-table"><table><thead><tr><th>Member</th><th>Role</th><th></th></tr></thead><tbody>' +
      T.people.map(function (x) { return '<tr><td>' + (x.username ? '<a href="profile.html?u=' + encodeURIComponent(x.username) + '">@' + esc(x.username) + "</a>" : "(no username yet)") + "</td><td>" + (x.role === "coach" ? "Coach" : "Player") + "</td><td>" +
        (x.user_id === uid ? "you" : '<button type="button" class="bd-link" data-kick="' + esc(x.user_id) + '">Remove</button>') + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<h2>Roster</h2><p class="bd-cap">Uploads add players automatically. Add numbers and positions here; untick Active for players no longer on the team (their stats stay).</p>' +
      '<div class="bd-table bd-roster" style="max-height:none"><table><thead><tr><th>Name</th><th>#</th><th>Position</th><th>Class of</th><th>Account</th><th>Active</th><th></th></tr></thead><tbody>' +
      T.players.concat([null]).map(function (p) {
        var linked = p && p.user_id ? T.people.filter(function (x) { return x.user_id === p.user_id; })[0] : null;
        return '<tr data-p="' + (p ? esc(p.id) : "") + '"><td><input class="bd-in" data-k="name" maxlength="40" value="' + esc(p ? p.name : "") + '" placeholder="' + (p ? "" : "Add a player") + '" style="min-width:160px"></td>' +
          '<td><input class="bd-in" data-k="number" maxlength="3" value="' + esc(p ? p.number || "" : "") + '" style="width:58px"></td>' +
          '<td><select data-k="position" style="width:84px"><option value=""></option>' + POS.map(function (x) { return "<option" + (p && p.position === x ? " selected" : "") + ">" + x + "</option>"; }).join("") + "</select></td>" +
          '<td><input class="bd-in" data-k="grad_year" type="number" min="2000" max="2100" value="' + esc(p ? p.grad_year || "" : "") + '" style="width:90px"></td>' +
          "<td>" + (linked && linked.username ? "@" + esc(linked.username) : p && p.user_id ? "linked" : "-") + '</td><td><input type="checkbox" data-k="active"' + (!p || p.active ? " checked" : "") + "></td>" +
          '<td><button type="button" class="bd-link" data-rsave="1">' + (p ? "Save" : "Add") + "</button>" + (p ? ' &nbsp;<button type="button" class="bd-link" data-rdel="1">Delete</button>' : "") + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="bd-msg" id="bd-rmsg"></p>' +
      '<h2>Team look</h2><div id="bd-look"></div>' +
      "<h2>Danger zone</h2>" + btn("Delete all uploaded games and stats", "danger", 'id="bd-wipe"') + btn("Delete this team", "danger", 'id="bd-deltm"');
    teamForm($("#bd-look", sec), t, function () { reloadTeam("Team Settings"); });
    $$("[data-copy]", sec).forEach(function (b) { b.addEventListener("click", function () { navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function () { $("span", b).textContent = "Copied"; setTimeout(function () { $("span", b).textContent = "Copy"; }, 1500); }); }); });
    $$("[data-kick]", sec).forEach(function (b) { b.addEventListener("click", function () { if (confirm("Remove this person from the team?")) A.client.from("team_members").delete().eq("team_id", t.id).eq("user_id", b.getAttribute("data-kick")).then(function () { reloadTeam("Team Settings"); }); }); });
    var rm = $("#bd-rmsg", sec);
    $$(".bd-roster tbody tr", sec).forEach(function (tr) {
      var id = tr.getAttribute("data-p"), v = function (k) { var el = $('[data-k="' + k + '"]', tr); return el.type === "checkbox" ? el.checked : el.value.trim(); };
      $("[data-rsave]", tr).addEventListener("click", function () {
        if (!v("name")) return setMsg(rm, "Each player needs a name.", "bad");
        var row = { team_id: t.id, name: v("name"), number: v("number") || null, position: v("position") || null, grad_year: v("grad_year") ? Number(v("grad_year")) : null, active: v("active") };
        (id ? A.client.from("team_players").update(row).eq("id", id) : A.client.from("team_players").insert(row)).then(function (r) { if (r.error) return setMsg(rm, r.error.message, "bad"); reloadTeam("Team Settings"); });
      });
      var d = $("[data-rdel]", tr);
      if (d) d.addEventListener("click", function () { if (confirm("Delete this player and all of his or her stats? (To keep the stats, untick Active instead.)")) A.client.from("team_players").delete().eq("id", id).then(function () { reloadTeam("Team Settings"); }); });
    });
    $("#bd-wipe", sec).addEventListener("click", function () {
      if (!confirm("Delete every game and box score on this team? The roster, assignments and members stay. This can't be undone.")) return;
      A.client.from("team_games").delete().eq("team_id", t.id).then(function (r) { if (r.error) return alert(r.error.message); A.client.from("teams").update({ last_upload_name: null, last_upload_at: null }).eq("id", t.id).then(function () { reloadTeam("Upload Your Stats"); }); });
    });
    $("#bd-deltm", sec).addEventListener("click", function () {
      var typed = prompt("Type the team's name to delete it for everyone:");
      if (typed && typed.trim() === t.name) A.client.from("teams").delete().eq("id", t.id).then(function () { S.team = ""; S.sec = ""; loadMine().then(teamPicker); });
    });
  }

  go();
})();
