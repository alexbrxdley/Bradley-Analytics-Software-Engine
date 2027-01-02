/* The Reel Generator's pictures (assets/reel-generator.js picks the plays, gets the numbers and makes the video; this
   draws it). Shot for shot the Kyrie reel (assets/ba-reel-2.mp4): the olive-to-black wall with its gold grid, titles in
   gold Montserrat, the photo / name / team line, the charts in the team's colour, the gold-edged hover cards, the
   browser bar over the app, and cuts, slides and flashes in the same places.

   BAReelScenes.plan(D) -> frame(c, t): draws the reel at t seconds into a 720 x 1280 space. frame.total, frame.starts,
       frame.plays = [{ scene, slot, at, dur, box }] (where each highlight goes)
   BAReelScenes.fonts() -> Promise (the reel's typefaces, from this site)
   D = { g, side, team, opp, color, who: { name, last, sub, season, photo, logo, kind }, plays: [8], clip(slot, t, dur) ->
         { src, w, h, cx } or null, sea: { shots, passes, log, quarters, l2, l3, l4, l5, radar, dots, zones }, pics } */
(function () {
  "use strict";
  if (window.BAReelScenes) return;
  var W = 720, H = 1280, SANS = "Inter, Helvetica Neue, Helvetica, Arial, sans-serif", ARIAL = "Helvetica Neue, Helvetica, Arial, sans-serif", SERIF = "'BA Playfair', 'Playfair Display', Georgia, serif", TITLE = "'BA Montserrat', Montserrat, " + SANS;
  var GOLD = "#E9BE4B", GRAY = "#8f8f8f";

  var fontP = null;
  function fonts() {
    if (!fontP) fontP = Promise.all([["BA Montserrat", "montserrat-800"], ["BA Playfair", "playfair-700"]].map(function (f) {
      if (!window.FontFace) return null;
      var ff = new FontFace(f[0], "url(/assets/fonts/" + f[1] + ".woff2) format('woff2')");
      return ff.load().then(function (x) { document.fonts.add(x); }).catch(function () {});
    }));
    return fontP;
  }

  // ------------------------------------------------------------------ small tools
  function cl(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function out3(t) { t = cl(t); return 1 - Math.pow(1 - t, 3); }
  function io(t) { t = cl(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function back(t) { t = cl(t); var s = 1.4; return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); }
  function mix(a, b, k) { return a + (b - a) * k; }
  function rgb(h) { var n = parseInt(String(h || "#D4AF37").replace("#", ""), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgba(h, a) { var c = Array.isArray(h) ? h : rgb(h); return "rgba(" + c.map(Math.round).join(",") + "," + a + ")"; }
  function blend(a, b, k) { a = Array.isArray(a) ? a : rgb(a); b = Array.isArray(b) ? b : rgb(b); return a.map(function (v, i) { return v + (b[i] - v) * k; }); }
  function rr(c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function txt(c, s, x, y, size, color, weight, align, fam, maxW) {
    c.font = (weight || 700) + " " + size + "px " + (fam || SANS); c.fillStyle = color; c.textAlign = align || "left"; c.textBaseline = "alphabetic";
    if (maxW) { var m = c.measureText(s).width; if (m > maxW) c.font = (weight || 700) + " " + (size * maxW / m) + "px " + (fam || SANS); }
    c.fillText(s, x, y);
  }
  function wrap(c, s, maxW) { var w = String(s).split(" "), L = [""]; w.forEach(function (x) { var t = (L[L.length - 1] + " " + x).trim(); if (c.measureText(t).width > maxW && L[L.length - 1]) L.push(x); else L[L.length - 1] = t; }); return L; }
  // letters set apart, as the reel's titles are; gold from a light top to a deep foot, with a soft shadow
  function gold(c, y0, y1) { var g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, "#FFE9A6"); g.addColorStop(0.45, "#EBC254"); g.addColorStop(1, "#B98A1E"); return g; }
  function spacedW(c, s, sp) { var w = 0; for (var i = 0; i < s.length; i++) w += c.measureText(s[i]).width + sp; return w - sp; }
  function spaced(c, s, cx, y, sp) { var x = cx - spacedW(c, s, sp) / 2; c.textAlign = "left"; for (var i = 0; i < s.length; i++) { c.fillText(s[i], x, y); x += c.measureText(s[i]).width + sp; } }
  // (each line is drawn once, gold and shadow and all, and then only placed: the soft shadow is slow to draw)
  var LINES = {}, SK = 1.5;
  function lineOf(l, size) {
    var key = size + l; if (LINES[key]) return LINES[key]; var o = document.createElement("canvas"); o.width = W * SK; o.height = Math.ceil(size * 2 * SK); var c = o.getContext("2d"), sz = size, sp = size * 0.19, yy = size * 1.35; c.scale(SK, SK); c.textBaseline = "alphabetic";
    c.font = "800 " + sz + "px " + TITLE; var w = spacedW(c, l, sp); if (w > W - 50) { sz *= (W - 50) / w; sp *= (W - 50) / w; c.font = "800 " + sz + "px " + TITLE; }
    c.shadowColor = "rgba(0,0,0,.85)"; c.shadowBlur = 16 * SK; c.shadowOffsetY = 3 * SK; c.fillStyle = gold(c, yy - sz * 0.75, yy + 3); spaced(c, l, W / 2, yy, sp); return (LINES[key] = o);
  }
  function title(c, lines, y, u, size) {
    size = size || 45; lines.forEach(function (l, i) { var k = out3((u - i * 0.09) / 0.38); if (k <= 0) return; var o = lineOf(l, size); c.save(); c.globalAlpha *= k; c.drawImage(o, 0, y + i * size * 1.28 + (1 - k) * 26 - size * 1.35, W, o.height / SK); c.restore(); });
  }
  var wall = null;
  function bg(c) {
    if (!wall) {
      wall = document.createElement("canvas"); wall.width = W; wall.height = H; var g = wall.getContext("2d");
      var a = g.createLinearGradient(0, 0, 0, H); a.addColorStop(0, "#38301b"); a.addColorStop(0.22, "#221d11"); a.addColorStop(0.42, "#0f0e0a"); a.addColorStop(0.62, "#080807"); a.addColorStop(1, "#050505"); g.fillStyle = a; g.fillRect(0, 0, W, H);
      var v = g.createRadialGradient(W / 2, H * 0.45, 200, W / 2, H * 0.45, 860); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.5)"); g.fillStyle = v; g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(212,175,55,.085)"; g.lineWidth = 1.5;
      for (var r = 0; r < 14; r++) { var y = r * 95 + 60; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); for (var x = (r % 2 ? 45 : 0); x < W; x += 88) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 95); g.stroke(); } }
      g.fillStyle = "rgba(255,255,255,.018)"; for (var i = 0; i < 2600; i++) g.fillRect((i * 7919 % 7200) / 10, (i * 104729 % 12800) / 10, 1.2, 1.2);
    }
    c.drawImage(wall, 0, 0, W, H);
  }
  function cover(c, im, x, y, w, h, top) { var iw = im.videoWidth || im.naturalWidth || im.width, ih = im.videoHeight || im.naturalHeight || im.height; if (!iw) return; var s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s; c.drawImage(im, x + (w - dw) / 2, top ? y : y + (h - dh) / 2, dw, dh); }
  function contain(c, im, x, y, w, h) { var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height; if (!iw) return; var s = Math.min(w / iw, h / ih); c.drawImage(im, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s); }
  // his photo, his name, his team: the line over every chart
  function header(c, D, y, u, season, name) {
    var k = out3(u / 0.45), who = D.who, pw = 98; if (k <= 0) return; c.save(); c.globalAlpha = k;
    var nm = name || who.name, sub = who.sub + " \u00b7 " + (season || who.season), size = 62; c.font = "700 " + size + "px " + SERIF; var nw = c.measureText(nm).width; if (nw > 500) { size *= 500 / nw; nw = 500; }
    c.font = "700 29px " + ARIAL; var sw = c.measureText(sub).width + (who.logo ? 38 : 0), ss = 29; if (sw > 520) { ss *= 520 / sw; sw = 520; }
    var x = Math.max(24, (W - pw - 24 - Math.max(nw, sw)) / 2), tx = x + pw + 24;
    rr(c, x, y, pw, pw, 13); c.fillStyle = "#0b0b0b"; c.fill(); c.save(); c.clip(); if (who.photo) { if (who.kind === "team") contain(c, who.photo, x + 10, y + 10, pw - 20, pw - 20); else cover(c, who.photo, x - 3, y + 8, pw + 6, pw - 8, true); } c.restore();
    c.lineWidth = 3.5; c.strokeStyle = D.color; rr(c, x, y, pw, pw, 13); c.stroke();
    txt(c, nm, tx, y + 47, size, "#fff", 700, "left", SERIF);
    if (who.logo) contain(c, who.logo, tx, y + 68, 28, 28);
    txt(c, sub, tx + (who.logo ? 38 : 0), y + 92, ss, "#9a9a9a", 700, "left", ARIAL);
    c.restore();
  }
  // the hover card: [[text, size, colour, weight]...] in a gold-edged box
  function card(c, x, y, w, rows, u, D, opt) {
    var k = back(u / 0.3); if (u <= 0) return; opt = opt || {}; c.save(); var h = opt.h || rows.reduce(function (s, r) { return s + (r.h || r[1] * 1.42); }, 30);
    x = Math.max(14, Math.min(W - w - 14, x)); y = Math.min(H - h - 30, y);
    c.globalAlpha = cl(u / 0.16); c.translate(x + w / 2, y + h / 2); c.scale(0.86 + 0.14 * k, 0.86 + 0.14 * k); c.translate(-x - w / 2, -y - h / 2);
    c.shadowColor = "rgba(0,0,0,.8)"; c.shadowBlur = 26; rr(c, x, y, w, h, 15); c.fillStyle = "rgba(11,11,12,.97)"; c.fill(); c.shadowBlur = 0;
    var g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, "#fff0b8"); g.addColorStop(0.5, "#d9ab3a"); g.addColorStop(1, "#fbe08a"); c.strokeStyle = g; c.lineWidth = 2.6; c.stroke();
    var yy = y + 14;
    rows.forEach(function (r) {
      if (r.draw) { r.draw(c, x + 20, yy, w - 40); yy += r.h; return; }
      yy += r[1] * 1.42; var tx = x + 20;
      if (r.win != null) { rr(c, tx, yy - 24, 36, 32, 6); c.fillStyle = r.win ? "#173a24" : "#43191a"; c.fill(); txt(c, r.win ? "W" : "L", tx + 18, yy - 1, 20, r.win ? "#7be09a" : "#ff8f86", 800, "center"); tx += 48; }
      txt(c, r[0], tx, yy, r[1], r[2] || "#fff", r[3] || 600, "left", SANS, x + w - 20 - tx);
    });
    if (opt.hint !== false) { txt(c, "Hold ctrl and click", x + w - 18, y + 38, 13, "#77736b", 700, "right"); }
    c.restore();
  }
  function ring(c, x, y, r, u, col) { if (u <= 0) return; var k = back(u / 0.35); c.save(); c.shadowColor = GOLD; c.shadowBlur = 16; c.lineWidth = 4.5; c.strokeStyle = GOLD; c.beginPath(); c.arc(x, y, r * k, 0, 7); c.stroke(); c.shadowBlur = 0; if (col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r * 0.62 * k, 0, 7); c.fill(); } c.restore(); }

  // ------------------------------------------------------------------ the half court (x -250..250, y 0..: tenths of feet from the baseline)
  function half(cx, base, s) { return { P: function (x, y) { return [cx + x * s, base - y * s]; }, s: s, cx: cx, base: base }; }
  function courtLines(c, C, k, col, lw, full) {
    c.save(); c.strokeStyle = col || "#fff"; c.lineWidth = lw || 2.6; c.lineCap = "round"; c.lineJoin = "round"; c.globalAlpha *= cl(k);
    var L = function (p) { c.beginPath(); p.forEach(function (q, i) { var z = C.P(q[0], q[1]); if (i) c.lineTo(z[0], z[1]); else c.moveTo(z[0], z[1]); }); c.stroke(); };
    var b = C.P(0, 52.5), s = C.s, a = Math.acos(220 / 237.5);
    c.beginPath(); var q0 = C.P(-220, 0), q1 = C.P(220, 0); c.moveTo(q0[0], q0[1]); c.lineTo(q0[0], b[1] - 237.5 * s * Math.sin(a)); c.arc(b[0], b[1], 237.5 * s, Math.PI + a, -a); c.lineTo(q1[0], q1[1]); c.stroke();
    L([[-80, 0], [-80, 190], [80, 190], [80, 0]]); if (full) L([[-250, 0], [250, 0]]);
    var ft = C.P(0, 190); c.beginPath(); c.arc(ft[0], ft[1], 60 * s, Math.PI, 0); c.stroke(); c.save(); c.setLineDash([9, 8]); c.beginPath(); c.arc(ft[0], ft[1], 60 * s, 0, Math.PI); c.stroke(); c.restore();
    c.beginPath(); c.arc(b[0], b[1], 40 * s, Math.PI, 0); c.stroke(); c.beginPath(); c.arc(b[0], b[1], 7.5 * s, 0, 7); c.stroke(); L([[-30, 40], [30, 40]]);
    c.restore();
  }
  function ftOf(x, y) { return Math.hypot(x, y - 52.5) / 10; }
  function kind(s) { return s.v === 3 ? "3PT" : "2PT"; }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function day(d) { return MONL[d.getMonth()] + " " + d.getDate() + ", " + d.getFullYear(); }
  function clockTxt(p) { return (p.per > 4 ? (p.per > 5 ? p.per - 4 + "OT" : "OT") : "Q" + p.per) + " \u00b7 " + p.clock; }
  var ZN = [["Left corner 3", "lc"], ["Right corner 3", "rc"], ["Left wing 3", "lw"], ["Top of the key 3", "tk"], ["Right wing 3", "rw"], ["Left mid-range", "lm"], ["Right mid-range", "rm"], ["Paint", "pt"]];
  function zone(x, y, v) {
    if (v === 3 || ftOf(x, y) >= 23.75) { if (y < 142 && Math.abs(x) >= 218) return x < 0 ? "lc" : "rc"; var a = Math.atan2(y - 52.5, x) * 180 / Math.PI; return a > 112 ? "lw" : a < 68 ? "rw" : "tk"; }
    if (Math.abs(x) <= 80 && y <= 190) return "pt"; return x < 0 ? "lm" : "rm";
  }

  // ------------------------------------------------------------------ a play with no film: the shot drawn on a lit wireframe floor, the ball's
  // flight from his spot into the rim -- the moment the Kyrie reel turns its first highlight into a chart
  function flight(c, u, d, p, D, o) {
    o = o || {}; bg(c); var s = p.shot, side = s[3] < 0 ? -1 : 1, k = cl(u / d);
    // camera: low behind him, drifting
    var sx = s[3] / 10, sy = s[4] / 10, dx = sx, dy = sy - 5.25, dl = Math.max(6, Math.hypot(dx, dy)), nx = dx / dl, ny = dy / dl, backF = 21 + 4 * k + Math.max(0, 14 - dl) * 0.5, ang = 0.35 * side * (1 - k * 0.6);
    var ca = Math.cos(ang), sa = Math.sin(ang), bx = nx * ca - ny * sa, by = nx * sa + ny * ca, cam = [sx + bx * backF, sy + by * backF, 11.5 - 1.8 * k], tgt = [sx * 0.32, 5.25 + (sy - 5.25) * 0.32, 5.4 + 1.6 * k];
    var f = [tgt[0] - cam[0], tgt[1] - cam[1], tgt[2] - cam[2]], fl = Math.hypot(f[0], f[1], f[2]); f = f.map(function (v) { return v / fl; });
    var r = [-f[1], f[0], 0], rl = Math.hypot(r[0], r[1]); r = [r[0] / rl, r[1] / rl, 0]; r = [-r[0], -r[1], 0]; var up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]; if (up[2] < 0) { up = up.map(function (v) { return -v; }); }
    var F = 760, X = function (x, y, z) { var a = [x - cam[0], y - cam[1], (z || 0) - cam[2]], q = a[0] * f[0] + a[1] * f[1] + a[2] * f[2]; if (q < 0.7) return null; return [W / 2 + F * (a[0] * r[0] + a[1] * r[1]) / q, H * 0.52 - F * (a[0] * up[0] + a[1] * up[1] + a[2] * up[2]) / q, F / q]; };
    var line = function (pts, col, lw) { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); var pen = false; pts.forEach(function (q) { var z = X(q[0], q[1], q[2]); if (!z) { pen = false; return; } if (pen) c.lineTo(z[0], z[1]); else c.moveTo(z[0], z[1]); pen = true; }); c.stroke(); };
    var seg = function (a, b) { var o2 = []; for (var i = 0; i <= 24; i++) o2.push([mix(a[0], b[0], i / 24), mix(a[1], b[1], i / 24), 0]); return o2; }, arc = function (cx2, cy2, R, a0, a1, z) { var o2 = []; for (var i = 0; i <= 48; i++) { var t = mix(a0, a1, i / 48); o2.push([cx2 + R * Math.cos(t), cy2 + R * Math.sin(t), z || 0]); } return o2; };
    c.save(); c.lineCap = "round"; c.lineJoin = "round";
    // the floor: a pool of light, then the lines
    var fc = X(sx * 0.4, 5.25 + (sy - 5.25) * 0.4, 0); if (fc) { var pg = c.createRadialGradient(fc[0], fc[1], 10, fc[0], fc[1], 520); pg.addColorStop(0, rgba(D.color, 0.2)); pg.addColorStop(1, "rgba(0,0,0,0)"); c.save(); c.scale(1, 1); c.fillStyle = pg; c.fillRect(0, fc[1] - 260, W, 560); c.restore(); }
    c.shadowColor = "rgba(255,255,255,.35)"; c.shadowBlur = 7; var WL = "rgba(255,255,255,.92)", a3 = Math.acos(22 / 23.75);
    [seg([-25, 0], [25, 0]), seg([-25, 0], [-25, 47]), seg([25, 0], [25, 47]), seg([-25, 47], [25, 47]), seg([-8, 0], [-8, 19]), seg([8, 0], [8, 19]), seg([-8, 19], [8, 19]), seg([-22, 0], [-22, 5.25 + 23.75 * Math.sin(a3)]), seg([22, 0], [22, 5.25 + 23.75 * Math.sin(a3)]), arc(0, 5.25, 23.75, a3, Math.PI - a3), arc(0, 19, 6, 0, 6.2832), arc(0, 5.25, 4, 0, Math.PI), arc(0, 47, 6, Math.PI, 6.2832)].forEach(function (q) { line(q, WL, 3); });
    // the basket
    line([[-3, 4, 9.5], [3, 4, 9.5], [3, 4, 13], [-3, 4, 13], [-3, 4, 9.5]], WL, 3.4); line([[-1, 4, 10], [1, 4, 10], [1, 4, 11.5], [-1, 4, 11.5], [-1, 4, 10]], "rgba(255,255,255,.7)", 2.2);
    c.shadowColor = "#ff7a2f"; c.shadowBlur = 14; line(arc(0, 5.25, 0.75, 0, 6.2832, 10), "#ff8a3a", 4.4); c.shadowBlur = 0;
    var hitAt = 0.66, rel = 0.18, fk = cl((k - rel) / (hitAt - rel)), into = cl((k - hitAt) / 0.12), net = Math.sin(cl((k - hitAt) / 0.2) * Math.PI) * 0.35;
    for (var n = 0; n < 8; n++) { var an = n / 8 * 6.2832; line([[0.75 * Math.cos(an), 5.25 + 0.75 * Math.sin(an), 10], [(0.42 + net * 0.4) * Math.cos(an + 0.3), 5.25 + (0.42 + net * 0.4) * Math.sin(an + 0.3), 8.5 + net]], "rgba(255,255,255,.55)", 1.6); }
    // his spot, and him: his photo standing on it
    var sp = X(sx, sy, 0), made = s[5];
    if (sp) {
      var pr = sp[2]; c.save(); c.strokeStyle = GOLD; c.shadowColor = GOLD; c.shadowBlur = 20; c.lineWidth = 5; c.beginPath(); c.ellipse(sp[0], sp[1], pr * 2.1, pr * 0.62, 0, 0, 7); c.stroke(); c.fillStyle = rgba(D.color, 0.45); c.fill(); c.restore();
      // his photo in a ring above his spot, a thread of light down to it; it rises with the shot
      var hop = Math.sin(cl((k - 0.04) / 0.32) * Math.PI) * 1.2, R0 = Math.max(46, Math.min(78, pr * 1.9)), py = sp[1] - Math.min(300, pr * (5.6 + hop)) ;
      var bm = c.createLinearGradient(0, py, 0, sp[1]); bm.addColorStop(0, rgba(D.color, 0.9)); bm.addColorStop(1, rgba(D.color, 0.05)); c.strokeStyle = bm; c.lineWidth = 5; c.beginPath(); c.moveTo(sp[0], py + R0); c.lineTo(sp[0], sp[1]); c.stroke();
      if (D.who.photo) { c.save(); c.beginPath(); c.arc(sp[0], py, R0, 0, 7); c.fillStyle = "#0d0d0e"; c.fill(); c.clip(); if (D.who.kind === "team") contain(c, D.who.photo, sp[0] - R0 * 0.7, py - R0 * 0.7, R0 * 1.4, R0 * 1.4); else cover(c, D.who.photo, sp[0] - R0 * 1.12, py - R0 * 0.72, R0 * 2.24, R0 * 1.75, true); c.restore(); c.save(); c.shadowColor = D.color; c.shadowBlur = 22; c.strokeStyle = D.color; c.lineWidth = 5; c.beginPath(); c.arc(sp[0], py, R0, 0, 7); c.stroke(); c.restore(); }
    }
    // the ball: up from his hands, over, and through
    var peak = 15 + Math.min(4, dl * 0.12), bp = function (q) { return [mix(sx, 0, q), mix(sy, 5.25, q), mix(8.2, 10.2, q) + 4 * (peak - 9.2) * q * (1 - q)]; };
    if (p.pass && k < rel) { var pf = [sx > 0 ? sx - 17 : sx + 17, sy + 8], pq = cl(k / rel); var bz = X(mix(pf[0], sx, pq), mix(pf[1], sy, pq), 5 + 2 * pq); if (bz) ball(c, bz[0], bz[1], bz[2] * 0.42); line([[pf[0], pf[1], 5], [mix(pf[0], sx, pq), mix(pf[1], sy, pq), 5 + 2 * pq]], rgba(D.color, 0.9), 5); }
    else {
      var tr = []; for (var i = 0; i <= 26; i++) { var q2 = fk * i / 26; if (q2 < fk - 0.5) continue; var bpp = bp(q2), zz = X(bpp[0], bpp[1], bpp[2]); if (zz) tr.push([zz[0], zz[1], (q2 - fk + 0.5) * 2]); }
      for (i = 1; i < tr.length; i++) { c.strokeStyle = "rgba(255,196,84," + (0.85 * tr[i][2]).toFixed(2) + ")"; c.lineWidth = 2 + 9 * tr[i][2]; c.beginPath(); c.moveTo(tr[i - 1][0], tr[i - 1][1]); c.lineTo(tr[i][0], tr[i][1]); c.stroke(); }
      var bb = bp(fk); if (into > 0) bb = made ? [0, 5.25, 10.2 - into * 4.5] : [side * into * 3, 5.25 + into * 3, 10.4 + Math.sin(into * 3) * 1.6]; var bz2 = X(bb[0], bb[1], bb[2]); if (bz2) ball(c, bz2[0], bz2[1], Math.max(7, bz2[2] * 0.4));
      if (into > 0 && made) { var rz = X(0, 5.25, 10), fe = cl((k - hitAt) / 0.22); if (rz) { c.strokeStyle = "rgba(255,221,130," + (1 - fe) + ")"; c.lineWidth = 9 * (1 - fe) + 1; c.shadowColor = GOLD; c.shadowBlur = 30; c.beginPath(); c.arc(rz[0], rz[1], 24 + 120 * fe, 0, 7); c.stroke(); } }
    }
    c.restore();
    if (!o.bare) { var a4 = out3(u / 0.4); c.save(); c.globalAlpha = a4; var l1 = p.line || "", l2 = p.when || ""; c.font = "800 27px " + SANS; var ww = Math.min(W - 60, Math.max(c.measureText(l1).width, 280) + 56); rr(c, (W - ww) / 2, 1128, ww, 92, 16); c.fillStyle = "rgba(9,9,10,.86)"; c.fill(); c.strokeStyle = rgba(D.color, 0.95); c.lineWidth = 2.5; c.stroke(); txt(c, l1, W / 2, 1166, 27, "#fff", 800, "center", SANS, ww - 40); txt(c, l2, W / 2, 1200, 21, GOLD, 700, "center", SANS, ww - 40); c.restore(); }
  }
  function ball(c, x, y, r) { c.save(); c.shadowColor = "rgba(255,150,60,.8)"; c.shadowBlur = r; var g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, "#ffc27a"); g.addColorStop(0.5, "#e2762c"); g.addColorStop(1, "#8a3b0d"); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.shadowBlur = 0; c.strokeStyle = "rgba(40,16,4,.75)"; c.lineWidth = Math.max(1, r * 0.09); c.beginPath(); c.moveTo(x - r, y); c.lineTo(x + r, y); c.moveTo(x, y - r); c.lineTo(x, y + r); c.stroke(); c.restore(); }

  // ------------------------------------------------------------------ the browser bar, and the app's live windows
  function bar(c) {
    c.fillStyle = "#38383c"; c.fillRect(0, 0, W, 100); c.fillStyle = "#2b2b2e"; c.fillRect(0, 98, W, 2);
    [["#ff5f57", 32], ["#febc2e", 60], ["#28c840", 88]].forEach(function (d) { c.fillStyle = d[0]; c.beginPath(); c.arc(d[1], 50, 10, 0, 7); c.fill(); });
    rr(c, 132, 28, 560, 44, 9); c.fillStyle = "#1f1f22"; c.fill(); txt(c, "bradley-analytics.com", 424, 58, 23, "#e8e8ea", 400, "center", ARIAL);
    c.strokeStyle = "#cfcfd2"; c.lineWidth = 2.5; c.beginPath(); c.arc(286, 45, 5, Math.PI, 0); c.stroke(); c.fillStyle = "#cfcfd2"; c.fillRect(279, 46, 14, 12);
  }
  function lab(c, s, x, y, size, col, sp) { c.font = "800 " + (size || 17) + "px " + SANS; c.fillStyle = col || "#c9c5bb"; c.textAlign = "left"; sp = sp == null ? 2.2 : sp; for (var i = 0; i < s.length; i++) { c.fillText(s[i], x, y); x += c.measureText(s[i]).width + sp; } return x; }
  function win(c, x, y, w, h, name, live) { c.save(); c.shadowColor = "rgba(0,0,0,.8)"; c.shadowBlur = 30; rr(c, x, y, w, h, 22); c.fillStyle = "#121212"; c.fill(); c.shadowBlur = 0; c.strokeStyle = "rgba(255,255,255,.13)"; c.lineWidth = 2; c.stroke(); c.restore(); if (live) { c.fillStyle = "#ff0033"; c.beginPath(); c.arc(x + 34, y + 34, 7, 0, 7); c.fill(); } lab(c, name, x + (live ? 52 : 28), y + 40, 17); txt(c, "\u2193", x + w - 34, y + 42, 24, GOLD, 700, "center"); c.fillStyle = "rgba(255,255,255,.08)"; }
  function sel(c, x, y, w, s, im) { rr(c, x, y, w, 40, 7); c.fillStyle = "#0c0c0c"; c.fill(); c.strokeStyle = "rgba(255,255,255,.16)"; c.lineWidth = 1.5; c.stroke(); if (im) contain(c, im, x + 12, y + 8, 24, 24); txt(c, s, x + (im ? 46 : 16), y + 27, 19, "#eee", 600); c.strokeStyle = GOLD; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x + w - 28, y + 17); c.lineTo(x + w - 21, y + 24); c.lineTo(x + w - 14, y + 17); c.stroke(); }
  function grid3(c, x, y, w, cells, col, rh) { cells.forEach(function (q, i) { var cx = x + (i % 3) * w / 3, yy = y + Math.floor(i / 3) * (rh || 82); txt(c, q[1], cx, yy, 14, "#8d897f", 800, "left", SANS, w / 3 - 12); txt(c, String(q[0]), cx, yy + 35, 30, col, 800, "left", SANS, w / 3 - 14); }); }

  function windows(D) {
    var g = D.g, me = D.side, op = me === "home" ? "away" : "home", COL = { home: D.colors.home, away: D.colors.away }, tEnd = Math.max(600, g.flow && g.flow.length ? g.flow[g.flow.length - 1][0] : 2880), wx = 60, wy = 458, ww = 600, wh = 790, ix = wx + 28, iw = ww - 56;
    var pid = D.who.kind === "team" ? null : String(D.who.id), sh = (g.shots || []).filter(function (s) { return pid ? String(s[1]) === pid : s[2] === me; });
    var sideOf = {}; (g.players || []).forEach(function (p) { sideOf[String(p.id)] = p.team; });
    var at = function (t) { var h = 0, a = 0; (g.flow || []).forEach(function (f) { if (f[0] <= t) { h = f[1]; a = f[2]; } }); return { home: h, away: a }; };
    var clk = function (t) { var p = Math.min(4, Math.floor(t / 720) + 1), l = Math.max(0, p * 720 - t); if (t > 2880) { p = "OT"; l = Math.max(0, 300 - (t - 2880) % 300); } return (p === "OT" ? "OT " : "Q" + p + " ") + Math.floor(l / 60) + ":" + ("0" + Math.floor(l % 60)).slice(-2); };
    var stat = function (id, t) { var o = { pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ast: 0 }; (g.shots || []).forEach(function (s) { if (String(s[1]) !== String(id) || s[0] > t) return; o.fga++; if (s[6] === 3) o.tpa++; if (s[5]) { o.fgm++; o.pts += s[6]; if (s[6] === 3) o.tpm++; } }); return o; };
    var P = D.who.p || {}, stepPts = function (list, x, y, w, h, tmax, mx, col, fill, t) { c0.beginPath(); var lx = x, ly = y + h; c0.moveTo(lx, ly); list.forEach(function (q) { if (q[0] > t) return; lx = x + w * q[0] / tmax; c0.lineTo(lx, ly); ly = y + h - h * q[1] / Math.max(1, mx); c0.lineTo(lx, ly); }); lx = x + w * t / tmax; c0.lineTo(lx, ly); c0.strokeStyle = col; c0.lineWidth = 3; c0.stroke(); if (fill) { c0.lineTo(lx, y + h); c0.lineTo(x, y + h); c0.fillStyle = rgba(col, 0.2); c0.fill(); } c0.fillStyle = col; c0.shadowColor = col; c0.shadowBlur = 12; c0.beginPath(); c0.arc(lx, ly, 6, 0, 7); c0.fill(); c0.shadowBlur = 0; }, c0 = null;
    var who = (P.short || D.who.name) + " \u00b7 ", tl = D.pics.logo[me];
    var L = [];
    L.push(function (c, k) {                                  // LIVE GAME
      c0 = c; var t = tEnd * k, s = at(t), live = k < 0.995; win(c, wx, wy, ww, wh, "LIVE GAME", true); c.fillStyle = "#ff0033"; c.beginPath(); c.arc(ix + 8, wy + 88, 8, 0, 7); c.fill(); txt(c, live ? clk(t) : "FINAL", ix + 28, wy + 97, 27, "#ddd", 600);
      ["away", "home"].forEach(function (sd, i) { var y = wy + 156 + i * 70, T = g[sd]; if (D.pics.logo[sd]) contain(c, D.pics.logo[sd], ix, y - 32, 40, 40); txt(c, T.name || T.tri, ix + 54, y, 32, COL[sd], 800, "left", SANS, 270); txt(c, T.tri, ix + 340, y, 19, "#8d897f", 600); txt(c, String(s[sd]), wx + ww - 28, y + 6, 54, COL[sd], 800, "right"); });
      var qs = [720, 1440, 2160, 2880]; txt(c, "T", wx + ww - 32, wy + 276, 16, "#8d897f", 700, "right"); qs.forEach(function (q, i) { txt(c, String(i + 1), ix + 250 + i * 64, wy + 276, 16, "#8d897f", 700, "center"); });
      ["away", "home"].forEach(function (sd, r) { var y = wy + 310 + r * 34; txt(c, g[sd].tri, ix + 4, y, 19, COL[sd], 800); qs.forEach(function (q, i) { if (t < q - 720) return; txt(c, String(at(Math.min(t, q))[sd] - (i ? at(q - 720)[sd] : 0)), ix + 250 + i * 64, y, 19, "#e6e6e6", 600, "center"); }); txt(c, String(s[sd]), wx + ww - 32, y, 19, COL[sd], 800, "right"); });
      // the lead, through the game
      var gy = wy + 384, gh = 130, mx = 8; (g.flow || []).forEach(function (f) { mx = Math.max(mx, Math.abs(f[1] - f[2])); }); c.strokeStyle = "rgba(255,255,255,.28)"; c.lineWidth = 1.5; [gy, gy + gh].forEach(function (y) { c.beginPath(); c.moveTo(ix, y); c.lineTo(ix + iw, y); c.stroke(); }); txt(c, g.home.tri + " lead", ix + 6, gy + 22, 16, COL.home, 800); txt(c, g.away.tri + " lead", ix + 6, gy + gh - 9, 16, COL.away, 800);
      var ly = gy + gh / 2, lx = ix; c.beginPath(); c.moveTo(lx, ly); var ch = 0, tie = 0, prev = 0, bl = { home: 0, away: 0 }; (g.flow || []).forEach(function (f) { if (f[0] > t) return; var d = f[1] - f[2]; lx = ix + iw * f[0] / tEnd; c.lineTo(lx, ly); ly = gy + gh / 2 - (gh / 2 - 8) * d / mx; c.lineTo(lx, ly); if (d * prev < 0) ch++; if (d === 0 && prev !== 0) tie++; if (d) prev = d; bl.home = Math.max(bl.home, d); bl.away = Math.max(bl.away, -d); }); c.strokeStyle = GOLD; c.lineWidth = 3; c.stroke(); c.fillStyle = "#fff"; c.beginPath(); c.arc(lx, ly, 5, 0, 7); c.fill();
      [[live ? ch : g.leadChanges != null ? g.leadChanges : ch, "LEAD CHANGES", GOLD], [bl.away, g.away.tri + " BIGGEST LEAD", COL.away], [bl.home, g.home.tri + " BIGGEST LEAD", COL.home], [live ? tie : g.timesTied != null ? g.timesTied : tie, "TIMES TIED", GOLD], [s.away, g.away.tri + " POINTS", COL.away], [s.home, g.home.tri + " POINTS", COL.home]].forEach(function (q, i) { var x = ix + (i % 3) * (iw / 3 + 2), y = wy + 548 + Math.floor(i / 3) * 112; rr(c, x, y, iw / 3 - 10, 98, 12); c.fillStyle = "#171717"; c.fill(); c.strokeStyle = "rgba(255,255,255,.1)"; c.stroke(); txt(c, String(q[0]), x + 14, y + 42, 32, q[2], 800); txt(c, q[1], x + 14, y + 74, 14, GOLD, 800, "left", SANS, iw / 3 - 36); });
    });
    if (pid) L.push(function (c, k) {                         // PLAYER CARD
      c0 = c; win(c, wx, wy, ww, wh, "PLAYER CARD"); sel(c, ix, wy + 60, iw, who + g[me].tri, tl); var t = tEnd * k, s = stat(pid, t), last = k > 0.98; rr(c, ix + 6, wy + 122, 128, 118, 12); c.fillStyle = "#0a0a0a"; c.fill(); c.save(); c.clip(); if (D.who.photo) cover(c, D.who.photo, ix + 2, wy + 130, 136, 110, true); c.restore(); txt(c, D.who.name, ix + 156, wy + 166, 36, "#fff", 700, "left", SERIF, iw - 170); if (tl) contain(c, tl, ix + 156, wy + 186, 26, 26); txt(c, g[me].name || g[me].tri, ix + 192, wy + 206, 21, "#9a9a9a", 600);
      var r = function (v) { return Math.round((v || 0) * k); }, ftm = r(P.ftm), pts = last ? P.pts : s.pts + ftm;
      grid3(c, ix + 8, wy + 286, iw, [[pts, "POINTS"], [r(P.reb), "REBOUNDS"], [r(P.ast), "ASSISTS"], [s.fgm + "/" + s.fga, "FG"], [s.tpm + "/" + s.tpa, "3PT"], [ftm + "/" + r(P.fta), "FT"], [r(P.stl), "STEALS"], [r(P.blk), "BLOCKS"], [r(P.tov), "TURNOVERS"]], D.color, 88);
      lab(c, "POINTS THROUGH THE GAME", ix + 8, wy + 578, 15); var run = 0, list = sh.filter(function (q) { return q[5]; }).map(function (q) { run += q[6]; return [q[0], run]; }); stepPts(list, ix + 8, wy + 600, iw - 16, 150, tEnd, run, D.color, true, t);
    });
    L.push(function (c, k) {                                  // TEAM COMPARISON
      win(c, wx, wy, ww, wh, "TEAM COMPARISON"); var t = tEnd * k, S = { home: {}, away: {} }; ["home", "away"].forEach(function (sd) { var o = { m: 0, a: 0, t3: 0, a3: 0, p: 0 }; (g.shots || []).forEach(function (s) { if (sideOf[String(s[1])] !== sd || s[0] > t) return; o.a++; if (s[6] === 3) o.a3++; if (s[5]) { o.m++; if (s[6] === 3) o.t3++; if (Math.abs(s[3]) < 80 && s[4] < 190) o.p += 2; } }); var tot = function (key) { return Math.round(k * (g.players || []).reduce(function (z, p) { return z + (p.team === sd ? p[key] || 0 : 0); }, 0)); }; S[sd] = { fg: o.a ? 100 * o.m / o.a : 0, tp: o.a3 ? 100 * o.t3 / o.a3 : 0, reb: tot("reb"), ast: tot("ast"), paint: o.p, stl: tot("stl"), blk: tot("blk"), tov: tot("tov") }; });
      ["away", "home"].forEach(function (sd, i) { if (D.pics.logo[sd]) contain(c, D.pics.logo[sd], wx + ww / 2 + (i ? 100 : -170), wy + 70, 70, 70); });
      [["FG%", "fg", 1], ["3PT%", "tp", 1], ["REBOUNDS", "reb"], ["ASSISTS", "ast"], ["PAINT POINTS", "paint"], ["STEALS", "stl"], ["BLOCKS", "blk"], ["TURNOVERS", "tov"]].forEach(function (q, i) { var y = wy + 200 + i * 72, a = S.away[q[1]], h = S.home[q[1]], mx = Math.max(a, h, 1), f = function (v) { return Math.round(v) + (q[2] ? "%" : ""); }; txt(c, q[0], wx + ww / 2, y + 6, 15, "#9a968c", 800, "center"); txt(c, f(a), ix + 48, y + 8, 23, COL.away, 800, "right"); txt(c, f(h), wx + ww - 76, y + 8, 23, COL.home, 800); c.fillStyle = COL.away; rr(c, wx + 220 - 118 * a / mx, y - 7, 118 * a / mx, 13, 6); c.fill(); c.fillStyle = COL.home; rr(c, wx + ww - 220, y - 7, 118 * h / mx, 13, 6); c.fill(); });
    });
    L.push(function (c, k) {                                  // LINEUP NETWORK (the Kyrie reel's: five as a star, then the best four, trio, duo)
      var sea = D.sea || {}, by = sea.byId || {}, L5 = (sea.l5 || [])[0], L4 = (sea.l4 || [])[0], L3 = (sea.l3 || [])[0], me2 = String(D.who.nba || ""), L2 = (sea.l2 || []).filter(function (x) { return !me2 || x.ids.indexOf(me2) >= 0; }).sort(function (a, b) { return b.net - a.net; })[0];
      var five = L5 ? L5.ids.map(function (id, i) { return by[id] || { id: id, name: L5.names[i], last: String(L5.names[i]).split(" ").slice(-1)[0] }; }) : (g.players || []).filter(function (p) { return p.team === me; }).slice(0, 5).map(function (p) { return { id: p.id, name: p.name, last: String(p.name).split(" ").slice(-1)[0] }; });
      win(c, wx, wy, ww, wh, "LINEUP NETWORK"); sel(c, ix, wy + 60, iw, g[me].name || g[me].tri, tl); sel(c, ix, wy + 112, iw, L5 ? "Season Net Ratings" : "Live Game Net Ratings");
      var cx = wx + ww / 2, cy = wy + 330, R = 128, P = five.map(function (q, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; }), e = out3(k / 0.35);
      c.save(); c.shadowColor = D.color; c.shadowBlur = 18; c.strokeStyle = rgba(D.color, 0.95); c.lineWidth = 4.5; c.lineCap = "round";
      for (var a = 0; a < 5; a++) for (var b = a + 1; b < 5; b++) { c.beginPath(); c.moveTo(P[a][0], P[a][1]); c.lineTo(mix(P[a][0], P[b][0], e), mix(P[a][1], P[b][1], e)); c.stroke(); }
      P.forEach(function (q) { c.fillStyle = D.color; c.beginPath(); c.arc(q[0], q[1], 13, 0, 7); c.fill(); }); c.restore();
      five.forEach(function (q, i) { var x = P[i][0], y = P[i][1], dx = x - cx; txt(c, q.last || q.name, x + (Math.abs(dx) > 30 ? (dx > 0 ? 6 : -6) : 0), y + (i === 0 ? -24 : i === 2 || i === 3 ? 36 : -20), 19, "#fff", 700, Math.abs(dx) < 30 ? "center" : dx > 0 ? "left" : "right"); });
      var face = function (q, x, y, r) { c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = "#1c1c1e"; c.fill(); c.clip(); if (q && q.img) cover(c, q.img, x - r * 1.35, y - r * 1.05, r * 2.7, r * 2.1, true); else txt(c, String(q && (q.last || q.name) || "").slice(0, 2).toUpperCase(), x, y + r * 0.3, r * 0.8, "#cfcbc2", 700, "center"); c.restore(); c.strokeStyle = rgba(D.color, 0.95); c.lineWidth = 2.5; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); };
      var rows = [["ALL FIVE", five, L5], ["BEST FOUR", L4 ? L4.ids.map(function (id) { return by[id]; }) : [], L4], ["BEST TRIO", L3 ? L3.ids.map(function (id) { return by[id]; }) : [], L3], ["BEST DUO", L2 ? L2.ids.map(function (id) { return by[id] || { name: L2.names[L2.ids.indexOf(id)] }; }) : [], L2]];
      rows.forEach(function (r, i) { var y = wy + 548 + i * 62, big = i === 0, a2 = cl((k - 0.25 - i * 0.08) / 0.2); if (a2 <= 0) return; c.save(); c.globalAlpha = a2; lab(c, r[0], ix + 6, y + 6, big ? 17 : 15, big ? D.bright || D.color : "#8d897f", 1.4); var n = r[1].length, rad = big ? 25 : 17, x0 = wx + ww / 2 + 30 - (n - 1) * (rad * 2 + 6) / 2;
        r[1].forEach(function (q, z) { face(q, x0 + z * (rad * 2 + 6), y, rad); }); if (r[2]) { txt(c, (r[2].net > 0 ? "+" : "") + (+r[2].net).toFixed(1), wx + ww - 30, y + (big ? 2 : -2), big ? 30 : 22, D.bright || D.color, 800, "right"); txt(c, Math.round(r[2].min) + " min", wx + ww - 30, y + 22, 15, "#8d897f", 600, "right"); } c.restore(); });
    });
    L.push(function (c, k) {                                  // WIN PROBABILITY
      win(c, wx, wy, ww, wh, (g.wp || []).length ? "WIN PROBABILITY" : "WIN PROBABILITY (ESTIMATE)"); var t = tEnd * k, w = (g.wp || []).filter(function (q) { return q[0] <= t; }), v = w.length ? w[w.length - 1][1] : 0.5; if (v > 1) v /= 100; if (!(g.wp || []).length) { var z = at(t), dd = z.home - z.away, left = Math.max(30, tEnd - t); v = 1 / (1 + Math.exp(-dd / Math.sqrt(left) * 3.1)); }
      txt(c, g.away.tri + " " + Math.round(100 - 100 * v) + "%", ix, wy + 104, 27, COL.away, 800); txt(c, Math.round(100 * v) + "% " + g.home.tri, wx + ww - 28, wy + 104, 27, COL.home, 800, "right"); var bx = ix + 140, bw = iw - 280; c.fillStyle = COL.away; rr(c, bx, wy + 88, bw, 13, 6); c.fill(); c.fillStyle = COL.home; rr(c, bx + bw * (1 - v), wy + 88, bw * v, 13, 6); c.fill();
      var gy = wy + 150, gh = 210; c.strokeStyle = "rgba(255,255,255,.25)"; c.lineWidth = 1.5; [0, 0.5, 1].forEach(function (f) { c.beginPath(); c.moveTo(ix, gy + gh * f); c.lineTo(ix + iw, gy + gh * f); c.stroke(); }); var pv = null; for (var i = 0; i <= 120; i++) { var tt = tEnd * i / 120; if (tt > t) break; var e = at(tt), q = 0.5; if ((g.wp || []).length) { (g.wp || []).forEach(function (r) { if (r[0] <= tt) q = r[1] > 1 ? r[1] / 100 : r[1]; }); } else q = 1 / (1 + Math.exp(-(e.home - e.away) / Math.sqrt(Math.max(30, tEnd - tt)) * 3.1)); var X = ix + iw * i / 120, Y = gy + gh * (1 - q); if (pv) { c.strokeStyle = q >= 0.5 ? COL.home : COL.away; c.lineWidth = 3.4; c.beginPath(); c.moveTo(pv[0], pv[1]); c.lineTo(X, Y); c.stroke(); } pv = [X, Y]; } if (pv) { c.fillStyle = "#fff"; c.beginPath(); c.arc(pv[0], pv[1], 6, 0, 7); c.fill(); }
      var s2 = at(t), s5 = at(Math.max(0, t - 300)), run = { home: 0, away: 0 }; (g.flow || []).forEach(function (f) { if (f[0] <= t) { run.home = Math.max(run.home, f[1] - f[2]); run.away = Math.max(run.away, f[2] - f[1]); } });
      [["SCORE", s2.away, s2.home], ["BIGGEST LEAD", run.away, run.home], ["LAST FIVE MINUTES", s2.away - s5.away, s2.home - s5.home]].forEach(function (q, i) { var y = wy + 430 + i * 62; txt(c, String(q[1]), ix + 6, y, 27, COL.away, 800); txt(c, q[0], wx + ww / 2, y, 16, "#9a968c", 800, "center"); txt(c, String(q[2]), wx + ww - 34, y, 27, COL.home, 800, "right"); });
      txt(c, k > 0.98 ? "Final" : clk(t), wx + ww / 2, wy + 690, 40, GOLD, 800, "center");
    });
    L.push(function (c, k) {                                  // ASSIST WEB
      win(c, wx, wy, ww, wh, "ASSIST WEB"); sel(c, ix, wy + 60, iw, g[me].name || g[me].tri, tl); var by = {}, n = {}; (g.assists || []).slice(0, Math.ceil((g.assists || []).length * k)).forEach(function (a) { if (sideOf[String(a[0])] !== me) return; var key = a[0] + ">" + a[1]; by[key] = (by[key] || 0) + 1; }); var ids = (g.players || []).filter(function (p) { return p.team === me; }).sort(function (a, b) { return (+b.min || 0) - (+a.min || 0); }).slice(0, 8), pos = {}, cx = wx + ww / 2, cy = wy + 420, R = 215; ids.forEach(function (p, i) { var a = -Math.PI / 2 + i / ids.length * 6.2832; pos[p.id] = [cx + R * Math.cos(a) * 1.02, cy + R * Math.sin(a), p]; n[p.id] = 0; });
      Object.keys(by).forEach(function (key) { var q = key.split(">"), a = pos[q[0]], b = pos[q[1]]; if (!a || !b) return; n[q[0]] += by[key]; c.strokeStyle = rgba(D.color, 0.4 + 0.12 * Math.min(5, by[key])); c.lineWidth = 2 + by[key] * 3.2; c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo((a[0] + b[0]) / 2 + (cy - (a[1] + b[1]) / 2) * 0.22, (a[1] + b[1]) / 2 - (cx - (a[0] + b[0]) / 2) * 0.22, b[0], b[1]); c.stroke(); });
      ids.forEach(function (p) { var q = pos[p.id]; c.fillStyle = "#0a0a0a"; c.strokeStyle = D.color; c.lineWidth = 3.5; c.beginPath(); c.arc(q[0], q[1], 13 + n[p.id] * 1.1, 0, 7); c.fill(); c.stroke(); txt(c, String(p.short || p.name).split(" ").slice(-1)[0], q[0], q[1] + (q[1] < cy ? -26 : 40), 19, "#eee", 700, "center"); });
      txt(c, "Thicker line = more assists", cx, wy + wh - 28, 17, "#8d897f", 600, "center");
    });
    if (pid) L.push(function (c, k) {                         // HOT HAND
      win(c, wx, wy, ww, wh, "HOT HAND"); sel(c, ix, wy + 60, iw, who + g[me].tri, tl); if (D.who.photo) { c.save(); rr(c, ix + 6, wy + 122, 110, 102, 12); c.clip(); cover(c, D.who.photo, ix + 2, wy + 130, 118, 94, true); c.restore(); } var S = sh.slice(0, Math.ceil(sh.length * k)), st = 0, best = 0, run = 0; S.forEach(function (s) { run = s[5] ? run + 1 : 0; best = Math.max(best, run); }); st = run; txt(c, D.who.name, ix + 138, wy + 164, 34, "#fff", 700, "left", SERIF, iw - 150); txt(c, st ? st + " make" + (st > 1 ? "s" : "") + " in a row" : "Best run: " + best, ix + 138, wy + 204, 22, "#9a9a9a", 600);
      lab(c, "EVERY SHOT, IN ORDER", ix + 8, wy + 286, 16); S.forEach(function (s, i) { var x = ix + 28 + (i % 11) * 48, y = wy + 330 + Math.floor(i / 11) * 52; c.beginPath(); c.arc(x, y, 17, 0, 7); if (s[5]) { c.fillStyle = D.color; c.fill(); if (s[6] === 3) { c.strokeStyle = "#fff"; c.lineWidth = 4; c.stroke(); } } else { c.strokeStyle = "#6b675f"; c.lineWidth = 2.5; c.stroke(); } });
      [1, 2, 3, 4].forEach(function (q, i) { var qs = S.filter(function (s) { return Math.min(4, s[7] || 1) === q; }), m = qs.filter(function (s) { return s[5]; }).length, x = ix + i * (iw / 4); rr(c, x + 4, wy + 528, iw / 4 - 10, 96, 12); c.fillStyle = "#171717"; c.fill(); txt(c, "Q" + q, x + 18, wy + 556, 16, "#8d897f", 800); txt(c, m + "/" + qs.length, x + 18, wy + 594, 29, "#fff", 800); c.fillStyle = "#2a2a2a"; c.fillRect(x + 18, wy + 606, iw / 4 - 38, 6); c.fillStyle = D.color; c.fillRect(x + 18, wy + 606, (iw / 4 - 38) * (qs.length ? m / qs.length : 0), 6); });
      var mk = S.filter(function (s) { return s[5]; }).length; grid3(c, ix + 8, wy + 676, iw, [[mk + "/" + S.length, "FG"], [S.length ? Math.round(100 * mk / S.length) + "%" : "\u2013", "FG%"], [best, "BEST RUN"]], D.color);
    });
    L.push(function (c, k) {                                  // BOX SCORE
      win(c, wx, wy, ww, wh, "BOX SCORE"); sel(c, ix, wy + 60, iw, g[me].name || g[me].tri, tl); var cols = [["MIN", "min"], ["PTS", "pts"], ["REB", "reb"], ["AST", "ast"], ["FG", null], ["+/-", "pm"]], X = [250, 306, 362, 418, 484, 544]; cols.forEach(function (q, i) { txt(c, q[0], ix + X[i], wy + 138, 15, "#8d897f", 800, "right"); }); (g.players || []).filter(function (p) { return p.team === me && +p.min > 0; }).slice(0, 11).forEach(function (p, i) { var y = wy + 178 + i * 52, him = pid && String(p.id) === pid; if (him) { c.fillStyle = rgba(D.color, 0.2); rr(c, ix - 8, y - 31, iw + 16, 46, 8); c.fill(); } txt(c, p.short || p.name, ix + 4, y, 19, him ? "#fff" : "#cfcbc2", him ? 800 : 600, "left", SANS, 190); cols.forEach(function (q, j) { var v = q[1] ? Math.round((+p[q[1]] || 0) * k) : Math.round((p.fgm || 0) * k) + "-" + Math.round((p.fga || 0) * k); if (q[1] === "pm" && v > 0) v = "+" + v; txt(c, String(v), ix + X[j], y, 19, q[1] === "pts" ? D.color : "#e6e6e6", q[1] === "pts" ? 800 : 600, "right"); }); });
    });
    L.push(L[L.length - 1]);                                  // (the box score stays up twice as long, as in the Kyrie reel)
    return L;
  }

  // ------------------------------------------------------------------ the reel
  // the site's gold banner, with the current logo
  function banner(c, coin) {
    c.save(); c.strokeStyle = gold(c, 274, 456); c.lineWidth = 6; c.fillStyle = "#0b0a07"; c.fillRect(24, 276, W - 48, 176); c.strokeRect(24, 276, W - 48, 176); c.strokeStyle = "rgba(212,175,55,.4)"; c.lineWidth = 1.6;
    for (var i = 0; i < 2; i++) { var x = i ? W - 36 : 36, s = i ? -1 : 1; c.beginPath(); c.moveTo(x, 330); c.lineTo(x + s * 62, 330); c.lineTo(x + s * 62, 398); c.lineTo(x, 398); c.stroke(); c.beginPath(); c.arc(x + s * 62, 364, 24, i ? Math.PI / 2 : -Math.PI / 2, i ? Math.PI * 1.5 : Math.PI / 2); c.stroke(); c.beginPath(); c.arc(x, 364, 128, i ? Math.PI * 0.75 : -0.75, i ? Math.PI * 1.25 : 0.75); c.stroke(); }
    c.shadowColor = "rgba(255,255,255,.5)"; c.shadowBlur = 12; txt(c, "BRADLEY", 142, 375, 33, "#fff", 700, "center", SERIF); txt(c, "ANALYTICS", W - 138, 375, 33, "#fff", 700, "center", SERIF); c.shadowBlur = 0; if (coin) c.drawImage(coin, W / 2 - 112, 252, 224, 224); c.restore();
  }
  function plan(D) {
    var S = [], plays = [], sea = D.sea || {}, g = D.g, col = D.color, who = D.who, shots = sea.shots || [], B = D.plays, best = B[0], live = windows(D);
    var add = function (d, f, x) { S.push(Object.assign({ d: d, f: f }, x || {})); };
    // a highlight: his film if there is some, filling the frame, else the shot drawn
    var play = function (slot, d, lines, x) {
      if (D.chartsOnly) return;                            // (a video file with the charts only)
      add(d, function (c, u) {
        var k = D.clip && D.clip(slot, u, d);
        if (k) film(c, k, 0, 0, W, H); else flight(c, u, d, B[slot], D);
        if (lines) { var sh = c.createLinearGradient(0, 0, 0, 330); sh.addColorStop(0, "rgba(0,0,0,.62)"); sh.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = sh; c.fillRect(0, 0, W, 330); title(c, lines, 128, u); }
      }, Object.assign({ slot: slot }, x || {}));
    };
    function film(c, k, x, y, w, h) { if (k.hole) { c.clearRect(x, y, w, h); return; } c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillStyle = "#000"; c.fillRect(x, y, w, h); var s = Math.max(w / k.w, h / k.h), dw = k.w * s, dh = k.h * s, ox = -(k.cx == null ? 0.5 : k.cx) * dw + w / 2; ox = Math.min(0, Math.max(w - dw, ox)); c.drawImage(k.src, x + ox, y + (h - dh) / 2, dw, dh); c.restore(); }
    // (a highlight can be from another game of his season: its own score and date)
    var res = function (p) { return p.res || ""; }, when = function (p) { return p.date || D.date; }, won = function (p) { return p.won == null ? D.won : p.won; };

    var DOTS = null;
    // 1. the best play, whole; then the ball's flight becomes the chart
    play(0, 4.1);
    var CH = half(W / 2, 1056, 1.37), bs = best.shot, bp = CH.P(bs[3], bs[4]);
    // 2. LIVE SHOT CHARTS: the camera pulls back from his spot, every shot of the season falls in, his is pointed at
    add(3.5, function (c, u) {
      bg(c); var z = 1 + 1.9 * (1 - io(u / 0.95)), r = 0.42 * (1 - io(u / 0.95)); c.save(); c.translate(mix(W / 2, bp[0], cl(z - 1)), mix(H / 2, bp[1], cl(z - 1))); c.rotate(-r); c.scale(z, z); c.translate(-bp[0] * cl(z - 1) - W / 2 * (1 - cl(z - 1)), -bp[1] * cl(z - 1) - H / 2 * (1 - cl(z - 1)));
      courtLines(c, CH, 1, "#fff", 2.6); var n = shots.length, up = (u - 0.55) / 1.0 * n;
      // (the dots that have landed are kept in one picture)
      if (!DOTS || DOTS.up > up) { DOTS = document.createElement("canvas"); DOTS.width = W * 1.5; DOTS.height = H * 1.5; DOTS.up = -1; DOTS.on = new Uint8Array(n); DOTS.getContext("2d").scale(1.5, 1.5); } DOTS.up = up; var dx = DOTS.getContext("2d");
      shots.forEach(function (s, i) { if (DOTS.on[i]) return; var order = (i * 7919) % n; if (order > up) return; var q = CH.P(s.x, s.y), k = cl((up - order) / (n * 0.12)); if (k >= 1) { DOTS.on[i] = 1; dx.fillStyle = s.made ? col : "#8b8b8b"; dx.beginPath(); dx.arc(q[0], q[1], 4.7, 0, 7); dx.fill(); return; } c.globalAlpha = k; c.fillStyle = s.made ? col : "#8b8b8b"; c.beginPath(); c.arc(q[0], q[1] - (1 - k) * 60, 4.7, 0, 7); c.fill(); }); c.globalAlpha = 1; c.drawImage(DOTS, 0, 0, W, H); ring(c, bp[0], bp[1], 11, u + 0.2, col); c.restore();
      title(c, ["LIVE AND HISTORIC", "SHOT CHARTS"], 236, u - 0.7); header(c, D, 372, u - 0.85);
      card(c, bp[0] + (bp[0] < W / 2 ? 2 : -372), bp[1] + 34, 372, [[(bs[5] ? "Make" : "Miss") + " \u00b7 " + (bs[6] === 3 ? "3PT" : "2PT") + ", " + Math.round(ftOf(bs[3], bs[4])) + " ft", 26, GOLD, 800], Object.assign([res(best), 24, "#fff", 600], { win: won(best) }), [day(when(best)), 21, "#9a968c", 500], [clockTxt(best), 21, "#9a968c", 500]], u - 1.75, D, { hint: false });
    });
    // 3. the app: the home page, then down to the live windows
    add(1.95, function (c, u) {
      c.fillStyle = "#0a0906"; c.fillRect(0, 0, W, H); var y = -io((u - 1.15) / 0.8) * 900, tt = c.createLinearGradient(0, 100, 0, 700); tt.addColorStop(0, "#211a0a"); tt.addColorStop(1, "#080807"); c.fillStyle = tt; c.fillRect(0, 100, W, H); c.save(); c.translate(0, y);
      txt(c, "Bradley Analytics", 40, 160, 28, "#e6cf8f", 500, "left", SERIF); c.strokeStyle = GOLD; c.lineWidth = 3; [142, 151, 160].forEach(function (yy) { c.beginPath(); c.moveTo(652, yy); c.lineTo(686, yy); c.stroke(); });
      c.fillStyle = "#0d0c08"; c.fillRect(0, 196, W, 54); c.strokeStyle = "rgba(212,175,55,.35)"; c.lineWidth = 1.5; c.strokeRect(-4, 196, W + 8, 54); for (var i = 0; i < 4; i++) { var x = 30 + i * 262 - u * 60; txt(c, g.away.tri + " " + g.away.score, x, 230, 19, D.colors.away, 800); txt(c, "\u2013 " + g.home.score + " " + g.home.tri, x + 88, 230, 19, D.colors.home, 800); }
      banner(c, D.pics.coin);
      txt(c, "Bradley Analytics Software", W / 2, 590, 47, "#cfc9bd", 500, "center", SERIF); txt(c, "Engine", W / 2, 648, 47, GOLD, 500, "center", SERIF); ["The #1 NBA basketball intelligence database and", "analytics software engine built in Python and R,", "transforming data into professional visualizations."].forEach(function (l, i2) { txt(c, l, W / 2, 712 + i2 * 40, 25, "#a9a59b", 400, "center"); }); txt(c, "@bradleyanalytics | Instagram", W / 2, 876, 30, "#b99a45", 500, "center", SERIF);
      c.fillStyle = "#ff0033"; c.beginPath(); c.arc(28, 944, 8, 0, 7); c.fill(); lab(c, "LIVE GAMES", 46, 950, 17, "#ff8b7f"); rr(c, 506, 924, 192, 40, 20); c.strokeStyle = GOLD; c.lineWidth = 2; c.stroke(); lab(c, "FULL SCREEN", 536, 950, 15, "#f1e2b4", 1.4);
      win(c, 18, 1046, 300, 700, "SHOT CHART"); win(c, 340, 1046, 362, 700, "PLAYER CARD"); if (who.photo) cover(c, who.photo, 366, 1120, 100, 84, true); txt(c, who.name, 482, 1152, 25, "#fff", 700, "left", SERIF, 200); c.restore(); bar(c);
      var a = 1 - cl((u - 1.35) / 0.4); c.save(); c.globalAlpha = 0.2 * a; c.fillStyle = "#000"; c.fillRect(0, 100, W, H); c.globalAlpha = a; title(c, ["LIVE GAME", "ANALYTICS"], 690, u - 0.05, 72); c.restore();
    });
    var scoreboard = function (c) {
      var q = c.createLinearGradient(60, 110, 660, 448); q.addColorStop(0, rgba(blend(D.colors.away, "#000", 0.55), 1)); q.addColorStop(1, rgba(blend(D.colors.home, "#000", 0.55), 1)); c.fillStyle = q; c.fillRect(60, 110, 600, 338);
      [["away", 190], ["home", 530]].forEach(function (z) { if (D.pics.logo[z[0]]) contain(c, D.pics.logo[z[0]], z[1] - 80, 150, 160, 160); txt(c, String(g[z[0]].score), z[1], 400, 76, "#fff", 800, "center"); }); txt(c, g.final ? "FINAL" : "LIVE", W / 2, 290, 26, GOLD, 800, "center");
    };
    // ...every live window in turn, more of his highlights playing above them
    var each = 0.98;
    add(live.length * each + 0.1, function (c, u, d) {
      c.fillStyle = "#070707"; c.fillRect(0, 0, W, H); var i = Math.min(live.length - 1, Math.floor(u / each)), r = u - i * each, sl = i < live.length - 1 ? io((r - each + 0.17) / 0.17) : 0;
      var kk = D.clip && D.clip(1, u, d); c.save(); rr(c, 60, 110, 600, 338, 16); c.clip(); if (kk) film(c, kk, 60, 110, 600, 338); else if (D.chartsOnly) scoreboard(c); else { c.translate(60, 110 - 230); c.scale(600 / W, 600 / W); var seg = 3.05, m = Math.floor(u / seg); flight(c, u - m * seg, seg, B[[1, 3, 4][m % 3]], D, { bare: true }); } c.restore();
      c.save(); c.translate(-sl * 640, 0); live[i](c, cl((r + 0.05) / (each - 0.3))); c.restore(); if (sl > 0) { c.save(); c.translate((1 - sl) * 640, 0); live[i + 1](c, 0.02); c.restore(); } bar(c);
    }, { slot: 1, box: [60, 110, 600, 338] });
    // 4. a pass; a flash; his passing web
    play(2, 3.5, ["LIVE TRACKING", "PASSING WEBS"]);
    add(2.1, function (c, u) {
      bg(c); title(c, ["LIVE TRACKING", "PASSING WEBS"], 322, 9); header(c, D, 437, 9); var C = half(W / 2, 996, 1.48), ps = (sea.passes || []).slice(0, 5); c.save(); c.globalAlpha = 0.6; courtLines(c, C, 1, "#fff", 2.2); c.restore();
      var me = C.P(0, 222), spots = [[-178, 262], [178, 262], [186, 108], [-118, 46], [14, 40]], mx = ps.reduce(function (m, p) { return Math.max(m, p.n); }, 1), k = io((u - 0.05) / 0.6), hot = ps.indexOf(ps.slice().sort(function (a, b) { return b.n - a.n; })[0]);
      ps.forEach(function (p, i) { var q = C.P(spots[i][0], spots[i][1]); c.save(); c.lineCap = "round"; c.strokeStyle = rgba(blend(col, "#06101e", 0.42), 0.95); if (i === hot) { c.shadowColor = col; c.shadowBlur = 10; } c.lineWidth = 3 + 7 * p.n / mx; c.beginPath(); c.moveTo(me[0], me[1]); c.lineTo(mix(me[0], q[0], k), mix(me[1], q[1], k)); c.stroke(); c.restore(); });
      ps.forEach(function (p, i) { var q = C.P(spots[i][0], spots[i][1]), a = cl((u - 0.3 - i * 0.05) / 0.25); c.save(); c.globalAlpha = a; head(c, p, q[0], q[1], 88); txt(c, p.name, q[0], q[1] + 24, 18, "#fff", 800, "center"); txt(c, p.n + " passes received", q[0], q[1] + 43, 14, "#bbb", 600, "center"); if (p.fga) txt(c, p.fgm + "/" + p.fga + " \u2013 " + Math.round(100 * p.fgm / p.fga) + "% off them", q[0], q[1] + 60, 14, "#bbb", 600, "center"); c.restore(); });
      head(c, { img: sea.passer && sea.passer.img || who.photo, name: who.last }, me[0], me[1], 112); txt(c, sea.passer ? sea.passer.name : who.name, me[0], me[1] + 28, 21, "#fff", 800, "center");
      var h = ps[hot]; if (h) { var hq = C.P(spots[hot][0], spots[hot][1]); card(c, hq[0] < W / 2 ? hq[0] - 70 : hq[0] - 270, hq[1] + 84, 340, [[h.name, 24, GOLD, 800], [h.n + " passes from " + (sea.passer ? sea.passer.last : who.last), 21, "#fff", 600], [(h.ast || 0) + " assists \u00b7 " + (h.fga ? h.fgm + "/" + h.fga + " shooting off them" : "his favorite target"), 18, "#9a968c", 500]], u - 0.85, D); }
    }, { flash: 1 });
    // 5. a basket; the heat map, and the hexes slide in after it: the area it was scored from, pointed at on both
    play(3, 3.9, ["SHOT CHARTS FOR", "EVERY PLAYER"]);
    var s3 = B[3].shot, z3 = zone(s3[3], s3[4], s3[6]), HC = half(W / 2, 1050, 1.37), sp3 = HC.P(s3[3], s3[4]), zn = ZN.filter(function (q) { return q[1] === z3; })[0][0], heat = null, inZ = shots.filter(function (s) { return zone(s.x, s.y, s.v) === z3; }), zm = inZ.filter(function (s) { return s.made; }).length, lgZ = (sea.zones || {})[z3];
    var bars = function (mine, lg) { return { h: 58, draw: function (c, x, y, w) { [[who.last, mine, col], ["Lg avg", lg, "#bdb9af"]].forEach(function (q, i) { var yy = y + 18 + i * 25; txt(c, q[0], x, yy + 4, 16, "#cfcbc2", 600, "left", SANS, 74); c.fillStyle = "#2a2a28"; rr(c, x + 82, yy - 7, w - 82, 10, 5); c.fill(); if (q[1] != null) { c.fillStyle = q[2]; rr(c, x + 82, yy - 7, Math.max(6, (w - 82) * q[1]), 10, 5); c.fill(); } }); } }; };
    add(1.85, function (c, u) {
      bg(c); title(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 250, u + 0.4); header(c, D, 366, u + 0.4); if (!heat) heat = heatMap(shots, col); c.save(); c.globalAlpha = out3(u / 0.5); c.imageSmoothingEnabled = true; var a = HC.P(-250, 400), b = HC.P(250, 0); c.drawImage(heat, a[0], a[1], b[0] - a[0], b[1] - a[1]); c.restore(); courtLines(c, HC, 1, "#fff", 2.6);
      var h = cl((u - 0.55) / 0.3); if (h > 0) { c.save(); c.globalAlpha = h; blob(c, HC, z3); c.fillStyle = "rgba(255,255,255,.17)"; c.fill(); c.strokeStyle = "rgba(255,255,255,.65)"; c.lineWidth = 2; c.stroke(); c.restore(); ring(c, sp3[0], sp3[1], 12, u - 0.55); }
      card(c, sp3[0] - 130, Math.max(sp3[1] + 40, 800), 290, [[zn, 22, GOLD, 800], [zm + "/" + inZ.length + " \u00b7 " + Math.round(100 * zm / Math.max(1, inZ.length)) + "% FG", 20, "#fff", 600], bars(zm / Math.max(1, inZ.length), lgZ)], u - 0.7, D);
    });
    var hx = null; add(1.85, function (c, u) {
      bg(c); title(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 250, 9); header(c, D, 366, 9); courtLines(c, HC, 1, "#fff", 2.6); if (!hx) hx = hexes(shots, s3); hx.list.forEach(function (q, i) { var k = back((u - 0.08 - (i % 23) * 0.012) / 0.3); if (k <= 0) return; var p = HC.P(q.x, q.y); hex(c, p[0], p[1], (4 + 9.5 * Math.sqrt(q.n / hx.mx)) * k); c.fillStyle = rgba(blend("#4a4a4a", col, cl(q.m / q.n * 1.6 - 0.15)), 1); c.fill(); });
      var LP = { lc: [-196, 78], rc: [196, 78], lw: [-172, 292], tk: [0, 345], rw: [172, 292], lm: [-142, 160], rm: [142, 160], pt: [0, 112] }; ZN.forEach(function (q) { var L = shots.filter(function (s) { return zone(s.x, s.y, s.v) === q[1]; }), m = L.filter(function (s) { return s.made; }).length; if (!L.length) return; var p = HC.P(LP[q[1]][0], LP[q[1]][1]), lg = (sea.zones || {})[q[1]]; c.save(); c.shadowColor = "#000"; c.shadowBlur = 8; c.globalAlpha = cl((u - 0.25) / 0.3); txt(c, m + "/" + L.length, p[0], p[1], 19, "#fff", 800, "center"); txt(c, (100 * m / L.length).toFixed(1) + "%" + (lg ? " / " + (100 * lg).toFixed(1) + "%" : ""), p[0], p[1] + 22, 18, "#fff", 800, "center"); c.restore(); });
      var hh = hx.hot; if (hh) { var p2 = HC.P(hh.x, hh.y); ring(c, p2[0], p2[1], 14, u - 0.6); card(c, p2[0] - 130, Math.max(p2[1] + 36, 850), 290, [[hh.m + "/" + hh.n + " \u00b7 " + Math.round(100 * hh.m / hh.n) + "%", 22, GOLD, 800], bars(hh.m / hh.n, lgZ)], u - 0.72, D); }
    }, { slide: 1 });
    // 6. another; the season's trend and its calendar, this game pointed at on both
    play(4, 3.8, ["TRACK ALL OF", "THE BEST GAMES"]);
    var log = sea.log && sea.log.length ? sea.log : [{ date: D.date, pts: who.pts || 0 }], gi = log.length - 1; log.forEach(function (x, i) { if (Math.abs(x.date - when(B[4])) < Math.abs(log[gi].date - when(B[4]))) gi = i; }); var gm = log[gi], mxP = Math.ceil(log.reduce(function (m, x) { return Math.max(m, x.pts); }, 10) / 5) * 5, mnP = Math.max(0, Math.floor(log.reduce(function (m, x) { return Math.min(m, x.pts); }, 99) / 5) * 5 - 5);
    var gameCard = function (long) { return [[gm.pts + " PTS", 25, GOLD, 800]].concat(long && gm.reb != null ? [[gm.pts + " PTS / " + gm.reb + " REB / " + gm.ast + " AST", 19, "#fff", 600]] : []).concat([Object.assign([res(B[4]), 20, "#fff", 600], { win: won(B[4]) }), [day(when(B[4])), 18, "#9a968c", 500]]); };
    add(1.9, function (c, u) {
      bg(c); title(c, ["TRACK ALL OF", "THE BEST GAMES"], 240, u + 0.4); header(c, D, 356, u + 0.4); var x0 = 74, x1 = W - 26, y0 = 1050, y1 = 520, PX = function (i) { return log.length < 2 ? (x0 + x1) / 2 : mix(x0, x1, i / (log.length - 1)); }, PY = function (v) { return mix(y0, y1, (v - mnP) / (mxP - mnP)); }, k = io((u - 0.05) / 0.85) * (log.length - 1);
      for (var v = mnP; v <= mxP; v += Math.max(5, Math.round((mxP - mnP) / 40) * 5)) txt(c, String(v), x0 - 18, PY(v) + 6, 16, "#d8d4ca", 600, "right"); var lm = -1; log.forEach(function (q, i) { if (q.date.getMonth() !== lm) { lm = q.date.getMonth(); if (PX(i) < x1 - 20) txt(c, MON[lm], PX(i), y0 + 36, 16, "#d8d4ca", 600, "center"); } }); c.save(); c.translate(22, (y0 + y1) / 2); c.rotate(-Math.PI / 2); txt(c, who.name + " \u2013 PTS (Points), " + who.season, 0, 0, 16, "#e8e4da", 700, "center"); c.restore();
      var ln = function (f, color, lw) { c.beginPath(); for (var i = 0; i <= Math.floor(k); i++) { var X = PX(i), Y = PY(f(i)); if (i) c.lineTo(X, Y); else c.moveTo(X, Y); } var fr = k - Math.floor(k), i0 = Math.floor(k); if (fr > 0 && log[i0 + 1]) c.lineTo(mix(PX(i0), PX(i0 + 1), fr), mix(PY(f(i0)), PY(f(i0 + 1)), fr)); c.strokeStyle = color; c.lineWidth = lw; c.lineJoin = "round"; c.stroke(); };
      ln(function (i) { return log[i].pts; }, col, 3); log.forEach(function (q, i) { if (i <= k) { c.fillStyle = col; c.beginPath(); c.arc(PX(i), PY(q.pts), 3.6, 0, 7); c.fill(); } }); if (log.length > 4) ln(function (i) { var a = log.slice(Math.max(0, i - 4), i + 1); return a.reduce(function (s, q) { return s + q.pts; }, 0) / a.length; }, "#fff", 2.6);
      if (log.length > 4) { rr(c, x0, 478, 150, 26, 4); c.strokeStyle = "#444"; c.lineWidth = 1.5; c.stroke(); c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0 + 8, 491); c.lineTo(x0 + 34, 491); c.stroke(); txt(c, "5-game rolling avg", x0 + 40, 496, 12, "#ddd", 600); }
      var qx = PX(gi), qy = PY(gm.pts); ring(c, qx, qy, 11, u - 0.95, col); card(c, qx - 240, qy + 22, 262, gameCard(false), u - 1.05, D);
    });
    add(1.8, function (c, u) {
      bg(c); title(c, ["TRACK ALL OF", "THE BEST GAMES"], 200, 9); header(c, D, 312, 9); var t0 = new Date(log[0].date); t0.setHours(12, 0, 0, 0); t0.setDate(t0.getDate() - (t0.getDay() + 6) % 7); var last = log[log.length - 1].date, wk = Math.max(6, Math.floor((last - t0) / 6048e5) + 1), x0 = 74, x1 = W - 76, y0 = 446, rh = 96, cw = (x1 - x0) / wk, hot = null; ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach(function (d, i) { txt(c, d, x0 - 12, y0 + i * rh + rh / 2 + 6, 16, "#d8d4ca", 600, "right"); });
      var lm = -1; for (var w = 0; w < wk; w++) { var dd = new Date(t0.getTime() + w * 6048e5); if (dd.getMonth() !== lm) { lm = dd.getMonth(); txt(c, MON[lm], x0 + w * cw + cw / 2, y0 + 7 * rh + 26, 16, "#d8d4ca", 600, "center"); } }
      log.forEach(function (q, i) { var wi = Math.floor((q.date - t0) / 6048e5 + 0.02), di = (q.date.getDay() + 6) % 7, k = cl((u - 0.05 - wi / wk * 0.45) / 0.2); c.globalAlpha = k; c.fillStyle = rgba(blend("#15181d", col, cl((q.pts - mnP) / (mxP - mnP)) * 0.95 + 0.05), 1); c.fillRect(x0 + wi * cw, y0 + di * rh, cw + 0.6, rh); if (i === gi) hot = [x0 + wi * cw, y0 + di * rh]; }); c.globalAlpha = 1;
      for (var s = 0; s <= 60; s++) { c.fillStyle = rgba(blend("#15181d", col, 1 - s / 60), 1); c.fillRect(W - 58, 660 + s * 4, 12, 5); } txt(c, String(mxP), W - 38, 668, 14, "#d8d4ca", 600); txt(c, String(mnP), W - 38, 904, 14, "#d8d4ca", 600);
      if (hot && u > 0.6) { c.save(); c.shadowColor = "#fff"; c.shadowBlur = 16; c.fillStyle = rgba(blend(col, "#ffffff", 0.45), 1); c.fillRect(hot[0], hot[1], cw, rh); c.restore(); card(c, hot[0] - 210, hot[1] - 150 < y0 ? hot[1] + rh + 6 : hot[1] - 150, 282, gameCard(true), u - 0.72, D); }
    }, { slide: 1 });
    // 7. the clutch play; a flash; the clutch clock and the radar
    play(5, 2.7, ["INCLUDING", "CLUTCH MOMENTS"]);
    var Q = sea.quarters || {}, qk = Math.min(4, B[5].per || 4);
    add(1.75, function (c, u) {
      bg(c); title(c, ["INCLUDING", "CLUTCH MOMENTS"], 172, 9); header(c, D, 284, 9); var cx = W / 2, cy = 830, R = 325, hand = -Math.PI / 2 + 6.2832 * io((u - 0.05) / 0.75) * 1; txt(c, who.name, cx, 444, 27, "#fff", 700, "center", "'DejaVu Serif', Georgia, serif"); var mx = 1; [1, 2, 3, 4].forEach(function (q) { if (Q[q]) mx = Math.max(mx, Q[q].pts); });
      [1, 2, 3, 4].forEach(function (q) { var a0 = -Math.PI / 2 + (q - 1) * Math.PI / 2, v = Q[q] || { pts: 0, fgp: 0, pm: 0 }, on = hand >= a0 + 0.2, sel2 = q === qk && u > 0.85, mid = a0 + Math.PI / 4; c.save(); c.globalAlpha = on ? 1 : 0.25; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, a0, a0 + Math.PI / 2); c.closePath(); c.fillStyle = sel2 ? "#7d7d7d" : rgba(blend("#0b0d10", col, 0.12 + 0.75 * Math.pow(v.pts / mx, 3)), 1); c.fill(); if (sel2) { c.strokeStyle = "#fff"; c.lineWidth = 3; c.shadowColor = "#fff"; c.shadowBlur = 14; c.stroke(); } c.restore(); var tx = cx + Math.cos(mid) * R * 0.56, ty = cy + Math.sin(mid) * R * 0.5, dim = sel2 || v.pts === mx ? "#fff" : "#b9b5ab", sf = "'DejaVu Serif', Georgia, serif"; txt(c, v.pts.toFixed(1) + " pts", tx, ty - 26, 24, dim, 700, "center", sf); txt(c, (100 * v.fgp).toFixed(1) + "% FG", tx, ty + 6, 20, dim, 400, "center", sf); txt(c, (v.pm > 0 ? "+" : "") + v.pm.toFixed(1) + " +/-", tx, ty + 36, 20, dim, 400, "center", sf); txt(c, "Q" + q, cx + (q === 1 || q === 2 ? 1 : -1) * 268, cy + (q === 1 || q === 4 ? -1 : 1) * 268, 27, "#fff", 700, "center", sf); });
      c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = 5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(hand) * (R - 14), cy + Math.sin(hand) * (R - 14)); c.stroke(); c.fillStyle = "#fff"; c.beginPath(); c.arc(cx, cy, 9, 0, 7); c.fill();
      var q0 = Q[qk]; if (q0) card(c, qk === 4 || qk === 3 ? cx + 12 : cx - 350, 548, 340, [["Q" + qk, 23, GOLD, 800], [q0.pts.toFixed(1) + " PTS \u00b7 " + Math.round(100 * q0.fgp) + "% FG \u00b7 " + (q0.pm > 0 ? "+" : "") + q0.pm.toFixed(1) + " +/-", 20, "#fff", 600], { h: 128, draw: function (c, x, y, w) { var G = q0.games || []; txt(c, "Q" + qk + " points, game by game", x, y + 22, 17, "#cfcbc2", 600); if (G.length < 2) return; var m = Math.max.apply(null, G) || 1; c.beginPath(); G.forEach(function (v, i) { var X = x + w * i / (G.length - 1), Y = y + 104 - 66 * v / m; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.strokeStyle = col; c.lineWidth = 2.6; c.stroke(); c.lineTo(x + w, y + 106); c.lineTo(x, y + 106); c.fillStyle = rgba(col, 0.22); c.fill(); c.setLineDash([5, 4]); c.strokeStyle = "#ddd"; c.lineWidth = 1.4; var av = y + 104 - 66 * (G.reduce(function (s, v) { return s + v; }, 0) / G.length) / m; c.beginPath(); c.moveTo(x, av); c.lineTo(x + w, av); c.stroke(); c.setLineDash([]); } }], u - 0.95, D);
    }, { flash: 1 });
    var rad = sea.radar || [], AX = [["Playmaking", -72], ["Scoring", 0], ["Efficiency", 72], ["Defense", 144], ["Rebounding", 216]];
    if (rad.length) add(1.7, function (c, u) {
      bg(c); title(c, ["INCLUDING", "CLUTCH MOMENTS"], 216, 9); header(c, D, 328, 9); var cx = W / 2 - 22, cy = 806, R = 312; c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1.8; [0.2, 0.4, 0.6, 0.8, 1].forEach(function (f) { c.beginPath(); c.arc(cx, cy, R * f, 0, 7); c.stroke(); }); var V = AX.map(function (a) { var r = rad.filter(function (x) { return x[0].toLowerCase() === a[0].toLowerCase(); })[0]; return r ? r[1] : 0.5; });
      c.beginPath(); AX.forEach(function (a, i) { var an = a[1] * Math.PI / 180, k = back((u - 0.05 - i * 0.05) / 0.5), v = R * Math.max(0.05, V[i]) * k, X = cx + Math.cos(an) * v, Y = cy + Math.sin(an) * v; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.closePath(); c.fillStyle = rgba(col, 0.34); c.fill(); c.strokeStyle = col; c.lineWidth = 3.5; c.stroke();
      AX.forEach(function (a, i) { var an = a[1] * Math.PI / 180; c.strokeStyle = "rgba(255,255,255,.3)"; c.lineWidth = 1.6; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(an) * R, cy + Math.sin(an) * R); c.stroke(); txt(c, a[0], Math.max(66, Math.min(W - 48, cx + Math.cos(an) * (R + 30))), cy + Math.sin(an) * (R + 28) + 6, 19, "#fff", 700, "center"); }); if (u > 0.6) { c.save(); c.globalAlpha = cl((u - 0.6) / 0.2); c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, -0.62, 0.62); c.closePath(); c.fillStyle = rgba(blend(col, "#ffffff", 0.25), 0.5); c.fill(); c.restore(); }
      var dots = sea.dots || [], sc = sea.scoring || {}; card(c, W - 316, cy + 20, 300, [["Scoring \u00b7 " + (sc.v != null ? sc.v.toFixed(1) + " PTS" : ""), 20, GOLD, 800], [Math.round(100 * V[1]) + "th percentile", 18, GOLD, 700], ["Every player, one dot each", 17, "#fff", 500], { h: 74, draw: function (c, x, y, w) { var m = Math.max.apply(null, dots.concat([10])); dots.forEach(function (v, i) { c.fillStyle = "rgba(200,196,186,.5)"; c.beginPath(); c.arc(x + w * v / m, y + 34 + ((i * 37) % 26 - 13), 2.4, 0, 7); c.fill(); }); if (sc.v != null) { c.fillStyle = col; c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.arc(x + w * sc.v / m, y + 34, 7, 0, 7); c.fill(); c.stroke(); } txt(c, "0", x, y + 68, 13, "#9a968c", 600); txt(c, m.toFixed(1), x + w, y + 68, 13, "#9a968c", 600, "right"); } }], u - 0.75, D);
      var bb = sea.bbref, bk = bb ? out3((u - 0.35) / 0.4) : 0; if (bk > 0) {
        c.save(); c.globalAlpha = bk; c.translate(0, (1 - bk) * 20); var N = [["PER", bb[0], 1], ["WIN SHARES", bb[1], 1], ["BPM", bb[3], 1], ["VORP", bb[4], 1]].filter(function (q) { return q[1] != null; }), bw = (W - 80) / N.length;
        N.forEach(function (q, i) { var x = 40 + i * bw; rr(c, x + 6, 1152, bw - 12, 86, 14); c.fillStyle = "rgba(12,11,8,.9)"; c.fill(); c.strokeStyle = "rgba(212,175,55,.7)"; c.lineWidth = 2; c.stroke(); txt(c, (q[0] === "BPM" && q[1] > 0 ? "+" : "") + q[1].toFixed(q[2]), x + bw / 2, 1196, 32, "#fff", 800, "center"); txt(c, q[0], x + bw / 2, 1224, 15, GOLD, 700, "center"); });
        txt(c, "Stats: Basketball-Reference.com", W / 2, 1262, 17, "#a9a59b", 600, "center"); c.restore();
      }
    }, { slide: 1 });
    // 8. search by shots: the area drawn by hand, in the app; then what's in it; then the play itself
    var s6 = B[6].shot, rx = 74, ry = 34, SC = half(W / 2 + 0, 1192, 1.0), pathAt = function (C, k, z) { var o = []; for (var i = 0; i <= 60 * k; i++) { var a = -1.7 + i / 60 * 6.2832, w = 1 + 0.12 * Math.sin(a * 2 + 1) + 0.08 * Math.cos(a * 3); o.push(C.P(s6[3] + Math.cos(a) * rx * w, s6[4] + Math.sin(a) * ry * w * 1.25)); } return o; }, inside = function (s) { var a = Math.atan2((s.y - s6[4]) / 1.25 / ry, (s.x - s6[3]) / rx), w = 1 + 0.12 * Math.sin(a * 2 + 1) + 0.08 * Math.cos(a * 3); return Math.hypot((s.y - s6[4]) / 1.25 / ry, (s.x - s6[3]) / rx) < w; };
    var trace = function (c, p) { c.beginPath(); p.forEach(function (q, i) { if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); };
    add(1.55, function (c, u) {
      c.fillStyle = "#0b0b0b"; c.fillRect(0, 0, W, H); rr(c, 32, 180, W - 64, 1018, 14); c.fillStyle = "#0d0d0c"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 2; c.stroke(); c.save(); c.beginPath(); c.rect(32, 182, W - 64, 60); c.clip(); txt(c, "Search by Criteria", 56, 200, 44, "#fff", 700, "left", SERIF); c.restore(); var L = function (s, y) { txt(c, s, 54, y, 19, "#cfcbc2", 600, "left", ARIAL); }, box = function (s, y) { rr(c, 52, y, W - 104, 52, 8); c.fillStyle = "#1d1d1f"; c.fill(); txt(c, s, 68, y + 34, 22, "#fff", 500, "left", ARIAL); c.strokeStyle = "#ddd"; c.lineWidth = 3; c.beginPath(); c.moveTo(638, y + 22); c.lineTo(646, y + 30); c.lineTo(654, y + 22); c.stroke(); };
      L("Criteria Tool:", 242); box("Shots by area (Shot Chart)", 256); txt(c, "Circle any area of the court, set an efficiency, attempts and/or makes minimum,", 54, 352, 17, "#9a968c", 400, "left", ARIAL, W - 108); txt(c, "and see every player who qualifies.", 54, 380, 17, "#9a968c", 400, "left", ARIAL); L("Season:", 434); box(who.season, 448); txt(c, "Circle an area of the court (drag to draw), or pick quick areas:", 54, 550, 19, "#e6e2d8", 500, "left", ARIAL, W - 108); var x = 54, y = 574; ["Left corner 3", "Left wing 3", "Top of the key 3", "Right wing 3", "Right corner 3", "Restricted area", "Paint", "Left elbow", "Right elbow"].forEach(function (s) { c.font = "600 17px " + ARIAL; var w = c.measureText(s).width + 28; if (x + w > W - 54) { x = 54; y += 44; } rr(c, x, y, w, 34, 17); c.fillStyle = "#1a1a1a"; c.fill(); c.strokeStyle = "rgba(255,255,255,.2)"; c.lineWidth = 1.5; c.stroke(); txt(c, s, x + 14, y + 23, 17, "#fff", 600, "left", ARIAL); x += w + 10; });
      c.save(); c.globalAlpha = 0.65; courtLines(c, SC, 1, "#cfcbc2", 2, true); c.restore(); var k = io((u - 0.2) / 0.95), p = pathAt(SC, k); trace(c, p); if (k >= 1) { c.closePath(); c.fillStyle = "rgba(233,190,75,.3)"; c.fill(); c.setLineDash([9, 6]); } c.strokeStyle = "#ffdc73"; c.lineWidth = 5; c.lineCap = "round"; c.stroke(); c.setLineDash([]); var q = p[p.length - 1] || SC.P(s6[3], s6[4]); if (k < 1) { c.fillStyle = "rgba(200,205,212,.35)"; c.strokeStyle = "#e8edf2"; c.lineWidth = 3; c.beginPath(); c.arc(q[0], q[1], 26, 0, 7); c.fill(); c.stroke(); } bar(c);
    });
    add(1.7, function (c, u) {
      bg(c); var k = io(u / 0.7), sc = mix(1.0, 3.0, k), ctr = [mix(W / 2, W / 2 - s6[3] * sc, k), mix(1192, 760 + s6[4] * sc, k)], C = half(ctr[0], ctr[1], sc); c.save(); c.beginPath(); c.rect(0, 540, W, H); c.clip(); c.globalAlpha = 0.8; courtLines(c, C, 1, "#cfcfcf", 2.8); c.globalAlpha = 1; trace(c, pathAt(C, 1)); c.closePath(); c.fillStyle = "rgba(90,70,14,.5)"; c.fill();
      shots.forEach(function (s) { var q = C.P(s.x, s.y), ins = inside(s); if (q[0] < -9 || q[0] > W + 9 || q[1] < 540 || q[1] > H) return; c.globalAlpha = ins ? 1 : 0.22; if (s.made) { c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], ins ? 7.5 : 5, 0, 7); c.fill(); } else { c.strokeStyle = "#b9b9b9"; c.lineWidth = 2.8; c.beginPath(); c.moveTo(q[0] - 6, q[1] - 6); c.lineTo(q[0] + 6, q[1] + 6); c.moveTo(q[0] + 6, q[1] - 6); c.lineTo(q[0] - 6, q[1] + 6); c.stroke(); } }); c.globalAlpha = 1; trace(c, pathAt(C, 1)); c.closePath(); c.setLineDash([15, 10]); c.strokeStyle = GOLD; c.lineWidth = 4.5; c.stroke(); c.setLineDash([]); c.restore();
      title(c, ["SEARCH SHOTS BY", "AREA WITH DRAWING"], 306, u - 0.1, 42); header(c, D, 414, u - 0.2); var q6 = C.P(s6[3], s6[4]); ring(c, q6[0], q6[1], 13, u - 0.65, col); card(c, q6[0] - 250, q6[1] + 44, 356, [["Make \u00b7 " + (s6[6] === 3 ? "3PT" : "2PT") + ", " + Math.round(ftOf(s6[3], s6[4])) + " ft", 25, GOLD, 800], Object.assign([res(B[6]), 23, "#fff", 600], { win: won(B[6]) }), [day(when(B[6])), 20, "#9a968c", 500], [clockTxt(B[6]), 20, "#9a968c", 500]], u - 0.8, D, { hint: false });
    });
    play(6, 2.8, null, { flash: 1 });
    // 9. the lineups: two-man (the top eight), a play, then three, four and five
    var scale = function (c, y0, y1) { for (var i = 0; i < 100; i++) { c.fillStyle = netCol(20 - i * 0.4); c.fillRect(W - 82, mix(y0, y1, i / 100), 18, (y1 - y0) / 100 + 1); } [20, 10, 0, -10, -20].forEach(function (v) { txt(c, (v > 0 ? "" : "") + v, W - 58, mix(y0, y1, (20 - v) / 40) + 5, 14, "#d8d4ca", 600); }); c.save(); c.translate(W - 12, (y0 + y1) / 2); c.rotate(-Math.PI / 2); txt(c, "Net Rating", 0, 0, 15, "#d8d4ca", 700, "center"); c.restore(); };
    var tline = function (c, y, u) { var k = out3(u / 0.4), s = (D.teamFull || who.sub).toUpperCase() + " \u00b7 " + who.season; c.save(); c.globalAlpha = k; c.font = "700 25px " + SANS; var sp = 3.4, w = spacedW(c, s, sp); if (w > W - 110) { c.font = "700 " + 25 * (W - 110) / w + "px " + SANS; sp *= (W - 110) / w; w = spacedW(c, s, sp); } if (D.pics.logo[D.side]) contain(c, D.pics.logo[D.side], W / 2 - w / 2 - 36, y - 24, 30, 30); c.fillStyle = D.bright; spaced(c, s, W / 2, y, sp); c.restore(); };
    if ((sea.l2 || []).length) add(2.2, function (c, u) {
      bg(c); title(c, ["TWO-MAN LINEUPS"], 328, u, 45); tline(c, 366, u - 0.1); var N = sea.top8 || [], cx = 330, cy = 700, R = 262, pos = {}; N.forEach(function (n, i) { var a = -Math.PI / 2 + i / N.length * 6.2832; pos[n.id] = [cx + Math.cos(a) * R, cy + Math.sin(a) * R * 1.06]; }); var L = sea.l2.filter(function (x) { return pos[x.ids[0]] && pos[x.ids[1]]; }), me = L.filter(function (x) { return who.kind === "team" || x.ids.indexOf(String(who.nba)) >= 0; }).sort(function (a, b) { return b.net * Math.sqrt(b.min) - a.net * Math.sqrt(a.min); })[0] || L[0], mm = L.reduce(function (m, x) { return Math.max(m, x.min); }, 1);
      L.forEach(function (x, i) { var a = pos[x.ids[0]], b = pos[x.ids[1]], k = io((u - 0.15 - i * 0.012) / 0.5), h = x === me && u > 0.85; c.save(); c.strokeStyle = netCol(x.net); c.globalAlpha = u > 0.85 && !h ? 0.6 : 0.95; c.lineWidth = h ? 11 : 1.5 + 6 * x.min / mm; if (h) { c.shadowColor = netCol(x.net); c.shadowBlur = 24; } c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(mix(a[0], b[0], k), mix(a[1], b[1], k)); c.stroke(); c.restore(); }); N.forEach(function (n) { var q = pos[n.id], up = q[1] < cy - 150; head(c, n, q[0], q[1] + 24, 70); txt(c, n.last, q[0], up ? q[1] - 36 : q[1] + 44, 16, "#fff", 700, "center"); }); scale(c, 420, 980);
      if (me) { var a = pos[me.ids[0]], b = pos[me.ids[1]], nm = me.ids.map(function (id) { return (N.filter(function (n) { return n.id === id; })[0] || {}).name || ""; }); card(c, (a[0] + b[0]) / 2 - 130, (a[1] + b[1]) / 2 + 24, 324, [[nm[0] + " +", 22, GOLD, 800], [nm[1], 22, GOLD, 800], [(me.net > 0 ? "+" : "") + me.net.toFixed(1) + " Net Rating", 21, "#fff", 600], [Math.round(me.min) + " min together", 19, "#cfcbc2", 500]], u - 0.95, D, { hint: false }); }
    });
    play(7, 2.2);
    [["THREE-MAN LINEUPS", "l3", 3], ["FOUR-MAN LINEUPS", "l4", 4], ["FIVE-MAN LINEUPS", "l5", 5]].forEach(function (z, zi) {
      var L = (sea[z[1]] || [])[0]; if (!L) return;
      add(zi ? 1.55 : 1.9, function (c, u) {
        bg(c); title(c, [z[0]], 338, 9, 45); tline(c, 376, 9); var n = z[2], cx = 330, cy = n === 3 ? 760 : 720, R = n === 3 ? 262 : 252, P = L.ids.map(function (id, i) { var a = -Math.PI / 2 + i / n * 6.2832; return [cx + Math.cos(a) * R * 1.03, cy + Math.sin(a) * R]; }), pair = function (a, b) { var x = (sea.l2 || []).filter(function (q) { return q.ids.indexOf(a) >= 0 && q.ids.indexOf(b) >= 0; })[0]; return x ? x.net : L.net; };
        P.forEach(function (p, i) { var q = P[(i + 1) % n], k = io((u - 0.05 - i * 0.07) / 0.35); c.strokeStyle = netCol(pair(L.ids[i], L.ids[(i + 1) % n])); c.lineWidth = 5; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(mix(p[0], q[0], k), mix(p[1], q[1], k)); c.stroke(); }); txt(c, (L.net > 0 ? "+" : "") + L.net.toFixed(1), cx, cy + (n === 3 ? 26 : 6), 40, "#fff", 800, "center"); txt(c, "Net Rating", cx, cy + (n === 3 ? 60 : 40), 17, "#9a968c", 600, "center"); txt(c, Math.round(L.min) + " min", cx, cy + (n === 3 ? 84 : 64), 16, "#77736b", 600, "center");
        P.forEach(function (p, i) { var m = (sea.byId || {})[L.ids[i]] || { name: L.names[i], last: String(L.names[i]).split(" ").slice(-1)[0] }; head(c, m, p[0], p[1] + 42, n === 3 ? 130 : 104); txt(c, m.last, p[0], p[1] + 66, 19, "#fff", 700, "center"); }); scale(c, 440, 990);
        var star = Math.max(0, L.ids.indexOf(String(who.nba))), oth = L.ids.filter(function (x, i) { return i !== star; }).map(function (id) { return { id: id, v: pair(L.ids[star], id), n: ((sea.byId || {})[id] || {}).name || L.names[L.ids.indexOf(id)] }; }).sort(function (a, b) { return b.v - a.v; }), sg = function (v) { return (v > 0 ? "+" : "") + v.toFixed(1); };
        if (oth.length > 1) card(c, P[star][0] - 156, P[star][1] + 82, 330, [[((sea.byId || {})[L.ids[star]] || {}).name || L.names[star], 21, GOLD, 800], ["Best with " + oth[0].n + " (" + sg(oth[0].v) + ")", 18, "#cfcbc2", 500], ["Worst with " + oth[oth.length - 1].n + " (" + sg(oth[oth.length - 1].v) + ")", 18, "#cfcbc2", 500]], u - 0.45, D);
      }, zi ? { slide: 1 } : { flash: 1 });
    });
    // 10. AND SO MUCH MORE: four pages of the dashboard at once
    add(2.6, function (c, u, d) {
      c.fillStyle = "#070707"; c.fillRect(0, 0, W, H); [[0, 0, "Front Office", "Roster"], [1, 0, "Front Office", "Salary Cap"], [0, 1, "Front Office", "CBA Guide"], [1, 1, "Coaching", "Player Minutes"]].forEach(function (q, i) { c.save(); c.beginPath(); c.rect(q[0] * 360, q[1] * 640, 360, 640); c.clip(); c.translate(q[0] * 360, q[1] * 640 - u * 22 * (i % 2 ? 1 : 0.6)); mini(c, q, D, i); c.restore(); }); c.strokeStyle = GOLD; c.lineWidth = 6; c.shadowColor = GOLD; c.shadowBlur = 14; c.beginPath(); c.moveTo(360, 0); c.lineTo(360, H); c.moveTo(0, 640); c.lineTo(W, 640); c.stroke(); c.shadowBlur = 0;
      var gg = c.createLinearGradient(0, 520, 0, 760); gg.addColorStop(0, "rgba(0,0,0,0)"); gg.addColorStop(0.5, "rgba(0,0,0,.72)"); gg.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = gg; c.fillRect(0, 520, W, 240); title(c, ["AND SO", "MUCH MORE"], 624, u - 0.1, 66); var f = cl((u - d + 0.4) / 0.4); c.fillStyle = "rgba(5,5,5," + f + ")"; c.fillRect(0, 0, W, H);
    });
    // 11. the coin turns to its face; the site, the Instagram and where the app is under it (the Kyrie reel's ending)
    add(3.6, function (c, u) {
      bg(c); var k = cl(u / 0.95), a = (1 - io(k)) * Math.PI * 2.5, sx = Math.cos(a), R = 236, cy = 524, L = D.pics.coin; c.save(); c.translate(W / 2, cy); if (u > 0.8) { c.shadowColor = "rgba(255,214,110," + 0.75 * cl((u - 0.8) / 0.4) + ")"; c.shadowBlur = 60; } c.fillStyle = "#c9ccd1"; c.beginPath(); c.ellipse(Math.sin(a) * 13, 0, Math.max(7, Math.abs(sx) * R), R, 0, 0, 7); c.fill(); c.shadowBlur = 0; if (L && Math.abs(sx) > 0.04) { c.scale(Math.abs(sx), 1); c.drawImage(L, -R, -R, R * 2, R * 2); } if (k >= 1) { var s = cl((u - 1.05) / 0.6); if (s > 0 && s < 1) { c.beginPath(); c.arc(0, 0, R, 0, 7); c.clip(); c.rotate(0.6); var g2 = c.createLinearGradient(mix(-420, 420, s) - 60, 0, mix(-420, 420, s) + 60, 0); g2.addColorStop(0, "rgba(255,255,255,0)"); g2.addColorStop(0.5, "rgba(255,255,255,.6)"); g2.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g2; c.fillRect(-500, -500, 1000, 1000); } } c.restore();
      var row = function (s, y, uu, ic) { var kk = out3(uu / 0.4); if (kk <= 0) return; c.save(); c.globalAlpha = kk; c.translate(0, (1 - kk) * 20); c.font = "700 44px " + TITLE; var w = c.measureText(s).width, x = (W - w - 62) / 2; c.strokeStyle = c.fillStyle = gold(c, y - 30, y + 6); c.lineWidth = 3.2; ic(x, y - 36); c.textAlign = "left"; c.fillText(s, x + 62, y); c.restore(); };
      row("bradley-analytics.com", 878, u - 1.05, function (x, y) { c.beginPath(); c.arc(x + 20, y + 20, 18, 0, 7); c.stroke(); c.beginPath(); c.ellipse(x + 20, y + 20, 8, 18, 0, 0, 7); c.stroke(); c.beginPath(); c.moveTo(x + 2, y + 20); c.lineTo(x + 38, y + 20); c.stroke(); }); row("@bradleyanalytics", 948, u - 1.2, function (x, y) { rr(c, x + 3, y + 3, 34, 34, 10); c.stroke(); c.beginPath(); c.arc(x + 20, y + 20, 8, 0, 7); c.stroke(); c.beginPath(); c.arc(x + 29.5, y + 10.5, 1.8, 0, 7); c.fill(); });
      var ak = out3((u - 1.45) / 0.45); if (ak > 0) {
        c.save(); c.globalAlpha = ak; c.translate(0, (1 - ak) * 24); txt(c, "NOW AVAILABLE ON", W / 2, 1036, 22, "#cfcbc2", 700, "center");
        ["App Store", "Google Play"].forEach(function (s, i) {
          var x = i ? W / 2 + 10 : W / 2 - 260, y = 1060; rr(c, x, y, 250, 74, 16); c.fillStyle = "#0c0b08"; c.fill(); c.strokeStyle = gold(c, y, y + 74); c.lineWidth = 2.6; c.stroke(); c.lineWidth = 3;
          if (i) { c.beginPath(); c.moveTo(x + 28, y + 20); c.lineTo(x + 56, y + 37); c.lineTo(x + 28, y + 54); c.closePath(); c.fillStyle = GOLD; c.fill(); } else { rr(c, x + 28, y + 17, 24, 40, 6); c.stroke(); c.beginPath(); c.moveTo(x + 36, y + 50); c.lineTo(x + 44, y + 50); c.stroke(); }
          txt(c, s, x + 72, y + 46, 26, "#fff", 800, "left", SANS, 168);
        }); c.restore();
      }
    });

    var total = 0, starts = S.map(function (s) { var t = total; total += s.d; return t; });
    S.forEach(function (s, i) { if (s.slot != null) plays.push({ scene: i, slot: s.slot, at: starts[i], dur: s.d, box: s.box || [0, 0, W, H] }); });
    function frame(c, t) {
      t = Math.max(0, Math.min(total - 0.001, t)); var i = S.length - 1; while (i > 0 && t < starts[i]) i--; var u = t - starts[i], s = S[i], nx = S[i + 1];
      c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
      // a slide: the next chart pushes this one off to the left
      if (s.slide && u < 0.2) { var k = io(0.5 + u / 0.4); c.save(); c.translate((1 - k) * W, 0); s.f(c, u, s.d); c.restore(); c.save(); c.translate(-k * W, 0); S[i - 1].f(c, S[i - 1].d + u, S[i - 1].d); c.restore(); }
      else if (nx && nx.slide && u > s.d - 0.2) { var k2 = io((u - s.d + 0.2) / 0.4); c.save(); c.translate(-k2 * W, 0); s.f(c, u, s.d); c.restore(); c.save(); c.translate((1 - k2) * W, 0); nx.f(c, 0, nx.d); c.restore(); }
      else s.f(c, u, s.d);
      // a flash: cream, as if a camera went off
      var fl = s.flash ? 1 - cl(u / 0.3) : 0; if (nx && nx.flash) fl = Math.max(fl, cl((u - s.d + 0.1) / 0.1)); if (fl > 0) { c.fillStyle = "rgba(246,226,170," + (0.96 * fl).toFixed(3) + ")"; c.fillRect(0, 0, W, H); }
      c.restore();
    }
    frame.total = total; frame.starts = starts; frame.plays = plays;
    return frame;
  }
  function head(c, p, x, y, w) { if (p && p.img) { var h = w * 0.73; cover(c, p.img, x - w / 2, y - h, w, h, true); } else { c.fillStyle = "#1c1c1e"; c.strokeStyle = GOLD; c.lineWidth = 2.5; c.beginPath(); c.arc(x, y - w * 0.36, w * 0.33, 0, 7); c.fill(); c.stroke(); txt(c, String(p && p.name || "").split(" ").map(function (q) { return q[0] || ""; }).slice(0, 2).join(""), x, y - w * 0.28, w * 0.26, "#fff", 800, "center"); } }
  function netCol(v) { var k = cl((v + 20) / 40), S = [[178, 18, 36], [222, 90, 42], [236, 183, 74], [231, 222, 120], [120, 190, 92], [14, 112, 62]], i = Math.min(4, Math.floor(k * 5)), f = k * 5 - i; return "rgb(" + S[i].map(function (a, j) { return Math.round(mix(a, S[i + 1][j], f)); }).join(",") + ")"; }
  function heatMap(shots, col) {
    var w = 100, h = 80, a = new Float32Array(w * h), cv = document.createElement("canvas"), mx = 0; cv.width = w; cv.height = h; var g = cv.getContext("2d"), im = g.createImageData(w, h), c = rgb(col);
    shots.forEach(function (s) { var x = (s.x + 250) / 5, y = (400 - s.y) / 5; for (var j = -13; j <= 13; j++) for (var i = -13; i <= 13; i++) { var X = Math.round(x + i), Y = Math.round(y + j); if (X >= 0 && Y >= 0 && X < w && Y < h) a[Y * w + X] += Math.exp(-(i * i + j * j) / 40); } });
    for (var i = 0; i < a.length; i++) { a[i] = Math.pow(a[i], 0.62); mx = Math.max(mx, a[i]); } for (i = 0; i < a.length; i++) { var v = Math.min(1, a[i] / mx * 1.15), q = blend(c, [255, 255, 255], Math.max(0, v - 0.72) * 0.9), ex = Math.min(1, (i % w) / 7, (w - 1 - i % w) / 7, Math.floor(i / w) / 9); im.data[i * 4] = q[0]; im.data[i * 4 + 1] = q[1]; im.data[i * 4 + 2] = q[2]; im.data[i * 4 + 3] = 235 * Math.pow(v, 0.95) * ex; } g.putImageData(im, 0, 0); return cv;
  }
  function blob(c, C, z) { var B = { pt: [0, 95, 118, 110], lm: [-130, 135, 88, 118], rm: [130, 135, 88, 118], tk: [0, 325, 120, 60], lw: [-175, 275, 92, 92], rw: [175, 275, 92, 92], lc: [-232, 68, 30, 82], rc: [232, 68, 30, 82] }[z]; c.beginPath(); for (var i = 0; i <= 40; i++) { var a = i / 40 * 6.2832, w = 1 + 0.09 * Math.sin(3 * a + 1) + 0.05 * Math.cos(2 * a), p = C.P(B[0] + B[2] * Math.cos(a) * w, Math.max(0, B[1] + B[3] * Math.sin(a) * w)); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); } c.closePath(); }
  function hexes(shots, s0) { var R = 14, dx = R * Math.sqrt(3), dy = R * 1.5, M = {}; shots.forEach(function (s) { if (s.y > 400) return; var r = Math.round(s.y / dy), q = Math.round((s.x - (r % 2 ? dx / 2 : 0)) / dx), k = q + "," + r, o = M[k] || (M[k] = { x: q * dx + (r % 2 ? dx / 2 : 0), y: r * dy, n: 0, m: 0 }); o.n++; if (s.made) o.m++; }); var L = Object.keys(M).map(function (k) { return M[k]; }), mx = L.reduce(function (m, q) { return Math.max(m, q.n); }, 1), hot = null, bd = 1e9; L.forEach(function (q) { var d = Math.hypot(q.x - s0[3], q.y - s0[4]) - (q.n > 1 ? 6 : 0); if (q.m && d < bd) { bd = d; hot = q; } }); return { list: L, mx: Math.max(3, mx * 0.6), hot: hot }; }
  function hex(c, x, y, r) { r = Math.min(r, 19); c.beginPath(); for (var i = 0; i < 6; i++) { var a = Math.PI / 6 + i * Math.PI / 3; if (i) c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); else c.moveTo(x + r * Math.cos(a), y + r * Math.sin(a)); } c.closePath(); }
  // a page of the dashboard, small (the reel's last wall of four)
  function mini(c, q, D, i) {
    c.fillStyle = "#0c0c0b"; c.fillRect(0, -40, 360, 760); var L = D.pics.logo[D.side], R = (D.g.players || []).filter(function (p) { return p.team === D.side; }).slice(0, 14); if (L) contain(c, L, 12, 40, 34, 34); txt(c, q[2], 72, 68, 30, "#fff", 700, "left", SERIF); (i === 3 ? ["Player Minutes", "Playbook", "Tendencies"] : ["Roster", "Salary Cap", "Trade Machine", "CBA"]).forEach(function (s, j) { txt(c, s, 14 + j * 88, 104, 12, s === q[3] || (q[3] === "CBA Guide" && s === "CBA") ? GOLD : "#aaa", 700); }); rr(c, 12, 124, 336, 30, 6); c.fillStyle = "#1b1b1d"; c.fill(); txt(c, D.who.season, 24, 144, 13, "#fff", 600);
    if (i === 2) { txt(c, "NBA Collective Bargaining", 14, 192, 21, "#fff", 700, "left", SERIF); txt(c, "Agreement", 14, 218, 21, "#fff", 700, "left", SERIF); rr(c, 14, 236, 330, 30, 8); c.strokeStyle = GOLD; c.lineWidth = 2; c.stroke(); txt(c, "Download the full PDF", 180, 256, 13, GOLD, 700, "center"); ["Salary cap", "Luxury tax", "First apron", "Second apron"].forEach(function (s, j) { var x = 14 + (j % 2) * 170, y = 290 + Math.floor(j / 2) * 92; rr(c, x, y, 160, 80, 10); c.fillStyle = "#171717"; c.fill(); c.fillStyle = [GRAY, GOLD, D.color, "#d2543a"][j]; c.fillRect(x + 12, y + 16, 8, 8); txt(c, s, x + 28, y + 25, 13, "#bbb", 600); c.fillStyle = "#2c2c2c"; rr(c, x + 12, y + 44, 120 - j * 12, 14, 5); c.fill(); }); return; }
    if (i === 1) { ["Total Salary", "Cap Space", "1st Apron Space", "2nd Apron Space"].forEach(function (s, j) { var x = 14 + (j % 2) * 170, y = 170 + Math.floor(j / 2) * 74; rr(c, x, y, 160, 60, 6); c.fillStyle = D.color; c.fill(); txt(c, s, x + 80, y + 36, 14, "#fff", 800, "center"); }); }
    R.forEach(function (p, j) { var y = (i === 1 ? 340 : 186) + j * 34, im = D.pics.heads && D.pics.heads[p.id]; if (im) cover(c, im, 14, y - 18, 32, 24, true); txt(c, p.short || p.name, 54, y, 13, "#eee", 600); if (i === 3) { var v = Math.min(1, (+p.min || 0) / 42); c.fillStyle = "#333"; rr(c, 160, y - 7, 140, 5, 2); c.fill(); c.fillStyle = D.color; rr(c, 160, y - 7, 140 * v, 5, 2); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(160 + 140 * v, y - 4, 6, 0, 7); c.fill(); txt(c, String(p.min || 0), 332, y, 13, "#fff", 700, "right"); } else if (i === 0) [p.pts, p.reb, p.ast, p.stl, p.blk].forEach(function (v, z) { txt(c, String(v || 0), 196 + z * 34, y, 13, "#ddd", 600, "right"); }); else { rr(c, 210, y - 17, 130, 24, 4); c.fillStyle = j % 3 === 1 ? "#6fae3f" : j % 4 === 2 ? "#d9534f" : "#222"; c.fill(); } });
  }
  // (the first two highlights, before there's anything to draw: their players are sent on their way early)
  function first() { return [{ slot: 0, dur: 4.1, box: [0, 0, W, H] }, { slot: 1, dur: 9, box: [60, 110, 600, 338] }]; }
  window.BAReelScenes = { first: first, plan: plan, fonts: fonts, zone: zone, ftOf: ftOf };
})();
