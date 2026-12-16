/* On a phone the menu bar scrolls away with the page; scrolling back up a little brings it back (sliding down from the
   top), and scrolling down tucks it away again, so another page is always one swipe up away. On a computer the bar
   already stays at the top. */
(function () {
  "use strict";
  var nav, ph = 0, last = 0, peek = false, acc = 0, mq = window.matchMedia && matchMedia("(max-width: 800px)");
  function sticky() { var cs = getComputedStyle(nav); return cs.position === "sticky" || cs.position === "fixed" && !peek; }
  function set(on) {
    if (on === peek) return;
    peek = on;
    if (on) { ph = nav.offsetHeight; document.body.style.paddingTop = ph + "px"; nav.classList.add("nav-peek"); requestAnimationFrame(function () { nav.classList.add("nav-in"); }); }
    else { nav.classList.remove("nav-in", "nav-peek"); document.body.style.paddingTop = ""; var open = nav.querySelector(".nav-open"); if (open && window.baCloseNav) window.baCloseNav(); }
  }
  function hide() { if (!peek) return; nav.classList.remove("nav-in"); setTimeout(function () { if (!nav.classList.contains("nav-in")) set(false); }, 220); }
  function onScroll() {
    var y = window.pageYOffset || 0, d = y - last; last = y;
    if (!mq || !mq.matches || (!peek && sticky())) return;
    if (y <= (ph || nav.offsetHeight)) { set(false); acc = 0; return; }        // at the top it's in its own place
    if (nav.querySelector(".nav-links.nav-open")) return;                      // (the menu is open: leave it)
    acc = (d < 0) === (acc < 0) ? acc + d : d;
    if (acc < -24) set(true);
    else if (acc > 12 && peek) hide();
  }
  // ---- computers: past the banner the bar becomes a floating pill of liquid glass (site.css .nav-glass)
  var desk = window.matchMedia && matchMedia("(min-width: 801px)"), glass = false, ph = null;
  function threshold() {
    var b = document.querySelector(".ba-banner, #ba-banner, .ba-banner-still");
    if (b) { var r = b.getBoundingClientRect(); return r.bottom + (window.pageYOffset || 0) - 20; }
    return 160;
  }
  function setGlass(on) {
    if (on === glass) return;
    glass = on;
    if (!ph) { ph = document.createElement("div"); ph.className = "nav-glass-ph"; nav.parentNode.insertBefore(ph, nav.nextSibling); }
    if (on) {
      ph.style.height = nav.offsetHeight + "px"; ph.classList.add("on");
      var w = document.documentElement.clientWidth, links = nav.querySelector(".nav-links");
      // the pill hugs its contents: the logo, the pages, the bell and the picture
      nav.classList.add("nav-glass", "nav-glass-start");
      var need = 52 + 25;                                             // the logo, the padding
      [].forEach.call(nav.children, function (c) {
        if (c.offsetParent === null || c.classList.contains("brand-dropdown") || getComputedStyle(c).position === "absolute") return;
        if (c.classList.contains("nav-links")) [].forEach.call(c.children, function (a) { if (a.offsetParent !== null) need += a.getBoundingClientRect().width + 2; });
        else need += c.getBoundingClientRect().width + 8;
      });
      var pill = Math.min(w - 48, Math.max(520, need + 70));
      nav.style.setProperty("--glass-x", Math.max(24, Math.round((w - pill) / 2)) + "px");
      requestAnimationFrame(function () { requestAnimationFrame(function () { nav.classList.remove("nav-glass-start"); }); });
      void links;
    } else {
      nav.classList.remove("nav-glass", "nav-glass-start"); ph.classList.remove("on");
    }
  }
  function onScrollDesk() {
    if (!desk || !desk.matches) { if (glass) setGlass(false); return; }
    setGlass((window.pageYOffset || 0) > threshold());
  }
  function go() {
    nav = document.querySelector(".site-nav"); if (!nav) return;
    window.addEventListener("scroll", onScrollDesk, { passive: true });
    window.addEventListener("resize", function () { if (glass) { setGlass(false); } onScrollDesk(); });
    onScrollDesk();
    last = window.pageYOffset || 0;
    window.addEventListener("scroll", onScroll, { passive: true });
    if (mq && mq.addEventListener) mq.addEventListener("change", function () { if (!mq.matches) set(false); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
