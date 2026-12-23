/* Bradley Analytics, the app -- see index.html. Everything here reads the live website and ESPN's public NBA feed, so the
   app keeps up with the website by itself. The app's own settings (wallpaper, accent, favourite teams...) stay on the
   phone; your account is the website's (signing in on the Account tab signs you in everywhere). */
(function () {
  "use strict";
  var B = window.BAG, $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = B.esc;
  var TEAM = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/";
  var ALL = Object.keys(B.names).sort(function (a, b) { return B.names[a].localeCompare(B.names[b]); });
  var IG_URL = "https://www.instagram.com/bradleyanalytics/";

  // ------------------------------------------------------------ settings (kept on the phone)
  function get(k, d) { try { var v = localStorage.getItem("baapp:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function put(k, v) { try { localStorage.setItem("baapp:" + k, JSON.stringify(v)); } catch (e) {} }
  // the accent: gradient gold, holographic silver, or any colour from the wheel ("wheel", with S.accHex)
  var ACCENTS = [["Gold", "#F5D370", "#B8860B"], ["Holographic silver", "#F2F4F7", "#8E959E"]];
  var S = { accent: get("accent", 0), accHex: get("accHex", "#4FA3FF"), wall: get("wall", "logo"), tilt: get("tilt", true), hap: get("hap", true), splash: get("splash", true),
            alerts: get("alerts", true), bubble: get("bubble", true),
            teams: get("teams", []), name: get("name", ""), widgets: get("widgets", ["live", "next", "form", "cooking", "hl", "race", "points", "daily"]), noauto: get("noauto", false) };
  (function () { var i = S.widgets.indexOf("news"); if (i >= 0) { S.widgets.splice(i, 1, "injuries", "wire"); put("widgets", S.widgets); } })();   // (the first draft's "news")
  if (get("floor", null) && !get("wall", null)) S.wall = get("floor") === "walnut" ? "parquet" : get("floor") === "plain" ? "plain" : "logo";   // (the first draft's setting)
  if (S.wall === "walnut" || S.wall === "carbon") { S.wall = "parquet"; put("wall", S.wall); }                // (wallpapers since taken out)
  (function () {                                            // (the earlier accents: their colour moves to the wheel)
    var OLD = { 2: "#F6C6B0", 3: "#7EE2B0", 4: "#9CC2FF", 5: "#FF9A8F", 6: "#D5B4FF" };
    if (typeof S.accent === "number" && S.accent > 1) { S.accHex = OLD[S.accent] || S.accHex; S.accent = "wheel"; put("accent", S.accent); put("accHex", S.accHex); }
    if (S.accent !== "wheel" && !ACCENTS[S.accent]) S.accent = 0;
  })();
  function hexRgb(h) { var n = parseInt(String(h).slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
  function shade(h, k) { var c = hexRgb(h); return "#" + c.map(function (v) { return ("0" + Math.round(v * k * 255).toString(16)).slice(-2); }).join(""); }
  function accentPair() {
    if (S.accent === "wheel") return [S.accHex, shade(S.accHex, 0.55)];
    var a = ACCENTS[S.accent] || ACCENTS[0]; return [a[1], a[2]];
  }
  function applyAccent() {
    var a = accentPair(), r = document.documentElement.style;
    r.setProperty("--acc1", a[0]); r.setProperty("--acc2", a[1]); r.setProperty("--acc", a[0]);
    document.documentElement.classList.toggle("acc-holo", S.accent === 1);
    document.documentElement.classList.toggle("acc-wheel", S.accent === "wheel");
    if (wall) wall.accent(hexRgb(a[0]));
  }
  function toast(t) { var e = $("#toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { e.hidden = true; }, 2200); }
  function hap() {
    if (!S.hap) return;
    try { var H = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Haptics; if (H) { H.impact({ style: "LIGHT" }); return; } } catch (e) {}
    if (navigator.vibrate) try { navigator.vibrate(6); } catch (e) {}
  }
  document.documentElement.classList.toggle("ls-noauto", !!S.noauto);

  // ------------------------------------------------------------ the opening
  (function () {
    var sp = $("#splash");
    if (!S.splash || sessionStorage.getItem("baapp:opened")) { sp.classList.add("skip"); }
    try { sessionStorage.setItem("baapp:opened", "1"); } catch (e) {}
    var gl = false;
    if (!sp.classList.contains("skip") && window.BAWall && BAWall.splash) {
      // (the real logo, in metal: without WebGL the layers build it as before)
      gl = BAWall.splash($("#sp-gl"), { fail: function () { sp.classList.remove("gl"); $(".sp-logo", sp).classList.remove("gl"); } });
      if (gl) { sp.classList.add("gl"); $(".sp-logo", sp).classList.add("gl"); }
    }
    setTimeout(function () { sp.remove(); document.body.classList.remove("booting"); }, sp.classList.contains("skip") ? 0 : gl ? 2400 : 2000);
  })();

  // ------------------------------------------------------------ the wallpaper, and the tilt
  var wall = window.BAWall ? window.BAWall.start($("#wall"), { kind: S.wall, accent: hexRgb(accentPair()[0]) }) : null;
  applyAccent();
  var T = { tx: 0, ty: 0, x: 0, y: 0, b0: null, css: [9, 9] };
  function clamp(v) { return Math.max(-1, Math.min(1, v)); }
  function onOrient(e) {
    if (!S.tilt || e.beta == null) return;
    T.last = performance.now();
    if (T.b0 == null) T.b0 = e.beta;
    T.b0 += (e.beta - T.b0) * 0.006;                       // (however the phone is held counts as level, and it follows a new hold)
    T.tx = clamp((e.gamma || 0) / 24); T.ty = clamp((e.beta - T.b0) / 24);
  }
  addEventListener("mousemove", function (e) {             // (a computer: the mouse tilts it)
    if (!S.tilt || (window.matchMedia && matchMedia("(hover: none)").matches)) return;
    T.tx = clamp((e.clientX / innerWidth - 0.5) * 2); T.ty = clamp((e.clientY / innerHeight - 0.5) * 2);
  });
  (function loop() {
    var tx = S.tilt ? T.tx : 0, ty = S.tilt ? T.ty : 0;
    T.x += (tx - T.x) * 0.14; T.y += (ty - T.y) * 0.14;
    if (wall) wall.tilt(T.x, T.y);
    if (Math.abs(T.x - T.css[0]) > 0.012 || Math.abs(T.y - T.css[1]) > 0.012) {   // (the gold's shine, everywhere)
      T.css = [T.x, T.y];
      var r = document.documentElement.style; r.setProperty("--tx", T.x.toFixed(3)); r.setProperty("--ty", T.y.toFixed(3));
    }
    requestAnimationFrame(loop);
  })();
  var listening = false;
  function listen() { if (!listening) { listening = true; addEventListener("deviceorientation", onOrient); } }
  function needsAsk() { return window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === "function"; }
  function askMotion() {
    return DeviceOrientationEvent.requestPermission().then(function (r) { if (r === "granted") { listen(); put("motionOK", true); return true; } return false; }).catch(function () { return false; });
  }
  if (!needsAsk()) listen();
  // (the tilt sometimes stops — back from the background, or the first ask came too early — and only came back when the
  // setting was switched off and on: now coming back to the app, or any tap while no tilt is coming in, starts it again)
  function revive(force) {
    if (!S.tilt) return;
    if (!force && performance.now() - (T.last || 0) < 1500) return;
    T.b0 = null;
    if (needsAsk()) { if (get("motionOK", false)) askMotion(); return; }
    if (listening) { removeEventListener("deviceorientation", onOrient); listening = false; }
    listen();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { T.b0 = null; revive(true); } });
  addEventListener("pageshow", function () { revive(true); });
  addEventListener("click", function () { revive(false); }, true);
  addEventListener("touchend", function () { revive(false); }, true);
  function motionPrompt() {                                // iPhones ask before an app may read the tilt: one tap
    if (!S.tilt || !needsAsk()) return;
    if (get("motionOK", false)) {
      var once = function () { askMotion(); removeEventListener("touchend", once, true); };
      addEventListener("touchend", once, true); return;
    }
    var box = document.createElement("div"); box.className = "motion-ask glass";
    box.innerHTML = '<span>Let the wallpaper and the gold move as you tilt your phone?</span><button class="chip" type="button">Not now</button><button class="btn" type="button">Allow</button>';
    document.body.appendChild(box);
    box.querySelector(".btn").addEventListener("click", function () { askMotion().then(function () { box.remove(); }); });
    box.querySelector(".chip").addEventListener("click", function () { box.remove(); });
  }

  // ------------------------------------------------------------ the footer: the logo | the gold Instagram logo
  function igIcon(size) {
    var id = "igg" + Math.random().toString(36).slice(2, 8);
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="1" x2="1" y2="0">' +
      '<stop offset="0" stop-color="#B8860B"/><stop offset=".45" stop-color="#F5D370"/><stop offset=".6" stop-color="#FFF0B8"/><stop offset="1" stop-color="#D4AF37"/></linearGradient></defs>' +
      '<rect x="2.6" y="2.6" width="18.8" height="18.8" rx="5.4" fill="none" stroke="url(#' + id + ')" stroke-width="2"/><circle cx="12" cy="12" r="4.3" fill="none" stroke="url(#' + id + ')" stroke-width="2"/>' +
      '<circle cx="17.3" cy="6.7" r="1.25" fill="url(#' + id + ')"/></svg>';
  }
  $$(".app-foot").forEach(function (f) {
    f.innerHTML = '<a href="' + IG_URL + '" data-ext aria-label="@bradleyanalytics on Instagram"><img src="assets/footer-icon.png" alt="Bradley Analytics"></a><i></i>' +
      '<a href="' + IG_URL + '" data-ext aria-label="@bradleyanalytics on Instagram">' + igIcon(28) + "</a>";
  });
  function external(u) { window.open(u, "_blank", "noopener"); }

  // ------------------------------------------------------------ tabs and screens
  var current = "home", homeMode = "home", homeY = 0, stacks = {};
  var ROOT = { db: "/database", games: "/games.html", community: "/community.html", me: "/account.html" };
  var ROOTS = { db: /^\/database(\.html)?$/, games: /^\/games(\.html)?$/, community: /^\/community(\.html)?$/, me: /^\/account(\.html)?$/ };
  function go(tab, opts) {
    opts = opts || {};
    if (tab === current && !opts.force) {                  // the tab you're on, tapped again: back to its top
      if (tab === "home") { if (homeMode !== "home") setHome("home"); else scrollTo({ top: 0, behavior: "smooth" }); }
      else if (stacks[tab] && stacks[tab].length > 1) toRoot(tab);
      else { var sc = $("#p-" + tab); if (sc && sc.classList.contains("scroll")) sc.scrollTo({ top: 0, behavior: "smooth" }); }
      return;
    }
    if (current === "home") homeY = scrollY;
    current = tab;
    $$(".tabs button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-go") === tab); });
    var home = tab === "home";
    $("#v-home").classList.toggle("on", home && homeMode === "home");
    $("#v-mine").classList.toggle("on", home && homeMode === "mine");
    $$(".pane").forEach(function (p) { p.classList.toggle("on", p.id === "p-" + tab); });
    document.body.classList.toggle("pane-open", !home);
    if (home) requestAnimationFrame(function () { scrollTo(0, homeY); });
    if (tab === "db" || tab === "games" || tab === "community") ensureFrame(tab, opts.url);
    if (tab === "me") { ensureMe(); drawSettings(); }
    if (home && homeMode === "mine") drawMine();
    updateTopLeft();
    hap();
  }
  function setHome(mode) {
    homeMode = mode;
    if (current !== "home") go("home"); else { $("#v-home").classList.toggle("on", mode === "home"); $("#v-mine").classList.toggle("on", mode === "mine"); scrollTo(0, 0); }
    if (mode === "mine") drawMine();
    $("#brand-t").textContent = mode === "mine" ? "Personal Dashboard" : "Bradley Analytics";
  }
  $(".tabs").addEventListener("click", function (e) { var b = e.target.closest("[data-go]"); if (b) go(b.getAttribute("data-go")); });
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-ext],[data-close],[data-full]");
    if (!t) return;
    if (t.hasAttribute("data-full")) { openFull(t.getAttribute("data-full"), (t.querySelector("b") || t).textContent); return; }
    if (t.hasAttribute("data-ext")) { e.preventDefault(); external(t.getAttribute("href") || t.getAttribute("data-ext")); }
    else { var sh = t.closest(".sheet"); sh.hidden = true; var f = sh.querySelector("iframe"); if (f) f.src = "about:blank"; }
  });

  // a screen that is a website page (Database, Games): made the first time it's opened
  function ensureFrame(tab, url) {
    var p = $("#p-" + tab), f = p.querySelector(":scope > iframe");
    if (!f) {
      p.innerHTML = '<p class="loading">Loading&hellip;</p>';
      f = document.createElement("iframe");
      f.setAttribute("data-tab", tab); f.title = { db: "Database", games: "Games", community: "Community" }[tab];
      f.setAttribute("allow", "autoplay; fullscreen; clipboard-write; web-share; gyroscope; accelerometer");
      f.addEventListener("load", function () { var l = p.querySelector(".loading"); if (l) l.remove(); });
      f.src = url || ROOT[tab];
      p.appendChild(f);
      return f;
    }
    if (url) navFrame(tab, url);
    return f;
  }
  function frameOf(tab) { return tab === "me" ? $("#me-frame iframe") : $("#p-" + tab + " > iframe"); }
  var DBPATH = /^\/(players|teams|seasons|draft|leaders|shot-charts)\//;
  // go to a page in a screen; in the Database, without reloading it (its own Back/Forward handling moves the dashboard)
  function navFrame(tab, url, replace) {
    var f = frameOf(tab); if (!f) return;
    try {
      var w = f.contentWindow, here = w.location.pathname;
      if (tab === "db" && w.document.readyState === "complete" && (ROOTS.db.test(here) || DBPATH.test(here + "/"))) {
        var u = new URL(url, location.origin), db = DBPATH.test(u.pathname + "/") ? u.pathname.replace(/^\//, "") : "";
        var st = { db: db, page: u.searchParams.get("page") || (db ? "" : "Home") };
        w.history[replace ? "replaceState" : "pushState"](st, "", url);
        w.dispatchEvent(new w.PopStateEvent("popstate", { state: st }));
        return;
      }
      if (replace) { w.location.replace(url); return; }
    } catch (e) {}
    f.src = url;
  }
  function toRoot(tab) { stacks[tab] = []; navFrame(tab, ROOT[tab]); }
  // the website pages tell the app where they are (assets/inapp.js): Back shows past a screen's first page
  function pageChanged(frame, here) {
    var tab = frame && frame.getAttribute("data-tab"); if (!tab) return;
    var st = stacks[tab] || (stacks[tab] = []);
    if (ROOTS[tab] && ROOTS[tab].test(here.split("?")[0]) && !/[?&]page=/.test(here)) st.length = 0;
    if (st[st.length - 1] === here) {} else if (st[st.length - 2] === here) st.pop(); else st.push(here);
    updateTopLeft();
  }
  function updateTopLeft() {
    var b = $("#top-left"), st = stacks[current], back = current !== "home" && st && st.length > 1;
    b.classList.toggle("back", !!back);
    b.setAttribute("aria-label", back ? "Back" : "New post");
  }
  $("#top-left").addEventListener("click", function () {
    if (this.classList.contains("back")) {
      var st = stacks[current]; if (!st || st.length < 2) return;
      st.pop(); navFrame(current, st[st.length - 1], true); updateTopLeft(); hap(); return;
    }
    newPost();
  });
  // a new post (the + at the top left): the Community sheet, over the whole app
  function newPost() { hap(); if (window.BACommunity) window.BACommunity.share({}); else go("community"); }
  // a page of the site that opens on its own (Blacktop): full screen over the app
  function openFull(url, title) {
    var v = $("#viewer"); v.querySelector(".sheet-t").textContent = (title || "").replace(/\s*\(opens in a new tab\)/i, "");
    v.querySelector("iframe").src = url; v.hidden = false;
  }
  window.BAApp = {
    insets: function () {
      var t = $(".top").getBoundingClientRect().height, b = $(".tabs").getBoundingClientRect().height;
      return { top: Math.round(t + 4), bottom: Math.round(b + 10) };
    },
    route: function (tab, url) {
      $$(".sheet").forEach(function (sh) { if (!sh.hidden) { sh.hidden = true; var f = sh.querySelector("iframe"); if (f) f.src = "about:blank"; } });
      if (tab === "home") { setHome("home"); return; }
      if (tab === "db") { if (current === "db") ensureFrame("db", url); else go("db", { url: url }); return; }
      if ((tab === "games" || tab === "community") && url) { if (current === tab) ensureFrame(tab, url); else go(tab, { url: url }); return; }
      if (current !== tab) go(tab);
    },
    pageChanged: pageChanged, external: external, open: openFull, igIcon: igIcon, toast: toast,
    // (something was posted to Community from anywhere in the app: the Community tab shows it)
    posted: function () { try { var f = frameOf("community"); if (f && f.contentWindow.BACommunity) f.contentWindow.BACommunity.refresh(); } catch (e) {} }
  };
  window.BA_MINI_INSET = function () { return BAApp.insets(); };   // (the floating highlights player stays between the top bar and the tab bar)

  // ------------------------------------------------------------ the name's menu: Personal Dashboard, your teams, Create / Join
  var myTeams = [];
  function loadTeams() {
    var A = window.BAAccount; if (!A || !A.user || !A.user()) { myTeams = []; return; }
    A.ready.then(function (c) {
      return c.from("team_members").select("role, team_id, teams(id, name, short_name, logo_url, color_primary, kind)").eq("user_id", A.user().id);
    }).then(function (r) { myTeams = ((r && r.data) || []).filter(function (x) { return x.teams; }); }).catch(function () {});
  }
  function drawMenu() {
    var m = $("#brand-menu"), ROLE = { coach: "Coach", player: "Player", parent: "Family", admin: "League admin" };
    m.innerHTML = '<button class="mi" type="button" role="menuitemradio" data-home="home" aria-checked="' + (homeMode === "home") + '"><span class="ic lg"><img src="assets/footer-icon.png" alt=""></span><span class="tx">Bradley Analytics<small>Live games, highlights, the Database</small></span></button>' +
      '<button class="mi" type="button" role="menuitemradio" data-home="mine" aria-checked="' + (homeMode === "mine") + '"><span class="ic"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1.8"/><rect x="13" y="4" width="7" height="4.5" rx="1.8"/><rect x="13" y="10.5" width="7" height="9.5" rx="1.8"/><rect x="4" y="13" width="7" height="7" rx="1.8"/></svg></span><span class="tx">Personal Dashboard<small>Your teams and players, your way</small></span></button>' +
      (myTeams.length ? '<div class="sep"></div><div class="mk">Your teams</div>' + myTeams.map(function (x) {
        var t = x.teams;
        return '<button class="mi" type="button" data-team="' + esc(t.id) + '"><span class="ic' + (t.logo_url ? ' lg"' : '" style="background:' + esc(t.color_primary || "#333") + '"') + '>' +
          (t.logo_url ? '<img src="' + esc(t.logo_url) + '" alt="">' : "<b style='font-size:11px;color:#fff'>" + esc((t.short_name || t.name || "").slice(0, 3)) + "</b>") + '</span><span class="tx">' + esc(t.name) + "<small>" + esc(ROLE[x.role] || x.role || "") + "</small></span></button>";
      }).join("") : "") +
      '<div class="sep"></div><button class="mi" type="button" data-create><span class="ic"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span><span class="tx">Create / Join<small>A team, a league or your own profile</small></span></button>';
  }
  $("#brand").addEventListener("click", function (e) {
    e.stopPropagation(); var m = $("#brand-menu"), open = m.hidden;
    if (open) drawMenu();
    m.hidden = !open; this.setAttribute("aria-expanded", open); document.documentElement.classList.toggle("app-menu", open); hap();
  });
  function closeMenu() { $("#brand-menu").hidden = true; $("#brand").setAttribute("aria-expanded", "false"); document.documentElement.classList.remove("app-menu"); }
  document.addEventListener("click", function (e) { if (!e.target.closest("#brand-menu")) closeMenu(); });
  $("#brand-menu").addEventListener("click", function (e) {
    var b = e.target.closest(".mi"); if (!b) return;
    closeMenu();
    if (b.hasAttribute("data-home")) { setHome(b.getAttribute("data-home")); if (current !== "home") go("home"); return; }
    if (b.hasAttribute("data-team")) { BAApp.route("db", "/database?page=My%20Team&team=" + encodeURIComponent(b.getAttribute("data-team"))); return; }
    if (b.hasAttribute("data-create")) BAApp.route("db", "/database?page=My%20Team");
  });

  // ------------------------------------------------------------ your account: the tab's picture
  var PERSON = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" stroke="#fff" stroke-width="1.8"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>';
  function paintAv() {
    var A = window.BAAccount, el = $("#tab-av"), u = A && A.user && A.user(), pic = u && A.avatar ? A.avatar(A.profile(), u) : "";
    el.classList.toggle("pic", !!pic);
    el.innerHTML = pic ? '<img alt="" src="' + esc(pic) + '" referrerpolicy="no-referrer">' : PERSON;
  }
  paintAv();
  document.addEventListener("DOMContentLoaded", function () {
    var A = window.BAAccount;
    if (A && A.onChange) { var lastU = null; A.onChange(function (st) { paintAv(); var id = st && st.user && st.user.id; if (id !== lastU) { lastU = id; loadTeams(); } }); }
  });

  // ------------------------------------------------------------ Home: the live strip's games (assets/live-strip.js)
  var L = null;
  function startLive() {
    L = window.BALive; if (!L || !L.on) return;
    L.on(onLive);
  }
  document.addEventListener("DOMContentLoaded", startLive);
  var lastDay = null, lastFeat = "", lastMore = "";
  function onLive() {
    $("#home-wait").hidden = true;
    drawDates(); drawFeat(); drawMore(); drawStories();
    if (homeMode === "mine" && current === "home" && !editing && window.BAWidgets) window.BAWidgets.tick();
    drawBubble();
  }
  setTimeout(function () { var w = $("#home-wait"); if (!w.hidden && $("#live-strip").hidden) w.innerHTML = "Couldn&rsquo;t reach the scores. Check your connection and pull down to try again."; }, 15000);

  // ---- the date bar: every day with games, NOV 21 over FRI; the day shown is lit
  var MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], WK = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  function etToday() { try { return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  var datesKey = "";
  function drawDates() {
    var days = L.days(), day = L.day(), bar = $("#datebar"), today = etToday();
    var key = days.join(",") + "|" + today;
    if (key !== datesKey) {
      datesKey = key;
      bar.innerHTML = days.map(function (d) {
        var p = d.split("-"), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
        return '<button type="button" class="db-d' + (d === today ? " today" : "") + '" data-day="' + d + '"><small>' + MON[+p[1] - 1] + " " + (+p[2]) + "</small><b>" + WK[dt.getUTCDay()] + "</b></button>";
      }).join("");
      lastDay = null;
    }
    if (day !== lastDay) {
      lastDay = day;
      $$(".db-d", bar).forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-day") === day); });
      var on = bar.querySelector(".db-d.on");
      if (on) bar.scrollTo({ left: on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2, behavior: datesKey && bar._done ? "smooth" : "auto" });
      bar._done = true;
    }
  }
  $("#datebar").addEventListener("click", function (e) {
    var b = e.target.closest("[data-day]"); if (!b || !L) return;
    $$(".db-d", this).forEach(function (x) { x.classList.toggle("on", x === b); });
    hap(); L.setDay(b.getAttribute("data-day"));
  });

  // ---- the featured game: the one the windows show
  function timeOf(g) { try { return new Date(g.when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } }
  function statusOf(g) { return g.live ? (g.tick || g.status) : g.final ? (g.status || "Final") : (g.status || timeOf(g)); }
  function drawFeat() {
    var g = L.current(), box = $("#feat");
    if (!g) { box.innerHTML = ""; lastFeat = ""; return; }
    var a = g.away, h = g.home, started = g.live || g.final, aw = a.score > h.score;
    var key = [g.id, a.score, h.score, statusOf(g)].join("|");
    if (key === lastFeat) return;
    lastFeat = key;
    var tm = function (t) { return '<div class="tm"><img alt="" src="' + esc(t.logo) + '"><b>' + esc(t.tri) + "</b><small>" + esc(t.record || "") + "</small></div>"; };
    box.innerHTML = '<div class="fg glass">' + tm(a) + '<div class="mid">' +
      (started ? '<div class="sc"><span class="' + (g.final && !aw ? "l" : "") + '">' + esc(a.score) + "</span><i>&ndash;</i><span class=\"" + (g.final && aw ? "l" : "") + '">' + esc(h.score) + "</span></div>"
               : '<div class="tip">' + esc(timeOf(g)) + "</div>") +
      '<div class="st' + (g.live ? " live" : "") + '">' + esc(statusOf(g)) + "</div></div>" + tm(h) + "</div>";
  }

  // ---- MORE LIVE GAMES: the day's other games, each with its own windows (app-game.html), opened when reached
  var moreOpen = false, rowIO = null, farIO = null, heights = {}, rows = {};
  $("#more-btn").addEventListener("click", function () {
    moreOpen = !moreOpen; this.setAttribute("aria-expanded", moreOpen); $("#more").hidden = !moreOpen; hap();
    if (moreOpen) watchRows();
  });
  function others() { var cur = L.current(), id = cur && cur.id; return L.games().filter(function (g) { return g.id !== id; }); }
  function mgHead(g) {
    var a = g.away, h = g.home, started = g.live || g.final, aw = a.score > h.score;
    return '<span class="t"><img alt="" src="' + esc(a.logo) + '">' + esc(a.tri) + "</span>" + (started ? '<span class="s' + (g.final && !aw ? " l" : "") + '">' + esc(a.score) + "</span>" : "") +
      '<span class="at">' + (started ? "&ndash;" : "at") + "</span>" + (started ? '<span class="s' + (g.final && aw ? " l" : "") + '">' + esc(h.score) + "</span>" : "") +
      '<span class="t">' + esc(h.tri) + '<img alt="" src="' + esc(h.logo) + '"></span><span class="st' + (g.live ? " live" : "") + '">' + esc(statusOf(g)) + "</span>" +
      '<svg class="cv" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
  }
  function drawMore() {
    var list = others(), wrap = $("#more-games"), box = $("#more");
    wrap.hidden = !list.length; $("#more-n").textContent = list.length || "";
    var ids = list.map(function (g) { return g.id; }).join(",") + "|" + L.day();
    if (ids !== lastMore) {
      lastMore = ids;
      var keep = {};
      list.forEach(function (g) {
        var el = rows[g.id];
        if (!el) {
          el = document.createElement("section"); el.className = "mg"; el.id = "mg-" + g.id;
          el.innerHTML = '<button type="button" class="mg-h glass"></button><div class="mg-pills"></div><div class="mg-slot"></div>' +
            '<div class="gw" data-id="' + esc(g.id) + '" data-day="' + esc(g.day) + '"><div class="ph">Loading the game&hellip;</div></div>';
          el.querySelector(".mg-h").addEventListener("click", function () { el.classList.toggle("shut"); hap(); });
          rows[g.id] = el;
        }
        keep[g.id] = 1;
        box.appendChild(el);                                  // (in the day's order)
      });
      Object.keys(rows).forEach(function (id) { if (!keep[id]) { rows[id].remove(); delete rows[id]; } });
      if (moreOpen) watchRows();
    }
    list.forEach(function (g) {
      var el = rows[g.id]; if (!el) return;
      var hk = mgHead(g); if (el._hk !== hk) { el._hk = hk; el.querySelector(".mg-h").innerHTML = hk; }
      pills(el, g);
    });
  }
  // above each finished (or live) game: HIGHLIGHTS (played right here, in the corner when you scroll on) and REEL GENERATOR
  var YT = '<svg viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#ff0033"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>';
  function pills(el, g) {
    var v = g.final ? L.highlights(g.id) : null, k = (g.live || g.final ? "s" : "p") + (v && v.id ? v.id : "");
    if (el._pk === k) return;
    el._pk = k;
    var box = el.querySelector(".mg-pills");
    if (!(g.live || g.final)) { box.innerHTML = ""; return; }
    box.innerHTML = v && v.id ? '<button type="button" class="ls-yt-btn">' + YT + "HIGHLIGHTS</button>"
      : '<button type="button" class="ls-yt-btn off" disabled>' + YT + "HIGHLIGHTS</button>";   // (greyed out until they're up)
    var reel = function () { if (!window.BAReel) return; box.appendChild(window.BAReel.button(function () {
      return L.full(g.id).catch(function () { return g; }); }, { pill: true, app: true })); };
    if (window.BAReel) reel(); else addEventListener("load", reel);
    var hb = box.querySelector(".ls-yt-btn:not(.off)");
    if (hb) hb.addEventListener("click", function () {
      var slot = el.querySelector(".mg-slot"); slot.innerHTML = '<div class="hl-anchor" style="aspect-ratio:16/9"></div>';
      if (window.BAMini) window.BAMini.open({ vid: v.id, blocked: v.blocked, allowed: v.allowed, alts: v.alts || [], title: g.away.tri + " vs " + g.home.tri + " Highlights",
        anchor: slot.firstChild, onClose: function () { slot.innerHTML = ""; } });
      hap();
    });
  }
  function frameUrl(w) {
    return "app-game.html?id=" + encodeURIComponent(w.getAttribute("data-id")) + "&day=" + encodeURIComponent(w.getAttribute("data-day")) + "&nohl=1" + (S.noauto ? "&noauto=1" : "");
  }
  function watchRows() {
    if (rowIO) rowIO.disconnect(); if (farIO) farIO.disconnect();
    rowIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var w = e.target, f = w.querySelector("iframe");
        if (e.isIntersecting && !f) {
          f = document.createElement("iframe"); f.title = "Game windows";
          f.setAttribute("allow", "autoplay; fullscreen; picture-in-picture; encrypted-media; web-share");
          f.src = frameUrl(w); w.appendChild(f);
        }
      });
    }, { rootMargin: "120% 0px 120% 0px" });
    farIO = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) return;
        var f = e.target.querySelector("iframe");             // far off screen: let it go (it keeps its height)
        if (f) { e.target.style.minHeight = (heights[e.target.getAttribute("data-id")] || 420) + "px"; f.remove(); }
      });
    }, { rootMargin: "400% 0px 400% 0px" });
    $$("#more .gw").forEach(function (w) { rowIO.observe(w); farIO.observe(w); });
  }
  addEventListener("message", function (e) {
    var d = e.data || {}; if (!d.baGameHeight || !d.id) return;
    heights[d.id] = d.baGameHeight;
    var w = $('.gw[data-id="' + String(d.id).replace(/"/g, "") + '"]');
    if (w) { w.style.minHeight = d.baGameHeight + "px"; var f = w.querySelector("iframe"); if (f) f.style.height = d.baGameHeight + "px"; var ph = w.querySelector(".ph"); if (ph) ph.remove(); }
  });

  // ---- stories: each game's highlights (the away logo top left, the home logo bottom right)
  var HL = {}, stories = [];
  function loadHL() {
    return fetch("data/highlights.json?t=" + Math.floor(Date.now() / 300000), { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) { HL = (d && d.games) || {}; drawStories(); }).catch(function () {});
  }
  function cover(a, h, logoA, logoH) {
    var ca = (B.colors && B.colors[a]) || "#333", ch = (B.colors && B.colors[h]) || "#333";
    return '<span class="ring"><span class="in"><span class="half ha" style="--ca:' + esc(ca) + '"><img alt="" src="' + esc(logoA || B.logo(a)) + '"></span>' +
      '<span class="half hh" style="--ch:' + esc(ch) + '"><img alt="" src="' + esc(logoH || B.logo(h)) + '"></span>';
  }
  var storyKey = "";
  function drawStories() {
    var seen = get("seen", {}), day = {}, list = [], games = L ? L.games() : [];
    games.forEach(function (g) { day[g.id] = g; });
    Object.keys(HL).forEach(function (id) {
      var v = HL[id]; if (!v || !v.id) return;
      var g = day[id], t = (v.teams || []), a = g ? g.away.tri : t[0], h = g ? g.home.tri : t[1];
      list.push({ id: id, v: v, g: g, a: a, h: h, when: v.published || "", today: !!g });
    });
    list.sort(function (x, y) { return (y.today - x.today) || (y.when > x.when ? 1 : y.when < x.when ? -1 : 0); });
    stories = list.slice(0, 24);
    var later = games.filter(function (g) { return !HL[g.id] && !g.final; });
    var key = stories.map(function (s) { return s.v.id + (seen[s.v.id] ? 1 : 0); }).join() + "|" + later.map(function (g) { return g.id + (g.live ? "L" : ""); }).join();
    if (key === storyKey) return;
    storyKey = key;
    var html = stories.map(function (s, i) {
      return '<button class="sty' + (seen[s.v.id] ? " seen" : "") + '" type="button" data-story="' + i + '">' + cover(s.a, s.h, s.g && s.g.away.logo, s.g && s.g.home.logo) + '</span></span><b>' + esc(s.a + " @ " + s.h) + "</b></button>";
    }).concat(later.map(function (g) {
      return '<button class="sty later" type="button" data-jump-g="' + g.id + '">' + cover(g.away.tri, g.home.tri, g.away.logo, g.home.logo) + "</span></span><b>" + esc(g.live ? "Live" : timeOf(g)) + "</b></button>";
    })).join("");
    $("#stories").innerHTML = html; $("#stories").hidden = !html;
  }
  $("#stories").addEventListener("click", function (e) {
    var s = e.target.closest("[data-story]"); if (s) { openStory(+s.getAttribute("data-story")); return; }
    var j = e.target.closest("[data-jump-g]"); if (j && L) { L.select(j.getAttribute("data-jump-g")); var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }
  });
  // ---- a game's story, as on Instagram: each highlight on its own (the game's video, a highlight at a time), the picture
  //      zoomed to 3:4. Tap the right side: the next highlight; the left: back one; hold: pause; swipe sideways: the next
  //      or the last game; swipe down: close. The bars at the top are this game's highlights.
  //      (YouTube doesn't say where each play starts, so a highlight is ten seconds of the video, played straight on)
  var storyAt = -1, SEG = 10;
  var ST = { f: null, vid: null, q: [], t: 0, at: 0, dur: 0, state: -1, muted: false, started: false, held: false, hi: null };
  var IOS_WEB = /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  function ytCmd(func, args) { try { ST.f.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: args || [] }), "*"); } catch (e) {} }
  function ytSrc(vid) {
    return "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(vid) + "?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&modestbranding=1&playsinline=1&enablejsapi=1" +
      (IOS_WEB ? "&mute=1" : "") + "&origin=" + encodeURIComponent(location.origin);
  }
  function storyTime() { return ST.t + (ST.state === 1 && !ST.held ? (performance.now() - ST.at) / 1000 : 0); }
  function segs() { return ST.dur ? Math.max(1, Math.ceil((ST.dur - 0.5) / SEG)) : 1; }
  function storyLoad(vid) {
    var box = $("#story .story-v");
    ST.vid = vid; ST.t = 0; ST.at = performance.now(); ST.dur = 0; ST.state = -1; ST.started = false; ST.muted = IOS_WEB;
    box.classList.remove("live");
    if (!ST.f) {
      ST.f = document.createElement("iframe"); ST.f.title = "Highlights";
      ST.f.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
      ST.f.addEventListener("load", function () {                // (ask the player to report its time, until it does)
        var n = 0, me = ST.vid; (function hello() { if (ST.vid !== me || ST.state !== -1 || ++n > 20 || !ST.f) return;
          try { ST.f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "story", channel: "widget" }), "*"); } catch (e) {}
          setTimeout(hello, 400); })();
      });
      box.insertBefore(ST.f, box.firstChild);
    }
    ST.f.src = ytSrc(vid);
    $("#story .st-snd").hidden = !ST.muted;
  }
  addEventListener("message", function (e) {
    if (!ST.f || storyAt < 0 || !/youtube/.test(e.origin) || e.source !== ST.f.contentWindow) return;
    var d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; }
    if (!d) return;
    if (d.event === "onError") { if (ST.q.length) storyLoad(ST.q.shift()); else openStory(storyAt + 1); return; }
    var inf = d.info || {};
    if (d.event === "onStateChange" && typeof d.info === "number") inf = { playerState: d.info };
    if (typeof inf.duration === "number" && inf.duration > 0) ST.dur = inf.duration;
    if (typeof inf.currentTime === "number") { ST.t = inf.currentTime; ST.at = performance.now(); }
    if (typeof inf.muted === "boolean") { ST.muted = inf.muted; $("#story .st-snd").hidden = !ST.muted; }
    if (typeof inf.playerState === "number") {
      ST.state = inf.playerState;
      if (ST.state === 1 && !ST.started) { ST.started = true; $("#story .story-v").classList.add("live"); }
      if (ST.state === 0) openStory(storyAt + 1);                // (the game's video is over: the next game)
      if (ST.state === 2 && !ST.held && ST.started) ytCmd("playVideo");
    }
  });
  function storyBars() {
    if (storyAt < 0) return;
    var n = segs(), bars = $("#story .story-bars");
    if (bars.children.length !== n) bars.innerHTML = new Array(n + 1).join("<i><b></b></i>");
    var t = storyTime(), k = Math.min(n - 1, Math.floor(t / SEG)), len = ST.dur ? Math.min(SEG, ST.dur - k * SEG) : SEG;
    for (var j = 0; j < n; j++) bars.children[j].firstChild.style.transform = "scaleX(" + (j < k ? 1 : j > k ? 0 : Math.max(0, Math.min(1, (t - k * SEG) / len)).toFixed(3)) + ")";
    requestAnimationFrame(storyBars);
  }
  function storyStep(d) {                                    // the next highlight (+1), or back one (-1)
    if (storyAt < 0) return;
    var t = storyTime(), k = Math.floor(t / SEG), n = segs();
    if (d > 0) { if (!ST.dur || k + 1 >= n) { openStory(storyAt + 1); return; } t = (k + 1) * SEG; }
    else if (t - k * SEG > 2) t = k * SEG;
    else if (k > 0) t = (k - 1) * SEG;
    else { if (storyAt > 0) { openStory(storyAt - 1); return; } t = 0; }
    ytCmd("seekTo", [t, true]); ytCmd("playVideo"); ST.t = t; ST.at = performance.now(); hap();
  }
  function openStory(i) {
    if (i < 0 || i >= stories.length) { closeStory(); return; }
    var first = storyAt < 0;
    storyAt = i;
    var s = stories[i], v = s.v, g = s.g, box = $("#story");
    box.hidden = false; document.body.classList.add("story-on");
    var score = g && (g.final || g.live) ? " " + g.away.score + "-" + g.home.score : "";
    var d = String(v.day || "").replace(/^(\d{4})(\d{2})(\d{2})$/, "$2/$3").replace(/^0/, "");
    box.querySelector(".story-who").innerHTML = '<img alt="" src="' + esc(B.logo(s.a)) + '"><span>' + esc(s.a + " @ " + s.h + score) + " <small>" + esc(d) + '</small></span><img alt="" src="' + esc(B.logo(s.h)) + '">';
    box.querySelector(".story-foot").innerHTML = g ? '<button class="chip" type="button" data-to-game="' + g.id + '">See the game windows</button>' : "";
    box.querySelector(".story-n").textContent = stories.length > 1 ? (i + 1) + " / " + stories.length : "";
    var seen = get("seen", {}); seen[v.id] = 1; put("seen", seen);
    if (window.BAMini && BAMini.vid()) BAMini.close();
    ST.q = (v.alts || []).map(function (a) { return a && a.id; }).filter(Boolean);
    $("#story .story-bars").innerHTML = "";
    storyLoad(v.id);
    if (first) requestAnimationFrame(storyBars);
  }
  function closeStory() {
    $("#story").hidden = true; document.body.classList.remove("story-on"); storyAt = -1;
    if (ST.f) { ST.f.remove(); ST.f = null; } ST.vid = null;
    storyKey = ""; drawStories();
  }
  $("#story .story-x").addEventListener("click", closeStory);
  $("#story .st-snd").addEventListener("click", function (e) { e.stopPropagation(); ytCmd("unMute"); ytCmd("playVideo"); ST.muted = false; this.hidden = true; });
  (function gestures() {                                     // tap, hold, swipe -- as on Instagram
    var el = $("#story"), x0 = null, y0 = 0, t0 = 0, hold = null;
    el.addEventListener("pointerdown", function (e) {
      if (e.target.closest("button, a")) return;
      x0 = e.clientX; y0 = e.clientY; t0 = Date.now();
      hold = setTimeout(function () { ST.held = true; ST.t = storyTime(); ytCmd("pauseVideo"); el.classList.add("held"); }, 230);
    });
    function up(e, cancel) {
      if (x0 == null) return;
      clearTimeout(hold);
      var dx = e.clientX - x0, dy = e.clientY - y0, wasHeld = ST.held; x0 = null;
      if (wasHeld) { ST.held = false; ST.at = performance.now(); ytCmd("playVideo"); el.classList.remove("held"); }
      if (cancel) return;
      if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { closeStory(); return; }
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { openStory(dx < 0 ? storyAt + 1 : Math.max(0, storyAt - 1)); return; }
      if (wasHeld || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
      storyStep(e.clientX < innerWidth * 0.33 ? -1 : 1);
    }
    el.addEventListener("pointerup", function (e) { up(e, false); });
    el.addEventListener("pointercancel", function (e) { up(e, true); });
  })();
  $("#story").addEventListener("click", function (e) {
    var b = e.target.closest("[data-to-game]"); if (!b) return;
    closeStory(); if (L) L.select(b.getAttribute("data-to-game"));
    setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 60);
  });

  // ---- the Database search: types and deletes LeBron James, Michael Jordan, Boston Celtics until tapped; a player
  //      opens his page in the Database, a team its page
  (function search() {
    var q = $("#hs-q"), ph = $("#hs-ph"), sg = $("#hs-sg");
    var words = ["LeBron James", "Michael Jordan", "Boston Celtics"], wi = 0, ci = 0, del = false, typing = true, tm = null;
    function tick() {
      if (!typing) { ph.textContent = ""; return; }
      var w = words[wi];
      if (!del) { ci++; ph.textContent = w.slice(0, ci); if (ci >= w.length) { del = true; tm = setTimeout(tick, 1500); return; } tm = setTimeout(tick, 85 + Math.random() * 60); }
      else { ci--; ph.textContent = w.slice(0, ci); if (ci <= 0) { del = false; wi = (wi + 1) % words.length; tm = setTimeout(tick, 380); return; } tm = setTimeout(tick, 40); }
    }
    tick();
    var idx = null, items = [];
    function load() { if (idx) return Promise.resolve(idx); return fetch("db/index.json").then(function (r) { return r.json(); }).then(function (d) { idx = d; return d; }).catch(function () { return null; }); }
    function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
    function show() {
      var t = norm(q.value.trim());
      if (!t || !idx) { sg.classList.remove("on"); sg.innerHTML = ""; return; }
      var teams = (idx.t || []).filter(function (x) { return norm(x[1]).indexOf(t) >= 0 || norm(x[3]) === t; }).slice(0, 3)
        .map(function (x) { return { k: "TEAM", n: x[1], s: String(x[4]).slice(0, 4) + "-" + String(x[5]).slice(0, 4), p: "teams/" + x[2] }; });
      var pl = [], ps = idx.p || [];
      for (var i = 0; i < ps.length && pl.length < 40; i++) { var x = ps[i]; if (!x[6]) continue; var n = norm(x[1]); if (n.indexOf(t) === 0 || n.indexOf(" " + t) >= 0) pl.push(x); }
      pl.sort(function (a, b) { return (norm(b[1]).indexOf(t) === 0) - (norm(a[1]).indexOf(t) === 0) || (b[5] - a[5]) || (b[4] - b[3]) - (a[4] - a[3]); });
      items = teams.concat(pl.slice(0, 7).map(function (x) { return { k: "PLAYER", n: x[1], s: x[3] + "-" + x[4], p: "players/" + x[2] }; }));
      sg.innerHTML = items.map(function (it, i) { return '<button type="button" class="hs-it" data-i="' + i + '"><span class="k">' + it.k + "</span>" + esc(it.n) + "<small>" + esc(it.s) + "</small></button>"; }).join("");
      sg.classList.toggle("on", items.length > 0); sg.classList.toggle("glass", items.length > 0);
    }
    function open(it) { if (!it) return; q.blur(); BAApp.route("db", "/" + it.p); }
    q.addEventListener("focus", function () { typing = false; clearTimeout(tm); ph.textContent = ""; ph.style.display = "none"; load().then(show); });
    q.addEventListener("blur", function () { setTimeout(function () { if (!q.value) { typing = true; ph.style.display = ""; ci = 0; del = false; tick(); } sg.classList.remove("on"); }, 200); });
    q.addEventListener("input", function () { load().then(show); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); open(items[0]); } });
    sg.addEventListener("click", function (e) { var el = e.target.closest(".hs-it"); if (el) open(items[+el.getAttribute("data-i")]); });
  })();

  // ------------------------------------------------------------ Personal Dashboard: your widgets (app/widgets.js), your teams and players
  var editing = false;
  if (!S.players) S.players = get("players", []);
  $("#edit-mine").addEventListener("click", function () { editing = !editing; this.textContent = editing ? "Done" : "Edit"; this.classList.toggle("on", editing); drawMine(); hap(); });
  function teamPicker() {
    return '<div class="w glass"><h3>Your teams <small>tap to add or remove</small></h3><div class="teams-pick">' + ALL.map(function (t) {
      return '<button type="button" data-team="' + t + '" class="' + (S.teams.indexOf(t) >= 0 ? "on" : "") + '" aria-label="' + esc(B.names[t]) + '"><img alt="" src="' + esc(B.logo(t)) + '"></button>';
    }).join("") + "</div></div>";
  }
  function playerPicker() {
    return '<div class="w glass"><h3>Your players <small>for the Your players widget</small></h3><div class="pl-chips">' + S.players.map(function (p, i) {
      return '<button type="button" class="pl-chip" data-unpl="' + i + '">' + esc(p.name) + ' <b>&times;</b></button>'; }).join("") + "</div>" +
      '<input class="pl-q" type="search" placeholder="Add a player…" autocomplete="off"><div class="pl-sg"></div></div>';
  }
  function drawMine() {
    var box = $("#mine"), W = window.BAWidgets;
    if (!W) { box.innerHTML = '<p class="empty">Loading&hellip;</p>'; return; }
    if (editing || (!S.teams.length && !S.widgets.length)) {
      var cat = W.catalog, has = function (id) { return S.widgets.indexOf(id) >= 0; };
      box.innerHTML = '<div class="w glass"><h3>Your widgets <small>in this order</small></h3>' + (S.widgets.length ? S.widgets.map(function (id, i) {
          var c = cat.filter(function (x) { return x.id === id; })[0]; if (!c) return "";
          return '<div class="wedit"><span>' + esc(c.name) + ' <small class="note">' + (c.size === "s" ? "small" : "wide") + '</small></span><span class="wbtns">' +
            '<button type="button" class="wmv" data-up="' + i + '" aria-label="Move up">&uarr;</button><button type="button" class="wmv" data-down="' + i + '" aria-label="Move down">&darr;</button>' +
            '<button type="button" class="wmv x" data-rm="' + i + '" aria-label="Remove">&times;</button></span></div>';
        }).join("") : '<p class="note">No widgets yet: add some below.</p>') + "</div>" +
        '<h2 class="h">Add widgets</h2><div class="wgal">' + cat.filter(function (c) { return !has(c.id); }).map(function (c) {
          return '<button type="button" class="wadd glass" data-add="' + c.id + '"><b>' + esc(c.name) + "</b><span>" + esc(c.desc) + '</span><i>+</i></button>'; }).join("") + "</div>" +
        teamPicker() + playerPicker() +
        '<div class="w glass"><h3>Live windows</h3><div class="wedit"><span>Scroll by themselves</span><button class="toggle" type="button" data-noauto aria-pressed="' + !S.noauto + '"><i></i></button></div></div>';
      return;
    }
    W.draw(box, S.widgets, { L: L, S: S, B: B, esc: esc, hap: hap, route: BAApp.route,
      game: function (id) { setHome("home"); if (L) L.select(id); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 80); },
      story: storyOf });
  }
  function moveW(i, d) { var j = i + d; if (j < 0 || j >= S.widgets.length) return; var t = S.widgets[i]; S.widgets[i] = S.widgets[j]; S.widgets[j] = t; put("widgets", S.widgets); drawMine(); hap(); }
  $("#mine").addEventListener("click", function (e) {
    var t = e.target.closest("[data-team]");
    if (t && editing) { var k = t.getAttribute("data-team"), i = S.teams.indexOf(k); if (i >= 0) S.teams.splice(i, 1); else S.teams.push(k); put("teams", S.teams); t.classList.toggle("on", i < 0); hap(); return; }
    var b;
    if ((b = e.target.closest("[data-up]"))) return moveW(+b.getAttribute("data-up"), -1);
    if ((b = e.target.closest("[data-down]"))) return moveW(+b.getAttribute("data-down"), 1);
    if ((b = e.target.closest("[data-rm]"))) { S.widgets.splice(+b.getAttribute("data-rm"), 1); put("widgets", S.widgets); drawMine(); hap(); return; }
    if ((b = e.target.closest("[data-add]"))) { S.widgets.push(b.getAttribute("data-add")); put("widgets", S.widgets); drawMine(); hap(); return; }
    if ((b = e.target.closest("[data-unpl]"))) { S.players.splice(+b.getAttribute("data-unpl"), 1); put("players", S.players); drawMine(); return; }
    if ((b = e.target.closest("[data-addpl]"))) { S.players.push({ name: b.getAttribute("data-addpl"), slug: b.getAttribute("data-slug") }); put("players", S.players); drawMine(); hap(); return; }
    var na = e.target.closest("[data-noauto]");
    if (na) { S.noauto = !S.noauto; put("noauto", S.noauto); na.setAttribute("aria-pressed", !S.noauto); document.documentElement.classList.toggle("ls-noauto", S.noauto);
      $$("#more .gw iframe").forEach(function (f) { f.src = frameUrl(f.parentNode); }); }
  });
  // adding a player: names from the Database's index (players who played in the last few seasons first)
  var plIdx = null;
  $("#mine").addEventListener("input", function (e) {
    if (!e.target.classList.contains("pl-q")) return;
    var q = e.target, sg = q.nextElementSibling, t = q.value.trim().toLowerCase();
    (plIdx ? Promise.resolve(plIdx) : fetch("db/index.json").then(function (r) { return r.json(); }).then(function (d) { plIdx = d; return d; })).then(function (d) {
      if (!t) { sg.innerHTML = ""; return; }
      var hits = (d.p || []).filter(function (x) { return x[6] && String(x[1]).toLowerCase().indexOf(t) >= 0; })
        .sort(function (a, b) { return (b[4] || 0) - (a[4] || 0); }).slice(0, 6);
      sg.innerHTML = hits.map(function (x) { return '<button type="button" class="pl-it" data-addpl="' + esc(x[1]) + '" data-slug="' + esc(x[2]) + '">' + esc(x[1]) + " <small>" + esc(x[3] + "-" + x[4]) + "</small></button>"; }).join("");
    }).catch(function () {});
  });
  function storyOf(gid) {
    var i = -1; stories.forEach(function (s, k) { if (s.id === gid) i = k; });
    if (i >= 0) { openStory(i); return; }
    var v = HL[gid]; if (!v) return;
    stories = [{ id: gid, v: v, g: null, a: (v.teams || [])[0], h: (v.teams || [])[1] }]; openStory(0);
  }

  // ------------------------------------------------------------ Account: the website's Account page, then the app's settings
  function ensureMe() {
    var box = $("#me-frame"); if (box.querySelector("iframe")) return;
    var f = document.createElement("iframe");
    f.setAttribute("data-fit", ""); f.setAttribute("data-tab", "me"); f.title = "Account";
    f.setAttribute("allow", "clipboard-write; web-share");
    f.src = ROOT.me; box.appendChild(f);
  }
  var WALL_SW = {
    logo: "radial-gradient(60% 40% at 50% 46%, #2a2a2e, #050505 75%)",
    parquet: "repeating-linear-gradient(90deg, #111 0 9px, #1c1c1c 9px 10px), #111",
    titanium: "repeating-linear-gradient(0deg, #2a2c30 0 1px, #34363b 1px 3px), #2a2c30",
    honeycomb: "radial-gradient(circle at 50% 50%, #1d1d20 40%, #0a0a0b 42%) 0 0 / 12px 12px, #0a0a0b",
    plain: "radial-gradient(70% 50% at 50% 40%, #18181a, #030303)"
  };
  function drawSettings() {
    var kinds = (window.BAWall && window.BAWall.kinds) || [["logo", "3D logo"], ["plain", "Plain"]];
    $("#set-wall").innerHTML = kinds.map(function (k) {
      return '<button type="button" data-wall="' + k[0] + '" class="' + (S.wall === k[0] ? "on" : "") + '"><span class="sw" style="background:' + WALL_SW[k[0]] + '">' +
        (k[0] === "logo" ? '<img src="assets/footer-icon.png" alt="" style="width:60%;margin:58% auto 0;display:block;filter:grayscale(1) brightness(.5) contrast(1.4)">' : "") + "</span>" + esc(k[1]) + "</button>";
    }).join("");
    $("#set-acc").innerHTML =
      '<button type="button" data-acc="0" title="Gold" aria-label="Gold" class="acc-gold' + (S.accent === 0 ? " on" : "") + '"></button>' +
      '<button type="button" data-acc="1" title="Holographic silver" aria-label="Holographic silver" class="acc-holo' + (S.accent === 1 ? " on" : "") + '"></button>' +
      '<button type="button" data-acc="wheel" title="Pick a colour" aria-label="Pick a colour" class="acc-wh' + (S.accent === "wheel" ? " on" : "") + '"><i style="background:' + esc(S.accHex) + '"></i></button>';
    $("#set-tilt").setAttribute("aria-pressed", S.tilt); $("#set-hap").setAttribute("aria-pressed", S.hap); $("#set-splash").setAttribute("aria-pressed", S.splash);
    $("#set-alerts").setAttribute("aria-pressed", S.alerts); $("#set-bubble").setAttribute("aria-pressed", S.bubble);
    var p = R ? alertPrefs() : { types: {} };
    $("#set-types").innerHTML = (R ? R.KINDS : []).map(function (k) {
      return '<div class="set-row al-t"><span>' + esc(k[1]) + "<small>" + esc(k[2]) + '</small></span><button class="toggle" type="button" data-kind="' + k[0] + '" aria-pressed="' + (p.types[k[0]] !== false) + '"><i></i></button></div>';
    }).join("");
  }
  $("#set-alerts").addEventListener("click", function () { S.alerts = !S.alerts; put("alerts", S.alerts); this.setAttribute("aria-pressed", S.alerts); hap(); });
  $("#set-bubble").addEventListener("click", function () { S.bubble = !S.bubble; put("bubble", S.bubble); this.setAttribute("aria-pressed", S.bubble); drawBubble(); hap(); });
  // (the same choices as the website's alerts: "ba-notify" on this phone)
  $("#set-types").addEventListener("click", function (e) {
    var b = e.target.closest("[data-kind]"); if (!b) return;
    var n = null; try { n = JSON.parse(localStorage.getItem("ba-notify") || "null"); } catch (er) {}
    n = n || { on: false, teams: [], players: [], types: {} }; n.types = n.types || {};
    var k = b.getAttribute("data-kind"), on = b.getAttribute("aria-pressed") !== "true";
    n.types[k] = on; try { localStorage.setItem("ba-notify", JSON.stringify(n)); } catch (er) {}
    b.setAttribute("aria-pressed", on); hap();
  });
  $("#set-wall").addEventListener("click", function (e) { var b = e.target.closest("[data-wall]"); if (!b) return; S.wall = b.getAttribute("data-wall"); put("wall", S.wall); if (wall) wall.set(S.wall); drawSettings(); hap(); });
  $("#set-acc").addEventListener("click", function (e) {
    var b = e.target.closest("[data-acc]"); if (!b) return;
    var k = b.getAttribute("data-acc"); hap();
    if (k === "wheel") { accPicker(); return; }
    S.accent = +k; put("accent", S.accent); applyAccent(); drawSettings();
  });
  // the colour wheel: drag round it (or type / paste a hex code); the brightness under it
  function hsv(h, s, v) {
    var f = function (n) { var k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)];
  }
  function toHex(c) { return "#" + c.map(function (v) { return ("0" + Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16)).slice(-2); }).join("").toUpperCase(); }
  function toHsv(hex) {
    var c = hexRgb(hex), mx = Math.max.apply(null, c), mn = Math.min.apply(null, c), d = mx - mn, h = 0;
    if (d) h = mx === c[0] ? ((c[1] - c[2]) / d) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
  }
  function accPicker() {
    var prev = { accent: S.accent, hex: S.accHex };
    var box = document.createElement("div"); box.className = "accpick"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Pick an accent colour");
    box.innerHTML = '<div class="ap-card glass"><div class="ap-wrap"><canvas class="ap-wheel" width="480" height="480"></canvas><i class="ap-dot"></i></div>' +
      '<input class="ap-light" type="range" min="20" max="100" aria-label="Brightness">' +
      '<div class="ap-row"><span class="ap-sw"></span><input class="ap-hex" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off" inputmode="text" aria-label="Hex code" placeholder="#RRGGBB">' +
      '<button class="btn ap-done" type="button">Done</button></div><button class="ap-x" type="button" aria-label="Cancel">Cancel</button></div>';
    document.body.appendChild(box);
    var cv = $(".ap-wheel", box), x = cv.getContext("2d"), dot = $(".ap-dot", box), li = $(".ap-light", box), hx = $(".ap-hex", box), sw = $(".ap-sw", box);
    var H = toHsv(S.accHex);
    function paint() {                                       // (the wheel at the brightness chosen)
      var W = cv.width, R = W / 2, im = x.createImageData(W, W), d = im.data;
      for (var y = 0; y < W; y++) for (var i = 0; i < W; i++) {
        var dx = i - R + 0.5, dy = y - R + 0.5, r = Math.sqrt(dx * dx + dy * dy) / R, o = (y * W + i) * 4;
        if (r > 1) continue;
        var c = hsv((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, r, H[2]);
        d[o] = c[0] * 255; d[o + 1] = c[1] * 255; d[o + 2] = c[2] * 255; d[o + 3] = r > 0.995 ? (1 - r) / 0.005 * 255 : 255;
      }
      x.putImageData(im, 0, 0);
    }
    function show(fromHex) {
      var hex = toHex(hsv(H[0], H[1], H[2])); if (fromHex) hex = fromHex;
      var a = H[0] * Math.PI / 180;
      dot.style.left = (50 + Math.cos(a) * H[1] * 50) + "%"; dot.style.top = (50 + Math.sin(a) * H[1] * 50) + "%"; dot.style.background = hex;
      sw.style.background = hex; if (document.activeElement !== hx) hx.value = hex; li.value = Math.round(H[2] * 100);
      S.accent = "wheel"; S.accHex = hex; applyAccent();
    }
    function pick(e) {
      var b = cv.getBoundingClientRect(), dx = e.clientX - b.left - b.width / 2, dy = e.clientY - b.top - b.height / 2;
      H[0] = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; H[1] = Math.min(1, Math.sqrt(dx * dx + dy * dy) / (b.width / 2));
      if (H[2] < 0.2) H[2] = 1; show();
    }
    var down = false;
    cv.addEventListener("pointerdown", function (e) { down = true; try { cv.setPointerCapture(e.pointerId); } catch (er) {} pick(e); e.preventDefault(); });
    cv.addEventListener("pointermove", function (e) { if (down) pick(e); });
    cv.addEventListener("pointerup", function () { down = false; hap(); });
    cv.addEventListener("pointercancel", function () { down = false; });
    li.addEventListener("input", function () { H[2] = li.value / 100; paint(); show(); });
    hx.addEventListener("input", function () {
      var v = hx.value.trim().replace(/^#?/, "#");
      if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + v.slice(1).split("").map(function (c) { return c + c; }).join("");
      if (!/^#[0-9a-f]{6}$/i.test(v)) return;
      H = toHsv(v); paint(); show(v.toUpperCase());
    });
    function close(keep) {
      if (!keep) { S.accent = prev.accent; S.accHex = prev.hex; applyAccent(); }
      else { put("accent", S.accent); put("accHex", S.accHex); }
      box.classList.remove("on"); setTimeout(function () { box.remove(); }, 260); drawSettings();
    }
    $(".ap-done", box).addEventListener("click", function () { hap(); close(true); });
    $(".ap-x", box).addEventListener("click", function () { close(false); });
    box.addEventListener("click", function (e) { if (e.target === box) close(true); });
    paint(); show(S.accHex.toUpperCase());
    requestAnimationFrame(function () { box.classList.add("on"); });
  }
  $("#set-tilt").addEventListener("click", function () { S.tilt = !S.tilt; put("tilt", S.tilt); this.setAttribute("aria-pressed", S.tilt); if (S.tilt && needsAsk()) askMotion(); hap(); });
  $("#set-hap").addEventListener("click", function () { S.hap = !S.hap; put("hap", S.hap); this.setAttribute("aria-pressed", S.hap); hap(); });
  $("#set-splash").addEventListener("click", function () { S.splash = !S.splash; put("splash", S.splash); this.setAttribute("aria-pressed", S.splash); hap(); });

  // ------------------------------------------------------------ alerts in the app (the rules are the website's: assets/alert-rules.js)
  // While the app is open it follows the night's games itself, once a minute, and drops each alert in from the top as a
  // glass banner: tip-off soon, quarter and halftime score cards, scoring runs, close games, clutch finishes, upsets,
  // big nights, triple-doubles, finals, highlights (one tap plays them), injuries and trades. Which ones: the same
  // choices as the website's alerts (kept on this phone as "ba-notify"), for your teams (the alert settings' teams, else
  // the Personal Dashboard's). With no teams picked, only the night's biggest moments. The bell keeps the last 40.
  var R = window.BAAlerts, AL = { seen: get("alertsSeen", {}), inbox: get("inbox", []), q: [], showing: false };
  function alertPrefs() {
    var n = null; try { n = JSON.parse(localStorage.getItem("ba-notify") || "null"); } catch (e) {}
    var types = {}; (R ? R.KINDS : []).forEach(function (k) { types[k[0]] = !(n && n.types && n.types[k[0]] === false); });
    return { types: types, teams: (n && n.teams && n.teams.length ? n.teams : S.teams).slice(), players: (n && n.players) || [] };
  }
  var BIG = { final: 1, close: 1, clutch: 1, upset: 1, big: 1, stat: 1, highlights: 1 };
  function alertsTick() {
    if (!R || !S.alerts || document.hidden) return;
    var p = alertPrefs(), day = R.gameDay(), seen = AL.seen;
    if (seen._day !== day) seen = AL.seen = { _day: day, inj: seen.inj, injx: seen.injx, tx: seen.tx, hl: seen.hl, nt: seen.nt };
    var jobs = [B.getJSON("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=" + day).then(function (sb) { return R.detect(sb, seen); }).catch(function () { return []; })];
    if (Date.now() - (seen.nt || 0) > 10 * 60e3) {
      seen.nt = Date.now();
      jobs.push(B.getJSON("data/news.json").then(function (n) { return R.detectNews(n, seen); }).catch(function () { return []; }));
      jobs.push(B.getJSON("data/highlights-recent.json").then(function (h) { return R.detectHighlights(h, seen); }).catch(function () { return []; }));
    }
    Promise.all(jobs).then(function (lists) {
      var all = [].concat.apply([], lists).filter(function (m) { return R.allowed(m, p) && (p.teams.length || p.players.length || BIG[m.kind]); });
      put("alertsSeen", AL.seen);
      all.slice(0, 6).forEach(function (m) { var pic = R.pictureFor(m, p); m.img = pic.img; m.imgs = pic.imgs; m.at = Date.now(); AL.inbox.unshift(m); AL.q.push(m); });
      if (all.length) { AL.inbox = AL.inbox.slice(0, 40); put("inbox", AL.inbox); $("#bell .dot").hidden = false; }
      nextBanner();
    });
  }
  function pictureHtml(m) {
    var srcs = (m.imgs && m.imgs.filter(Boolean).length ? m.imgs : [m.img]).filter(Boolean);
    return '<span class="al-pic' + (m.round ? " round" : "") + '"' + (m.round ? ' style="--ring:' + esc(m.ring || "#D4AF37") + '"' : "") + ">" + srcs.map(function (u) { return '<img alt="" src="' + esc(u) + '">'; }).join("") + "</span>";
  }
  function cardHtml(c) {
    return '<span class="al-card" style="--ca:' + esc(c.a.c) + ";--ch:" + esc(c.h.c) + '"><img alt="" src="' + esc(c.a.l || "") + '"><b>' + esc(c.a.s) + '</b><i>' + esc(c.st) + "</i><b>" + esc(c.h.s) + '</b><img alt="" src="' + esc(c.h.l || "") + '"></span>';
  }
  function nextBanner() {
    if (AL.showing || !AL.q.length) return;
    var m = AL.q.shift(); AL.showing = true;
    var el = document.createElement("div"); el.className = "al-ban glass"; el.setAttribute("role", "status");
    el.innerHTML = pictureHtml(m) + '<span class="al-tx"><b>' + esc(m.title) + "</b><small>" + esc(m.body || "") + "</small>" + (m.card ? cardHtml(m.card) : "") + "</span>";
    document.body.appendChild(el); hap();
    requestAnimationFrame(function () { el.classList.add("on"); });
    var gone = false, done = function () { if (gone) return; gone = true; el.classList.remove("on"); setTimeout(function () { el.remove(); AL.showing = false; nextBanner(); }, 350); };
    var t = setTimeout(done, m.card ? 7000 : 5200);
    // (it follows your finger: up and away to dismiss it, let go short of that and it settles back)
    var y0 = null, dy = 0, t0 = 0, moved = false;
    el.addEventListener("pointerdown", function (e) {
      y0 = e.clientY; dy = 0; t0 = Date.now(); moved = false; clearTimeout(t); el.style.transition = "none";
      try { el.setPointerCapture(e.pointerId); } catch (er) {}
    });
    el.addEventListener("pointermove", function (e) {
      if (y0 == null) return;
      dy = e.clientY - y0; if (Math.abs(dy) > 6) moved = true;
      el.style.transform = "translateY(" + (dy < 0 ? dy : dy * 0.22) + "px)";
    });
    function release() {
      if (y0 == null) return; y0 = null; el.style.transition = "";
      var flick = dy < -24 && -dy / Math.max(1, Date.now() - t0) > 0.35;      // (a quick flick up is enough)
      el.style.transform = "";
      if (dy < -38 || flick) done(); else t = setTimeout(done, 3500);
    }
    el.addEventListener("pointerup", release); el.addEventListener("pointercancel", release);
    el.addEventListener("click", function () { if (moved) { moved = false; return; } clearTimeout(t); done(); openAlert(m.url, m.kind); });
  }
  // an alert tapped (a banner, the bell, or a notification on the phone): the game's windows, or its highlights
  function openAlert(url, kind) {
    url = String(url || "");
    var gm = /[?&]game=(\d+)/.exec(url), dm = /[?&]day=(\d{4}-\d{2}-\d{2})/.exec(url);
    $("#news").hidden = true;
    if (gm && (kind === "highlights" || /Highlights/.test(kind || ""))) { setHome("home"); storyOf(gm[1]); return; }
    if (gm) { setHome("home"); if (L) L.show(gm[1], dm && dm[1]); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 300); return; }
    if (/todays-play|games\.html/.test(url)) { BAApp.route("games", "/" + url.replace(/^\//, "")); return; }
    setHome("home");
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function (e) {
    var d = e.data || {}; if (d.type === "ba-alert-open") openAlert(new URL(d.url, location.origin).pathname.replace(/^\//, "") + new URL(d.url, location.origin).search, /hl-|highlights/i.test(d.url) ? "highlights" : "");
  });
  setTimeout(alertsTick, 6000);
  setInterval(alertsTick, 60e3);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) setTimeout(alertsTick, 1500); });

  // ---- the live score bubble: your team's game, live, just under the top bar on every screen (tap: the game)
  var bubbleOff = get("bubbleOff", {});
  function drawBubble() {
    var el = $("#lact"); if (!el) return;
    var W = window.BAWidgets, mine = function (g) { return S.teams.indexOf(W ? W.ab(g.home.tri) : g.home.tri) >= 0 || S.teams.indexOf(W ? W.ab(g.away.tri) : g.away.tri) >= 0; };
    var g = S.bubble && L ? L.games().filter(function (x) { return x.live && mine(x) && !bubbleOff[x.id]; })[0] : null;
    el.hidden = !g;
    if (!g) return;
    var k = [g.id, g.away.score, g.home.score, g.tick || g.status].join("|");
    if (el._k === k) return;
    var bump = el._k && el._k.split("|")[0] === g.id && el._k !== k;
    el._k = k; el.setAttribute("data-game", g.id);
    el.innerHTML = '<img alt="" src="' + esc(g.away.logo) + '"><b>' + esc(g.away.score) + '</b><span class="lv"><i></i>' + esc(g.tick || g.status) + '</span><b>' + esc(g.home.score) + '</b><img alt="" src="' + esc(g.home.logo) + '"><button type="button" class="lx" aria-label="Hide">&times;</button>';
    if (bump) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
  }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("#lact"); if (!el) return;
    var id = el.getAttribute("data-game");
    if (e.target.closest(".lx")) { bubbleOff[id] = 1; put("bubbleOff", bubbleOff); el.hidden = true; return; }
    hap(); openAlert("index.html?game=" + id);
  });

  // ------------------------------------------------------------ the bell: notifications and articles
  $("#bell").addEventListener("click", function () {
    var sh = $("#news"), body = sh.querySelector(".sheet-body"); sh.hidden = false; hap();
    body.innerHTML = '<p class="note center">Loading&hellip;</p>';
    $("#bell .dot").hidden = true;
    var inbox = AL.inbox.length ? '<h2 class="h">Alerts</h2>' + AL.inbox.map(function (m, i) {
      return '<button type="button" class="news al-row" data-al="' + i + '">' + pictureHtml(m) + "<div><b>" + esc(m.title) + "</b> <small>" + esc(agoT(m.at)) + "</small><p>" + esc(m.body || "") + "</p>" + (m.card ? cardHtml(m.card) : "") + "</div></button>";
    }).join("") : "";
    B.getJSON("data/news.json").then(function (d) {
      var items = (d.transactions || []).map(function (x) { return '<div class="news"><img alt="" src="' + esc(B.logo(x.team)) + '"><div><b>' + esc(x.name) + "</b> <small>" + esc((x.date || "").slice(0, 10)) + "</small><p>" + esc(x.desc) + "</p></div></div>"; });
      body.innerHTML = inbox + '<h2 class="h">Latest NBA moves</h2>' + (items.join("") || '<p class="note center">Nothing new.</p>');
    }).catch(function () { body.innerHTML = inbox + '<p class="note center">Couldn&rsquo;t load the news.</p>'; });
  });
  function agoT(t) { var m = Math.round((Date.now() - (t || 0)) / 60000); return m < 1 ? "now" : m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d"; }
  $("#news").addEventListener("click", function (e) { var r = e.target.closest("[data-al]"); if (!r) return; var m = AL.inbox[+r.getAttribute("data-al")]; if (m) openAlert(m.url, m.kind); });

  // ------------------------------------------------------------ start
  loadHL();
  setInterval(function () { if (!document.hidden) loadHL(); }, 5 * 60e3);
  motionPrompt();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("app/sw.js").catch(function () {});
})();
