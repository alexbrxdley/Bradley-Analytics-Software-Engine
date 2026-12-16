/* Keeps the site smooth: every looping CSS animation (gold border shimmers, glows, breathing dots...) pauses while its
   element is off screen and starts again as it scrolls back in. The page stops repainting things nobody can see. */
(function () {
  "use strict";
  if (!window.IntersectionObserver || !document.getAnimations) return;
  var st = document.createElement("style");
  st.textContent = ".ba-offscreen,.ba-offscreen *,.ba-offscreen::before,.ba-offscreen::after{animation-play-state:paused!important}";
  (document.head || document.documentElement).appendChild(st);
  var seen = new WeakSet();
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { e.target.classList.toggle("ba-offscreen", !e.isIntersecting); });
  }, { rootMargin: "200px 0px" });
  function scan() {
    document.getAnimations().forEach(function (a) {
      var fx = a.effect, t = fx && fx.target;
      if (!t || t.nodeType !== 1 || seen.has(t) || !fx.getTiming || fx.getTiming().iterations !== Infinity) return;
      if (t === document.documentElement || t === document.body || getComputedStyle(t).position === "fixed") return;
      seen.add(t); io.observe(t);
    });
  }
  function start() { scan(); setInterval(scan, 3000); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
