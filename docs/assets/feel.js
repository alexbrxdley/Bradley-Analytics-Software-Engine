/* Small things you feel more than see, on every page: the gold line under the menu slides sideways to the page you pick
   (and carries on from where it was on the next page), and messages stack up instead of covering each other. */
(function () {
  "use strict";
  var KEY = "ba:navline", calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches, MS = 340;
  function wide() { return document.documentElement.clientWidth > 800; }
  function start() {
    var box = document.querySelector(".site-nav .nav-links"), act = box && box.querySelector("a.active"); if (!box || !act || calm) return;
    var bar = document.createElement("i"); bar.className = "nav-line"; bar.setAttribute("aria-hidden", "true"); box.appendChild(bar);
    var cur = null, anim = null;
    // where the line belongs under a link: as wide as its word
    function under(a) { var r = document.createRange(); r.selectNodeContents(a); var t = r.getBoundingClientRect(), b = box.getBoundingClientRect(), l = a.getBoundingClientRect(); return { x: t.left - b.left, w: t.width, y: l.bottom - b.top - 4 }; }
    function now() { var r = bar.getBoundingClientRect(), b = box.getBoundingClientRect(); return { x: r.left - b.left, w: r.width, y: r.top - b.top }; }
    function css(p) { return "translate(" + p.x.toFixed(1) + "px," + p.y.toFixed(1) + "px) scaleX(" + (p.w / 100).toFixed(4) + ")"; }
    function put(p) { cur = p; bar.style.transform = css(p); }
    function slide(from, to, ms) { put(to); if (anim) anim.cancel(); if (!bar.animate) return;
      // it stretches toward where it's going, then gathers itself there
      var l = Math.min(from.x, to.x), r = Math.max(from.x + from.w, to.x + to.w), mid = { x: l + (r - l) * (to.x > from.x ? .22 : 0), w: (r - l) * .78, y: to.y };
      anim = bar.animate([{ transform: css(from) }, { transform: css(mid), offset: .45 }, { transform: css(to) }], { duration: ms || MS, easing: "cubic-bezier(.3,.7,.2,1)" }); }
    function home(first) { if (!act) return; if (!wide()) { bar.hidden = true; return; } bar.hidden = false; var to = under(act), from = null; if (!to.w) return;
      if (first) try { var k = JSON.parse(sessionStorage.getItem(KEY)); sessionStorage.removeItem(KEY); if (k && Date.now() - k.t < 6000) from = k; } catch (e) {}
      document.documentElement.classList.add("has-nav-line"); if (from && Math.abs(from.x - to.x) > 2) slide({ x: from.x, w: from.w, y: to.y }, to); else if (!anim || anim.playState !== "running") put(to); }
    home(true); if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { home(); });
    addEventListener("resize", function () { home(); });
    if (window.ResizeObserver) new ResizeObserver(function () { home(); }).observe(box);
    box.addEventListener("click", function (e) { var a = e.target.closest("a"); if (!a || !wide() || a === act || e.defaultPrevented || (window.BAFrames && BAFrames.can(a)) || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; slide(now(), under(a)); });
    box.addEventListener("ba:pick", function (e) { if (wide() && e.detail !== act) { slide(now(), under(e.detail)); if (window.BAFrames && BAFrames.can(e.detail)) act = e.detail; } });      // (assets/quick.js: on the press)
    box.addEventListener("ba:here", function (e) { if (!e.detail) { act = null; bar.style.opacity = "0"; return; } bar.style.opacity = ""; if (e.detail === act) return; var p = now(); act = e.detail; if (wide()) slide(p, under(act)); });      // (a link inside the page, Back, Forward)
    addEventListener("pagehide", function () { if (!bar.hidden && cur) { var p = now(); p.t = Date.now(); try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} } });
    addEventListener("pageshow", function (e) { if (e.persisted) { if (anim) anim.cancel(); home(true); } });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  // messages: when a new one comes, the ones already up move out of its way
  var KIND = ".cm-toast, .nt-toast, .ba-toast, .fd-toast";
  if (window.MutationObserver) new MutationObserver(function (ms) {
    var got = false; ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1 && n.matches(KIND)) got = n; }); }); if (!got) return;
    var all = [].slice.call(document.querySelectorAll("body > " + KIND.split(", ").join(", body > "))).filter(function (t) { return t !== got && !t.classList.contains("out"); }).reverse(), up = got.offsetHeight + 10;
    all.forEach(function (t, i) { t.style.translate = "0 -" + up + "px"; t.style.transition = "translate .28s cubic-bezier(.2,.8,.2,1), opacity .3s"; up += t.offsetHeight + 10; if (i > 1) t.style.opacity = "0"; });
  }).observe(document.body || document.documentElement, { childList: true });
})();
