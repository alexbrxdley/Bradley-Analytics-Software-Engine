/* Rolling numbers: the digits turn to their new value when a number you're looking at changes.
   Put data-roll="some-name" on the element. The page keeps the last value it showed under each name, so a page that draws
   itself again (the games, the dashboard) still rolls from the old number to the new one. data-roll-in as well: the first
   time, it rolls up from zero as it comes on the screen (the real number is always what's on the page underneath). Numbers that never change never move. */
(function () {
  "use strict";
  if (window.BARoll) return;
  var last = {}, calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var st = document.createElement("style");
  st.textContent = ".rl{display:inline-flex;overflow:hidden;height:1.18em;line-height:1.18;vertical-align:bottom;font-variant-numeric:tabular-nums}.rl i{display:block;font-style:normal;transition:transform .85s cubic-bezier(.2,.8,.2,1)}.rl i b{display:block;height:1.18em;font:inherit;color:inherit;letter-spacing:inherit}.rl s{text-decoration:none;white-space:pre}";
  document.head.appendChild(st);
  function roll(el, from, to) {
    if (calm || from === to || !/\d/.test(to)) { el.textContent = to; return; }
    var box = document.createElement("span"); box.className = "rl"; box.setAttribute("aria-hidden", "true");
    var a = from.split(""), z = to.split(""), move = [];
    z.forEach(function (ch, i) {
      if (!/\d/.test(ch)) { var s = document.createElement("s"); s.textContent = ch; box.appendChild(s); return; }
      var was = a[a.length - z.length + i], c = document.createElement("i"); was = /\d/.test(was || "") ? +was : 0;
      c.innerHTML = "<b>0</b><b>1</b><b>2</b><b>3</b><b>4</b><b>5</b><b>6</b><b>7</b><b>8</b><b>9</b>"; c.style.transform = "translateY(" + -1.18 * was + "em)"; box.appendChild(c); move.push([c, +ch]);
    });
    el.textContent = ""; el.setAttribute("aria-label", to); el.appendChild(box); void box.offsetWidth;
    move.forEach(function (m, i) { m[0].style.transitionDelay = i * 40 + "ms"; m[0].style.transform = "translateY(" + -1.18 * m[1] + "em)"; });
    clearTimeout(el._rlT); el._rlT = setTimeout(function () { if (el.contains(box)) el.textContent = to; }, 1300);      // (then it's plain text again)
  }
  function seen(el, f) { if (!window.IntersectionObserver) return f(); var o = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { o.disconnect(); f(); } }, { threshold: 0.01 }); o.observe(el); }
  function look(el) {
    if (el.querySelector(".rl")) return; var k = el.getAttribute("data-roll"), t = el.textContent.trim(); if (!t) return;
    if (!(k in last)) { last[k] = t; if (el.hasAttribute("data-roll-in") && !calm) { seen(el, function () { if (el.isConnected && !el.querySelector(".rl")) roll(el, last[k].replace(/\d/g, "0"), last[k]); }); } return; }
    if (last[k] !== t) { var was = last[k]; last[k] = t; roll(el, was, t); }
  }
  // (the dashboard's own numbers: My Team's games and points a game. Home's two at the bottom never move: STILL)
  var STILL = { "Visualization Types": 1, "Dashboard Sections": 1 };
  var DASH = { "Games": 1, "Players": 1, "Points / game": 1 };
  function dash(r) {
    r.querySelectorAll("[data-testid=stMetric]").forEach(function (m) {
      var L = m.querySelector("[data-testid=stMetricLabel]"), v = m.querySelector("[data-testid=stMetricValue]"), k = L && L.textContent.trim(); if (!v || !DASH[k]) return;
      while (v.children.length === 1 && !v.classList.contains("rl") && !v.firstElementChild.classList.contains("rl")) v = v.firstElementChild; if (v.classList.contains("rl") || v.hasAttribute("data-roll")) return;
      v.setAttribute("data-roll", "st-" + k); v.setAttribute("data-roll-in", "");
    });
  }
  function all(r) { if (r.nodeType !== 1) return; if (window.BA_DASH_VERSION) dash(r.parentNode && r.parentNode.querySelectorAll ? r.parentNode : r); if (r.hasAttribute("data-roll")) look(r); r.querySelectorAll("[data-roll]").forEach(look); }
  function start() {
    all(document.body);
    new MutationObserver(function (L) { L.forEach(function (m) { m.addedNodes.forEach(all); var t = m.type === "characterData" ? m.target.parentNode : m.target, e = t && t.closest && t.closest("[data-roll]"); if (e) look(e); }); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  window.BARoll = { roll: roll, owns: function (label) { return !!(window.BA_DASH_VERSION && (DASH[label] || STILL[label])); } };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
