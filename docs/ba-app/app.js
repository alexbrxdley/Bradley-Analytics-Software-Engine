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
  var T = { tx: 0, ty: 0, x: 0, y: 0, b0: null, css: [9, 9], cssAt: 0, busy: -999 };
  ["scroll", "touchstart", "touchmove"].forEach(function (ev) { addEventListener(ev, function () { T.busy = performance.now(); }, { passive: true, capture: true }); });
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
    // (the gold's shine, everywhere. Moving it makes the phone work the whole page out again, so it moves in steps, about three
    //  a second, and not at all while you scroll, touch, or watch a story: at every frame it made the app slow)
    var now = performance.now();
    if (now - T.cssAt > 330 && now - T.busy > 400 && document.body.className.indexOf("story-on") < 0 && !document.hidden && (Math.abs(T.x - T.css[0]) > 0.07 || Math.abs(T.y - T.css[1]) > 0.07)) {
      T.css = [T.x, T.y]; T.cssAt = now;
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
    tidyFrames(tab);
    if (tab === "me") { ensureMe(); drawSettings(); }
    if (home && homeMode === "mine") drawMine();
    updateTopLeft();
    hap();
  }
  function setHome(mode) {
    homeMode = mode;
    if (current !== "home") go("home"); else { $("#v-home").classList.toggle("on", mode === "home"); $("#v-mine").classList.toggle("on", mode === "mine"); scrollTo(0, 0); }
    if (mode === "mine") drawMine();
    var nm = mode === "mine" ? "Personal Dashboard" : "Bradley Analytics"; if ($("#brand-t")._n !== nm) { $("#brand-t")._n = nm; $("#brand-t").innerHTML = nm + '<span class="bw" aria-hidden="true"><i>' + nm + "</i></span>"; }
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
      f.src = url || AWAY[tab] || ROOT[tab]; delete AWAY[tab];
      p.appendChild(f);
      return f;
    }
    if (url) navFrame(tab, url);
    return f;
  }
  // each screen is a whole page of its own, and a phone that runs out of room starts the app over: the Database or Community
  // you left two screens ago is put away, and opens again where you left it (a game you're playing in Games always stays)
  var used = [], AWAY = {};
  function tidyFrames(tab) {
    used = used.filter(function (t) { return t !== tab; }); used.push(tab); var n = 0;
    used.slice().reverse().forEach(function (t) {
      if (t !== "db" && t !== "community" || t === tab || ++n < 2) return; var f = frameOf(t); if (!f) return;
      try { AWAY[t] = f.contentWindow.location.pathname + f.contentWindow.location.search; } catch (e) {} f.src = "about:blank"; f.remove();
    });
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
  function toRoot(tab) { stacks[tab] = []; navFrame(tab, tab === "me" ? meRoot() : ROOT[tab]); }
  // the website pages tell the app where they are (assets/inapp.js): Back shows past a screen's first page
  function pageChanged(frame, here) {
    var tab = frame && frame.getAttribute("data-tab"); if (!tab) return;
    var st = stacks[tab] || (stacks[tab] = []);
    if (tab === "me" ? isMeRoot(here) : ROOTS[tab] && ROOTS[tab].test(here.split("?")[0]) && !/[?&]page=/.test(here)) st.length = 0;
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
      if (tab === "me" && url && meName() && ROOTS.me.test(url.split(/[?#]/)[0])) { stacks.me = [meRoot()]; navFrame("me", url); }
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
    if (A && A.onChange) { var lastU = null; A.onChange(function (st) { paintAv(); meChanged(); var id = st && st.user && st.user.id; if (id !== lastU) { lastU = id; loadTeams(); } }); }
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
      .then(function (d) { CL = (d && d.items) || []; drawStories(); setTimeout(loadPlays, 50); setTimeout(warmUp, 600); }).catch(function () {});
  }
  // ---- a dozen highlights a game: once a game's full highlight video has been read (assets/reel-scan.js: when every basket
  //      goes in), its best plays are stories too, each one played from its own ten seconds of that video
  var PLAYS = {}, KINDS = { "3": "3-POINTER", dunk: "DUNK", oop: "ALLEY-OOP", lay: "LAYUP", "2": "BUCKET", blk: "BLOCK", stl: "STEAL" }, askedPlays = 0, playsT = 0, playsIn = 0;
  function loadPlays() {
    if (Date.now() - askedPlays < 6e5) return; askedPlays = Date.now();
    var j = function (u, d) { return fetch(u).then(function (r) { return r.ok ? r.json() : d; }).catch(function () { return d; }); };
    Promise.all([j("/highlights", {}), j("/data/highlights.json", {}), j("/data/reel/ready.json", []), j("/hlidx/list", {})]).then(function (r) {
      var G = Object.assign({}, r[0].games, r[1].games), kept = {}, L; (r[2] || []).forEach(function (v) { kept[v] = "/data/reel/" + encodeURIComponent(v) + ".json"; });
      Object.keys(r[3] || {}).forEach(function (v) { var x = r[3][v]; if (!kept[v] && x && (x.n || 0) >= 20 && Date.parse(x.at || 0) > Date.parse("2027-01-01T04:20Z")) kept[v] = "/hlidx/" + encodeURIComponent(v); });
      L = Object.keys(G).filter(function (id) { return G[id] && kept[G[id].id] && !PLAYS[id]; }).sort(function (a, b) { return G[a].day < G[b].day ? 1 : G[a].day > G[b].day ? -1 : b - a; }).slice(0, 24);
      if (!L.length) playsIn = 1; var left = L.length, next = L.slice();
      var got = function () { playsIn = 1; clearTimeout(playsT); playsT = setTimeout(function () { if (gAt < 0) drawStories(); }, 120); };
      // (five at a time, the latest games first)
      var one = function () { var id = next.shift(); if (!id) return; return j(kept[G[id].id], null).then(function (ix) { var c = ix && bestOf(ix, id, G[id]); if (c && c.length) { PLAYS[id] = c; got(); } if (!--left) { playsIn = 1; put("plays", keepPlays()); } return one(); }); };
      for (var n = 0; n < 5; n++) one();
    }).catch(function () {});
  }
  function keepPlays() { var o = {}; Object.keys(PLAYS).sort(function (a, b) { return PLAYS[a][0].at < PLAYS[b][0].at ? 1 : -1; }).slice(0, 18).forEach(function (id) { o[id] = PLAYS[id]; }); return o; }
  (function () { var o = get("plays", null), old = Date.now() - 6 * 864e5; if (o) Object.keys(o).forEach(function (id) { var c = o[id]; if (c && c.length && c[0].seg && Date.parse(c[0].at) > old) { PLAYS[id] = c; playsIn = 1; } }); })();
  function bestOf(ix, id, G) {
    var side = null, W = { oop: 9, dunk: 8, "3": 6, blk: 5.5, lay: 4, stl: 3, "2": 4 }, t = (G.teams || []).map(function (x) { return { NY: "NYK", SA: "SAS", GS: "GSW", NO: "NOP", WSH: "WAS", UTAH: "UTA" }[x] || x; }), d = String(G.day || ""), at = d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) + "T23:59Z" : "", seenP = {};
    (ix.plays || []).forEach(function (p) { var m = /^side:([LR])$/.exec(p.x || ""); if (m) side = m[1]; });
    var L = (ix.plays || []).filter(function (p) { return p.p && p.p[0] && W[p.k] && Math.abs(p.e - p.s - 10) < 0.06; }).map(function (p) {
      var ft = +(/(\d+)-foot/.exec(p.x || "") || [])[1] || 0, late = (p.per || 1) >= 4 ? (/^(\d+):/.test(p.clk) && +p.clk.split(":")[0] >= 4 ? 1 : 3) : 0, blk = p.k === "blk" ? p.p.filter(function (q) { return (p.x || "").indexOf(q[1]) === 0 || / blocks/.test(p.x || "") && (p.x || "").indexOf(q[1] + " blocks") >= 0; })[0] : null, home = p.tm && p.tm === (G.teams || [])[1];
      // (the end of a quarter: the clock stops on a basket, so its moment in the video is only known roughly: it starts earlier)
      var cm = /^(\d+):(\d+)/.exec(p.clk || ""), cs = cm ? +cm[1] * 60 + +cm[2] : parseFloat(p.clk) || 0, slow = (p.per || 1) >= 4 ? cs <= 121 : cs <= 61;
      var L1 = side && p.per ? (home === (side === "L")) !== (p.per > 2) : null;          // (true: this team shoots at the left basket)
      return { id: ix.vid + "@" + p.s, v: ix.vid, seg: 1, s: Math.max(0, p.s - (slow ? 4.2 : 0.2)), e: slow ? p.s + 6.8 : p.e - 1.2, k: KINDS[p.k], w: (blk || p.p[0])[1], pid: (blk || p.p[0])[0], q: (p.per > 4 ? "OT" : "Q" + p.per) + " \u00b7 " + p.clk, tm: p.tm, at: at, g: id, t: t, to: L1 == null ? 0 : L1 ? -1 : 1, ft: ft || (/^(dunk|oop|lay)$/.test(p.k) ? 2 : p.k === "3" ? 25 : 12), hit: slow ? 7 : p.p && p.k !== "blk" && p.k !== "stl" ? 5.7 : 5, sc: W[p.k] + late + (ft > 27 ? 2.5 : 0) };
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
      // (the game's best plays, in its order: they start at once. Then the clips the NBA and the teams posted by themselves)
      // (a game whose video has been read is told by it alone: one video, so the next highlight is a jump inside it, and wide, so
      //  YouTube's own button stays outside the frame. The upright clips are for a game that isn't read yet, like tonight's)
      if (more && more.length >= 8) c = more.slice().sort(function (x, y) { return x.s - y.s; });
      else if (more) c = more.slice().sort(function (x, y) { return x.s - y.s; }).concat(c);
      list.push({ id: id, g: day[id], a: c[0].t[0], h: c[0].t[1], c: c, when: c.reduce(function (m, x) { return x.at > m ? x.at : m; }, "") });
    });
    list.sort(function (x, y) { return y.when < x.when ? -1 : 1; });
    // (top plays: the best of the last two nights' games, a game at a time)
    var nights = {}, ids = Object.keys(PLAYS).filter(function (id) { return PLAYS[id].length >= 8 && PLAYS[id][0].at; }).sort(function (x, y) { return PLAYS[x][0].at < PLAYS[y][0].at ? 1 : -1; }); ids = ids.filter(function (id) { var d = PLAYS[id][0].at.slice(0, 10); if (Object.keys(nights).length >= 2 && !nights[d]) return false; nights[d] = 1; return true; });
    top = []; ids.forEach(function (id) { PLAYS[id].slice().sort(function (x, y) { return y.sc - x.sc; }).slice(0, 4).forEach(function (x) { top.push(x); }); });
    top = top.sort(function (x, y) { return y.sc - x.sc; }).slice(0, 18).sort(function (x, y) { return x.g === y.g ? x.s - y.s : ids.indexOf(x.g) - ids.indexOf(y.g); });
    if (top.length < 6) { top = CL.filter(function (c) { return c.tm === "NBA"; }).slice(0, 15); if (top.length < 5) top = CL.slice(0, 12); }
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
      if (s.top) return '<button class="' + cls + ' tops" type="button" data-story="' + i + '"><span class="ring"><span class="in"><img class="tp" alt="" src="' + esc(tiny(s.c[0]) || pic(s.c[0])) + '"></span></span><b>Top plays</b></button>';
      return '<button class="' + cls + '" type="button" data-story="' + i + '">' + cover(s.a, s.h, s.g && s.g.away.logo, s.g && s.g.home.logo) + "</span></span><b>" + esc(s.a + " @ " + s.h) + "</b></button>";
    }).concat(later.map(function (g) {
      return '<button class="sty later" type="button" data-jump-g="' + g.id + '">' + cover(g.away.tri, g.home.tri, g.away.logo, g.home.logo) + "</span></span><b>" + esc(g.live ? "Live" : timeOf(g)) + "</b></button>";
    })).join("");
    $("#stories").innerHTML = html; $("#stories").hidden = !html;
    setTimeout(function () { if (gAt < 0) stories.slice(0, 10).forEach(function (q, i) { var it = q.c[Math.max(0, q.c.findIndex(function (x) { return !seen[x.id]; }))]; fetchPic(tiny(it) || pic(it)); if (i < 4) fetchPic(pic(it)); }); }, 1800);      // (small pictures: a few KB each)
  }
  $("#stories").addEventListener("click", function (e) {
    var s = e.target.closest("[data-story]"); if (s) { startStories(+s.getAttribute("data-story")); return; }
    var j = e.target.closest("[data-jump-g]"); if (j && L) { L.select(j.getAttribute("data-jump-g")); var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }
  });
  // ---- the stories, as on Instagram. Tap the right side: the next highlight (after the last, the next game). The left
  //      side: the one before. Swipe sideways: the cube turns to the next / last game. Hold: pause. Swipe down: close.
  //      Each side of the cube is a whole game: its names, its bars, and its own video, already playing when it turns to you.
  //      There are two sides, and two players on each, made once and kept: on the side you see, the highlight you're watching
  //      and the next one; on the other, the next game's first. Nothing is ever waited for with a picture or a spinner.
  //      A waiting one plays a little, in slow motion, then stands still on its picture: loaded, costing nothing, and it goes on
  //      the moment you tap. (A phone only plays what's on the screen: they're there, under it, all but see-through.)
  //      The camera (pan): the video is wide, the screen is tall, so the frame follows the ball: out where the shot comes from,
  //      then in with it to the rim, as the broadcast's own camera leaves them (measured on real plays). YouTube puts a round
  //      pause button in the very middle of a video for its first four seconds: until it's gone the frame keeps to the side
  //      the ball is on. (A clip that was posted upright fills the screen: that one waits the four seconds out of sight.)
  var SL = [], gAt = -1, iAt = 0, held = false, storyRaf = 0, cf = 0, F = [], CLEAR = 4200, SLOW = 0.25, SIDE = 0.166, froze = null, aroundT = 0, turning = false;
  var IOS_WEB = /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var soundOn = !IOS_WEB, curAt = 0;
  // iPhones and iPads: a video standing still isn't always allowed to go on without a fresh tap on the video itself, so there the
  // waiting ones are never stopped: they keep rolling, slowly, from the start of the play
  var ROLLS = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  (function () {
    var box = $("#story"), a = document.createElement("div"); a.className = "st-face"; while (box.firstChild) a.appendChild(box.firstChild); var b = a.cloneNode(true); box.appendChild(a); box.appendChild(b);
    F = [a, b].map(function (el) { var v = el.querySelector(".story-v"), vs = document.createElement("span"), sh = document.createElement("i"); vs.className = "st-vs"; v.insertBefore(vs, v.firstChild); sh.className = "st-sh"; el.appendChild(sh); return { el: el, v: v, vs: vs, sh: sh, P: [], key: "" }; });
    F[0].el.classList.add("cur");
  })();
  function all(fn) { F.forEach(function (f) { f.P.forEach(fn); }); }
  function ytCmd(P, func, args) { try { P.f.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: args || [] }), "*"); } catch (e) {} }
  function keyOf(g, c) { return g + ":" + c; }
  function clip(g, c) { return SL[g] && SL[g].c[c]; }
  function vidOf(it) { return it.v || it.id; }
  function slot(f, g, c) { var k = keyOf(g, c); return f.P.filter(function (q) { return q.key === k; })[0] || null; }
  function nowP() { return gAt >= 0 ? slot(F[cf], gAt, iAt) : null; }
  function isCur(P) { return gAt >= 0 && P.F === F[cf] && P.key === keyOf(gAt, iAt); }
  function on(P) { return P.f.classList.contains("on"); }
  function shown(f) { return f.P.filter(on)[0] || null; }
  function tNow(P) { return P.t + (P.state === 1 ? (performance.now() - P.at) / 1000 * P.rate : 0); }      // (seconds into the highlight)
  function clean(P) { return P.state === 1 && P.on1 > 0 && performance.now() - P.on1 > CLEAR; }
  function good(P) { return P.parked || P.state === 1 && P.on1 > 0; }                       // (it can be seen)
  function nextOf(g, c) { return clip(g, c + 1) ? [g, c + 1] : clip(g + 1, 0) ? [g + 1, firstOf(g + 1)] : null; }
  function prevOf(g, c) { return c > 0 ? [g, c - 1] : g > 0 ? [g - 1, SL[g - 1].c.length - 1] : null; }
  // (a game you've half watched opens where you left off)
  function firstOf(g) { var s = SL[g], seen = get("seenC", {}); return s && !seenAll(s, seen) ? Math.max(0, s.c.findIndex(function (x) { return !seen[x.id]; })) : 0; }
  function rate(P, r) { if (P.want === r) return; P.t = tNow(P); P.at = performance.now(); P.want = r; ytCmd(P, "setPlaybackRate", [r]); }
  function srcOf(vid, t) { return "https://www.youtube.com/embed/" + encodeURIComponent(vid) + "?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1&start=" + Math.max(0, Math.floor(t)) + "&origin=" + encodeURIComponent(location.origin); }
  function t0(P) { return Math.max(0, P.base - (P.base ? 0.4 : 0)); }
  function newPlayer(f) {
    var P = { F: f, f: document.createElement("iframe"), key: "", state: -1, t: 0, at: 0, rate: 1, want: 1, dur: 0, on1: 0, ready: false, has: "" };
    P.f.title = "Highlight"; P.f.className = "st-f"; P.f.setAttribute("allow", "autoplay; encrypted-media"); P.f.referrerPolicy = "strict-origin-when-cross-origin";
    P.f.addEventListener("load", function () { var n = 0; (function hello() { if (P.ready || ++n > 80) return; try { P.f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "st", channel: "widget" }), "*"); } catch (e) {} setTimeout(hello, 100); })(); });
    f.P.push(P); return P;
  }
  // puts a highlight in a player: playing from its start, unheard
  function aim(P, g, c, from) {
    var it = clip(g, c), now = performance.now(), v = vidOf(it);
    P.key = keyOf(g, c) + (from != null ? "~" : ""); P.it = it; P.state = -1; P.t = 0; P.at = P.born = now; P.on1 = 0; P.seen = false; P.want = 1; P.rate = 1; P.vid = v; P.base = (it.seg ? it.s : 0) + (from || 0); P.dur = it.seg ? it.e - it.s : it.d || 0; P.off = from || 0; P.in = !P.f.isConnected && !it.seg; P.again = 0; P.parked = false; P.ct = null; P.mv = 0; P.moves = 0; P.loud = 0; P.fresh = 0; P.tries = 0; P.resAt = null; hands(P, false); P.x = null; frame(P);
    if (!P.f.isConnected) { P.has = v; P.ready = false; P.f.src = srcOf(v, t0(P)); P.F.v.insertBefore(P.f, P.F.v.querySelector(".st-veil")); }     // (made with its video in it: the quickest start there is)
    else if (P.ready) start(P); else if (P.has !== v) P.late = true;
    return P;
  }
  // (on that game's video already: only moved along in it, which takes a fraction of the time of loading it again)
  function start(P) { ytCmd(P, "mute"); if (P.has === P.vid && P.base) { ytCmd(P, "seekTo", [t0(P), true]); ytCmd(P, "playVideo"); } else ytCmd(P, "loadVideoById", [P.vid, t0(P), "large"]); ytCmd(P, "setPlaybackRate", [1]); P.has = P.vid; P.late = false; }
  // (laid out at 854 x 480 and enlarged: YouTube sends the picture that fits its player, and a phone plays small ones smoothly.)
  function frame(P) {
    var it = P.it, f = P.f; if (!it.seg) { f.style.cssText = ""; P.g = null; return; }
    var v = P.F.v, w = v.clientWidth || innerWidth, h = v.clientHeight || w * 16 / 9, ih = h * 1.3, k = ih / 480; P.g = { w: w, iw: 854 * k, y: Math.round((h - ih) / 2), k: k.toFixed(4) };
    f.style.cssText = "top:0;left:0;max-width:none;width:854px;height:480px;transform-origin:0 0;transition:none;will-change:transform"; P.x = null; pan(P, 0);
  }
  // where the ball is at t seconds into a play, from the middle of the picture (-0.5 .. 0.5). d: the side the basket is on
  function ball(it, t) {
    var d = it.to || 0, hit = it.hit || 5.7, far = it.ft < 6 ? 0.05 : Math.min(0.13, (it.ft - 6) * 0.0065), out = -d * far, rim = d * 0.07, e;
    if (t < hit - 1.7) return out; if (t < hit - 0.1) { e = (t - hit + 1.7) / 1.6; return out + (rim - out) * e * e * (3 - 2 * e); } if (t < hit + 1.3) return rim; e = Math.min(1, t - hit - 1.3); return rim * (1 - e);
  }
  function pan(P, dt) {
    var g = P.g, it = P.it; if (!g) return; var t = tNow(P), to = ball(it, t), d = it.to || 1, n = performance.now();
    if (!P.parked && !clean(P) || P.parked && on(P)) to = (it.ft >= 15 ? -d : d) * SIDE;
    P.x = P.x == null || !dt ? to : P.x + (to - P.x) * (1 - Math.exp(-dt / 0.28)); var x = Math.round((g.w / 2 - (0.5 + P.x) * g.iw) * 2) / 2; if (x !== g.x) { g.x = x; P.f.style.transform = "translate3d(" + x + "px," + g.y + "px,0) scale(" + g.k + ")"; }
  }
  // loaded, and standing still until it's wanted
  function park(P) { P.t = tNow(P); P.at = performance.now(); P.parked = true; P.state = 2; ytCmd(P, "pauseVideo"); }
  function unpark(P) { if (!P.parked) return; P.parked = false; P.sk = true; P.x = null; P.on1 = P.fine = performance.now(); P.nudge = P.on1; ytCmd(P, "playVideo"); }
  function rest(P) { P.key = ""; P.want = 1; ytCmd(P, "mute"); ytCmd(P, "pauseVideo"); }      // (kept, doing nothing)
  function spare() { var kept = F[cf].P[0] || F[1 - cf].P[0]; F.forEach(function (f) { f.P = f.P.filter(function (P) { if (P === kept) return true; P.key = ""; P.f.remove(); return false; }); }); cf = kept ? F.indexOf(kept.F) : cf; flat(); }
  function restAll() { all(function (P) { P.f.classList.remove("on"); rest(P); }); F.forEach(function (f) { f.key = ""; f.v.classList.remove("live"); }); }
  // the highlight, on that side: the player that has it already, or one that's free
  function want(f, g, c) {
    var it = clip(g, c), q = slot(f, g, c), v = vidOf(it); if (q) { if (q.it.id === it.id) return q; q.key = ""; }
    var L = f.P.filter(function (x) { return !isCur(x) && !(f === F[cf] && gAt >= 0 && on(x)); });
    // (opening a story: the player that's already running takes it, which is far quicker than starting another)
    q = gAt >= 0 && f.P.length < 2 && f.P.length ? null : L.filter(function (x) { return !on(x) && x.has === v; })[0] || L.filter(function (x) { return !on(x); })[0]; if (!q && f.P.length < 2) q = newPlayer(f); q = q || L[0]; return q ? aim(q, g, c) : null;
  }
  // (the first two stories are playing, unseen, soon after the app opens: tapped, they're there at once; and a story's first
  //  highlight starts when your finger touches its cover)
  var rollT = 0;
  function roll() {
    clearInterval(rollT); var n = 0, c = navigator.connection || {}; if (c.saveData || /2g/.test(c.effectiveType || "")) return;
    var tick = function () {
      if (gAt >= 0) return clearInterval(rollT); ++n; if (document.hidden || !stories.length || !playsIn && n < 9) return;
      // (one player, not four: every YouTube player is a page of its own, and four of them under the home page made the phone slow
      //  and, when it ran out of room, start the app over. It rests while the stories' row is off the screen)
      var row = $("#stories").getBoundingClientRect(), now = performance.now(), a = F[cf]; if (current !== "home" || row.bottom < 0) { all(function (q) { if (q.state === 1) ytCmd(q, "pauseVideo"); }); return; }
      SL = stories.slice(); var A = want(a, 0, firstOf(0)); if (A && A.on1 && SL[1] && n > 8) want(F[1 - cf], 1, firstOf(1));
      all(function (q) { wake(q, now); if (q.key) idle(q); });
    }; rollT = setInterval(tick, 500); tick();
  }
  function warmUp() { ["https://www.youtube.com", "https://i.ytimg.com", "https://www.google.com"].forEach(function (u) { var l = document.createElement("link"); l.rel = "preconnect"; l.href = u; document.head.appendChild(l); }); roll(); }
  function far(q) { return gAt < 0 || q.F !== F[cf] ? 0.9 : 2.6; }                      // (how far a waiting one plays before it stands still)
  function idle(q) { if (q.it.seg && !ROLLS) { if (!q.parked && q.state === 1 && q.on1 && tNow(q) > far(q)) park(q); } else if (q.state === 1 && q.on1 && tNow(q) > (q.it.seg ? 2.6 : Math.min(3, 0.35 * (q.dur || 9)))) again(q); }
  // (asked to play and didn't: asked again; still nothing after five seconds: loaded afresh, once)
  function wake(P, now) {
    if (!P.key || P.parked || froze && froze.P === P || P.state === 1) { P.fine = now; return; } var since = now - Math.max(P.born, P.fine || 0);
    if (P.ready && since > 1200 && now - (P.nudge || 0) > 1200) { P.nudge = now; ytCmd(P, "playVideo"); }
    if (since > 5000 && !P.again) { P.again = 1; P.fine = now; P.ready = false; P.in = !P.it.seg; P.f.src = srcOf(P.vid, t0(P)) + "&r=1"; P.has = P.vid; }
  }
  // the one you're watching must be moving, whatever the phone thinks of it: asked again, muted (a phone never refuses that);
  // then loaded afresh, which starts by itself; then shown with YouTube's own play button, for your finger
  function hands(P, yes) { P.hands = yes; if (P.f) P.f.classList.toggle("hands", yes); }
  function freshen(P, now) { if (P.resAt != null) { P.base = (P.it.seg ? P.it.s : 0) + P.resAt + 0.4; P.off = P.resAt + 0.4; } P.tries++; P.fresh = P.born = P.fine = now; P.ready = false; P.in = false; P.ct = null; P.state = -1; P.on1 = 0; P.moves = 0; P.loud = 0; P.sk = false; P.parked = false; P.first = null; P.has = P.vid; P.in = !P.it.seg; P.f.src = srcOf(P.vid, t0(P)) + "&r=" + P.tries; }
  function guard(P, now) {
    if (held || froze || turning || document.hidden || !P.key || P.late) return;
    var still = now - Math.max(curAt, P.mv || 0, P.fresh || 0);
    if (still > 800 && P.ready && now - (P.nudge || 0) > 800) { P.nudge = now; if (P.loud && now - P.loud < 2500) quiet(); P.loud = 0; ytCmd(P, "mute"); ytCmd(P, "playVideo"); }
    if (still > (P.fresh ? 4500 : 2000) && P.tries < 3) freshen(P, now);
    if (now - curAt > 7000 && still > 2500 && !P.hands) { if (!on(P)) reveal(P); hands(P, true); }
    if (soundOn && !P.loud && P.seen && P.moves > 1 && now - P.mv < 700) { P.loud = now; ytCmd(P, "unMute"); }
  }
  // (sound made it stop: this phone wants a tap for that. It plays on without, and the Sound button is there)
  function quiet() { soundOn = false; F.forEach(function (f) { f.el.querySelector(".st-snd").hidden = false; }); }
  addEventListener("message", function (e) {
    if (!/youtube/.test(e.origin)) return;
    var P = null; all(function (q) { if (q.f.contentWindow === e.source) P = q; }); if (!P) return;
    var d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; }
    if (!d) return;
    if (d.event === "onError") { if (P.it && P.key) { P.it.bad = 1; if (isCur(P)) step(1); else P.key = ""; } return; }        // (it was taken down: on to the next)
    var inf = d.info || {}, now = performance.now();
    if (d.event === "onStateChange" && typeof d.info === "number") inf = { playerState: d.info };
    if (!P.ready) { P.ready = true; ytCmd(P, "mute"); if (P.key && (P.late || P.has !== P.vid)) start(P); }
    if (!P.key) { if (inf.playerState === 1) ytCmd(P, "pauseVideo"); return; }                                       // (nobody's watching)
    if (inf.videoData && inf.videoData.video_id && inf.videoData.video_id !== P.vid) return;                         // (still speaking of the video before)
    if (typeof inf.playbackRate === "number") P.rate = inf.playbackRate;
    if (!P.it.seg && typeof inf.duration === "number" && inf.duration > 0) P.dur = inf.duration;
    if (typeof inf.playerState === "number") P.raw = inf.playerState;
    var ct = inf.currentTime, was = P.state;
    // (a player that stays on the same video first tells where it was: not listened to until it's at this play)
    if (!P.in) { if (typeof ct !== "number" || ct < P.base - 1.6 || ct > P.base + (P.it.seg ? P.dur : 4)) return; P.in = true; inf = { currentTime: ct, playerState: P.raw }; P.first = ct; }
    if (typeof ct === "number") { if (P.ct != null && ct > P.ct + 0.02 && ct < P.ct + 3) { P.mv = now; P.moves = (P.moves || 0) + 1; if (P.hands) hands(P, false); } P.ct = ct; P.t = ct - P.base + P.off; P.at = now; if (P.first == null) P.first = ct; }
    if (typeof inf.playerState === "number") P.state = P.parked && inf.playerState !== 1 ? 2 : inf.playerState;
    if (P.parked) { if (P.state === 1) { P.state = 2; if (now - P.at > 400) { P.at = now; ytCmd(P, "pauseVideo"); } } return; }
    if (P.state !== 1 && P.raw !== 2 && typeof ct === "number" && P.first != null && ct > P.first + 0.25 && !(froze && froze.P === P)) P.state = 1;       // (it says nothing when a jump needed no loading: but it's moving)
    if (P.state === 1 && was !== 1) {
      P.first = null; if (!P.on1 || P.sk) { P.on1 = now; P.sk = false; }
      if (isCur(P)) { if (good(P)) live(P); else rate(P, P.it.seg || on(P) ? 1 : SLOW); } else { rate(P, SLOW); if (P.F !== F[cf] && P.F.key === P.key && P.it.seg) reveal(P); }
    }
    if (P.state === 0) { if (isCur(P)) step(1); else again(P); }
    if ((P.state === 2 || P.state === 5) && !(froze && froze.P === P) && now - (P.nudge || 0) > (isCur(P) ? 500 : 2500)) {
      P.nudge = now; if (isCur(P) && P.loud && now - P.loud < 1500) { quiet(); ytCmd(P, "mute"); } ytCmd(P, "playVideo");
    }
  });
  function again(P) { P.base = P.it.seg ? P.it.s : 0; P.off = 0; P.resAt = null; P.t = 0; P.at = performance.now(); P.sk = true; P.first = null; P.on1 = P.on1 ? P.at : 0; ytCmd(P, "seekTo", [t0(P), true]); ytCmd(P, "playVideo"); }
  function reveal(P) { P.F.P.forEach(function (q) { if (q !== P && on(q)) { q.f.classList.remove("on"); ytCmd(q, "mute"); } }); P.f.classList.add("on"); P.F.v.classList.add("live"); }
  // the one you're watching now
  function live(P) {
    if (!isCur(P)) return; unpark(P); rate(P, 1); P.seen = true; P.loud = 0;
    if (!on(P)) P.x = null; reveal(P); around();
  }
  // what comes next, made ready: the next highlight on this side, the next game on the other
  function around() {
    clearTimeout(aroundT); var g = gAt, c = iAt;
    aroundT = setTimeout(function () {
      if (gAt !== g || iAt !== c) return; if (clip(g, c + 1)) want(F[cf], g, c + 1); [nextOf(g, c), clip(g, c + 2) ? [g, c + 2] : null, SL[g + 1] ? [g + 1, firstOf(g + 1)] : null].forEach(function (o) { var q = o && clip(o[0], o[1]); if (q) fetchPic(pic(q)); });
      aroundT = setTimeout(function () { if (gAt === g && iAt === c && !turning && SL[g + 1]) side(g + 1); }, 700);
    }, 60);
  }
  // hold: the picture stands still. Let go: it goes on from there, at once. (Unheard for a moment: a phone may refuse to start a
  // video that has its sound on, and that left it standing. The sound comes back as soon as it moves)
  function freeze() { var P = nowP(); if (!P || !on(P) || P.state !== 1) return; froze = { P: P, t: tNow(P) }; ytCmd(P, "mute"); ytCmd(P, "pauseVideo"); }
  function thaw() {
    if (!froze) return; var P = froze.P, t = froze.t, n = performance.now(); froze = null; if (!isCur(P)) return;
    P.resAt = t; P.state = 3; P.raw = 3; P.t = t; P.at = P.on1 = P.mv = P.nudge = n; P.sk = true; P.loud = 0; P.moves = 0; P.again = 0; P.tries = 0;
    var go = function () { ytCmd(P, "mute"); ytCmd(P, "playVideo"); }, k = P.key, w = P.ct; go();
    [160, 420, 800].forEach(function (ms) { setTimeout(function () { if (P.key === k && isCur(P) && !froze && !held && P.ct === w) go(); }, ms); });
    // (still standing: that very moment is loaded afresh, which starts by itself)
    setTimeout(function () { if (P.key === k && isCur(P) && !froze && !held && P.ct === w) freshen(P, performance.now()); }, 1400);
  }
  // what you see the instant you tap, until the play moves (most of a second when it wasn't ready): the game itself, a picture
  // from that same video, already drifting as the camera does. An upright clip: its own picture
  function pic(it) { return "https://i.ytimg.com/vi/" + encodeURIComponent(vidOf(it)) + (it.seg ? "/maxres" + (1 + Math.round(it.s / 7) % 3) + ".jpg" : "/oar2.jpg"); }
  var had = {}; function fetchPic(u) { if (!u || had[u]) return; had[u] = new Image(); had[u].src = u; }
  function tiny(it) { return it.seg ? pic(it).replace("maxres", "mq") : ""; }
  function ago(at) { var m = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 60000)); return m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d"; }
  // a side's names, bars and words, for a game and one of its highlights
  function paint(f, gi, c) {
    var s = SL[gi], it = clip(gi, c), box = f.el, g = null, a = s.a || (it.t || [])[0], h = s.h || (it.t || [])[1], n = s.c.length;
    (L ? L.games() : []).forEach(function (x) { if (x.id === (it.g || s.id)) g = x; });
    var score = g && (g.final || g.live) ? " " + g.away.score + "-" + g.home.score : "";
    box.querySelector(".story-who").innerHTML = (a ? '<img alt="" src="' + esc(B.logo(a)) + '"><span>' + esc(a + " @ " + h + score) : '<span>Top plays') + (it.at ? " <small>" + ago(it.at) + "</small>" : "") + "</span>" + (h ? '<img alt="" src="' + esc(B.logo(h)) + '">' : "");
    box.style.setProperty("--ca", (B.colors && B.colors[a]) || "#2a2618"); box.style.setProperty("--ch", (B.colors && B.colors[h]) || "#2a2618");
    var el = box.querySelector(".story-bars"); if (el.children.length !== n) el.innerHTML = new Array(n + 1).join("<i><b></b></i>");
    for (var j = 0; j < n; j++) { var b = el.children[j].firstChild; b._v = "scaleX(" + (j < c ? 1 : 0) + ")"; b.style.transform = b._v; }
    box.querySelector(".story-n").textContent = n > 1 ? (c + 1) + " / " + n : "";
    box.querySelector(".story-foot").innerHTML = '<div class="st-cap"><span class="st-k">' + esc(it.k) + "</span>" + (it.w ? "<b>" + esc(it.w) + "</b>" : "") + (it.q ? "<small>" + esc(it.q) + "</small>" : "") + "</div>" + (g ? '<button class="chip" type="button" data-to-game="' + g.id + '">See the game windows</button>' : "");
    box.querySelector(".st-snd").hidden = soundOn;
    f.v.classList.toggle("up", !it.seg);
    var ph = '<i class="st-pic" style="background-image:url(&quot;' + pic(it) + '&quot;)' + (tiny(it) ? ",url(&quot;" + tiny(it) + "&quot;)" : "") + '"></i>'; if (f._ph !== ph) { f._ph = ph; if (!f.ph) { f.ph = document.createElement("span"); f.v.insertBefore(f.ph, f.v.firstChild); } f.ph.innerHTML = ph; }
    f.v.style.backgroundImage = "none"; var vs = 1 || !a ? "" : '<img alt="" src="' + esc(B.logo(a)) + '"><img alt="" src="' + esc(B.logo(h)) + '">'; if (f.vs._h !== vs) { f.vs._h = vs; f.vs.innerHTML = vs; }
  }
  var barT = 0;
  function bars() {
    storyRaf = 0; if (gAt < 0) return; var P = nowP(), now = performance.now(), dt = Math.min(0.1, (now - barT) / 1000),  el = F[cf].el.querySelector(".story-bars");
    if (P) {
      var t = tNow(P), up = on(P);
      if (up && P.seen && P.dur && P.state === 1 && !held && !froze && !turning && t >= P.dur - 0.3) { step(1); storyRaf = storyRaf || requestAnimationFrame(bars); return; }       // (gone before YouTube's end screen comes)
      var b = el.children[iAt] && el.children[iAt].firstChild, v = "scaleX(" + (up && P.dur ? Math.max(0, Math.min(1, t / P.dur)) : 0).toFixed(4) + ")"; if (b && b._v !== v) { b._v = v; b.style.transform = v; }
      if ((!up || !P.seen) && !turning && good(P)) live(P);
      guard(P, now);
    }
    F.forEach(function (f) { var q = shown(f), m = !!q && !q.it.seg && !clean(q); if (f.mk !== m) { f.mk = m; f.v.classList.toggle("mark", m); } });
    all(function (q) { if (q !== P) wake(q, now); if (q !== P && q.key && !(froze && froze.P === q)) idle(q); if (q.g && q.it && (on(q) || !q.x)) pan(q, dt); });
    barT = now; storyRaf = requestAnimationFrame(bars);
  }
  function show(g, c, dir) {
    var first = gAt < 0, it = clip(g, c); if (!it) return;
    if (it.bad) { gAt = g; iAt = c; var o = dir < 0 ? prevOf(g, c) : nextOf(g, c); if (o) show(o[0], o[1], dir); else closeStory(); return; }
    if (first && slot(F[1 - cf], g, c)) { cf = 1 - cf; flat(); }
    gAt = g; iAt = c; froze = null; var f = F[cf], was = shown(f);
    $("#story").hidden = false; document.body.classList.add("story-on");
    if (first) setTimeout(function () { if (gAt >= 0) document.documentElement.classList.add("ba-behind"); }, 450);     // (then everything under the story stands still, once the story is up: app.css)
    if (first && window.BAMini && BAMini.vid()) BAMini.close();
    setTimeout(function () { var o = get("seenC", {}); o[it.id] = 1; put("seenC", o); }, 400);
    var q0 = slot(f, g, c), P = null; if (was && was.ready && was.has === vidOf(it) && it.seg && !(q0 && (q0 === was || q0.on1))) { if (q0) q0.key = ""; P = aim(was, g, c); } else P = want(f, g, c);
    f.key = keyOf(g, c); paint(f, g, c);
    if (was && was !== P) ytCmd(was, "mute");
    if (was && was.it && was.it.g !== it.g || was && !it.seg && was !== P) { was.f.classList.remove("on"); f.v.classList.remove("live"); }          // (in the same game, the last play stays until the next one moves)
    curAt = performance.now(); if (P && P === was && P.seen) { again(P); P.x = null; } else if (P && good(P)) live(P); else if (P) { ytCmd(P, "playVideo"); if (it.seg) rate(P, 1); }
    if (!storyRaf) storyRaf = requestAnimationFrame(bars);
  }
  // ---- from game to game: a cube that turns under your finger. The other side is the next game itself, its video playing.
  function side(g) { var f = F[1 - cf], c = firstOf(g), k = keyOf(g, c); if (f.key !== k) { f.key = k; var s = shown(f); if (s && s.key !== k) { s.f.classList.remove("on"); f.v.classList.remove("live"); } paint(f, g, c); } var P = want(f, g, c); if (P && !on(P) && good(P)) reveal(P); return c; }
  function angle(x) {                                          // x: -1 (the next game is here) .. 0 .. 1 (the last one is)
    var R = innerWidth / 2, d = x < 0 ? 90 : -90, a = x * 90, A = F[cf], Z = F[1 - cf], T = function (y) { return "translateZ(" + -R + "px) rotateY(" + y.toFixed(3) + "deg) translateZ(" + R + "px)"; };
    A.el.style.transform = T(a); Z.el.style.transform = T(a + d); A.sh.style.opacity = Math.min(0.6, Math.abs(x) * 0.7); Z.sh.style.opacity = Math.min(0.6, (1 - Math.abs(x)) * 0.7);
  }
  function ease(T) { F.forEach(function (f) { f.el.style.transition = T ? "transform" + T : "none"; f.sh.style.transition = T ? "opacity" + T : "none"; }); }
  // (turned by the phone's own compositor, not frame by frame from here: it stays smooth whatever else is going on)
  function glide(x, ms, then) { F[0].el.getBoundingClientRect(); ease(" " + ms + "ms cubic-bezier(.22,.7,.25,1)"); angle(x); setTimeout(then, ms + 16); }
  function flat() { ease(""); F.forEach(function (f, i) { f.el.style.transform = ""; f.sh.style.opacity = 0; f.el.classList.toggle("cur", i === cf); }); $("#story").classList.remove("turning"); turning = false; }
  function face(d) { var g = gAt + d; if (!SL[g]) return false; side(g); $("#story").classList.add("turning"); return true; }
  // from: how far it's turned already; d: to the next game (1), or the last (-1)
  function turn(d, from) {
    var g = gAt + d, a = from || 0, to = -d; if (!SL[g]) { if (d > 0) closeStory(); else unturn(a); return; }
    face(d); clearTimeout(aroundT); turning = true; var N = shown(F[1 - cf]); if (N && N.it.seg) { unpark(N); rate(N, 1); } var P0 = nowP(); if (P0) ytCmd(P0, "mute"); angle(a);
    glide(to, Math.round(Math.max(200, 420 * Math.abs(to - a))), function () { if (gAt < 0) return flat(); var c = +F[1 - cf].key.split(":")[1] || 0; cf = 1 - cf; flat(); show(g, c, d); });
  }
  function unturn(a) { turning = true; angle(a); glide(0, 240, function () { flat(); if (gAt >= 0) around(); }); }
  function step(d) {
    if (turning) return; var o = d > 0 ? nextOf(gAt, iAt) : prevOf(gAt, iAt);
    if (o && o[0] !== gAt) return turn(d, 0);
    if (o) show(o[0], o[1], d); else if (d > 0) closeStory(); else show(gAt, iAt, 0);
  }
  function startStories(i) { clearInterval(rollT); SL = stories.slice(); show(i, firstOf(i), 0); }
  function closeStory() {
    $("#story").hidden = true; document.body.classList.remove("story-on"); document.documentElement.classList.remove("ba-behind"); document.dispatchEvent(new Event("ba:back")); gAt = -1; held = false; froze = null; $("#story").classList.remove("held");
    clearTimeout(aroundT); flat(); restAll(); spare(); SL = []; storyKey = ""; drawStories(); setTimeout(function () { if (gAt < 0) roll(); }, 900);
  }
  $("#story").addEventListener("click", function (e) {
    if (e.target.closest(".story-x")) return closeStory();
    if (e.target.closest(".st-snd")) { e.stopPropagation(); soundOn = true; var P = nowP(); if (P) { ytCmd(P, "unMute"); ytCmd(P, "playVideo"); } F.forEach(function (f) { f.el.querySelector(".st-snd").hidden = true; }); return; }
    var b = e.target.closest("[data-to-game]"); if (!b) return; var id = b.getAttribute("data-to-game");
    closeStory(); if (L) L.select(id); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 60);
  });
  // (a finger on a story's cover: its first highlight starts loading before the tap has finished)
  $("#stories").addEventListener("pointerdown", function (e) {
    var c = e.target.closest("[data-story]"); if (!c || gAt >= 0) return; var i = +c.getAttribute("data-story"); SL = stories.slice(); if (!SL[i]) return;
    var k = firstOf(i), q = slot(F[0], i, k) || slot(F[1], i, k); if (!q || q.it.id !== SL[i].c[k].id) want(F[cf], i, k);
  });
  ["l", "r"].forEach(function (k) {
    var b = document.createElement("button"); b.type = "button"; b.className = "st-ar " + k; b.setAttribute("aria-label", k === "l" ? "Last highlight" : "Next highlight"); b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + (k === "l" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") + '"/></svg>';
    b.addEventListener("click", function (e) { e.stopPropagation(); step(k === "l" ? -1 : 1); }); $("#story").appendChild(b);
  });
  document.addEventListener("keydown", function (e) { if (gAt < 0) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); } else if (e.key === "Escape") closeStory(); });
  (function gestures() {                                     // tap, hold, swipe -- as on Instagram
    var el = $("#story"), x0 = null, y0 = 0, hold = null, drag = 0, vx = 0, lx = 0, lt = 0, X = 0, raf = 0;
    var ok = function () { if (drag && SL[gAt + drag]) return true; return false; };
    el.addEventListener("pointermove", function (e) {
      if (x0 == null || turning) return; var dx = e.clientX - x0, dy = e.clientY - y0, n = performance.now();
      if (!drag) { if (held || Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 1.2) return; clearTimeout(hold); lx = e.clientX; lt = n; x0 += dx > 0 ? 8 : -8; dx = e.clientX - x0; try { el.setPointerCapture(e.pointerId); } catch (er) {} }
      if (n > lt) { vx = 0.6 * vx + 0.4 * (e.clientX - lx) / (n - lt); lx = e.clientX; lt = n; }
      var d = dx < 0 ? 1 : -1; if (d !== drag) { drag = d; clearTimeout(aroundT); if (!face(d)) el.classList.add("turning"); }
      X = Math.max(-1, Math.min(1, dx / innerWidth)) * (ok() ? 1 : 0.18); if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (drag && !turning) angle(X); });
    });
    el.addEventListener("pointerdown", function (e) {
      if (turning || e.target.closest("button, a")) return; drag = 0; vx = 0; x0 = e.clientX; y0 = e.clientY;
      hold = setTimeout(function () { held = true; freeze(); el.classList.add("held"); }, 200);
    });
    function up(e, cancel) {
      if (x0 == null) return; clearTimeout(hold); var dx = e.clientX - x0, dy = e.clientY - y0, wasHeld = held; x0 = null;
      if (drag) { var d = drag, has = ok(), x = Math.max(-1, Math.min(1, dx / innerWidth)) * (has ? 1 : 0.18), go = Math.abs(dx) > innerWidth * 0.28 || Math.abs(vx) > 0.35 && vx * dx > 0; drag = 0; if (!has) { if (d > 0 && go) return closeStory(); return unturn(x); } if (go) { hap(); return turn(d, x); } return unturn(x); }
      if (wasHeld) { held = false; thaw(); el.classList.remove("held"); }
      if (cancel) return;
      if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { closeStory(); return; }
      if (wasHeld || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
      hap(); var r = F[cf].v.getBoundingClientRect(), third = r.width > 0 ? r.left + r.width * 0.36 : innerWidth * 0.36;
      step(e.clientX < third ? -1 : 1);                       // (the left third: the one before; the rest: the next)
    }
    el.addEventListener("pointerup", function (e) { up(e, false); });
    ["touchend", "touchcancel", "blur"].forEach(function (ev) { addEventListener(ev, function () { setTimeout(function () { if (!held) return; held = false; x0 = null; thaw(); el.classList.remove("held"); }, 30); }, true); });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    el.addEventListener("pointercancel", function (e) { up(e, true); });
  })();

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
    f.setAttribute("data-fit", ""); f.setAttribute("data-tab", "me"); f.title = "Profile";
    f.setAttribute("allow", "clipboard-write; web-share");
    f.src = meRoot(); box.appendChild(f);
  }
  // the last tab is your profile (its "Edit profile" opens the Account page). Signed out, or no @username yet: the Account
  // page, where you sign in and pick one; the profile opens by itself once you have
  function meName() { var A = window.BAAccount; try { return A && A.user && A.user() && A.username && A.username() || ""; } catch (e) { return ""; } }
  function meRoot() { var u = meName(); return u ? "/profile.html?u=" + encodeURIComponent(u) : ROOT.me; }
  function isMeRoot(here) {
    var u = new URL(here, location.origin), me = meName();
    return me ? /^\/profile(\.html)?$/.test(u.pathname) && (u.searchParams.get("u") || "").toLowerCase() === me.toLowerCase() : ROOTS.me.test(u.pathname);
  }
  var meWas = null;
  function meChanged() {
    var u = meName(); if (u === meWas) return; var first = meWas === null; meWas = u;
    var f = $("#me-frame iframe"); if (!f || first && !u) return;
    stacks.me = []; navFrame("me", meRoot(), true); updateTopLeft();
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
