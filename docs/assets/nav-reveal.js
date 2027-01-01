/* The menu bar's liquid glass (computers and phones; the look is in site.css, "Liquid glass menu bar").
   Above the banner it's the plain rectangle at the top of the page. Once the banner's top edge reaches the top of the
   screen it turns into a floating pill of liquid glass; scrolling back up above that point turns it back. Pages without
   the banner change at the same distance down as the home page does. The pill hugs what's in it (the logo, the pages,
   the bell and your picture), with the logo as far in from the left end as your picture is from the right end.
   On Chrome and Edge the glass's edge also bends what's behind it, like a lens (an SVG filter made to the pill's size). */
(function () {
  "use strict";
  var nav, ph, glass = false, leaving = null, T = 1e9, ticking = false;
  var GAP = 39;                     // the home page's banner starts this far below the bar

  // the bar turns to glass as the banner's top edge slides under it (on the home page); every other page turns at
  // the same scroll distance (kept from the home page when you've been there)
  function threshold() {
    var b = document.querySelector(".ba-banner, #ba-banner, .ba-banner-still");
    var el = glass && ph ? ph : nav;
    var bottom = el.getBoundingClientRect().top + window.pageYOffset + el.offsetHeight;
    var phone = document.documentElement.clientWidth <= 800, key = "ba:glassT" + (phone ? "m" : "d");
    if (b && b.offsetParent !== null) {
      var t = Math.max(1, Math.round(b.getBoundingClientRect().top + window.pageYOffset - bottom));
      try { localStorage.setItem(key, String(t)); } catch (e) {}
      return t;
    }
    var kept = 0; try { kept = +localStorage.getItem(key) || 0; } catch (e) {}
    return Math.max(1, (kept > 0 && kept < 400 ? kept : GAP) + Math.max(0, bottom - el.offsetHeight));
  }
  function measure() { if (window.BAFrames && BAFrames.win && T < 1e8) return; T = threshold(); }

  // ------------------------------------------------------------ the lens (Chromium only: SVG filters behind glass)
  var lensOK = !!(window.chrome && /Chrome\//.test(navigator.userAgent)) &&
    !(window.matchMedia && matchMedia("(prefers-reduced-transparency: reduce)").matches);
  function lens(w, h) {
    if (!lensOK || w < 40 || h < 20) return false;
    try {
      // a displacement map the size of the pill: flat (grey) in the middle, pushing outward near the rounded edge
      var c = document.createElement("canvas"), k = 1, W = Math.round(w * k), H = Math.round(h * k), r = H / 2, edge = Math.min(14, r);
      c.width = W; c.height = H;
      var x = c.getContext("2d"), img = x.createImageData(W, H), d = img.data;
      for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) {
        // distance to the pill's edge, and the direction outward from its spine
        var cx = Math.min(Math.max(i, r), W - r), dx = i - cx, dy = j - r, dist = Math.sqrt(dx * dx + dy * dy), inside = r - dist;
        var f = inside < edge ? Math.pow(1 - Math.max(0, inside) / edge, 2) : 0, nx = dist ? dx / dist : 0, ny = dist ? dy / dist : 0;
        var o = (j * W + i) * 4;
        d[o] = 128 - nx * f * 127; d[o + 1] = 128 - ny * f * 127; d[o + 2] = 128; d[o + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      var url = c.toDataURL();
      var svg = document.getElementById("ba-glass-svg");
      if (!svg) {
        svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.id = "ba-glass-svg"; svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
        document.body.appendChild(svg);
      }
      svg.innerHTML = '<filter id="ba-glass-lens" x="0" y="0" width="' + w + '" height="' + h + '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">' +
        '<feImage href="' + url + '" x="0" y="0" width="' + w + '" height="' + h + '" result="map" preserveAspectRatio="none"/>' +
        '<feDisplacementMap in="SourceGraphic" in2="map" scale="18" xChannelSelector="R" yChannelSelector="G"/></filter>';
      return true;
    } catch (e) { return false; }
  }

  // ------------------------------------------------------------ the pill's size: hugging what's in it
  function fit() {
    var w = document.documentElement.clientWidth - (window.BAFrames && BAFrames.win ? BAFrames.bar() : 0), phone = w <= 800;
    var acct = nav.querySelector(".ba-acct:not([hidden])"), ham = nav.querySelector(".hamburger-btn");
    var right = phone ? ham : (acct || nav.querySelector(".ba-bell:not([hidden])"));
    var size = phone ? 38 : 40;
    nav.style.setProperty("--glass-logo", size + "px");
    if (phone) {
      nav.style.setProperty("--glass-x", "10px");
      nav.style.setProperty("--glass-pad", "6px 6px");
      return { w: w - 20, h: 50 };
    }
    var pad = 8;
    nav.style.setProperty("--glass-pad", pad + "px");
    // what's in the pill, side by side on one line, plus a little air at each end
    var need = size + 6 + pad * 2;
    [].forEach.call(nav.children, function (c) {
      if (c.classList.contains("brand-dropdown") || c.offsetParent === null || getComputedStyle(c).position === "absolute") return;
      if (c.classList.contains("nav-links")) [].forEach.call(c.children, function (a) { if (a.offsetParent !== null) need += a.getBoundingClientRect().width + 2; });
      else need += size + 6;
    });
    var pill = Math.min(w - 32, Math.max(480, Math.ceil(need + 40)));
    nav.style.setProperty("--glass-x", Math.max(24, Math.round((w - pill) / 2)) + "px");
    return { w: pill, h: size + pad * 2 };
  }

  // ------------------------------------------------------------ what's in the bar glides to its new place
  // The bar's pages, bell, picture and menu button don't jump between the rectangle's layout and the pill's: each is
  // measured (relative to the bar) before the change and after it, put back where it was, and slid to its new spot
  // (the CSS "translate" property, so it adds to the bar's own scale-in animations instead of replacing them).
  function items() {
    var out = [].slice.call(nav.querySelectorAll(".nav-links > a, .nav-links > .divider, .nav-links > span"));
    [".brand-dropdown", ".ba-bell", ".ba-acct", ".hamburger-btn"].forEach(function (q) { var e = nav.querySelector(q); if (e) out.push(e); });
    return out.filter(function (e) { return e.offsetParent !== null || getComputedStyle(e).position === "fixed"; });
  }
  function snap() {
    var nb = nav.getBoundingClientRect();
    return { nav: nb, list: items().map(function (e) { var r = e.getBoundingClientRect(); return [e, r.left - nb.left, r.top - nb.top]; }) };
  }
  // Each item is put back where it was (a translate) the moment the bar's layout changes, then slides home with exactly
  // the bar's own timing -- the same length and curve as the bar's resize -- so the pages, the bell and the picture move
  // together with the glass, starting at once, both ways.
  var IN_MS = 700, IN_EASE = "cubic-bezier(.22, 1, .36, 1)", OUT_MS = 550, OUT_EASE = "cubic-bezier(.65, 0, .35, 1)";
  function reduced() { return window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function place(before) {
    if (!before || reduced()) return [];
    var nb = nav.getBoundingClientRect(), moved = [];
    before.list.forEach(function (it) {
      var e = it[0]; if (!e.isConnected) return;
      var r = e.getBoundingClientRect(), dx = it[1] - (r.left - nb.left), dy = it[2] - (r.top - nb.top);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      if (Math.abs(dx) > 900 || Math.abs(dy) > 300) return;            // (a menu opening on a phone: not a move)
      e.style.transition = "none"; e.style.translate = dx.toFixed(1) + "px " + dy.toFixed(1) + "px";
      moved.push(e);
    });
    return moved;
  }
  function run(moved, ms, ease, to) {
    moved.forEach(function (e) { e.style.transition = "translate " + ms + "ms " + ease; e.style.translate = to ? to.get(e) || "0px 0px" : "0px 0px"; });
  }
  function clear(list) { list.forEach(function (e) { e.style.transition = "none"; e.style.translate = ""; }); requestAnimationFrame(function () { list.forEach(function (e) { e.style.transition = ""; }); }); }

  var outMoved = [];
  function setGlass(on) {
    if (on === glass && !leaving) return;
    if (on) {
      if (leaving) {                                     // (scrolled back down while it was leaving: stay the pill)
        clearTimeout(leaving); leaving = null; nav.classList.remove("nav-glass-out"); nav.style.height = ""; clear(outMoved); outMoved = [];
        if (glass) return;
      }
      glass = true;
      if (!ph) { ph = document.createElement("div"); ph.className = "nav-glass-ph"; nav.parentNode.insertBefore(ph, nav.nextSibling); }
      ph.style.height = nav.offsetHeight + "px"; ph.classList.add("on");
      nav.style.setProperty("--rect-pad", getComputedStyle(nav).padding);
      var before = snap();
      nav.classList.add("nav-glass", "nav-glass-start");
      var sz = fit();
      nav.classList.toggle("nav-lens", lens(sz.w, sz.h));
      var moved = place(before);
      void nav.offsetWidth;
      requestAnimationFrame(function () {
        nav.classList.remove("nav-glass-start");         // the bar starts to shrink into the pill...
        run(moved, IN_MS, IN_EASE);                      // ...and what's in it moves with it, on the same curve
        setTimeout(function () { clear(moved); }, IN_MS + 60);
      });
    } else {
      if (!glass || leaving) return;
      // backwards: the mirror of the way in. What's inside takes the rectangle's own layout at once (the name back in
      // place of the logo, the pages' and buttons' sizes growing on the same curve -- site.css), each item is put back
      // where it sat in the pill and slides to its place in the rectangle while the pill stretches back out and its
      // height grows to the rectangle's: at the end the bar goes back into the page with nothing left to move
      var before = reduced() ? null : snap(), h0 = nav.getBoundingClientRect().height, h1 = ph ? ph.offsetHeight : 0;
      if (h1 > 0 && !reduced()) { nav.style.height = h0 + "px"; }
      nav.classList.add("nav-glass-out");
      outMoved = place(before);
      void nav.offsetWidth;
      requestAnimationFrame(function () {
        if (!leaving) return;
        if (h1 > 0 && !reduced()) nav.style.height = h1 + "px";
        run(outMoved, OUT_MS, OUT_EASE);
      });
      leaving = setTimeout(function () {
        leaving = null; glass = false;
        nav.classList.remove("nav-glass", "nav-glass-out", "nav-glass-start", "nav-lens");
        nav.style.height = "";
        if (ph) ph.classList.remove("on");
        clear(outMoved); outMoved = [];
      }, OUT_MS + 10);
    }
  }

  // (the page can be in a frame under the bar: assets/frame.js. A new page starts at its top; the bar keeps the shape it has until you've scrolled)
  function Y() { var F = window.BAFrames; if (F && F.win) try { return F.win.pageYOffset || 0; } catch (e) {} return window.pageYOffset || 0; }
  function update() { ticking = false; var y = Y(), F = window.BAFrames; if (F && F.hold) { if (y < T && (glass || y < 1)) return; F.hold = false; } setGlass(y >= T); }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }

  function go() {
    nav = document.querySelector(".site-nav"); if (!nav) return;
    measure();
    window.addEventListener("scroll", onScroll, { passive: true }); document.addEventListener("ba:scroll", onScroll);
    var rz;
    window.addEventListener("resize", function () {
      clearTimeout(rz);
      rz = setTimeout(function () {
        if (glass) { clearTimeout(leaving); leaving = null; glass = false; nav.classList.remove("nav-glass", "nav-glass-out", "nav-glass-start", "nav-lens"); if (ph) ph.classList.remove("on"); }
        measure(); update();
      }, 150);
    });
    // the banner (and the tape over it) settle as the page loads: measure again a few times
    [400, 1200, 3000].forEach(function (t) { setTimeout(function () { measure(); update(); }, t); });
    window.addEventListener("load", function () { measure(); update(); });
    // the phone menu: the button turns into an X while it's open
    var links = nav.querySelector(".nav-links");
    if (links && window.MutationObserver) new MutationObserver(function () { nav.classList.toggle("menu-open", links.classList.contains("nav-open")); })
      .observe(links, { attributes: true, attributeFilter: ["class"] });
    // phones: each page's underline sits just under its name (as wide as the word, a few pixels below it), measured
    // whenever the menu opens
    function fitUnderlines() {
      if (!links || document.documentElement.clientWidth > 800) return;
      [].forEach.call(links.querySelectorAll("a"), function (a) {
        var t = [].filter.call(a.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); })[0];
        if (!t) return;
        var rg = document.createRange(); rg.selectNodeContents(t);
        var r = rg.getBoundingClientRect(), b = a.getBoundingClientRect();
        if (!r.width || !b.width) return;
        var k = b.width / a.offsetWidth || 1;                      // (measured while the menu is still growing to its full size)
        a.style.setProperty("--ul-l", Math.round((r.left - b.left) / k) + "px");
        a.style.setProperty("--ul-w", Math.round(r.width / k) + "px");
        a.style.setProperty("--ul-b", Math.max(2, Math.round((b.bottom - r.bottom) / k - 6)) + "px");
      });
    }
    if (links) new MutationObserver(function () { if (links.classList.contains("nav-open")) requestAnimationFrame(fitUnderlines); })
      .observe(links, { attributes: true, attributeFilter: ["class"] });
    // phones: the page you tap in the menu turns gold, with its gold underline, while the next page opens
    if (links) links.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a || document.documentElement.clientWidth > 800) return;
      [].forEach.call(links.querySelectorAll("a.active, a.ba-tapped"), function (x) { if (x !== a) x.classList.remove("active", "ba-tapped"); });
      a.classList.add("active", "ba-tapped");
    });
    // the page from before still uses this to close the menu
    window.baCloseNav = window.baCloseNav || function () { if (links) links.classList.remove("nav-open"); };
    update();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();

