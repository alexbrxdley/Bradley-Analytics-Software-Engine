/* Website pages opened inside the app (app/): the Database, the games, the Account page and the rest are the website's
   own pages, shown in the app as the app's own screens -- without the website's menu bar, tape, footer, backdrop or
   radio button, see-through so the app's wallpaper shows behind them, and starting under the app's top bar (the page
   scrolls under the app's glass top bar and tab bar). Runs first thing in <head> on every page (_includes/head-extra.html),
   and only when the page is inside the app.

   - A link to the home page, the Database, the games or the Account page switches the app to that tab.
   - The app's top bar offers Back once you've gone further than the tab's first page.
   - "Fit" frames (the Account tab, where the app's own settings follow the page): the frame is as tall as the page.
   - At the bottom: the Bradley Analytics logo | the gold Instagram logo (@bradleyanalytics). */
(function () {
  "use strict";
  var app = null;
  try { if (window.top !== window.self && window.top.BAApp && window.top.location.origin === location.origin) app = window.top.BAApp; } catch (e) {}
  if (!app) return;
  var html = document.documentElement, frame = null;
  try { frame = window.frameElement; } catch (e) {}
  var fit = !!(frame && frame.hasAttribute("data-fit")), plain = !!(frame && frame.hasAttribute("data-plain"));   // (plain: a page over the app, under its own bar)
  html.classList.add("ba-inapp");
  if (fit) html.classList.add("ba-fit");
  var ins = (app.insets && app.insets()) || { top: 0, bottom: 0 };
  html.style.setProperty("--ba-app-top", (fit || plain ? 0 : ins.top) + "px");
  html.style.setProperty("--ba-app-bottom", (fit ? 0 : plain ? 20 : ins.bottom) + "px");

  var st = document.createElement("style");
  st.textContent =
    "html.ba-inapp,html.ba-inapp body{background:transparent!important;background-image:none!important}" +
    "html.ba-inapp body{min-height:100vh;box-sizing:border-box;padding-top:var(--ba-app-top);padding-bottom:calc(var(--ba-app-bottom) + 8px)}" +
    "html.ba-inapp body::before,html.ba-inapp body::after{display:none!important}" +
    "html.ba-inapp .site-nav,html.ba-inapp #ba-top-tape,html.ba-inapp .ls-tapebar,html.ba-inapp .site-footer,html.ba-inapp #bq-backdrop," +
    "html.ba-inapp .br-fab,html.ba-inapp .br-stage,html.ba-inapp .ba-app-banner,html.ba-inapp .db-seo{display:none!important}" +
    "html.ba-fit,html.ba-fit body{min-height:0!important;height:auto!important;overflow:hidden!important}" +
    "html.ba-inapp .page-content{padding-top:12px}" +
    ".ba-inapp-foot{display:flex;align-items:center;justify-content:center;gap:16px;padding:26px 0 18px;margin:0;opacity:.95}" +
    ".ba-inapp-foot img{width:30px;height:30px;object-fit:contain}" +
    ".ba-inapp-foot i{width:1px;height:26px;background:rgba(255,255,255,.28)}" +
    ".ba-inapp-foot a{display:inline-flex;line-height:0}";
  (document.head || html).appendChild(st);

  // ---- links: the home page, the Database, the games and the Account page are the app's tabs
  var DB = /^\/(database(\.html)?|players|teams|seasons|draft|leaders|shot-charts)(\/|$|\?)/;
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || a.hasAttribute("download") || /^(mailto|tel|sms|javascript):/i.test(a.getAttribute("href"))) return;
    var u; try { u = new URL(a.getAttribute("href"), location.href); } catch (err) { return; }
    if (u.origin !== location.origin) {               // another site: the phone's browser (the app stays put)
      e.preventDefault(); try { app.external(u.href); } catch (err) { window.open(u.href, "_blank", "noopener"); }
      return;
    }
    if (a.target === "_blank") {                        // (one of the site's pages that opens on its own, like Blacktop:
      e.preventDefault();                               //  full screen over the app, with a close button)
      try { app.open(u.pathname + u.search + u.hash, (a.getAttribute("aria-label") || a.textContent || "").trim()); } catch (err) { location.href = u.href; }
      return;
    }
    var p = u.pathname.replace(/\/index\.html$/, "/");
    var to = p === "/" ? "home" : /^\/games(\.html)?$/.test(p) ? "games" : /^\/account(\.html)?$/.test(p) ? "me" : DB.test(p + u.search) ? "db" : null;
    if (!to) return;                                    // any other page opens right here
    var mine = (frame && frame.getAttribute("data-tab")) || "";
    if (to === mine && to !== "db") return;             // (this tab's own pages)
    if (to === "db" && mine === "db") return;
    e.preventDefault();
    try { app.route(to, u.pathname + u.search + u.hash); } catch (err) {}
  }, true);

  // ---- tell the app where this page is (its top bar shows Back past the tab's first page)
  var last = "";
  function tell() {
    var here = location.pathname + location.search;
    if (here === last) return;
    last = here;
    try { app.pageChanged(frame, here, document.title); } catch (e) {}
  }
  addEventListener("load", tell); addEventListener("popstate", tell); setInterval(tell, 900);

  // ---- the footer: the logo | the gold Instagram logo
  function foot() {
    if (fit || document.querySelector(".ba-inapp-foot")) return;
    var f = document.createElement("div");
    f.className = "ba-inapp-foot";
    f.innerHTML = '<img src="/assets/footer-icon.png" alt="Bradley Analytics"><i></i>' +
      '<a href="https://www.instagram.com/bradleyanalytics/" aria-label="@bradleyanalytics on Instagram">' + (app.igIcon ? app.igIcon(28) : "Instagram") + "</a>";
    document.body.appendChild(f);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", foot); else foot();

  // ---- fit frames: as tall as the page
  if (fit && frame) {
    var size = function () {
      var b = document.body; if (!b) return;
      var h = Math.ceil(Math.max(b.scrollHeight, b.getBoundingClientRect().height));
      if (h && Math.abs((parseInt(frame.style.height, 10) || 0) - h) > 1) frame.style.height = h + "px";
    };
    var start = function () { size(); if (window.ResizeObserver) new ResizeObserver(size).observe(document.body); setInterval(size, 1500); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  }
})();
