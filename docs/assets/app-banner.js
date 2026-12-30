/* "Get the app": on a phone's browser, a liquid-glass bar slides up at the bottom of the website a moment after the
   page opens -- the app icon, its name and a GET button that opens the phone's own app store (the App Store on an
   iPhone, Google Play on Android). Its x hides it for a week. Never inside the app itself, the installed home-screen
   app, or a page shown inside another page.

   Once the app is listed, put its store pages in APP_STORE and GOOGLE_PLAY below. */
(function () {
  "use strict";
  var APP_STORE = "https://apps.apple.com/";                 // later: https://apps.apple.com/app/bradley-analytics/id...
  var GOOGLE_PLAY = "https://play.google.com/store/apps";    // later: https://play.google.com/store/apps/details?id=com.bradleyanalytics.app
  var KEY = "ba:appbanner:hide";
  if (window.__baAppBanner) return; window.__baAppBanner = 1;
  var ua = navigator.userAgent || "";
  var IOS = /iPhone|iPod/.test(ua), AND = /Android/.test(ua) && /Mobile/.test(ua);
  if (!IOS && !AND) return;
  var html = document.documentElement;
  if (html.classList.contains("ba-inapp") || window.Capacitor || navigator.standalone ||
      (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || /^\/ba-app(\/|$)/.test(location.pathname)) return;
  try { if (window.self !== window.top) return; } catch (e) { return; }
  try { if (Date.now() < (+localStorage.getItem(KEY) || 0)) return; } catch (e) {}

  var css = document.createElement("style");
  css.textContent =
    ".ba-app-banner{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:9000;display:flex;align-items:center;gap:12px;" +
    "padding:11px 12px 11px 10px;border-radius:24px;color:#fff;font:400 13px/1.25 -apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif;" +
    "background:linear-gradient(135deg,rgba(255,255,255,.16),rgba(255,255,255,.05) 40%,rgba(255,255,255,.08));" +
    "backdrop-filter:blur(26px) saturate(1.7);-webkit-backdrop-filter:blur(26px) saturate(1.7);" +
    "border:1px solid rgba(255,255,255,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -1px 0 rgba(255,255,255,.06),0 14px 40px rgba(0,0,0,.45);" +
    "transform:translateY(140%);opacity:0;transition:transform .55s cubic-bezier(.2,.9,.25,1.15),opacity .35s}" +
    ".ba-app-banner.on{transform:none;opacity:1}" +
    ".ba-app-banner .x{flex:none;width:24px;height:24px;border-radius:50%;border:0;padding:0;background:rgba(255,255,255,.14);color:#fff;font-size:15px;line-height:24px;cursor:pointer}" +
    ".ba-app-banner img{flex:none;width:46px;height:46px;border-radius:11px;box-shadow:0 2px 8px rgba(0,0,0,.4)}" +
    ".ba-app-banner .t{flex:1;min-width:0}.ba-app-banner b{display:block;font-weight:700;font-size:14.5px;letter-spacing:.005em}" +
    ".ba-app-banner small{display:block;color:rgba(255,255,255,.72);font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ba-app-banner .get{flex:none;padding:8px 18px;border-radius:999px;font-weight:800;font-size:13.5px;letter-spacing:.04em;color:#111;text-decoration:none;" +
    "background:linear-gradient(135deg,#FFF0B8,#F5D370 45%,#B8860B);box-shadow:0 2px 10px rgba(212,175,55,.45)}";
  document.head.appendChild(css);

  function show() {
    var b = document.createElement("div");
    b.className = "ba-app-banner"; b.setAttribute("role", "region"); b.setAttribute("aria-label", "Get the Bradley Analytics app");
    b.innerHTML = '<button type="button" class="x" aria-label="Not now">&times;</button><img src="/assets/icon-192.png" alt="">' +
      '<div class="t"><b>Bradley Analytics</b><small>Live games &amp; the Database</small></div>' +
      '<a class="get" href="' + (IOS ? APP_STORE : GOOGLE_PLAY) + '" target="_blank" rel="noopener">GET</a>';
    document.body.appendChild(b);
    requestAnimationFrame(function () { requestAnimationFrame(function () { b.classList.add("on"); }); });
    b.querySelector(".x").addEventListener("click", function () {
      try { localStorage.setItem(KEY, String(Date.now() + 7 * 864e5)); } catch (e) {}
      b.classList.remove("on"); setTimeout(function () { b.remove(); }, 600);
    });
  }
  function later() { setTimeout(show, 2500); }
  if (document.readyState === "complete") later(); else addEventListener("load", later);
})();
