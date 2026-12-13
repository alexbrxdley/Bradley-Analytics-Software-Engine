/* Bradley Analytics accounts (Supabase), on every page.

   - The account button in the menu bar: a person outline when signed out, your initial when signed in (Account page).
   - window.BAAccount, for the other scripts: ready (a promise), user(), profile(), username(), saveScore(), signOut(),
     onChange(fn), client (the Supabase client).
   - Visitor numbers for the admin page: each page opened is recorded once (the page, the part of the home page you're
     on, phone/tablet/computer, the site you came from -- no IP address, no name), and everyone on the site right now
     shows on the admin page live (Supabase Realtime presence).
   - Your live game alert settings and your leaderboard name follow your account to any device.

   The Supabase address and public key come from _config.yml (filled in from the repo's secrets when the site is
   published). Without them, nothing here runs and the account button stays hidden. */
(function () {
  "use strict";
  if (window.BAAccount) return;
  var CFG = window.BA_SB || {};
  var URL_ = String(CFG.url || "").trim(), KEY = String(CFG.key || "").trim();
  var LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
  var on = !!(URL_ && KEY && /^https:\/\//.test(URL_));
  var listeners = [], state = { user: null, profile: null };
  var readyRes, readyRej;
  var api = window.BAAccount = {
    configured: on,
    ready: new Promise(function (res, rej) { readyRes = res; readyRej = rej; }),
    client: null,
    user: function () { return state.user; },
    profile: function () { return state.profile; },
    username: function () { return state.profile && state.profile.username || null; },
    isAdmin: function () { return !!(state.profile && state.profile.is_admin); },
    onChange: function (fn) { listeners.push(fn); try { fn(state); } catch (e) {} },
    saveScore: saveScore,
    signOut: function () { return api.ready.then(function (c) { return c.auth.signOut(); }); },
    refresh: function () { return loadProfile(); },
    visitor: visitor
  };
  api.ready.catch(function () {});
  if (!on) { readyRej(new Error("accounts aren't set up yet")); return; }

  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function visitor() {
    var v = store("ba:visitor");
    if (!v) { v = "v" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store("ba:visitor", v); }
    return v;
  }
  function emit() { listeners.forEach(function (fn) { try { fn(state); } catch (e) {} }); paintButton(); }

  // ------------------------------------------------------------ the account button in the menu bar
  function paintButton() {
    document.querySelectorAll(".ba-acct").forEach(function (b) {
      b.hidden = false;
      var name = api.username() || (state.user && (state.user.user_metadata || {}).full_name) || "";
      if (state.user) {
        b.classList.add("in");
        b.innerHTML = '<span class="ba-acct-i">' + (name ? name.trim().charAt(0).toUpperCase() : "&#10003;") + "</span>";
        b.title = "Your account" + (name ? " (" + name + ")" : "");
      } else {
        b.classList.remove("in");
        b.innerHTML = PERSON;
        b.title = "Sign in";
      }
    });
  }
  var PERSON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintButton); else paintButton();

  // ------------------------------------------------------------ Supabase
  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = LIB; s.async = true;
      s.onload = function () { window.supabase ? res(window.supabase) : rej(new Error("no supabase")); };
      s.onerror = function () { rej(new Error("couldn't load accounts")); };
      document.head.appendChild(s);
    });
  }
  // the Account page needs the client at once; every other page loads it once the page is idle
  var urgent = /account\.html|admin\.html/.test(location.pathname) || /access_token=|code=|type=recovery/.test(location.hash + location.search);
  (urgent ? function (f) { f(); } : (window.requestIdleCallback ? function (f) { requestIdleCallback(f, { timeout: 4000 }); } : function (f) { setTimeout(f, 1500); }))(start);

  function start() {
    loadLib().then(function (sb) {
      var c = sb.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      api.client = c;
      c.auth.onAuthStateChange(function (ev, session) {
        var was = state.user && state.user.id;
        state.user = session ? session.user : null;
        if (ev === "PASSWORD_RECOVERY") api.recovering = true;
        if ((state.user && state.user.id) !== was) { state.profile = null; loadProfile(); }
        else emit();
      });
      return c.auth.getSession().then(function (r) {
        state.user = r.data && r.data.session ? r.data.session.user : null;
        return loadProfile();
      }).then(function () { readyRes(c); track(); });
    }).catch(function (e) { readyRej(e); });
  }

  function loadProfile() {
    var c = api.client;
    if (!c || !state.user) { state.profile = null; emit(); return Promise.resolve(null); }
    return c.from("profiles").select("*").eq("id", state.user.id).maybeSingle().then(function (r) {
      state.profile = r.data || { id: state.user.id };
      syncAlerts(); syncName();
      c.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", state.user.id).then(function () {});
      emit();
      return state.profile;
    }, function () { emit(); return null; });
  }

  // your live game alert settings (assets/notify.js keeps them on this device as "ba-notify"): a device without its own
  // takes your account's; otherwise this device's are saved to your account
  function syncAlerts() {
    var local = null; try { local = localStorage.getItem("ba-notify"); } catch (e) {}
    var acct = state.profile && state.profile.alert_prefs;
    if (!local && acct) { try { localStorage.setItem("ba-notify", JSON.stringify(acct)); } catch (e) {} return; }
    if (local && JSON.stringify(acct || null) !== local) {
      var val; try { val = JSON.parse(local); } catch (e) { return; }
      api.client.from("profiles").update({ alert_prefs: val }).eq("id", state.user.id).then(function () { state.profile.alert_prefs = val; });
    }
  }
  // the games use your account's name on the leaderboards
  function syncName() { if (state.profile && state.profile.username) store("bag:name", state.profile.username); }

  // a game's result, kept on your account (your best of the day for each game)
  function saveScore(game, day, score, extra) {
    if (!state.user || !api.client || typeof score !== "number" || !isFinite(score)) return Promise.resolve(null);
    var c = api.client;
    return c.from("game_scores").select("score").eq("user_id", state.user.id).eq("game", game).eq("day", day).maybeSingle().then(function (r) {
      if (r.data && Number(r.data.score) >= score) return null;
      return c.from("game_scores").upsert({ user_id: state.user.id, game: game, day: day, score: score, extra: extra || {} }, { onConflict: "user_id,game,day" });
    }).catch(function () { return null; });
  }

  // ------------------------------------------------------------ visitor numbers (the admin page)
  function device() {
    var ua = navigator.userAgent;
    if (/iPad|Tablet/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "tablet";
    if (/iPhone|iPod|Android.*Mobile|Mobile/i.test(ua)) return "phone";
    return "computer";
  }
  function pagePath() { var p = location.pathname.replace(/\/index\.html$/, "/"); return p || "/"; }
  function referrer() {
    try { var r = new URL(document.referrer); return /bradley-analytics\.com$/.test(r.hostname) ? "" : r.hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }
  // which part of the home page you're looking at
  var HOME_PARTS = [["live-strip", "Live game windows"], ["live-boards", "Live Leaderboards"], ["dashboard", "Dashboard"],
    ["ba-home-book", "The Book"], ["ba-insta-home", "Instagram"]];
  var section = null, channel = null;
  function track() {
    if (/admin\.html/.test(location.pathname)) return;           // (your own admin page isn't counted)
    var c = api.client, path = pagePath();
    c.from("page_views").insert({ path: path, visitor: visitor(), device: device(), referrer: referrer() || null,
      user_id: state.user ? state.user.id : null }).then(function () {});
    channel = c.channel("site-presence", { config: { presence: { key: visitor() } } });
    var say = function () {
      if (!channel) return;
      channel.track({ path: path, section: section, title: document.title.replace(/ - Bradley Analytics Software Engine$/, ""),
        user: api.username(), device: device(), at: Date.now() });
    };
    channel.subscribe(function (st) { if (st === "SUBSCRIBED") say(); });
    api.onChange(function () { say(); });
    if (path === "/" && "IntersectionObserver" in window) {
      var seen = {};
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { seen[e.target._baPart] = e.isIntersecting ? e.intersectionRatio : 0; });
        var best = null, r = 0;
        Object.keys(seen).forEach(function (k) { if (seen[k] > r) { r = seen[k]; best = k; } });
        if (best !== section) { section = best; say(); }
      }, { threshold: [0, .25, .5, .75] });
      HOME_PARTS.forEach(function (p) {
        var el = document.getElementById(p[0]) || document.querySelector("." + p[0]);
        if (el) { el._baPart = p[1]; io.observe(el); }
      });
    }
  }
})();
