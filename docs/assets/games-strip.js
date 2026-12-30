/* The games page: the game cards in one row, side by side like the live game windows, sliding by themselves at the
   same pace (about 42 px a second), holding 2.5 seconds at the end and then gliding back to the start. They stop
   while a mouse is over them (and carry on when it leaves), and on a touch screen while a finger is on them and for
   3 seconds after. They can always be scrolled by hand (a swipe, a trackpad, the scrollbar, or the arrow keys). */
(function () {
  "use strict";
  var vp = document.querySelector(".gc-viewport");
  if (!vp || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var pos = vp.scrollLeft, hovering = false, touching = false, waitUntil = performance.now() + 2500, visible = true, holdEnd = 0, max = -1, last = null;
  function syncFrom(ms) { waitUntil = Math.max(waitUntil, performance.now() + ms); pos = vp.scrollLeft; }
  vp.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") hovering = true; });
  vp.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") { hovering = false; pos = vp.scrollLeft; } });
  vp.addEventListener("touchstart", function () { touching = true; }, { passive: true });
  vp.addEventListener("touchend", function () { touching = false; syncFrom(3000); }, { passive: true });
  vp.addEventListener("touchcancel", function () { touching = false; syncFrom(3000); }, { passive: true });
  vp.addEventListener("focusin", function () { syncFrom(4000); });
  if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }, { threshold: 0.2 }).observe(vp);
  if (window.ResizeObserver) new ResizeObserver(function () { max = -1; }).observe(vp);
  (function step(now) {
    requestAnimationFrame(step);
    var dt = last === null ? 16.7 : Math.min(50, now - last); last = now;
    if (!visible || document.hidden) return;
    if (max < 0) max = vp.scrollWidth - vp.clientWidth;
    if (hovering || touching) { pos = vp.scrollLeft; return; }
    if (now < waitUntil || max <= 4) return;
    if (holdEnd) {
      if (now >= holdEnd) { holdEnd = 0; vp.scrollTo({ left: 0, behavior: "smooth" }); waitUntil = now + 2600; pos = 0; }
      return;
    }
    if (Math.abs(vp.scrollLeft - Math.round(pos)) > 2) pos = vp.scrollLeft;      // moved by hand: carry on from there
    pos += 0.7 * dt / 16.7;
    if (pos >= max) { pos = max; holdEnd = now + 2500; }
    vp.scrollLeft = Math.round(pos);
  })(performance.now());
})();
