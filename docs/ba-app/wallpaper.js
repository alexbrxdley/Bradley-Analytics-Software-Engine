/* The app's wallpapers. Each is two finished pictures of the same surface (ba-app/walls/, rendered ahead of time from the lit 3D
   one: tools/wallpapers/), one lit from the left and one from the right. Tilting the phone fades one over the other, so the light
   moves across it; that's all the phone does, so it costs next to nothing, and choosing another one is instant.
   BAWall.start(element, { kind }) -> { set(kind), tilt(x), kinds } */
(function () {
  "use strict";
  var KINDS = [["plain", "Plain"], ["logo", "3D logo"], ["parquet", "Black parquet"], ["titanium", "Brushed titanium"]], DIR = "/ba-app/walls/", V = ".webp?v=1";
  function start(box, o) {
    var at = null, was = -1;
    function img(k, n) { var i = new Image(); i.alt = ""; i.decoding = "async"; i.className = "wl-" + n; i.src = DIR + k + "-" + n + V; return i; }
    function set(k) {
      if (!KINDS.some(function (q) { return q[0] === k; })) k = "plain"; if (k === at) return; at = k; was = -1;
      var old = [].slice.call(box.children); if (k === "plain") { box.textContent = ""; return; }
      var a = img(k, "a"), b = img(k, "b"), sw = function () { old.forEach(function (e) { e.remove(); }); if (at !== k) { a.remove(); b.remove(); } };
      b.style.opacity = 0.5; box.appendChild(a); box.appendChild(b); a.onload = a.onerror = sw;
    }
    set(o && o.kind);
    return { kinds: KINDS, set: set, tilt: function (x) { if (at === "plain" || !box.lastChild) return; var v = Math.round(Math.max(0, Math.min(1, 0.5 + x * 0.5)) * 50) / 50; if (v !== was) { was = v; box.lastChild.style.opacity = v; } } };
  }
  window.BAWall = { start: start, kinds: KINDS };
})();
