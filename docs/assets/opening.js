/* The opening: the logo as solid metal, spinning and locking together, before the app (or the website, once it's been added
   to a phone's or computer's home screen) shows. It was rendered once, ahead of time (tools/opening/open.py), so a phone
   only has to play it: nothing the app does while it starts can slow it down.
   Low Power Mode on an iPhone doesn't let a video start by itself: then the same thing plays as a moving picture.
   Once each time the app is opened; a tap skips it; Settings > Opening animation turns it off. */
(function () {
  "use strict";
  var H = document.documentElement, app = /^\/ba-app(\/|$)/.test(location.pathname), on = true, done = false;
  function own() { try { return window.top === window && (navigator.standalone === true || matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches) && !/BradleyAnalyticsApp/.test(navigator.userAgent); } catch (e) { return false; } }
  function boot() { if (document.body) document.body.classList.remove("booting"); else document.addEventListener("DOMContentLoaded", boot); }
  // ---- nothing else happens while the logo turns: the app's scripts (ba-app/index.html marks them text/ba-hold) are only
  //      downloaded, and start once its last frame is standing still; that frame stays until the app is drawn and the phone
  //      is quiet again, then fades. So every frame of it is drawn, on any phone.
  var parsed = false, free = false, ran = false, up = false;
  function run() {
    if (ran || !parsed || !free) return; ran = true;
    var list = [].slice.call(document.querySelectorAll('script[type="text/ba-hold"]')), wait = [], left = list.length, add = document.addEventListener;
    function all() { document.addEventListener = add; wait.forEach(function (f) { try { f.call(document, new Event("DOMContentLoaded")); } catch (e) { setTimeout(function () { throw e; }); } }); up = true; }
    if (!left) { up = true; return; }
    document.addEventListener = function (t, f, o) { if (t === "DOMContentLoaded" && document.readyState !== "loading") { wait.push(f); return; } return add.call(document, t, f, o); };      // (it has already happened by now)
    list.forEach(function (h) { var s = document.createElement("script"); s.async = false; s.src = h.getAttribute("data-src"); s.onload = s.onerror = function () { if (!--left) all(); }; document.body.appendChild(s); });
  }
  function release() { free = true; run(); }
  window.BAOpen = { ready: function () {
    parsed = true;
    if (!free) document.querySelectorAll('script[type="text/ba-hold"]').forEach(function (h) { var l = document.createElement("link"); l.rel = "preload"; l.as = "script"; l.href = h.getAttribute("data-src"); document.head.appendChild(l); });
    run();
  } };
  if (!app && !own()) return;
  try { on = JSON.parse(localStorage.getItem("baapp:splash") || "true") !== false; } catch (e) {}
  try { if (sessionStorage.getItem("baapp:opened")) on = false; sessionStorage.setItem("baapp:opened", "1"); } catch (e) {}
  if (!on) { boot(); release(); return; }
  setTimeout(release, 6500);                      // (whatever happens to the opening, the app starts)
  var B = "/assets/opening/", V = "?v=4", calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var css = document.createElement("style");
  css.textContent = ".ba-open{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:#000;opacity:1;will-change:opacity;transition:opacity .6s cubic-bezier(.4,0,.3,1);touch-action:none}.ba-open>div{position:relative;width:min(94vw,76vh,560px);aspect-ratio:1;transform:translateZ(0);contain:strict}" +
    ".ba-open :is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}.ba-open.out{opacity:0;pointer-events:none}.ba-open .in{animation:baOpenIn .3s ease both}@keyframes baOpenIn{from{opacity:0}}";
  (document.head || H).appendChild(css);
  var box = document.createElement("div"), pic = document.createElement("div"); box.className = "ba-open"; box.setAttribute("aria-hidden", "true"); box.appendChild(pic); H.appendChild(box);
  // (the app draws itself behind the opening's last frame, so the fade has the phone to itself too)
  function end() {
    if (done) return; done = true; release(); var t0 = performance.now(), last = t0, calmN = 0;
    (function look(n) {
      var gap = n - last; last = n; if (app && !up && n - t0 < 2500) return requestAnimationFrame(look);
      calmN = gap > 0 && gap < 42 ? calmN + 1 : 0; if (calmN >= 5 || n - t0 > 3200) return leave(); requestAnimationFrame(look);      // (five frames in a row on time: the fade is smooth too)
    })(t0);
  }
  function leave() { boot(); box.classList.add("out"); setTimeout(function () { box.remove(); css.remove(); }, 700); }
  // the logo's last second isn't shown: the app is started while the logo is still coming up (the film plays by itself, whatever the app is
  // doing), so it has long been drawn by the time the logo, still turning, fades into it. The fade waits for the phone to be free: six
  // pictures in a row on time. The film goes on meanwhile, so nothing ever stands still
  var CUT = 1.5;
  function early() {
    if (done) return; release(); var t0 = performance.now(), last = t0, ok = 0;
    (function look(n) { if (done) return; var gap = n - last; last = n; ok = gap > 0 && gap < 24 ? ok + 1 : gap ? 0 : ok; if ((app && !up || ok < 6) && n - t0 < 1000) return requestAnimationFrame(look); done = true; leave(); })(t0);
  }
  function put(el) { pic.textContent = ""; pic.appendChild(el); return el; }
  function still() { if (done) return; var i = new Image(); i.className = "in"; i.src = B + "still.webp" + V; put(i); setTimeout(end, 900); }
  function moving() {                                              // (the moving picture)
    if (done) return; var i = new Image(), go = function () { if (done) return; clearTimeout(late); put(i); setTimeout(release, 150); setTimeout(early, CUT * 1000); }, late = setTimeout(function () { i.onload = null; still(); }, 2200);
    i.onload = go; i.onerror = function () { clearTimeout(late); still(); }; i.src = B + "open.webp" + V;
  }
  // the film is kept on the phone after the first time: it never waits for the internet again
  function saved(u) {
    var net = function (c) { return fetch(u).then(function (r) { if (!r.ok) throw 0; if (c) { c.keys().then(function (K) { K.forEach(function (k) { if (k.url.indexOf(u) < 0) c.delete(k); }); }); c.put(u, r.clone()).catch(function () {}); } return r.blob(); }); };
    if (!window.caches) return net(); return caches.open("ba-opening").then(function (c) { return c.match(u).then(function (r) {
      if (r) return r.blob();
      // (a new film: the one that's on the phone plays this time, and the new one is fetched for the next, once the app is up)
      return c.keys().then(function (K) { return K.length ? c.match(K[K.length - 1]) : null; }).then(function (o) { if (!o) return net(c); setTimeout(function () { net(c).catch(function () {}); }, 9000); return o.blob(); });
    }); }).catch(function () { return net(); });
  }
  // it starts when it's ready to play through and the page behind it has been read: a start in the middle of that stutters
  function quiet(v, go) {
    var t0 = performance.now(), last = t0, n = 0, went = false;
    (function look(t) { if (went) return; var gap = t - last; last = t; n = gap > 0 && gap < 42 ? n + 1 : 0; if ((v.readyState >= 4 && (parsed || document.readyState !== "loading") && n >= 3) || t - t0 > 900) { went = true; return go(); } requestAnimationFrame(look); })(t0);
  }
  function film() {
    var v = document.createElement("video"), state = 0; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", ""); v.disablePictureInPicture = true;
    function no() { if (state === 2 || done) return; state = 2; try { localStorage.setItem("ba:openpic2", String(Date.now())); } catch (e) {} moving(); }
    var late = setTimeout(function () { if (state === 0) { state = 2; still(); } }, 3400);
    saved(B + "open.mp4?v=5").then(function (b) {
      if (state || done) return; clearTimeout(late); state = 1; v.preload = "auto"; v.src = URL.createObjectURL(new Blob([b], { type: "video/mp4" })); put(v); v.onended = early; v.onerror = no; (function look() { if (done) return; if (v.currentTime > 0.12) release(); if (v.currentTime >= CUT) return early(); requestAnimationFrame(look); })();
      quiet(v, function () { if (done || state !== 1) return;
      // (only a phone that refuses to start a video gets the moving picture; one that is just slow to start is waited for)
      var p = v.play(); if (p && p.catch) p.catch(function (e) { if (!e || e.name !== "AbortError") no(); });
      setTimeout(function () { if (state === 1 && !done && v.currentTime < 0.05) { state = 2; still(); } }, 1900); setTimeout(function () { if (state === 1) end(); }, 4200);
      });

    }).catch(function () { clearTimeout(late); if (!state) { state = 2; still(); } });
  }
  box.addEventListener("pointerdown", end);
  if (calm) still();
  else { var saver = 0; try { saver = +localStorage.getItem("ba:openpic2") || 0; } catch (e) {} if (Date.now() - saver < 6 * 36e5) moving(); else film(); }
})();
