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
  var S = { accent: get("accent", 0), accHex: get("accHex", "#4FA3FF"), wall: get("wall", "plain"), tilt: get("tilt", true), hap: get("hap", true), splash: get("splash", true),
            alerts: get("alerts", true), bubble: get("bubble", true),
            teams: get("teams", []), name: get("name", ""), widgets: get("widgets", ["live", "next", "form", "cooking", "hl", "race", "points", "daily"]), noauto: get("noauto", false) };
  (function () { var i = S.widgets.indexOf("news"); if (i >= 0) { S.widgets.splice(i, 1, "injuries", "wire"); put("widgets", S.widgets); } })();   // (the first draft's "news")
  if (get("floor", null) && !get("wall", null)) S.wall = get("floor") === "walnut" ? "parquet" : get("floor") === "plain" ? "plain" : "logo";   // (the first draft's setting)
  if (S.wall === "walnut" || S.wall === "carbon") { S.wall = "parquet"; put("wall", S.wall); }                // (wallpapers since taken out)
  if (S.wall === "honeycomb") { S.wall = "plain"; put("wall", S.wall); }
  if (!get("wall2", 0)) { put("wall2", 1); S.wall = "plain"; put("wall", S.wall); }                        // (Plain is where everyone starts now; picked again, any other stays)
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
  var wall = window.BAWall ? window.BAWall.start($("#wall"), { kind: S.wall }) : null;
  applyAccent();
  var T = { tx: 0, ty: 0, x: 0, y: 0, b0: null, css: [9, 9], cssAt: 0, busy: -999 };
  ["scroll", "touchstart", "touchmove"].forEach(function (ev) { addEventListener(ev, function () { T.busy = performance.now(); }, { passive: true, capture: true }); });
  function clamp(v) { return Math.max(-1, Math.min(1, v)); }
  function onOrient(e) {
    if (!S.tilt || e.beta == null) return;
    T.last = performance.now();
    if (T.b0 == null) T.b0 = e.beta;
    T.b0 += (e.beta - T.b0) * 0.006;                       // (however the phone is held counts as level, and it follows a new hold)
    T.tx = clamp((e.gamma || 0) / 24); T.ty = clamp((e.beta - T.b0) / 24); move();
  }
  addEventListener("mousemove", function (e) {             // (a computer: the mouse tilts it)
    if (!S.tilt || (window.matchMedia && matchMedia("(hover: none)").matches)) return;
    T.tx = clamp((e.clientX / innerWidth - 0.5) * 2); T.ty = clamp((e.clientY / innerHeight - 0.5) * 2); move();
  });
  // (works only while the phone is actually being tilted, and not at all under a story, a reel, the radio or another screen)
  function away() { var c = document.documentElement.className; return document.hidden || c.indexOf("br-open") >= 0 || c.indexOf("ba-behind") >= 0 || document.body.className.indexOf("story-on") >= 0; }
  function move() { if (T.on || away() || Math.abs(T.tx - T.x) < 0.02 && Math.abs(T.ty - T.y) < 0.02) return; T.on = true; requestAnimationFrame(loop); }
  function loop() {
    var tx = S.tilt ? T.tx : 0, ty = S.tilt ? T.ty : 0, now = performance.now();
    T.x += (tx - T.x) * 0.14; T.y += (ty - T.y) * 0.14; if (away()) { T.on = false; return; }
    if (wall && now - T.busy > 200) wall.tilt(T.x);
    // (the gold's shine, everywhere. Moving it makes the phone work the whole page out again: once the tilt has settled in a new place, not on the way)
    var still = Math.abs(tx - T.x) < 0.01 && Math.abs(ty - T.y) < 0.01;
    if ((still || now - T.cssAt > 900) && now - T.cssAt > 330 && now - T.busy > 400 && (Math.abs(T.x - T.css[0]) > 0.12 || Math.abs(T.y - T.css[1]) > 0.12)) {
      T.css = [T.x, T.y]; T.cssAt = now;
      var r = document.documentElement.style; r.setProperty("--tx", T.x.toFixed(2)); r.setProperty("--ty", T.y.toFixed(2));
    }
    if (still) { T.on = false; return; } requestAnimationFrame(loop);
  }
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
  // ------------------------------------------------------------ a reel, in the app's own page
  // Everything else is put away first, the stories' players let go, so the phone's memory is the reel's; it plays where the stories play, with
  // the same player. Closed: the app is where it was, and nothing is loaded again. Should the phone shut it all down in the middle, the
  // reel comes back by itself (the head of ba-app/index.html, reel.html)
  var reelEl = null, reelT = 0, reelY = 0;
  function reelAt() { try { sessionStorage.setItem("ba:rl", String(Date.now())); } catch (e) {} }
  BAApp.reel = function (top) {
    if (reelEl) return; var R = window.BAReel, q = {}; try { q = JSON.parse(sessionStorage.getItem("ba:reel")) || {}; } catch (e) {} if (!R) { location.assign("/reel.html"); return; }
    clearInterval(homeT); F.forEach(function (f) { gone(f); f.key = f.id = ""; f.v.classList.remove("live"); }); if (window.BAMini && BAMini.vid && BAMini.vid()) BAMini.close();
    reelY = top != null ? top : scrollY; var el = reelEl = document.createElement("div"), pg = window.BA_REEL_PAGE = { again: 0, leave: BAApp.reelOff, shown: function () { el.style.display = "none"; }, done: function () {} }; el.className = "reel-in";
    el.innerHTML = '<img alt="" hidden><b></b><i></i><span>Generating</span><button type="button">Cancel</button>'; el.querySelector("button").addEventListener("click", BAApp.reelOff); document.body.appendChild(el);
    document.documentElement.classList.add("ba-behind"); reelAt(); reelT = setInterval(reelAt, 2000);
    R.page(function (x, p) {
      if (x) { var im = el.querySelector("img"), g = q.g; el.querySelector("b").textContent = x.name; im.src = x.kind === "team" ? g[x.side].logo : x.p.img || "https://a.espncdn.com/i/headshots/nba/players/full/" + x.id + ".png"; im.className = x.kind === "team" ? "logo" : ""; im.hidden = false; }
      if (p != null) { el.querySelector("i").style.setProperty("--p", p + "%"); el.querySelector("span").textContent = "Generating " + p + "%"; }
    }).catch(function () { if (pg.gone) return; el.style.display = ""; el.querySelector("span").textContent = "This reel couldn\u2019t be made. Go back and pick another game."; el.querySelector("button").textContent = "Back"; });
  };
  BAApp.reelOff = function () {
    if (!reelEl) return; var el = reelEl; reelEl = null; clearInterval(reelT); try { sessionStorage.removeItem("ba:rl"); sessionStorage.removeItem("ba:reel"); } catch (e) {}
    if (window.BA_REEL_PAGE) window.BA_REEL_PAGE.gone = true; window.BA_REEL_PAGE = null;
    [].forEach.call(document.querySelectorAll(".rg-watch"), function (w) { var x = w._off; if (x) x(); else w.remove(); }); if (window.BAReel && BAReel.off) BAReel.off();
    document.documentElement.classList.remove("ba-behind", "rg-up"); el.remove(); scrollTo(0, reelY); setTimeout(function () { scrollTo(0, reelY); document.dispatchEvent(new Event("ba:back")); }, 60); setTimeout(function () { if (gAt < 0 && !reelEl) roll(); }, 2500);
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
      .then(function (d) { CL = (d && d.items) || []; drawStories(); calmly(loadPlays, 50); calmly(warmUp, 300); }).catch(function () {});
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
      var one = function () { var id = next.shift(); if (!id) return; return j(kept[G[id].id], null).then(function (ix) { var c = ix && bestOf(ix, id, G[id]); if (c && c.length) { PLAYS[id] = c; got(); } if (!--left) { playsIn = 1; put("plays3", keepPlays()); } return one(); }); };
      for (var n = 0; n < 5; n++) one();
    }).catch(function () {});
  }
  // (nothing heavy starts while the opening is still on the screen)
  function calmly(f, ms) { var n = 0; (function look() { if (document.querySelector(".ba-open") && n++ < 60) return setTimeout(look, 120); setTimeout(f, ms); })(); }
  function keepPlays() { var o = {}; Object.keys(PLAYS).sort(function (a, b) { return PLAYS[a][0].at < PLAYS[b][0].at ? 1 : -1; }).slice(0, 18).forEach(function (id) { o[id] = PLAYS[id]; }); return o; }
  (function () { var o = get("plays3", null), old = Date.now() - 6 * 864e5; if (o) Object.keys(o).forEach(function (id) { var c = o[id]; if (c && c.length && c[0].seg && Date.parse(c[0].at) > old) { PLAYS[id] = c; playsIn = 1; } }); })();
  // (each arena's scorer writes a play down a little sooner or later: measured, the same as in assets/reel-generator.js)
  var ARENA = { CHA: [0.4, 1.3], WAS: [-2, 0.5], UTA: [0, 1], OKC: [-0.1, 0.9], MIL: [-0.3, 0.8], HOU: [-0.4, 0.8], NOP: [-0.6, 0.7], PHX: [-0.9, 0.6], TOR: [-1, 0.6] };
  function bestOf(ix, id, G) {
    var side = null, W = { oop: 9, dunk: 8, "3": 6, blk: 5.5, lay: 4, stl: 3, "2": 4 }, t = (G.teams || []).map(function (x) { return { NY: "NYK", SA: "SAS", GS: "GSW", NO: "NOP", WSH: "WAS", UTAH: "UTA" }[x] || x; }), d = String(G.day || ""), at = d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) + "T23:59Z" : "", seenP = {};
    (ix.plays || []).forEach(function (p) { var m = /^side:([LR])$/.exec(p.x || ""); if (m) side = m[1]; });
    var L = (ix.plays || []).filter(function (p) { return p.p && p.p[0] && W[p.k] && Math.abs(p.e - p.s - 10) < 0.06; }).map(function (p) {
      var ft = +(/(\d+)-foot/.exec(p.x || "") || [])[1] || 0, late = (p.per || 1) >= 4 ? (/^(\d+):/.test(p.clk) && +p.clk.split(":")[0] >= 4 ? 1 : 3) : 0, blk = p.k === "blk" ? p.p.filter(function (q) { return (p.x || "").indexOf(q[1]) === 0 || / blocks/.test(p.x || "") && (p.x || "").indexOf(q[1] + " blocks") >= 0; })[0] : null, home = p.tm && p.tm === (G.teams || [])[1];
      // (the end of a quarter: the clock stops on a basket, so its moment in the video is only known roughly: it starts earlier)
      var cm = /^(\d+):(\d+)/.exec(p.clk || ""), cs = cm ? +cm[1] * 60 + +cm[2] : parseFloat(p.clk) || 0, slow = (p.per || 1) >= 4 ? cs <= 121 : cs <= 61;
      var L1 = side && p.per ? (home === (side === "L")) !== (p.per > 2) : null;          // (true: this team shoots at the left basket)
var far3 = p.k === "3", far = ft || (/^(dunk|oop|lay)$/.test(p.k) ? 2 : far3 ? 25 : 12), old = p.s + 5.5 + (far3 ? 1.3 : p.k === "blk" || p.k === "stl" ? 0 : 0.4), A = ARENA[t[1]] || [-0.4, 0.8], hitAt = p.k === "blk" || p.k === "stl" ? old : p.s + 5.5 + A[far3 ? 1 : 0], S0 = Math.max(0, hitAt - (slow ? 8.2 : 5.3));
      return { id: ix.vid + "@" + p.s, v: ix.vid, seg: 1, s: S0, e: p.k === "blk" || p.k === "stl" ? hitAt + 2.4 : Math.min(old + 1.25, hitAt + 1.9), hit: hitAt - S0, k: KINDS[p.k], w: (blk || p.p[0])[1], pid: (blk || p.p[0])[0], q: (p.per > 4 ? "OT" : "Q" + p.per) + " \u00b7 " + p.clk, tm: p.tm, at: at, g: id, t: t, to: L1 == null ? 0 : L1 ? -1 : 1, ft: far,
        cl: far3 ? "3" : far > 8 ? "m" : "c", tm0: ((p.per || 1) <= 4 ? (p.per || 1) * 720 : 2880 + (p.per - 4) * 300) - cs, dp: far3 ? (far <= 23 ? 7 : far <= 24 ? 13 : 20) : far > 8 ? far * 0.72 : Math.max(1, far * 0.8), sc: W[p.k] + late + (ft > 27 ? 2.5 : 0) };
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
    // (only the games' own highlight videos: a dozen or two highlights a game, and wide, so that nothing of YouTube's is ever in the
    //  frame. The upright clips can only be shown with YouTube's button on them: a game still to be read shows its score instead)
    Object.keys(PLAYS).forEach(function (id) { if (PLAYS[id].length >= 5) by[id] = PLAYS[id]; });
    Object.keys(by).forEach(function (id) {
      var c = by[id].slice().sort(function (x, y) { return x.s - y.s; });
      list.push({ id: id, g: day[id], a: c[0].t[0], h: c[0].t[1], c: c, when: c.reduce(function (m, x) { return x.at > m ? x.at : m; }, "") });
    });
    list.sort(function (x, y) { return y.when < x.when ? -1 : 1; });
    // (top plays: the best of the last two nights' games, a game at a time)
    var nights = {}, ids = Object.keys(PLAYS).filter(function (id) { return PLAYS[id].length >= 5 && PLAYS[id][0].at; }).sort(function (x, y) { return PLAYS[x][0].at < PLAYS[y][0].at ? 1 : -1; }); ids = ids.filter(function (id) { var d = PLAYS[id][0].at.slice(0, 10); if (Object.keys(nights).length >= 2 && !nights[d]) return false; nights[d] = 1; return true; });
    top = []; ids.forEach(function (id) { PLAYS[id].slice().sort(function (x, y) { return y.sc - x.sc; }).slice(0, 4).forEach(function (x) { top.push(x); }); });
    top = top.sort(function (x, y) { return y.sc - x.sc; }).slice(0, 18).sort(function (x, y) { return x.g === y.g ? x.s - y.s : ids.indexOf(x.g) - ids.indexOf(y.g); });
    if (top.length < 6) top = [];
    return (top.length ? [{ id: "top", top: 1, c: top, when: top[0].at }] : []).concat(list.slice(0, 24));
  }
  function seenAll(s, seen) { return s.c.every(function (c) { return seen[c.id]; }); }
  function drawStories() {
    var seen = get("seenC", {}), games = L ? L.games() : [];
    stories = makeStories();
    var has = {}; stories.forEach(function (s) { has[s.id] = 1; });
    var later = games.filter(function (g) { return !has[g.id]; });
    var key = stories.map(function (s) { return s.id + ":" + s.c.length + (seenAll(s, seen) ? "s" : ""); }).join() + "|" + later.map(function (g) { return g.id + (g.live ? "L" : ""); }).join();
    if (key === storyKey) return;
    storyKey = key;
    var html = stories.map(function (s, i) {
      var cls = "sty" + (seenAll(s, seen) ? " seen" : "");
      if (s.top) return '<button class="' + cls + ' tops" type="button" data-story="' + i + '"><span class="ring"><span class="in"><img class="tp" alt="" src="' + esc(tiny(s.c[0]) || pic(s.c[0])) + '"></span></span><b>Top plays</b></button>';
      return '<button class="' + cls + '" type="button" data-story="' + i + '">' + cover(s.a, s.h, s.g && s.g.away.logo, s.g && s.g.home.logo) + "</span></span><b>" + esc(s.a + " @ " + s.h) + "</b></button>";
    }).concat(later.map(function (g) {
      return '<button class="sty later" type="button" data-jump-g="' + g.id + '">' + cover(g.away.tri, g.home.tri, g.away.logo, g.home.logo) + "</span></span><b>" + esc(g.live ? "Live" : g.final ? "Final" : timeOf(g)) + "</b></button>";
    })).join("");
    $("#stories").innerHTML = html; $("#stories").hidden = !html;
    setTimeout(function () { if (gAt < 0) stories.forEach(function (q, i) { var it = q.c[Math.max(0, q.c.findIndex(function (x) { return !seen[x.id]; }))]; fetchPic(tiny(it) || pic(it)); if (i < 4) fetchPic(pic(it)); }); }, 1800);      // (small pictures: a few KB each)
  }
  $("#stories").addEventListener("click", function (e) {
    var s = e.target.closest("[data-story]"); if (s) { startStories(+s.getAttribute("data-story")); return; }
    var j = e.target.closest("[data-jump-g]"); if (j && L) { L.select(j.getAttribute("data-jump-g")); var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }
  });
  // ---- the stories, as on Instagram. Tap the right side: the next highlight (after the last, the next game). The left side: the
  //      one before. Swipe sideways: a solid box turns under your finger to the next / last game. Hold: pause. Swipe down: close.
  //      There are four sides with one YouTube player each, and that's all there ever is: the highlight you're watching, the next one,
  //      the next game's first and the one after next. The one you leave becomes the next one to be made ready. (The app under them is put
  //      away meanwhile. Should a phone shut the page down even so, it gets by with two from then on: LITE)
  //      The video is wide and the screen is tall. Where the frame goes was measured on 146 plays of two games whose players, ball and
  //      rims were tracked: how far from the middle the broadcast keeps the rim, second by second, and how far from it a shot starts.
  //      It's with the shooter until the ball leaves his hand, then goes in with the ball. YouTube's own buttons come up in the middle and
  //      at the edges for the first seconds: the middle and the edges stay outside the frame until they're gone.
  var SL = [], gAt = -1, iAt = 0, held = false, storyRaf = 0, cf = 0, F = [], CLEAR = 4200, SLOW = 0.25, TALL = 1.36, froze = null, turning = false, prepT = 0, homeT = 0, barT = 0;
  var IOS_WEB = /iPhone|iPad|iPod/.test(navigator.userAgent) && !(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var soundOn = !IOS_WEB, curAt = 0, LITE = get("lite", 0) > Date.now();
  (function () {
    var box = $("#story"), a = document.createElement("div"); a.className = "st-face"; while (box.firstChild) a.appendChild(box.firstChild); var all = [a, a.cloneNode(true), a.cloneNode(true), a.cloneNode(true)]; all.forEach(function (x) { box.appendChild(x); });
    F = all.map(function (el) { var v = el.querySelector(".story-v"), ph = document.createElement("span"), sh = document.createElement("i"); v.insertBefore(ph, v.firstChild); sh.className = "st-sh"; el.appendChild(sh); return { el: el, v: v, ph: ph, sh: sh, P: null, key: "", id: "" }; });
    F[0].el.classList.add("cur");
  })();
  function ytCmd(P, func, args) { try { P.f.contentWindow.postMessage(JSON.stringify({ event: "command", func: func, args: args || [] }), "*"); } catch (e) {} }
  function keyOf(g, c) { return g + ":" + c; }
  function clip(g, c) { return SL[g] && SL[g].c[c]; }
  function cur() { return F[cf]; }
  function held4(g, c) { var it = clip(g, c); return it ? F.filter(function (f) { return f.key === keyOf(g, c) && f.id === it.id; })[0] || null : null; }
  function tNow(P) { return P.t + (P.state === 1 ? Math.min(1.2, (performance.now() - P.at) / 1000) * P.rate : 0); }      // (seconds into the highlight)
  function clean(P) { return P.state === 1 && P.on1 > 0 && performance.now() - P.on1 > CLEAR; }
  function nextOf(g, c) { return clip(g, c + 1) ? [g, c + 1] : clip(g + 1, 0) ? [g + 1, firstOf(g + 1)] : null; }
  function prevOf(g, c) { return c > 0 ? [g, c - 1] : g > 0 ? [g - 1, SL[g - 1].c.length - 1] : null; }
  // (a game you've half watched opens where you left off)
  function firstOf(g) { var s = SL[g], seen = get("seenC", {}); return s && !seenAll(s, seen) ? Math.max(0, s.c.findIndex(function (x) { return !seen[x.id]; })) : 0; }
  function rate(P, r) { if (P.want === r) return; P.t = tNow(P); P.at = performance.now(); P.want = r; ytCmd(P, "setPlaybackRate", [r]); }
  function srcOf(vid, t) { return "https://www.youtube.com/embed/" + encodeURIComponent(vid) + "?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1&start=" + Math.max(0, Math.floor(t)) + "&origin=" + encodeURIComponent(location.origin); }
  function player(f) {
    var P = { F: f, f: document.createElement("iframe"), ready: false, has: "", n: 0 };
    P.f.title = "Highlight"; P.f.className = "st-f"; P.f.setAttribute("allow", "autoplay; encrypted-media"); P.f.referrerPolicy = "strict-origin-when-cross-origin";
    P.f.addEventListener("load", function () { var n = 0; (function hello() { if (P.ready || ++n > 80 || f.P !== P) return; try { P.f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "st", channel: "widget" }), "*"); } catch (e) {} setTimeout(hello, 100); })(); });
    return P;
  }
  function gone(f) { if (!f.P) return; var P = f.P; f.P = null; P.f.src = "about:blank"; P.f.remove(); }
  function blank(f) { f.key = f.id = ""; f.v.classList.remove("live"); if (f.P) { f.P.want = 1; ytCmd(f.P, "mute"); ytCmd(f.P, "pauseVideo"); } }
  // a highlight on a side: its picture at once, its video as soon as it moves. stay: the same game, so the last play is left up until then
  function aim(f, g, c, stay) {
    var it = clip(g, c), P = f.P, now = performance.now(); f.key = keyOf(g, c); f.id = it.id; f.g = g; f.c = c; paint(f, g, c); if (!stay) f.v.classList.remove("live");
    // (a player that has shown many videos keeps some of each: after a while it's let go and a new one made, out of sight)
    if (P && P.n >= 12 && P.has !== it.v && f !== cur()) { gone(f); P = null; }
    if (!P) P = f.P = player(f);
    P.it = it; P.state = -1; P.raw = null; P.t = 0; P.ct = null; P.at = P.born = P.fine = now; P.on1 = 0; P.want = P.rate = 1; P.base = it.s; P.dur = it.e - it.s; P.moves = 0; P.mv = 0; P.loud = 0; P.tries = 0; P.nudge = 0; P.seen = false; P.in = false; P.sk = false; P.resAt = null; P.x = null; P.rest = 0; P.n++; frame(P);
    if (!P.f.isConnected) { P.has = it.v; P.ready = false; P.late = false; P.f.src = srcOf(it.v, it.s); f.v.insertBefore(P.f, f.v.querySelector(".st-veil")); } else if (P.ready) start(P); else P.late = true;
    return P;
  }
  // (on that game's video already: only moved along in it, which takes a fraction of the time of loading it again)
  function start(P) { ytCmd(P, "mute"); if (P.has === P.it.v) { ytCmd(P, "seekTo", [P.it.s, true]); ytCmd(P, "playVideo"); } else ytCmd(P, "loadVideoById", [P.it.v, P.it.s, "large"]); ytCmd(P, "setPlaybackRate", [1]); P.has = P.it.v; P.late = false; }
  // (laid out at 854 x 480 and enlarged: YouTube sends the picture that fits its player, and a phone plays small ones smoothly.)
  function frame(P) { var v = P.F.v, w = v.clientWidth || innerWidth, h = v.clientHeight || w * 16 / 9, ih = h * TALL, k = ih / 480; P.g = { w: w, iw: 854 * k, y: Math.round((h - ih) / 2), k: k.toFixed(4) }; P.f.style.cssText = "top:0;left:0;max-width:none;width:854px;height:480px;transform-origin:0 0;transition:none;will-change:transform"; P.x = null; pan(P, 0); }
  // from the basket (-4 s .. +0.6 s): how far the rim is from the middle of the picture, for a three, a mid-range shot, a shot at the rim
  var RIM = { 3: [0.196, 0.196, 0.18, 0.176, 0.169, 0.162, 0.154, 0.14], m: [0.2, 0.188, 0.186, 0.159, 0.153, 0.12, 0.11, 0.107], c: [0.2, 0.176, 0.154, 0.142, 0.122, 0.113, 0.1, 0.1] }, AT = [-4, -3, -2.4, -1.8, -1.2, -0.6, 0, 0.6];
  function rimAt(k, x) { var R = RIM[k]; if (x <= AT[0]) return R[0]; for (var i = 1; i < AT.length; i++) if (x <= AT[i]) return R[i - 1] + (R[i] - R[i - 1]) * (x - AT[i - 1]) / (AT[i] - AT[i - 1]); return R[7]; }
  // where the play is, t seconds from the basket: dp feet out from the rim along the floor. (also used by the reel: assets/reel-generator.js)
  function ball(d, k, dp, x) {
    var rim = rimAt(k, x), up = k === "3" ? -1.45 : k === "m" ? -1.05 : -0.55, far = k === "c" ? Math.max(dp, Math.min(15, -5.2 * (x + 0.45))) : dp, from = rim - 0.0205 * far, e = Math.max(0, Math.min(1, (x - up) / (-0.12 - up))); e = e * e * (3 - 2 * e);
    return d * Math.max(-0.33, from + (rim - 0.02 - from) * e);
  }
  function pan(P, dt) {
    var g = P.g, it = P.it; if (!g) return; var d = it.to || 0, to = d ? ball(d, it.cl, it.dp, tNow(P) - it.hit) : 0, no = 0.5 * g.w / g.iw + 0.04;
    if (held || !clean(P)) { var s = to < 0 ? -1 : to > 0 ? 1 : it.ft >= 15 ? -1 : 1; if (Math.abs(to) < no) to = (P.sd || s) * no; else P.sd = s; } else P.sd = 0;
    // (from the shooter's side to the basket's while the buttons may still be up: cut across, never slide over the middle)
    var cut = !clean(P) && !held && P.x != null && P.x * to < 0;
    P.x = P.x == null || !dt || cut ? to : P.x + (to - P.x) * (1 - Math.exp(-dt / (held ? 0.035 : 0.24))); var x = Math.round((g.w / 2 - (0.5 + P.x) * g.iw) * 2) / 2; if (x !== g.x) { g.x = x; P.f.style.transform = "translate3d(" + x + "px," + g.y + "px,0) scale(" + g.k + ")"; }
  }
  // ---- home: the first three stories are loaded, unseen, soon after the app opens, one after the other: tapped, they're there at once
  function roll() {
    clearInterval(homeT); var n = 0, c = navigator.connection || {}; if (c.saveData || /2g/.test(c.effectiveType || "")) return;
    var tick = function () {
      if (gAt >= 0) return clearInterval(homeT); n++; if (document.hidden || !stories.length) return;
      var row = $("#stories").getBoundingClientRect(), now = performance.now(); if (current !== "home" || row.bottom < 0) { F.forEach(function (f) { if (f.P && f.P.on1 && f.P.state === 1 && !f.P.rest) { f.P.rest = 1; ytCmd(f.P, "pauseVideo"); } }); return; }
      SL = stories.slice(); var k = firstOf(0); if (!held4(0, k)) aim(F[0], 0, k); else if (!LITE) { for (var i = 1; i < 3; i++) { if (!SL[i] || !F[i - 1].P || !F[i - 1].P.on1) break; if (!held4(i, firstOf(i))) { var fr = F.filter(function (f) { return ![0, 1, 2].some(function (g) { return SL[g] && held4(g, firstOf(g)) === f; }); })[0]; if (fr) aim(fr, i, firstOf(i)); break; } } }
      // (loaded, moving, and then standing still just before the play: the phone has nothing to do for them until you tap)
      F.forEach(function (f) { var P = f.P; if (!P || !f.key || P.rest) return; wake(P, now); if (P.on1 && P.moves > 3 && now - P.on1 > 900) { P.rest = 1; ytCmd(P, "pauseVideo"); } });
    }; homeT = setInterval(tick, 500); tick();
  }
  function warmUp() { ["https://www.youtube.com", "https://i.ytimg.com", "https://www.google.com"].forEach(function (u) { var l = document.createElement("link"); l.rel = "preconnect"; l.href = u; document.head.appendChild(l); }); roll(); back(); }
  // a side that's waiting: it runs slowly, unheard, through the seconds before the shot; near the shot it goes back to the start
  function wait(P) { if (P.state === 1 && P.on1) { rate(P, SLOW); if (tNow(P) > Math.min(3.4, P.it.hit - 1.9)) again(P); } }
  // (one that was standing still: on it goes, from where it is. Should it not move, it's asked again, then loaded afresh)
  function go2(P) {
    if (!P || !P.rest) return; P.rest = 0; var f = P.F, k = f.key, w = P.ct, n = performance.now(); P.sk = true; P.on1 = n; P.moves = 0; P.mv = P.fine = P.nudge = n; P.raw = 3; P.state = 3; P.at = n;
    var stuck = function () { return f.key === k && f.P === P && !held && P.ct === w; }, play = function () { ytCmd(P, "mute"); ytCmd(P, "playVideo"); }; play(); [130, 320, 650].forEach(function (ms) { setTimeout(function () { if (stuck()) play(); }, ms); }); setTimeout(function () { if (stuck()) fresh(P, performance.now()); }, 1300);
  }
  function again(P) { P.base = P.it.s; P.resAt = null; P.t = 0; P.at = performance.now(); P.sk = true; P.on1 = 0; P.state = 3; P.ct = null; ytCmd(P, "seekTo", [P.it.s, true]); ytCmd(P, "playVideo"); }
  // (asked to play and didn't: asked again; still nothing after five seconds: loaded afresh, once)
  function wake(P, now) {
    if (P.rest) return; if (P.state === 1) { P.fine = now; return; } if (froze && froze.P === P) return; var since = now - Math.max(P.born, P.fine || 0);
    if (P.ready && since > 1200 && now - P.nudge > 1200) { P.nudge = now; ytCmd(P, "playVideo"); } if (since > 5000 && P.tries < 1) fresh(P, now);
  }
  function fresh(P, now) { P.tries++; P.born = P.fine = P.freshAt = now; P.ready = false; P.in = false; P.ct = null; P.state = -1; P.on1 = 0; P.moves = 0; P.loud = 0; P.sk = false; P.base = P.it.s; P.has = P.it.v; P.f.src = srcOf(P.it.v, P.it.s + (P.resAt || 0) + (P.resAt ? 0.4 : 0)) + "&r=" + P.tries; }
  // the one you're watching must be moving, whatever the phone thinks of it: asked again, unheard (a phone never refuses that), then loaded afresh
  function guard(P, now) {
    if (held || froze || turning || document.hidden || P.late) return; var still = now - Math.max(curAt, P.mv || 0, P.freshAt || 0);
    if (still > 700 && P.ready && now - P.nudge > 700) { P.nudge = now; if (P.loud && now - P.loud < 2500) quiet(); P.loud = 0; ytCmd(P, "mute"); ytCmd(P, "playVideo"); }
    if (still > (P.freshAt ? 4500 : 2200) && P.tries < 3) fresh(P, now);
    if (still > 11000) { it0bad(P); return; }
    if (soundOn && !P.loud && P.seen && P.moves > 2 && now - P.mv < 700) { P.loud = now; ytCmd(P, "unMute"); }
  }
  function it0bad(P) { P.it.bad = 1; step(1); }
  // (sound made it stop: this phone wants a tap for that. It plays on without, and the Sound button is there)
  function quiet() { soundOn = false; F.forEach(function (f) { f.el.querySelector(".st-snd").hidden = false; }); }
  addEventListener("message", function (e) {
    if (!/youtube/.test(e.origin)) return; var f = F.filter(function (q) { return q.P && q.P.f.contentWindow === e.source; })[0]; if (!f) return;
    var P = f.P, d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (er) { return; } if (!d) return;
    if (d.event === "onError") { if (f.key) { P.it.bad = 1; if (gAt >= 0 && f === cur()) step(1); else f.key = f.id = ""; } return; }        // (it was taken down: on to the next)
    var inf = d.event === "onStateChange" && typeof d.info === "number" ? { playerState: d.info } : d.info || {}, now = performance.now();
    if (!P.ready) { P.ready = true; ytCmd(P, "mute"); if (f.key && (P.late || P.has !== P.it.v)) start(P); }
    if (!f.key) { if (inf.playerState === 1) ytCmd(P, "pauseVideo"); return; }
    if (inf.videoData && inf.videoData.video_id && inf.videoData.video_id !== P.it.v) return;
    if (typeof inf.playbackRate === "number") P.rate = inf.playbackRate; if (typeof inf.playerState === "number") P.raw = inf.playerState;
    var ct = inf.currentTime;
    if (typeof ct === "number") {
      // (a player that stays on the same video first tells where it was: not listened to until it's at this play)
      if (ct < P.base - 2 || ct > P.base + P.dur + 3) return; P.in = true;
      if (P.ct != null && ct > P.ct + 0.02 && ct < P.ct + 3) { P.mv = now; P.moves++; if (P.state !== 1 && P.raw !== 2 && !(froze && froze.P === P)) moving(P, now); } P.ct = ct; P.t = ct - P.base; P.at = now;
    }
    if (!P.in) return; if (typeof inf.playerState === "number") { if (inf.playerState === 1) { if (P.state !== 1) moving(P, now); } else P.state = inf.playerState; }
    if (P.state === 0) { if (gAt >= 0 && f === cur()) step(1); else again(P); return; }
    if ((P.state === 2 || P.state === 5) && !P.rest && !(froze && froze.P === P) && now - P.nudge > 500 && (gAt >= 0 || current === "home")) { P.nudge = now; if (P.loud && now - P.loud < 1500) { quiet(); } P.loud = 0; ytCmd(P, "mute"); ytCmd(P, "playVideo"); }
  });
  function moving(P, now) { P.state = 1; P.at = now; if (!P.on1 || P.sk) { P.on1 = now; P.sk = false; } P.F.v.classList.add("live"); if (gAt >= 0 && P.F === cur()) { rate(P, 1); P.seen = true; prep(); } }
  // what comes next, made ready on the two other sides: the next highlight, then the next game. prev: the last game instead (a finger is on its way there)
  function prep() {
    clearTimeout(prepT); if (gAt < 0) return; var g = gAt, c = iAt;
    prepT = setTimeout(function () {
      if (gAt !== g || iAt !== c || turning) return; F.forEach(function (f) { if (f !== cur() && f.P && f.P.rest) go2(f.P); }); var need = [clip(g, c + 1) ? [g, c + 1] : null, SL[g + 1] && !(LITE && clip(g, c + 1)) ? [g + 1, firstOf(g + 1)] : null, LITE ? null : clip(g, c + 2) ? [g, c + 2] : SL[g + 2] ? [g + 2, firstOf(g + 2)] : null].filter(Boolean), keep = need.map(function (q) { return held4(q[0], q[1]); });
      for (var i = 0; i < need.length; i++) if (!keep[i]) {
        var fr = F.filter(function (f) { return f !== cur() && keep.indexOf(f) < 0; }); if (!fr.length) break; var it = clip(need[i][0], need[i][1]), f = fr.filter(function (x) { return x.P && x.P.has === it.v; })[0] || fr.filter(function (x) { return x.P; })[0] || fr[0];
        aim(f, need[i][0], need[i][1]); fetchPic(pic(it)); prepT = setTimeout(prep, 500); return;      // (one at a time)
      }
      if (LITE) F.forEach(function (f) { if (f !== cur() && keep.indexOf(f) < 0 && f.P) { gone(f); f.key = f.id = ""; } });
    }, 90);
  }
  // (exactly where each of a game's shots was taken from, once its play-by-play is here: the frame knows a corner three from one up top)
  var SPOT = {}; function spots(id) {
    if (!id || SPOT[id] || !L || !L.full || !PLAYS[id]) return; SPOT[id] = 1;
    L.full(id).then(function (g) { PLAYS[id].forEach(function (x) { if (x.cl === "c" || !x.pid || !x.tm0) return; var b = null, bd = 7; (g.shots || []).forEach(function (q) { if (String(q[1]) !== String(x.pid) || !q[5]) return; var d = Math.abs(q[0] - x.tm0); if (d < bd) { bd = d; b = q; } }); if (b) x.dp = Math.max(0, b[4] / 10); }); }).catch(function () {});
  }
  // hold: the picture stands still (YouTube's pause buttons come up in the middle: the frame steps aside first). Let go: it goes on from
  // there, at once. (Unheard for a moment: a phone may refuse to start a video that has its sound on. The sound comes back as soon as it moves)
  function freeze() { var P = cur().P; if (!P || P.state !== 1) return; froze = { P: P, t: 0 }; var z = froze; setTimeout(function () { if (froze !== z) return; z.t = tNow(P); z.on = true; ytCmd(P, "mute"); ytCmd(P, "pauseVideo"); }, 110); }
  function thaw() {
    if (!froze) return; var z = froze, P = z.P, n = performance.now(); froze = null; if (gAt < 0 || cur().P !== P || !z.on) return;
    P.resAt = z.t; P.state = 3; P.raw = 3; P.t = z.t; P.at = P.mv = P.nudge = n; P.on1 = n; P.sk = true; P.loud = 0; P.moves = 0; P.tries = 0;
    var k = cur().key, w = P.ct, stuck = function () { return cur().key === k && cur().P === P && !froze && !held && P.ct === w; }, go = function () { ytCmd(P, "mute"); ytCmd(P, "playVideo"); }; go();
    [160, 420, 800].forEach(function (ms) { setTimeout(function () { if (stuck()) go(); }, ms); }); setTimeout(function () { if (stuck()) fresh(P, performance.now()); }, 1400);      // (still standing: that very moment is loaded afresh, which starts by itself)
  }
  // what you see the instant you tap, until the play moves: the game itself, a picture from that same video
  function pic(it) { return "https://i.ytimg.com/vi/" + encodeURIComponent(it.v || it.id) + "/maxres" + (1 + Math.round(it.s / 7) % 3) + ".jpg"; }
  var had = {}; function fetchPic(u) { if (!u || had[u]) return; had[u] = 1; var i = new Image(); i.src = u; }
  function tiny(it) { return pic(it).replace("maxres", "mq"); }
  function ago(at) { var m = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 60000)); var d = Math.round(m / 1440); return m < 60 ? m + " min" : m < 1440 ? Math.round(m / 60) + " hr" : d + (d === 1 ? " day" : " days"); }
  // a side's names, bars and words, for a game and one of its highlights
  function paint(f, gi, c) {
    var s = SL[gi], it = clip(gi, c), box = f.el, g = null, a = s.a || (it.t || [])[0], h = s.h || (it.t || [])[1], n = s.c.length;
    (L ? L.games() : []).forEach(function (x) { if (x.id === (it.g || s.id)) g = x; });
    var score = g && (g.final || g.live) ? " " + g.away.score + "-" + g.home.score : "", who = (a ? '<img alt="" src="' + esc(B.logo(a)) + '"><span>' + esc((s.top ? "Top plays \u00b7 " : "") + a + " @ " + h + score) : '<span>Top plays') + "</span>" + (h ? '<img alt="" src="' + esc(B.logo(h)) + '">' : "") + (it.at ? "<small>" + ago(it.at) + "</small>" : "");
    if (f._w !== who) { f._w = who; box.querySelector(".story-who").innerHTML = who; }
    box.style.setProperty("--ca", (B.colors && B.colors[a]) || "#2a2618"); box.style.setProperty("--ch", (B.colors && B.colors[h]) || "#2a2618");
    var el = box.querySelector(".story-bars"); if (el.children.length !== n) el.innerHTML = new Array(n + 1).join("<i><b></b></i>");
    for (var j = 0; j < n; j++) { var b = el.children[j].firstChild, w = "scaleX(" + (j < c ? 1 : 0) + ")"; if (b._v !== w) { b._v = w; b.style.transform = w; } }
    box.querySelector(".story-foot").innerHTML = '<div class="st-cap"><span class="st-k">' + esc(it.k) + "</span>" + (it.w ? "<b>" + esc(it.w) + "</b>" : "") + (it.q ? "<small>" + esc(it.q) + "</small>" : "") + "</div>" + (g ? '<button class="chip" type="button" data-to-game="' + g.id + '">See the game windows</button>' : "");
    box.querySelector(".st-snd").hidden = soundOn;
    var ph = '<i class="st-pic" style="background-image:url(&quot;' + pic(it) + '&quot;),url(&quot;' + tiny(it) + '&quot;)"></i>'; if (f._ph !== ph) { f._ph = ph; f.ph.innerHTML = ph; }
  }
  function bars() {
    storyRaf = 0; if (gAt < 0) return; var f = cur(), P = f.P, now = performance.now(), dt = Math.min(0.1, (now - barT) / 1000); barT = now; storyRaf = requestAnimationFrame(bars);
    if (P) {
      var t = tNow(P); if (P.seen && P.state === 1 && !held && !froze && !turning && t >= P.dur) { step(1); return; }
      var b = f.el.querySelector(".story-bars").children[iAt]; b = b && b.firstChild; if (b && P.seen && P.state === 1) { var v = "scaleX(" + Math.max(0, Math.min(1, t / P.dur)).toFixed(3) + ")"; if (b._v !== v) { b._v = v; b.style.transform = v; } }
      guard(P, now);
    }
    F.forEach(function (q) { if (!q.P || !q.key) return; if (q !== f) { wake(q.P, now); if (!turning) wait(q.P); } if (q === f || turning || !q.P.g.x) pan(q.P, dt); });
    if (now - keptAt > 1500) { keepPlace(now); var it9 = clip(gAt, iAt); if (it9 && now - curAt > 900) spots(it9.g); }
  }
  // (should the phone ever shut the page down all the same: the app comes back in the story it was in, with less running)
  var keptAt = 0; function keepPlace(now) { keptAt = now; try { var s = SL[gAt], it = clip(gAt, iAt); if (it) sessionStorage.setItem("ba:st", JSON.stringify({ s: s.id, c: it.id, at: Date.now() })); } catch (e) {} }
  var backN = 0; function back() { var q = null; try { q = JSON.parse(sessionStorage.getItem("ba:st") || "null"); } catch (e) {} if (!q || gAt >= 0) return; if (Date.now() - q.at > 20000 + backN * 500 || ++backN > 20) { try { sessionStorage.removeItem("ba:st"); } catch (e) {} return; } if (!LITE) { LITE = true; put("lite", Date.now() + 3 * 864e5); } var i = stories.map(function (s) { return s.id; }).indexOf(q.s), c = i >= 0 ? stories[i].c.map(function (x) { return x.id; }).indexOf(q.c) : -1; if (c < 0) { setTimeout(back, 500); return; } clearInterval(homeT); SL = stories.slice(); show(i, c); }
  function front(i) { cf = i; F.forEach(function (f, k) { f.el.classList.toggle("cur", k === i); f.el.classList.remove("to"); f.el.style.transition = f.sh.style.transition = "none"; f.el.style.transform = ""; f.sh.style.opacity = 0; }); $("#story").classList.remove("turning"); turning = false; }
  function show(g, c, dir) {
    var first = gAt < 0, it = clip(g, c); if (!it) return; if (it.bad) { var o = dir < 0 ? prevOf(g, c) : nextOf(g, c); if (o) show(o[0], o[1], dir); else if (!first) closeStory(); return; }
    var was = cur(), q = held4(g, c); gAt = g; iAt = c; froze = null; curAt = performance.now();
    if (first) { clearInterval(homeT); $("#story").hidden = false; document.body.classList.add("story-on"); if (window.BAMini && BAMini.vid()) BAMini.close(); setTimeout(hideBehind, 420); }
    // ready on another side: that side comes up. Not yet: the player you're watching, if it's on that video, jumps to it (quicker than waiting for the other)
    if (q && (q === was || q.P.on1 || !was.P || was.P.has !== it.v || first)) { if (q !== was) { front(F.indexOf(q)); if (was.P) { ytCmd(was.P, "mute"); rate(was.P, SLOW); } } else if (!first && q.P.seen) again(q.P); }
    else { if (q) q.key = q.id = ""; aim(was, g, c, !first && was.P && was.P.has === it.v); }
    var f = cur(), P = f.P; if (P.rest) go2(P); if (f._c !== soundOn) { f._c = soundOn; f.el.querySelector(".st-snd").hidden = soundOn; } paintBars(f, c); if (P.on1) { rate(P, 1); P.seen = true; P.loud = 0; P.moves = 0; prep(); } else if (P.ready) ytCmd(P, "playVideo");
    setTimeout(function () { var o = get("seenC", {}); o[it.id] = 1; put("seenC", o); }, 400); if (!storyRaf) { barT = performance.now(); storyRaf = requestAnimationFrame(bars); }
  }
  function paintBars(f, c) { var el = f.el.querySelector(".story-bars").children; for (var j = 0; j < el.length; j++) { var b = el[j].firstChild, w = "scaleX(" + (j < c ? 1 : 0) + ")"; if (b._v !== w) { b._v = w; b.style.transform = w; } } }
  // (everything under the story is put away while it's up: the phone's memory is for the video)
  var underY = 0; function hideBehind() { if (gAt < 0 || document.documentElement.classList.contains("ba-behind")) return; underY = scrollY; document.documentElement.classList.add("ba-behind"); }
  function showBehind() { var H = document.documentElement; if (!H.classList.contains("ba-behind")) return; H.classList.remove("ba-behind"); scrollTo(0, underY); document.dispatchEvent(new Event("ba:back")); }
  // ---- from game to game: a solid box. Its sides are as wide as the screen and meet at the edges; it's pushed back a little as it turns, so that
  //      the whole edge is seen coming round, and each side is darker the further it's turned away
  function side(g) { var c = g < gAt ? firstOf(g) : firstOf(g), q = held4(g, c); if (q) return q; var fr = F.filter(function (f) { return f !== cur(); }); q = fr.filter(function (f) { return f.g === gAt && f.key; })[0] || fr[0]; clearTimeout(prepT); aim(q, g, c); return q; }
  function set3(el, a, R, z) { el.style.transform = "translate3d(0,0," + (-R - z).toFixed(1) + "px) rotateY(" + a.toFixed(3) + "deg) translate3d(0,0," + R + "px)"; }
  function angle(x, to) {                                      // x: -1 (the next game is here) .. 0 .. 1 (the last one is)
    var R = innerWidth / 2, d = x < 0 || x === 0 && to.d > 0 ? 90 : -90, a = x * 90, z = Math.sin(Math.min(1, Math.abs(x)) * Math.PI) * innerWidth * 0.16, k = Math.abs(x);
    set3(cur().el, a, R, z); set3(to.f.el, a + d, R, z); cur().sh.style.opacity = (k * 0.62).toFixed(3); to.f.sh.style.opacity = ((1 - k) * 0.62).toFixed(3);
  }
  var TO = null;
  function face(d) { var g = gAt + d; if (!SL[g]) return false; var f = side(g); if (TO && TO.f !== f) TO.f.el.classList.remove("to"); TO = { f: f, d: d, g: g }; f.el.classList.add("to"); $("#story").classList.add("turning"); return true; }
  // (each picture of the turn is worked out from the clock: a late one doesn't slow it down)
  function glide(x0, x1, v, then) {
    turning = true; var t0 = performance.now(), D = Math.max(190, Math.min(400, 400 * Math.abs(x1 - x0) / (1 + Math.abs(v || 0) * 0.5))), T = TO;
    (function go(n) { var p = Math.min(1, Math.max(0, (n - t0) / D)), e = 1 - Math.pow(1 - p, 3); if (gAt < 0) return; angle(x0 + (x1 - x0) * e, T); if (p < 1) requestAnimationFrame(go); else then(); })(t0);
  }
  function turn(d, from, v) {
    if (!SL[gAt + d]) { if (d > 0) closeStory(); else if (from) unturn(from); return; }
    if (!face(d)) return; var P0 = cur().P, T = TO; if (P0) ytCmd(P0, "mute"); if (T.f.P && T.f.P.on1) rate(T.f.P, 1);
    glide(from || 0, -d, v, function () { var was = cur(); front(F.indexOf(T.f)); if (was.P) rate(was.P, SLOW); TO = null; show(T.g, T.f.c, d); });
  }
  function unturn(a) { if (!TO) { front(cf); return; } glide(a, 0, 0, function () { TO = null; front(cf); prep(); }); }
  function step(d) {
    if (turning) return; var o = d > 0 ? nextOf(gAt, iAt) : prevOf(gAt, iAt); if (o && o[0] !== gAt) return turn(d, 0);
    if (o) show(o[0], o[1], d); else if (d > 0) closeStory(); else show(gAt, iAt, 0);
  }
  function startStories(i) { SL = stories.slice(); show(i, firstOf(i), 0); }
  function closeStory() {
    clearTimeout(prepT); gAt = -1; held = false; froze = null; TO = null; try { sessionStorage.removeItem("ba:st"); } catch (e) {} $("#story").classList.remove("held"); showBehind(); $("#story").hidden = true; document.body.classList.remove("story-on");
    var kept = cf; front(cf); F.forEach(function (f, i) { if (i !== kept) gone(f); blank(f); }); if (kept) { var x = F[0]; F[0] = F[kept]; F[kept] = x; front(0); }
    SL = []; storyKey = ""; drawStories(); setTimeout(function () { if (gAt < 0) roll(); }, 1200);
  }
  $("#story").addEventListener("click", function (e) {
    if (e.target.closest(".story-x")) return closeStory();
    if (e.target.closest(".st-snd")) { e.stopPropagation(); soundOn = true; var P = cur().P; if (P) { P.loud = performance.now() - 9000; ytCmd(P, "unMute"); ytCmd(P, "playVideo"); } F.forEach(function (f) { f.el.querySelector(".st-snd").hidden = true; }); return; }
    var b = e.target.closest("[data-to-game]"); if (!b) return; var id = b.getAttribute("data-to-game");
    closeStory(); if (L) L.select(id); setTimeout(function () { var ls = $("#live-strip"); scrollTo({ top: ls.getBoundingClientRect().top + scrollY - 90, behavior: "smooth" }); }, 60);
  });
  // (a finger on a story's cover: its first highlight starts loading before the tap has finished, in the player that's already running)
  $("#stories").addEventListener("pointerdown", function (e) {
    var c = e.target.closest("[data-story]"); if (!c || gAt >= 0) return; var i = +c.getAttribute("data-story"); SL = stories.slice(); if (!SL[i]) return;
    var k = firstOf(i); fetchPic(pic(SL[i].c[k])); var h = held4(i, k); if (h) go2(h.P); else { clearInterval(homeT); var f = F.filter(function (q) { return q.P && q.P.ready; })[0] || F[0]; aim(f, i, k); clearTimeout(prepT); prepT = setTimeout(function () { if (gAt < 0) roll(); }, 2500); }
  });
  ["l", "r"].forEach(function (k) {
    var b = document.createElement("button"); b.type = "button"; b.className = "st-ar " + k; b.setAttribute("aria-label", k === "l" ? "Last highlight" : "Next highlight"); b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + (k === "l" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") + '"/></svg>';
    b.addEventListener("click", function (e) { e.stopPropagation(); step(k === "l" ? -1 : 1); }); $("#story").appendChild(b);
  });
  document.addEventListener("keydown", function (e) { if (gAt < 0) return; if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); } else if (e.key === "Escape") closeStory(); });
  (function gestures() {                                     // tap, hold, swipe -- as on Instagram
    var el = $("#story"), x0 = null, y0 = 0, hold = null, drag = 0, vx = 0, lx = 0, lt = 0, X = 0, raf = 0;
    var has = function () { return !!(drag && SL[gAt + drag]); };
    el.addEventListener("pointermove", function (e) {
      if (x0 == null || turning) return; var dx = e.clientX - x0, dy = e.clientY - y0, n = performance.now();
      if (!drag) { if (held || Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy) * 1.2) return; clearTimeout(hold); lx = e.clientX; lt = n; x0 += dx > 0 ? 7 : -7; dx = e.clientX - x0; try { el.setPointerCapture(e.pointerId); } catch (er) {} }
      if (n > lt) { vx = 0.6 * vx + 0.4 * (e.clientX - lx) / (n - lt); lx = e.clientX; lt = n; }
      var d = dx < 0 ? 1 : -1; if (d !== drag) { drag = d; if (!face(d)) { if (TO) TO.f.el.classList.remove("to"); TO = null; } }
      X = Math.max(-1, Math.min(1, dx / innerWidth)) * (has() ? 1 : 0.16); if (!raf) raf = requestAnimationFrame(function () { raf = 0; if (!drag || turning) return; if (TO) angle(X, TO); else cur().el.style.transform = "translate3d(" + Math.round(X * innerWidth) + "px,0,0)"; });
    });
    el.addEventListener("pointerdown", function (e) {
      if (turning || e.target.closest("button, a")) return; drag = 0; vx = 0; x0 = e.clientX; y0 = e.clientY; clearTimeout(hold);
      hold = setTimeout(function () { held = true; freeze(); el.classList.add("held"); }, 200);
    });
    function letGo() { if (!held) return; held = false; el.classList.remove("held"); thaw(); }
    function up(e, cancel) {
      if (x0 == null) return letGo(); clearTimeout(hold); var dx = e.clientX - x0, dy = e.clientY - y0, wasHeld = held; x0 = null;
      if (drag) { var d = drag, ok = has(), x = Math.max(-1, Math.min(1, dx / innerWidth)) * (ok ? 1 : 0.16), go = Math.abs(dx) > innerWidth * 0.26 || Math.abs(vx) > 0.3 && vx * dx > 0; drag = 0; if (!ok) { if (d > 0 && go) return closeStory(); front(cf); return; } if (go) { hap(); return turn(d, x, vx); } return unturn(x); }
      letGo(); if (cancel) return; if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { closeStory(); return; }
      if (wasHeld || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
      hap(); var r = cur().v.getBoundingClientRect(), third = r.width > 0 ? r.left + r.width * 0.36 : innerWidth * 0.36; step(e.clientX < third ? -1 : 1);                       // (the left third: the one before; the rest: the next)
    }
    el.addEventListener("pointerup", function (e) { up(e, false); }); el.addEventListener("pointercancel", function (e) { up(e, true); });
    ["touchend", "touchcancel", "blur"].forEach(function (ev) { addEventListener(ev, function () { setTimeout(function () { if (held) { x0 = null; letGo(); } }, 30); }, true); });
    el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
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
  function wallSw(k) { return k === "plain" ? "radial-gradient(70% 50% at 50% 40%, #1b1b1e, #030303)" : "url(/ba-app/walls/" + k + "-s.webp?v=1) center/cover #0b0b0c"; }
  function drawSettings() {
    var kinds = (window.BAWall && window.BAWall.kinds) || [["logo", "3D logo"], ["plain", "Plain"]];
    $("#set-wall").innerHTML = kinds.map(function (k) {
      return '<button type="button" data-wall="' + k[0] + '" class="' + (S.wall === k[0] ? "on" : "") + '"><span class="sw" style="background:' + wallSw(k[0]) + '">' + "</span>" + esc(k[1]) + "</button>";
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
  $("#set-wall").addEventListener("click", function (e) { var b = e.target.closest("[data-wall]"); if (!b) return; S.wall = b.getAttribute("data-wall"); put("wall", S.wall); if (wall) wall.set(S.wall); $$("#set-wall button").forEach(function (q) { q.classList.toggle("on", q === b); }); hap(); });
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