/* Smoother pages: every looping animation (gold shimmers, glows, border sweeps...) pauses while it's off the screen,
   and starts again as it scrolls into view. The page looks the same; the browser just stops repainting what no one
   can see. */
(function () {
  if (!("IntersectionObserver" in window) || !document.getAnimations) return;
  var st = document.createElement("style");
  st.textContent = ".ba-offscreen, .ba-offscreen::before, .ba-offscreen::after { animation-play-state: paused !important; }";
  document.head.appendChild(st);
  var seen = new WeakSet();
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { e.target.classList.toggle("ba-offscreen", !e.isIntersecting); });
  }, { rootMargin: "120px 0px" });
  function scan() {
    var list;
    try { list = document.getAnimations(); } catch (e) { return; }
    for (var i = 0; i < list.length; i++) {
      var a = list[i], fx = a.effect, el = fx && fx.target;
      if (!el || seen.has(el) || !(a instanceof CSSAnimation)) continue;
      var t = fx.getComputedTiming ? fx.getComputedTiming() : null;
      if (!t || t.iterations !== Infinity) continue;
      if (el.closest && el.closest(".site-nav")) continue;          // (the menu bar is always on screen)
      seen.add(el); io.observe(el);
    }
  }
  var idle = window.requestIdleCallback || function (f) { return setTimeout(f, 300); };
  function later() { idle(scan, { timeout: 2000 }); }
  if (document.readyState === "complete") later(); else window.addEventListener("load", later);
  setTimeout(later, 1500); setTimeout(later, 5000);
  // windows, cards and tiles drawn later by the page's scripts are picked up too
  var queued = false;
  new MutationObserver(function () { if (queued) return; queued = true; setTimeout(function () { queued = false; later(); }, 1200); })
    .observe(document.body, { childList: true, subtree: true });
})();
