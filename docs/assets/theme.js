/* The look: Dark (the default), Light, or whatever the device is set to. Chosen in Settings (the website's account page and
   the app's settings: <div data-ba-theme>), kept on this device under "ba-theme".
   Light is the same design turned over: every dark becomes light, the colours keep their hue (gold stays gold), and
   pictures, videos and film stay just as they are. A dashboard chart keeps its own dark card, since its words are white.
   A page shown inside another (the dashboard, the app's pages) is turned over with the page around it, once. */
(function () {
  "use strict";
  if (window.BATheme) return;
  // (a page can be got ready before it's clicked, see head-extra.html: sound, video and alerts wait until it's really shown)
  window.BAShown = function (f) { if (document.prerendering) document.addEventListener("prerenderingchange", function () { f(); }, { once: true }); else f(); };
  // from page to page (site.css, @view-transition): the menu keeps its place while the page under it changes
  function navName(v) { var n = document.querySelector(".site-nav"); if (n) n.style.viewTransitionName = v; }
  addEventListener("pageswap", function (e) { if (e.viewTransition) navName("ba-nav"); });
  addEventListener("pagereveal", function (e) { if (!e.viewTransition) return; navName("ba-nav"); var off = function () { navName(""); }; e.viewTransition.finished.then(off, off); });
  addEventListener("pageshow", function (e) { if (e.persisted) navName(""); });
  var R = document.documentElement, mq = window.matchMedia ? matchMedia("(prefers-color-scheme: light)") : { matches: false };
  var F = "invert(1) hue-rotate(180deg)", IN = false;
  try { IN = window.top !== window && !!window.parent.document.querySelector && !!window.parent.BATheme; } catch (e) {}
  function get() { try { var v = localStorage.getItem("ba-theme"); return v === "light" || v === "auto" ? v : "dark"; } catch (e) { return "dark"; } }
  function light() { var v = get(); return v === "light" || (v === "auto" && mq.matches); }
  var PICS = "img,video,canvas:not(#bq-backdrop):not(#wall),svg image,iframe[src*='youtube'],iframe[src*='instagram'],iframe[src*='google'],.ls-face,.br-lg";
  // (places that are film, or a scene of their own: they stay dark as a whole)
  var DARK = ".story,.br-stage,.rg-watch,.bam-v,#c3d,.bh-3d,.fr-stage,.fo,.fo-v,.cs-go,.rg-go,.gm-btn:not(.ghost),.gc-go,.gc-play";
  var css = document.createElement("style");
  css.textContent = "html.ba-light:not(.ba-within){filter:" + F + ";background-color:#0b0b0b;min-height:100%}html.ba-light{--live:#ff724c}" +
    "html.ba-light :is(" + PICS + "){filter:" + F + "}html.ba-light :is(" + DARK + "){filter:" + F + "}html.ba-light :is(" + DARK + ") :is(" + PICS + "){filter:none}" +
    "html.ba-light [data-testid='stImage'] img,html.ba-light iframe[title*='interactive']{background:#0d0d0d;border-radius:14px}" +
    "html.ba-light #ba-banner{background:#0d0d0d;border-radius:16px}" +
    ".ba-look{display:inline-flex;gap:4px;padding:4px;border-radius:14px;background:rgba(255,255,255,.07)}.ba-look button{min-height:40px;padding:0 16px;border:0;border-radius:10px;background:none;color:inherit;font:600 14px/1 Inter,'Helvetica Neue',Helvetica,Arial,sans-serif;cursor:pointer}.ba-look button[aria-pressed=true]{background:#F5D370;color:#1a1408}";
  (document.head || R).appendChild(css);
  function show() {
    R.classList.toggle("ba-light", light()); R.classList.toggle("ba-within", IN);
    if (IN) return; var m = document.querySelector("meta[name=theme-color]"); if (m) { if (!m._d) m._d = m.content; m.content = light() ? "#f2f2f2" : m._d; }
  }
  function draw() {
    document.querySelectorAll("[data-ba-theme]").forEach(function (b) {
      b.innerHTML = '<div class="ba-look" role="group" aria-label="Look">' + [["dark", "Dark"], ["light", "Light"], ["auto", "Same as device"]].map(function (o) { return '<button type="button" data-look="' + o[0] + '" aria-pressed="' + (get() === o[0]) + '">' + o[1] + "</button>"; }).join("") + "</div>";
    });
  }
  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-look]"); if (!b) return; try { localStorage.setItem("ba-theme", b.getAttribute("data-look")); } catch (x) {} show(); draw(); });
  addEventListener("storage", function (e) { if (e.key === "ba-theme") { show(); draw(); } });      // (every other open page and frame follows)
  if (mq.addEventListener) mq.addEventListener("change", show);
  window.BATheme = { get: get, light: light, draw: draw };
  show(); if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { show(); draw(); }); else draw();
})();
