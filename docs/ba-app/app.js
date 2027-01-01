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
  var ACCENTS = [["Gold", "#F5D370", "#B8860B"], ["Holographic silver", "#C7CDD4", "#7C838C"]];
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

  (function () { var b = null; try { b = sessionStorage.getItem("baapp:back"); sessionStorage.removeItem("baapp:back"); } catch (e) {} if (b === "games") setTimeout(function () { try { go("games"); } catch (e) {} }, 0); })();
  // (the opening is its own small script, in app/index.html right under its picture: it starts before the rest of the app)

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
    if (document.documentElement.classList.contains("br-open")) { requestAnimationFrame(loop); return; }   // (the radio covers it all: nothing to move)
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
    if (needsAsk()) { if (get("motionOK", false) || window.Capacitor) askMotion(); return; }
    if (listening) { removeEventListener("deviceorientation", onOrient); listening = false; }
    listen();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { T.b0 = null; revive(true); } });
  addEventListener("pageshow", function () { revive(true); });
  addEventListener("click", function () { revive(false); }, true);
  addEventListener("touchend", function () { revive(false); }, true);
  function motionPrompt() {                                // iPhones ask before an app may read the tilt: one tap, once
    if (!S.tilt || !needsAsk()) return;
    listen();                                              // (already allowed: the tilt simply comes in -- nothing to ask)
    setTimeout(function () {
      if (T.last) { put("motionOK", true); return; }
      // allowed before, or asked before: no box again -- the first touch quietly asks the phone, which only shows its
      // own question if it has forgotten the answer
      if (get("motionOK", false) || get("motionAsked", false) || window.Capacitor) {
        var once = function () { askMotion(); removeEventListener("touchend", once, true); };
        addEventListener("touchend", once, true); return;
      }
      put("motionAsked", true);
      showMotionBox();
    }, 1200);
  }
  function showMotionBox() {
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
    $$(".tabs button").forEach(function (b, i) { var on = b.getAttribute("data-go") === tab; b.classList.toggle("on", on); if (on) b.parentNode.style.setProperty("--at", i); });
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
    // (Blacktop -- a full 3D game -- gets the whole phone to itself: it opens as its own page, not inside the app's
    // window, which on a phone left it short of memory and touch; its "Back to the app" button comes back to Games)
    if (/^\/games\/blacktop\//.test(url)) { try { sessionStorage.setItem("baapp:back", "games"); } catch (e) {} location.href = url.replace(/[?#].*$/, "") + "?app=1"; return; }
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
    openAlert: openAlert, prefs: alertPrefs, teams: function () { return alertPrefs().teams; }, pageChanged: pageChanged, external: external, open: openFull, igIcon: igIcon, toast: toast,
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
  var PERSON = '<svg class="ph" viewBox="0 0 256 256" aria-hidden="true"><g class="off"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24ZM74.08,197.5a64,64,0,0,1,107.84,0,87.83,87.83,0,0,1-107.84,0ZM96,120a32,32,0,1,1,32,32A32,32,0,0,1,96,120Zm97.76,66.41a79.66,79.66,0,0,0-36.06-28.75,48,48,0,1,0-59.4,0,79.66,79.66,0,0,0-36.06,28.75,88,88,0,1,1,131.52,0Z"/></g><g class="full"><path d="M172,120a44,44,0,1,1-44-44A44.05,44.05,0,0,1,172,120Zm60,8A104,104,0,1,1,128,24,104.11,104.11,0,0,1,232,128Zm-16,0a88.09,88.09,0,0,0-91.47-87.93C77.43,41.89,39.87,81.12,40,128.25a87.65,87.65,0,0,0,22.24,58.16A79.71,79.71,0,0,1,84,165.1a4,4,0,0,1,4.83.32,59.83,59.83,0,0,0,78.28,0,4,4,0,0,1,4.83-.32,79.71,79.71,0,0,1,21.79,21.31A87.62,87.62,0,0,0,216,128Z"/></g></svg>';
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

  // ---- stories: every single highlight the NBA and its teams post, under its game (data/shorts.json, looked for every
  //      10 minutes by scripts/fetch_shorts.py). First TOP PLAYS, then each game (the away logo top left, the home logo
  //      bottom right), then the games still to come.
  var CL = [], stories = [], storyKey = "";
  function loadHL() {
    // (the site's server finds new ones every few minutes; the file published with the site is the spare)
    return fetch("/shorts").then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(function () { return fetch("data/shorts.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : {}; }); })
      .then(function (d) { CL = (d && d.items) || []; drawStories(); setTimeout(warmUp, 2500); setTimeout(loadPlays, 900); }).catch(function () {});
  }
  // ---- a dozen highlights a game: once a game's full highlight video has been read (assets/reel-scan.js: when every basket
  //      goes in), its best plays are stories too, each one played from its own ten seconds of that video
  var PLAYS = {}, KINDS = { "3": "3-POINTER", dunk: "DUNK", oop: "ALLEY-OOP", lay: "LAYUP", "2": "BUCKET", blk: "BLOCK", stl: "STEAL" }, askedPlays = 0, playsT = 0;
  function loadPlays() {
    if (Date.now() - askedPlays < 6e5) return; askedPlays = Date.now();
    var j = function (u, d) { return fetch(u).then(function (r) { return r.ok ? r.json() : d; }).catch(function () { return d; }); };
    Promise.all([j("/highlights", {}), j("/data/highlights.json", {}), j("/data/reel/ready.json", []), j("/hlidx/list", {})]).then(function (r) {
      var G = Object.assign({}, r[0].games, r[1].games), kept = {}, L; (r[2] || []).forEach(function (v) { kept[v] = "/data/reel/" + encodeURIComponent(v) + ".json"; });
      Object.keys(r[3] || {}).forEach(function (v) { var x = r[3][v]; if (!kept[v] && x && (x.n || 0) >= 20 && Date.parse(x.at || 0) > Date.parse("2027-01-01T04:20Z")) kept[v] = "/hlidx/" + encodeURIComponent(v); });
      L = Object.keys(G).filter(function (id) { return G[id] && kept[G[id].id] && !PLAYS[id]; }).sort(function (a, b) { return G[a].day < G[b].day ? 1 : G[a].day > G[b].day ? -1 : b - a; }).slice(0, 14);
      return L.reduce(function (pr, id) { return pr.then(function () { return j(kept[G[id].id], null).then(function (ix) { var c = ix && bestOf(ix, id, G[id]); if (c && c.length) { PLAYS[id] = c; clearTimeout(playsT); playsT = setTimeout(function () { if (gAt < 0) drawStories(); }, 350); } }); }); }, Promise.resolve());
    }).catch(function () {});
  }
  function bestOf(ix, id, G) {
    var side = null, W = { oop: 9, dunk: 8, "3": 6, blk: 5.5, lay: 4, stl: 3, "2": 4 }, t = (G.teams || []).map(function (x) { return { NY: "NYK", SA: "SAS", GS: "GSW", NO: "NOP", WSH: "WAS", UTAH: "UTA" }[x] || x; }), d = String(G.day || ""), at = d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) + "T23:59Z" : "", seenP = {};
    (ix.plays || []).forEach(function (p) { var m = /^side:([LR])$/.exec(p.x || ""); if (m) side = m[1]; });
    var L = (ix.plays || []).filter(function (p) { return p.p && p.p[0] && W[p.k] && Math.abs(p.e - p.s - 10) < 0.06; }).map(function (p) {
      var ft = +(/(\d+)-foot/.exec(p.x || "") || [])[1] || 0, late = (p.per || 1) >= 4 ? (/^(\d+):/.test(p.clk) && +p.clk.split(":")[0] >= 4 ? 1 : 3) : 0, blk = p.k === "blk" ? p.p.filter(function (q) { return (p.x || "").indexOf(q[1]) === 0 || / blocks/.test(p.x || "") && (p.x || "").indexOf(q[1] + " blocks") >= 0; })[0] : null, home = p.tm && p.tm === (G.teams || [])[1];
      var L1 = side && p.per ? (home === (side === "L")) !== (p.per > 2) : null;          // (true: this team shoots at the left basket)
      return { id: ix.vid + "@" + p.s, v: ix.vid, seg: 1, s: Math.max(0, p.s - 0.2), e: p.e - 1.2, k: KINDS[p.k], w: (blk || p.p[0])[1], pid: (blk || p.p[0])[0], q: (p.per > 4 ? "OT" : "Q" + p.per) + " \u00b7 " + p.clk, tm: p.tm, at: at, g: id, t: t, to: L1 == null ? 0 : L1 ? -1 : 1, sc: W[p.k] + late + (ft > 27 ? 2.5 : 0) };
    }).sort(function (a, b) { return b.sc - a.sc; }), out = [];
    L.forEach(function (x) { if (out.length >= 26) return; seenP[x.w] = (seenP[x.w] || 0) + 1; if (seenP[x.w] > 7 && L.length > 20) return; if (out.some(function (o) { return Math.abs(o.s - x.s) < 6; })) return; out.push(x); });
    return out;
  }
  function cover(a, h, logoA, logoH) {
    var ca = (B.colors && B.colors[a]) || "#333", ch = (B.colors && B.colors[h]) || "#333";
    return '<span class="ring"><span class="in"><span class="half ha" style="--ca:' + esc(ca) + '"><img alt="" src="' + esc(logoA || B.logo(a)) + '"></span>' +
      '<span class="half hh" style="--ch:' + esc(ch) + '"><img alt="" src="' + esc(logoH || B.logo(h)) + '"></span>';
  }
  function makeStories() {
    var day = {}, games = L ? L.games() : [], by = {}, list = [], top;
    games.forEach(function (g) { day[g.id] = g; });
    CL.forEach(function (c) { if (c.g) (by[c.g] = by[c.g] || []).push(c); });
    Object.keys(PLAYS).forEach(function (id) { if (!by[id]) by[id] = []; });
    Object.keys(by).forEach(function (id) {
      var c = by[id].slice().sort(function (x, y) { return x.at < y.at ? -1 : 1; }), more = PLAYS[id];         // (in the order they happened)
      // (the clips the NBA and the teams posted by themselves, then the game's best plays, in its order: a dozen or more in all)
      if (more && c.length < 28) c = c.concat(more.slice(0, Math.max(4, 28 - c.length)).sort(function (x, y) { return x.s - y.s; }));
      list.push({ id: id, g: day[id], a: c[0].t[0], h: c[0].t[1], c: c, when: c[c.length - 1].at });
    });
    list.sort(function (x, y) { return y.when < x.when ? -1 : 1; });
    top = CL.filter(function (c) { return c.tm === "NBA"; }).slice(0, 15);
    if (top.length < 5) top = CL.slice(0, 12);
    return (top.length ? [{ id: "top", top: 1, c: top, when: top[0].at }] : []).concat(list.slice(0, 24));
  }
  function seenAll(s, seen) { return s.c.every(function (c) { return seen[c.id]; }); }
  function drawStories() {
    var seen = get("seenC", {}), games = L ? L.games() : [];
    stories = makeStories();
    var has = {}; stories.forEach(function (s) { has[s.id] = 1; });
    var later = games.filter(function (g) { return !has[g.id] && !g.final; });
    var key = stories.map(function (s) { return s.id + ":" + s.c.length + (seenAll(s, seen) ? "s" : ""); }).join() + "|" + later.map(function (g) { return g.id + (g.live ? "L" : ""); }).join();
    if (key === storyKey) return;
    storyKey = key;
    var html = stories.map(function (s, i) {
      var cls = "sty" + (seenAll(s, seen) ? " seen" : "");
      if (s.top) return '<button class="' + cls + ' tops" type="button" data-story="' + i + '"><span class="ring"><span class="in"><img class="tp" alt="" src="https://i.ytimg.com/vi/' + esc(s.c[0].id) + '/oar2.jpg" loading="lazy"></span></span><b>Top plays</b></button>';
      return '<button class="' + cls + '" type="button" data-story="' + i + '">' + cover(s.a, s.h, s.g && s.g.away.logo, s.g && s.g.home.logo) + "</span></span><b>" + esc(s.a + " @ " + s.h) + "</b></button>";
    }).concat(later.map(function (g) {
      return '<button class="sty later" type="button" data-jump-g="' + g.id + '">' + cover(g.away.tri, g.home.tri, g.away.logo, g.home.logo) + "</span></span><b>" + esc(g.live ? "Live" : timeOf(g)) + "</b></button>";
    })).join("");
    $("#stories").innerHTML = html; $("#stories").hidden = !html;
  }
  $("#stories").addEventListener("click", function (e) {
    var s = e.target.closest("[data-story]"); if (s) { startStories(+s.getAttribute("data-story")); return; }
    var j = e.target.closest("[data-jump-g]"); if (j && L) { L.select(j.getAttribute("data-jump-g")); var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }
  });
  // ---- the stories, as on Instagram. Tap the right side: the next highlight (after the last, the next game). The left
  //      side: the one before. Swipe sideways: the next / last game. Hold: pause. Swipe down: close.
  //      Two players are made once, while the app has nothing else to do, and stay for good (making one is what takes a phone
  //      a second or two): the highlight you're watching and the next one. YouTube puts
  //      its title and buttons over a video for its first four seconds, so the one you can't see is already rolling, in
  //      slow motion: when you tap, that's long over and the highlight has hardly begun. A tap only changes which player you
  //      see. (Paused, or jumped to, a video gets its title again: so neither is ever done to one that's about to be seen.)
  var SL = [], gAt = -1, iAt = 0, held = false, storyRaf = 0, SLOT = [], CLEAR = 4200, SLOW = 0.25, MAXP = (navigator.deviceMemory || 8) >= 6 ? 5 : (navigator.deviceMemory || 8) >= 4 ? 4 : 3, froze = null;
  var IOS_WEB = /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var soundOn = !IOS_WEB;
  function ytCmd(P, func, args) { try { P.f.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: args || [] }), "*"); } catch (e) {} }
  function keyOf(g, c) { return g + ":" + c; }
  function clip(g, c) { return SL[g] && SL[g].c[c]; }
  function slotOf(g, c) { var k = keyOf(g, c); for (var i = 0; i < SLOT.length; i++) if (SLOT[i].key === k) return SLOT[i]; return null; }
  // YouTube puts a pause button over a video for its first seconds, every time it starts, jumps or goes on after a pause. So a
  // video is only ever shown once that's gone (until then: its player's picture).
  function clean(P) { return !!P && P.state === 1 && !P.sk && P.on1 > 0 && performance.now() - P.on1 > CLEAR; }
  function nowP() { return gAt >= 0 ? slotOf(gAt, iAt) : null; }
  function isCur(P) { return !!P && gAt >= 0 && P.key === keyOf(gAt, iAt); }
  function onScreen() { for (var i = 0; i < SLOT.length; i++) if (SLOT[i].f.classList.contains("on")) return SLOT[i]; return null; }
  function tNow(P) { return P.t + (P.state === 1 ? (performance.now() - P.at) / 1000 * P.rate : 0); }      // (seconds into the highlight)
  function vidOf(it) { return it.v || it.id; }
  function nextOf(g, c) { return clip(g, c + 1) ? [g, c + 1] : clip(g + 1, 0) ? [g + 1, 0] : null; }
  function prevOf(g, c) { return c > 0 ? [g, c - 1] : g > 0 ? [g - 1, SL[g - 1].c.length - 1] : null; }
  function rate(P, r) { if (P.want === r) return; P.t = tNow(P); P.at = performance.now(); P.want = r; ytCmd(P, "setPlaybackRate", [r]); }
  function newPlayer(id) {
    var P = { f: document.createElement("iframe"), key: "", state: -1, t: 0, at: 0, rate: 1, want: 1, dur: 0, on1: 0, ready: false };
    P.f.title = "Highlight"; P.f.className = "st-f"; P.f.setAttribute("allow", "autoplay; encrypted-media"); P.f.referrerPolicy = "strict-origin-when-cross-origin";
    P.f.addEventListener("load", function () {
      var n = 0; (function hello() { if (SLOT.indexOf(P) < 0 || P.ready || ++n > 60) return;
        try { P.f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "st" + SLOT.indexOf(P), channel: "widget" }), "*"); } catch (e) {}
        setTimeout(hello, 150); })();
    });
    SLOT.push(P); P.src = id;
    P.f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1&origin=" + encodeURIComponent(location.origin);
    $("#story .story-v").insertBefore(P.f, $("#story .st-veil"));
    return P;
  }
  // puts a highlight in a player: rolling from its start, unheard
  // (tw: a second copy of the highlight you're watching, this many seconds into it: see twin)
  function aim(P, g, c, tw) {
    var it = clip(g, c);
    P.from = tw == null ? null : Math.max(0, tw); P.sk = false; P.key = keyOf(g, c) + (tw == null ? "" : "~"); P.it = it; P.state = -1; P.t = 0; P.at = performance.now(); P.on1 = 0; P.dur = it.seg ? it.e - it.s : it.d || 0; P.rate = 1; P.want = 0; P.born = performance.now(); P.vid = vidOf(it); P.base = it.seg ? it.s : 0; P.in = !it.seg; P.raw = -1; fit(P);
    if (P.ready) start(P);                                   // (one still being made starts it as soon as it answers)
    return P;
  }
  // (already on that game's video: only moved along in it, which takes a fraction of the time of loading it again)
  function start(P) {
    var t = P.from != null ? P.base + P.from : Math.max(0, P.base - (P.base ? 0.8 : 0)); ytCmd(P, "mute");
    if (P.has === P.vid && P.base) { ytCmd(P, "seekTo", [t, true]); ytCmd(P, "playVideo"); } else ytCmd(P, "loadVideoById", [P.vid, t, "large"]);
    P.has = P.vid;
  }
  // a play of the full highlight video is wide: it fills the frame, and looks toward the basket it goes to
  function fit(P, go) {
    var it = P.it, f = P.f; if (!it || !it.seg) { f.style.cssText = ""; return; }
    // (laid out at 854 x 480 and enlarged: YouTube sends the picture that fits its player, and a phone plays four small ones smoothly, not one huge one)
    var v = $("#story .story-v"), w = v.clientWidth || innerWidth, h = v.clientHeight || w * 16 / 9, ih = h * 1.2, k = ih / 480, iw = 854 * k;
    f.style.cssText = "top:0;left:0;max-width:none;width:854px;height:480px;transform-origin:0 0;transition:" + (go ? "transform 2.2s cubic-bezier(.45,0,.3,1) 1.2s" : "none") + ";transform:translate3d(" + Math.round(w / 2 - (0.5 + (go ? it.to * 0.13 : 0)) * iw) + "px," + Math.round((h - ih) / 2) + "px,0) scale(" + k.toFixed(4) + ")";
  }
  function rest(P) { P.key = ""; P.want = 0; P.f.classList.remove("on"); ytCmd(P, "mute"); ytCmd(P, "pauseVideo"); }      // (kept, doing nothing)
  function put3(g, c, keep) {
    var P = slotOf(g, c); if (P) return P;
    var v = vidOf(clip(g, c)), free = SLOT.filter(function (q) { return !isCur(q) && !q.f.classList.contains("on") && !(keep && keep[q.key]); });
    free = free.filter(function (q) { return q.has === v; })[0] || free.filter(function (q) { return !q.key; })[0] || free[0];
    if (!free && SLOT.length < MAXP) free = newPlayer(v);
    return free ? aim(free, g, c) : null;
  }
  // (YouTube's player is fetched once while nothing else is going on, so the first story opens at once instead of after
  //  two seconds; not on a slow or metered connection)
  var warmed = false;
  function warmUp() {
    var c = navigator.connection || {}; if (warmed || !CL.length || c.saveData || /2g|3g/.test(c.effectiveType || "")) return; warmed = true;
    ["https://www.youtube-nocookie.com", "https://i.ytimg.com", "https://www.google.com"].forEach(function (u) { var l = document.createElement("link"); l.rel = "preconnect"; l.href = u; document.head.appendChild(l); });
    var idle = window.requestIdleCallback || function (f) { setTimeout(f, 1500); };
    setTimeout(roll, 3200); [0, 2200, 6400, 9000, 12000].slice(0, MAXP).forEach(function (ms, i) { setTimeout(function () { idle(function () { if (SLOT.length === i && gAt < 0 && CL[i]) newPlayer(CL[i].id); }, { timeout: 5000 }); }, ms); });
  }
  // (the first two stories are rolling, unseen, for the first minute the app is open: tapped, they start at once)
  var rolling = 1;
  function roll() {
    var n = 0, iv = setInterval(function () {
      if (!rolling || ++n > 75 || gAt >= 0) { clearInterval(iv); if (gAt < 0 && rolling) { restAll(); SL = []; } rolling = 0; return; }
      if (document.hidden || SLOT.length < 2 || !stories || !stories.length) return; SL = stories.slice(); var k = {}, now = performance.now(), W = [0, 1].filter(function (g) { return SL[g]; }).map(function (g) { return [g, firstOf(g)]; });
      W.forEach(function (x) { k[keyOf(x[0], x[1])] = 1; }); W.forEach(function (x) { var q = slotOf(x[0], x[1]); if (q && q.it.id !== clip(x[0], x[1]).id) { rest(q); q = null; } if (!q) put3(x[0], x[1], k); });
      SLOT.forEach(function (q) { if (!q.key) return; if (!k[q.key]) return rest(q); if (q.state === 1 && q.on1 && now - q.on1 > CLEAR && tNow(q) > 2.4) again(q); });
    }, 1000);
  }
  function restAll() { SLOT.forEach(rest); }
  addEventListener("message", function (e) {
    if (!SLOT.length || !/youtube/.test(e.origin)) return;
    var P = null; for (var k = 0; k < SLOT.length; k++) if (SLOT[k].f.contentWindow === e.source) { P = SLOT[k]; break; }
    if (!P) return;
    var d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; }
    if (!d) return;
    if (d.event === "onError") { if (P.it && P.key) { P.it.bad = 1; if (isCur(P)) step(1); else P.key = ""; } return; }        // (it was taken down: on to the next)
    var inf = d.info || {}, now = performance.now();
    if (d.event === "onStateChange" && typeof d.info === "number") inf = { playerState: d.info };
    if (!P.ready) { P.ready = true; ytCmd(P, "mute"); if (P.key) start(P); }
    if (!P.key) { if (inf.playerState === 1) ytCmd(P, "pauseVideo"); return; }                                       // (nobody's watching)
    if (inf.videoData && inf.videoData.video_id && inf.videoData.video_id !== P.vid) return;                         // (still speaking of the video before)
    if (typeof inf.playbackRate === "number") P.rate = inf.playbackRate;
    var seg = P.it && P.it.seg; if (!seg && typeof inf.duration === "number" && inf.duration > 0) P.dur = inf.duration;
    if (typeof inf.playerState === "number") P.raw = inf.playerState;
    // (a player that stays on the same video first tells where it was: not listened to until it's at this play)
    if (!P.in) { if (typeof inf.currentTime !== "number" || inf.currentTime < P.base - 4 || inf.currentTime > P.base + P.dur) return; P.in = true; inf = { currentTime: inf.currentTime, playerState: P.raw === 3 ? 1 : P.raw }; }
    if (typeof inf.currentTime === "number") { P.t = inf.currentTime - P.base; P.at = now; }
    if (typeof inf.playerState !== "number") return;
    P.state = inf.playerState;
    if (P.state === 1 && P.sk) { P.sk = false; P.on1 = now; }
    if (P.state === 1 && !P.on1) { P.on1 = now; rate(P, P.from != null && !froze ? 1 : SLOW); }
    if (P.state === 0) { if (isCur(P)) step(1); else if (P.from == null) again(P); }
    if ((P.state === 2 || P.state === 5) && !(froze && froze.P === P) && now - (P.nudge || 0) > 600) { P.nudge = now; ytCmd(P, "playVideo"); }
  });
  // a waiting highlight that has rolled too far goes back to its start (and its four seconds with it)
  function again(P, to) { P.t = to || 0; P.at = P.on1 = P.jump = performance.now(); P.sk = true; var Q = P; setTimeout(function () { if (Q.sk && Q.state === 1) { Q.sk = false; } }, 900); ytCmd(P, "seekTo", [Math.max(0, P.base + (to != null ? to : P.base ? -0.8 : 0)), true]); ytCmd(P, "playVideo"); }
  function reveal(P) {
    if (!isCur(P) || P.f.classList.contains("on") || !clean(P)) return;
    rate(P, 1); if (soundOn) ytCmd(P, "unMute");
    SLOT.forEach(function (q) { if (q !== P && q.f.classList.contains("on")) { q.f.classList.remove("on"); ytCmd(q, "mute"); q.want = 0; rate(q, SLOW); again(q); } });
    fit(P, true); P.f.classList.add("on"); var v = $("#story .story-v"); v.classList.add("live"); v.classList.remove("wait");
    around();
  }
  // ---- hold: the picture stands still (a pause is clean). Going on again would bring YouTube's button back, so a second copy of
  //      the same highlight runs half a second behind, unseen: let go, and that one is what you see, going on from there.
  function twin(force) {
    var P = nowP(); if (!P || !P.f.classList.contains("on")) return null; var q = slotOf2(P.key + "~"); if (q) return q;
    var nx = nextOf(gAt, iAt), sw = clip(gAt + 1, 0) ? [gAt + 1, firstOf(gAt + 1)] : null, n2 = nx && nextOf(nx[0], nx[1]), keep = {}; [nx, sw, force ? null : n2].forEach(function (x) { if (x) keep[keyOf(x[0], x[1])] = 1; });
    q = SLOT.filter(function (x) { return x !== P && !x.f.classList.contains("on") && !keep[x.key]; })[0]; if (!q && SLOT.length < MAXP) q = newPlayer(P.vid); if (!q && force) q = SLOT.filter(function (x) { return x !== P && !x.f.classList.contains("on"); })[0];
    return q ? aim(q, gAt, iAt, tNow(P) - (force ? 0.9 : 0.6)) : null;
  }
  function slotOf2(k) { return SLOT.filter(function (q) { return q.key === k; })[0] || null; }
  function freeze() { var P = nowP(); if (!P || !P.f.classList.contains("on") || P.state !== 1) return; froze = { P: P, t: tNow(P), go: false }; ytCmd(P, "pauseVideo"); P.t = froze.t; P.at = performance.now(); var q = twin(true); if (q) rate(q, SLOW); }
  function thaw() { if (froze) froze.go = true; }
  function follow(now) {                                      // (each frame: the copy stays just behind, or waits at the spot while it's paused)
    var P = nowP(), q = P && slotOf2(P.key + "~"); if (froze && froze.P !== P) froze = null; if (!q || !q.on1) return;
    if (froze) {
      if (froze.go && clean(q)) {                             // let go: the copy takes over
        var f = froze.P; froze = null; q.key = f.key; q.from = null; f.key = ""; q.f.style.cssText = f.f.style.cssText; q.f.classList.add("on"); f.f.classList.remove("on"); ytCmd(f, "mute"); rate(q, 1); if (soundOn) ytCmd(q, "unMute");
        aim(f, gAt, iAt, tNow(q) - 0.4); return;
      }
      rate(q, SLOW); if (tNow(q) > froze.t + 0.5 && now - (q.jump || 0) > 1500) again(q, Math.max(0, froze.t - 1)); return;
    }
    var lag = tNow(P) - tNow(q); rate(q, 1); if (q.state === 1 && P.state === 1 && (lag > 2 || lag < -0.2) && now - (q.jump || 0) > 3000 && tNow(P) < P.dur - 3) again(q, Math.max(0, tNow(P) - 0.3));
  }
  // the other player: the next highlight
  var aroundT = 0;
  function around() {
    clearTimeout(aroundT);
    // the next one at once, then the one after it, then where a swipe would go: each rolling unseen, so a tap or a swipe only changes which you see
    var g = gAt, c = iAt, nx = nextOf(g, c), n2 = nx && nextOf(nx[0], nx[1]), sw = clip(g + 1, 0) ? [g + 1, firstOf(g + 1)] : null, W = [nx, MAXP > 3 ? n2 : null, sw || n2].filter(Boolean), keep = {}; keep[keyOf(g, c) + "~"] = 1;
    W.forEach(function (x) { keep[keyOf(x[0], x[1])] = 1; });
    (function go(i) {
      if (gAt !== g || iAt !== c) return; if (i >= W.length) { if (MAXP > 4) twin(); return; } put3(W[i][0], W[i][1], keep); var it = clip(W[i][0], W[i][1]), u = pic(it) || face0(it); if (u) new Image().src = u;
      aroundT = setTimeout(function () { go(i + 1); }, 650);
    })(0);
  }
  // (a play of the full video has no picture of its own: its player's, on his team's colour, until the video is there)
  function face0(it) { return it && it.seg && /^\d+$/.test(String(it.pid || "")) ? "https://a.espncdn.com/i/headshots/nba/players/full/" + it.pid + ".png" : ""; }
  function pic(it) { return it.seg ? "" : "https://i.ytimg.com/vi/" + encodeURIComponent(it.id) + "/oar2.jpg"; }
  function ago(at) { var m = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 60000)); return m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d"; }
  function paint() {
    var s = SL[gAt], it = clip(gAt, iAt), box = $("#story"), g = null, a = s.a || (it.t || [])[0], h = s.h || (it.t || [])[1];
    (L ? L.games() : []).forEach(function (x) { if (x.id === (it.g || s.id)) g = x; });
    var score = g && (g.final || g.live) ? " " + g.away.score + "-" + g.home.score : "";
    box.querySelector(".story-who").innerHTML = (a ? '<img alt="" src="' + esc(B.logo(a)) + '"><span>' + esc(a + " @ " + h + score) : '<span>Top plays') + (it.at ? " <small>" + ago(it.at) + "</small>" : "") + "</span>" + (h ? '<img alt="" src="' + esc(B.logo(h)) + '">' : "");
    box.style.setProperty("--ca", (B.colors && B.colors[a]) || "#2a2618"); box.style.setProperty("--ch", (B.colors && B.colors[h]) || "#2a2618");
    var n = s.c.length, el = box.querySelector(".story-bars");
    if (el.children.length !== n) el.innerHTML = new Array(n + 1).join("<i><b></b></i>");
    box.querySelector(".story-n").textContent = n > 1 ? (iAt + 1) + " / " + n : "";
    box.querySelector(".story-foot").innerHTML = '<div class="st-cap"><span class="st-k">' + esc(it.k) + "</span>" + (it.w ? "<b>" + esc(it.w) + "</b>" : "") + (it.q ? "<small>" + esc(it.q) + "</small>" : "") + "</div>" + (g ? '<button class="chip" type="button" data-to-game="' + g.id + '">See the game windows</button>' : "");
  }
  function bars() {
    storyRaf = 0;
    if (gAt < 0) return;
    var now = performance.now(); follow(now); var P = nowP(), el = $("#story .story-bars");
    if (P) {
      var t = tNow(P), up = P.f.classList.contains("on");
      if (up && P.dur && P.state === 1 && !held && !froze && t >= P.dur - 0.3) { step(1); storyRaf = storyRaf || requestAnimationFrame(bars); return; }       // (gone before YouTube's end screen comes)
      for (var j = 0; j < el.children.length; j++) {
        var b = el.children[j].firstChild, v = "scaleX(" + (j < iAt ? 1 : j > iAt ? 0 : up && P.dur ? Math.max(0, Math.min(1, t / P.dur)) : 0).toFixed(4) + ")";
        if (b._v !== v) { b._v = v; b.style.transform = v; }
      }
      if (!up && clean(P)) reveal(P);
      else if (!up && now - P.born > 900) $("#story .story-v").classList.add("wait");
      // (the ones waiting roll in slow motion; one that has gone too far starts over, which takes it four seconds: so the next one
      //  does that early, while there's time, not as its turn comes)
      var nx = nextOf(gAt, iAt), nk = nx && keyOf(nx[0], nx[1]), left = up && P.dur ? P.dur - t : 0;
      SLOT.forEach(function (q) {
        if (q === P || q.from != null || !q.key || !clean(q) || q.f.classList.contains("on")) return; var tq = tNow(q), far = Math.min(4, 0.45 * (q.dur || 9));
        if (tq > far || q.key === nk && !froze && left > 5.5 && t > 1.5 && tq > 1.2 && tq + left * SLOW > far) again(q);
      });
    }
    storyRaf = requestAnimationFrame(bars);
  }
  function show(g, c, dir) {
    var first = gAt < 0, changed = g !== gAt, stage = $("#story .story-v"), was = onScreen(), it = clip(g, c);
    if (!it) return;
    if (it.bad) { gAt = g; iAt = c; var o = dir < 0 ? prevOf(g, c) : nextOf(g, c); if (o) show(o[0], o[1], dir); else closeStory(); return; }
    gAt = g; iAt = c;
    $("#story").hidden = false; document.body.classList.add("story-on");
    if (first) setTimeout(function () { if (gAt >= 0) document.documentElement.classList.add("ba-behind"); }, 450);     // (then everything under the story stands still, once the story is up: app.css)
    if (first && window.BAMini && BAMini.vid()) BAMini.close();
    var seen = get("seenC", {}); seen[it.id] = 1; setTimeout(function () { var o = get("seenC", {}); o[it.id] = 1; put("seenC", o); }, 400);
    froze = null; var P = slotOf(g, c); if (P && P.it && P.it.id !== it.id) { P.key = ""; P = null; }
    if (!P) { var keep = {}; P = put3(g, c, keep); }
    if (!P) { var q = SLOT.filter(function (x) { return !x.f.classList.contains("on"); })[0] || SLOT[0]; P = aim(q, g, c); }
    if (was && was !== P) ytCmd(was, "mute");
    var po = stage.querySelector(".st-po"), fu = face0(it); if (!po) { po = document.createElement("img"); po.className = "st-po"; po.alt = ""; po.onerror = function () { this.hidden = true; }; stage.insertBefore(po, stage.firstChild); } if (po._u !== fu) { po._u = fu; po.hidden = !fu; if (fu) po.src = fu; }
    stage.style.backgroundImage = pic(it) ? 'url("' + pic(it) + '")' : "none";     // (its own first picture, for the moment a slow connection needs)
    if (P === was) { again(P); around(); }
    else if (clean(P)) reveal(P);
    else { P.born = performance.now(); if (was) was.f.classList.remove("on"); stage.classList.remove("live"); ytCmd(P, "playVideo"); around(); }
    paint();
    $("#story .st-snd").hidden = soundOn;
    if (!storyRaf) storyRaf = requestAnimationFrame(bars);
  }
  // ---- from game to game: the screen turns like a cube under your finger, as on Instagram
  var cube = document.createElement("div"), nxf = document.createElement("div"), turning = false; cube.className = "st-face st-cube"; nxf.className = "st-face st-nx"; nxf.hidden = true; var shA = document.createElement("i"), shB = document.createElement("i"); shA.className = shB.className = "st-sh";
  (function () { var b = $("#story"); while (b.firstChild) cube.appendChild(b.firstChild); b.appendChild(cube); b.appendChild(nxf); cube.appendChild(shA); })();
  // (a game you've half watched opens where you left off)
  function firstOf(g) { var s = SL[g], seen = get("seenC", {}); return s && !seenAll(s, seen) ? Math.max(0, s.c.findIndex(function (x) { return !seen[x.id]; })) : 0; }
  function sideOf(g, c) {                                     // the cube's next side: that game's names, its bars, its first picture
    var s = SL[g], it = clip(g, c), a = s.a || (it.t || [])[0], h = s.h || (it.t || [])[1]; if (nxf._k === g + ":" + c) return; nxf._k = g + ":" + c;
    nxf.style.setProperty("--ca", (B.colors && B.colors[a]) || "#2a2618"); nxf.style.setProperty("--ch", (B.colors && B.colors[h]) || "#2a2618");
    nxf.innerHTML = '<div class="story-bars">' + s.c.map(function (x, i) { return "<i><b" + (i < c ? ' style="transform:scaleX(1)"' : "") + "></b></i>"; }).join("") + '</div><div class="story-top"><div class="story-who">' + (a ? '<img alt="" src="' + esc(B.logo(a)) + '"><span>' + esc(a + " @ " + h) + "</span>" + '<img alt="" src="' + esc(B.logo(h)) + '">' : "<span>Top plays</span>") + '</div></div><div class="story-stage"><div class="story-v"' + (pic(it) ? " style=\"background-image:url('" + pic(it) + "')\"" : "") + ">" + (pic(it) || !a ? "" : '<span class="st-vs"><img alt="" src="' + esc(B.logo(a)) + '"><img alt="" src="' + esc(B.logo(h)) + '"></span>') + '</div></div><div class="story-foot"></div>'; nxf.appendChild(shB);
  }
  function angle(x) {                                          // x: -1 (the next game is here) .. 0 .. 1 (the last one is)
    var R = innerWidth / 2, d = x < 0 ? 90 : -90, a = x * 90; cube.style.transform = "translateZ(" + -R + "px) rotateY(" + a + "deg) translateZ(" + R + "px)"; nxf.style.transform = "translateZ(" + -R + "px) rotateY(" + (a + d) + "deg) translateZ(" + R + "px)";
    shA.style.opacity = Math.min(0.6, Math.abs(x) * 0.7); shB.style.opacity = Math.min(0.6, (1 - Math.abs(x)) * 0.7);
  }
  // (turned by the phone's own compositor, not frame by frame from here: it stays smooth while the next video gets going)
  function glide(x, ms, then) {
    var T = ms ? " " + ms + "ms cubic-bezier(.2,.75,.3,1)" : ""; cube.getBoundingClientRect(); cube.style.transition = nxf.style.transition = "transform" + T; shA.style.transition = shB.style.transition = "opacity" + T; angle(x); setTimeout(function () { ease0(); then(); }, ms + 20);
  }
  function ease0() { cube.style.transition = nxf.style.transition = shA.style.transition = shB.style.transition = "none"; }
  function flat() { ease0(); cube.style.transform = nxf.style.transform = ""; shA.style.opacity = 0; nxf.hidden = true; nxf._k = ""; $("#story").classList.remove("turning"); turning = false; }
  function face(d) { var g = gAt + d; if (!SL[g]) { nxf.hidden = true; nxf._k = ""; return false; } var c = firstOf(g); sideOf(g, c); if (nxf.hidden) { nxf.hidden = false; $("#story").classList.add("turning"); var k = {}; k[keyOf(g, c)] = 1; put3(g, c, k); } return true; }
  // from: how far it's turned already; d: to the next game (1), or the last (-1)
  function turn(d, from, c) {
    var g = gAt + d, a = from || 0, to = -d; if (!SL[g]) { if (d > 0) closeStory(); else unturn(a); return; }
    if (c == null) c = firstOf(g); face(d); nxf._k = ""; sideOf(g, c); turning = true; var ms = Math.round(Math.max(160, 340 * Math.abs(to - a))), P0 = nowP(); if (P0) ytCmd(P0, "mute");
    angle(a); glide(to, ms, function () { if (gAt < 0) return flat(); show(g, c, d); flat(); });
  }
  function unturn(a) { turning = true; angle(a); glide(0, 220, flat); }
  function openGame(g, dir) { if (turning) return; turn(dir, 0); }
  function step(d) {
    if (turning) return; var o = d > 0 ? nextOf(gAt, iAt) : prevOf(gAt, iAt);
    if (o && o[0] !== gAt) return turn(d, 0, o[1]);
    if (o) show(o[0], o[1], d); else if (d > 0) closeStory(); else show(gAt, iAt, 0);
  }
  function startStories(i) {
    if (!SL.length) SL = stories.slice();
    // (a game you've half watched opens where you left off, as on Instagram)
    show(i, firstOf(i), 0);
  }
  function closeStory() {
    $("#story").hidden = true; document.body.classList.remove("story-on"); document.documentElement.classList.remove("ba-behind"); document.dispatchEvent(new Event("ba:back")); gAt = -1; held = false; $("#story").classList.remove("held");
    clearTimeout(aroundT); flat(); restAll(); SL = [];
    var v = $("#story .story-v"); $("#story .story-bars").innerHTML = ""; v.classList.remove("live", "wait"); v.style.backgroundImage = "";
    storyKey = ""; drawStories();
  }
  $("#story .story-x").addEventListener("click", closeStory);
  $("#story .st-snd").addEventListener("click", function (e) { e.stopPropagation(); soundOn = true; var P = nowP(); if (P) { ytCmd(P, "unMute"); ytCmd(P, "playVideo"); } this.hidden = true; });
  // (a finger on a story's cover: its first highlight starts loading before the tap has finished)
  $("#stories").addEventListener("pointerdown", function (e) {
    var c = e.target.closest("[data-story]"); if (!c || gAt >= 0) return;
    var i = +c.getAttribute("data-story"), seen = get("seenC", {}); SL = stories.slice();
    var s = SL[i]; if (!s) return;
    var c0 = firstOf(i), q0 = slotOf(i, c0); rolling = 0; SLOT.forEach(function (q) { if (q !== q0) rest(q); }); if (q0 && (!q0.it || q0.it.id !== s.c[c0].id)) { rest(q0); } put3(i, c0);
    setTimeout(function () { if (gAt < 0) { restAll(); SL = []; } }, 2500);   // (it was a scroll, not a tap)
  });
  ["l", "r"].forEach(function (k) {
    var b = document.createElement("button"); b.type = "button"; b.className = "st-ar " + k; b.setAttribute("aria-label", k === "l" ? "Last highlight" : "Next highlight"); b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + (k === "l" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") + '"/></svg>';
    b.addEventListener("click", function (e) { e.stopPropagation(); step(k === "l" ? -1 : 1); }); cube.appendChild(b);
  });
  document.addEventListener("keydown", function (e) { if (gAt < 0) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); } else if (e.key === "Escape") closeStory(); });
  (function gestures() {                                     // tap, hold, swipe -- as on Instagram
    var el = $("#story"), x0 = null, y0 = 0, hold = null, drag = false, vx = 0, lx = 0, lt = 0;
    el.addEventListener("pointermove", function (e) {
      if (x0 == null || turning) return; var dx = e.clientX - x0, dy = e.clientY - y0, n = performance.now();
      if (!drag) { if (held || Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return; drag = true; clearTimeout(hold); lx = e.clientX; lt = n; try { el.setPointerCapture(e.pointerId); } catch (er) {} }
      if (n > lt) { vx = 0.6 * vx + 0.4 * (e.clientX - lx) / (n - lt); lx = e.clientX; lt = n; }
      var x = Math.max(-1, Math.min(1, dx / innerWidth)), ok = face(x < 0 ? 1 : -1); if (!ok) { el.classList.add("turning"); x *= 0.18; } angle(x);
    });
    el.addEventListener("pointerdown", function (e) {
      if (turning || e.target.closest("button, a")) return; drag = false; vx = 0;
      x0 = e.clientX; y0 = e.clientY;
      hold = setTimeout(function () { held = true; freeze(); el.classList.add("held"); }, 230);
    });
    function up(e, cancel) {
      if (x0 == null) return;
      clearTimeout(hold);
      var dx = e.clientX - x0, dy = e.clientY - y0, wasHeld = held; x0 = null;
      if (drag) { drag = false; var x = Math.max(-1, Math.min(1, dx / innerWidth)), d = x < 0 ? 1 : -1, far = Math.abs(x) > 0.3 || Math.abs(vx) > 0.35 && vx * x > 0; if (!SL[gAt + d]) { if (d > 0 && far) return closeStory(); return unturn(x * 0.18); } if (far) { hap(); return turn(d, x); } return unturn(x); }
      if (wasHeld) { held = false; thaw(); el.classList.remove("held"); }
      if (cancel) return;
      if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { closeStory(); return; }
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { hap(); openGame(0, dx < 0 ? 1 : -1); return; }
      if (wasHeld || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
      hap();
      var r = $("#story .story-v").getBoundingClientRect(), third = r.width > 0 ? r.left + r.width * 0.36 : innerWidth * 0.36;
      step(e.clientX < third ? -1 : 1);                       // (the left third: the one before; the rest: the next)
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
        .map(function (x) { return { k: "TEAM", id: x[0], n: x[1], s: String(x[4]).slice(0, 4) + "-" + String(x[5]).slice(0, 4), p: "teams/" + x[2] }; });
      var pl = [], ps = idx.p || [];
      for (var i = 0; i < ps.length && pl.length < 40; i++) { var x = ps[i]; if (!x[6]) continue; var n = norm(x[1]); if (n.indexOf(t) === 0 || n.indexOf(" " + t) >= 0) pl.push(x); }
      pl.sort(function (a, b) { return (norm(b[1]).indexOf(t) === 0) - (norm(a[1]).indexOf(t) === 0) || (b[5] - a[5]) || (b[4] - b[3]) - (a[4] - a[3]); });
      items = teams.concat(pl.slice(0, 7).map(function (x) { return { k: "PLAYER", id: x[0], n: x[1], s: x[3] + "-" + (x[5] ? "present" : +x[4] + 1), p: "players/" + x[2] }; }));   // (Kobe: 1996-2016)
      sg.innerHTML = items.map(function (it, i) { return '<button type="button" class="hs-it" data-i="' + i + '"><span class="k">' + it.k + '</span><span class="pc ' + (it.k === "TEAM" ? "t" : "p") + '"><img alt="" loading="lazy" src="' + ((it.k === "TEAM" && window.BALogos && BALogos.id(it.id)) || (it.k === "TEAM" ? "https://cdn.nba.com/logos/nba/" + it.id + "/global/L/logo.svg" : "https://cdn.nba.com/headshots/nba/latest/260x190/" + it.id + ".png")) + '" onerror="this.style.visibility=\'hidden\'"></span>' + esc(it.n) + "<small>" + esc(it.s) + "</small></button>"; }).join("");
      sg.classList.toggle("on", items.length > 0); sg.classList.toggle("glass", items.length > 0);
    }
    function open(it) { if (!it) return; q.blur(); BAApp.route("db", "/" + it.p); }
    q.addEventListener("focus", function () { typing = false; clearTimeout(tm); ph.textContent = ""; ph.style.display = "none"; load().then(show); });
    q.addEventListener("blur", function () { setTimeout(function () { if (!q.value) { typing = true; ph.style.display = ""; ci = 0; del = false; tick(); } sg.classList.remove("on"); }, 200); });
    q.addEventListener("input", function () { load().then(show); });
    q.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); open(items[0]); } });
    sg.addEventListener("click", function (e) { var el = e.target.closest(".hs-it"); if (el) open(items[+el.getAttribute("data-i")]); });
  })();

  // ------------------------------------------------------------ Personal Dashboard: your widgets (ba-app/widgets.js), your teams and players
  var editing = false;
  if (!S.players) S.players = get("players", []);
  if (!S.wsize) S.wsize = get("wsize", {});                // (a widget made wide, or small, by you)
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
    // (everything, until they remove, move or resize one: then theirs)
    if (!get("wtouched", false)) S.widgets = W.catalog.map(function (x) { return x.id; });
    if (editing || (!S.teams.length && !S.widgets.length)) {
      var cat = W.catalog, has = function (id) { return S.widgets.indexOf(id) >= 0; };
      box.innerHTML = '<div class="w glass"><h3>Your widgets <small>in this order</small></h3>' + (S.widgets.length ? S.widgets.map(function (id, i) {
          var c = cat.filter(function (x) { return x.id === id; })[0]; if (!c) return "";
          var size = S.wsize[id] || c.size;
          return '<div class="wedit"><span>' + esc(c.name) + '</span><span class="wbtns">' +
            '<button type="button" class="wsz" data-size="' + esc(id) + '" aria-label="Size">' + (size === "s" ? "Small" : "Wide") + "</button>" +
            (i > 0 ? '<button type="button" class="wmv" data-top="' + i + '" aria-label="Move to the top">&#8607;</button>' : "") +
            '<button type="button" class="wmv" data-up="' + i + '" aria-label="Move up">&uarr;</button><button type="button" class="wmv" data-down="' + i + '" aria-label="Move down">&darr;</button>' +
            '<button type="button" class="wmv x" data-rm="' + i + '" aria-label="Remove">&times;</button></span></div>';
        }).join("") : '<p class="note">No widgets yet: add some below.</p>') + "</div>" +
        '<h2 class="h">Add widgets</h2>' + ["Live", "Your teams", "League", "Watch", "You", "More"].map(function (gname) {
          var inG = cat.filter(function (c) { return !has(c.id) && c.group === gname; });
          return inG.length ? '<div class="wgal-h">' + esc(gname) + '</div><div class="wgal">' + inG.map(function (c) {
            return '<button type="button" class="wadd glass" data-add="' + c.id + '"><b>' + esc(c.name) + "</b><span>" + esc(c.desc) + '</span><i>+</i></button>'; }).join("") + "</div>" : "";
        }).join("") +
        teamPicker() + playerPicker() +
        '<div class="w glass"><h3>Live windows</h3><div class="wedit"><span>Scroll by themselves</span><button class="toggle" type="button" data-noauto aria-pressed="' + !S.noauto + '"><i></i></button></div></div>';
      return;
    }
    W.draw(box, S.widgets, { L: L, S: S, B: B, esc: esc, hap: hap, route: BAApp.route,
      game: function (id) { setHome("home"); if (L) L.select(id); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 80); },
      story: storyOf });
  }
  function moveW(i, d) { var j = i + d; if (j < 0 || j >= S.widgets.length) return; var t = S.widgets[i]; S.widgets[i] = S.widgets[j]; S.widgets[j] = t; put("widgets", S.widgets); put("wtouched", true); drawMine(); hap(); }
  $("#mine").addEventListener("click", function (e) {
    var t = e.target.closest("[data-team]");
    if (t && editing) { var k = t.getAttribute("data-team"), i = S.teams.indexOf(k); if (i >= 0) S.teams.splice(i, 1); else S.teams.push(k); put("teams", S.teams); t.classList.toggle("on", i < 0); hap(); return; }
    var b;
    if ((b = e.target.closest("[data-up]"))) return moveW(+b.getAttribute("data-up"), -1);
    if ((b = e.target.closest("[data-top]"))) { var ti = +b.getAttribute("data-top"); S.widgets.unshift(S.widgets.splice(ti, 1)[0]); put("widgets", S.widgets); put("wtouched", true); drawMine(); hap(); return; }
    if ((b = e.target.closest("[data-size]"))) {
      var wid = b.getAttribute("data-size"), base = (window.BAWidgets.catalog.filter(function (x) { return x.id === wid; })[0] || {}).size;
      var now = S.wsize[wid] || base; S.wsize[wid] = now === "s" ? "w" : "s"; if (S.wsize[wid] === base) delete S.wsize[wid];
      put("wsize", S.wsize); put("wtouched", true); drawMine(); hap(); return;
    }
    if ((b = e.target.closest("[data-down]"))) return moveW(+b.getAttribute("data-down"), 1);
    if ((b = e.target.closest("[data-rm]"))) { S.widgets.splice(+b.getAttribute("data-rm"), 1); put("widgets", S.widgets); put("wtouched", true); drawMine(); hap(); return; }
    if ((b = e.target.closest("[data-add]"))) { S.widgets.push(b.getAttribute("data-add")); put("widgets", S.widgets); put("wtouched", true); drawMine(); hap(); return; }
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
      sg.innerHTML = hits.map(function (x) { return '<button type="button" class="pl-it" data-addpl="' + esc(x[1]) + '" data-slug="' + esc(x[2]) + '">' + esc(x[1]) + " <small>" + esc(x[3] + "-" + (x[5] ? "present" : +x[4] + 1)) + "</small></button>"; }).join("");
    }).catch(function () {});
  });
  function storyOf(gid) {
    var i = -1; stories.forEach(function (s, k) { if (s.id === gid) i = k; });
    if (i >= 0) { startStories(i); return; }
    // (no single highlights of that game: its windows, where its full highlights play)
    if (L) { L.select(gid); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 60); }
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
  setInterval(function () { if (!document.hidden) loadHL(); }, 60e3);
  motionPrompt();
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("ba-app/sw.js").catch(function () {});
})();
