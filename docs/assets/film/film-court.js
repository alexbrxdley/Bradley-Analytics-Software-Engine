/* Bradley Analytics Film Room: the court drawings (SVG) -- the calibration court, the live mini-court, shot charts,
   heat maps and the playbook's animated diagrams. Court feet: centre (0, 0), x along the length, y across. */
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg", GOLD = "#D4AF37", LINE = "rgba(255,255,255,.55)";
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  // the court: whole (both ends) or half (the right-hand end); the SVG's units are feet
  function court(C, opt) {
    opt = opt || {};
    var half = !!opt.half, X = C.L / 2, Y = C.W / 2, pad = 2;
    var vb = half ? [0 - pad, -Y - pad, X + 2 * pad, C.W + 2 * pad] : [-X - pad, -Y - pad, C.L + 2 * pad, C.W + 2 * pad];
    var svg = el("svg", { viewBox: vb.join(" "), class: "fr-court" + (opt.cls ? " " + opt.cls : ""), preserveAspectRatio: "xMidYMid meet" });
    el("rect", { x: half ? 0 : -X, y: -Y, width: half ? X : C.L, height: C.W, fill: opt.floor || "#16130e", stroke: LINE, "stroke-width": 0.25 }, svg);
    var g = el("g", { fill: "none", stroke: LINE, "stroke-width": 0.22 }, svg);
    el("line", { x1: 0, y1: -Y, x2: 0, y2: Y }, g);
    el("circle", { cx: 0, cy: 0, r: 6 }, g);
    (half ? [1] : [-1, 1]).forEach(function (s) {
      var bx = s * (X - C.rimIn), ftx = s * (X - 19), lw = C.lane / 2;
      el("rect", { x: Math.min(s * X, ftx), y: -lw, width: Math.abs(s * X - ftx), height: C.lane }, g);
      el("circle", { cx: ftx, cy: 0, r: 6 }, g);
      el("line", { x1: s * (X - 4), y1: -3, x2: s * (X - 4), y2: 3 }, g);            // the backboard
      el("circle", { cx: bx, cy: 0, r: 0.75, stroke: GOLD }, g);
      // the three-point line: straight from the baseline at the corner distance, then the arc
      var cy = C.corner, ax = Math.sqrt(Math.max(0, C.three * C.three - cy * cy)), x0 = s * X, x1 = bx - s * ax;
      var sweep = s > 0 ? 0 : 1;
      el("path", { d: "M" + x0 + " " + (-cy) + " L" + x1 + " " + (-cy) + " A" + C.three + " " + C.three + " 0 0 " + sweep + " " + x1 + " " + cy + " L" + x0 + " " + cy }, g);
      el("path", { d: "M" + (bx - s * 4) + " -4 A4 4 0 0 " + sweep + " " + (bx - s * 4) + " 4" }, g);   // the restricted area
    });
    svg._C = C;
    return svg;
  }
  function dot(svg, x, y, r, fill, extra) { return el("circle", Object.assign({ cx: x, cy: y, r: r, fill: fill }, extra || {}), svg); }
  // a player on the digital court: a ring in his team's colour (no fill) with his number inside; the one with the
  // ball gets a second ring
  function player(svg, x, y, num, color, opt) {
    var g = el("g", { transform: "translate(" + x + " " + y + ")" }, svg);
    if (opt && opt.hold && opt.hold !== "none") el("circle", { r: 2.15, fill: "none", stroke: opt.hold, "stroke-width": 0.35 }, g);
    el("circle", { r: 1.45, fill: "rgba(0,0,0,.35)", stroke: color, "stroke-width": 0.42 }, g);
    if (num !== "" && num != null) {
      var t = el("text", { x: 0, y: 0.62, "text-anchor": "middle", fill: color, "font-size": String(num).length > 1 ? 1.45 : 1.7, "font-weight": 700,
                           "font-family": "Helvetica Neue, Helvetica, Arial, sans-serif" }, g);
      t.textContent = num;
    }
    return g;
  }
  // the ball: a smaller filled circle
  function ball(svg, x, y) { return el("circle", { cx: x, cy: y, r: 0.75, fill: "#ff8a2a", stroke: "#fff", "stroke-width": 0.2 }, svg); }

  // shots: made (filled gold), missed (an x); both ends folded onto one (right-hand) basket for a half court
  function shotChart(C, shots, opt) {
    opt = opt || {};
    var svg = court(C, { half: true, cls: "fr-shots" }), X = C.L / 2;
    shots.forEach(function (s) {
      var x = s[0], y = s[1], side = s[4] || 1;
      if (side < 0) { x = -x; y = -y; }
      if (x < 0) return;
      if (s[2]) dot(svg, x, y, 0.85, GOLD, { stroke: "#000", "stroke-width": 0.15 });
      else {
        var g = el("g", { stroke: "#ff5a4a", "stroke-width": 0.35 }, svg);
        el("line", { x1: x - 0.7, y1: y - 0.7, x2: x + 0.7, y2: y + 0.7 }, g); el("line", { x1: x - 0.7, y1: y + 0.7, x2: x + 0.7, y2: y - 0.7 }, g);
      }
    });
    void X;
    return svg;
  }
  // a heat map from the analysis' 2-ft grid
  function heatMap(C, heat, cols) {
    var svg = court(C, { cls: "fr-heat" }), rows = Math.ceil(C.W / 2), mx = 0;
    heat.forEach(function (v) { if (v > mx) mx = v; });
    var g = el("g", {}, svg);
    svg.insertBefore(g, svg.childNodes[1]);
    if (!mx) return svg;
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var v = heat[r * cols + c]; if (!v) continue;
      var a = Math.pow(v / mx, 0.55);
      el("rect", { x: -C.L / 2 + c * 2, y: -C.W / 2 + r * 2, width: 2.05, height: 2.05, fill: heatColor(a), opacity: (0.25 + 0.75 * a).toFixed(2) }, g);
    }
    return svg;
  }
  function heatColor(a) {                         // dark -> gold -> white
    var stops = [[40, 30, 10], [212, 175, 55], [255, 240, 184], [255, 255, 255]], k = Math.min(2.999, a * 3), i = Math.floor(k), f = k - i;
    var c = stops[i].map(function (v, j) { return Math.round(v + (stops[i + 1][j] - v) * f); });
    return "rgb(" + c.join(",") + ")";
  }

  // the playbook: a set's typical possession, drawn on the half court, the five paths growing as it plays; with the
  // screens (a bar where the screener stood) and the passes (dashed)
  function playDiagram(C, play, opt) {
    opt = opt || {};
    var svg = court(C, { half: true, cls: "fr-play" }), paths = play.paths || [], n = paths.length ? paths[0].length : 0;
    var colors = ["#F5D370", "#8fd3ff", "#ff9b7a", "#b6f08a", "#d7a6ff"];
    var lines = paths.map(function (p, i) { return el("polyline", { points: "", fill: "none", stroke: colors[i % 5], "stroke-width": 0.45, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0.9 }, svg); });
    var heads = paths.map(function (p, i) {
      var g = el("g", {}, svg);
      el("circle", { r: 1.25, fill: "#0b0a08", stroke: colors[i % 5], "stroke-width": 0.35 }, g);
      var t = el("text", { "text-anchor": "middle", "dominant-baseline": "central", "font-size": 1.4, fill: colors[i % 5], "font-weight": 700 }, g);
      t.textContent = String(i + 1);
      return g;
    });
    (play.actions || []).forEach(function (a) {
      if (/Screen|Pick/.test(a.name) && a.x != null && a.x > 0) {
        el("line", { x1: a.x, y1: a.y - 1.3, x2: a.x, y2: a.y + 1.3, stroke: "#fff", "stroke-width": 0.5, opacity: 0.8 }, svg);
      }
    });
    var k = 0, timer = null;
    function drawTo(m) {
      paths.forEach(function (p, i) {
        var pts = p.slice(0, m + 1).map(function (q) { return q[0] + "," + q[1]; }).join(" ");
        lines[i].setAttribute("points", pts);
        var q = p[Math.min(m, p.length - 1)];
        heads[i].setAttribute("transform", "translate(" + q[0] + " " + q[1] + ")");
      });
    }
    drawTo(0);
    svg.play = function () {
      clearInterval(timer); k = 0;
      timer = setInterval(function () { k++; drawTo(Math.min(k, n - 1)); if (k >= n + 3) { k = -1; } }, opt.step || 420);
    };
    svg.stop = function () { clearInterval(timer); drawTo(n - 1); };
    if (opt.autoplay !== false) svg.play(); else drawTo(n - 1);
    return svg;
  }

  root.BAFilmCourt = { court: court, dot: dot, player: player, ball: ball, el: el, shotChart: shotChart, heatMap: heatMap, playDiagram: playDiagram, heatColor: heatColor };
})(typeof self !== "undefined" ? self : this);
