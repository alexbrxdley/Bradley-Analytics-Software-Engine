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

  function threshold() {
    var b = document.querySelector(".ba-banner, #ba-banner, .ba-banner-still");
    var top = glass && ph ? ph.getBoundingClientRect().top + window.pageYOffset : nav.getBoundingClientRect().top + window.pageYOffset;
    var h = glass && ph ? ph.offsetHeight : nav.offsetHeight;
    if (b && b.offsetParent !== null) return Math.max(1, b.getBoundingClientRect().top + window.pageYOffset);
    return Math.max(1, top + h + GAP);
  }
  function measure() { T = threshold(); }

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
    var w = document.documentElement.clientWidth, phone = w <= 800;
    var acct = nav.querySelector(".ba-acct:not([hidden])"), ham = nav.querySelector(".hamburger-btn");
    var right = phone ? ham : (acct || nav.querySelector(".ba-bell:not([hidden])"));
    var size = right && !phone ? Math.round(right.getBoundingClientRect().height) || 42 : 38;
    nav.style.setProperty("--glass-logo", size + "px");
    if (phone) {
      nav.style.setProperty("--glass-x", "10px");
      nav.style.setProperty("--glass-pad", "6px 6px");
      return { w: w - 20, h: 50 };
    }
    var pad = 8;
    nav.style.setProperty("--glass-pad", pad + "px");
    var need = size + 10 + pad * 2;
    [].forEach.call(nav.children, function (c) {
      if (c.classList.contains("brand-dropdown") || c.offsetParent === null || getComputedStyle(c).position === "absolute") return;
      if (c.classList.contains("nav-links")) [].forEach.call(c.children, function (a) { if (a.offsetParent !== null) need += a.getBoundingClientRect().width + 2; });
      else need += c.getBoundingClientRect().width + 8;
    });
    var pill = Math.min(w - 48, Math.max(520, need + 56));
    nav.style.setProperty("--glass-x", Math.max(24, Math.round((w - pill) / 2)) + "px");
    return { w: pill, h: size + pad * 2 };
  }

  function setGlass(on) {
    if (on === glass && !leaving) return;
    if (on) {
      if (leaving) { clearTimeout(leaving); leaving = null; nav.classList.remove("nav-glass-out"); if (glass) return; }
      glass = true;
      if (!ph) { ph = document.createElement("div"); ph.className = "nav-glass-ph"; nav.parentNode.insertBefore(ph, nav.nextSibling); }
      ph.style.height = nav.offsetHeight + "px"; ph.classList.add("on");
      nav.style.setProperty("--rect-pad", getComputedStyle(nav).padding);
      nav.classList.add("nav-glass", "nav-glass-start");
      var sz = fit();
      nav.classList.toggle("nav-lens", lens(sz.w, sz.h));
      requestAnimationFrame(function () { requestAnimationFrame(function () { nav.classList.remove("nav-glass-start"); }); });
    } else {
      if (!glass || leaving) return;
      // backwards: the pill stretches back out into the rectangle, then the bar goes back into the page
      nav.classList.add("nav-glass-out");
      leaving = setTimeout(function () {
        leaving = null; glass = false;
        nav.classList.remove("nav-glass", "nav-glass-out", "nav-glass-start", "nav-lens");
        if (ph) ph.classList.remove("on");
      }, 440);
    }
  }

  function update() { ticking = false; setGlass((window.pageYOffset || 0) >= T); }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }

  function go() {
    nav = document.querySelector(".site-nav"); if (!nav) return;
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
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
    // the page from before still uses this to close the menu
    window.baCloseNav = window.baCloseNav || function () { if (links) links.classList.remove("nav-open"); };
    update();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
