/* The home page's search bar (between the title and the line under it): the same glowing gold bar as the dashboard's
   Home, typing and deleting "LeBron James" -> "Michael Jordan" -> "Boston Celtics" until it's clicked. Clicking it
   lets you type; suggestions come from /db/index.json (every player and team). Picking one goes down to the dashboard
   window and opens that player's or team's page in it. (Without the dashboard window, it opens the page itself.) */
(function () {
  "use strict";
  var q = document.getElementById("hs-q"), ph = document.getElementById("hs-ph"), sg = document.getElementById("hs-sg");
  if (!q || !ph || !sg) return;
  var bar = q.parentNode;
  var REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- the typing placeholder
  var words = ["LeBron James", "Michael Jordan", "Boston Celtics"], wi = 0, ci = 0, del = false, typing = true, tm = null;
  function tick() {
    if (!typing) { ph.textContent = ""; return; }
    var w = words[wi];
    if (!del) { ci++; ph.textContent = w.slice(0, ci); if (ci >= w.length) { del = true; tm = setTimeout(tick, 1500); return; } tm = setTimeout(tick, 85 + Math.random() * 60); }
    else { ci--; ph.textContent = w.slice(0, ci); if (ci <= 0) { del = false; wi = (wi + 1) % words.length; tm = setTimeout(tick, 380); return; } tm = setTimeout(tick, 40); }
  }
  if (REDUCE) ph.textContent = "Search any player or team"; else tick();

  // ---- suggestions
  var idx = null, items = [], sel = -1;
  function load() {
    if (idx) return Promise.resolve(idx);
    return fetch("/db/index.json").then(function (r) { return r.json(); }).then(function (d) { idx = d; return d; }).catch(function () { return null; });
  }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function show() {
    var t = norm(q.value.trim()); sel = -1;
    if (!t || !idx) { sg.classList.remove("on"); sg.innerHTML = ""; return; }
    var teams = (idx.t || []).filter(function (x) { return norm(x[1]).indexOf(t) >= 0 || norm(x[3]) === t; }).slice(0, 3)
      .map(function (x) { return { k: "TEAM", n: x[1], s: String(x[4]).slice(0, 4) + "-" + String(x[5]).slice(0, 4), p: "teams/" + x[2] }; });
    var pl = [], ps = idx.p || [];
    for (var i = 0; i < ps.length && pl.length < 40; i++) {
      var x = ps[i]; if (!x[6]) continue;
      var n = norm(x[1]); if (n.indexOf(t) === 0 || n.indexOf(" " + t) >= 0) pl.push(x);
    }
    pl.sort(function (a, b) { return (norm(b[1]).indexOf(t) === 0) - (norm(a[1]).indexOf(t) === 0) || (b[5] - a[5]) || (b[4] - b[3]) - (a[4] - a[3]); });
    items = teams.concat(pl.slice(0, 7).map(function (x) { return { k: "PLAYER", n: x[1], s: x[3] + "-" + (x[5] ? "present" : (+x[4] + 1)), p: "players/" + x[2] }; }));
    sg.innerHTML = items.map(function (it, i) {
      return '<div class="it" role="option" data-i="' + i + '"><span class="k">' + it.k + "</span>" + esc(it.n) + "<small>" + it.s + "</small></div>";
    }).join("");
    sg.classList.toggle("on", items.length > 0);
  }
  function open(it) {
    if (!it) return;
    q.value = it.n; sg.classList.remove("on"); q.blur();
    if (typeof window.baDashOpen === "function" && document.getElementById("ba-dashboard-iframe")) window.baDashOpen(it.p, it.n);
    else location.href = "/" + it.p;
  }

  // ---- clicking anywhere on the bar lets you type (nothing on it is a link)
  bar.addEventListener("mousedown", function (e) { if (e.target !== q) { e.preventDefault(); q.focus(); } });
  bar.addEventListener("click", function (e) { e.stopPropagation(); });
  q.addEventListener("focus", function () { if (window.baDashWarm) window.baDashWarm(); typing = false; clearTimeout(tm); ph.textContent = ""; ph.style.display = "none"; load().then(show); });
  q.addEventListener("blur", function () {
    setTimeout(function () {
      sg.classList.remove("on");
      if (!q.value) { ph.style.display = ""; if (!REDUCE) { typing = true; ci = 0; del = false; tick(); } else ph.textContent = "Search any player or team"; }
    }, 180);
  });
  q.addEventListener("input", function () { load().then(show); });
  q.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === "ArrowDown" ? 1 : -1)));
      [].forEach.call(sg.children, function (c, i) { c.classList.toggle("on", i === sel); });
    } else if (e.key === "Enter") { e.preventDefault(); open(items[sel >= 0 ? sel : 0]); }
    else if (e.key === "Escape") { sg.classList.remove("on"); q.blur(); }
  });
  sg.addEventListener("mousedown", function (e) { var el = e.target.closest(".it"); if (el) { e.preventDefault(); open(items[+el.getAttribute("data-i")]); } });
})();
