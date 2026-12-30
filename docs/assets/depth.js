/* Cards with depth: the one in the middle comes forward, the ones beside it lean back and darken.
   BADepth(box, { onOpen(card, i), start }) -- box's children are the cards. Swipe or drag, tap a card at the side to bring
   it to the middle, the arrows, or the keyboard's arrows. A tap on the middle card does what the card does (its link, or
   onOpen). Used by the Games page, the Portfolio's folders and the Reel Generator. Nothing moves by itself. */
(function () {
  "use strict";
  if (window.BADepth) return;
  var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.BADepth = function (box, o) {
    o = o || {}; if (box._depth) return box._depth;
    var cards = [].slice.call(box.children), n = cards.length, at = Math.min(n - 1, Math.max(0, o.start == null ? 1 : o.start)), drag = null, muted = 0; if (!n) return null;
    box.classList.add("dp"); cards.forEach(function (c) { c.classList.add("dp-c"); c.setAttribute("draggable", "false"); });
    var nav = document.createElement("div"); nav.className = "dp-nav"; nav.innerHTML = '<button type="button" class="dp-a" data-d="-1" aria-label="Previous"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span class="dp-n" aria-live="polite"></span><button type="button" class="dp-a" data-d="1" aria-label="Next"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>';
    box.parentNode.insertBefore(nav, box.nextSibling);
    function lay(off, now) {
      var w = cards[0].offsetWidth, W = box.clientWidth, step = Math.min(w * 0.72, Math.max(w * 0.34, (W - w) / 2 * 0.62 + w * 0.12));
      cards.forEach(function (c, i) {
        var d = i - at - off, a = Math.abs(d), s = Math.max(-1, Math.min(1, d)), f = Math.min(a, 1), hide = a > 2.6;
        c.style.transition = now || calm ? "none" : "";
        c.style.transform = "translate(-50%,0) translate3d(" + (d === 0 ? 0 : s * step + (d - s) * step * 0.55).toFixed(1) + "px," + (f * 8).toFixed(1) + "px," + (-a * 130).toFixed(0) + "px) rotateY(" + (-s * 26).toFixed(1) + "deg)";
        c.style.zIndex = 50 - Math.round(a * 10); c.style.setProperty("--dim", Math.min(0.72, a * 0.44).toFixed(2)); c.style.visibility = hide ? "hidden" : "";
        c.classList.toggle("dp-on", !off && d === 0); c.setAttribute("aria-hidden", String(a > 0.5)); if (c.tabIndex !== undefined) c.tabIndex = d === 0 ? 0 : -1;
      });
      nav.querySelector(".dp-n").textContent = (Math.max(0, Math.min(n - 1, Math.round(at + off))) + 1) + " of " + n;
      nav.children[0].disabled = at === 0; nav.children[2].disabled = at === n - 1;
    }
    function size() { var h = 0; cards.forEach(function (c) { h = Math.max(h, c.offsetHeight); }); if (h) box.style.height = h + 26 + "px"; lay(0, true); }
    function go(i) { at = Math.max(0, Math.min(n - 1, i)); lay(0); if (o.onMove) o.onMove(cards[at], at); }
    nav.addEventListener("click", function (e) { var b = e.target.closest("[data-d]"); if (b) go(at + +b.getAttribute("data-d")); });
    nav.hidden = n < 2;
    box.addEventListener("pointerdown", function (e) { if (e.button) return; drag = { x: e.clientX, y: e.clientY, d: 0, t: e.timeStamp, id: e.pointerId }; });
    addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return; var dx = e.clientX - drag.x;
      if (!drag.d) { if (Math.abs(dx) < 7) return; if (Math.abs(e.clientY - drag.y) > Math.abs(dx)) { drag = null; return; } }
      drag.d = dx; var off = -dx / (cards[0].offsetWidth * 0.72); if (at + off < 0 || at + off > n - 1) off *= 0.3; lay(off, true);
    });
    // a trackpad's (or a sideways wheel's) scroll: the cards follow it, and the nearest one settles in the middle
    var slid = 0, slideT = 0;
    box.addEventListener("wheel", function (e) {
      var dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; if (Math.abs(dx) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return; e.preventDefault();
      slid += dx * (e.deltaMode ? 30 : 1) / (cards[0].offsetWidth * 0.72); slid = Math.max(-at - 0.25, Math.min(n - 1 - at + 0.25, slid)); lay(slid, true);
      clearTimeout(slideT); slideT = setTimeout(function () { var k = Math.round(slid) || (Math.abs(slid) > 0.18 ? (slid > 0 ? 1 : -1) : 0); slid = 0; go(at + k); }, 110);
    }, { passive: false });
    function up(e) { if (!drag || e.pointerId !== drag.id) return; var g = drag; drag = null; if (!g.d) return; muted = Date.now() + 80; var fast = Math.abs(g.d) / Math.max(1, e.timeStamp - g.t) > 0.4, off = -g.d / (cards[0].offsetWidth * 0.72); go(at + (Math.round(off) || (fast ? (g.d < 0 ? 1 : -1) : 0))); }
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
    box.addEventListener("dragstart", function (e) { e.preventDefault(); });
    box.addEventListener("click", function (e) {
      if (Date.now() < muted) { e.preventDefault(); e.stopPropagation(); return; }
      var c = e.target.closest(".dp-c"), i = cards.indexOf(c); if (i < 0) return;
      if (i !== at) { e.preventDefault(); e.stopPropagation(); go(i); } else if (o.onOpen) { e.preventDefault(); o.onOpen(c, i); }
    }, true);
    box.addEventListener("keydown", function (e) { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); go(at + (e.key === "ArrowRight" ? 1 : -1)); try { cards[at].focus({ preventScroll: true }); } catch (x) {} } else if (e.key === "Enter" && o.onOpen && e.target === cards[at]) { e.preventDefault(); o.onOpen(cards[at], at); } });
    size(); if (window.ResizeObserver) { var W0 = 0; new ResizeObserver(function () { if (box.clientWidth !== W0) { W0 = box.clientWidth; size(); } }).observe(box); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
    return (box._depth = { go: go, size: size, at: function () { return at; } });
  };
  // the pages' own: <div data-depth>
  function all() { document.querySelectorAll("[data-depth]").forEach(function (b) { window.BADepth(b, { start: b.hasAttribute("data-start") ? +b.getAttribute("data-start") : 1 }); }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", all); else all();
})();
