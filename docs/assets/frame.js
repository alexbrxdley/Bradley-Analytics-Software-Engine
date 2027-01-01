/* The menu bar stays. On a computer, picking a page changes only the page: the bar at the top is the same one all along --
   never drawn again, never moved -- and the page under it is swapped once the new one is ready to be seen.

   How: the first page you open is a normal page. From then on each page opens in a frame that fills the window, under the
   bar (so every page still starts clean, with its own scripts). Inside the frame a page leaves the bar's space empty.
   The address, the title, Back and Forward work as always, and every address still opens by itself.
   Phones, the app and the Account pages open pages the ordinary way.

   This file runs first in <head>, in both: the page with the bar (BAFrames.go / near) and the page inside (the guest). */
(function () {
  "use strict";
  var H = document.documentElement, host = null, me = null;
  try { me = window.frameElement; if (me && me.classList.contains("ba-page") && window.parent.BAFrames) host = window.parent.BAFrames; } catch (e) { host = null; }
  // (pages that stay pages of their own: signing in leaves the site and comes back; the app; files)
  function own(p) { return /^\/(account|admin|profile|ba-app|dashboard|film|app-game|indexer)(\/|\.|$)/.test(p) || /\.(?!html$)[a-z0-9]{2,5}$/i.test(p); }

  // ------------------------------------------------------------ the page inside
  if (host) {
    if (own(location.pathname)) { window.parent.location.replace(location.href); return; }
    window.BA_GUEST = true; H.classList.add("ba-guest");
    var st = document.createElement("style");
    st.textContent = "html.ba-guest .site-nav{visibility:hidden!important;pointer-events:none!important}html.ba-guest .br-fab,html.ba-guest .ba-app-banner{display:none!important}"; (document.head || H).appendChild(st);
    if (me.hasAttribute("data-pre")) window["ga-disable-G-GDQTRE1RDS"] = true;      // (built ahead of a click: not a visit yet)
    window.baShown = function () { if (window["ga-disable-G-GDQTRE1RDS"]) { window["ga-disable-G-GDQTRE1RDS"] = false; try { window.gtag("event", "page_view"); } catch (e) {} } };
    var told = false, tell = function () { if (told) return; told = true; host.ready(me); };
    var soon = function () { requestAnimationFrame(function () { requestAnimationFrame(tell); }); setTimeout(tell, 90); };
    // (seen as soon as it's all there to be seen: its footer has come in, the scripts may still be starting)
    var look = setInterval(function () { if (document.readyState !== "loading" || document.querySelector(".site-footer, footer")) { clearInterval(look); soon(); } }, 30);
    // a link to another page of the site: the bar's page opens it; to another site: the whole window goes
    addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]"); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== "_self" && a.target !== "_top") || a.hasAttribute("download")) return;
      var u; try { u = new URL(a.href); } catch (x) { return; } if (!/^https?:$/.test(u.protocol)) return;
      if (u.origin !== location.origin || own(u.pathname)) { e.preventDefault(); window.parent.location.href = u.href; return; }
      if (u.pathname === location.pathname && u.search === location.search && u.hash) return;
      e.preventDefault(); host.go(u.href);
    });
    return;
  }

  // ------------------------------------------------------------ the page with the bar
  var box = null, cur = null, next = null, built = null, SB = 0, tok = 0;
  function on() { return window.self === window.top && document.documentElement.clientWidth > 800 && !H.classList.contains("ba-inapp") && !!document.querySelector(".site-nav") && !!document.body; }
  function can(a) { return on() && a && a.origin === location.origin && (!a.target || a.target === "_self") && !own(a.pathname); }
  function bare(u) { u = new URL(u, location.href); return u.origin + u.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "") + u.search; }
  function build(url, pre) {
    var f = document.createElement("iframe"); f.className = "ba-page"; f.title = "Page"; f.setAttribute("allow", "display-capture; autoplay; fullscreen; encrypted-media; clipboard-write; web-share; identity-credentials-get; picture-in-picture"); f.allowFullscreen = true; if (pre) f.setAttribute("data-pre", "");
    f.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;z-index:0;visibility:hidden;background:#0d0d0d;color-scheme:dark"; f.u = bare(url); f.addEventListener("load", function () { if (!f.ok && f.isConnected && f.contentWindow.location.href !== "about:blank") ready(f); }); f.src = url; document.body.appendChild(f); return f;
  }
  function drop(f) { if (f && f.isConnected) f.remove(); }
  var css = document.createElement("style");
  css.textContent = "html.ba-host,html.ba-host body{overflow:hidden!important}html.ba-host .site-nav:not(.nav-glass){position:relative!important;z-index:100;margin-right:var(--ba-sb,0px)}html.ba-host .site-nav.nav-glass{right:calc(var(--glass-x,12px) + var(--ba-sb,0px))}html.ba-host .site-nav.nav-glass.nav-glass-start,html.ba-host .site-nav.nav-glass.nav-glass-out{right:var(--ba-sb,0px)}html.ba-host .br-fab{margin-right:var(--ba-sb,0px)}html.ba-host.ba-cover .site-nav,html.ba-host.ba-cover .br-fab{visibility:hidden!important}";
  (document.head || H).appendChild(css);
  // built out of sight while the pointer rests on its name (Home and the Database, which do a lot of work, on the press)
  function near(a, press) {
    if (!can(a) || (navigator.connection && navigator.connection.saveData) || (!press && /^\/(index.*|database.*)?$/.test(a.pathname))) return; var u = bare(a.href); if ((built && built.u === u) || (next && next.u === u) || (cur && cur.u === u) || (!cur && bare(location.href) === u)) return;
    drop(built); built = build(a.href, true); var b = built; setTimeout(function () { if (built === b) { drop(b); built = null; } }, 20000);
  }
  function go(url, o) {
    o = o || {}; if (!on()) { location.href = url; return; }
    var u = bare(url), hash = new URL(url, location.href).hash, here = cur ? cur.u : bare(location.href);
    if (u === here && !next && !o.pop) { var w = cur ? cur.contentWindow : window; if (hash) w.location.hash = hash; else w.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (next) drop(next); var f = built && built.u === u && !hash ? built : build(url); if (built && built !== f) drop(built); built = null; next = f; tok++;
    if (!o.pop) history.pushState({ baf: 1 }, "", url);
    mark(); if (f.ok) show(f); else { var t = tok; setTimeout(function () { if (next === f && t === tok) show(f); }, 6000); }
  }
  function ready(f) { f.ok = true; if (f === cur) { sync(); mark(); wire(); return; } if (f === next) show(f); }
  function show(f) {
    var w = f.contentWindow, old = cur; next = null; cur = f; BAFrames.win = w; BAFrames.hold = true;
    if (!old) SB = innerWidth - H.clientWidth;
    f.removeAttribute("data-pre"); f.style.visibility = ""; f.style.zIndex = 1;
    if (!old) {
      // (the first page's own content makes way; the bar, the radio, a video playing in the corner and the messages stay)
      H.style.setProperty("--ba-sb", SB + "px"); H.classList.add("ba-host");
      [].slice.call(document.body.children).forEach(function (e) { if (e === f || e.matches(".site-nav,.nav-glass-ph,#ba-glass-svg,script,style,link,.bam,[class^='br-'],[class*=' br-'],[class^='nt-'],[class*='toast'],[class^='ba-dd'],[class*='bell']")) return; [].forEach.call(e.querySelectorAll("iframe"), function (i) { i.src = "about:blank"; }); e.remove(); });
    } else drop(old);
    try { w.focus(); if (w.baShown) w.baShown(); } catch (e) {}
    sync(); mark(); wire(); document.dispatchEvent(new CustomEvent("ba:page", { detail: w }));
  }
  function wire() { try { var w = cur.contentWindow; w.addEventListener("scroll", function () { document.dispatchEvent(new Event("ba:scroll")); }, { passive: true }); w.addEventListener("click", function () { requestAnimationFrame(cover); setTimeout(cover, 60); }, true); } catch (e) {} }
  // the address and the title follow the page inside
  function sync() {
    if (!cur || next) return; var l, d; try { l = cur.contentWindow.location; d = cur.contentDocument; if (!/^http/.test(l.href)) return; } catch (e) { return; }
    cur.u = bare(l.href); var h = l.pathname.replace(/\/index\.html$/, "/") + l.search + l.hash; if (h !== location.pathname + location.search + location.hash) history.replaceState({ baf: 1 }, "", h); if (d.title && document.title !== d.title) document.title = d.title;
  }
  // the menu's gold name: the page on its way, or the one the page inside says it belongs to
  function mark() {
    var nav = document.querySelector(".site-nav .nav-links"), L = [].slice.call(nav.querySelectorAll("a[href]")), to = null, t = next || cur; if (!t) return;
    to = L.filter(function (a) { return bare(a.href) === t.u.split("?")[0]; })[0] || null;
    if (!to && t.ok) try { var g = t.contentDocument.querySelector(".site-nav .nav-links a.active"); if (g) to = L.filter(function (a) { return a.pathname === g.pathname; })[0]; } catch (e) {}
    if (!to && !t.ok) return; var was = nav.querySelector("a.active"); if (was === to) return;
    L.forEach(function (a) { a.classList.toggle("active", a === to); }); nav.dispatchEvent(new CustomEvent("ba:here", { detail: to }));
  }
  // something in the page that covers the whole window (a full-screen view, a pop-up) covers the bar too
  function cover() {
    if (!cur) return; var full = false; try {
      var w = cur.contentWindow, d = cur.contentDocument, n = document.querySelector(".site-nav").getBoundingClientRect(), e = d.elementFromPoint(w.innerWidth / 2, n.top + n.height / 2);
      for (; e && e !== d.body; e = e.parentElement) { var c = w.getComputedStyle(e); if (c.position === "fixed") { var r = e.getBoundingClientRect(); if (r.height > w.innerHeight * 0.7 && r.width > w.innerWidth * 0.7 && (+c.zIndex || 0) > 100 && c.pointerEvents !== "none") full = true; break; } }
    } catch (x) {}
    H.classList.toggle("ba-cover", full);
  }
  setInterval(function () { if (cur && !document.hidden) { sync(); cover(); } }, 160);
  addEventListener("popstate", function () { if (!cur && !next) return; var u = bare(location.href); if ((next || cur).u !== u) go(location.href, { pop: true }); });
  window.BAFrames = { can: can, near: near, go: go, ready: ready, win: null, hold: false, bar: function () { return SB; }, active: function () { return !!cur; } };
})();
