/* A row that slides by itself (the live game windows, the dashboard's row of drawings). BAGlide(vp, { stop, speed })
   vp: the scrolling box; its first child is the row. The slide is one animation the browser runs on the graphics card, so
   nothing on the page is worked out again while it moves (setting the scroll position by hand, 60 times a second, made the
   whole page lay itself out every time: that was the lag). A mouse over it, a finger, the scroll bar, a trackpad or an open
   drop-down takes over exactly where it is; it carries on when they're done (3 seconds after a finger). At the end it waits,
   then glides back to the start. stop(): true while something else needs it still. Returns { start(), settle() }. */
(function () {
  "use strict";
  if (window.BAGlide) return;
  window.BAGlide = function (vp, o) {
    o = o || {}; var row = vp.firstElementChild, SPEED = o.speed || 42, W = vp.ownerDocument.defaultView || window;
    if (!row || !row.animate || (W.matchMedia && W.matchMedia("(prefers-reduced-motion: reduce)").matches)) return { start: function () {}, settle: function () {} };
    var an = null, from = 0, dist = 0, hover = false, touch = false, seen = true, wait = W.performance.now() + 2500, end = 0;
    // (where it has slid to becomes its real scroll position, and the animation is gone: from here it's an ordinary row)
    function settle() {
      if (!an) return; var p = an.effect.getComputedTiming().progress; if (p == null) p = an.playState === "finished" ? 1 : 0;
      an.onfinish = null; an.cancel(); an = null; vp.scrollLeft = from + dist * p;
    }
    function hold(ms) { settle(); end = 0; wait = Math.max(wait, W.performance.now() + ms); }
    vp.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") { hover = true; settle(); } });
    vp.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") { hover = false; wait = Math.max(wait, W.performance.now() + 250); } });
    vp.addEventListener("touchstart", function () { touch = true; hold(0); }, { passive: true });
    ["touchend", "touchcancel"].forEach(function (n) { vp.addEventListener(n, function () { touch = false; hold(3000); }, { passive: true }); });
    vp.addEventListener("wheel", function (e) { if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) hold(2500); }, { passive: true });
    vp.addEventListener("pointerdown", function () { hold(1200); }); vp.addEventListener("focusin", function () { hold(4000); });
    if (W.IntersectionObserver) new W.IntersectionObserver(function (es) { seen = es[0].isIntersecting; if (an) { if (seen) an.play(); else an.pause(); } }, { threshold: 0.05 }).observe(vp);
    if (W.ResizeObserver) { var w0 = 0; new W.ResizeObserver(function () { var w = row.offsetWidth; if (Math.abs(w - w0) > 2) { w0 = w; settle(); } }).observe(row); }
    // (looked at four times a second, not sixty: starting, stopping and the wait at the end are all there is to decide)
    var t = W.setInterval(function () {
      if (!vp.isConnected) { W.clearInterval(t); return; } var now = W.performance.now();
      if (o.stop && o.stop()) { settle(); end = 0; wait = Math.max(wait, now + 3000); return; }
      if (an || hover || touch || !seen || now < wait || document.hidden) return;
      if (end) { if (now < end) return; end = 0; vp.scrollTo({ left: 0, behavior: "smooth" }); wait = now + 2600; return; }
      from = vp.scrollLeft; dist = vp.scrollWidth - vp.clientWidth - from;
      if (dist < 4) { if (from > 4) end = now + 2500; return; }
      an = row.animate([{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(" + -dist + "px,0,0)" }], { duration: dist / SPEED * 1000, easing: "linear", fill: "forwards" });
      an.onfinish = function () { settle(); end = W.performance.now() + 2500; };
    }, 250);
    return { start: function () { settle(); end = 0; vp.scrollLeft = 0; }, settle: settle, hold: hold };
  };
})();
