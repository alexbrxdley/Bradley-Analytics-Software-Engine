/* The menu answers at once. Every page in it is downloaded as soon as this one has settled; the page under the pointer is
   built out of sight (Chrome, Edge), so opening it is only showing it; with a mouse it opens on the press, not on the let-go;
   and its name turns gold that same instant. Safari and Firefox get the downloads (docs/_headers keeps them a minute). */
(function () {
  "use strict";
  var box, was, specs = !!(window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules"));
  var saving = navigator.connection && navigator.connection.saveData, HEAVY = /^\/(index.*|database.*)?$/, built = [], got = {}, rest = 0, went = 0;
  function rules(o) { var s = document.createElement("script"); s.type = "speculationrules"; s.textContent = JSON.stringify(o); document.head.appendChild(s); return s; }
  function links() { return [].filter.call(box.querySelectorAll("a[href]"), function (a) { return a.origin === location.origin && a.pathname !== location.pathname; }); }
  function download() {
    if (saving) return;
    var u = links().map(function (a) { return a.pathname; }).filter(function (p) { return !got[p]; }); if (!u.length) return;
    u.forEach(function (p) { got[p] = 1; });
    if (specs) rules({ prefetch: [{ urls: u, eagerness: "immediate" }] });
    else u.forEach(function (p, i) { setTimeout(function () { fetch(p, { priority: "low", credentials: "same-origin" }).catch(function () {}); }, i * 120); });
  }
  // (Home and the Database start a lot of work of their own, so they're only downloaded; two pages at most wait built)
  function build(a) {
    var p = a.pathname; if (!specs || saving || p === location.pathname || HEAVY.test(p) || built.some(function (b) { return b.p === p; })) return;
    built.push({ p: p, s: rules({ prerender: [{ urls: [p], eagerness: "immediate" }] }) });
    if (built.length > 2) built.shift().s.remove();
  }
  function link(e) { var a = e.target.closest && e.target.closest("a[href]"); return a && box.contains(a) && a.origin === location.origin && a.target !== "_blank" ? a : null; }
  function gold(a) { [].forEach.call(box.querySelectorAll("a.active,a.ba-tapped"), function (x) { if (x !== a) x.classList.remove("active", "ba-tapped"); }); a.classList.add("active"); }
  // (computers: the bar stays and only the page under it changes, assets/frame.js)
  function F(a) { return window.BAFrames && BAFrames.can(a); }
  function start() {
    box = document.querySelector(".site-nav .nav-links"); if (!box) return; was = box.querySelector("a.active");
    box.addEventListener("pointerover", function (e) { if (e.pointerType !== "mouse") return; var a = link(e); clearTimeout(rest); if (a) rest = setTimeout(function () { if (F(a)) BAFrames.near(a); else build(a); }, 35); });
    box.addEventListener("pointerdown", function (e) {
      var a = link(e); if (!a || (a.pathname === location.pathname && !a.search)) return;
      if (e.pointerType !== "mouse") { if (!F(a)) build(a); return; }                  // (a finger may be scrolling: it opens on the tap itself)
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      box.dispatchEvent(new CustomEvent("ba:pick", { detail: a })); gold(a); went = Date.now(); if (F(a)) BAFrames.go(a.href); else location.href = a.href;
    });
    box.addEventListener("click", function (e) { var a = link(e); if (a && F(a) && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && Date.now() - went >= 1500) { e.preventDefault(); if (a.pathname !== location.pathname) box.dispatchEvent(new CustomEvent("ba:pick", { detail: a })); gold(a); BAFrames.go(a.href); return; } if (link(e) && Date.now() - went < 1500 && !e.metaKey && !e.ctrlKey && !e.shiftKey) e.preventDefault(); });      // (already on its way)
    addEventListener("pageshow", function (e) { if (e.persisted) { went = 0; if (was) gold(was); } });
    var later = function () { (window.requestIdleCallback || function (f) { setTimeout(f, 200); })(download, { timeout: 1200 }); };
    var ready = function () { if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true }); };
    if (window.BAShown) BAShown(ready); else ready();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
