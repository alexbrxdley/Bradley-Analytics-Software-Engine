/* Keeps the site smooth.
   1. Every looping CSS animation (gold border shimmers, glows, breathing dots...) pauses while its element is off screen
      and starts again as it scrolls back in: the page stops repainting things nobody can see.
   2. While the live game windows or the radio have the screen, the menu's glass stops bending what's behind it (that
      lens is worked out again for every picture that moves under it), and the gold shimmer elsewhere holds still.
   3. The page watches its own speed. If the screen falls behind for a couple of seconds (an older computer, many tabs),
      the decoration steps aside -- <html class="ba-calm"> -- and the games, the plays and the radio get the time. */
(function () {
  "use strict";
  var H = document.documentElement;
  var st = document.createElement("style");
  st.textContent = ".ba-offscreen,.ba-offscreen *,.ba-offscreen::before,.ba-offscreen::after{animation-play-state:paused!important}" +
    "html.ba-live .site-nav.nav-glass.nav-lens::before,html.ba-calm .site-nav::before{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;background:rgba(14,14,16,.92)!important}" +
    "html.ba-live .bq-gold-anim,html.ba-live .brand-text,html.ba-live .site-footer a,html.ba-calm .bq-gold-anim,html.ba-calm .brand-text,html.ba-calm .site-nav a,html.ba-calm .page-content a,html.ba-calm .site-footer a,html.ba-calm .hero-go h1,html.ba-calm .hero-go p,html.ba-calm .hs-bar::after,html.ba-calm .lbx-open,html.ba-calm .ls-rb-name{animation-play-state:paused!important}" +
    "html.ba-calm *{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}";
  (document.head || H).appendChild(st);
  if (window.IntersectionObserver && document.getAnimations) {
    var seen = new WeakSet();
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { e.target.classList.toggle("ba-offscreen", !e.isIntersecting); }); }, { rootMargin: "60px 0px" });
    var scan = function () {
      document.getAnimations().forEach(function (a) {
        var fx = a.effect, t = fx && fx.target;
        if (!t || t.nodeType !== 1 || seen.has(t) || !fx.getTiming || fx.getTiming().iterations !== Infinity) return;
        if (t === H || t === document.body || getComputedStyle(t).position === "fixed") return;
        seen.add(t); io.observe(t);
      });
    };
    var start = function () {
      scan(); setInterval(scan, 4000);
      var strip = document.querySelector(".ls-viewport, #ba-live-strip, .ls-strip");
      if (strip) new IntersectionObserver(function (es) { H.classList.toggle("ba-live", es[0].isIntersecting); }, { threshold: 0.25 }).observe(strip);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  }
  // the page's own speed: how long each picture takes, two seconds at a time
  var last = 0, n = 0, late = 0, bad = 0, good = 0, t0 = performance.now();
  try { if (sessionStorage.getItem("ba:calm")) H.classList.add("ba-calm"); } catch (e) {}
  (function tick(now) {
    requestAnimationFrame(tick);
    if (document.hidden || !last || now - last > 1000) { last = now; n = late = 0; t0 = now; return; }
    n++; if (now - last > 34) late++; last = now;
    if (now - t0 < 2000) return;
    var slow = n > 8 && (late / n > 0.25 || n < 70); n = late = 0; t0 = now;
    if (performance.now() < 6000) return;                       // (the page is still opening)
    if (slow) { bad++; good = 0; } else { good++; bad = 0; }
    if (bad >= 2 && !H.classList.contains("ba-calm")) { H.classList.add("ba-calm"); try { sessionStorage.setItem("ba:calm", "1"); } catch (e) {} }
  })(0);
})();
