/* What the phone itself does for the app, inside the App Store and Google Play app (Capacitor); anywhere else this file
   does nothing. Notifications with the app closed (the site's server sends them: worker/src/native.js), a game-day reminder
   kept on the phone, your team for the Home Screen widgets, taps on notifications and widgets, and on Android the video
   that keeps playing in a small window when you leave the app (app-native/). */
(function () {
  "use strict";
  var C = window.Capacitor; if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  var A = window.BAApp, P = C.Plugins || {}, plat = C.getPlatform(), ok = function (n) { return C.isPluginAvailable(n) && P[n]; };
  function get(k, d) { try { var v = JSON.parse(localStorage.getItem("baapp:" + k)); return v == null ? d : v; } catch (e) { return d; } }
  function put(k, v) { try { localStorage.setItem("baapp:" + k, JSON.stringify(v)); } catch (e) {} }
  var Push = ok("PushNotifications"), Local = ok("LocalNotifications"), Pref = ok("Preferences"), App = ok("App"), X = ok("BAExtras");
  var EXTRA = [["live", "Live score, always current", "Your team's score in one quiet notification that updates itself"], ["swing", "The game just turned", "Your team's game: the chance to win jumps in minutes"],
    ["gameday", "Game day", "The morning your team plays: who, where and when"]];
  function types() { var n = null; try { n = JSON.parse(localStorage.getItem("ba-notify") || "null"); } catch (e) {} return (n && n.types) || {}; }
  function prefs() { var p = A.prefs(), t = types(); EXTRA.forEach(function (k) { p.types[k[0]] = t[k[0]] !== false; }); return p; }

  // ---------------------------------------------------------------- settings: on/off for this phone, and the app's own alerts
  function draw() {
    var el = document.getElementById("set-native"), on = get("push", false); if (!el) return;
    el.innerHTML = '<div class="set-row"><span>Notifications on this phone<small>Even when the app is closed</small></span><button class="toggle" id="nt-on" type="button" aria-pressed="' + on + '"><i></i></button></div>';
    var box = document.getElementById("set-types"), t = types();
    if (box && !box.querySelector('[data-kind="live"]')) box.insertAdjacentHTML("afterbegin", EXTRA.map(function (k) {
      return '<div class="set-row al-t"><span>' + k[1] + "<small>" + k[2] + '</small></span><button class="toggle" type="button" data-kind="' + k[0] + '" aria-pressed="' + (t[k[0]] !== false) + '"><i></i></button></div>'; }).join(""));
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("#nt-on")) { var on = !get("push", false); if (!on) { put("push", false); off(); draw(); } else ask(); return; }
    if (e.target.closest("#set-types [data-kind],.tabs [data-go],[data-team]")) setTimeout(function () { draw(); sync(); }, 60);
  });

  // ---------------------------------------------------------------- notifications
  function ask() {
    var who = Push || Local; if (!who) return;
    who.requestPermissions().then(function (r) {
      var yes = (r.receive || r.display) === "granted"; put("push", yes); draw();
      if (yes) { if (Push) Push.register(); sync(true); } else A.toast && A.toast("Turn notifications on for Bradley Analytics in your phone's settings");
    });
  }
  function off() { var tk = get("token", ""); if (tk) post("/native/unregister", { token: tk }); if (Local) clear(); put("sent", ""); }
  function post(u, b) { return fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then(function (r) { return r.ok; }).catch(function () { return false; }); }
  function sync(force) {                                       // (sent only when something changed)
    var p = prefs(), t0 = p.teams[0] || "";
    if (t0 !== get("wteam", "")) { put("wteam", t0); if (Pref) Pref.set({ key: "widgetTeam", value: t0 }).then(function () { if (X) X.refreshWidgets(); }); }
    if (!get("push", false)) return;
    var tk = get("token", ""), key = tk + JSON.stringify(p);
    if (tk && (force || key !== get("sent", ""))) post("/native/register", { platform: plat, token: tk, prefs: p }).then(function (y) { if (y) put("sent", key); });
    gameday(p);
  }
  function clear() { return Local.getPending().then(function (r) { return r.notifications.length ? Local.cancel({ notifications: r.notifications.map(function (n) { return { id: n.id }; }) }) : null; }); }
  // the next week's games of your teams, at 10 a.m. on each game day: kept on the phone, so it needs no internet
  function gameday(p) {
    if (!Local) return; var k = p.teams.join() + new Date().toDateString() + p.types.gameday; if (k === get("gd", "")) return;
    Local.checkPermissions().then(function (r) {
      if (r.display !== "granted") return;
      return Promise.all((p.types.gameday ? p.teams.slice(0, 4) : []).map(function (t) { return fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/" + t.toLowerCase() + "/schedule").then(function (x) { return x.json(); }).catch(function () { return {}; }); })).then(function (all) {
        var out = {}, now = Date.now();
        all.forEach(function (d) { (d.events || []).forEach(function (ev) {
          var tip = new Date(ev.date), at = new Date(tip); at.setHours(10, 0, 0, 0); if (tip - at < 36e5) at = new Date(tip - 36e5);
          if (at < now || at - now > 8 * 864e5) return;
          var c = ev.competitions[0], n = function (s) { var q = c.competitors.filter(function (z) { return z.homeAway === s; })[0].team; return q.shortDisplayName || q.displayName; };
          out[ev.id] = { id: +String(ev.id).slice(-8), title: "Game day: " + n("away") + " at " + n("home"), body: "Tip-off at " + tip.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ((c.venue || {}).fullName ? " \u00b7 " + c.venue.fullName : ""),
            schedule: { at: at, allowWhileIdle: true }, extra: { url: "index.html?game=" + ev.id }, smallIcon: "ic_stat_ba", iconColor: "#D4AF37", channelId: "alerts" };
        }); });
        out = Object.keys(out).map(function (q) { return out[q]; });
        return clear().then(function () { return out.length ? Local.schedule({ notifications: out }) : null; }).then(function () { put("gd", k); });
      });
    }).catch(function () {});
  }
  function openIt(url, kind) { if (!url) return; setTimeout(function () { A.openAlert(url, kind || (/[?&]hl=1/.test(url) ? "highlights" : "")); }, 350); }
  if (Push) {
    Push.addListener("registration", function (t) { put("token", t.value); sync(true); });
    Push.addListener("registrationError", function () {});
    Push.addListener("pushNotificationActionPerformed", function (a) { var d = (a.notification || {}).data || {}; openIt(d.url, d.kind); });
    if (plat === "android") [["alerts", "Game alerts", 4], ["live", "Live score", 2]].forEach(function (c) { Push.createChannel({ id: c[0], name: c[1], importance: c[2], visibility: 1 }).catch(function () {}); });
    if (get("push", false)) Push.register();                    // (a phone's address can change: asked again at each start)
  }
  if (Local) {
    if (!Push && plat === "android") Local.createChannel({ id: "alerts", name: "Game alerts", importance: 4 }).catch(function () {});
    Local.addListener("localNotificationActionPerformed", function (a) { openIt(((a.notification || {}).extra || {}).url); });
  }
  // the widgets and links: bradleyanalytics://open?u=index.html%3Fgame%3D...
  function link(u) { try { var q = new URL(u); if (q.protocol === "bradleyanalytics:") openIt(q.searchParams.get("u") || "index.html"); } catch (e) {} }
  if (App) {
    App.getLaunchUrl().then(function (r) { if (r && r.url && r.url !== get("lasturl", "")) link(r.url); }).catch(function () {});
    App.addListener("appUrlOpen", function (e) { link(e.url); });
    App.addListener("appStateChange", function (s) { if (s.isActive) sync(); });
    if (plat === "android") App.addListener("backButton", function () {      // Android's back: closes what's open, then a page back, then the app
      var sh = document.querySelector(".sheet:not([hidden]) [data-close]") || document.querySelector("#story:not([hidden]) .story-x") || document.querySelector("#top-left.back"); if (sh) sh.click();
      else { var hm = document.querySelector('.tabs [data-go="home"]'); if (hm && !hm.classList.contains("on")) hm.click(); else App.minimizeApp(); } });
  }
  // the first time a team is picked: offer the notifications once
  setTimeout(function () { sync(); if (!get("push", false) && !get("asked", false) && A.teams().length) { put("asked", true); ask(); } }, 9000);

  // ---------------------------------------------------------------- Android: leaving the app while a video plays keeps it in a small window
  if (X && plat === "android") {
    var was = null;
    setInterval(function () {
      var st = document.getElementById("story"), on = !!((window.BAMini && BAMini.box() && BAMini.playing()) || (st && !st.hidden && st.querySelector("iframe"))), tall = !!(st && !st.hidden), k = on + "|" + tall;
      if (k !== was) { was = k; X.setPlaying({ on: on, tall: tall }).catch(function () {}); }
    }, 700);
    X.addListener("pip", function (e) { document.documentElement.classList.toggle("ba-pip", !!e.on); window.dispatchEvent(new Event("resize")); });
  }
  draw();
})();
