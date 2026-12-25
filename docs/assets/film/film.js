/* Bradley Analytics Film Room (the Database dashboard's Film Room page; film-app.html): track game and practice film,
   in the browser.

   1. Add film -- a YouTube or Hudl link, or a video file -- to one of your teams (or your player profile). A Hudl game
      is brought in through the site's worker (worker/src/hudl.js) and played here with hls.js: no screen sharing.
   2. Calibrate -- click a few spots of the court on the film (corners, the lane, the half-court line...) and the rims,
      so every player's spot on the floor can be worked out in feet.
   3. Track -- the film runs through YOLO11 and the tracker on your own device (film-worker.js), frame by frame.
   4. Review -- check the teams and name the players (from your roster); fix any shot it got wrong.
   5. Save -- for everyone on the team: the box score, shot charts, heat maps, speed and distance, lineups and the
      team's playbook (film-analytics.js). Coaches can add the box score and the shots to Upload Your Stats.
   Everyone on a team (coaches, players, families) can add film and watch it (supabase/schema-9.sql). */
/* global BAFilmAnalytics, BAFilmCourt, YT */
(function () {
  "use strict";
  var FA = BAFilmAnalytics, FC = BAFilmCourt;
  var BASE = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]+$/, "") : "assets/film/"; })();
  var app = document.getElementById("film-app");
  var A = null, sb = null, me = null, teams = [], team = null, roster = [], sessions = [];
  var MAXW = 1920;                                   // frames are tracked at most this wide

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // small shiny-silver icons (in place of typed symbols: ▶ ❚❚ ✕ could show up as emoji on a phone)
  var SI_N = 0, SI_D = { play: "M7 5v14l12-7z", pause: "M6 5h4v14H6zM14 5h4v14h-4z", x: "M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z" };
  function SI(name, size) {
    var id = "frsi" + (++SI_N), z = size || 14;
    return '<svg class="ba-si" width="' + z + '" height="' + z + '" viewBox="0 0 24 24" aria-hidden="true" style="vertical-align:-.15em"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2=".35" y2="1">' +
      '<stop offset="0" stop-color="#fff"/><stop offset=".38" stop-color="#d9dde2"/><stop offset=".55" stop-color="#9aa1aa"/><stop offset=".8" stop-color="#eef1f4"/><stop offset="1" stop-color="#b9bec5"/></linearGradient></defs>' +
      '<path fill="url(#' + id + ')" d="' + SI_D[name] + '"/></svg>';
  }
  function $(s, r) { return (r || app).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || app).querySelectorAll(s)); }
  function h(html) { var d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild; }
  // a player as shown: his name, else his jersey number (once it's been read), else just "Player"
  function nameOf(p) { return p ? (p.name || (p.num ? "#" + p.num : "Player")) : ""; }
  function fmtT(t) { t = Math.max(0, t || 0); var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ":" + (s < 10 ? "0" : "") + s; }
  function pctTxt(m, a) { return a ? Math.round(100 * m / a) + "%" : "–"; }
  function ytId(u) {
    u = String(u || "").trim();
    var m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|live\/|shorts\/|embed\/))([A-Za-z0-9_-]{6,20})/) || u.match(/^([A-Za-z0-9_-]{11})$/);
    return m ? m[1] : null;
  }
  function teamName(k) { return k === "A" ? (team && (team.short_name || team.name) || "Us") : k === "B" ? (curMeta().opponent || "Opponent") : k === "ref" ? "Referees" : "Not a player"; }
  var job = null;                                    // the film being added (source, settings, calibration, tracking)
  var view = null;                                   // the session being watched
  function curMeta() { return (job && job.meta) || (view && view.data && view.data.meta) || {}; }

  // the players drawn on a frame (what the tracker showed: on the court, the ten)
  function shownIds(res) { return Object.keys(res.show || {}).map(Number); }
  // the tracker's clean-up, applied to the saved frames: stretches dropped, stretches moved to their player's place
  function applyFix(frames, fix) {
    if (!fix) return;
    var within = function (f, a, b) { return f.t >= a - 0.01 && f.t <= b + 0.01; };
    (fix.drop || []).forEach(function (d) {
      frames.forEach(function (f) {
        if (!f || !within(f, d[1], d[2])) return;
        f.P = (f.P || []).filter(function (q) { return q[0] !== d[0]; });
        if (f.S) f.S = f.S.filter(function (id) { return id !== d[0]; });
      });
    });
    (fix.moves || []).forEach(function (mv) {
      var map = {}; map[mv[0]] = mv[3]; if (mv.length > 4) map[mv[4]] = mv[5];
      frames.forEach(function (f) {
        if (!f || !within(f, mv[1], mv[2])) return;
        (f.P || []).forEach(function (q) { if (map[q[0]] != null) q[0] = map[q[0]]; });
        if (f.S) f.S = f.S.map(function (id) { return map[id] != null ? map[id] : id; });
      });
    });
  }
  // which of the tracker's two teams is ours: the one wearing our roster's numbers; else the one in our jersey colour
  function decideOurs(tracks, colors) {
    var named = (tracks || []).filter(function (t) { return t.slot != null && t.ours != null; })[0];
    if (named) return named.ours ? named.team : (named.team === "A" ? "B" : "A");     // (the coach named our starters)
    var rn = roster.map(function (r) { return String(r.number || ""); }).filter(Boolean), hit = { A: 0, B: 0 };
    (tracks || []).forEach(function (t) {
      if (t.slot == null || !t.num) return;
      var n = Object.keys(t.num).filter(function (k) { return t.num[k] >= 99; })[0] || Object.keys(t.num).sort(function (a, b) { return t.num[b] - t.num[a]; })[0];
      if (n && rn.indexOf(String(n)) >= 0) hit[t.team] = (hit[t.team] || 0) + 1;
    });
    if (hit.A !== hit.B) return hit.A > hit.B ? "A" : "B";
    return ourKeyBy(colors);
  }
  function ourKeyLive() {                             // (while tracking: the numbers read so far)
    var tr = Object.keys(job.slotInfo || {}).map(function (id) { var o = job.slotInfo[id], nm = null; if (o.num) { nm = {}; nm[o.num] = 99; } return { slot: 1, team: o.team, num: nm }; });
    return decideOurs(tr, job.colors);
  }

  // ------------------------------------------------------------------ the player card
  // Pointing at a player -- his body, the ring at his feet or the number over his head -- on any picture with the
  // tracking on it (2. Calibrate, 3. Track, a saved film): his photo, his name and number (from the Player Roster,
  // My Team > Members), his team and his game so far.
  function rosterOf(num, ours) { if (!num || !ours) return null; return roster.filter(function (r) { return String(r.number) === String(num); })[0] || null; }
  function hexRGB(h) { var n = parseInt(String(h || "#888888").slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  // which of the tracker's two teams (by its jersey colours) is ours: the one nearer "our colours" from step 1
  function ourKeyBy(cc) {
    var m = curMeta(); if (!m.ourColor || !cc || !cc.A || !cc.B) return "A";
    var d = function (a, b) { a = hexRGB(a); b = hexRGB(b); return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]); };
    var opp = m.oppColor || "#808080";
    return d(cc.A, m.ourColor) + d(cc.B, opp) <= d(cc.A, opp) + d(cc.B, m.ourColor) ? "A" : "B";
  }
  function card(o) {
    // o: num, ours (our team?), col, thumb, name, sub (a line under the name), groups: [[title, [[value, label], ...]], ...], note
    var r = rosterOf(o.num, o.ours), pic = (r && r.photo) || o.thumb || "", nm = (r && r.name) || o.name || "";
    var tn = o.ours ? teamName("A") : teamName("B");
    return '<div class="fr-pc"><div class="fr-pc-img' + (r && r.photo ? " real" : "") + '" style="border-color:' + esc(o.col || "#D4AF37") + (pic ? ";background-image:url(" + pic + ")" : "") + '">' + (pic ? "" : "<span>" + esc(o.num ? "#" + o.num : "?") + "</span>") + "</div>" +
      '<div class="fr-pc-who"><span class="fr-pc-num" style="color:' + esc(o.col || "#F5D370") + '">' + esc(o.num ? "#" + o.num : "#?") + "</span><b>" + esc(nm || (o.num ? "Number " + o.num : "Number not read yet")) + "</b>" +
      "<span class='fr-note'>" + esc(tn) + (r && r.position ? " · " + esc(r.position) : "") + (o.sub ? " · " + esc(o.sub) : "") + "</span></div></div>" +
      (o.groups || []).map(function (g) {
        return '<div class="fr-pc-k">' + esc(g[0]) + '</div><div class="fr-tip-g">' + g[1].map(function (x) { return "<div><i>" + esc(x[0]) + "</i>" + esc(x[1]) + "</div>"; }).join("") + "</div>";
      }).join("") + (o.note ? "<span class='fr-note'>" + esc(o.note) + "</span>" : "");
  }
  function placeTip(tip, host, e) {
    var r = host.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, tw = tip.offsetWidth || 236, th = tip.offsetHeight || 170;
    tip.style.left = (x + 18 + tw > r.width ? Math.max(4, x - tw - 14) : x + 18) + "px";
    tip.style.top = Math.max(4, Math.min(r.height - th - 4, y - 24)) + "px";
  }
  // the box (or its ring, or the number over it) under a point of the picture
  function boxAt(list, x, y) {
    var best = null, bd = 1e9;
    list.forEach(function (o) {
      var b = o.b, w = b[2] - b[0], pad = Math.max(8, w * 0.25);
      if (x < b[0] - pad || x > b[2] + pad || y < b[1] - Math.max(30, w * 0.9) || y > b[3] + Math.max(10, w * 0.3)) return;
      var dd = Math.abs(x - (b[0] + b[2]) / 2) + Math.abs(y - (b[1] + b[3]) / 2) * 0.6;
      if (dd < bd) { bd = dd; best = o; }
    });
    return best;
  }
  // a number pill over a player's head (the same on every picture): "#32", or "?" until it's been read
  function numPill(cx, x, y, label, col, fs, known) {
    cx.font = "800 " + fs + "px Helvetica, Arial, sans-serif";
    var tw = cx.measureText(label).width, ph = fs + 8, bx = x - tw / 2 - 7, by = y - ph - 6;
    cx.save(); cx.shadowColor = "rgba(0,0,0,.6)"; cx.shadowBlur = 6;
    cx.fillStyle = "rgba(10,9,7,.82)"; cx.beginPath(); if (cx.roundRect) cx.roundRect(bx, by, tw + 14, ph, ph / 2); else cx.rect(bx, by, tw + 14, ph); cx.fill(); cx.restore();
    cx.strokeStyle = col; cx.lineWidth = Math.max(1.4, fs / 9); cx.stroke();
    cx.fillStyle = known ? col : "rgba(255,255,255,.7)"; cx.fillText(label, bx + 7, by + fs + 1.5);
    // (a small pointer down to him)
    cx.beginPath(); cx.moveTo(x - 4, by + ph); cx.lineTo(x + 4, by + ph); cx.lineTo(x, by + ph + 5); cx.closePath(); cx.fillStyle = col; cx.fill();
  }

  // ------------------------------------------------------------------ start: who you are, your teams
  // The Film Room lives in the Database dashboard's Film Room page (film-app.html?embed=1&team=..., in a frame that
  // grows with it). Its parts, top to bottom: the Celtics demo (or the film being watched), the team's saved film,
  // and + Add Film (1. Film, 2. Calibrate, 3. Track, 4. Review, 5. Save -- any step already done can be gone back to).
  var EMBED = /[?&]embed=1\b/.test(location.search);
  var HUDL_BASE = (window.BA_HUDL_BASE || location.origin).replace(/\/+$/, "");
  var links = [];                                    // the team's plain film links (team_film: no tracking)
  function start() {
    A = window.BAAccount;
    if (!A) { app.innerHTML = '<p class="fr-warn">Accounts aren\'t switched on for this site yet.</p>'; return; }
    (A.ready || Promise.resolve()).then(function () {
      sb = A.client; me = A.user && A.user();
      if (!me) {
        app.innerHTML = '<div class="fr-empty"><b>Sign in to use the Film Room.</b><p>Film is kept with your team: coaches, players and families on it can add game and practice film and watch everything it tracked.</p>' +
          '<a class="fr-btn" href="account.html" target="_top">Sign in</a></div>';
        return;
      }
      return sb.from("team_members").select("role, team_id, teams(id, name, short_name, logo_url, kind, level, color_primary)").eq("user_id", me.id).then(function (r) {
        teams = (r.data || []).filter(function (x) { return x.teams; }).map(function (x) { return Object.assign({}, x.teams, { role: x.role }); });
        var want = new URLSearchParams(location.search).get("team");
        team = teams.filter(function (t) { return t.id === want; })[0] || teams[0] || null;
        shell();
        if (team) pickTeam(team.id);
      });
    });
  }
  // scrolling to a part of the Film Room: inside the dashboard the page around it scrolls (this frame doesn't)
  function scrollToEl(el) {
    if (!el) return;
    if (EMBED && window.frameElement) {
      try {
        var y = window.frameElement.getBoundingClientRect().top + el.getBoundingClientRect().top;
        window.top.postMessage({ type: "ba-scroll-to", y: y }, location.origin);
        return;
      } catch (e) {}
    }
    window.scrollTo({ top: el.getBoundingClientRect().top + window.pageYOffset - 90, behavior: "smooth" });
  }
  function shell() {
    var pick = !EMBED && teams.length > 1 ? '<div class="fr-top"><label style="margin:0">Team</label><select class="fr-team">' + teams.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (team && t.id === team.id ? " selected" : "") + ">" + esc(t.name) + (t.kind === "player" ? " (player profile)" : "") + "</option>";
    }).join("") + "</select></div>" : "";
    app.innerHTML =
      '<section class="fr-sec fr-demo-sec"><video class="fr-demo" src="assets/film/film-demo.mp4?v=5" poster="assets/film/film-demo.jpg?v=5" autoplay muted loop playsinline aria-label="The Film Room tracking a Celtics game"></video>' +
      '<p class="fr-note fr-demo-cap">What the Film Room does with your film: all ten players tracked in their team\'s colours with their numbers, the ball, and everyone on the digital court.</p></section>' +
      '<section class="fr-sec fr-view-sec fr-hidden"></section>' + pick +
      (teams.length ? '<section class="fr-sec"><div class="fr-k">Saved film</div><div class="fr-library"></div></section>' +
        '<section class="fr-sec fr-add-sec"><div class="fr-k">Add film</div><div class="fr-host fr-hidden"><div class="fr-yt"><div id="fr-yt-player"></div></div></div><div class="fr-work"><button class="fr-btn fr-add" type="button">+ Add Film</button></div></section>' :
        '<div class="fr-empty"><b>You\'re not on a team yet.</b><p>Create or join a team (or your player profile) in My Team, then come back to add film.</p></div>');
    var sel = $(".fr-team"); if (sel) sel.addEventListener("change", function () { pickTeam(sel.value); });
    bindAdd();
  }
  function bindAdd() { var add = $(".fr-add"); if (add) add.addEventListener("click", function () { newFilm(); }); }
  function addIdle() { var w = $(".fr-work"); if (!w) return; w.innerHTML = '<button class="fr-btn fr-add" type="button">+ Add Film</button>'; bindAdd(); }
  function pickTeam(id) {
    team = teams.filter(function (t) { return t.id === id; })[0];
    if (!EMBED) history.replaceState(null, "", "film-app.html?standalone=1&team=" + encodeURIComponent(id));
    roster = [];
    // the Player Roster (My Team > Members): photo, name, number. (Before supabase/schema-12.sql: no photos.)
    sb.from("team_players").select("id, name, number, position, photo, user_id").eq("team_id", id).order("name").then(function (r) {
      if (r.error) return sb.from("team_players").select("id, name, number, position").eq("team_id", id).order("name");
      return r;
    }).then(function (r) { roster = (r && r.data) || []; });
    library();
  }
  // a film to open straight away: from My Team's recent film (it leaves the film's id here), or ?open= in the address
  function wantOpen() {
    var id = new URLSearchParams(location.search).get("open");
    try { var s = sessionStorage.getItem("ba-film-open"); if (s) { id = s; sessionStorage.removeItem("ba-film-open"); } } catch (e) {}
    return id;
  }
  function thumbOf(s) {
    var sm = s.summary || {};
    if (s.youtube_id) return "https://i.ytimg.com/vi/" + encodeURIComponent(s.youtube_id) + "/mqdefault.jpg";
    if (sm.thumb && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(sm.thumb)) return sm.thumb;
    return "";
  }
  function library() {
    var box = $(".fr-library");
    if (!box) return;
    box.innerHTML = "<p class='fr-note'>Loading…</p>";
    Promise.all([
      sb.from("film_sessions").select("id, title, kind, played_on, opponent, source, youtube_id, video_path, video_url, data_path, duration, status, summary, created_by, created_at").eq("team_id", team.id).order("created_at", { ascending: false })
        .then(function (r) { return r.error && /video_url/.test(r.error.message || "") ? sb.from("film_sessions").select("id, title, kind, played_on, opponent, source, youtube_id, video_path, data_path, duration, status, summary, created_by, created_at").eq("team_id", team.id).order("created_at", { ascending: false }) : r; }),
      sb.from("team_film").select("id, title, url, kind, played_on, note, created_at").eq("team_id", team.id).order("created_at", { ascending: false }).then(function (r) { return r; }, function () { return { data: [] }; })
    ]).then(function (rs) {
      var r = rs[0];
      if (r.error) { box.innerHTML = "<p class='fr-warn'>The Film Room isn't set up on this site yet (supabase/schema-9.sql). " + esc(r.error.message) + "</p>"; return; }
      sessions = r.data || []; links = (rs[1] && rs[1].data) || [];
      if (!sessions.length && !links.length) { box.innerHTML = '<div class="fr-empty"><b>No film yet.</b><p>Add a game or a practice below: a YouTube or Hudl link, or a video file.</p></div>'; return; }
      box.innerHTML = "<div class='fr-lib'>" + sessions.map(function (s) {
        var sm = s.summary || {}, sc = sm.score ? (sm.score.A || 0) + "–" + (sm.score.B || 0) : "", th = thumbOf(s);
        return '<div class="fr-item" data-id="' + esc(s.id) + '" tabindex="0"><div class="im"' + (th ? ' style="background-image:url(' + th + ')"' : "") + '>' + (th ? "" : '<span class="ph">' + SI("play", 26) + "</span>") +
          "<b>" + esc(s.kind) + "</b>" + (sc ? "<em>" + esc(sc) + "</em>" : "") + (s.duration ? "<i>" + fmtT(s.duration) + "</i>" : "") + "</div><div class='tx'><strong>" + esc(s.title) + "</strong><span>" +
          esc(s.played_on || (s.created_at || "").slice(0, 10)) + (s.opponent ? " · vs " + esc(s.opponent) : "") + (sm.players ? " · " + sm.players.length + " players tracked" : "") +
          (s.status === "processing" ? " · saving…" : "") + "</span></div></div>";
      }).join("") + links.map(function (l) {
        var y = ytId(l.url), th = y ? "https://i.ytimg.com/vi/" + y + "/mqdefault.jpg" : "";
        return '<a class="fr-item" href="' + esc(l.url) + '" target="_blank" rel="noopener"><div class="im"' + (th ? ' style="background-image:url(' + th + ')"' : "") + ">" + (th ? "" : '<span class="ph">' + SI("play", 26) + "</span>") +
          "<b>" + esc(l.kind || "film") + " · link</b></div><div class='tx'><strong>" + esc(l.title) + "</strong><span>" + esc(l.played_on || (l.created_at || "").slice(0, 10)) + (l.note ? " · " + esc(l.note) : "") + "</span></div></a>";
      }).join("") + "</div>";
      $$(".fr-item[data-id]", box).forEach(function (it) {
        it.addEventListener("click", function () { openSession(it.getAttribute("data-id")); });
        it.addEventListener("keydown", function (e) { if (e.key === "Enter") openSession(it.getAttribute("data-id")); });
        previewOnHover(it, sessions.filter(function (x) { return x.id === it.getAttribute("data-id"); })[0]);
      });
      var want = wantOpen();
      if (want && !view && sessions.some(function (x) { return x.id === want; })) openSession(want);
    });
  }
  // a saved film's card: pointing at it plays a few silent seconds of the film itself (when its video is saved here)
  function previewOnHover(card, s) {
    if (!s || !s.video_path || !window.matchMedia("(hover: hover)").matches) return;
    var im = card.querySelector(".im"), v = null, url = null;
    card.addEventListener("mouseenter", function () {
      var go = function () {
        if (!card.matches(":hover")) return;
        v = document.createElement("video"); v.muted = true; v.playsInline = true; v.loop = true; v.preload = "auto"; v.className = "pv"; v.src = url;
        v.addEventListener("loadedmetadata", function () { v.currentTime = Math.min(v.duration * 0.3, 60); v.play().catch(function () {}); });
        im.appendChild(v);
      };
      if (url) go(); else sb.storage.from("film").createSignedUrl(videoPaths(s.video_path)[0], 3600).then(function (r) { if (r.data) { url = r.data.signedUrl; go(); } });
    });
    card.addEventListener("mouseleave", function () { if (v) { v.pause(); v.remove(); v = null; } });
  }

  // ------------------------------------------------------------------ 1. add film
  // The steps across the top of + Add Film: the one you're on, and any step already done (a click goes back to it).
  var STEPS = ["Film", "Calibrate", "Track", "Review", "Save"];
  function steps(on) {
    if (job) { job.at = on; job.max = Math.max(job.max || 0, on); }
    return '<div class="fr-steps">' + STEPS.map(function (n, i) {
      var can = job && i !== on && i <= (job.max || 0) && i < 4 && !job.running && !(i >= 2 && !(job.frames && job.frames.length)) && !job.saved;
      return '<button type="button" class="' + (i === on ? "on" : i < (job ? job.max : 0) || (job && job.saved) ? "done" : "") + (can ? " can" : "") + '" data-go="' + i + '"' + (can ? "" : " disabled") + '><i>' + (i + 1) + "</i>" + n + "</button>";
    }).join('<span class="ln"></span>') + "</div>";
  }
  function bindSteps(w) {
    $$(".fr-steps button.can", w).forEach(function (b) { b.addEventListener("click", function () { goStep(+b.getAttribute("data-go")); }); });
  }
  function goStep(i) {
    if (!job || job.running) return;
    if (i === 0) return filmStep();
    if (i === 1) return calibrate();
    if (i === 2) return track();
    if (i === 3) return job.result ? drawReview() : review();
  }
  function isHudl(u) { return /^https?:\/\/([\w-]+\.)*hudl\.com\//i.test(u || ""); }
  function newFilm() {
    stopView();
    var c = team && team.color_primary && /^#[0-9a-f]{6}$/i.test(team.color_primary) ? team.color_primary.toUpperCase() : "#FFFFFF";
    job = { src: "link", meta: { court: team && /college|ncaa/i.test(team.level || "") ? "ncaa" : team && /pro/i.test(team.level || "") ? "nba" : "hs", fps: 8, fixed: false,
      ourColor: c, oppColor: c === "#FFFFFF" ? "#1F3A93" : "#FFFFFF", kind: "game", date: new Date().toISOString().slice(0, 10), mode: "fast" } };
    filmStep();
  }
  function filmStep() {
    var w = $(".fr-work"), m = job.meta, src = job.src || "link";
    var courtOpts = Object.keys(FA.COURTS).map(function (k) { return '<option value="' + k + '"' + (k === m.court ? " selected" : "") + ">" + esc(FA.COURTS[k].name) + "</option>"; }).join("");
    var sel = function (v, cur) { return v === cur ? " selected" : ""; };
    w.innerHTML = '<div class="fr-card">' + steps(0) +
      '<div class="fr-pills"><button type="button" class="fr-pill' + (src === "link" ? " on" : "") + '" data-src="link">YouTube/Hudl Video Link</button><button type="button" class="fr-pill' + (src === "upload" ? " on" : "") + '" data-src="upload">Video file</button></div>' +
      '<div class="fr-row"><div class="src-yt' + (src === "link" ? "" : " fr-hidden") + '"><label>YouTube/Hudl Video Link</label><input type="url" class="f-yt" placeholder="https://www.youtube.com/watch?v=...   or   https://fan.hudl.com/..." value="' + esc(job.link || "") + '">' +
      '<p class="fr-note">A Hudl game (the link of its page, or of the schedule\'s Watch) is brought straight into the Film Room and tracked here: nothing to share or download.</p></div>' +
      '<div class="src-up' + (src === "upload" ? "" : " fr-hidden") + '"><label>Video file</label><input type="file" class="f-file" accept="video/*">' + (job.file ? '<p class="fr-note">Picked: ' + esc(job.file.name) + "</p>" : "") +
      '<label style="margin-top:8px"><input type="checkbox" class="f-has"> I have a tracking file for it (made on a computer with the Film Room\'s Ultralytics script, <code>scripts/film/ba_film.py</code>)</label>' +
      '<input type="file" class="f-track fr-hidden" accept=".json,application/json"></div></div>' +
      '<div class="fr-row"><div><label>Title</label><input type="text" class="f-title" maxlength="120" placeholder="vs Central, home" value="' + esc(m.title || "") + '"></div>' +
      '<div><label>Game or practice</label><select class="f-kind"><option value="game"' + sel("game", m.kind) + '>Game</option><option value="practice"' + sel("practice", m.kind) + '>Practice</option></select></div>' +
      '<div><label>Date</label><input type="date" class="f-date" value="' + esc(m.date || "") + '"></div>' +
      '<div><label>Opponent (games)</label><input type="text" class="f-opp" maxlength="80" placeholder="Central" value="' + esc(m.opponent || "") + '"></div></div>' +
      '<div class="fr-row"><div><label>Your jersey colour</label>' + swatch("f-color", m.ourColor) + '</div><div><label>Their jersey colour</label>' + swatch("f-ocolor", m.oppColor) + "</div>" +
      '<div><label>Court</label><select class="f-court">' + courtOpts + "</select></div>" +
      '<div><label>Camera</label><select class="f-cam"><option value="moving"' + sel(false, !!m.fixed) + '>Moving (a broadcast, someone filming)</option><option value="fixed"' + sel(true, !!m.fixed) + ">Fixed (on a tripod, never moves)</option></select></div></div>" +
      '<div class="fr-row"><div><label>Detail</label><select class="f-fps"><option value="5"' + sel(5, m.fps) + '>Fast (5 frames a second)</option><option value="8"' + sel(8, m.fps) + '>Standard (8 a second)</option><option value="12"' + sel(12, m.fps) + ">Fine (12 a second)</option></select></div>" +
      '<div class="src-mode"><label>While it tracks</label><select class="f-mode"><option value="play"' + sel("play", m.mode) + '>Watch it at normal speed</option><option value="fast"' + sel("fast", m.mode) + ">Every frame, as fast as this device can (most detail)</option></select></div>" +
      '<div><label>Body tracking</label><select class="f-pose"><option value="0"' + sel(false, !!m.pose) + '>Off</option><option value="1"' + sel(true, !!m.pose) + ">On: each player's joints (about twice as slow)</option></select></div></div>" +
      '<div class="fr-row src-yt-live' + (src === "link" ? "" : " fr-hidden") + '"><div><label class="fr-check"><input type="checkbox" class="f-live"' + (m.live ? " checked" : "") + '> A live YouTube game: track it as it\'s played and show the players live on the home page (beta)</label></div></div>' +
      '<p class="fr-note">Best results: the whole court (or the half being played) in view, a steady camera, 720p or better. Works best on a computer with Chrome or Edge (it uses the graphics card). ' +
      'A YouTube video plays in this page while it\'s tracked, so keep this tab open and in front.</p>' +
      '<div class="fr-top fr-actions"><button class="fr-btn f-next" type="button">Next: calibrate</button>' + (team && team.role === "coach" ? '<button class="fr-btn ghost f-linkonly' + (src === "link" ? "" : " fr-hidden") + '" type="button">Just save the link (no tracking)</button>' : "") +
      '<button class="fr-btn ghost f-cancel" type="button">Cancel</button><span class="fr-warn f-msg"></span></div></div>';
    bindSteps(w);
    var cam = $(".f-cam", w); cam.value = m.fixed ? "fixed" : "moving";
    bindSwatch($(".f-color", w)); bindSwatch($(".f-ocolor", w));
    $$(".fr-pill", w).forEach(function (p) { p.addEventListener("click", function () {
      src = p.getAttribute("data-src"); $$(".fr-pill", w).forEach(function (q) { q.classList.toggle("on", q === p); });
      $(".src-yt", w).classList.toggle("fr-hidden", src !== "link"); $(".src-up", w).classList.toggle("fr-hidden", src !== "upload");
      $(".src-yt-live", w).classList.toggle("fr-hidden", src !== "link"); $(".src-mode", w).classList.toggle("fr-hidden", false);
      var lo = $(".f-linkonly", w); if (lo) lo.classList.toggle("fr-hidden", src !== "link");
    }); });
    $(".f-cancel", w).addEventListener("click", function () { cleanup(); job = null; addIdle(); });
    $(".f-has", w).addEventListener("change", function (e) { $(".f-track", w).classList.toggle("fr-hidden", !e.target.checked); });
    function readForm() {
      m.title = $(".f-title", w).value.trim(); m.kind = $(".f-kind", w).value; m.date = $(".f-date", w).value; m.opponent = $(".f-opp", w).value.trim();
      m.court = $(".f-court", w).value; m.fixed = $(".f-cam", w).value === "fixed"; m.ourColor = $(".f-color", w).getAttribute("data-v"); m.oppColor = $(".f-ocolor", w).getAttribute("data-v");
      m.fps = +$(".f-fps", w).value; m.pose = $(".f-pose", w).value === "1"; m.mode = $(".f-mode", w).value; m.live = src === "link" && $(".f-live", w).checked;
      m.teamNames = { A: team.short_name || team.name, B: m.opponent || "Opponent" };
    }
    var lo = $(".f-linkonly", w);
    if (lo) lo.addEventListener("click", function () {
      readForm();
      var link = ($(".f-yt", w).value || "").trim(), msg = $(".f-msg", w);
      if (!/^https?:\/\/\S+\.\S+/.test(link)) { msg.textContent = "Paste the link first."; return; }
      lo.disabled = true;
      sb.from("team_film").insert({ team_id: team.id, title: (m.title || (m.kind === "game" ? "Game" : "Practice") + (m.opponent ? " vs " + m.opponent : "")).slice(0, 120), url: link, kind: m.kind, played_on: m.date || null })
        .then(function (r) { if (r.error) { lo.disabled = false; msg.textContent = r.error.message; return; } job = null; addIdle(); library(); });
    });
    $(".f-next", w).addEventListener("click", function () {
      var msg = $(".f-msg", w), nb = $(".f-next", w);
      readForm();
      var prevKey = job.srcKey, key;
      if (src === "link") {
        var link = ($(".f-yt", w).value || "").trim(), id = ytId(link);
        if (id) { key = "yt:" + id; }
        else if (isHudl(link)) { key = "hudl:" + link; }
        else { msg.textContent = /^https?:\/\//.test(link) ? "That link isn't YouTube or Hudl. Download the video and add it as a file instead." : "Paste a YouTube or Hudl link."; return; }
        job.link = link;
      } else {
        var f = $(".f-file", w).files[0] || job.file;
        if (!f) { msg.textContent = "Pick a video file."; return; }
        key = "file:" + f.name + ":" + f.size;
        job.file = f;
      }
      // a different film than before: everything after step 1 starts over
      if (prevKey && prevKey !== key) resetSource();
      job.src = src; job.srcKey = key;
      if (!m.title) m.title = (m.kind === "game" ? "Game" : "Practice") + (m.opponent ? " vs " + m.opponent : "") + " · " + m.date;
      if (src === "link" && /^yt:/.test(key)) { job.source = "youtube"; job.yt = key.slice(3); }
      else if (src === "link") {
        job.source = "hls";
        if (job.hlsUrl) return calibrate();
        nb.disabled = true; msg.innerHTML = '<span class="fr-note">Bringing in the game from Hudl…</span>';
        return hudlResolve(job.link).then(function (r) {
          job.hlsUrl = r.url; job.hudlTitle = r.title;
          if (r.title && /^(Game|Practice)( vs .*)? · /.test(m.title) && !$(".f-title", w).value.trim()) m.title = r.title.slice(0, 120);
          calibrate();
        }).catch(function (e) { nb.disabled = false; msg.textContent = String(e.message || e); });
      } else {
        job.source = "upload";
        var tf = $(".f-has", w).checked && $(".f-track", w).files[0];
        if (tf) {                                        // a tracking file from ba_film.py: no tracking here
          msg.textContent = "Reading the tracking file…";
          return tf.text().then(function (txt) {
            var d = JSON.parse(txt);
            if (d.kind !== "ba-film-track" || !d.frames) throw new Error("That isn't a Film Room tracking file.");
            job.imported = true; job.meta.fps = d.meta.fps; job.backend = d.meta.backend;
            job.frames = d.frames.map(function (q) { return { t: q[0], P: q[1], B: q[2], M: q[3], cut: !!q[4], S: q[5] || null, H: q[6] || null, R: q[7] || null, U: q[8] || null }; });
            job.tracks = d.tracks; job.thumbs = {}; job.fileWH = [d.meta.W, d.meta.H];
            calibrate();
          }).catch(function (e) { msg.textContent = String(e.message || e); });
        }
      }
      calibrate();
    });
  }
  // the film changed in step 1: the loaded video, the calibration and the tracking are dropped
  function resetSource() {
    cleanup();
    if (job.hls) try { job.hls.destroy(); } catch (e) {}
    ["video", "player", "hls", "hlsUrl", "stream", "capVideo", "cropped", "W", "H", "duration", "calib", "frames", "tracks", "thumbs", "result", "labels", "imported", "startT", "calT", "roi", "colors", "thumb"].forEach(function (k) { delete job[k]; });
    job.max = 0;
  }
  // a Hudl link -> the game's video stream (through the site's worker: /hudl/resolve), at 720p when it has it
  function hudlResolve(link) {
    return fetch(HUDL_BASE + "/hudl/resolve?u=" + encodeURIComponent(link)).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.hls) throw new Error(j.error || "Couldn't reach Hudl just now (" + r.status + "). Try again in a minute.");
        var vs = (j.variants || []).slice().sort(function (a, b) { return a.h - b.h; });
        var v = vs.filter(function (x) { return x.h >= 700 && x.h <= 760; })[0] || vs.filter(function (x) { return x.h >= 540; })[0] || vs[vs.length - 1];
        return { url: v ? v.hls : j.hls, title: j.title || "" };
      });
    });
  }
  // the colour pickers: the same picker as the dashboard's (a swatch; a click opens the square, the hue bar and the
  // colour code)
  function swatch(cls, v) { v = /^#[0-9a-f]{6}$/i.test(v || "") ? v.toUpperCase() : "#FFFFFF"; return '<button type="button" class="fr-swatch ' + cls + '" data-v="' + v + '" style="background:' + v + '" aria-label="Pick a colour"></button>'; }
  function bindSwatch(btn, onChange) {
    if (!btn) return;
    btn.addEventListener("click", function () {
      var old = document.querySelector(".bd-cp"); if (old) old.remove();
      var hsv = hexToHsv(btn.getAttribute("data-v")), cur = btn.getAttribute("data-v");
      var pop = document.createElement("div"); pop.className = "bd-cp";
      pop.innerHTML = '<div class="bd-cp-sv"><div class="bd-cp-w"></div><div class="bd-cp-b"></div><i class="bd-cp-dot"></i></div><div class="bd-cp-hue"><i class="bd-cp-knob"></i></div><input class="bd-cp-hex" maxlength="7" spellcheck="false" aria-label="Color code">';
      document.body.appendChild(pop);
      var r = btn.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 236)) + "px";
      pop.style.top = (r.bottom + 6 + 230 > window.innerHeight ? Math.max(8, r.top - 236) : r.bottom + 6) + "px";
      var sv = pop.querySelector(".bd-cp-sv"), hue = pop.querySelector(".bd-cp-hue"), inp = pop.querySelector(".bd-cp-hex");
      function paint(fromInput) {
        cur = hsvToHex(hsv[0], hsv[1], hsv[2]);
        sv.style.background = "hsl(" + hsv[0] + ",100%,50%)";
        pop.querySelector(".bd-cp-dot").style.cssText = "left:" + (hsv[1] * 100) + "%;top:" + ((1 - hsv[2]) * 100) + "%";
        pop.querySelector(".bd-cp-knob").style.left = (hsv[0] / 360 * 100) + "%";
        if (!fromInput) inp.value = cur;
        btn.style.background = cur; btn.setAttribute("data-v", cur);
      }
      function drag(el, fn) {
        var move = function (ev) { var b = el.getBoundingClientRect(), p = ev.touches ? ev.touches[0] : ev; fn(Math.min(1, Math.max(0, (p.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (p.clientY - b.top) / b.height))); paint(); ev.preventDefault(); };
        var up = function () { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); document.removeEventListener("touchmove", move); document.removeEventListener("touchend", up); };
        el.addEventListener("mousedown", function (ev) { move(ev); document.addEventListener("mousemove", move); document.addEventListener("mouseup", up); });
        el.addEventListener("touchstart", function (ev) { move(ev); document.addEventListener("touchmove", move, { passive: false }); document.addEventListener("touchend", up); }, { passive: false });
      }
      drag(sv, function (x, y) { hsv[1] = x; hsv[2] = 1 - y; });
      drag(hue, function (x) { hsv[0] = Math.min(359.9, x * 360); });
      inp.addEventListener("input", function () { var v = inp.value.trim(); if (!/^#/.test(v)) v = "#" + v; if (/^#[0-9a-f]{6}$/i.test(v)) { hsv = hexToHsv(v); paint(true); } });
      function close() { pop.remove(); document.removeEventListener("mousedown", outside, true); if (onChange) onChange(cur); }
      function outside(ev) { if (!pop.contains(ev.target) && ev.target !== btn) close(); }
      inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === "Escape") close(); });
      setTimeout(function () { document.addEventListener("mousedown", outside, true); }, 0);
      paint();
    });
  }
  function hexToHsv(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""), n = m ? parseInt(m[1], 16) : 0xffffff;
    var r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) h = mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return [(h + 360) % 360, mx ? d / mx : 0, mx];
  }
  function hsvToHex(h, sat, v) {
    var c = v * sat, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return "#" + [r, g, b].map(function (q) { return ("0" + Math.round((q + m) * 255).toString(16)).slice(-2); }).join("").toUpperCase();
  }

  // ------------------------------------------------------------------ the film itself: a video element, or YouTube
  // A file: a <video>, stepped frame by frame. YouTube: its player in the page, captured (this tab, cropped to the
  // player) while it plays -- YouTube doesn't let a page read its video otherwise.
  function loadSource(stage) {
    if (job.source === "upload" || job.source === "hls") {
      var v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "auto";
      stage.appendChild(v);
      job.video = v;
      var ready = job.source === "hls" ? attachStream(v, job.hlsUrl).then(function (hls) { job.hls = hls; }) : Promise.resolve(v.src = URL.createObjectURL(job.file));
      return ready.then(function () {
        return new Promise(function (res, rej) {
          var go = function () {
            var k = Math.min(1, MAXW / v.videoWidth); job.W = Math.round(v.videoWidth * k); job.H = Math.round(v.videoHeight * k); job.duration = v.duration;
            // a Hudl stream: the same calls as YouTube's player, so it can play while it's tracked
            job.player = { getCurrentTime: function () { return v.currentTime; }, getDuration: function () { return v.duration; },
              getPlayerState: function () { return v.ended ? 0 : v.paused ? 2 : 1; }, playVideo: function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); },
              pauseVideo: function () { v.pause(); }, seekTo: function (t) { v.currentTime = t; }, setPlaybackRate: function (r) { v.playbackRate = r; } };
            v.currentTime = job.startT != null ? job.startT : Math.min(5, v.duration / 3); v.onseeked = function () { v.onseeked = null; res(); };
          };
          if (v.readyState >= 1 && v.videoWidth) go(); else v.onloadedmetadata = function () { v.onloadedmetadata = null; if (v.videoWidth) go(); else v.addEventListener("loadeddata", go, { once: true }); };
          v.onerror = function () { rej(new Error(job.source === "hls" ? "The Hudl video couldn't be loaded. Try again in a minute." : "This browser can't play that video file. Try an MP4 (H.264).")); };
        });
      });
    }
    // YouTube: its player lives in one place for calibrating and tracking (moving an iframe reloads it)
    $(".fr-host").classList.remove("fr-hidden");
    $(".fr-host .fr-yt").innerHTML = '<div id="fr-yt-player"></div>';
    void stage;
    return ytApi().then(function () {
      return new Promise(function (res) {
        job.player = new YT.Player("fr-yt-player", { videoId: job.yt, playerVars: { rel: 0, modestbranding: 1, playsinline: 1, controls: 1 },
          events: { onReady: function () { job.duration = job.player.getDuration(); res(); } } });
      });
    });
  }
  var ytLoading = null;
  function ytApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (!ytLoading) ytLoading = new Promise(function (res) {
      window.onYouTubeIframeAPIReady = function () { res(); };
      var s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(s);
    });
    return ytLoading;
  }
  // a Hudl game (or any HLS stream): hls.js plays it in a <video> (Safari plays HLS itself). Its pieces come through
  // the site's worker, so the picture can be read for tracking.
  var hlsLoading = null;
  function needHls() {
    if (window.Hls) return Promise.resolve();
    if (!hlsLoading) hlsLoading = new Promise(function (res, rej) {
      var s2 = document.createElement("script"); s2.src = BASE + "hls/hls.light.min.js?v=1"; s2.onload = function () { res(); }; s2.onerror = function () { hlsLoading = null; rej(new Error("The video player couldn't load.")); };
      document.head.appendChild(s2);
    });
    return hlsLoading;
  }
  function attachStream(v, url) {
    return needHls().then(function () {
      if (window.Hls && window.Hls.isSupported()) {
        var hls = new window.Hls({ maxBufferLength: 40, maxMaxBufferLength: 90, backBufferLength: 30, startFragPrefetch: true, fragLoadingMaxRetry: 6, manifestLoadingMaxRetry: 4 });
        hls.on(window.Hls.Events.ERROR, function (e, d) {
          if (!d.fatal) return;
          if (d.type === window.Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad(); else if (d.type === window.Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        });
        hls.loadSource(url); hls.attachMedia(v);
        return hls;
      }
      if (v.canPlayType("application/vnd.apple.mpegurl")) { v.crossOrigin = "anonymous"; v.src = url; return null; }
      throw new Error("This browser can't play the Hudl video.");
    });
  }
  // capturing this tab, cropped to the YouTube player (Chrome's Region Capture; otherwise cropped by its position)
  function startCapture() {
    if (job.stream || job.source === "hls" || job.source === "upload") return Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return Promise.reject(new Error("This browser can't capture the YouTube player. Use Chrome or Edge on a computer, or add the video as a file."));
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, displaySurface: "browser" }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude" }).then(function (stream) {
      job.stream = stream;
      var track = stream.getVideoTracks()[0], box = document.querySelector(".fr-host .fr-yt");
      // (the player's own box, captured on its own where the browser gives it -- it has to stand on its own for that -- else
      // the whole tab, the player cut out of it in grab())
      box.style.isolation = "isolate"; box.style.transformStyle = "flat"; job.cropped = false;
      var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = stream;
      var came = function (ms) { return new Promise(function (res) { var n = 0; setTimeout(function () { res(n > 0); }, ms); (function nx() { v.requestVideoFrameCallback(function () { if (++n >= 2) res(true); else nx(); }); })(); }); };
      var crop = window.RestrictionTarget && track.restrictTo ? RestrictionTarget.fromElement(box).then(function (rt) { return track.restrictTo(rt); }).then(function () { v.play().catch(function () {}); return came(1800); }).then(function (ok) { if (ok) job.cropped = true; else return track.restrictTo(null); }).catch(function () {}) : Promise.resolve();
      return crop.then(function () {
        job.capVideo = v;
        track.addEventListener("ended", function () { job.stream = null; if (job.running) job.stopReason = "The capture was stopped."; });
        return v.play();
      });
    });
  }
  // the picture on screen and its exact moment in the film: a playing video's currentTime runs ahead of the frame it
  // shows, so the frame is taken when the browser presents it (requestVideoFrameCallback) with that frame's own time --
  // else the rings sit a fraction of a second off the players on a saved film
  function grabTimed(t) {
    var v = job.video;
    if ((job.source === "hls" || job.source === "upload") && v && v.requestVideoFrameCallback && !v.paused) {
      return new Promise(function (res, rej) {
        var done = false, to = setTimeout(function () { if (!done) { done = true; grab().then(function (bm) { res({ bm: bm, t: t }); }, rej); } }, 250);
        v.requestVideoFrameCallback(function (now, md) {
          if (done) return; done = true; clearTimeout(to);
          createImageBitmap(v, { resizeWidth: job.W, resizeHeight: job.H, resizeQuality: "medium" }).then(function (bm) { res({ bm: bm, t: md.mediaTime }); }, rej);
        });
      });
    }
    return grab().then(function (bm) { return { bm: bm, t: t }; });
  }
  // the current picture of the film, as an ImageBitmap at tracking size
  function grab() {
    if (job.source === "upload" || job.source === "hls") return createImageBitmap(job.video, { resizeWidth: job.W, resizeHeight: job.H, resizeQuality: "medium" });
    var v = job.capVideo, box = document.querySelector(".fr-host .fr-yt");
    if (!v || !v.videoWidth) return Promise.reject(new Error("no capture"));
    if (job.cropped) {
      if (!job.W) { var k = Math.min(1, MAXW / v.videoWidth); job.W = Math.round(v.videoWidth * k); job.H = Math.round(v.videoHeight * k); }
      return createImageBitmap(v, { resizeWidth: job.W, resizeHeight: job.H, resizeQuality: "medium" });
    }
    // not cropped by the browser: the player's spot in the captured tab
    var r = box.getBoundingClientRect(), kx = v.videoWidth / window.innerWidth, ky = v.videoHeight / window.innerHeight;
    var sx = Math.max(0, r.left * kx), sy = Math.max(0, r.top * ky), sw = Math.min(v.videoWidth - sx, r.width * kx), sh = Math.min(v.videoHeight - sy, r.height * ky);
    if (!job.W) { var k2 = Math.min(1, MAXW / sw); job.W = Math.round(sw * k2); job.H = Math.round(sh * k2); }
    return createImageBitmap(v, sx, sy, sw, sh, { resizeWidth: job.W, resizeHeight: job.H, resizeQuality: "medium" });
  }

  // the court from the spots clicked: the camera that would see them there (film-find.js) -- so spots along one line, or one a
  // little off, still give the court -- else, for a picture no camera model fits, the plain flat mapping
  function courtFrom(pairs, w, h, lens) {
    if (pairs.length < 4) return null; var F = window.BAFilmFind, k = F ? F.W / w : 1, sv = null, add = lens && F ? [lens, w / 2, h / 2, w / 2, 1] : [];
    if (add.length) pairs = pairs.map(function (p) { return { img: F.unbend(lens, w / 2, h / 2, w / 2, p.img[0], p.img[1]), court: p.court }; });
    if (F) { try { sv = F.solve(pairs.map(function (p) { return [[p.img[0] * k, p.img[1] * k], p.court]; }), F.W, Math.round(h * k)); } catch (e) { sv = null; } }
    if (sv && sv.err < 14) { var I = F.inv(F.homog(sv.v, F.W, Math.round(h * k))); if (I) return [I[0] * k, I[1] * k, I[2], I[3] * k, I[4] * k, I[5], I[6] * k, I[7] * k, I[8]].concat(add); }
    var H = null; try { H = FA.homography(pairs.map(function (p) { return p.img; }), pairs.map(function (p) { return p.court; })); } catch (e2) {} return H && FA.inv3(H) ? H.concat(add) : null;
  }

  // ------------------------------------------------------------------ 2. calibrate
  function calibrate() {
    var w = $(".fr-work"), C = FA.court(job.meta.court);
    job.calib = job.calib || { court: job.meta.court, fixed: job.meta.fixed, keyframes: [] };
    var tracked = !!(job.frames && job.frames.length);
    w.innerHTML = '<div class="fr-card">' + steps(1) +
      '<ol class="cal-how"><li><b>Find tip-off.</b> Drag the time bar under the video to the opening tip and press <b>Tip-off is here</b> (warm-ups before it are skipped: tracking starts there).</li>' +
      '<li><b>Click a gold dot on the court diagram</b> (on the right), <b>then click that exact spot on the video.</b> It turns green.</li>' +
      '<li><b>Do at least 4</b>, spread out. Gold lines then appear over the video: when they sit on the court\'s lines, it\'s right, and every player on the floor gets his outline and number (point at one for his card).</li>' +
      '<li><b>Can\'t see a corner?</b> You don\'t need corners. Any 4 dots you can see work: the free-throw line ends, where the lane meets the baseline, the top of the three-point arc, the center circle, the half-court line. ' +
      'Just not all on one line. Or move the time bar to a moment with more of the court in view and click the spots there: tip-off stays where you set it.</li>' +
      '<li>Clicked the video first? Fine: then click which dot that was. A wrong one: click its remove button in the list.</li></ol>' +
      '<div class="fr-split"><div><div class="fr-stage click"><div class="cal-src"></div><canvas class="cal-cv"></canvas><div class="fr-tip fr-hidden cal-tip"></div></div>' +
      '<p class="fr-note cal-who"></p><p class="fr-note cal-lens"></p>' +
      '<div class="fr-top cal-time"></div><div class="fr-top"><button class="fr-btn cal-find" type="button">Find the court for me</button><span class="fr-note cal-found">For film from up in the stands. It finds the lines itself and stays on them as the camera moves. No dots to click.</span></div></div>' +
      '<div><div class="cal-court"></div><div class="fr-top"><button class="fr-btn small ghost cal-rimL" type="button">Click the left rim</button><button class="fr-btn small ghost cal-rimR" type="button">Click the right rim</button></div>' +
      // the starting five, named by the coach on this frame: the tracker starts knowing who each of them is (stronger
      // than any jersey read), and keeps them all game
      '<div class="cal-lineup"><b>Starting five</b> <span class="fr-note">(optional: who\'s who on this frame)</span>' +
      '<div class="fr-top"><select class="cal-player"><option value="">Pick a player from your roster…</option><option value="__ref">Not a player (a referee, a coach)</option>' +
      roster.map(function (r) { return '<option value="' + esc(r.id) + '">' + esc((r.number ? "#" + r.number + " " : "") + (r.name || "")) + "</option>"; }).join("") +
      '</select><button class="fr-btn small cal-arm" type="button">Click a player on the video</button><button class="fr-btn small ghost cal-unassign" type="button">Clear</button></div>' +
      '<p class="fr-note cal-assign-status">' + (roster.length ? "Once the court is set and the players have outlines, pick a player, press the button, then click him." : "Add your players in My Team → Player Roster to name them here.") + "</p></div>" +
      '<ul class="fr-pairs"></ul><p class="fr-note cal-err"></p></div></div>' +
      '<div class="fr-top fr-actions"><button class="fr-btn ghost cal-back" type="button">&lsaquo; Back</button><button class="fr-btn cal-go" type="button">' + (tracked ? "Next: review" : "Next: track the film") + '</button><button class="fr-btn ghost cal-skip" type="button">Skip (no court spots: fewer stats)</button><span class="fr-warn cal-msg"></span></div></div>';
    bindSteps(w);
    var stage = $(".cal-src", w), cv = $(".cal-cv", w), cx = cv.getContext("2d"), msg = $(".cal-msg", w);
    // (back on this step: the spots clicked before are still here)
    var k0 = job.calib.keyframes[0], pairs = k0 && k0.pairs ? k0.pairs.map(function (p) { return { k: p.k, name: p.name || p.k, court: p.court, img: p.img }; }) : [];
    var rims = k0 && k0.rims ? k0.rims.slice() : [null, null], sel = null, clickRim = -1, frameBm = null;
    var svg = FC.court(C, {}), lms = FA.landmarks(C), pend = null;
    $(".cal-court", w).appendChild(svg);
    lms.forEach(function (lm) {
      var g = FC.el("g", { class: "lm", "data-k": lm.k }, svg);
      FC.el("circle", { class: "hit", cx: lm.p[0], cy: lm.p[1], r: 3.2, fill: "transparent", stroke: "none" }, g);    // (an easy target)
      FC.el("circle", { cx: lm.p[0], cy: lm.p[1], r: 1.25 }, g);
      var t = FC.el("title", {}, g); t.textContent = lm.name;
      g.addEventListener("click", function (e) {
        e.stopPropagation(); clickRim = -1;
        if (pend) { pair(lm, pend); pend = null; return; }      // (the video was clicked first)
        sel = lm; $$(".lm", svg).forEach(function (x) { x.classList.toggle("on", x === g); });
        msg.innerHTML = "Now click <b>" + esc(lm.name) + "</b> on the video.";
      });
    });
    function pair(lm, img) {
      if (job.calib.auto) { job.calib.auto = false; pairs = []; }       // (setting it by hand instead)
      pairs = pairs.filter(function (p) { return p.k !== lm.k; });
      pairs.push({ k: lm.k, name: lm.name, court: lm.p, img: img });
      sel = null; $$(".lm", svg).forEach(function (x2) { x2.classList.remove("on"); });
      msg.textContent = pairs.length < 4 ? (4 - pairs.length) + " more to go: click the next gold dot." : "";
      draw(); marks();
    }
    function draw() {
      if (!frameBm) return;
      cv.width = frameBm.width; cv.height = frameBm.height; cx.drawImage(frameBm, 0, 0);
      var Hc = null, Hi = null;
      try { Hc = courtFrom(pairs, frameBm.width, frameBm.height, job.calib.lens); Hi = Hc && FA.inv3(Hc); } catch (e) { Hc = null; }
      if (pairs.length >= 4 && !Hi) {                   // (spots that can't all be right: three in a line, or one on the wrong dot)
        $(".cal-err", w).innerHTML = '<span class="fr-warn">These spots don\'t fit together: one is probably on the wrong dot. Remove it (its remove button) and try again.</span>';
        Hc = null;
      }
      if (Hc) {                                         // the court's lines drawn over the film: does it line up?
        cx.strokeStyle = "rgba(245,211,112,.85)"; cx.lineWidth = Math.max(1.5, cv.width / 700);
        courtLines(C).forEach(function (seg) {
          cx.beginPath(); seg.forEach(function (p, i) { var q = FA.apply(Hi, p); if (i) cx.lineTo(q[0], q[1]); else cx.moveTo(q[0], q[1]); }); cx.stroke();
        });
        var err = FA.reproj(Hc, pairs.map(function (p) { return p.img; }), pairs.map(function (p) { return p.court; }));
        $(".cal-err", w).innerHTML = "Average error: <b>" + err.toFixed(1) + " ft</b> " + (err < 1.5 ? '<span class="fr-ok">good</span>' : err < 3 ? "fine" : '<span class="fr-warn">check the spots (a wrong one, or too close together)</span>');
      } else if (pairs.length < 4) $(".cal-err", w).textContent = pairs.length + " of 4 spots.";
      drawPeople(Hc);
      pairs.forEach(function (p) { mark(p.img, "#3fae5a"); });
      rims.forEach(function (r) { if (r) mark([r[0], r[1]], "#ff6b5b"); });
      $(".fr-pairs", w).innerHTML = pairs.map(function (p, i) { return "<li><span>" + esc(p.name) + "</span><button data-i='" + i + "' title='Remove' aria-label='Remove'>" + SI("x", 12) + "</button></li>"; }).join("") +
        rims.map(function (r, i) { return r ? "<li><span>" + (i ? "Right" : "Left") + " rim</span><button data-r='" + i + "' title='Remove' aria-label='Remove'>" + SI("x", 12) + "</button></li>" : ""; }).join("");
      $$(".fr-pairs button", w).forEach(function (b) { b.addEventListener("click", function () {
        if (b.hasAttribute("data-i")) pairs.splice(+b.getAttribute("data-i"), 1); else rims[+b.getAttribute("data-r")] = null;
        draw(); marks();
      }); });
    }
    // the players on this frame (2. Calibrate looks at it closely): once the court is set, everyone standing on it --
    // only the ten: the benches, the coaches and the referees aren't circled -- with his ring and his number
    var calHits = [];
    job.calib.assignments = job.calib.assignments || [];
    var assignArmed = false;
    function drawPeople(Hc) {
      calHits = [];
      var pr = job.probe, who = $(".cal-who", w);
      if (!pr || Math.abs(pr.t - curT()) > 0.3) { if (who) who.textContent = job.pw ? "Finding the players on this frame…" : ""; return; }
      if (!Hc) { who.textContent = pr.people.filter(function (p) { return p.team === "A" || p.team === "B"; }).length + " people found: the players get their outlines once the court is set (4 spots)."; return; }
      var rn0 = roster.map(function (r) { return String(r.number || ""); }).filter(Boolean), hit0 = { A: 0, B: 0 };
      pr.people.forEach(function (p) { if (p.num && p.conf >= 0.55 && rn0.indexOf(String(p.num)) >= 0 && hit0[p.team] != null) hit0[p.team]++; });
      var ok = hit0.A !== hit0.B ? (hit0.A > hit0.B ? "A" : "B") : ourKeyBy(pr.colors), m = job.meta || {}, X = C.L / 2 + 1, Y = C.W / 2 + 1, lw = Math.max(2.5, cv.width / 420), fs = Math.max(13, cv.width / 72), byTeam = { A: [], B: [] };
      pr.people.forEach(function (p) {
        if (p.team !== "A" && p.team !== "B") return;
        var c = FA.apply(Hc, [(p.box[0] + p.box[2]) / 2, p.box[3]]);
        if (Math.abs(c[0]) > X || Math.abs(c[1]) > Y) return;
        byTeam[p.team].push(p);
      });
      ["A", "B"].forEach(function (tm) {
        var ours = tm === ok, col = ours ? (m.ourColor ? visible(m.ourColor) : pr.colors[tm]) : (m.oppColor ? visible(m.oppColor) : pr.colors[tm]);
        col = col || (ours ? "#F5D370" : "#8fb3ff");
        byTeam[tm] = byTeam[tm].filter(function (p) { return !(job.calib.notPlayers || []).some(function (q) { return Math.abs(q.t - curT()) < 0.6 && BAFilmTrack.iou(q.box, p.box) > 0.5; }); });
        byTeam[tm].sort(function (a, b) { return (b.box[3] - b.box[1]) - (a.box[3] - a.box[1]); }).slice(0, 5).forEach(function (p) {
          var b = p.box, bw = b[2] - b[0], num = p.num && p.conf >= 0.55 ? p.num : null;
          drawPlayerMark(cx, b[0], b[1], b[2], b[3], col, false, null);
          if (num) numPill(cx, (b[0] + b[2]) / 2, b[1], "#" + num, col, fs, true);
          var asg = (job.calib.assignments || []).filter(function (a) { return Math.abs((a.t || 0) - curT()) < 0.6 && BAFilmTrack.iou(a.box, b) > 0.5; })[0];
          if (asg) { num = asg.number || num; cx.save(); cx.font = "700 " + Math.max(12, cv.width / 90) + "px Helvetica, Arial, sans-serif"; cx.fillStyle = "#F5D370"; cx.textAlign = "center"; cx.shadowColor = "#000"; cx.shadowBlur = 6; cx.fillText(asg.name || "", (b[0] + b[2]) / 2, b[3] + Math.max(18, cv.width / 60)); cx.restore(); }
          calHits.push({ b: b, p: p, ours: ours, col: col, num: num });
        });
      });
      var n = calHits.length, nr = calHits.filter(function (h2) { return h2.num; }).length;
      who.textContent = n + " players on the floor" + (n ? " · " + nr + " numbers read here (the rest are read as the film is tracked)" : "") + ". Point at one for his card.";
    }
    var ctip = $(".cal-tip", w);
    cv.addEventListener("pointermove", function (e) {
      var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
      var o = boxAt(calHits, x, y);
      if (!o) { ctip.classList.add("fr-hidden"); return; }
      if (!o.thumb && frameBm) try {
        var b = o.b, tc = document.createElement("canvas"), side = Math.max(b[2] - b[0], (b[3] - b[1]) * 0.55); tc.width = 72; tc.height = 72;
        tc.getContext("2d").drawImage(frameBm, (b[0] + b[2]) / 2 - side / 2, b[1], side, side, 0, 0, 72, 72); o.thumb = tc.toDataURL("image/jpeg", 0.75);
      } catch (e2) {}
      ctip.innerHTML = card({ num: o.num, ours: o.ours, col: o.col, thumb: o.thumb, sub: "at " + fmtT(curT()),
        groups: [["This game, so far", [["0", "PTS"], ["0/0", "FG"], ["0", "REB"], ["0", "AST"]]]],
        note: "The game hasn't started on this frame: his numbers count up from tip-off as the film is tracked." });
      ctip.classList.remove("fr-hidden"); placeTip(ctip, ctip.parentNode, e);
    });
    cv.addEventListener("pointerleave", function () { ctip.classList.add("fr-hidden"); });
    function curT() { return job.source === "upload" || job.source === "hls" ? (job.video ? job.video.currentTime : 0) : (job.calT || 0); }
    function probeNow() {
      if (!frameBm || !probeWorker()) return;
      var t = curT(), my = job.probeN = (job.probeN || 0) + 1;
      job.pwInit.then(function () { return createImageBitmap(frameBm); }).then(function (bm) {
        if (my !== job.probeN || !job.pw) { bm.close(); return; }
        job.pwProbe = function (m) { if (my !== job.probeN) return; job.probe = { t: t, people: m.people || [], colors: m.colors || {} }; draw(); };
        job.pw.postMessage({ type: "probe", bitmap: bm }, [bm]);
      }).catch(function () { var who = $(".cal-who", w); if (who) who.textContent = ""; });
    }
    function mark(p, col) { cx.fillStyle = col; cx.strokeStyle = "#000"; cx.lineWidth = 2; cx.beginPath(); cx.arc(p[0], p[1], Math.max(5, cv.width / 220), 0, 7); cx.fill(); cx.stroke(); }
    function marks() { $$(".lm", svg).forEach(function (g) { g.classList.toggle("done", pairs.some(function (p) { return p.k === g.getAttribute("data-k"); })); }); }
    cv.addEventListener("click", function (e) {
      var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
      if (assignArmed) {
        var pid = $(".cal-player", w).value, tm = ourKeyBy(job.probe && job.probe.colors);
        var hit = calHits.filter(function (h2) { var b = h2.b; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; }).sort(function (a,b) { return (a.b[2]-a.b[0])*(a.b[3]-a.b[1]) - (b.b[2]-b.b[0])*(b.b[3]-b.b[1]); })[0];
        if (!pid) { $(".cal-assign-status", w).textContent = "Choose a roster player first."; return; }
        if (pid === "__ref") {                         // a referee (or a coach) the tracker took for a player: never one
          var rb = (job.probe && job.probe.people || []).filter(function (p2) { var b = p2.box; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; })[0];
          rb = hit ? hit.b : rb && rb.box;
          if (!rb) { $(".cal-assign-status", w).textContent = "Click inside his box."; return; }
          (job.calib.notPlayers = job.calib.notPlayers || []).push({ box: rb.slice(), t: curT() });
          $(".cal-assign-status", w).textContent = "Marked: not a player. The tracker will leave him out all game (" + job.calib.notPlayers.length + " marked).";
          assignArmed = false; $(".cal-arm", w).textContent = "Click a player on the video"; draw(); return;
        }
        if (!hit) { $(".cal-assign-status", w).textContent = "Click inside a detected player's box. If no box appears, wait for the frame scan to finish."; return; }
        var rp = roster.filter(function (z) { return String(z.id) === String(pid); })[0];
        if (!rp) return;
        var atTime = curT();
        if (job.calib.assignments.length && Math.abs(job.calib.assignments[0].t - atTime) > 0.6) {
          $(".cal-assign-status", w).textContent = "Starting players must be assigned on the same frame. Return to the frame used for the first assignment (" + fmtT(job.calib.assignments[0].t) + ") or clear/restart the assignments.";
          return;
        }
        var existing = job.calib.assignments.filter(function (a) { return String(a.rosterId) === String(rp.id); })[0];
        var duplicate = job.calib.assignments.filter(function (a) { return a.team === tm && String(a.number) === String(rp.number); })[0];
        if (existing) job.calib.assignments.splice(job.calib.assignments.indexOf(existing), 1);
        if (duplicate) job.calib.assignments.splice(job.calib.assignments.indexOf(duplicate), 1);
        job.calib.assignments.push({ box: hit.b.slice(), team: tm, number: String(rp.number || ""), rosterId: String(rp.id), name: rp.name || "" , t: atTime });
        $(".cal-assign-status", w).textContent = "Assigned " + (rp.name || "Player") + " (#" + (rp.number || "?") + ") to the selected player. " + job.calib.assignments.length + " starter assignment(s) saved.";
        assignArmed = false; $(".cal-arm", w).textContent = "Click a player on the video"; draw(); return;
      }
      if (clickRim >= 0) { rims[clickRim] = [x, y, 0]; clickRim = -1; msg.textContent = ""; draw(); return; }
      if (!sel) { pend = [x, y]; draw(); mark(pend, "#F5D370"); msg.innerHTML = "Now click <b>which gold dot</b> that spot is, on the court diagram."; return; }
      pair(sel, [x, y]);
    });
    $(".cal-rimL", w).addEventListener("click", function () { clickRim = 0; msg.textContent = "Click the middle of the left rim on the film."; });
    $(".cal-rimR", w).addEventListener("click", function () { clickRim = 1; msg.textContent = "Click the middle of the right rim on the film."; });
    $(".cal-unassign", w).addEventListener("click", function () { job.calib.assignments = []; job.calib.notPlayers = []; assignArmed = false; $(".cal-arm", w).textContent = "Click a player on the video"; $(".cal-assign-status", w).textContent = "Starting five cleared."; draw(); });
    $(".cal-arm", w).addEventListener("click", function () { assignArmed = true; clickRim = -1; $(".cal-arm", w).textContent = "Now click the player's box"; $(".cal-assign-status", w).textContent = "Click inside the detected player's box on the video."; });
    $(".cal-back", w).addEventListener("click", function () { $(".fr-host").classList.add("fr-hidden"); filmStep(); });
    // the lens: a wide-angle camera's bent floor is measured from the picture itself (film-find.js), once
    function lensOf(bm) {
      if (job.calib.lens != null || !window.BAFilmFind) return;
      try {
        var lw2 = 960, lh = Math.round(bm.height * 960 / bm.width), c2 = document.createElement("canvas"); c2.width = lw2; c2.height = lh; var g2 = c2.getContext("2d", { willReadFrequently: true }); g2.imageSmoothingQuality = "high"; g2.drawImage(bm, 0, 0, lw2, lh);
        job.calib.lens = window.BAFilmFind.lens(g2.getImageData(0, 0, lw2, lh).data, lw2, lh);
      } catch (e) { job.calib.lens = 0; }
      note();
    }
    function note() { var a = []; if (job.calib.lens) a.push("Wide-angle lens: its bend is measured and corrected."); if (job.meta.stillSeen) a.push("The camera doesn't move, so the court is held still all film."); $(".cal-lens", w).textContent = a.join(" "); }
    // does the camera ever move? a few pictures across the film, compared (a file only): a camera on a tripod is tracked as one
    // whatever was picked on the first step
    function stands() {
      if (job.source !== "upload" || !job.file || job.stillAsked) return note(); job.stillAsked = true;
      var v = document.createElement("video"), url = URL.createObjectURL(job.file), G = [], c2 = document.createElement("canvas"), g2 = c2.getContext("2d", { willReadFrequently: true }), j = job; c2.width = 96; c2.height = 54; v.muted = true; v.preload = "auto"; v.src = url;
      var at = [0.08, 0.24, 0.4, 0.56, 0.72, 0.88], end = function () { URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); };
      v.onloadeddata = function () { v.onloadeddata = null; (function next(i) {
        if (job !== j) return end();
        if (i >= at.length) { end(); return judge(); }
        v.onseeked = function () { g2.drawImage(v, 0, 0, 96, 54); var d = g2.getImageData(0, 0, 96, 54).data, o = []; for (var q = 0; q < d.length; q += 4) o.push((d[q] + d[q + 1] + d[q + 2]) / 3); G.push(o); next(i + 1); };
        v.currentTime = at[i] * v.duration;
      })(0); };
      function judge() {
        // (the busiest parts of the picture tell: a flat wall looks the same wherever the camera points)
        var A0 = G[0], ed = A0.map(function (p, i) { return i % 96 && i > 95 ? Math.abs(p - A0[i - 1]) + Math.abs(p - A0[i - 96]) : 0; }), cut = ed.slice().sort(function (a, b) { return b - a; })[Math.floor(ed.length * 0.3)], idx = []; ed.forEach(function (e, i) { if (e >= cut) idx.push(i); });
        var worst = 1; for (var a = 0; a < G.length; a++) for (var b = a + 1; b < G.length; b++) { var n = 0; idx.forEach(function (i) { if (Math.abs(G[a][i] - G[b][i]) < 14) n++; }); worst = Math.min(worst, n / idx.length); }
        job.stillScore = worst;
        if (worst > 0.72) { if (!job.meta.fixed) { job.meta.fixed = true; job.calib.fixed = true; } job.meta.stillSeen = true; }
        else if (worst < 0.4 && job.meta.fixed) { job.meta.fixed = false; job.calib.fixed = false; }
        note();
      }
    }
    function snap() {
      return grab().then(function (bm) { frameBm = bm; lensOf(bm); draw(); probeNow(); }).catch(function (e) { msg.textContent = String(e.message || e); });
    }
    function calTime() {                               // the frame to calibrate on
      if (job.source === "upload" || job.source === "hls") {
        var tb = $(".cal-time", w);
        tb.innerHTML = '<label style="margin:0" class="cal-tip">Tip-off</label><button type="button" class="fr-btn small ghost cal-st" data-s="-10">−10s</button><button type="button" class="fr-btn small ghost cal-st" data-s="-1">−1s</button>' +
          '<input type="range" min="0" max="' + Math.floor(job.duration) + '" step="0.5" value="' + (Math.round(job.video.currentTime * 2) / 2) + '" style="flex:1;min-width:120px">' +
          '<button type="button" class="fr-btn small ghost cal-st" data-s="1">+1s</button><button type="button" class="fr-btn small ghost cal-st" data-s="10">+10s</button><span class="fr-note cal-at">' + fmtT(job.video.currentTime) + "</span>" +
          '<button type="button" class="fr-btn small cal-tipset">Tip-off is here</button><span class="fr-note cal-tipat"></span>' +
          '<p class="fr-note" style="flex-basis:100%;margin:0">Drag to the opening tip and press <b>Tip-off is here</b>: the warm-ups before it are skipped, and tracking starts there. Then click the spots on this frame, or on any frame with more of the court in view.</p>';
        var rg = $("input", tb);
        var seekTo = function (v2) { v2 = Math.max(0, Math.min(job.duration, v2)); rg.value = v2; $(".cal-at", tb).textContent = fmtT(v2); job.video.currentTime = v2; job.video.onseeked = function () { job.video.onseeked = null; snap(); }; };
        rg.addEventListener("input", function () { $(".cal-at", tb).textContent = fmtT(+rg.value); });
        rg.addEventListener("change", function () { seekTo(+rg.value); });
        $$(".cal-st", tb).forEach(function (b) { b.addEventListener("click", function () { seekTo(+rg.value + +b.getAttribute("data-s")); }); });
        var tipLbl = function () { $(".cal-tipat", tb).innerHTML = job.tipT != null ? "Tip-off: <b>" + fmtT(job.tipT) + "</b>" : "Tip-off: not set (this frame)"; };
        $(".cal-tipset", tb).addEventListener("click", function () { job.tipT = job.video.currentTime; tipLbl(); });
        tipLbl();
        stage.innerHTML = ""; job.video.style.display = "none"; stage.appendChild(job.video);
        return snap();
      }
      $(".cal-time", w).innerHTML = '<button class="fr-btn small cal-cap" type="button">Start: share this tab</button><button class="fr-btn small ghost cal-shot" type="button" disabled>Use the frame showing now</button>' +
        '<span class="fr-note">Play the video to a moment with the whole court in view, then use that frame. (Your browser asks to share this tab: pick this one.)</span>';
      $(".cal-cap", w).addEventListener("click", function () {
        startCapture().then(function () { $(".cal-shot", w).disabled = false; msg.textContent = ""; }).catch(function (e) { msg.textContent = String(e.message || e); });
      });
      $(".cal-shot", w).addEventListener("click", function () { job.calT = job.player.getCurrentTime(); snap(); });
    }
    var ready = job.video || job.player ? Promise.resolve() : loadSource(document.createElement("div"));
    ready.then(calTime).then(stands).catch(function (e) { msg.textContent = String(e.message || e); });
    function finish(skip) {
      if (!skip && pairs.length < 4 && !rims[0] && !rims[1]) { msg.textContent = "Four court spots at least (or skip)."; return; }
      var Hc = skip ? null : courtFrom(pairs, frameBm.width, frameBm.height, job.calib.lens);
      if (!skip && pairs.length >= 4 && !Hc) { msg.textContent = "These spots don't fit together: one is probably on the wrong dot."; return; }
      var t = job.source === "upload" || job.source === "hls" ? job.video.currentTime : (job.calT || 0);
      // tracking starts at tip-off (set with its button; else the frame the spots were clicked on). The spots clicked on a
      // later frame: the court is known from that frame on. On an earlier one: a moving camera is tracked from there (the
      // court has to be carried along from the frame it was set on); a fixed one from tip-off.
      var tip = job.tipT != null ? job.tipT : t;
      if (!tracked) {
        if (t < tip - 0.5 && !job.meta.fixed) tip = t;
        job.startT = Math.max(0, tip - 0.5);
        job.calLater = t > job.startT + 0.6;
      }
      job.calib.keyframes = skip ? [] : [{ t: t, H: Hc, rims: rims, pairs: pairs.map(function (p) { return { k: p.k, name: p.name, img: p.img, court: p.court }; }) }];
      job.calib.follow = !skip && !!Hc && pairs.length >= 4;       // (the camera's place known: the court's lines are followed all film)
      // a fixed camera: only the court's area is tracked (the crowd and the benches are left out)
      if (Hc && job.meta.fixed) {
        var Hi = FA.inv3(Hc), X = C.L / 2 + 3, Y = C.W / 2 + 3;
        job.roi = [[-X, -Y], [X, -Y], [X, Y], [-X, Y]].map(function (p) { return FA.apply(Hi, p); });
      }
      if (job.imported || tracked) {                     // tracked already: straight to the review (the calibration changed)
        job.calib.keyframes.forEach(function (k) { var best = 0; job.frames.forEach(function (f, i) { if (Math.abs(f.t - k.t) < Math.abs(job.frames[best].t - k.t)) best = i; }); k.i = best; });
        job.result = null;
        if (job.fileWH && (job.fileWH[0] !== job.W)) msg.textContent = "Note: the tracking file was made at " + job.fileWH.join("x") + ", the film here is " + job.W + "x" + job.H + ".";
        return review();
      }
      track();
    }
    // the court, found by itself (film-find.js): its lines drawn over the frame, and from here on the tracker finds it
    // again on every frame, so nothing drifts when the camera pans
    $(".cal-find", w).addEventListener("click", function () {
      var say = $(".cal-found", w); if (!frameBm) { say.textContent = "Pick a frame first."; return; }
      say.textContent = "Looking for the court\u2026";
      probeWorker(); job.pwInit.then(function () { return createImageBitmap(frameBm); }).then(function (bm) {
        return new Promise(function (r) { var pw = job.pw, old = pw.onmessage; pw.onmessage = function (e) { if (e.data && e.data.type === "courtfound") { pw.onmessage = old; r(e.data); } else old(e); }; pw.postMessage({ type: "findcourt", bitmap: bm, dims: C }, [bm]); });
      }).then(function (m) {
        var Hi = m.H && FA.inv3(m.H), got = [];
        if (Hi) lms.forEach(function (lm) { var q = FA.apply(Hi, lm.p); if (q[0] > 4 && q[1] > 4 && q[0] < frameBm.width - 4 && q[1] < frameBm.height - 4) got.push({ k: lm.k, name: lm.name, court: lm.p, img: q }); });
        if (got.length < 4) { job.calib.auto = false; say.textContent = "Not on this frame. Move to a moment with one whole end of the court in view and try again, or click four dots."; return; }
        pairs = got; job.calib.auto = true; msg.textContent = ""; say.textContent = "Found it. If the gold lines sit on the court's lines, go on to tracking."; draw(); marks();
      }).catch(function (e) { say.textContent = String(e && e.message || e); });
    });
    $(".cal-go", w).addEventListener("click", function () { finish(false); });
    $(".cal-skip", w).addEventListener("click", function () { finish(true); });
  }
  // the court's lines in feet, as polylines (for drawing over the film)
  function courtLines(C) {
    var X = C.L / 2, Y = C.W / 2, out = [[[-X, -Y], [X, -Y], [X, Y], [-X, Y], [-X, -Y]], [[0, -Y], [0, Y]]], lw = C.lane / 2;
    [-1, 1].forEach(function (s) {
      var ft = s * (X - 19);
      out.push([[s * X, -lw], [ft, -lw], [ft, lw], [s * X, lw]]);
      var arc = [], bx = s * (X - C.rimIn), a0 = Math.asin(Math.min(1, C.corner / C.three));
      out.push([[s * X, -C.corner], [bx - s * C.three * Math.cos(a0), -C.corner]]);
      out.push([[s * X, C.corner], [bx - s * C.three * Math.cos(a0), C.corner]]);
      for (var k = 0; k <= 24; k++) { var a = -a0 + 2 * a0 * k / 24; arc.push([bx - s * C.three * Math.cos(a), C.three * Math.sin(a)]); }
      out.push(arc);
    });
    var circ = []; for (var k = 0; k <= 32; k++) circ.push([6 * Math.cos(k / 32 * 2 * Math.PI), 6 * Math.sin(k / 32 * 2 * Math.PI)]);
    out.push(circ);
    return out;
  }

  // ------------------------------------------------------------------ 3. track
  function track() {
    var w = $(".fr-work"), C = FA.court(job.meta.court);
    w.innerHTML = '<div class="fr-card">' + steps(2) +
      '<div class="fr-split"><div><div class="fr-stage trk-stage"></div><canvas class="trk-cv" style="width:100%;border-radius:12px;margin-top:8px;background:#000"></canvas></div>' +
      '<div><div class="trk-court"></div><div class="fr-progress"><i></i></div><p class="fr-note trk-txt">Starting…</p>' +
      '<div class="fr-kpis"><div class="fr-kpi"><b class="k-pl">0</b><span>players now</span></div><div class="fr-kpi"><b class="k-ids">0</b><span>tracked so far</span></div><div class="fr-kpi"><b class="k-fps">–</b><span>frames / sec</span></div><div class="fr-kpi"><b class="k-eta">–</b><span>time left</span></div></div>' +
      '<div class="fr-top"><button class="fr-btn ghost trk-pause" type="button">Pause</button><button class="fr-btn ghost trk-stop" type="button">Stop here and review</button></div>' +
      '<p class="fr-note">Keep this tab open' + (job.source === "youtube" ? " and in front (the video plays while it's tracked; don't scroll the player out of view)" : "") + '. Everything runs on this device.</p></div></div></div>';
    bindSteps(w); rest(true);
    job.result = null;
    var stage = $(".trk-stage", w), cv = $(".trk-cv", w), cx = cv.getContext("2d");
    var playing = (job.source === "hls" || job.source === "upload") && job.meta.mode !== "fast", followed = !!(job.calib && (job.calib.auto || job.calib.follow));
    // (a file, every frame: the tracker reads it picture by picture at its own pace. What you watch is the video itself, playing
    // evenly just behind it -- as fast as this computer tracks, up to normal speed -- never the pictures one at a time as they come)
    var eased = !playing && job.source === "upload" && !!job.file, smooth = playing || eased;
    // A Hudl game, watched while it's tracked. The tracker reads the stream (a hidden copy, a little ahead); the video
    // you watch follows about a second behind it, and each picture gets the tracking worked out for that same moment
    // (smoothed between the tracked frames) -- so the rings sit on the players instead of trailing them.
    var dv = null, buf = [], pc = [], rate = playing ? 1 : 0.4;
    if (smooth) {
      stage.innerHTML = ""; stage.style.setProperty("--ar", (job.W / job.H).toFixed(3));
      if (playing) { var hold = document.createElement("div"); hold.className = "fr-offscreen"; hold.appendChild(job.video); job.video.style.display = "block"; w.appendChild(hold); }
      dv = document.createElement("video"); dv.muted = true; dv.playsInline = true; dv.preload = "auto"; stage.appendChild(dv); job.dv = dv;
      if (job.source === "upload") dv.src = URL.createObjectURL(job.file);
      else attachStream(dv, job.hlsUrl).then(function (hls) { job.dvHls = hls; }).catch(function () {});
      cv.className = "trk-cv fr-ov"; cv.removeAttribute("style"); cv.width = job.W; cv.height = job.H; stage.appendChild(cv);
      requestAnimationFrame(follow);
    } else stage.style.display = "none";              // (a file shows in the canvas; YouTube plays in its own spot above)
    function follow() {
      if (!job || !job.running || !dv) return;
      if (buf.length) {
        var lastT = buf[buf.length - 1].t, ct = dv.currentTime;
        if (!job.dvGo) {                                 // start once a second of tracking is ready
          if (lastT - buf[0].t >= (eased ? 1.2 : 1.5)) { job.dvGo = true; dv.currentTime = buf[0].t; dv.play().catch(function () {}); }
        } else if (!job.paused) {
          var lag = lastT - ct;
          // the video you watch plays at normal speed, always: about a second behind the tracking (a nudge of a few
          // percent keeps that gap -- too small to see); the tracker keeps up by tracking fewer frames, never by
          // slowing the game down
          if (!eased && lag > 8) dv.currentTime = lastT - 1.5;
          if (lag < 0.08 && !dv.paused) dv.pause(); else if (dv.paused && lag > 0.6) dv.play().catch(function () {});
          var want;
          if (eased) {
            // (how fast the film is being tracked, measured over the last few seconds; the gap behind it kept near a second and a half)
            var nw = performance.now(); if (!pc.length || nw - pc[pc.length - 1][0] > 250) { pc.push([nw, lastT]); if (pc.length > 24) pc.shift(); }
            var sp = pc.length > 3 ? (lastT - pc[0][1]) / Math.max(0.2, (nw - pc[0][0]) / 1000) : 0.3; want = Math.max(0.1, Math.min(1.15, sp * (1 + Math.max(-0.45, Math.min(0.6, (lag - 1.5) * 0.35)))));
          } else want = lag > 2.6 ? 1.06 : lag < 0.7 ? 0.86 : lag < 1.1 ? 0.95 : 1;
          rate += (want - rate) * 0.04; if (Math.abs(dv.playbackRate - rate) > 0.02) dv.playbackRate = Math.round(rate * 50) / 50;
        } else if (!dv.paused) dv.pause();
        if (job.dvGo) {
          while (buf.length > 2 && buf[1].t < ct - 1) buf.shift();
          // (the moment really on screen: between two of the film's pictures the clock runs on evenly)
          var r = at(ct); if (r) drawLive(cx, r, dispColors(), false);
        }
      }
      requestAnimationFrame(follow);
    }
    // (his outline keeps its size: it doesn't swell and shrink with every swing of an arm)
    var sizes = {};
    function calmer(P, t, cut) {
      if (cut) sizes = {};
      return (P || []).map(function (q) {
        var w = q[3] - q[1], h = q[4] - q[2], o = sizes[q[0]]; if (!o || t - o.t > 0.8) o = sizes[q[0]] = { w: w, h: h }; else { o.w += 0.25 * (w - o.w); o.h += 0.3 * (h - o.h); } o.t = t;
        var x = (q[1] + q[3]) / 2; return [q[0], x - o.w / 2, q[4] - o.h, x + o.w / 2, q[4]].concat(q.slice(5));
      });
    }
    // the tracking at time t: the two tracked frames around it, each player's box moved part of the way between them
    function at(t) {
      var i = 0; while (i < buf.length - 1 && buf[i + 1].t <= t) i++;
      var a = buf[i], b = buf[i + 1];
      if (!a) return null;
      if (!b || t <= a.t || b.cut) return a;
      var k = Math.min(1, (t - a.t) / Math.max(1e-3, b.t - a.t)), byId = {};
      (b.P || []).forEach(function (q) { byId[q[0]] = q; });
      var P = (a.P || []).map(function (q) {
        var n = byId[q[0]]; if (!n) return q;
        return [q[0], q[1] + (n[1] - q[1]) * k, q[2] + (n[2] - q[2]) * k, q[3] + (n[3] - q[3]) * k, q[4] + (n[4] - q[4]) * k];
      });
      var B = a.B && b.B ? [a.B[0] + (b.B[0] - a.B[0]) * k, a.B[1] + (b.B[1] - a.B[1]) * k, a.B[2]] : (k < 0.5 ? a.B : b.B);
      // (the tracker is a moment ahead of what's on screen: a number it has read since is his already)
      var N = Object.assign({}, a.N || {}, b.N || {}); var sw = k < 0.5 ? a.show : b.show, used = {}; Object.keys(N).forEach(function (id) { used[(sw || {})[id] + N[id]] = 1; });
      P.forEach(function (q) { var o = job.slotInfo[q[0]], tm = (sw || {})[q[0]]; if (!N[q[0]] && o && o.num && !used[tm + o.num]) { N[q[0]] = o.num; used[tm + o.num] = 1; } });
      return { P: P, B: B, show: k < 0.5 ? a.show : b.show, N: N };
    }
    var mini = FC.court(C, { cls: "fr-mini" }), miniG = FC.el("g", {}, mini);
    $(".trk-court", w).appendChild(mini);
    // the player card while it's tracked: point at a player (his ring, his number) on the film
    var ttip = document.createElement("div"); ttip.className = "fr-tip fr-hidden";
    cv.parentNode.style.position = "relative"; cv.parentNode.appendChild(ttip);
    if (smooth) { cv.style.pointerEvents = "auto"; stage.appendChild(ttip); }
    cv.addEventListener("pointermove", function (e) {
      var res = job && job.shownRes; if (!res) return;
      var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
      var list = (res.P || []).filter(function (q) { return res.show && res.show[q[0]]; }).map(function (q) { return { b: [q[1], q[2], q[3], q[4]], id: q[0] }; });
      var o = boxAt(list, x, y);
      job.hotId = o ? o.id : null; cv.style.cursor = o ? "pointer" : "";
      if (!o) { ttip.classList.add("fr-hidden"); return; }
      ttip.innerHTML = liveCard(o.id, o.b, res); ttip.classList.remove("fr-hidden"); placeTip(ttip, ttip.parentNode, e);
    });
    cv.addEventListener("pointerleave", function () { if (job) job.hotId = null; ttip.classList.add("fr-hidden"); });
    function liveCard(id, b, res) {
      var tm = res.show[id], ok = ourKeyLive(), ours = tm === ok, num = (res.N && res.N[id]) || (job.slotInfo[id] || {}).num || null;
      // his picture, cut from the film the first time he's pointed at
      if (!job.thumbs2[id]) try {
        var src = smooth ? dv : cv, k = (smooth ? dv.videoWidth / job.W : 1) || 1, tc = document.createElement("canvas"), bw = b[2] - b[0], bh = b[3] - b[1];
        tc.width = 72; tc.height = 72; var tx = tc.getContext("2d"), side = Math.max(bw, bh * 0.55);
        tx.drawImage(src, ((b[0] + b[2]) / 2 - side / 2) * k, (b[1] - bh * 0.02) * k, side * k, side * k, 0, 0, 72, 72);
        job.thumbs2[id] = tc.toDataURL("image/jpeg", 0.75);
      } catch (e) {}
      // his game so far: the tracking so far, worked out again every few seconds
      if (!job.liveR || performance.now() - job.liveAt > 6000) liveAnalysis();
      var R0 = job.liveR, pl = R0 && R0.players.filter(function (p) { return (p.pieces || [p.id]).indexOf(+id) >= 0; })[0], bx = (pl && pl.box) || {};
      return card({ num: num, ours: ours, col: dispColors()[tm] || "#F5D370", thumb: job.thumbs2[id],
        groups: [["This game, so far", [[bx.pts || 0, "PTS"], [(bx.fgm || 0) + "/" + (bx.fga || 0), "FG"], [bx.reb || 0, "REB"], [bx.ast || 0, "AST"]]],
                 ["On the move", [[bx.dist_ft != null ? Math.round(bx.dist_ft) : "–", "FEET"], [bx.top_mph != null ? bx.top_mph : "–", "TOP MPH"], [bx.min != null ? (+bx.min).toFixed(1) : "–", "MIN"], [bx.touches || 0, "TOUCHES"]]]],
        note: num ? "" : "His number shows as soon as it's read off his jersey." });
    }
    function liveAnalysis() {
      job.liveAt = performance.now();
      try {
        var fr = job.frames.filter(Boolean); if (fr.length < 5) return;
        var ok = ourKeyLive(), tr = Object.keys(job.slotInfo).map(function (id) {
          var o = job.slotInfo[id], nm = null; if (o.num) { nm = {}; nm[o.num] = 99; }
          return { id: +id, slot: 1, team: ok === "A" ? o.team : (o.team === "A" ? "B" : "A"), num: nm };
        });
        var kf = (job.calib.keyframes || []).map(function (k) { var bi = 0; fr.forEach(function (f, i) { if (Math.abs(f.t - k.t) < Math.abs(fr[bi].t - k.t)) bi = i; }); return Object.assign({}, k, { i: bi }); });
        job.liveR = FA.analyze({ frames: fr, tracks: tr, calib: { court: job.calib.court, fixed: job.calib.fixed, keyframes: kf }, labels: {}, roster: roster || [], meta: { fps: job.meta.fps, oursFixed: true } });
      } catch (e) { job.liveR = null; }
    }
    var Hk = job.calib.keyframes[0] && job.calib.keyframes[0].H;
    job.frames = []; job.running = true; job.paused = false;
    if (job.meta.live && sb.channel) { job.liveId = Math.random().toString(36).slice(2, 10); job.chan = sb.channel("film-live"); job.chan.subscribe(); }
    var worker = null;
    var waiting = null, ids = {}, t0 = performance.now(), done = 0, curH = job.calLater ? null : Hk, lastMs = 60;
    job.slotInfo = {}; job.liveR = null; job.liveAt = 0; job.thumbs2 = {};
    function onMsg(e) {
      var m = e.data;
      if (m.type === "status") $(".trk-txt", w).textContent = m.text;
      else if (m.type === "ready") { job.backend = m.backend; $(".trk-txt", w).textContent = "Tracking with the " + (m.backend === "webgpu" ? "graphics card (WebGPU)" : "processor (WebAssembly: slower)") + "…"; if (waiting) waiting.r(m); }
      else if (m.type === "result" || m.type === "error") { if (m.type === "error" && m.where === "init") { $(".trk-txt", w).innerHTML = '<span class="fr-warn">The tracker couldn\'t start: ' + esc(m.text) + "</span>"; job.running = false; } if (waiting) waiting.r(m); }
      else if (m.type === "done") { if (job.onDone) job.onDone(m); }
    }
    function ask(msg, tr) { return new Promise(function (r) { waiting = { r: r }; worker.postMessage(msg, tr || []); }); }
    // the models were loaded while calibrating (the same worker): straight to tracking
    (job.pwInit ? job.pwInit.then(function () { return true; }, function () { return false; }) : Promise.resolve(false)).then(function (warm) {
      if (!job.running) return { type: "error" };
      if (warm && job.pw) worker = job.pw; else { if (job.pw) try { job.pw.terminate(); } catch (e) {} worker = lineTo("film-worker.js?v=19"); warm = false; }
      job.pw = null; job.pwInit = null; job.pwProbe = null; job.worker = worker; worker.onmessage = onMsg;
      if (!warm) return ask(initMsg());
      job.backend = job.pwBackend; $(".trk-txt", w).textContent = "Tracking with the " + (job.backend === "webgpu" ? "graphics card (WebGPU)" : "processor (WebAssembly: slower)") + "…";
      return { type: "ready", backend: job.pwBackend };
    }).then(function (r) {
      if (r.type === "error" || !job.running) return;
      if (followed) {
        var asg0 = job.calib.assignments || [], kf0 = job.calib.keyframes[0], ours0 = roster.map(function (x) { return String(x.number || ""); }).filter(Boolean);
        worker.postMessage({ type: "auto", dims: C, fps: job.meta.fps, thumbs: true, nots: job.calib.notPlayers || [], rosters: ours0.length >= 5 ? [ours0, null] : null,
          fixed: !!job.meta.fixed, seed: kf0 && kf0.pairs && kf0.pairs.length >= 4 ? { t: kf0.t, W: job.W, H: job.H, lens: job.calib.lens || 0, pairs: kf0.pairs.map(function (p) { return { img: p.img, court: p.court }; }) } : null,
          pins: asg0.map(function (a) { return { box: a.box, t: a.t || job.startT || 0, number: a.number, rosterId: a.rosterId, name: a.name }; }) });
        return (job.source === "upload" || job.source === "hls") && !playing ? runFile() : runYouTube();
      }
      if (job.roi) worker.postMessage({ type: "roi", poly: job.roi });
      // our roster's numbers (only they're read on our jerseys) and our jersey colour (which team is ours)
      var nums0 = roster.map(function (x) { return String(x.number || ""); }).filter(Boolean);
      worker.postMessage({ type: "roster", nums: nums0, rgb: job.meta.ourColor ? hexRGB(job.meta.ourColor) : null });
      if (job.calib && job.calib.assignments && job.calib.assignments.length) worker.postMessage({ type: "manualAssignments", t: job.calib.assignments[0].t || job.startT || 0, people: job.calib.assignments });
      if (job.calib && job.calib.notPlayers && job.calib.notPlayers.length) worker.postMessage({ type: "notPlayers", people: job.calib.notPlayers });
      // the court: anyone standing off it -- the benches, the coaches, the table, the crowd -- is never one of the ten.
      // (Calibrated on a later frame than tip-off: known from that frame on.)
      var k0 = job.calib && job.calib.keyframes && job.calib.keyframes[0];
      if (k0 && k0.H) worker.postMessage({ type: "court", H: k0.H, L: C.L, W: C.W, fixed: !!job.meta.fixed, t: k0.t, later: !!job.calLater });
      // the numbers read on the calibration frame (2. Calibrate): the tracker starts with them
      if (job.probe && job.probe.people) worker.postMessage({ type: "seed", t: job.probe.t, people: job.probe.people.filter(function (p) { return p.num && p.conf >= 0.7 && (p.team === "A" || p.team === "B"); }) });
      return (job.source === "upload" || job.source === "hls") && !playing ? runFile() : runYouTube();
    }).then(finishTracking);

    // the frame is painted before it goes to the tracker (it can't be used here afterwards), the boxes once it's back
    function paint(bm) {
      if (document.hidden) return;
      if (smooth) { thumbFrom(bm); return; }
      if (cv.width !== job.W) { cv.width = job.W; cv.height = job.H; cv.style.maxWidth = EMBED ? "100%" : "min(100%, calc(70vh * " + (job.W / job.H).toFixed(3) + "))"; cv.style.display = "block"; cv.style.margin = "8px auto 0"; }
      cx.drawImage(bm, 0, 0);
      thumbFrom(bm);
    }
    function thumbFrom(bm) {                          // a small picture for the library
      if (job.thumb) return;
      try { var tc = document.createElement("canvas"), k = 320 / bm.width; tc.width = 320; tc.height = Math.round(bm.height * k); tc.getContext("2d").drawImage(bm, 0, 0, tc.width, tc.height); job.thumb = tc.toDataURL("image/jpeg", 0.6); } catch (e) {}
    }
    function show(res, t) {
      if (res.colors) job.colors = res.colors;
      Object.keys(res.show || {}).forEach(function (id) { var o = job.slotInfo[id] || (job.slotInfo[id] = {}); o.team = res.show[id]; if (res.N && res.N[id]) o.num = res.N[id]; });
      if (!curH && job.calLater && Hk && t >= job.calib.keyframes[0].t - 0.05) curH = Hk;     // (the court, from the frame it was calibrated on)
      if (smooth) buf.push({ t: t, P: calmer(res.P, t, res.cut), B: res.B, show: res.show, N: res.N, cut: res.cut });   // (drawn by follow(), in step with the video)
      else drawLive(cx, res, dispColors(), true);          // (over the frame just painted)
      // the mini court: everyone on the floor right now
      while (miniG.firstChild) miniG.removeChild(miniG.firstChild);
      if (followed) curH = res.H || null; else if (curH && !job.meta.fixed && res.M) { var Mi = FA.inv3([res.M[0], res.M[1], res.M[2], res.M[3], res.M[4], res.M[5], 0, 0, 1]); if (Mi) curH = mul3(curH, Mi); }
      if (curH) (res.P || []).forEach(function (q) {
        var tm = res.show && res.show[q[0]]; if (res.show && !tm) return;
        var c = FA.apply(curH, [(q[1] + q[3]) / 2, q[4]]);
        if (Math.abs(c[0]) < C.L / 2 + 4 && Math.abs(c[1]) < C.W / 2 + 4) FC.player(miniG, c[0], c[1], (res.N || {})[q[0]] || "", dispColors()[tm] || (tm === "B" ? "#8fb3ff" : "#F5D370"));
      });
      if (curH && res.B) { var cb = FA.apply(curH, [res.B[0], res.B[1] + (res.B[2] || 0)]); if (Math.abs(cb[0]) < C.L / 2 + 4 && Math.abs(cb[1]) < C.W / 2 + 4) FC.ball(miniG, cb[0], cb[1]); }
      (res.P || []).forEach(function (q) { ids[q[0]] = 1; });
      // live on the home page: everyone's spot, once a second (film-live.js shows it; nothing is stored)
      if (job.meta.live && curH && job.chan && performance.now() - (job.sentAt || 0) > 1000) {
        job.sentAt = performance.now();
        var dots = [];
        (res.P || []).forEach(function (q) { var c2 = FA.apply(curH, [(q[1] + q[3]) / 2, q[4]]); if (Math.abs(c2[0]) < C.L / 2 + 2 && Math.abs(c2[1]) < C.W / 2 + 2) dots.push([Math.round(c2[0] * 10) / 10, Math.round(c2[1] * 10) / 10, "A"]); });
        try { job.chan.send({ type: "broadcast", event: "frame", payload: { sid: job.liveId, team: job.meta.teamNames.A, opp: job.meta.opponent || "", L: C.L, W: C.W, clock: fmtT(job.player ? job.player.getCurrentTime() : 0), dots: dots.slice(0, 14) } }); } catch (e) {}
      }
      $(".k-pl", w).textContent = res.show ? Object.keys(res.show).length : (res.P || []).length; $(".k-ids", w).textContent = Object.keys(ids).length;
    }
    function progress(t) {
      done++;
      var el = (performance.now() - t0) / 1000, frac = job.duration ? Math.min(1, t / job.duration) : 0;
      $(".fr-progress i", w).style.width = (frac * 100).toFixed(1) + "%";
      $(".k-fps", w).textContent = (done / el).toFixed(1);
      if ((job.source === "upload" || job.source === "hls") && !playing) { var left = (job.duration - t) * job.meta.fps / (done / el); $(".k-eta", w).textContent = fmtT(left); }
      else $(".k-eta", w).textContent = fmtT((job.duration - t) / (job.rate || 1));
      $(".trk-txt", w).textContent = "Tracking " + fmtT(t) + " of " + fmtT(job.duration) + "…";
    }
    function waitWhilePaused() { return new Promise(function (r) { (function chk() { if (!job.paused || !job.running) r(); else setTimeout(chk, 200); })(); }); }

    // a file: frame by frame (seeking), the next frame read while this one is tracked
    function runFile() {
      var v = job.video, fps = job.meta.fps, N = Math.floor(job.duration * fps), i = Math.floor((job.startT || 0) * fps);
      function seek(t) { return new Promise(function (r) { v.onseeked = function () { v.onseeked = null; r(); }; v.currentTime = t; }); }
      var next = seek(i / fps).then(grab);
      // (followed through the court: the pictures go to the tracker a few ahead, and its detectors share them out)
      if (followed) return ahead();
      function ahead() {
        var out = [], over = false, K = 5, wake = null;
        worker.onmessage = function (e) {
          var m = e.data || {}; if (m.type !== "result" && !(m.type === "error" && m.where === "frame")) return onMsg(e);
          var q = out.shift(); if (!q) return;
          if (!smooth && q.pic) { cx.drawImage(q.pic, 0, 0); q.pic.close(); }
          job.frames[q.idx] = m.type === "result" ? { t: q.t, P: m.P, B: m.B, M: m.M, cut: m.cut, S: shownIds(m), H: m.H || null, R: m.R || null, U: m.U || null } : { t: q.t, P: [], B: null, M: null };
          if (m.type === "result") { lastMs = m.ms; show(m, q.t); } progress(q.t); if (wake) { var f = wake; wake = null; f(); }
        };
        var room = function () { return new Promise(function (r) { (function chk() { if (out.length < K || !job.running) r(); else { wake = chk; } })(); }); };
        var empty = function () { return new Promise(function (r) { (function chk() { if (!out.length) r(); else wake = chk; })(); }); };
        return (function step() {
          if (!job.running || i >= N) return empty().then(function () { worker.onmessage = onMsg; });
          return waitWhilePaused().then(function () { return next; }).then(function (bm) {
            if (!smooth && cv.width !== job.W) paint(bm); else thumbFrom(bm);
            var t = i / fps, idx = i; i++;
            return (document.hidden || smooth ? Promise.resolve(null) : createImageBitmap(bm)).then(function (pic) {
              out.push({ idx: idx, t: t, pic: pic }); worker.postMessage({ type: "frame", bitmap: bm, i: idx, t: t }, [bm]);
              next = i < N ? seek(i / fps).then(grab) : null; return room();
            });
          }).then(step);
        })();
      }
      function loop() {
        if (!job.running || i >= N) return Promise.resolve();
        return waitWhilePaused().then(function () { return next; }).then(function (bm) {
          var t = i / fps, idx = i;
          paint(bm);
          i++;
          var sent = ask({ type: "frame", bitmap: bm, i: idx, t: t, poseEvery: 1 }, [bm]);
          next = i < N ? seek(i / fps).then(grab) : null;
          return sent.then(function (res) {
            if (res.type === "result") { job.frames[idx] = { t: t, P: res.P, B: res.B, M: res.M, cut: res.cut, S: shownIds(res), H: res.H || null, R: res.R || null, U: res.U || null }; lastMs = res.ms; show(res, t); }
            else job.frames[idx] = { t: t, P: [], B: null, M: null };
            progress(t);
            return loop();
          });
        });
      }
      return loop();
    }
    // YouTube: it plays while frames are taken at the chosen rate (slowed down when this device can't keep up)
    function runYouTube() {
      var p = job.player, fps = job.meta.fps, i = 0, nextT = 0;
      return startCapture().then(function () {
        if (!job.meta.live) p.seekTo(job.startT || 0, true);   // (a live game: tracked from now on)
        p.playVideo(); job.rate = 1;
        return new Promise(function (resolve) {
          var behind = 0;
          (function tick() {
            if (!job.running || job.stopReason) { p.pauseVideo(); return resolve(); }
            if (job.paused) { p.pauseVideo(); return setTimeout(tick, 250); }
            if (p.getPlayerState() === 2 && !job.paused) p.playVideo();
            var t = p.getCurrentTime();
            if (p.getPlayerState() === 0 || (!job.meta.live && t >= job.duration - 0.05)) { return resolve(); }
            if (t + 0.02 < nextT) { return setTimeout(tick, 15); }
            grabTimed(t).then(function (g) {
              var bm = g.bm, idx = i++; t = g.t;
              paint(bm);
              behind = t - nextT > 1.5 / fps ? behind + 1 : Math.max(0, behind - 1);
              // (every picture tracked: a video that plays faster than this computer can look is slowed down for it)
              if (job.meta.mode === "fast" && !job.meta.live && p.setPlaybackRate) { if (behind > 5 && job.rate > 0.25) { job.rate /= 2; p.setPlaybackRate(job.rate); behind = 0; } else if (behind === 0 && job.rate < 1 && lastMs * job.rate * 2.6 < 1000 / fps) { job.rate *= 2; p.setPlaybackRate(job.rate); } }
              nextT = Math.max(nextT + 1 / fps, t + 0.5 / fps);
              // can't keep up: the game keeps playing at normal speed; the tracker skips its extras on this frame (the
              // jersey reading, the poses, the pictures) and takes the newest frame next. The numbers are read
              // afterwards, carefully, on each player's clearest moments (the number pass).
              var lite = behind > 2;
              return ask({ type: "frame", bitmap: bm, i: idx, t: t, lite: lite }, [bm]).then(function (res) {
                job.frames[idx] = res.type === "result" ? { t: t, P: res.P, B: res.B, M: res.M, cut: res.cut, S: shownIds(res), H: res.H || null, R: res.R || null, U: res.U || null } : { t: t, P: [], B: null, M: null };
                if (res.type === "result") { lastMs = lastMs * 0.8 + res.ms * 0.2; show(res, t); }
                progress(t);
                tick();
              });
            }).catch(function () { setTimeout(tick, 100); });
          })();
        });
      });
    }
    function finishTracking() {
      job.running = false; rest(false);
      if (dv) { dv.pause(); if (job.dvHls) try { job.dvHls.destroy(); } catch (e) {} job.dvHls = null; job.dv = null; job.dvGo = false; }
      if (job.chan) { try { sb.removeChannel(job.chan); } catch (e) {} job.chan = null; }
      if (job.meta.live && job.player) job.duration = job.player.getCurrentTime();
      $(".trk-txt", w).textContent = "Finishing…";
      job.frames = job.frames.filter(Boolean);
      // calibration frame index (the frame nearest its time)
      job.calib.keyframes.forEach(function (k) { var best = 0; job.frames.forEach(function (f, i) { if (Math.abs(f.t - k.t) < Math.abs(job.frames[best].t - k.t)) best = i; }); k.i = best; });
      job.onDone = function (m) {
        if (m.colors) job.colors = m.colors;
        // the tracker's clean-up of the whole film (referees and bench stretches out, swapped stretches put back), on
        // every frame -- what's saved and watched later is this, not the first pass
        applyFix(job.frames, m.fix);
        // our team: the one wearing our roster's numbers (else our jersey colour) is "A" from here on, everywhere
        if (decideOurs(m.tracks, job.colors) === "B") {
          m.tracks.forEach(function (t) { if (t.slot != null) t.team = t.team === "A" ? "B" : "A"; });
          job.colors = { A: (job.colors || {}).B, B: (job.colors || {}).A };
        }
        job.meta.oursFixed = true;
        job.tracks = m.tracks; job.thumbs = {};
        var ids2 = Object.keys(m.thumbs || {}), left = ids2.length;
        if (!left) return review();
        ids2.forEach(function (id) { var fr = new FileReader(); fr.onload = function () { job.thumbs[id] = fr.result; if (!--left) review(); }; fr.readAsDataURL(m.thumbs[id]); });
        worker.terminate();
      };
      if (!worker) return review();
      worker.postMessage({ type: "finish" });
    }
    $(".trk-pause", w).addEventListener("click", function (e) { job.paused = !job.paused; e.target.textContent = job.paused ? "Resume" : "Pause"; if (dv && job.paused) dv.pause(); });
    $(".trk-stop", w).addEventListener("click", function () { job.running = false; });
    void lastMs;
  }
  function dispColors() {
    var m = job.meta || {}, cc = job.colors || {};
    if (!m.ourColor || !m.oppColor) return cc;
    var rgb = function (h) { var n = parseInt(String(h || "#888888").slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
    var d = function (a, b) { a = rgb(a); b = rgb(b); return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]); };
    var ours = visible(m.ourColor), theirs = visible(m.oppColor);
    if (!cc.A || !cc.B) return { A: ours, B: theirs };
    return d(cc.A, m.ourColor) + d(cc.B, m.oppColor) <= d(cc.A, m.oppColor) + d(cc.B, m.ourColor) ? { A: ours, B: theirs } : { A: theirs, B: ours };
  }
  function mul3(a, b) {
    var o = new Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return o;
  }
  // the tracker's worker: from the engine room (ba-track.js), where several processor cores may share the work
  // (the page's decorations hold still while a film is tracked: the graphics chip has the video to draw)
  var resting = false; function rest(on) { if (on === resting || !window.BATrack || !window.BATrack.calm) return; resting = on; window.BATrack.calm(on); }
  function lineTo(name) { return window.BATrack && window.BATrack.worker ? window.BATrack.worker(name) : new Worker(BASE + name); }
  // One visual treatment is shared by the live tracker and saved-film replay. Unknown numbers are
  // deliberately left blank: a question mark is not an identity and is misleading when OCR is uncertain.
  function drawPlayerMark(cx, x1, y1, x2, y2, col, hot, number) {
    // (Bradley Video Tracking Software's own look -- assets/film/ba-track.js -- the same rings and numbers as the
    // highlights and the home page's Celtics video)
    if (window.BATrack && window.BATrack.paint) {
      var P = window.BATrack.paint;
      P.box(cx, x1, y1, x2, y2, hot ? "#F5D370" : col, 1, hot);
      if (number != null && String(number).trim()) P.tag(cx, x1, y1, x2, "#" + String(number), col, 1);
      return;
    }
    var lw = Math.max(2.5, cx.canvas.width / 420), w = x2 - x1;
    cx.save();
    cx.shadowColor = hot ? "rgba(245,211,112,.95)" : "rgba(0,0,0,.85)";
    cx.shadowBlur = hot ? 14 : 6;
    cx.strokeStyle = hot ? "#F5D370" : col;
    cx.lineWidth = lw * (hot ? 2.1 : 1.6);
        cx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    if (number != null && String(number).trim()) {
      numPill(cx, (x1 + x2) / 2, y1, "#" + String(number), col, Math.max(13, cx.canvas.width / 72), true);
    }
    cx.restore();
  }
  // the boxes over the film: each player in his team's colour with his name or number, the ball in red
  function drawBoxes(cx, res, an, scale, opt) {
    var names = {}, teamOf = {}, owner = {};
    opt = opt || {};
    if (an) { an.players.forEach(function (p) { (p.pieces || [p.id]).forEach(function (id) { names[id] = p.name || (p.num ? "#" + p.num : ""); teamOf[id] = p.team; owner[id] = p.id; }); }); }
    var lw = Math.max(2, cx.canvas.width / 600);
    // one player in focus: the rest of the picture dimmed, a spotlight on him
    if (opt.focus != null) {
      var fq = (res.P || []).filter(function (q) { return owner[q[0]] === opt.focus; })[0];
      cx.save(); cx.fillStyle = "rgba(0,0,0,.5)"; cx.fillRect(0, 0, cx.canvas.width, cx.canvas.height);
      if (fq) {
        var fx = (fq[1] + fq[3]) / 2 * scale, fy = (fq[2] + fq[4]) / 2 * scale, fr = Math.max((fq[3] - fq[1]), (fq[4] - fq[2])) * scale * 0.9 + 20;
        var g = cx.createRadialGradient(fx, fy, fr * 0.5, fx, fy, fr);
        g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
        cx.globalCompositeOperation = "destination-out"; cx.fillStyle = g; cx.beginPath(); cx.arc(fx, fy, fr, 0, 7); cx.fill();
      }
      cx.restore();
    }
    // the trail of the player under the pointer (or in focus)
    if (opt.trail && opt.trail.length > 1) {
      for (var k = 1; k < opt.trail.length; k++) {
        cx.strokeStyle = "rgba(245,211,112," + (0.85 * k / opt.trail.length).toFixed(2) + ")"; cx.lineWidth = lw * (0.6 + 1.6 * k / opt.trail.length);
        cx.beginPath(); cx.moveTo(opt.trail[k - 1][0] * scale, opt.trail[k - 1][1] * scale); cx.lineTo(opt.trail[k][0] * scale, opt.trail[k][1] * scale); cx.stroke();
      }
    }
    cx.lineWidth = lw; cx.font = "600 " + Math.max(11, cx.canvas.width / 85) + "px Helvetica, Arial, sans-serif";
    (res.P || []).forEach(function (q) {
      var tm = an ? (an.teamOf[q[0]] || "x") : null;
      if (an && (tm === "x" || tm === "ref")) return;            // (only the ten players: no referees)
      var who = an ? (an.players || []).filter(function (pp) { return pp.id === owner[q[0]]; })[0] : null;
      if (an && !who) return;
      if (an && !opt.slot && who.minor) return;                  // (nobody on the court: the bench, the crowd)
      if (an && !opt.slot && who && who.on && opt.fi != null && who.on.indexOf(opt.fi) < 0) return;   // (more than five of a team)
      if (opt.show && !opt.show(tm, owner[q[0]])) return;
      // (nobody standing off the court: the benches, the coaches, the table)
      if (an && an.Hs && opt.fi != null && an.Hs[opt.fi] && opt.C) {
        var fc = FA.apply(an.Hs[opt.fi], [(q[1] + q[3]) / 2, q[4]]);
        if (Math.abs(fc[0]) > opt.C.L / 2 + 0.5 || Math.abs(fc[1]) > opt.C.W / 2 + 0.5) return;
      }
      var hot = opt.hot != null && owner[q[0]] === opt.hot, foc = opt.focus != null && owner[q[0]] === opt.focus;
      var tc = (an && an.colors) || {};
      var col = tm === "A" ? (tc.A || "#F5D370") : tm === "B" ? (tc.B || "#8fb3ff") : "rgba(245,211,112,.9)";
      var x1 = q[1] * scale, y1 = q[2] * scale, x2 = q[3] * scale, y2 = q[4] * scale;
      drawPlayerMark(cx, x1, y1, x2, y2, col, hot || foc, who && who.num ? who.num : null);
    });
    if (res.B) { cx.strokeStyle = "#ff8a2a"; cx.lineWidth = lw * 1.2; cx.beginPath(); cx.arc(res.B[0] * scale, res.B[1] * scale, Math.max(6, res.B[2] * scale + 4), 0, 7); cx.stroke(); }
  }
  // While tracking: only the ten players (the worker works out the teams, the referees and the bench as it goes),
  // each in his team's jersey colour, a thick ring at his feet and his number once it's been read
  function drawLive(cx, res, colors, keep) {
    var c = cx.canvas, lw = Math.max(2.5, c.width / 420), fs = Math.max(13, c.width / 72);
    if (!keep) cx.clearRect(0, 0, c.width, c.height);
    if (job) job.shownRes = res;                       // (for the player card under the pointer)
    var hot = job && job.hotId;
    (res.P || []).forEach(function (q) {
      var tm = res.show ? res.show[q[0]] : "A"; if (!tm) return;
      var col = colors[tm] || (tm === "B" ? "#8fb3ff" : "#F5D370"), x1 = q[1], y1 = q[2], x2 = q[3], y2 = q[4];
      var nm = res.N && res.N[q[0]];
      drawPlayerMark(cx, x1, y1, x2, y2, col, hot === q[0], nm || null);
    });
    if (res.B) { cx.fillStyle = "#ff8a2a"; cx.strokeStyle = "#fff"; cx.lineWidth = 2; cx.beginPath(); cx.arc(res.B[0], res.B[1], Math.max(5, res.B[2] * 0.6), 0, 7); cx.fill(); cx.stroke(); }
  }
  function cleanup() {
    rest(false);
    var host = document.querySelector(".fr-host"); if (host && !(job && job.running)) host.classList.add("fr-hidden");
    if (job && job.player && job.player.pauseVideo) try { job.player.pauseVideo(); } catch (e) {}
    if (job && job.stream) job.stream.getTracks().forEach(function (t) { t.stop(); });
    if (job && job.worker) try { job.worker.terminate(); } catch (e) {}
    if (job && job.pw) { try { job.pw.terminate(); } catch (e) {} job.pw = null; job.pwInit = null; }
  }
  // the tracker's start-up message (its models)
  function initMsg() {
    var u = function (f) { return new URL(BASE + f, location.href).href; };
    return { type: "init", ortBase: u("ort/"), models: { det: u("models/yolo11n.onnx"), pose: u("models/yolo11n-pose.onnx"), ocrDet: u("models/ocr-det.onnx"), ocrRec: u("models/ocr-rec.onnx"), num: u("models/jersey-48.onnx"), ball: u("models/ball-2.onnx"), detSharp: u("models/yolo11s-1024.onnx"),
      detWide: u("models/ba-players.onnx"), poseWide: u("models/yolo11n-pose-wide.onnx") }, wide: !(job.W && job.H && job.W / job.H < 1.3), film: true, usePose: !!job.meta.pose, fps: job.meta.fps };
  }
  // 2. Calibrate starts the tracker (its models load while the spots are clicked) and has it look at the frame shown:
  // the players on it, their teams and their numbers
  function probeWorker() {
    if (job.pw || job.imported || !window.Worker) return job.pwInit;
    var pw = lineTo("film-worker.js?v=19"); job.pw = pw;
    job.pwInit = new Promise(function (res, rej) {
      pw.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "ready") { job.pwBackend = m.backend; res(true); }
        else if (m.type === "error" && m.where === "init") rej(new Error(m.text));
        else if (m.type === "probe" && job.pwProbe) job.pwProbe(m);
      };
    });
    job.pwInit.catch(function () {});
    pw.postMessage(initMsg());
    return job.pwInit;
  }

  // ------------------------------------------------------------------ 4. review
  function runAnalysis(src) {
    var R = FA.analyze({ frames: src.frames, tracks: src.tracks, calib: src.calib, labels: src.labels || {}, roster: roster || [], colors: src.colors || null,
                        meta: { fps: src.meta.fps, ourColor: src.meta.ourColor, oursFixed: !!src.meta.oursFixed } });
    // the jersey colours picked in step 1 are the teams' colours everywhere (a dark one lightened so it shows on the floor)
    var m = src.meta || {};
    if (R && (m.ourColor || m.oppColor)) R.colors = Object.assign({}, R.colors || {}, m.ourColor ? { A: visible(m.ourColor) } : {}, m.oppColor ? { B: visible(m.oppColor) } : {});
    return R;
  }
  function visible(hex) {
    var n = parseInt(String(hex || "#ffffff").slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    var L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (L >= 0.32) return hex;
    var k = (0.32 - L) / 0.32 * 0.7 + 0.15;
    return "#" + [r, g, b].map(function (v) { return ("0" + Math.round(v + (255 - v) * k).toString(16)).slice(-2); }).join("").toUpperCase();
  }
  function review() {
    cleanup();
    var w = $(".fr-work");
    job.labels = job.labels || { teamOf: {}, playerOf: {}, merges: {}, events: {} };
    w.innerHTML = '<div class="fr-card">' + steps(3) + '<p class="fr-note">Working out the game…</p></div>';
    setTimeout(function () {
      job.result = runAnalysis(job);
      drawReview();
    }, 30);
  }
  function drawReview() {
    var w = $(".fr-work"), R = job.result, C = FA.court(job.meta.court);
    var people = R.players.filter(function (p) { return !p.minor; }).sort(function (a, b) { return (a.team > b.team ? 1 : -1) || b.frames - a.frames; });
    w.innerHTML = '<div class="fr-card">' + steps(3) +
      '<div class="fr-kpis"><div class="fr-kpi"><b>' + esc(R.score.A || 0) + "–" + esc(R.score.B || 0) + '</b><span>score (tracked)</span></div><div class="fr-kpi"><b>' + people.length + '</b><span>players</span></div>' +
      '<div class="fr-kpi"><b>' + R.events.filter(function (e) { return e.type === "shot"; }).length + '</b><span>shots</span></div><div class="fr-kpi"><b>' + R.events.filter(function (e) { return e.type === "pass"; }).length + '</b><span>passes</span></div>' +
      '<div class="fr-kpi"><b>' + R.plays.sets.length + '</b><span>sets found</span></div></div>' +
      (R.hasCourt ? "" : '<p class="fr-warn">No court calibration: no court spots, distances, shot charts or plays. (Add film again and click four court spots for all of them.)</p>') +
      "<h3>The players</h3><p class='fr-note'>Check each player's team, and give him a name (your roster's names come up as you type). If one player shows up twice, pick “same as”.</p>" +
      '<datalist id="fr-roster">' + roster.map(function (r) { return '<option value="' + esc(r.name) + '">' + esc(r.number ? "#" + r.number : "") + "</option>"; }).join("") + "</datalist>" +
      '<div class="fr-people">' + people.map(function (p) {
        var pic = job.thumbs && (job.thumbs[p.id] || p.pieces.map(function (id) { return job.thumbs[id]; }).filter(Boolean)[0]);
        var same = people.filter(function (q) { return q !== p && q.team === p.team; });
        return '<div class="fr-person ' + esc(p.team) + '" data-id="' + p.id + '">' + (pic ? '<img alt="" src="' + pic + '">' : "<span></span>") + "<div>" +
          '<select class="pp-team">' + ["A", "B", "ref", "x"].map(function (k) { return '<option value="' + k + '"' + (p.team === k ? " selected" : "") + ">" + esc(teamName(k)) + "</option>"; }).join("") + "</select>" +
          '<input type="text" class="pp-num" inputmode="numeric" maxlength="2" placeholder="#" title="Jersey number' + (p.num && !p.numSure ? " (read from the film: check it)" : "") + '" value="' + esc(p.num || "") + '" style="width:3.2em">' +
          '<input type="text" class="pp-name" list="fr-roster" placeholder="Name" value="' + esc(p.name || "") + '">' +
          '<select class="pp-same"><option value="">Same as…</option>' + same.map(function (q) { return '<option value="' + q.id + '">' + esc(nameOf(q)) + "</option>"; }).join("") + "</select>" +
          "<small>" + p.box.pts + " pts · " + (p.box.min).toFixed(1) + " min seen</small></div></div>";
      }).join("") + "</div>" +
      "<h3>Shots</h3><p class='fr-note'>Tap a shot to fix it (in ↔ missed).</p><ul class='fr-events rv-shots'>" + R.events.filter(function (e) { return e.type === "shot"; }).map(function (e) {
        var p = R.players.filter(function (q) { return q.id === e.player; })[0];
        return '<li data-k="shot:' + e.f + '"><span class="tm">' + fmtT(e.t) + "</span><span>" + esc(p ? nameOf(p) : "?") + " · " + esc(teamName(e.team)) + (e.ft ? " · free throw" : e.three ? " · 3" : " · 2") + (e.dist != null ? " · " + Math.round(e.dist) + " ft" : "") +
          '</span><span class="' + (e.made ? "mk" : "ms") + '">' + (e.made ? "MADE" : "missed") + "</span></li>";
      }).join("") + "</ul>" +
      '<div class="fr-top fr-actions"><button class="fr-btn ghost rv-back" type="button">&lsaquo; Back</button><button class="fr-btn rv-save" type="button">Save for the team</button><button class="fr-btn ghost rv-cancel" type="button">Discard</button><span class="fr-note rv-msg"></span></div></div>';
    bindSteps(w);
    $(".rv-back", w).addEventListener("click", function () { calibrate(); });
    var again = function () { clearTimeout(job._t); job._t = setTimeout(function () { job.result = runAnalysis(job); drawReview(); }, 350); };
    $$(".fr-person", w).forEach(function (el) {
      var id = +el.getAttribute("data-id"), p = R.players.filter(function (q) { return q.id === id; })[0];
      $(".pp-team", el).addEventListener("change", function (e) { p.pieces.forEach(function (pid) { job.labels.teamOf[pid] = e.target.value; }); again(); });
      $(".pp-name", el).addEventListener("change", function (e) { job.labels.playerOf[id] = e.target.value.trim() || undefined; again(); });
      $(".pp-num", el).addEventListener("change", function (e) {
        job.labels.numberOf = job.labels.numberOf || {};
        job.labels.numberOf[id] = e.target.value.replace(/\D/g, "").slice(0, 2) || undefined; again();
      });
      $(".pp-same", el).addEventListener("change", function (e) { if (e.target.value) { job.labels.merges[id] = +e.target.value; again(); } });
    });
    $$(".rv-shots li", w).forEach(function (li) { li.addEventListener("click", function () {
      var k = li.getAttribute("data-k"), e = R.events.filter(function (q) { return "shot:" + q.f === k; })[0];
      job.labels.events[k] = Object.assign({}, job.labels.events[k], { made: !e.made }); again();
    }); });
    $(".rv-cancel", w).addEventListener("click", function () { if (!confirm("Discard this film's tracking?")) return; cleanup(); if (job.hls) try { job.hls.destroy(); } catch (e) {} job = null; addIdle(); });
    $(".rv-save", w).addEventListener("click", function () { save(); });
    void C;
  }

  // ------------------------------------------------------------------ 5. save
  function summaryOf(R, meta, thumb) {
    return { thumb: thumb || undefined, score: R.score, duration: Math.round(R.duration), court: R.court, hasCourt: R.hasCourt, teamNames: meta.teamNames,
      team: { A: slim(R.team.A), B: slim(R.team.B) },
      players: R.players.filter(function (p) { return !p.minor && (p.team === "A" || p.team === "B"); }).map(function (p) {
        var b = p.box; return { id: p.id, name: p.name, num: p.num || null, team: p.team, min: b.min, pts: b.pts, fgm: b.fgm, fga: b.fga, fg3m: b.fg3m, fg3a: b.fg3a, reb: b.reb, ast: b.ast, tov: b.tov, stl: b.stl, dist_ft: b.dist_ft, top_mph: b.top_mph };
      }),
      sets: R.plays.sets.slice(0, 12).map(function (s) { return { team: s.team, name: s.name, count: s.count, ppp: s.ppp }; }) };
  }
  function slim(t) { var o = {}; Object.keys(t).forEach(function (k) { if (typeof t[k] === "number") o[k] = t[k]; }); return o; }
  function gzipJSON(obj) {
    var blob = new Blob([JSON.stringify(obj)], { type: "application/json" });
    if (!window.CompressionStream) return Promise.resolve({ blob: blob, gz: false });
    return new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob().then(function (b) { return { blob: new Blob([b], { type: "application/gzip" }), gz: true }; });
  }
  function save() {
    var w = $(".fr-work"), msg = $(".rv-msg", w), R = job.result, m = job.meta;
    $(".rv-save", w).disabled = true; msg.textContent = "Saving…";
    var row = { team_id: team.id, title: m.title.slice(0, 120), kind: m.kind, played_on: m.date || null, opponent: m.opponent || null,
      source: job.source === "hls" ? "link" : job.source, youtube_id: job.source === "youtube" ? job.yt : null, duration: R.duration, status: "processing",
      summary: Object.assign(summaryOf(R, m, job.thumb), job.source === "hls" ? { link: job.link, hudl: 1 } : {}) };
    if (job.source === "hls") row.video_url = job.link;
    var id = null;
    sb.from("film_sessions").insert(row).select("id").single().then(function (r) {
      // (before supabase/schema-11.sql is run: a Hudl film is saved the older way, its link kept in its summary)
      if (r.error && row.source === "link") { delete row.video_url; row.source = "upload"; return sb.from("film_sessions").insert(row).select("id").single(); }
      return r;
    }).then(function (r) {
      if (r.error) throw r.error;
      id = r.data.id;
      var data = { v: 1, meta: Object.assign({}, m, { W: job.W, H: job.H, backend: job.backend }), calib: job.calib, frames: job.frames.map(function (f) { return [Math.round(f.t * 1000) / 1000, f.P, f.B, f.M, f.cut ? 1 : 0, f.S || null, f.H || null, f.R || null, f.U || null]; }),
        tracks: job.tracks, labels: job.labels, thumbs: job.thumbs, colors: job.colors || null };
      return gzipJSON(data);
    }).then(function (g) {
      var path = team.id + "/" + id + "/data.json" + (g.gz ? ".gz" : "");
      return sb.storage.from("film-data").upload(path, g.blob, { upsert: true, contentType: g.gz ? "application/gzip" : "application/json" }).then(function (r) { if (r.error) throw r.error; return path; });
    }).then(function (path) {
      var upd = { data_path: path, status: "ready", updated_at: new Date().toISOString() };
      // the video itself, for the team to watch with the tracking on it -- any size (in 45 MB parts)
      if (job.source === "upload") {
        cacheVideo(team.id + "/" + id, job.file);
        return saveVideo(team.id + "/" + id, job.file, function (f) { msg.textContent = "Saving the video for the team… " + Math.round(f * 100) + "%"; })
          .then(function (vp) { upd.video_path = vp; return upd; }, function (e) { job.videoErr = String(e && e.message || e); return upd; });
      }
      return upd;
    }).then(function (upd) {
      return sb.from("film_sessions").update(upd).eq("id", id);
    }).then(function () {
      msg.textContent = "";
      var big = job.source === "upload" && !!job.videoErr;
      job.saved = true;
      w.innerHTML = '<div class="fr-card">' + steps(4) + '<p class="fr-ok">Saved for everyone on ' + esc(team.name) + ".</p>" +
        (big ? '<p class="fr-warn">The tracking is saved, but the video couldn\'t be (' + esc(job.videoErr) + '). Open the film and use <b>Add the video</b> to try again.</p>' : "") +
        '<div class="fr-top fr-actions"><button class="fr-btn sv-open" type="button">Watch it</button>' + (team.role === "coach" ? '<button class="fr-btn ghost sv-stats" type="button">Add the box score and shots to Upload Your Stats</button>' : "") +
        '<button class="fr-btn ghost sv-new" type="button">+ Add another</button><span class="fr-note sv-msg"></span></div></div>';
      $(".sv-new", w).addEventListener("click", function () { if (job && job.hls) try { job.hls.destroy(); } catch (e) {} job = null; newFilm(); });
      var saved = { id: id };
      $(".sv-open", w).addEventListener("click", function () { var f = job.file; if (job.hls) try { job.hls.destroy(); } catch (e) {} job = null; addIdle(); openSession(saved.id, f); });
      var st = $(".sv-stats", w); if (st) st.addEventListener("click", function () { toUploadStats(R, m, $(".sv-msg", w)); st.disabled = true; });
      library();
    }).catch(function (e) {
      $(".rv-save", w).disabled = false;
      msg.innerHTML = '<span class="fr-warn">Couldn\'t save: ' + esc(e.message || e) + "</span>";
      if (id) sb.from("film_sessions").update({ status: "failed" }).eq("id", id);
    });
  }
  // coaches: the film's box score and shots, into the team's data (the dashboard's Upload Your Stats uses them)
  function toUploadStats(R, m, msgEl) {
    var C = FA.court(m.court);
    var ours = R.players.filter(function (p) { return p.team === "A" && !p.minor; });
    var boxRows = ours.map(function (p) { var b = p.box; return [m.date, m.opponent || "", nameOf(p), b.min, b.pts, b.fgm, b.fga, b.fg3m, b.fg3a, b.ftm, b.fta, b.reb, b.ast, b.stl, 0, b.tov, b.pm]; });
    var shotRows = [];
    R.events.forEach(function (e) {
      if (e.type !== "shot" || e.ft || e.team !== "A" || e.x == null) return;
      var p = R.players.filter(function (q) { return q.id === e.player; })[0];
      var rim = FA.rimX(C, e.side), along = Math.abs(rim - e.x), lat = e.side > 0 ? -e.y : e.y;
      shotRows.push([m.date, p && p.name || "#" + e.player, Math.round(lat * 10) / 10, Math.round(along * 10) / 10, e.made ? "made" : "missed"]);
    });
    var title = "Film: " + m.title;
    Promise.all([
      sb.from("team_data").insert({ team_id: team.id, kind: "box", title: title.slice(0, 120), source: "Film Room", cols: ["date", "opponent", "player", "min", "pts", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "reb", "ast", "stl", "blk", "tov", "plus_minus"], rows: boxRows, n_rows: boxRows.length }),
      shotRows.length ? sb.from("team_data").insert({ team_id: team.id, kind: "shots", title: (title + " (shots)").slice(0, 120), source: "Film Room", cols: ["date", "player", "x_ft", "y_ft", "result"], rows: shotRows, n_rows: shotRows.length }) : Promise.resolve({})
    ]).then(function (rs) {
      var err = rs.filter(function (r) { return r && r.error; })[0];
      msgEl.innerHTML = err ? '<span class="fr-warn">' + esc(err.error.message) + "</span>" : '<span class="fr-ok">Added to Upload Your Stats.</span>';
    });
  }

  // ------------------------------------------------------------------ watching a session
  // ------------------------------------------------------------------ the film's video, saved with it
  // Storage takes files of up to 50 MB, so a game's video goes up in 45 MB parts (video.mp4.p0, .p1, ...) and its path
  // is kept as "<folder>/video.mp4#3" (three parts). Watching it, the parts come back down and play as one file. This
  // device keeps a copy (the browser's own storage), so the films you've watched or added here start at once.
  var PART = window.BA_FILM_PART || 45 * 1024 * 1024;
  function saveVideo(folder, file, onProg) {
    var ext = ((file.name || "").match(/\.(\w+)$/) || [0, "mp4"])[1].toLowerCase(), base = folder + "/video." + ext, n = Math.max(1, Math.ceil(file.size / PART)), type = file.type || "video/mp4";
    var i = 0;
    function next() {
      if (i >= n) return Promise.resolve(n === 1 ? base : base + "#" + n);
      var blob = n === 1 ? file : file.slice(i * PART, Math.min(file.size, (i + 1) * PART), type), path = n === 1 ? base : base + ".p" + i;
      return sb.storage.from("film").upload(path, blob, { upsert: true, contentType: type }).then(function (r) {
        if (r.error) throw r.error;
        i++; if (onProg) onProg(i / n);
        return next();
      });
    }
    if (onProg) onProg(0);
    return next();
  }
  function videoParts(vp) { var m = /^(.*)#(\d+)$/.exec(vp || ""); if (!m) return [vp]; var out = []; for (var i = 0; i < +m[2]; i++) out.push(m[1] + ".p" + i); return out; }
  function videoPaths(vp) { return videoParts(vp).filter(Boolean); }
  var idb = null;
  function store() {
    if (idb) return idb;
    idb = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("no storage"));
      var r = indexedDB.open("ba-film", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("video"); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    idb.catch(function () {});
    return idb;
  }
  function cacheVideo(key, blob) {
    return store().then(function (db) { return new Promise(function (res) { var tx = db.transaction("video", "readwrite"); tx.objectStore("video").put(blob, key); tx.oncomplete = res; tx.onerror = function () { res(); }; tx.onabort = function () { res(); }; }); }).catch(function () {});
  }
  function cachedVideo(key) {
    return store().then(function (db) { return new Promise(function (res) { var r = db.transaction("video").objectStore("video").get(key); r.onsuccess = function () { res(r.result || null); }; r.onerror = function () { res(null); }; }); }).catch(function () { return null; });
  }
  // the saved video, as something a <video> can play: one part (a signed link, streamed) or several (downloaded, joined)
  function loadVideo(s, onProg) {
    var key = (s.team_id || team.id) + "/" + s.id, parts = videoPaths(s.video_path);
    return (window.BA_FILM_NOCACHE ? Promise.resolve(null) : cachedVideo(key)).then(function (b) {
      if (b) return URL.createObjectURL(b);
      if (parts.length === 1) return sb.storage.from("film").createSignedUrl(parts[0], 6 * 3600).then(function (r) { if (r.error) throw r.error; return r.data.signedUrl; });
      var got = [], done = 0;
      return parts.reduce(function (p, path, i) {
        return p.then(function () {
          return sb.storage.from("film").download(path).then(function (r) { if (r.error) throw r.error; got[i] = r.data; done++; if (onProg) onProg(done / parts.length); });
        });
      }, Promise.resolve()).then(function () {
        var blob = new Blob(got, { type: got[0] && got[0].type || "video/mp4" });
        cacheVideo(key, blob);
        return URL.createObjectURL(blob);
      });
    });
  }
  function stopView() {
    if (window.BAFilmLive) BAFilmLive.unmount();
    if (view) { view.alive = false; if (view.raf) cancelAnimationFrame(view.raf); if (view.player && view.player.destroy) try { view.player.destroy(); } catch (e) {} if (view.hls) try { view.hls.destroy(); } catch (e) {} if (view.keys) document.removeEventListener("keydown", view.keys); }
    view = null;
    var vs = $(".fr-view-sec"), ds = $(".fr-demo-sec");
    if (vs) { vs.innerHTML = ""; vs.classList.add("fr-hidden"); }
    if (ds) { ds.classList.remove("fr-hidden"); var dv = $(".fr-demo", ds); if (dv && dv.paused) dv.play().catch(function () {}); }
  }
  function openSession(id, localFile) {
    stopView();
    var s = sessions.filter(function (x) { return x.id === id; })[0];
    var w = $(".fr-view-sec"), ds = $(".fr-demo-sec");
    w.classList.remove("fr-hidden"); if (ds) { ds.classList.add("fr-hidden"); var dv = $(".fr-demo", ds); if (dv) dv.pause(); }
    if (!s) { sb.from("film_sessions").select("*").eq("id", id).single().then(function (r) { if (r.data) { sessions.unshift(r.data); openSession(id, localFile); } }); return; }
    view = { s: s, alive: true };
    w.innerHTML = '<div class="fr-card"><p class="fr-note">Loading the tracking…</p></div>';
    scrollToEl(w);
    if (!s.data_path) { w.innerHTML = '<div class="fr-card"><p class="fr-warn">This film has no tracking saved' + (s.status === "processing" ? " yet." : ".") + "</p></div>"; return; }
    sb.storage.from("film-data").download(s.data_path).then(function (r) {
      if (r.error) throw r.error;
      var blob = r.data;
      var txt = /\.gz$/.test(s.data_path) && window.DecompressionStream ? new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text() : blob.text();
      return txt;
    }).then(function (t) {
      var d = JSON.parse(t);
      d.frames = d.frames.map(function (f) { return { t: f[0], P: f[1], B: f[2], M: f[3], cut: !!f[4], S: f[5] || null, H: f[6] || null, R: f[7] || null, U: f[8] || null }; });
      view.data = d;
      view.result = runAnalysis(d);
      drawView(localFile);
    }).catch(function (e) { if (window.console) console.error(e); w.innerHTML = '<div class="fr-card"><p class="fr-warn">Couldn\'t load it: ' + esc(e.message || e) + "</p></div>"; });
  }
  function drawView(localFile) {
    var w = $(".fr-view-sec"), s = view.s, d = view.data, R = view.result, C = FA.court(d.meta.court);
    var canEdit = s.created_by === me.id || team.role === "coach";
    var colA = (R.colors || {}).A || "#F5D370", colB = (R.colors || {}).B || "#8fb3ff";
    w.innerHTML = '<div class="fr-card fr-viewer"><div class="fr-vhead"><button class="fr-btn small ghost vw-close" type="button">&lsaquo; All film</button><div class="fr-vtitle"><b>' + esc(s.title) + '</b><span class="fr-note">' + esc(s.kind) + " · " + esc(s.played_on || "") + (s.opponent ? " · vs " + esc(s.opponent) : "") + "</span></div>" +
      '<div class="fr-vact"><button class="fr-btn small ghost vw-tools-btn" type="button">' + (canEdit ? "Coach tools" : "Defense + export") + "</button>" + (canEdit && !isHudl(s.video_url || (s.summary && s.summary.link) || "") ? '<button class="fr-btn small ghost vw-yt" type="button">' + (s.youtube_id ? "Change YouTube link" : "Add a YouTube link") + "</button>" : "") + (canEdit ? '<button class="fr-btn small danger vw-del" type="button">Delete</button>' : "") + "</div></div>" +
      '<div class="fr-stage vw-stage"></div><div class="fr-timeline vw-tl"><span class="now"></span></div>' +
      '<div class="fr-legend"><span><i style="background:' + esc(colA) + '"></i>' + esc(teamName("A")) + '</span><span><i style="background:' + esc(colB) + '"></i>' + esc(teamName("B")) + '</span><span><i style="background:#ff8a2a"></i>ball</span><span><i style="background:#3fae5a"></i>made</span><span><i style="background:#ff8d80"></i>missed</span></div>' +
      // (coach tools: naming the players, fixing a shot the film got wrong, exporting -- out of the way until opened)
      '<div class="vw-tools fr-hidden"><div class="fr-tabs">' + (canEdit ? '<button data-t="people">Players</button><button data-t="fix">Fix plays</button>' : "") + '<button data-t="def">Defense &amp; shot quality</button><button data-t="export">Export</button></div>' +
      '<div class="vw-tab"></div><ul class="fr-events vw-ev fr-hidden"></ul></div>' +
      // the digital court: everyone on the floor now -- or, picking a team, every play it has run (the film pauses to look)
      '<div class="fr-k">Digital court <span class="vw-asof"></span></div><div class="vw-dc"><div class="fr-filter vw-dc-bar"><button data-m="live" class="on">On the floor now</button>' +
      '<button data-m="A"><i style="background:' + esc(colA) + '"></i>' + esc(teamName("A")) + ' plays</button><button data-m="B"><i style="background:' + esc(colB) + '"></i>' + esc(teamName("B")) + " plays</button>" +
      '<label class="fr-check vw-dc-all fr-hidden"><input type="checkbox"> The whole film (not just so far)</label></div>' +
      '<div class="vw-dc-grid"><div class="vw-mini"></div><div class="vw-pside fr-hidden"><div class="vw-pinfo fr-note">Pick a play to see it run. Every play so far is drawn faintly.</div><ol class="vw-plist"></ol></div></div></div>' +
      '<div class="fr-k">Live game windows</div><div class="vw-lw"></div>' +
      '<div class="fr-save-bar fr-hidden"><span class="fr-note vw-smsg">Changes not saved yet.</span><button class="fr-btn vw-save" type="button">Save changes for the team</button></div></div>';
    $(".vw-close", w).addEventListener("click", function () { var sec = $(".fr-library"); stopView(); scrollToEl(sec ? sec.parentNode : app); });
    // the film
    var stage = $(".vw-stage", w), ov = document.createElement("canvas");
    ov.className = "fr-ov";
    function attachVideo(src, stream) {
      var v = document.createElement("video"); v.controls = true; v.playsInline = true; stage.innerHTML = ""; stage.appendChild(v); stage.appendChild(ov);
      if (view.tip) stage.appendChild(view.tip);            // (the player card, kept)
      if (stream) attachStream(v, src).then(function (hls) { if (view && view.alive) view.hls = hls; else if (hls) hls.destroy(); }).catch(function () {}); else v.src = src;
      view.time = function () { return v.currentTime; }; view.seek = function (t) { v.currentTime = t; }; view.pause = function () { v.pause(); };
      v.addEventListener("loadedmetadata", function () { ov.width = d.meta.W; ov.height = d.meta.H; });
      stage.style.setProperty("--ar", (d.meta.W / d.meta.H).toFixed(3));
    }
    if (localFile) attachVideo(URL.createObjectURL(localFile));
    else if (s.video_path) {
      stage.innerHTML = '<div class="fr-yt fr-replay"><p class="fr-note vw-load" style="position:absolute;inset:auto 0 46%;text-align:center">Bringing in the video…</p></div>';
      stage.style.setProperty("--ar", (d.meta.W / d.meta.H).toFixed(3));
      view.time = function () { return 0; }; view.seek = function () {};
      loadVideo(s, function (f) { var l = $(".vw-load", stage); if (l) l.textContent = "Bringing in the video… " + Math.round(f * 100) + "%"; })
        .then(function (url) { if (view && view.alive && view.s === s) attachVideo(url); })
        .catch(function (e) { stage.innerHTML = '<div class="fr-yt fr-replay"><p class="fr-warn" style="position:absolute;inset:auto 0 46%;text-align:center">The video couldn\'t be loaded: ' + esc(e.message || e) + "</p></div>"; });
    }
    else if (!s.youtube_id && isHudl(s.video_url || (s.summary && s.summary.link) || "")) {
      // a Hudl game: the video itself, brought in through the site again (with the tracking over it)
      stage.innerHTML = '<div class="fr-yt fr-replay"><p class="fr-note" style="position:absolute;inset:auto 0 46%;text-align:center">Bringing in the game from Hudl…</p></div>';
      stage.style.setProperty("--ar", (d.meta.W / d.meta.H).toFixed(3));
      view.time = function () { return 0; }; view.seek = function () {};
      hudlResolve(s.video_url || s.summary.link).then(function (r) { if (view && view.alive && view.s === s) attachVideo(r.url, true); })
        .catch(function (e) { stage.innerHTML = '<div class="fr-yt fr-replay"><p class="fr-warn" style="position:absolute;inset:auto 0 46%;text-align:center">' + esc(e.message || e) + "</p></div>"; });
    }
    else if (s.youtube_id || s.source === "link" || (s.summary && s.summary.link)) {
      if (s.youtube_id) {
        stage.innerHTML = '<div class="fr-yt"><div id="fr-vw-player"></div></div>'; stage.firstChild.appendChild(ov);
        ytApi().then(function () {
          view.player = new YT.Player("fr-vw-player", { videoId: s.youtube_id, playerVars: { rel: 0, modestbranding: 1, playsinline: 1, controls: 0, disablekb: 1 }, events: { onReady: function () { ov.width = d.meta.W; ov.height = d.meta.H; } } });
          view.time = function () { return view.player.getCurrentTime ? view.player.getCurrentTime() : 0; }; view.seek = function (t) { view.player.seekTo(t, true); };
          view.playing = function () { return view.player.getPlayerState && view.player.getPlayerState() === 1; };
          view.toggle = function () { if (!view.player.playVideo) return; if (view.playing()) view.player.pauseVideo(); else view.player.playVideo(); };
        });
      } else {
        // a Hudl film: its tracking replays here on the dark floor (the video itself stays on Hudl -- the link's below)
        var link = s.video_url || (s.summary && s.summary.link) || "";
        stage.innerHTML = '<div class="fr-yt fr-replay"></div>'; stage.firstChild.appendChild(ov);
        ov.width = d.meta.W; ov.height = d.meta.H; stage.style.setProperty("--ar", (d.meta.W / d.meta.H).toFixed(3));
        if (link) { var hl = document.createElement("a"); hl.className = "fr-btn ghost small"; hl.target = "_blank"; hl.rel = "noopener"; hl.href = link; hl.textContent = "Watch the video on Hudl"; stage.parentNode.insertBefore(hl, stage); }
        var clock = { t: 0, on: false, at: 0 };
        view.time = function () { return clock.on ? clock.t + (performance.now() - clock.at) / 1000 : clock.t; };
        view.seek = function (t) { clock.t = Math.max(0, t); clock.at = performance.now(); };
        view.playing = function () { return clock.on; };
        view.toggle = function () { clock.t = view.time(); clock.at = performance.now(); clock.on = !clock.on; };
        view.pause = function () { if (clock.on) view.toggle(); };
      }
      // the tracking sits on top of the YouTube player (so pointing at players works there too), with its own controls
      ov.style.pointerEvents = "auto"; stage.classList.add("fr-ytv");
      var ctl = document.createElement("div"); ctl.className = "fr-ctl";
      ctl.innerHTML = '<button type="button" class="fr-play" aria-label="Play">' + SI("play", 16) + '</button><span class="fr-clock">0:00</span><span class="fr-note">Click the film to play or pause · ← → skip 5 s</span>';
      stage.parentNode.insertBefore(ctl, stage.nextSibling);
      $(".fr-play", ctl).addEventListener("click", function () { if (view.toggle) view.toggle(); });
      view.keys = function (e) {
        if (!view || !view.alive || /input|select|textarea/i.test((e.target.tagName || ""))) return;
        if (e.key === " " && view.toggle) { e.preventDefault(); view.toggle(); }
        else if (e.key === "ArrowRight" && view.seek) view.seek(view.time() + 5);
        else if (e.key === "ArrowLeft" && view.seek) view.seek(Math.max(0, view.time() - 5));
      };
      document.addEventListener("keydown", view.keys);
      (function tick() {
        if (!view || !view.alive) { if (view && view.keys) document.removeEventListener("keydown", view.keys); return; }
        var b = $(".fr-play", ctl), c = $(".fr-clock", ctl);
        if (b && view.playing) { var on = view.playing(), want = on ? "pause" : "play"; if (b.getAttribute("data-i") !== want) { b.setAttribute("data-i", want); b.innerHTML = SI(want, 16); } b.setAttribute("aria-label", on ? "Pause" : "Play"); }
        if (c && view.time) c.textContent = fmtT(view.time()) + " / " + fmtT(R.duration || 0);
        setTimeout(tick, 250);
      })();
    } else {
      // (a film saved before videos of every size were kept: its video file, picked once -- a coach saves it with the
      // film for everyone, and this device keeps it either way)
      stage.innerHTML = '<div class="vw-need"><p><b>Add this film\'s video</b> to watch it with the tracking.</p><p class="fr-note">Pick the same video file it was tracked from' + (canEdit ? ": it\'s saved with the film for the whole team." : ". This device keeps it.") + '</p>' +
        '<label class="fr-btn">Pick the video<input type="file" accept="video/*" class="vw-file" hidden></label><p class="fr-note vw-need-msg"></p></div>';
      (window.BA_FILM_NOCACHE ? Promise.resolve(null) : cachedVideo((s.team_id || team.id) + "/" + s.id)).then(function (b) { if (b && view && view.alive && view.s === s) attachVideo(URL.createObjectURL(b)); });
      $(".vw-file", stage).addEventListener("change", function (e) {
        var f = e.target.files[0]; if (!f) return;
        var nm = $(".vw-need-msg", stage), key = (s.team_id || team.id) + "/" + s.id;
        cacheVideo(key, f);
        if (!canEdit) { attachVideo(URL.createObjectURL(f)); return; }
        saveVideo(key, f, function (x) { if (nm) nm.textContent = "Saving it for the team… " + Math.round(x * 100) + "%"; }).then(function (vp) {
          s.video_path = vp; return sb.from("film_sessions").update({ video_path: vp }).eq("id", s.id);
        }).then(function () { if (view && view.alive && view.s === s) attachVideo(URL.createObjectURL(f)); })
          .catch(function (er) { if (nm) nm.textContent = "Couldn't save it for the team (" + (er.message || er) + "): it plays here."; attachVideo(URL.createObjectURL(f)); });
      });
      // the mini court plays on its own
      var t0 = performance.now(); view.time = function () { return ((performance.now() - t0) / 1000) % Math.max(1, R.duration); }; view.seek = function (t) { t0 = performance.now() - t * 1000; };
    }
    // the mini court and the overlay, every frame
    var mini = FC.court(C, {}), mg = FC.el("g", {}, mini);
    $(".vw-mini", w).appendChild(mini);
    // The digital court: "On the floor now" (everyone where he is, as the film plays), or one team's plays -- every
    // half-court possession it has run so far (or in the whole film) drawn faintly, and the one picked from the list
    // run again on the court (its five moving, numbered) while the film goes to it, paused.
    var dc = { mode: "live", all: false, pick: null, sig: "", half: null, anim: null };
    var setOf = {}; ((R.plays && R.plays.sets) || []).forEach(function (st2) { (st2.examples || []).forEach(function (i) { setOf[i] = st2.name; }); });
    $$(".vw-dc-bar button", w).forEach(function (b) { b.addEventListener("click", function () {
      dc.mode = b.getAttribute("data-m"); dc.pick = null; dc.sig = "";
      $$(".vw-dc-bar button", w).forEach(function (x) { x.classList.toggle("on", x === b); });
      var plays = dc.mode !== "live";
      $(".vw-dc-all", w).classList.toggle("fr-hidden", !plays); $(".vw-pside", w).classList.toggle("fr-hidden", !plays);
      $(".vw-dc", w).classList.toggle("plays", plays);
      if (plays && view.pause) view.pause();
      renderDC(view.time ? view.time() : 0);
    }); });
    $(".vw-dc-all input", w).addEventListener("change", function (e) { dc.all = e.target.checked; dc.sig = ""; renderDC(view.time ? view.time() : 0); });
    function renderDC(t) {
      $(".vw-asof", w).textContent = "· at " + fmtT(t);
      var host = $(".vw-mini", w);
      if (dc.mode === "live") { if (dc.half) { dc.half.remove(); dc.half = null; } mini.style.display = ""; if (dc.anim) { cancelAnimationFrame(dc.anim); dc.anim = null; } return; }
      var R2 = view.result, tm = dc.mode, poss = ((R2.plays && R2.plays.possessions) || []).filter(function (p) {
        var fe = d.frames[p.e]; return p.team === tm && fe && (dc.all || fe.t <= t);
      });
      var sel = dc.pick != null && poss.some(function (p) { return p.i === dc.pick; }) ? dc.pick : null;
      var sig = tm + "|" + poss.length + "|" + sel + "|" + dc.all;
      if (sig === dc.sig) return;
      dc.sig = sig;
      var col = (R2.colors || {})[tm] || (tm === "A" ? "#F5D370" : "#8fb3ff");
      mini.style.display = "none";
      if (dc.half) dc.half.remove();
      var svg = FC.court(C, { half: true, cls: "fr-play" }); dc.half = svg; host.appendChild(svg);
      poss.forEach(function (p) {
        if (p.i === sel) return;
        (p.paths || []).forEach(function (path) {
          var pts = path.filter(function (q) { return q && isFinite(q[0]) && isFinite(q[1]); }).map(function (q) { return q[0] + "," + q[1]; }).join(" ");
          if (pts) FC.el("polyline", { points: pts, fill: "none", stroke: col, "stroke-width": 0.25, opacity: sel != null ? 0.08 : 0.2, "stroke-linecap": "round" }, svg);
        });
      });
      if (dc.anim) { cancelAnimationFrame(dc.anim); dc.anim = null; }
      var sp = sel != null ? poss.filter(function (p) { return p.i === sel; })[0] : null;
      if (sp) {
        (sp.paths || []).forEach(function (path) {
          var pts = path.filter(function (q) { return q && isFinite(q[0]) && isFinite(q[1]); }).map(function (q) { return q[0] + "," + q[1]; }).join(" ");
          if (pts) FC.el("polyline", { points: pts, fill: "none", stroke: col, "stroke-width": 0.42, opacity: 0.55, "stroke-dasharray": "1 .8", "stroke-linecap": "round" }, svg);
        });
        var gl = FC.el("g", {}, svg), t0 = performance.now();
        var nums = (sp.ids || []).map(function (id) { var pl = R2.players.filter(function (x) { return x.id === id || (x.pieces || []).indexOf(id) >= 0; })[0]; return pl && pl.num ? String(pl.num) : ""; });
        (function anim() {                                 // the play, run again: about four seconds, over and over
          var u = ((performance.now() - t0) / 4000) % 1.15; u = Math.min(1, u);
          while (gl.firstChild) gl.removeChild(gl.firstChild);
          (sp.paths || []).forEach(function (path, k) {
            var pp = path.filter(function (q) { return q && isFinite(q[0]) && isFinite(q[1]); }); if (!pp.length) return;
            var q = pp[Math.min(pp.length - 1, Math.floor(u * (pp.length - 1)))];
            FC.player(gl, q[0], q[1], nums[k] || String(k + 1), col);
          });
          dc.anim = requestAnimationFrame(anim);
        })();
      }
      var info = $(".vw-pinfo", w);
      info.innerHTML = poss.length ? (sp ? "<b>" + esc(setOf[sp.i] || sp.shape || "Half-court set") + "</b> · " + fmtT(sp.t) + " · " + (sp.pts > 0 ? "+" + sp.pts : esc(sp.end || "no score")) +
        " · the film is there, paused" : poss.length + " plays " + (dc.all ? "in the film" : "so far") + ". Pick one to see it run.") :
        "No half-court plays " + (dc.all ? "in the film" : "yet") + (R2.hasCourt ? "." : " (plays need the court calibration).");
      $(".vw-plist", w).innerHTML = poss.slice().reverse().map(function (p) {
        return '<li data-i="' + p.i + '" data-t="' + p.t + '" class="' + (p.i === sel ? "on" : "") + '"><span class="tm">' + fmtT(p.t) + "</span><span>" + esc(setOf[p.i] || p.shape || "Half-court set") +
          "</span><span class='" + (p.pts > 0 ? "mk" : "ms") + "'>" + (p.pts > 0 ? "+" + p.pts : esc(p.end || "no score")) + "</span></li>";
      }).join("");
      $$(".vw-plist li", w).forEach(function (li) { li.addEventListener("click", function () {
        dc.pick = +li.getAttribute("data-i"); dc.sig = "";
        if (view.seek) view.seek(Math.max(0, +li.getAttribute("data-t") - 1));
        if (view.pause) view.pause();
        renderDC(+li.getAttribute("data-t"));
      }); });
    }
    var frames = d.frames, times = frames.map(function (f) { return f.t; });
    function frameAt(t) { var lo = 0, hi = times.length - 1; while (lo < hi) { var mid = (lo + hi) >> 1; if (times[mid] < t) lo = mid + 1; else hi = mid; } return lo; }
    // Tracked with the ten places (film-worker.js): the film shows exactly the players the tracker showed -- after its
    // clean-up of the whole film -- each one's ring moving smoothly between the tracked frames (and across a short
    // moment he wasn't seen, behind someone), so the rings stay on the players instead of trailing or jumping.
    var slotMode = (d.tracks || []).some(function (t) { return t.slot != null; });
    if (window.BA_FILM_DEBUG) window.__vframes = frames;
    var seenAt = {};                                   // each player: the frames he's drawn on
    if (slotMode) frames.forEach(function (f, i) {
      var S = f.S ? f.S : null;
      (f.P || []).forEach(function (q) { if (q[0] >= 900000 && (!S || S.indexOf(q[0]) >= 0)) (seenAt[q[0]] || (seenAt[q[0]] = [])).push(i); });
    });
    // (each one's outline steadied over the pictures around it: his size over half a second, his place just enough to take the shake out)
    var steady = null, place = null;
    function steadyAll() {
      var by = {}, S = frames.map(function () { return {}; }), cutN = 0;
      frames.forEach(function (f, i) { if (f.cut) cutN++; (f.P || []).forEach(function (q) { (by[q[0]] || (by[q[0]] = [])).push([i, cutN, q]); }); });
      Object.keys(by).forEach(function (id) { var L = by[id]; L.forEach(function (e, n) {
        var w = 0, h = 0, k = 0, x = 0, y = 0, g = 0, q = e[2];
        for (var m = Math.max(0, n - 4); m <= Math.min(L.length - 1, n + 4); m++) { var o = L[m]; if (o[1] !== e[1] || Math.abs(o[0] - e[0]) > 6) continue; w += o[2][3] - o[2][1]; h += o[2][4] - o[2][2]; k++; var d = Math.abs(o[0] - e[0]), a = L[2 * n - m]; if (d < 2 && (d === 0 || a && a[1] === e[1] && Math.abs(a[0] - e[0]) === d)) { var z = d ? 0.25 : 0.5; x += z * (o[2][1] + o[2][3]) / 2; y += z * o[2][4]; g += z; } }
        w /= k; h /= k; x /= g; y /= g; S[e[0]][id] = [q[0], x - w / 2, y - h, x + w / 2, y].concat(q.slice(5));
      }); });
      return S;
    }
    function boxIn(f, id) { if (!steady) { steady = steadyAll(); place = new Map(); frames.forEach(function (g, i) { place.set(g, i); }); } return (steady[place.get(f)] || {})[id] || null; }
    function lerpQ(a, b, k) { return [a[0], a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k, a[4] + (b[4] - a[4]) * k]; }
    function cutBetween(i, j) { for (var k = i + 1; k <= j; k++) if (frames[k].cut) return true; return false; }
    function smoothAt(t) {
      var i1 = frameAt(t), i0 = times[i1] > t && i1 > 0 ? i1 - 1 : i1, f0 = frames[i0];
      var out = [];
      Object.keys(seenAt).forEach(function (id) {
        var L = seenAt[id], lo = 0, hi = L.length - 1, a = -1;
        while (lo <= hi) { var mid = (lo + hi) >> 1; if (L[mid] <= i0) { a = mid; lo = mid + 1; } else hi = mid - 1; }
        var ia = a >= 0 ? L[a] : null, ib = a + 1 < L.length ? L[a + 1] : null;
        if (ia == null) return;
        var qa = boxIn(frames[ia], +id);
        var qb = ib != null ? boxIn(frames[ib], +id) : null;
        // (moved between the two only as far as a player can: else it's not one smooth run -- the nearer one is shown)
        var hgt = Math.max(20, qa[4] - qa[2]), jump = qb ? Math.hypot((qb[1] + qb[3] - qa[1] - qa[3]) / 2, qb[4] - qa[4]) : 0;
        if (qb && frames[ib].t - frames[ia].t <= 0.9 && !cutBetween(ia, ib) && jump <= 1.1 * hgt * Math.max(0.5, frames[ib].t - frames[ia].t) / 0.5) {
          var k = Math.max(0, Math.min(1, (t - frames[ia].t) / Math.max(1e-6, frames[ib].t - frames[ia].t)));
          out.push(lerpQ(qa, qb, k));
        } else if (t - frames[ia].t <= 0.3) out.push(qa);
        else if (qb && frames[ib].t - t <= 0.3) out.push(qb);
      });
      return { t: t, P: out, B: f0 && f0.B, cut: f0 && f0.cut };
    }
    var teamCol = { A: "#F5D370", B: "#8fb3ff", ref: "#777" };
    // who's shown on the film (everyone, one team, one player), the player under the pointer, and a player in focus
    var vis = { mode: "all", one: null, hot: null, focus: null, fi: 0 };
    var owners = {}; R.players.forEach(function (p) { (p.pieces || [p.id]).forEach(function (id) { owners[id] = p; }); });
    var bar = document.createElement("div"); bar.className = "fr-filter";
    bar.innerHTML = '<span class="fr-note">Show</span><button data-m="all" class="on">Everyone</button><button data-m="A">' + esc(teamName("A")) + '</button><button data-m="B">' + esc(teamName("B")) + '</button>' +
      '<select class="vw-one"><option value="">One player…</option>' + R.players.filter(function (p) { return !p.minor && (p.team === "A" || p.team === "B"); })
        .map(function (p) { return '<option value="' + p.id + '">' + esc(nameOf(p)) + " (" + esc(teamName(p.team)) + ")</option>"; }).join("") + "</select>" +
      '<span class="fr-note vw-tip-hint">Point at a player for his numbers; click him to follow him.</span>';
    stage.parentNode.insertBefore(bar, stage);
    $$("button", bar).forEach(function (b) { b.addEventListener("click", function () {
      vis.mode = b.getAttribute("data-m"); vis.one = null; $(".vw-one", bar).value = "";
      $$("button", bar).forEach(function (x) { x.classList.toggle("on", x === b); });
    }); });
    $(".vw-one", bar).addEventListener("change", function (e) {
      vis.one = e.target.value ? +e.target.value : null; vis.mode = vis.one != null ? "one" : "all"; vis.focus = vis.one;
      $$("button", bar).forEach(function (x) { x.classList.toggle("on", !vis.one && x.getAttribute("data-m") === "all"); });
    });
    function shown(tm, pid) {
      if (tm === "ref") return vis.mode === "all";
      if (vis.mode === "A" || vis.mode === "B") return tm === vis.mode;
      if (vis.mode === "one") return pid === vis.one;
      return true;
    }
    var tip = document.createElement("div"); tip.className = "fr-tip fr-hidden"; stage.appendChild(tip); view.tip = tip;
    function under(e) {                                  // the player whose box is under the pointer, on the frame shown
      var f = slotMode ? smoothAt(view.time ? view.time() : 0) : frames[vis.fi]; if (!f || !ov.width) return null;
      var r = ov.getBoundingClientRect(), x = (e.clientX - r.left) * ov.width / r.width, y = (e.clientY - r.top) * ov.height / r.height, best = null, bd = 1e9;
      (f.P || []).forEach(function (q) {
        var p = owners[q[0]]; if (!p || (!slotMode && p.minor) || !shown(p.team, p.id)) return;
        var bw = q[3] - q[1];
        if (x < q[1] - Math.max(8, bw * 0.25) || x > q[3] + Math.max(8, bw * 0.25) || y < q[2] - Math.max(30, bw * 0.9) || y > q[4] + Math.max(10, bw * 0.3)) return;   // (his number over his head, his ring)
        var dd = Math.abs(x - (q[1] + q[3]) / 2) + Math.abs(y - (q[2] + q[4]) / 2);
        if (dd < bd) { bd = dd; best = p; }
      });
      return best;
    }
    function sofar(p) {                                 // his game up to the moment on screen
      var t = view.time ? view.time() : 0, x = { pts: 0, fgm: 0, fga: 0, reb: 0, ast: 0, stl: 0, tov: 0 };
      view.result.events.forEach(function (e) {
        if (e.t == null || e.t > t) return;
        if (e.player === p.id) {
          if (e.type === "shot") { if (!e.ft) { x.fga++; if (e.made) x.fgm++; } if (e.made) x.pts += e.pts || 0; }
          else if (e.type === "rebound") x.reb++; else if (e.type === "turnover") x.tov++; else if (e.type === "steal") x.stl++;
        }
        if (e.type === "shot" && e.made && e.assistedBy === p.id) x.ast++;
      });
      return x;
    }
    function tipHtml(p) {
      var b = p.box || {}, g = sofar(p), col = (view.result.colors || {})[p.team] || teamCol[p.team] || "#fff";
      var rp = p.rosterId ? roster.filter(function (r) { return String(r.id) === String(p.rosterId); })[0] : null;
      if (!rp && p.num && p.team === "A") rp = roster.filter(function (r) { return String(r.number) === String(p.num); })[0];
      var pic = (rp && rp.photo) || (d.thumbs && (d.thumbs[p.id] || (p.pieces || []).map(function (id) { return d.thumbs[id]; }).filter(Boolean)[0])) || "";
      return card({ num: p.num || (rp && rp.number), ours: p.team === "A" || !!rp, col: col, thumb: pic, name: p.name || (rp && rp.name),
        groups: [["This game, so far", [[g.pts, "PTS"], [g.fgm + "/" + g.fga, "FG"], [g.reb, "REB"], [g.ast, "AST"]]],
                 ["Whole film", [[b.pts || 0, "PTS"], [(b.fgm || 0) + "/" + (b.fga || 0), "FG"], [b.reb || 0, "REB"], [b.ast || 0, "AST"],
                   [b.dist_ft != null ? Math.round(b.dist_ft) : "–", "FEET"], [b.top_mph != null ? b.top_mph : "–", "TOP MPH"], [b.touches || 0, "TOUCHES"], [b.pm != null ? (b.pm > 0 ? "+" : "") + b.pm : "–", "+/-"]]]],
        note: vis.focus === p.id ? "Click again to stop following" : "Click to follow him" });
    }
    stage.addEventListener("pointermove", function (e) {
      var p = under(e);
      vis.hot = p ? p.id : null;
      stage.style.cursor = p ? "pointer" : "";
      if (!p) { tip.classList.add("fr-hidden"); return; }
      tip.innerHTML = tipHtml(p); tip.classList.remove("fr-hidden"); placeTip(tip, stage, e);
    });
    stage.addEventListener("pointerleave", function () { vis.hot = null; tip.classList.add("fr-hidden"); });
    stage.addEventListener("click", function (e) {
      var p = under(e);
      if (!p) { if (view.toggle && e.target === ov) view.toggle(); return; }
      e.preventDefault(); e.stopPropagation();
      vis.focus = vis.focus === p.id ? null : p.id;
      tip.innerHTML = tipHtml(p);
      whoBox(vis.focus != null ? p : null);
    }, true);
    // "Who is he?": a coach clicks a player on the film and picks him from the Player Roster (or types his number).
    // It's his for the whole film -- every frame of that identity, his card, his stats -- and it's saved with the film.
    // (The tracker can't always read a jersey; a coach knows his players at a glance.)
    function whoBox(p) {
      var old = $(".vw-who", stage); if (old) old.remove();
      if (!p || !canEdit) return;
      var L = d.labels || (d.labels = {}); L.playerOf = L.playerOf || {}; L.numberOf = L.numberOf || {};
      var box = document.createElement("div"); box.className = "vw-who";
      box.innerHTML = '<b>Who is he?</b><select class="vw-who-r"><option value="">Pick from your roster…</option>' +
        roster.map(function (r) { return '<option value="' + esc(r.id) + '"' + (String(p.rosterId || "") === String(r.id) ? " selected" : "") + ">" + esc((r.number ? "#" + r.number + " " : "") + r.name) + "</option>"; }).join("") +
        '</select><span>or #</span><input class="vw-who-n" inputmode="numeric" maxlength="2" value="' + esc(p.num || "") + '"><button type="button" class="fr-btn small vw-who-ok">Set for the whole film</button><button type="button" class="fr-btn small ghost vw-who-ref" title="A referee, a coach, someone off the floor: no outline, no stats">Not a player</button><button type="button" class="vw-who-x" aria-label="Close">' + SI("x", 12) + '</button>';
      stage.appendChild(box);
      ["pointerdown", "click", "pointermove"].forEach(function (ev) { box.addEventListener(ev, function (e) { e.stopPropagation(); }); });
      $(".vw-who-r", box).addEventListener("change", function (e) { var r = roster.filter(function (x) { return String(x.id) === e.target.value; })[0]; if (r && r.number) $(".vw-who-n", box).value = r.number; });
      $(".vw-who-x", box).addEventListener("click", function () { box.remove(); });
      $(".vw-who-ref", box).addEventListener("click", function () {
        L.teamOf = L.teamOf || {}; (p.pieces || [p.id]).forEach(function (pid) { L.teamOf[pid] = "ref"; });
        delete L.playerOf[p.id]; delete L.numberOf[p.id];
        box.remove(); edited();
      });
      $(".vw-who-ok", box).addEventListener("click", function () {
        var r = roster.filter(function (x) { return String(x.id) === $(".vw-who-r", box).value; })[0], n = $(".vw-who-n", box).value.replace(/\D/g, "").slice(0, 2);
        // (one number a player: whoever had it before loses it)
        if (n) Object.keys(L.numberOf).forEach(function (k) { if (String(L.numberOf[k]) === n && +k !== p.id) delete L.numberOf[k]; });
        if (r) { L.playerOf[p.id] = r.name; if (p.team !== "A") { L.teamOf = L.teamOf || {}; (p.pieces || [p.id]).forEach(function (pid) { L.teamOf[pid] = "A"; }); } }
        if (n) L.numberOf[p.id] = n;
        box.remove(); edited();
      });
    }
    function trailOf(pid, fi) {                          // the last ~2 seconds of a player's feet on the film
      if (pid == null) return null;
      var out = [], n = Math.round(2 * (d.meta.fps || 10));
      for (var k = Math.max(0, fi - n); k <= fi; k++) {
        var q = (frames[k].P || []).filter(function (x) { return owners[x[0]] && owners[x[0]].id === pid; })[0];
        if (frames[k].cut) out = [];
        if (q) out.push([(q[1] + q[3]) / 2, q[4]]);
      }
      return out;
    }
    (function loop() {
      if (!view || !view.alive) return;
      var t = view.time ? view.time() : 0, fi = frameAt(t), f = frames[fi];
      vis.fi = fi;
      if (f && ov.width) {
        var cx = ov.getContext("2d"); cx.clearRect(0, 0, ov.width, ov.height);
        var who = vis.focus != null ? vis.focus : vis.hot;
        if (slotMode) drawBoxes(cx, smoothAt(t), R, 1, { show: shown, hot: vis.hot, focus: vis.focus, trail: trailOf(who, fi), fi: fi, C: C, slot: true });
        else if (Math.abs(f.t - t) < 0.6) drawBoxes(cx, f, R, 1, { show: shown, hot: vis.hot, focus: vis.focus, trail: trailOf(who, fi), fi: fi, C: C });
      }
      while (mg.firstChild) mg.removeChild(mg.firstChild);
      var H = dc.mode === "live" ? R.Hs[fi] : null;
      if (H && f) (f.P || []).forEach(function (q) {
        var tm = R.teamOf[q[0]]; if (!tm || tm === "x") return;
        var pp = owners[q[0]]; if (!shown(tm, pp && pp.id)) return;
        var c = FA.apply(H, [(q[1] + q[3]) / 2, q[4]]);
        if (pp && (pp.id === vis.hot || pp.id === vis.focus)) FC.dot(mg, c[0], c[1], 2.1, "none", { stroke: "#F5D370", "stroke-width": 0.45 });
        if (Math.abs(c[0]) > C.L / 2 + 3 || Math.abs(c[1]) > C.W / 2 + 3) return;
        if (tm === "ref" || !pp || pp.minor || (pp.on && pp.on.indexOf(fi) < 0)) return;
        var dt = FC.player(mg, c[0], c[1], pp.num || "", (R.colors || {})[tm] || teamCol[tm] || "#fff", { hold: R.hold && R.hold[fi] != null && R.players.some(function (p) { return p.id === R.hold[fi] && p.pieces.indexOf(q[0]) >= 0; }) ? "#ff4b3a" : "none", "stroke-width": 0.5 });
        if (pp && dt) { var tt = FC.el("title", {}, dt); tt.textContent = (pp.name || (pp.num ? "#" + pp.num : "Player")) + " · " + teamName(pp.team); }
      });
      if (H && f && f.B) { var cb = FA.apply(H, [f.B[0], f.B[1] + (f.B[2] || 0)]); if (Math.abs(cb[0]) < C.L / 2 + 3 && Math.abs(cb[1]) < C.W / 2 + 3) FC.ball(mg, cb[0], cb[1]); }
      var now = $(".vw-tl .now", w); if (now && R.duration) now.style.left = (100 * t / R.duration) + "%";
      if (Math.abs(t - (view.statT == null ? -9 : view.statT)) > 0.35) { view.statT = t; renderDC(t); }
      view.raf = requestAnimationFrame(loop);
    })();
    // the timeline and the play-by-play
    var tl = $(".vw-tl", w);
    R.events.forEach(function (e) {
      if (e.type !== "shot" && e.type !== "turnover") return;
      var i = document.createElement("i"); i.style.left = (100 * e.t / (R.duration || 1)) + "%";
      i.style.background = e.type === "turnover" ? "#999" : e.made ? "#3fae5a" : "#ff8d80"; i.title = fmtT(e.t);
      tl.appendChild(i);
    });
    tl.addEventListener("click", function (e) { var r = tl.getBoundingClientRect(); if (view.seek) view.seek((e.clientX - r.left) / r.width * R.duration); });
    view.canEdit = canEdit;
    view.renderEvents = function () {
    R = view.result;
    owners = {}; R.players.forEach(function (p) { (p.pieces || [p.id]).forEach(function (id) { owners[id] = p; }); });   // (a player named: his card too)
    var nm = {}; R.players.forEach(function (p) { nm[p.id] = nameOf(p); });
    $(".vw-ev", w).innerHTML = R.events.filter(function (e) { return /shot|turnover|rebound|steal/.test(e.type) || ((e.type === "pass" || e.type === "handoff") && e.assist); }).map(function (e) {
      var txt = e.type === "shot" ? nm[e.player] + (e.ft ? " free throw" : e.three ? " 3-pointer" : " " + (e.dist != null && e.dist < 6 ? "layup" : "2-pointer")) + (e.assistedBy ? " (assist " + nm[e.assistedBy] + ")" : "")
        : e.type === "rebound" ? nm[e.player] + (e.off ? " offensive" : " defensive") + " rebound" : e.type === "turnover" ? nm[e.player] + " turnover" : e.type === "steal" ? nm[e.player] + " steal" : nm[e.player] + " → " + nm[e.to] + " pass";
      if (e.type === "shot" && !e.ft && (e.look || e.how)) txt += ", " + [e.look, e.how].filter(Boolean).join(", ");
      var ed = canEdit && e.type === "shot" ? '<span class="fr-edit"><button data-k="shot:' + e.f + '" data-a="made">' + (e.made ? "Missed?" : "Made?") + '</button><button data-k="shot:' + e.f + '" data-a="del">Not a shot</button></span>' : "";
      return '<li data-t="' + e.t + '"><span class="tm">' + fmtT(e.t) + "</span><span>" + esc(txt) + " <span class='fr-note'>" + esc(teamName(e.team)) + "</span>" + ed + "</span>" + (e.type === "shot" ? '<span class="' + (e.made ? "mk" : "ms") + '">' + (e.made ? "+" + e.pts : "miss") + "</span>" : "<span></span>") + "</li>";
    }).concat((R.attempts || []).map(function (e) {
      return '<li data-t="' + e.t + '"><span class="tm">' + fmtT(e.t) + "</span><span>" + esc(nm[e.player] + (e.three ? " 3-point" : "") + " shot, " + Math.round(e.dist) + " ft") + " <span class='fr-note'>" + esc(teamName(e.team)) + "</span>" +
        (canEdit ? '<span class="fr-edit"><button data-k="shot:' + e.f + '" data-a="made">Made</button><button data-k="shot:' + e.f + '" data-a="miss">Missed</button><button data-k="shot:' + e.f + '" data-a="del">Not a shot</button></span>' : "") + '</span><span class="ms">result not seen</span></li>';
    })).join("") || '<li><span></span><span class="fr-note">No events found.</span><span></span></li>';
    $$(".vw-ev li[data-t]", w).forEach(function (li) { li.addEventListener("click", function () { if (view.seek) view.seek(Math.max(0, +li.getAttribute("data-t") - 2)); }); });
    $$(".vw-ev .fr-edit button", w).forEach(function (b2) { b2.addEventListener("click", function (ev) {
      ev.stopPropagation();
      var k = b2.getAttribute("data-k"), e = R.events.filter(function (q) { return "shot:" + q.f === k; })[0], L = view.data.labels || (view.data.labels = {});
      L.events = L.events || {};
      L.events[k] = Object.assign({}, L.events[k], b2.getAttribute("data-a") === "del" ? { del: true } : b2.getAttribute("data-a") === "miss" ? { made: false } : { made: !(e && e.made) });
      edited();
    }); });
    };
    view.renderEvents();
    // the coach tools
    $$(".fr-tabs button", w).forEach(function (b) { b.addEventListener("click", function () {
      $$(".fr-tabs button", w).forEach(function (x) { x.classList.toggle("on", x === b); });
      var t2 = b.getAttribute("data-t");
      $(".vw-ev", w).classList.toggle("fr-hidden", t2 !== "fix"); $(".vw-tab", w).classList.toggle("fr-hidden", t2 === "fix");
      if (t2 !== "fix") tab(t2);
    }); });
    $(".vw-tools-btn", w).addEventListener("click", function () {
      var box = $(".vw-tools", w), open = box.classList.toggle("fr-hidden") === false;
      if (open && !$(".fr-tabs button.on", w)) { var f0 = $(".fr-tabs button", w); if (f0) f0.click(); }
    });
    // the live game windows (the same as the home page's): the film's own game, up to the moment on screen
    if (window.BAFilmLive) {
      var lo = { id: "film-" + s.id, data: d, time: function () { return view && view.time ? view.time() : 0; },
        teamName: teamName, nameOf: nameOf, color: function (k) { return ((view.result || R).colors || {})[k]; },
        teamLogo: function (k) { return k === "A" ? team.logo_url || "" : ""; },
        photo: function (p) { return d.thumbs && (d.thumbs[p.id] || (p.pieces || []).map(function (id) { return d.thumbs[id]; }).filter(Boolean)[0]) || ""; } };
      Object.defineProperty(lo, "result", { get: function () { return view ? view.result : R; } });
      BAFilmLive.mount($(".vw-lw", w), lo);
    }
    $(".vw-save", w).addEventListener("click", saveEdits);
    var del = $(".vw-del", w);
    if (del) del.addEventListener("click", function () {
      if (!confirm("Delete this film and its tracking for everyone on the team? This can't be undone.")) return;
      var paths = [s.data_path].filter(Boolean);
      Promise.all([paths.length ? sb.storage.from("film-data").remove(paths) : null, s.video_path ? sb.storage.from("film").remove(videoPaths(s.video_path)) : null]).then(function () {
        return sb.from("film_sessions").delete().eq("id", s.id);
      }).then(function () { stopView(); w.innerHTML = ""; library(); });
    });
    var yb = $(".vw-yt", w);
    if (yb) yb.addEventListener("click", function () {
      var u = prompt("YouTube link of this film (unlisted is fine):", s.youtube_id ? "https://youtu.be/" + s.youtube_id : "");
      var idv = u && ytId(u); if (!idv) return;
      sb.from("film_sessions").update({ youtube_id: idv }).eq("id", s.id).then(function () { s.youtube_id = idv; drawView(); });
    });
  }
  // an edit (a shot fixed, a player named): worked out again, shown, and saved when asked
  function edited() {
    view.result = runAnalysis(view.data);
    view.renderEvents(); tab(view.tab || "box");
    var bar = $(".fr-save-bar"); if (bar) bar.classList.remove("fr-hidden");
  }
  function saveEdits() {
    var s = view.s, d = view.data, msg = $(".vw-smsg");
    msg.textContent = "Saving…";
    var data = { v: 1, meta: d.meta, calib: d.calib, frames: d.frames.map(function (f) { return f.S || f.H ? (f.H ? [f.t, f.P, f.B, f.M, f.cut ? 1 : 0, f.S || null, f.H, f.R || null] : [f.t, f.P, f.B, f.M, f.cut ? 1 : 0, f.S]) : [f.t, f.P, f.B, f.M, f.cut ? 1 : 0]; }), tracks: d.tracks, labels: d.labels, thumbs: d.thumbs };
    gzipJSON(data).then(function (g) {
      return sb.storage.from("film-data").upload(s.data_path, g.blob, { upsert: true, contentType: g.gz ? "application/gzip" : "application/json" });
    }).then(function (r) {
      if (r.error) throw r.error;
      var sum = summaryOf(view.result, d.meta, (s.summary || {}).thumb);
      return sb.from("film_sessions").update({ summary: sum, updated_at: new Date().toISOString() }).eq("id", s.id).then(function () { s.summary = sum; });
    }).then(function () { msg.textContent = ""; $(".fr-save-bar").classList.add("fr-hidden"); library(); })
      .catch(function (e) { msg.innerHTML = '<span class="fr-warn">Couldn\'t save: ' + esc(e.message || e) + "</span>"; });
  }
  function tab(k) {
    view.tab = k;
    var box = $(".vw-tab"), R = view.result, d = view.data, C = FA.court(d.meta.court);
    var nm = {}; R.players.forEach(function (p) { nm[p.id] = nameOf(p); });
    var players = R.players.filter(function (p) { return !p.minor && (p.team === "A" || p.team === "B"); });
    box.innerHTML = "";
    if (k === "people") {
      var L = d.labels || (d.labels = {}); L.teamOf = L.teamOf || {}; L.playerOf = L.playerOf || {}; L.merges = L.merges || {};
      var ppl = R.players.filter(function (p) { return !p.minor; }).sort(function (a, b) { return (a.team > b.team ? 1 : -1) || b.frames - a.frames; });
      box.innerHTML = "<p class='fr-note'>Check each player's team and name him (your roster's names come up as you type). If one player shows up twice, pick “same as”.</p>" +
        '<datalist id="fr-roster2">' + roster.map(function (r) { return '<option value="' + esc(r.name) + '">'; }).join("") + "</datalist>" +
        '<div class="fr-people">' + ppl.map(function (p) {
          var rp = p.rosterId ? roster.filter(function (r) { return String(r.id) === String(p.rosterId); })[0] : null;
          if (!rp && p.num) rp = roster.filter(function (r) { return String(r.number) === String(p.num); })[0];
          var pic = (rp && rp.photo) || (d.thumbs && (d.thumbs[p.id] || p.pieces.map(function (id) { return d.thumbs[id]; }).filter(Boolean)[0]));
          var same = ppl.filter(function (q) { return q !== p && q.team === p.team; });
          return '<div class="fr-person ' + esc(p.team) + '" data-id="' + p.id + '">' + (pic ? '<img alt="" src="' + pic + '">' : "<span></span>") + "<div>" +
            '<select class="pp-team">' + ["A", "B", "ref", "x"].map(function (t2) { return '<option value="' + t2 + '"' + (p.team === t2 ? " selected" : "") + ">" + esc(teamName(t2)) + "</option>"; }).join("") + "</select>" +
            '<input type="text" class="pp-name" list="fr-roster2" placeholder="Name or #" value="' + esc(p.name || "") + '">' +
            '<select class="pp-same"><option value="">Same as…</option>' + same.map(function (q) { return '<option value="' + q.id + '">' + esc(nameOf(q)) + "</option>"; }).join("") + "</select>" +
            "<small>" + p.box.pts + " pts · " + p.box.min.toFixed(1) + " min seen</small></div></div>";
        }).join("") + "</div>";
      $$(".fr-person", box).forEach(function (el) {
        var id = +el.getAttribute("data-id"), p = R.players.filter(function (q) { return q.id === id; })[0];
        $(".pp-team", el).addEventListener("change", function (e) { p.pieces.forEach(function (pid) { L.teamOf[pid] = e.target.value; }); edited(); });
        $(".pp-name", el).addEventListener("change", function (e) { L.playerOf[id] = e.target.value.trim() || undefined; edited(); });
        $(".pp-same", el).addEventListener("change", function (e) { if (e.target.value) { L.merges[id] = +e.target.value; edited(); } });
      });
      return;
    }
    if (k === "box") {
      box.innerHTML = ["A", "B"].map(function (tm) {
        var ps = players.filter(function (p) { return p.team === tm; }).sort(function (a, b) { return b.box.pts - a.box.pts || b.box.min - a.box.min; }), T = R.team[tm];
        return "<h3>" + esc(teamName(tm)) + " · " + (R.score[tm] || 0) + '</h3><div class="fr-scroll"><table class="fr-tbl"><thead><tr><th>Player</th><th>MIN</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>REB</th><th>OREB</th><th>AST</th><th>STL</th><th>TOV</th><th>+/-</th><th>TOUCH</th><th>PASS</th></tr></thead><tbody>' +
          ps.map(function (p) { var b = p.box; return "<tr><td>" + esc(nm[p.id]) + "</td><td>" + b.min.toFixed(1) + "</td><td>" + b.pts + "</td><td>" + b.fgm + "-" + b.fga + "</td><td>" + b.fg3m + "-" + b.fg3a + "</td><td>" + b.ftm + "-" + b.fta + "</td><td>" + b.reb + "</td><td>" + b.oreb + "</td><td>" + b.ast + "</td><td>" + b.stl + "</td><td>" + b.tov + "</td><td>" + (b.pm > 0 ? "+" : "") + b.pm + "</td><td>" + b.touches + "</td><td>" + b.passes + "</td></tr>"; }).join("") +
          '<tr class="tot"><td>Team</td><td></td><td>' + T.pts + "</td><td>" + T.fgm + "-" + T.fga + " (" + pctTxt(T.fgm, T.fga) + ")</td><td>" + T.fg3m + "-" + T.fg3a + "</td><td>" + T.ftm + "-" + T.fta + "</td><td>" + T.reb + "</td><td>" + T.oreb + "</td><td>" + T.ast + "</td><td>" + T.stl + "</td><td>" + T.tov + "</td><td></td><td></td><td>" + T.passes + "</td></tr></tbody></table></div>" +
          '<p class="fr-note">' + T.poss + " possessions · " + (T.ppp == null ? "–" : T.ppp) + " points per possession · " + (T.poss_pct || 0) + "% of the time with the ball</p>";
      }).join("") + '<p class="fr-note">Tracked from the film: a shot hidden from the camera, or a ball the camera lost, can be missed. Fix shots in the film\'s review (coming back to it: open the film and use the play-by-play).</p>';
    } else if (k === "shots") {
      var wrap = h('<div class="fr-heats"></div>');
      [["A", null], ["B", null]].concat(players.filter(function (p) { return p.box.shots.length; }).map(function (p) { return [p.team, p]; })).forEach(function (x) {
        var shots = x[1] ? x[1].box.shots : [].concat.apply([], players.filter(function (p) { return p.team === x[0]; }).map(function (p) { return p.box.shots; }));
        if (!shots.length) return;
        var made = shots.filter(function (q) { return q[2]; }).length;
        var fig = h("<figure><figcaption>" + esc(x[1] ? nm[x[1].id] : teamName(x[0])) + " · " + made + "/" + shots.length + " (" + pctTxt(made, shots.length) + ")</figcaption></figure>");
        fig.appendChild(FC.shotChart(C, shots)); wrap.appendChild(fig);
      });
      if (!wrap.children.length) wrap.innerHTML = '<p class="fr-note">No shot spots (they need the court calibration and the rims).</p>';
      box.appendChild(wrap);
    } else if (k === "heat") {
      var wrap2 = h('<div class="fr-heats"></div>');
      players.forEach(function (p) {
        if (!p.box.heat) return;
        var fig = h("<figure><figcaption>" + esc(nm[p.id]) + " · " + esc(teamName(p.team)) + "</figcaption></figure>");
        fig.appendChild(FC.heatMap(C, p.box.heat, p.box.heatCols)); wrap2.appendChild(fig);
      });
      if (!wrap2.children.length) wrap2.innerHTML = '<p class="fr-note">Heat maps need the court calibration.</p>';
      box.appendChild(wrap2);
    } else if (k === "plays") {
      var sets = R.plays.sets;
      if (!sets.length) { box.innerHTML = '<p class="fr-note">No half-court sets found (they need the court calibration, and possessions that settle in the half court).</p>'; return; }
      box.innerHTML = '<p class="fr-sub">Each team\'s half-court sets, rebuilt from the film: possessions that start from the same shape and run the same way are grouped together. The diagram plays the most typical one (1-5: the players; bars: screens).</p>' +
        ["A", "B"].map(function (tm) {
          var ss = sets.filter(function (s2) { return s2.team === tm; });
          if (!ss.length) return "";
          return "<h3>" + esc(teamName(tm)) + "'s playbook</h3><div class='fr-sets' data-team='" + tm + "'></div>";
        }).join("");
      ["A", "B"].forEach(function (tm) {
        var grid = $(".fr-sets[data-team='" + tm + "']", box); if (!grid) return;
        sets.filter(function (s2) { return s2.team === tm; }).forEach(function (st) {
          var card = h('<div class="fr-set"><h4>' + esc(st.name) + "</h4><p>Run " + st.count + "× · " + st.ppp + " points per possession · scored " + st.scored + "/" + st.count +
            (st.actions.length ? " · " + esc(st.actions.join(", ")) : "") + " · vs " + esc(Object.keys(st.vs).join(", ")) + "</p></div>");
          var poss = R.plays.possessions.filter(function (p) { return p.i === st.typical; })[0];
          card.appendChild(FC.playDiagram(C, { paths: st.paths, actions: poss ? poss.actions : [] }));
          var go = h('<button class="fr-btn small ghost" type="button" style="margin-top:8px">Watch it</button>');
          go.addEventListener("click", function () { if (poss && view.seek) { view.seek(poss.t); scrollToEl($(".vw-stage")); } });
          card.appendChild(go); grid.appendChild(card);
        });
      });
      var defs = {}; R.plays.possessions.forEach(function (p) { var k2 = teamName(p.team === "A" ? "B" : "A") + ": " + p.defense.kind; defs[k2] = (defs[k2] || 0) + 1; });
      box.appendChild(h("<div><h3>Defence</h3><p class='fr-note'>" + Object.keys(defs).map(function (k2) { return esc(k2) + " (" + defs[k2] + " possessions)"; }).join(" · ") + "</p></div>"));
    } else if (k === "move") {
      box.innerHTML = '<div class="fr-scroll"><table class="fr-tbl"><thead><tr><th>Player</th><th>Team</th><th>Min seen</th><th>Distance (mi)</th><th>Avg speed (mph)</th><th>Top speed (mph)</th><th>Sprints</th><th>With the ball (s)</th></tr></thead><tbody>' +
        players.slice().sort(function (a, b) { return b.box.dist_ft - a.box.dist_ft; }).map(function (p) { var b = p.box; return "<tr><td>" + esc(nm[p.id]) + "</td><td>" + esc(teamName(p.team)) + "</td><td>" + b.min.toFixed(1) + "</td><td>" + (b.dist_ft / 5280).toFixed(2) + "</td><td>" + b.avg_mph + "</td><td>" + b.top_mph + "</td><td>" + b.sprints + "</td><td>" + Math.round(b.poss_sec) + "</td></tr>"; }).join("") +
        "</tbody></table></div><p class='fr-note'>Distance and speed come from each player's spot on the floor, frame by frame (smoothed). A sprint: over 16 feet a second (about 11 mph).</p>";
    } else if (k === "def") {
      var G = R.defence;
      if (!G) { box.innerHTML = '<p class="fr-note">Who guards whom needs the court found in the film.</p>'; return; }
      var sh = R.events.filter(function (e) { return e.type === "shot" && !e.ft && e.value != null; }).concat((R.attempts || []).filter(function (e) { return e.value != null; }));
      box.innerHTML = ["A", "B"].map(function (tm) {
        var t = G.team[tm], ps = players.filter(function (p) { return p.team === tm && p.box.guarded > 3; }).sort(function (a, b) { return b.box.guarded - a.box.guarded; });
        return "<h3>" + esc(teamName(tm)) + "</h3><p class='fr-note'>" + [t.shots ? t.shots + (t.shots === 1 ? " shot, " : " shots, ") + t.openPct + "% open (nearest defender 4 feet away or more), worth " + t.value + " points each on average" : "No shots seen", t.spacing ? "spacing " + t.spacing + " ft between men" : "", t.contests + " shots contested"].filter(Boolean).join(" · ") + "</p>" +
          (ps.length ? '<div class="fr-scroll"><table class="fr-tbl"><thead><tr><th>Defender</th><th>Guarded most</th><th>Avg distance (ft)</th><th>Contests</th><th>His man\'s FG</th><th>Pts allowed</th><th>Paint touches</th><th>Drives</th></tr></thead><tbody>' + ps.map(function (p) {
            var b = p.box, g = G.pairs.filter(function (x) { return x.d === p.id; })[0];
            return "<tr><td>" + esc(nm[p.id]) + "</td><td>" + (g ? esc(nm[g.o]) + " (" + Math.round(g.sec) + " s)" : "–") + "</td><td>" + (b.d_ft == null ? "–" : b.d_ft) + "</td><td>" + b.contests + "</td><td>" + b.d_fgm + "-" + b.d_fga + "</td><td>" + b.d_pts + "</td><td>" + b.paint + "</td><td>" + b.drives + "</td></tr>"; }).join("") + "</tbody></table></div>" : "");
      }).join("") + (sh.length ? '<h3>Every shot</h3><div class="fr-scroll"><table class="fr-tbl"><thead><tr><th>Shooter</th><th>Time</th><th>From (ft)</th><th>Look</th><th>Defender</th><th>How</th><th>Worth</th><th>Result</th></tr></thead><tbody>' + sh.sort(function (a, b) { return a.t - b.t; }).map(function (e) {
        return '<tr data-t="' + e.t + '" style="cursor:pointer"><td>' + esc(nm[e.player]) + "</td><td>" + fmtT(e.t) + "</td><td>" + (e.dist == null ? "–" : Math.round(e.dist)) + (e.three ? " (3)" : "") + "</td><td>" + esc(e.look || "–") + "</td><td>" + (e.near != null ? esc(nm[e.near]) + ", " + e.open + " ft" : "–") + "</td><td>" + esc(e.how || "–") + "</td><td>" + e.value + "</td><td>" + (e.made == null ? "not seen" : e.made ? "made" : "missed") + "</td></tr>"; }).join("") + "</tbody></table></div>" : "") +
        "<p class='fr-note'>Worked out from where everyone stands. \"Worth\" is what a shot from there, that open, usually brings: a way to compare looks, not this player's own percentage.</p>";
      $$("tr[data-t]", box).forEach(function (r) { r.addEventListener("click", function () { if (view.seek) { view.seek(Math.max(0, +r.getAttribute("data-t") - 2)); scrollToEl($(".vw-stage")); } }); });
    } else if (k === "lineups") {
      box.innerHTML = ["A", "B"].map(function (tm) {
        var L = (R.lineups[tm] || []).slice(0, 12);
        return "<h3>" + esc(teamName(tm)) + "</h3>" + (L.length ? '<div class="fr-scroll"><table class="fr-tbl"><thead><tr><th>Five on the floor</th><th>Min</th><th>Pts for</th><th>Pts against</th><th>+/-</th></tr></thead><tbody>' +
          L.map(function (l) { return "<tr><td>" + esc(l.ids.map(function (i) { return nm[i]; }).join(", ")) + "</td><td>" + l.min.toFixed(1) + "</td><td>" + l.pf + "</td><td>" + l.pa + "</td><td>" + (l.pm > 0 ? "+" : "") + l.pm + "</td></tr>"; }).join("") + "</tbody></table></div>" : "<p class='fr-note'>No five-man units seen long enough.</p>");
      }).join("");
    } else if (k === "export") {
      box.innerHTML = '<p class="fr-sub">The tracking as tables (the same layout SportsLabKit uses): every box in every frame, and every player\'s spot on the court in feet. Plus the events and the box score.</p>' +
        '<div class="fr-top"><button class="fr-btn small ghost" data-x="bbox">Boxes (CSV)</button><button class="fr-btn small ghost" data-x="coords">Court spots (CSV)</button><button class="fr-btn small ghost" data-x="events">Events (CSV)</button><button class="fr-btn small ghost" data-x="box">Box score (CSV)</button><button class="fr-btn small ghost" data-x="matchups">Matchups (CSV)</button><button class="fr-btn small ghost" data-x="json">Everything (JSON)</button></div>';
      $$("[data-x]", box).forEach(function (b) { b.addEventListener("click", function () { exportAs(b.getAttribute("data-x")); }); });
    }
  }
  function exportAs(kind) {
    var R = view.result, d = view.data, s = view.s, name = (s.title || "film").replace(/[^\w -]+/g, "").trim() || "film", text, type = "text/csv", ext = "csv";
    var nm = {}; R.players.forEach(function (p) { nm[p.id] = p.name || (p.num ? "#" + p.num : "Player " + p.id); });
    if (kind === "bbox") text = FA.bboxCSV(d.frames, R);
    else if (kind === "coords") text = FA.coordsCSV(d.frames, R, { frames: d.frames, calib: d.calib, result: R });
    else if (kind === "events") text = ["time,type,player,team,to,made,points,x_ft,y_ft,three"].concat(R.events.map(function (e) { return [e.t != null ? e.t.toFixed(2) : "", e.type, q(nm[e.player]), e.team || "", q(nm[e.to] || ""), e.made == null ? "" : e.made ? 1 : 0, e.pts || "", e.x == null ? "" : e.x, e.y == null ? "" : e.y, e.three ? 1 : ""].join(","); })).concat((R.attempts || []).map(function (e) { return [e.t != null ? e.t.toFixed(2) : "", "shot (result not seen)", q(nm[e.player]), e.team || "", "", "", "", e.x, e.y, e.three ? 1 : ""].join(","); })).join("\n");
    else if (kind === "matchups") text = ["defender,team,man,seconds,average_ft,shots,made,points"].concat((R.defence ? R.defence.pairs : []).map(function (g) { var dp = R.players.filter(function (p) { return p.id === g.d; })[0]; return [q(nm[g.d]), dp ? dp.team : "", q(nm[g.o]), g.sec, g.ft, g.fga, g.fgm, g.pts].join(","); })).join("\n");
    else if (kind === "box") text = ["player,number,team,min,pts,fgm,fga,fg3m,fg3a,ftm,fta,reb,oreb,dreb,ast,stl,tov,plus_minus,touches,passes,dist_ft,avg_mph,top_mph,sprints,paint_touches,drives,contests,def_fga,def_fgm,def_pts,def_avg_ft,expected_pts"].concat(R.players.filter(function (p) { return !p.minor; }).map(function (p) { var b = p.box; return [q(nm[p.id]), p.num || "", p.team, b.min, b.pts, b.fgm, b.fga, b.fg3m, b.fg3a, b.ftm, b.fta, b.reb, b.oreb, b.dreb, b.ast, b.stl, b.tov, b.pm, b.touches, b.passes, b.dist_ft, b.avg_mph, b.top_mph, b.sprints, b.paint, b.drives, b.contests, b.d_fga, b.d_fgm, b.d_pts, b.d_ft, b.xpts].join(","); })).join("\n");
    else { text = JSON.stringify({ meta: d.meta, calib: d.calib, events: R.events, players: R.players.map(function (p) { var b = Object.assign({}, p.box); delete b.heat; return Object.assign({}, p, { box: b }); }), plays: R.plays, lineups: R.lineups, defence: R.defence, team: R.team, score: R.score }); type = "application/json"; ext = "json"; }
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = "Bradley Analytics Film - " + name + " - " + kind + "." + ext;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
    function q(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
