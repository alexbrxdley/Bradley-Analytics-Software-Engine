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
  var W = 720, H = 1280, SANS = "'BA Inter', Inter, Helvetica Neue, Helvetica, Arial, sans-serif", ARIAL = "Helvetica Neue, Helvetica, Arial, sans-serif", SERIF = "'BA Playfair', 'Playfair Display', Georgia, serif", SERIF4 = "'BA Playfair 4', 'Playfair Display', Georgia, serif", TITLE = "'BA Montserrat', Montserrat, " + SANS;
  var GOLD = "#E9BE4B", GRAY = "#8f8f8f";

  // (the reel's typefaces, and the parts of the Kyrie reel that are the same for everyone -- the site's home page and Search page as
  //  they're filmed in it, the CBA page, and the coin: assets/reel/, cut from assets/ba-reel-2.mp4)
  var fontP = null, PL = {};
  function fonts() {
    if (!fontP) fontP = Promise.all([["BA Montserrat", "montserrat-800"], ["BA Playfair", "playfair-700"], ["BA Playfair 4", "playfair-400"], ["BA Inter", "inter-600", "100 650"], ["BA Inter", "inter-800", "651 900"], ["BA Condensed", "roboto-condensed-numbers"]].map(function (f) {
      if (!window.FontFace) return null;
      var ff = new FontFace(f[0], "url(/assets/fonts/" + f[1] + ".woff2) format('woff2')", { weight: f[2] || "100 900" });
      return ff.load().then(function (x) { document.fonts.add(x); }).catch(function () {});
    }).concat(["home", "search", "cba", "coin", "tail"].map(function (n) { return new Promise(function (ok) { var i = new Image(); i.onload = function () { PL[n] = i; (i.decode ? i.decode() : Promise.resolve()).then(ok, ok); }; i.onerror = ok; i.src = "/assets/reel/" + n + ".webp"; setTimeout(ok, 9000); }); })));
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
    c.font = "800 " + sz + "px " + TITLE; var w = spacedW(c, l, sp); if (w > W - 44) { sz *= (W - 44) / w; sp *= (W - 44) / w; c.font = "800 " + sz + "px " + TITLE; }
    c.shadowColor = "rgba(0,0,0,.85)"; c.shadowBlur = 16 * SK; c.shadowOffsetY = 3 * SK; c.fillStyle = gold(c, yy - sz * 0.75, yy + 3); spaced(c, l, W / 2, yy, sp); return (LINES[key] = o);
  }
  function title(c, lines, y, u, size) {
    size = size || 49; lines.forEach(function (l, i) { var k = out3((u - i * 0.09) / 0.38); if (k <= 0) return; var o = lineOf(l, size); c.save(); c.globalAlpha *= k; c.drawImage(o, 0, y + i * size * 1.28 + (1 - k) * 26 - size * 1.35, W, o.height / SK); c.restore(); });
  }
  var wall = null;
  function wallOf() {
    if (wall) return wall; wall = document.createElement("canvas"); wall.width = W; wall.height = H; var g = wall.getContext("2d");
    var a = g.createLinearGradient(0, 0, 0, H); [[0, "#362f1c"], [0.0625, "#312a1a"], [0.125, "#2b2618"], [0.1875, "#262115"], [0.25, "#201c13"], [0.3125, "#1a1811"], [0.375, "#14130f"], [0.44, "#100f0d"], [0.56, "#0c0c0b"], [0.69, "#0a0a0a"], [1, "#090909"]].forEach(function (q) { a.addColorStop(q[0], q[1]); }); g.fillStyle = a; g.fillRect(0, 0, W, H);
    var v = g.createLinearGradient(0, 0, W, 0); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(0.5, "rgba(0,0,0,.05)"); v.addColorStop(1, "rgba(0,0,0,.28)"); g.fillStyle = v; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(212,175,55,.085)"; for (var x = 33; x < W; x += 85.33) g.fillRect(Math.round(x), 0, 1.6, H); for (var y = 39; y < H; y += 85.33) g.fillRect(0, Math.round(y), W, 1.6);
    for (var i = 0; i < 9000; i++) { g.fillStyle = i % 2 ? "rgba(255,240,200,.022)" : "rgba(0,0,0,.05)"; g.fillRect((i * 7919 % 72000) / 100, Math.pow((i * 104729 % 9973) / 9973, 1.4) * H, 1.6, 1.6); }
    return wall;
  }
  function bg(c) { c.drawImage(wallOf(), 0, 0, W, H); }
  function cover(c, im, x, y, w, h, top) { var iw = im.videoWidth || im.naturalWidth || im.width, ih = im.videoHeight || im.naturalHeight || im.height; if (!iw) return; var s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s; c.drawImage(im, x + (w - dw) / 2, top ? y : y + (h - dh) / 2, dw, dh); }
  function contain(c, im, x, y, w, h) { var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height; if (!iw) return; var s = Math.min(w / iw, h / ih); c.drawImage(im, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s); }
  // his photo, his name, his team: the line over every chart
  function header(c, D, y, u, season, name) {
    var k = out3(u / 0.45), who = D.who, pw = 99; if (k <= 0) return; c.save(); c.globalAlpha = k;
    var nm = name || who.name, sub = who.sub + " \u00b7 " + (season || who.season), size = 62; c.font = "400 " + size + "px " + SERIF4; var nw = c.measureText(nm).width; if (nw > 500) { size *= 500 / nw; nw = 500; }
    c.font = "700 29px " + ARIAL; var sw = c.measureText(sub).width + (who.logo ? 38 : 0), ss = 29; if (sw > 520) { ss *= 520 / sw; sw = 520; }
    var x = Math.max(24, (W - pw - 24 - Math.max(nw, sw)) / 2), tx = x + pw + 24;
    rr(c, x, y, pw, pw, 13); c.fillStyle = "#0b0b0b"; c.fill(); c.save(); c.clip(); if (who.photo) { if (who.kind === "team") contain(c, who.photo, x + 10, y + 10, pw - 20, pw - 20); else cover(c, who.photo, x - 3, y + 8, pw + 6, pw - 8, true); } c.restore();
    c.lineWidth = 3.5; c.strokeStyle = D.color; rr(c, x, y, pw, pw, 13); c.stroke();
    txt(c, nm, tx, y + 47, size, "#fff", 400, "left", SERIF4); c.strokeStyle = "#fff"; c.lineWidth = 1.1; c.lineJoin = "round"; c.strokeText(nm, tx, y + 47);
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
    c.font = (rows[0][3] || 600) + " " + rows[0][1] + "px " + SANS; if (opt.hint !== false && !rows[0].draw && c.measureText(rows[0][0]).width < w - 200) { txt(c, "Hold ctrl and click", x + w - 18, y + 38, 13, "#77736b", 700, "right"); }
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
    if (PL.search) { c.drawImage(PL.search, 0, 0, W, 100, 0, 0, W, 100); return; }
    c.fillStyle = "#38383c"; c.fillRect(0, 0, W, 100); [["#ff5f57", 32], ["#febc2e", 60], ["#28c840", 88]].forEach(function (d) { c.fillStyle = d[0]; c.beginPath(); c.arc(d[1], 50, 10, 0, 7); c.fill(); });
    rr(c, 132, 28, 560, 44, 9); c.fillStyle = "#1f1f22"; c.fill(); txt(c, "bradley-analytics.com", 424, 58, 23, "#e8e8ea", 400, "center", ARIAL);
  }
  // ------------------------------------------------------------------ the app's live windows, as the Kyrie reel shows them: the same
  // ten, in the same order and the same places, with this game's own numbers running from the tip-off to the end
  var NUM = "'BA Condensed', 'Roboto Condensed', 'Arial Narrow', " + ARIAL, DIM = "#8f8c85", SOFT = "#c9c6bf";
  function num(c, s, x, y, size, col, align, maxW) { txt(c, String(s), x, y, size, col, 700, align || "left", NUM, maxW); }
  function lab(c, s, x, y, size, col, sp, align) { size = size || 16; sp = sp == null ? 2.4 : sp; c.font = "700 " + size + "px " + ARIAL; c.fillStyle = col || SOFT; c.textAlign = "left"; if (align) { var w = spacedW(c, s, sp); x -= align === "right" ? w : w / 2; } for (var i = 0; i < s.length; i++) { c.fillText(s[i], x, y); x += c.measureText(s[i]).width + sp; } return x; }
  function win(c, x, y, w, h, name, live) {
    c.save(); c.shadowColor = "rgba(0,0,0,.85)"; c.shadowBlur = 34; rr(c, x, y, w, h, 24); var g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, "#1b1a18"); g.addColorStop(0.5, "#131210"); g.addColorStop(1, "#100f0d"); c.fillStyle = g; c.fill(); c.shadowBlur = 0; c.strokeStyle = "rgba(255,255,255,.15)"; c.lineWidth = 2; c.stroke(); c.restore();
    if (live) dot(c, x + 32, y + 34); lab(c, name, x + (live ? 50 : 27), y + 40, 16);
    c.strokeStyle = GOLD; c.lineWidth = 2.6; c.lineCap = "round"; c.lineJoin = "round"; c.beginPath(); c.moveTo(x + w - 37, y + 26); c.lineTo(x + w - 37, y + 41); c.moveTo(x + w - 43, y + 35); c.lineTo(x + w - 37, y + 41); c.lineTo(x + w - 31, y + 35); c.stroke();
  }
  function dot(c, x, y) { c.save(); c.shadowColor = "#ff3b2f"; c.shadowBlur = 16; c.fillStyle = "#ff4438"; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fill(); c.restore(); }
  function sel(c, x, y, w, s, im, after) {
    rr(c, x, y, w, 37, 7); c.fillStyle = "#12110f"; c.fill(); c.strokeStyle = "rgba(255,255,255,.2)"; c.lineWidth = 1.5; c.stroke(); var tx = x + 13; c.font = "500 20px " + ARIAL;
    if (after) { txt(c, s, tx, y + 26, 20, "#ecebe8", 500, "left", ARIAL); tx += c.measureText(s).width + 6; if (im) contain(c, im, tx, y + 7, 23, 23); txt(c, after, tx + (im ? 29 : 0), y + 26, 20, "#ecebe8", 500, "left", ARIAL); }
    else { if (im) contain(c, im, tx, y + 7, 23, 23); txt(c, s, tx + (im ? 30 : 0), y + 26, 20, "#ecebe8", 500, "left", ARIAL, w - 80); }
    c.strokeStyle = GOLD; c.lineWidth = 2.6; c.lineCap = "round"; c.beginPath(); c.moveTo(x + w - 31, y + 15); c.lineTo(x + w - 24, y + 22); c.lineTo(x + w - 17, y + 15); c.stroke();
  }
  function grid3(c, x, y, w, cells, col, rh) { cells.forEach(function (q, i) { var cx = x + (i % 3) * w / 3, yy = y + Math.floor(i / 3) * (rh || 76); lab(c, q[1], cx, yy, 14.5, SOFT, 1.9); num(c, q[0], cx, yy + 36, 31, col, "left", w / 3 - 14); }); }
  function tile(c, x, y, w, h) { rr(c, x, y, w, h, 12); c.fillStyle = "rgba(255,255,255,.035)"; c.fill(); c.strokeStyle = "rgba(255,255,255,.11)"; c.lineWidth = 1.5; c.stroke(); }
  function phi(z) { return 1 / (1 + Math.exp(-1.702 * z)); }

  function windows(D) {
    var g = D.g, me = D.side, op = me === "home" ? "away" : "home", COL = { home: D.colors.home, away: D.colors.away }, col = D.bright || D.color, tEnd = Math.max(600, g.flow && g.flow.length ? g.flow[g.flow.length - 1][0] : 2880), wx = 60, wy = 458, ww = 600, wh = 798, ix = wx + 27, iw = ww - 54, R0 = wx + ww - 27;
    var logos = D.pics.logo, tl = logos[me], ALL = g.players || [], heads = D.pics.heads || {};
    var pid = D.who.kind === "team" ? null : String(D.who.id), sideOf = {}; ALL.forEach(function (p) { sideOf[String(p.id)] = p.team; });
    var SH = (g.shots || []), sh = SH.filter(function (s) { return pid ? String(s[1]) === pid : sideOf[String(s[1])] === me; });
    var at = function (t) { var h = 0, a = 0; (g.flow || []).some(function (f) { if (f[0] > t) return true; h = f[1]; a = f[2]; }); return { home: h, away: a }; };
    var clk = function (t) { if (t >= tEnd) return "Final"; var p = Math.min(4, Math.floor(t / 720) + 1), l = Math.max(0, p * 720 - t); if (t > 2880) { p = "OT"; l = Math.max(0, 300 - (t - 2880) % 300); } return (p === "OT" ? "OT " : "Q" + p + " ") + Math.floor(l / 60) + ":" + ("0" + Math.floor(l % 60)).slice(-2); };
    var stat = function (id, t) { var o = { pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 }; SH.forEach(function (s) { if (String(s[1]) !== String(id) || s[0] > t) return; o.fga++; if (s[6] === 3) o.tpa++; if (s[5]) { o.fgm++; o.pts += s[6]; if (s[6] === 3) o.tpm++; } }); return o; };
    var P = D.who.p || {}, fin = function (s) { return (g[s].stats || {}); }, pct = function (a, b) { return b ? Math.round(100 * a / b) : 0; }, pair = function (v) { var q = String(v || "0-0").split("-"); return [+q[0] || 0, +q[1] || 0]; };
    var sum = function (sd, key) { return ALL.reduce(function (z, p) { return z + (p.team === sd ? +p[key] || 0 : 0); }, 0); };
    var who1 = (P.short || D.who.name) + " \u00b7", teamSel = function (c, y) { sel(c, ix, wy + y, iw, g[me].name || g[me].tri, tl); }, himSel = function (c, y) { if (pid) sel(c, ix, wy + y, iw, who1, tl, g[me].tri); else teamSel(c, y); };
    var person = function (c, line3) {
      rr(c, ix, wy + 118, 148, 108, 12); c.fillStyle = "#0c0b0a"; c.fill(); c.save(); c.clip(); if (D.who.photo) { if (pid) cover(c, D.who.photo, ix, wy + 124, 148, 102, true); else contain(c, D.who.photo, ix + 20, wy + 122, 108, 100); } c.restore(); c.strokeStyle = "rgba(255,255,255,.14)"; c.lineWidth = 1.5; rr(c, ix, wy + 118, 148, 108, 12); c.stroke();
      txt(c, D.who.name, ix + 168, wy + 146, 33, "#fff", 400, "left", SERIF4, iw - 170); if (tl) contain(c, tl, ix + 168, wy + 162, 24, 24); txt(c, pid ? D.teamFull || g[me].name : D.who.season || "", ix + 199, wy + 182, 20, "#a5a29b", 400, "left", ARIAL, iw - 200); txt(c, line3, ix + 168, wy + 216, 20, "#a5a29b", 400, "left", ARIAL);
    };
    var glowDot = function (c, x, y, k) { c.save(); c.shadowColor = k; c.shadowBlur = 18; c.fillStyle = k; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); c.restore(); };
    var lineRow = function (c, y) { c.strokeStyle = "rgba(255,255,255,.3)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(ix, y); c.lineTo(ix + iw, y); c.stroke(); };
    var L = [], W2 = {};
    W2.live = function (c, k) {                               // LIVE GAME
      var t = tEnd * k, s = at(t); win(c, wx, wy, ww, wh, "LIVE GAME", true); dot(c, ix + 12, wy + 96); txt(c, clk(t), ix + 32, wy + 106, 27, "#c9c6bf", 700, "left", ARIAL);
      ["away", "home"].forEach(function (sd, i) { var y = wy + 166 + i * 68, T = g[sd]; if (logos[sd]) contain(c, logos[sd], ix, y - 32, 42, 42); txt(c, T.name || T.tri, ix + 56, y, 31, COL[sd], 700, "left", ARIAL, 200); c.font = "700 31px " + ARIAL; var x = ix + 70 + Math.min(200, c.measureText(T.name || T.tri).width); txt(c, T.tri, x, y, 20, "#a5a29b", 400, "left", ARIAL); if (T.record) txt(c, T.record, x + 58, y, 18, "#77746d", 400, "left", ARIAL); num(c, s[sd], R0, y + 12, 54, COL[sd], "right"); });
      var q0 = [720, 1440, 2160, 2880], X = [326, 378, 430, 482]; q0.forEach(function (q, i) { num(c, i + 1, ix + X[i], wy + 282, 17, DIM, "center"); }); num(c, "T", R0 - 8, wy + 282, 17, DIM, "center");
      ["away", "home"].forEach(function (sd, r) { var y = wy + 312 + r * 30; if (logos[sd]) contain(c, logos[sd], ix, y - 17, 21, 21); txt(c, g[sd].tri, ix + 29, y, 18, COL[sd], 400, "left", ARIAL); q0.forEach(function (q, i) { if (t < q - 720 || q - 720 >= tEnd) return; num(c, at(Math.min(t, q))[sd] - (i ? at(q - 720)[sd] : 0), ix + X[i], y, 19, "#d9d7d1", "center"); }); num(c, s[sd], R0 - 8, y, 19, COL[sd], "center"); });
      var gy = wy + 386, gh = 140, mx = 8; (g.flow || []).forEach(function (f) { mx = Math.max(mx, Math.abs(f[1] - f[2])); }); lineRow(c, gy); lineRow(c, gy + gh); c.strokeStyle = "rgba(255,255,255,.1)"; c.lineWidth = 1.5; [1, 2, 3].forEach(function (q) { var x = ix + iw * q * 720 / tEnd; if (x < ix + iw) { c.beginPath(); c.moveTo(x, gy); c.lineTo(x, gy + gh); c.stroke(); } }); c.save(); c.setLineDash([6, 6]); c.beginPath(); c.moveTo(ix, gy + gh / 2); c.lineTo(ix + iw, gy + gh / 2); c.stroke(); c.restore();
      [["home", gy + 24], ["away", gy + gh - 10]].forEach(function (z) { if (logos[z[0]]) contain(c, logos[z[0]], ix + 4, z[1] - 17, 21, 21); txt(c, g[z[0]].tri + " lead", ix + 32, z[1], 17, COL[z[0]], 700, "left", ARIAL); });
      var ly = gy + gh / 2, lx = ix, ch = 0, tie = 0, prev = 0, bl = { home: 0, away: 0 }, lt = { home: 0, away: 0 }, pt = 0, pd = 0; c.beginPath(); c.moveTo(lx, ly); (g.flow || []).concat([[t, s.home, s.away]]).forEach(function (f) { if (f[0] > t) return; if (pd) lt[pd > 0 ? "home" : "away"] += f[0] - pt; pt = f[0]; var d = f[1] - f[2]; pd = d; lx = ix + iw * f[0] / tEnd; c.lineTo(lx, ly); ly = gy + gh / 2 - (gh / 2 - 12) * d / mx; c.lineTo(lx, ly); if (d * prev < 0) ch++; if (d === 0 && prev !== 0) { tie++; } if (d) prev = d; bl.home = Math.max(bl.home, d); bl.away = Math.max(bl.away, -d); }); c.strokeStyle = GOLD; c.lineWidth = 3; c.lineJoin = "miter"; c.stroke(); glowDot(c, lx, ly, GOLD);
      var ms = function (v) { return Math.floor(v / 60) + ":" + ("0" + Math.round(v % 60) % 60).slice(-2); }, done = k > 0.995, bw = (iw - 20) / 3;
      [[done && g.leadChanges != null ? g.leadChanges : ch, "LEAD CHANGES", GOLD], [bl.away, "BIGGEST|LEAD", COL.away, "away"], [bl.home, "BIGGEST|LEAD", COL.home, "home"], [done && g.timesTied != null ? g.timesTied : tie, "TIMES TIED", GOLD], [ms(lt.away), "LEAD|TIME", COL.away, "away"], [ms(lt.home), "LEAD|TIME", COL.home, "home"]].forEach(function (q, i) { var x = ix + (i % 3) * (bw + 10), y = wy + 566 + Math.floor(i / 3) * 110; tile(c, x, y, bw, 100); num(c, q[0], x + 14, y + 40, 33, q[2]); if (q[3]) { if (logos[q[3]]) contain(c, logos[q[3]], x + 13, y + 50, 34, 34); q[1].split("|").forEach(function (l, z) { lab(c, l, x + 58, y + 64 + z * 19, 14, GOLD, 1.6); }); } else lab(c, q[1], x + 14, y + 68, 14, GOLD, 1.6); });
    };
    W2.chart = function (c, k) {                              // SHOT CHART
      var t = tEnd * k, S = sh.filter(function (s) { return s[0] <= t; }), m = S.filter(function (s) { return s[5]; }), C = half(wx + ww / 2, wy + 522, 1.086); win(c, wx, wy, ww, wh, "SHOT CHART"); himSel(c, 60);
      courtLines(c, C, 1, "rgba(255,255,255,.34)", 2); c.strokeStyle = "rgba(255,255,255,.34)"; c.beginPath(); c.moveTo(ix, wy + 522); c.lineTo(ix + iw, wy + 522); c.stroke();
      S.forEach(function (s) { var q = C.P(s[3], s[4]); if (q[1] < wy + 108) return; if (s[5]) { c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], 7.4, 0, 7); c.fill(); } else { c.strokeStyle = "#a5a29b"; c.lineWidth = 2.6; c.beginPath(); c.moveTo(q[0] - 6, q[1] - 6); c.lineTo(q[0] + 6, q[1] + 6); c.moveTo(q[0] + 6, q[1] - 6); c.lineTo(q[0] - 6, q[1] + 6); c.stroke(); } });
      var th = S.filter(function (s) { return s[6] === 3; }), tm = th.filter(function (s) { return s[5]; }), pt = S.filter(function (s) { return zone(s[3], s[4], s[6]) === "pt"; }), pm = pt.filter(function (s) { return s[5]; }), md = S.filter(function (s) { return /m$/.test(zone(s[3], s[4], s[6])); }), mm = md.filter(function (s) { return s[5]; }), ds = S.map(function (s) { return ftOf(s[3], s[4]); }), lg = m.reduce(function (z, s) { return Math.max(z, ftOf(s[3], s[4])); }, 0);
      grid3(c, ix, wy + 566, iw, [[S.length + "/" + sh.length, "PLOTTED"], [S.length ? pct(m.length, S.length) + "%" : "\u2013", "FG%"], [tm.length + "/" + th.length, "THREES"], [S.length ? pct(m.length + tm.length * 0.5, S.length) + "%" : "\u2013", "EFG%"], [pm.length + "/" + pt.length, "IN THE PAINT"], [m.reduce(function (z, s) { return z + s[6]; }, 0), "POINTS"], [mm.length + "/" + md.length, "MID-RANGE"], [S.length ? (ds.reduce(function (a, b) { return a + b; }, 0) / S.length).toFixed(1) + " ft" : "\u2013", "AVG. DISTANCE"], [lg ? Math.round(lg) + " ft" : "\u2013", "LONGEST MAKE"]], col, 80);
    };
    W2.player = function (c, k) {                             // PLAYER CARD
      var t = tEnd * k, s = stat(pid, t), last = k > 0.985, r = function (v) { return Math.round((+v || 0) * k); }, ftm = r(P.ftm), fta = Math.max(ftm, r(P.fta)), pts = last ? P.pts : s.pts + ftm, fgm = last && P.fgm != null ? P.fgm : s.fgm, fga = last && P.fga != null ? P.fga : s.fga, tpm = last && P.tpm != null ? P.tpm : s.tpm, tpa = last && P.tpa != null ? P.tpa : s.tpa, ts = fga + 0.44 * fta; win(c, wx, wy, ww, wh, "PLAYER CARD"); himSel(c, 60); person(c, r(P.min) + " min");
      var pm = Math.round((+P.pm || 0) * k); grid3(c, ix, wy + 302, iw, [[pts, "POINTS"], [r(P.reb), "REBOUNDS"], [r(P.ast), "ASSISTS"], [fgm + "/" + fga, "FG"], [tpm + "/" + tpa, "3PT"], [ftm + "/" + fta, "FT"], [r(P.stl), "STEALS"], [r(P.blk), "BLOCKS"], [r(P.tov), "TURNOVERS"], [ts ? (50 * pts / ts).toFixed(1) + "%" : "\u2013", "TS%"], [fga ? (100 * (fgm + 0.5 * tpm) / fga).toFixed(1) + "%" : "\u2013", "EFG%"], [(pm > 0 ? "+" : "") + pm, "+/-"]], col, 76);
      lab(c, "POINTS THROUGH THE GAME", ix, wy + 645, 16); var x = ix, y = wy + 766, h = 104, run = 0, list = sh.filter(function (q) { return q[5] && q[0] <= t; }).map(function (q) { run += q[6]; return [q[0], run]; }), top = Math.max(1, sh.reduce(function (z, q) { return z + (q[5] ? q[6] : 0); }, 0)), lx = x, ly = y; c.beginPath(); c.moveTo(lx, ly); list.forEach(function (q) { lx = x + (iw - 20) * q[0] / tEnd; c.lineTo(lx, ly); ly = y - h * q[1] / top; c.lineTo(lx, ly); }); lx = x + (iw - 20) * k; c.lineTo(lx, ly); c.strokeStyle = col; c.lineWidth = 3; c.stroke(); c.lineTo(lx, y); c.lineTo(x, y); c.fillStyle = rgba(col, 0.1); c.fill(); glowDot(c, lx, ly, col);
    };
    W2.teams = function (c, k) {                              // TEAM COMPARISON
      win(c, wx, wy, ww, wh, "TEAM COMPARISON"); var t = tEnd * k, V = {}; ["home", "away"].forEach(function (sd) { var o = { m: 0, a: 0, t3: 0, a3: 0 }, f = fin(sd); SH.forEach(function (s) { if (sideOf[String(s[1])] !== sd || s[0] > t) return; o.a++; if (s[6] === 3) o.a3++; if (s[5]) { o.m++; if (s[6] === 3) o.t3++; } }); var r = function (v) { return Math.round((+v || 0) * k); }; V[sd] = [pct(o.m, o.a), pct(o.t3, o.a3), r(f.reb || sum(sd, "reb")), r(f.ast || sum(sd, "ast")), r(f.paint), r(f.fastBreak), r(f.tov || sum(sd, "tov")), r(f.tovPts), r(f.benchPts)]; });
      if (logos.away) contain(c, logos.away, wx + 138, wy + 88, 78, 78); if (logos.home) contain(c, logos.home, wx + 388, wy + 88, 78, 78);
      ["FG%", "3PT%", "REBOUNDS", "ASSISTS", "PAINT PTS", "FAST|BREAK", "TURNOVERS", "PTS OFF|TOS", "BENCH PTS"].forEach(function (n, i) { var y = wy + 228 + i * 66.5, a = V.away[i], h = V.home[i], mx = Math.max(a, h, 1), pc = i < 2 ? "%" : ""; num(c, a + pc, ix + 46, y + 7, 21, COL.away, "center"); num(c, h + pc, R0 - 20, y + 7, 21, COL.home, "center"); var l = n.split("|"); l.forEach(function (s, z) { lab(c, s, wx + ww / 2, y + 6 + (l.length > 1 ? z * 21 - 10 : 0), 15, SOFT, 1.5, "center"); });
        [[wx + 232, -1, a, COL.away], [wx + 368, 1, h, COL.home]].forEach(function (b) { var w = 118; rr(c, b[1] < 0 ? b[0] - w : b[0], y - 6, w, 13, 6); c.fillStyle = "rgba(255,255,255,.08)"; c.fill(); var q = Math.max(4, w * b[2] / mx); rr(c, b[1] < 0 ? b[0] - q : b[0], y - 6, q, 13, 6); c.fillStyle = b[3]; c.fill(); }); });
    };
    W2.net = function (c, k) {                                // LINEUP NETWORK: five as a star, then the best four, trio and duo
      var sea = D.sea || {}, by = sea.byId || {}, L5 = (sea.l5 || [])[0], L4 = (sea.l4 || [])[0], L3 = (sea.l3 || [])[0], me2 = String(D.who.nba || ""), L2 = (sea.l2 || []).filter(function (x) { return !me2 || x.ids.indexOf(me2) >= 0; }).sort(function (a, b) { return b.net - a.net; })[0];
      var five = L5 ? L5.ids.map(function (id, i) { return by[id] || { id: id, name: L5.names[i], last: String(L5.names[i]).split(" ").slice(-1)[0] }; }) : ALL.filter(function (p) { return p.team === me; }).slice(0, 5).map(function (p) { return { id: p.id, name: p.name, last: String(p.name).split(" ").slice(-1)[0], img: heads[p.id] }; });
      win(c, wx, wy, ww, wh, "LINEUP NETWORK"); teamSel(c, 60); sel(c, ix, wy + 108, iw, L5 ? "Season Net Ratings" : "Live Game Net Ratings");
      var cx = wx + ww / 2, cy = wy + 348, R = 116, e = out3(k / 0.3), p2 = five.map(function (q, i) { var a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; });
      c.save(); c.shadowColor = col; c.shadowBlur = 20; c.strokeStyle = col; c.lineWidth = 6; c.lineCap = "round"; for (var a = 0; a < 5; a++) for (var b = a + 1; b < 5; b++) { c.beginPath(); c.moveTo(p2[a][0], p2[a][1]); c.lineTo(mix(p2[a][0], p2[b][0], e), mix(p2[a][1], p2[b][1], e)); c.stroke(); } p2.forEach(function (q) { c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], 13, 0, 7); c.fill(); }); c.restore();
      five.forEach(function (q, i) { txt(c, q.last || q.name, p2[i][0] + (i === 2 ? 14 : i === 3 ? -14 : 0), p2[i][1] + (i === 2 || i === 3 ? 36 : -21), 19, "#fff", 700, "center", ARIAL); });
      var face = function (q, x, y, r, dim) { c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = "#1c1c1e"; c.fill(); c.clip(); if (q && q.img) cover(c, q.img, x - r * 1.35, y - r * 1.05, r * 2.7, r * 2.1, true); else txt(c, String(q && (q.last || q.name) || "").slice(0, 2).toUpperCase(), x, y + r * 0.3, r * 0.8, "#cfcbc2", 700, "center"); c.restore(); c.save(); if (!dim) { c.shadowColor = col; c.shadowBlur = 10; } c.strokeStyle = rgba(col, dim ? 0.45 : 1); c.lineWidth = dim ? 1.6 : 3; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); c.restore(); };
      [["ALL FIVE", five, L5], ["BEST FOUR", L4 ? L4.ids.map(function (id) { return by[id]; }) : [], L4], ["BEST TRIO", L3 ? L3.ids.map(function (id) { return by[id]; }) : [], L3], ["BEST DUO", L2 ? L2.ids.map(function (id) { return by[id] || { name: L2.names[L2.ids.indexOf(id)] }; }) : [], L2]].forEach(function (r, i) { var y = wy + [565, 628, 685, 749][i], big = !i, a2 = cl((k - 0.1 - i * 0.05) / 0.2), rad = big ? 26 : 20, st = big ? 60 : 50, n = r[1].length; if (a2 <= 0) return; c.save(); c.globalAlpha = a2 * (big ? 1 : 0.82); lab(c, r[0], ix, y + 6, big ? 17 : 14.5, big ? col : DIM, 1.5); r[1].forEach(function (q, z) { face(q, cx + 34 + (z - (n - 1) / 2) * st, y, rad, !big); }); if (r[2]) { num(c, (r[2].net > 0 ? "+" : "") + (+r[2].net).toFixed(1), R0, y - (big ? 2 : 2), big ? 32 : 25, big ? col : rgba(col, 0.75), "right"); txt(c, Math.round(r[2].min) + " min", R0, y + 23, big ? 19 : 15, big ? "#a5a29b" : "#6f6c66", 400, "right", ARIAL); } c.restore(); });
    };
    W2.wp = function (c, k) {                                 // WIN PROBABILITY
      var has = (g.wp || []).length, prob = function (t) { var q = 0.5; if (has) { (g.wp || []).some(function (r) { if (r[0] > t) return true; q = r[1] > 1 ? r[1] / 100 : r[1]; }); return q; } var z = at(t); return 1 / (1 + Math.exp(-(z.home - z.away) / Math.sqrt(Math.max(30, tEnd - t)) * 3.1)); };
      win(c, wx, wy, ww, wh, "WIN PROBABILITY"); var t = tEnd * k, s = at(t), v = prob(t), pa = Math.round(100 - 100 * v), y = wy + 94; if (logos.away) contain(c, logos.away, ix, y - 15, 27, 27); txt(c, g.away.tri, ix + 42, y + 8, 20, COL.away, 700, "left", ARIAL); num(c, pa + "%", ix + 92, y + 11, 32, COL.away); if (logos.home) contain(c, logos.home, R0 - 78, y - 15, 27, 27); txt(c, g.home.tri, R0, y + 8, 20, COL.home, 700, "right", ARIAL); num(c, 100 - pa + "%", R0 - 86, y + 11, 32, COL.home, "right");
      var bx = ix + 160, bw = iw - 328; rr(c, bx, y - 7, bw, 14, 7); c.save(); c.clip(); c.fillStyle = COL.away; c.fillRect(bx, y - 7, bw * (1 - v), 14); c.fillStyle = COL.home; c.fillRect(bx + bw * (1 - v), y - 7, bw * v, 14); c.restore();
      var gy = wy + 136, gh = 166; lineRow(c, gy); lineRow(c, gy + gh); c.strokeStyle = "rgba(255,255,255,.1)"; c.lineWidth = 1.5; [1, 2, 3].forEach(function (q) { var x = ix + iw * q / 4; c.beginPath(); c.moveTo(x, gy); c.lineTo(x, gy + gh); c.stroke(); }); c.save(); c.setLineDash([6, 6]); c.beginPath(); c.moveTo(ix, gy + gh / 2); c.lineTo(ix + iw, gy + gh / 2); c.stroke(); c.restore(); if (logos.home) contain(c, logos.home, ix + 4, gy + 6, 23, 23); if (logos.away) contain(c, logos.away, ix + 4, gy + gh - 29, 23, 23);
      var pv = null; for (var i = 0; i <= 150; i++) { var tt = tEnd * i / 150; if (tt > t) break; var q = prob(tt), X = ix + iw * i / 150, Y = gy + gh * (1 - q); if (pv) { c.strokeStyle = q >= 0.5 ? COL.home : COL.away; c.lineWidth = 3.2; c.beginPath(); c.moveTo(pv[0], pv[1]); c.lineTo(X, Y); c.stroke(); } pv = [X, Y]; } if (pv) glowDot(c, pv[0], pv[1], v >= 0.5 ? COL.home : COL.away);
      var left = Math.max(0, 2880 - t), sd = Math.max(0.01, 13.2 * Math.sqrt(left / 2880)), d = s.home - s.away, lead = d >= 0 ? "home" : "away", f = Math.max(0.02, Math.min(1, t / tEnd)), exp = d + (v - 0.5) * 8 * (1 - f), ot = tEnd > 2880 && t >= 2880 ? 100 : Math.round(100 * (phi((0.5 - exp) / sd) - phi((-0.5 - exp) / sd))), ten = Math.round(100 * phi((Math.abs(exp) - 9.5) / sd)), pace = function (q) { return Math.round(s[q] + (left / 2880) * 113); };
      var tw = (iw - 20) / 3; [["OVERTIME", ot + "%"], [g[lead].tri + " BY 10+", ten + "%", lead], ["ON PACE FOR", pace("away") + "\u2013" + pace("home")]].forEach(function (b, z) { var x = ix + z * (tw + 10), yy = wy + 331; tile(c, x, yy, tw, 76); if (b[2] && logos[b[2]]) contain(c, logos[b[2]], x + 12, yy + 12, 19, 19); lab(c, b[0], x + (b[2] ? 38 : 13), yy + 28, 14, SOFT, 1.1); num(c, b[1], x + 13, yy + 62, 28, "#fff"); });
      var R = {}; ["home", "away"].forEach(function (z) { var S = SH.filter(function (q) { return sideOf[String(q[1])] === z && q[0] <= t; }), m = S.filter(function (q) { return q[5]; }), a3 = S.filter(function (q) { return q[6] === 3; }), m3 = a3.filter(function (q) { return q[5]; }), ft = pair(fin(z).ft), fta = ft[1] * k, tov = (fin(z).tov || 0) * k, or = sum(z, "oreb") * k, ps = Math.max(1, S.length + 0.44 * fta - or + tov); R[z] = { ps: ps, ef: S.length ? (100 * (m.length + 0.5 * m3.length) / S.length).toFixed(1) + "%" : "\u2013", to: (100 * tov / ps).toFixed(1) + "%", t3: a3.length ? (100 * m3.length / a3.length).toFixed(1) + "%" : "\u2013", fr: S.length ? (fta / S.length).toFixed(2) : "\u2013", rt: 100 * s[z] / ps, bl: 0 }; }); (g.flow || []).some(function (q) { if (q[0] > t) return true; R.home.bl = Math.max(R.home.bl, q[1] - q[2]); R.away.bl = Math.max(R.away.bl, q[2] - q[1]); });
      [["away", ix], ["home", R0]].forEach(function (z, i) { var y2 = wy + 458; if (logos[z[0]]) contain(c, logos[z[0]], i ? z[1] - 70 : z[1], y2 - 17, 21, 21); txt(c, g[z[0]].tri, i ? z[1] : z[1] + 29, y2, 19, COL[z[0]], 700, i ? "right" : "left", ARIAL); });
      [["PACE", function (r) { return (r.ps * 48 / Math.max(1, t / 60)).toFixed(1); }], ["OFF. RATING", function (r) { return r.rt.toFixed(1); }], ["EFG%", function (r) { return r.ef; }], ["TOV%", function (r) { return r.to; }], ["3PT%", function (r) { return r.t3; }], ["FT RATE", function (r) { return r.fr; }], ["BIGGEST LEAD", function (r) { return r.bl; }], ["NET RATING", function (r, o) { var n = r.rt - o.rt; return (n > 0 ? "+" : "") + n.toFixed(1); }]].forEach(function (q, i) { var y3 = wy + 498 + i * 39.4; num(c, q[1](R.away, R.home), ix, y3, 20, COL.away); lab(c, q[0], wx + ww / 2, y3, 15, SOFT, 1.5, "center"); num(c, q[1](R.home, R.away), R0, y3, 20, COL.home, "right"); });
    };
    W2.web = function (c, k) {                                // ASSIST WEB
      win(c, wx, wy, ww, wh, "ASSIST WEB"); teamSel(c, 60); var by = {}, n = {}, A = (g.assists || []).filter(function (a) { return sideOf[String(a[0])] === me; }); A.slice(0, Math.ceil(A.length * k)).forEach(function (a) { var key = a[0] + ">" + a[1]; by[key] = (by[key] || 0) + 1; }); var ids = ALL.filter(function (p) { return p.team === me; }).sort(function (a, b) { return (+b.min || 0) - (+a.min || 0); }).slice(0, 8), pos = {}, cx = wx + ww / 2, cy = wy + 418, R = 246, top = null;
      if (pid) ids.sort(function (a, b) { return (String(b.id) === pid) - (String(a.id) === pid); }); ids.forEach(function (p, i) { var a = -Math.PI / 2 + i / ids.length * 6.2832; pos[p.id] = [cx + R * Math.cos(a), cy + R * Math.sin(a), p]; n[p.id] = 0; });
      Object.keys(by).forEach(function (key) { var q = key.split(">"), a = pos[q[0]], b = pos[q[1]]; if (!a || !b) return; n[q[0]] += by[key]; if (!top || by[key] > top[2]) top = [a[2], b[2], by[key]]; c.strokeStyle = rgba(col, Math.min(0.95, 0.32 + 0.2 * by[key])); c.lineWidth = 1.5 + by[key] * 2.6; c.lineCap = "round"; c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo((a[0] + b[0]) / 2 + (cy - (a[1] + b[1]) / 2) * 0.2, (a[1] + b[1]) / 2 - (cx - (a[0] + b[0]) / 2) * 0.2, b[0], b[1]); c.stroke(); });
      var nm = function (p) { return String(p.name || p.short).split(" ").slice(1).join(" ") || p.short; }; ids.forEach(function (p) { var q = pos[p.id]; c.fillStyle = "#0d1a2a"; c.fillStyle = "#121212"; c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.arc(q[0], q[1], 11 + Math.min(12, n[p.id] * 1.6), 0, 7); c.fill(); c.stroke(); var s = nm(p), tw = 0; c.font = "700 19px " + ARIAL; tw = c.measureText(s).width / 2; txt(c, s, Math.max(wx + 14 + tw, Math.min(wx + ww - 14 - tw, q[0])), q[1] + (q[1] > cy + 4 ? 36 : -30), 19, "#fff", 700, "center", ARIAL); });
      if (tl) contain(c, tl, ix, wy + 716, 23, 23); txt(c, (g[me].name || "") + " \u00b7 thicker line = more assists" + (top ? " \u00b7 most: " + nm(top[0]) : ""), ix + 31, wy + 735, 19, "#a5a29b", 400, "left", ARIAL, iw - 32); if (top) txt(c, "\u2192 " + nm(top[1]) + " (" + top[2] + ")", ix, wy + 765, 19, "#a5a29b", 400, "left", ARIAL);
    };
    W2.hot = function (c, k) {                                // HOT HAND
      win(c, wx, wy, ww, wh, "HOT HAND"); himSel(c, 60); var S = sh.slice(0, Math.ceil(sh.length * k)), best = 0, run = 0; S.forEach(function (s) { run = s[5] ? run + 1 : 0; best = Math.max(best, run); }); var mk = S.filter(function (s) { return s[5]; }), th = S.filter(function (s) { return s[6] === 3; }); person(c, run > 1 ? run + " makes in a row" : "Best run: " + best + " in a row"); lab(c, "EVERY SHOT, IN ORDER", ix, wy + 306, 16);
      S.slice(-52).forEach(function (s, i) { var x = ix + 17 + (i % 13) * 42, y = wy + 350 + Math.floor(i / 13) * 46; c.beginPath(); c.arc(x, y, 15, 0, 7); if (s[5]) { c.save(); if (s[6] === 3) { c.shadowColor = col; c.shadowBlur = 16; } c.fillStyle = col; c.fill(); c.restore(); if (s[6] === 3) { c.strokeStyle = "#fff"; c.lineWidth = 3.6; c.stroke(); } } else { c.strokeStyle = "#6b675f"; c.lineWidth = 2.4; c.stroke(); } });
      var rows = Math.ceil(Math.min(52, sh.length) / 13), ly = wy + 350 + rows * 46 + 8; [["make", 0], ["miss", 1], ["three", 2]].forEach(function (q, i) { var x = ix + 9 + i * 92; c.beginPath(); c.arc(x, ly, 7.5, 0, 7); if (q[1] === 1) { c.strokeStyle = "#8f8c85"; c.lineWidth = 2; c.stroke(); } else { c.fillStyle = col; c.fill(); if (q[1]) { c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.stroke(); } } txt(c, q[0], x + 17, ly + 6, 18, "#a5a29b", 400, "left", ARIAL); });
      var tw = (iw - 30) / 4, ty = Math.max(wy + 505, ly + 26); [1, 2, 3, 4].forEach(function (q, i) { var qs = S.filter(function (s) { return Math.min(4, s[7] || 1) === q; }), m = qs.filter(function (s) { return s[5]; }).length, x = ix + i * (tw + 10); tile(c, x, ty, tw, 92); lab(c, "Q" + q, x + 14, ty + 30, 14, SOFT, 1); num(c, m + "/" + qs.length, x + 14, ty + 62, 27, "#fff"); rr(c, x + 14, ty + 74, tw - 28, 6, 3); c.fillStyle = "rgba(255,255,255,.1)"; c.fill(); if (m) { rr(c, x + 14, ty + 74, (tw - 28) * m / qs.length, 6, 3); c.fillStyle = col; c.fill(); } });
      if (ty < wy + 560) grid3(c, ix, wy + 650, iw, [[mk.length + "/" + S.length, "FG"], [S.length ? (100 * mk.length / S.length).toFixed(1) + "%" : "\u2013", "FG%"], [mk.reduce(function (z, s) { return z + s[6]; }, 0), "POINTS"], [best, "BEST RUN"], [run, "CURRENT RUN"], [th.filter(function (s) { return s[5]; }).length + "/" + th.length, "3PT"]], col, 78);
    };
    W2.lead = function (c, k) {                               // LEADERBOARD
      win(c, wx, wy, ww, wh, "LEADERBOARD"); sel(c, ix, wy + 60, iw, "Points"); var t = tEnd * k, last = k > 0.985, R = ALL.map(function (p) { return { p: p, v: last ? +p.pts || 0 : stat(p.id, t).pts + Math.round((+p.ftm || 0) * k) }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 8), mx = Math.max(1, R[0] ? R[0].v : 1);
      R.forEach(function (q, i) { var y = wy + 153 + i * 78, sd = q.p.team; if (logos[sd]) contain(c, logos[sd], ix, y - 18, 37, 37); var im = heads[q.p.id]; if (im) { c.save(); c.beginPath(); c.rect(ix + 50, y - 26, 72, 48); c.clip(); cover(c, im, ix + 52, y - 26, 68, 50, true); c.restore(); } rr(c, ix + 139, y - 13, 345, 27, 6); c.fillStyle = "rgba(255,255,255,.07)"; c.fill(); rr(c, ix + 139, y - 13, Math.max(6, 345 * q.v / mx), 27, 6); c.fillStyle = COL[sd]; c.fill(); num(c, q.v, R0, y + 10, 29, COL[sd], "right"); });
      if (R[0]) txt(c, clk(t) + " \u00b7 " + R[0].p.name + " leads", ix, wy + 771, 20, "#a5a29b", 400, "left", ARIAL);
    };
    W2.box = function (c, k) {                                // BOX SCORE
      win(c, wx, wy, ww, wh, "BOX SCORE"); teamSel(c, 60); var cols = [["MIN", "min"], ["\u25BEPTS", "pts"], ["REB", "reb"], ["AST", "ast"], ["FG", "fgm", "fga"], ["3PT", "tpm", "tpa"], ["FT", "ftm", "fta"], ["+/-", "pm"]], X = [196, 244, 288, 332, 392, 446, 498, 546], R = ALL.filter(function (p) { return p.team === me && parseInt(p.min, 10) > 0; }).sort(function (a, b) { return b.pts - a.pts; }).slice(0, 12), rh = Math.min(38, 590 / Math.max(1, R.length + 2)), y0 = wy + 142;
      rr(c, ix, y0 - 26, iw, rh * (R.length + 2) + 30, 10); c.fillStyle = "rgba(0,0,0,.2)"; c.fill(); if (tl) contain(c, tl, ix + 9, y0 - 15, 21, 21); txt(c, g[me].tri, ix + 38, y0 + 3, 18, col, 700, "left", ARIAL); cols.forEach(function (q, i) { lab(c, q[0], ix + X[i], y0 + 2, 13, i === 1 ? GOLD : SOFT, 0.5, "right"); });
      var row = function (nm, get, y, top) { txt(c, nm, ix + 28, y, 18, "#fff", 700, "left", ARIAL, 130); cols.forEach(function (q, j) { var v = q[2] ? Math.round(get(q[1]) * k) + "-" + Math.round(get(q[2]) * k) : Math.round(get(q[1]) * k); if (q[1] === "pm") { if (top) return; v = (v > 0 ? "+" : "") + v; } if (top && !j) return; num(c, v, ix + X[j], y, 19, j === 1 ? GOLD : "#e3e1db", "right"); }); };
      R.forEach(function (p, i) { var y = y0 + rh * (i + 1), him = pid && String(p.id) === pid; c.strokeStyle = "rgba(255,255,255,.06)"; c.lineWidth = 1.2; c.beginPath(); c.moveTo(ix, y - rh * 0.66); c.lineTo(ix + iw, y - rh * 0.66); c.stroke(); if (him) { c.fillStyle = rgba(col, 0.17); c.fillRect(ix, y - rh * 0.66, iw, rh); } if (p.starter) { c.fillStyle = col; c.beginPath(); c.arc(ix + 17, y - 6, 4.5, 0, 7); c.fill(); } row(String(p.name).split(" ").slice(1).join(" ") || p.short, function (n) { return parseFloat(p[n]) || 0; }, y); });
      var y9 = y0 + rh * (R.length + 1); row("Team", function (n) { return sum(me, n); }, y9, true); [["fgm", "fga", 4], ["tpm", "tpa", 5], ["ftm", "fta", 6]].forEach(function (q) { var a = sum(me, q[1]); if (a) num(c, (100 * sum(me, q[0]) / a).toFixed(1) + "%", ix + X[q[2]], y9 + 28, 15, DIM, "right"); });
    };
    L = pid ? ["live", "chart", "player", "teams", "net", "wp", "web", "hot", "lead", "box"] : ["live", "chart", "teams", "net", "wp", "web", "lead", "box"];
    L = L.map(function (n) { return W2[n]; }); L.by = W2; L.box = [wx, wy, ww, wh]; return L;
  }

  // ------------------------------------------------------------------ the front office and coaching pages (AND SO MUCH MORE), 360 x 640 each
  function page(c, D, n) {
    var col = D.color, lg = D.pics.logo[D.side], R = D.roster || [], P = D.pay || { rows: [], cap: {} }, T = [["Roster", "Salary Cap", "Trade Machine", "Draft Scouting", "CBA Guide", "Staff"], ["Roster", "Salary Cap", "Trade Machine", "Draft Scouting", "CBA Guide", "Staff"], ["Roster", "Salary Cap", "Trade Machine", "Draft Scouting", "CBA Guide", "Staff"], ["Player Minutes", "Playbook", "Player Tendencies", "Film Room", "Staff"]][n], on = [0, 1, 4, 0][n], A = function (s, x, y, z, k, w, al, mw) { txt(c, s, x, y, z, k, w || 400, al || "left", ARIAL, mw); };
    var two = function (nm, x, y, z) { var w = String(nm).split(" "), a = w.shift(); A(a, x, y - 2, z, "#fff", 700, "left", 56); A(w.join(" "), x, y + 9, z, "#fff", 700, "left", 56); }, face = function (im, x, y, w, h) { if (im) { c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); cover(c, im, x, y, w, h, true); c.restore(); } }, rule = function (y) { c.strokeStyle = "rgba(255,255,255,.1)"; c.lineWidth = 1; c.beginPath(); c.moveTo(12, y); c.lineTo(348, y); c.stroke(); }, pick = function (y) { A("Season:", 12, y - 13, 10.5, "#9d9a93", 700); rr(c, 12, y - 3, 336, 28, 4); c.fillStyle = "#222"; c.fill(); A(D.who.season, 18, y + 15, 12, "#f2f2f2"); c.strokeStyle = "#e8e8e8"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(331, y + 10); c.lineTo(334.5, y + 13.5); c.lineTo(338, y + 10); c.stroke(); };
    var bgd = c.createLinearGradient(0, 0, 0, 640); bgd.addColorStop(0, "#151515"); bgd.addColorStop(0.5, "#0b0b0b"); bgd.addColorStop(1, "#090909"); c.fillStyle = bgd; c.fillRect(0, 0, 360, 640); if (D.pics.coin) { c.drawImage(D.pics.coin, 9, 5, 25, 25); rr(c, 6, 27, 30, 9, 4.5); c.fillStyle = "#050505"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 0.8; c.stroke(); A("SIDE BAR", 21, 33.6, 5, "#fff", 700, "center"); }
    if (lg) contain(c, lg, 13, 41, 32, 32); c.strokeStyle = "#fff"; c.lineWidth = 2; c.beginPath(); c.moveTo(55, 54); c.lineTo(60, 59); c.lineTo(65, 54); c.stroke(); c.lineWidth = 1.5; c.beginPath(); c.moveTo(74, 45); c.lineTo(74, 67); c.stroke(); txt(c, n === 3 ? "Coaching" : "Front Office", 82, 68, 29, "#fff", 400, "left", SERIF4);
    var x = 14, y = 97; T.forEach(function (s, i) { if (i === 4) { x = 14; y = 133; } A(s, x, y, 10.3, i === on ? GOLD : "#d4d2cc", i === on ? 700 : 400); c.font = (i === on ? 700 : 400) + " 10.3px " + ARIAL; var w = c.measureText(s).width; if (i === on) { c.fillStyle = GOLD; c.fillRect(x, y + 5, w, 1.4); } x += w + 18; }); rule(152);
    if (n === 0) {
      pick(183); A("Display roster:", 12, 226, 10, "#9d9a93", 700); A("Stats", 14, 253, 10.3, GOLD, 700); A("Bradley Ratings", 57, 253, 10.3, "#d4d2cc"); A("Tendencies", 146, 253, 10.3, "#d4d2cc");
      var X = [48, 110, 156, 196, 226, 256, 284, 312, 340]; ["Player", "Pos", "GP", "PPG", "RPG", "APG", "SPG", "BPG"].forEach(function (h, i) { A(h, i < 2 ? X[i] : X[i] + 8, 289, 9.3, D.bright || col, 700, i < 2 ? "left" : "right"); }); R.slice(0, 13).forEach(function (p, i) { var yy = 313 + i * 28.7; rule(yy - 14.5); face(p.img, 14, yy - 11, 27, 20); two(p.name, 48, yy, 9.2); A(p.pos || "", 110, yy + 4, 9.4, "#e8e6e0"); [p.gp, p.pts, p.reb, p.ast, p.stl, p.blk].forEach(function (v, j) { A(v == null ? "" : j ? (+v).toFixed(1) : String(v), X[j + 2] + 8, yy + 4, 9.8, "#f2f2f2", 400, "right"); }); });
    } else if (n === 1) {
      pick(183); var usd = function (v) { return "$" + Math.round(v).toLocaleString("en-US"); }; [["Total Salary:", P.total], ["Cap Space:", (P.cap.cap || 0) - P.total], ["1st Apron Space:", (P.cap.apron1 || 0) - P.total], ["2nd Apron Space:", (P.cap.apron2 || 0) - P.total]].forEach(function (b, i) { var bx = 12 + (i % 2) * 173, by = 225 + Math.floor(i / 2) * 77.5; rr(c, bx, by, 164, 68, 4); c.fillStyle = "#0a0a0a"; c.fill(); c.strokeStyle = "rgba(255,255,255,.12)"; c.lineWidth = 1; c.stroke(); c.save(); rr(c, bx, by, 164, 34, 4); c.fillStyle = D.deep; c.fill(); c.restore(); A(D.who.season, bx + 82, by + 13.5, 9.6, "#fff", 700, "center"); A(b[0], bx + 82, by + 26, 9.6, "#fff", 700, "center"); A(P.total ? usd(b[1]) : "\u2013", bx + 82, by + 55, 12, "#fff", 400, "center"); });
      var tx = 12; [["Player option", "#8bc34a", "#10240a"], ["Team option", "#ef5b5b", "#fff"], ["Non-guaranteed", "#cfcfcf", "#555"], ["UFA", "#0d7fd6", "#fff"], ["RFA", "#7d0606", "#fff"]].forEach(function (q) { c.font = "700 9px " + ARIAL; var w = c.measureText(q[0]).width + 12; rr(c, tx, 384, w, 15, 3); c.fillStyle = q[1]; c.fill(); A(q[0], tx + w / 2, 394.6, 9, q[2], 700, "center"); tx += w + 4; });
      A("Name", 52, 422, 9.5, D.bright || col, 700); A("Age", 178, 422, 9.5, D.bright || col, 700, "right"); c.fillStyle = D.deep; c.fillRect(186, 406, 76, 26); A(D.who.season, 254, 422, 10, "#fff", 700, "right"); A(D.next || "", 330, 422, 10, D.bright || col, 700, "right");
      P.rows.slice(0, 9).forEach(function (p, i) { var yy = 445 + i * 25.3; face(p.img, 15, yy - 10, 26, 18); A(p.name, 52, yy + 3, 10.3, "#fff", 700, "left", 104); A(p.age || "", 178, yy + 3, 10, "#a5a29b", 400, "right"); A(usd(p.y[0][0]), 254, yy + 3, 10.5, "#fff", 400, "right"); var nx = p.y[1] || [0, ""], k = { PO: "#8bc34a", TO: "#ef5b5b", NG: "#cfcfcf", UFA: "#0d7fd6", RFA: "#7d0606" }[nx[1]]; if (k) { c.fillStyle = k; c.fillRect(262, yy - 12.6, 76, 25.3); } if (nx[0]) A(usd(nx[0]), 330, yy + 3, 10.5, nx[1] === "PO" ? "#10240a" : "#fff", 400, "right"); else if (nx[1]) A(nx[1], 300, yy + 3, 10, "#fff", 700, "center"); rule(yy + 12.7); });
    } else if (n === 2) {
      if (PL.cba) { c.drawImage(PL.cba, 0, 32, 357, 488, 0, 152, 357, 488); c.fillStyle = "#101010"; c.fillRect(20, 303, 334, 77); var t = ["Everything salary-cap related in the 2023 Collective Bargaining Agreement,", "with the 2026-27 numbers: how the cap is set, the tax line and the two aprons,", "every exception, contract and trade rule, the luxury tax, the calendar, and", "where the " + (D.teamFull || "team") + " sit today. Written for the front office,", "the coaching staff and fans."]; t.forEach(function (l, i) { A(l, 23.5, 317 + i * 14.6, 9.6, "#dddbd5", 400, "left", 323); }); }
    } else {
      rr(c, 12, 160, 336, 28, 6); c.strokeStyle = gold(c, 160, 190); c.lineWidth = 1.4; c.stroke(); A("Open On/Off Lineup Network for " + (D.teamFull || ""), 180, 177.5, 10.2, GOLD, 700, "center", 310); pick(224); A("Player", 58, 276, 9.6, D.bright || col, 700); A("Pos", 118, 276, 9.6, D.bright || col, 700); var tot = 0; var M = R.slice().sort(function (a, b) { return (b.min || 0) - (a.min || 0); }).slice(0, 12); M.forEach(function (p) { tot += Math.round(p.min || 0); }); A("TOTAL MINUTES: " + tot + "/240", 214, 276, 8.6, "#ff5a5a", 700, "center"); A("MIN", 313, 276, 9.3, D.bright || col, 700, "right"); A("MPG", 345, 276, 9.3, D.bright || col, 700, "right");
      M.forEach(function (p, i) { var yy = 302 + i * 33.3; rule(yy - 17); c.fillStyle = "#55534e"; for (var z = 0; z < 6; z++) c.fillRect(13 + z % 2 * 3.5, yy - 5 + Math.floor(z / 2) * 4, 1.8, 1.8); face(p.img, 21, yy - 12, 27, 20); two(p.name, 58, yy, 9.3); A(p.pos || "", 118, yy + 3, 9.5, "#e8e6e0"); var m = +p.min || 0; rr(c, 144, yy - 2, 139, 4, 2); c.fillStyle = "#2c2c2c"; c.fill(); rr(c, 144, yy - 2, 139 * m / 48, 4, 2); c.fillStyle = D.deep; c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(144 + 139 * m / 48, yy, 4.6, 0, 7); c.fill(); A(String(Math.round(m)), 313, yy + 3, 10, "#fff", 700, "right"); A(m.toFixed(1), 345, yy + 3, 10, "#77746d", 400, "right"); });
    }
  }

  // ------------------------------------------------------------------ the reel
  // the camera over a half court in three dimensions: it follows the ball in low from the side, then swings up until the floor is the
  // flat chart. u: 0 (low) .. 1 (straight down, exactly half(CX, BASE, S)). side: 1 or -1
  function camera(u, side, C) {
    var e = io(u), th = (-90 - side * 152 * (1 - e)) * Math.PI / 180, ph = mix(5.5, 89.95, Math.pow(e, 1.15)) * Math.PI / 180, F = 1150, S = C.s * 10, rEnd = F / S, r = mix(50, rEnd, e), tg = [mix(0, 0, e), mix(13, (C.base - H / 2) / S, e), mix(8.5, 0, e)], sx0 = mix(W * (side > 0 ? 0.6 : 0.4), C.cx, e), sy0 = mix(H * 0.5, H / 2, e);
    var f = [-Math.cos(ph) * Math.cos(th), -Math.cos(ph) * Math.sin(th), -Math.sin(ph)], cam = [tg[0] - f[0] * r, tg[1] - f[1] * r, tg[2] - f[2] * r], rt = [-Math.sin(th), Math.cos(th), 0], up = [rt[1] * f[2] - rt[2] * f[1], rt[2] * f[0] - rt[0] * f[2], rt[0] * f[1] - rt[1] * f[0]];
    return function (x, y, z) { var a = [x - cam[0], y - cam[1], (z || 0) - cam[2]], q = a[0] * f[0] + a[1] * f[1] + a[2] * f[2]; if (q < 1) return null; return [sx0 + F * (a[0] * rt[0] + a[1] * rt[1] + a[2] * rt[2]) / q, sy0 - F * (a[0] * up[0] + a[1] * up[1] + a[2] * up[2]) / q, F / q]; };
  }
  // t: seconds since the clip started to leave. The ball flies in, the basket lights up, his spot is marked, the camera swings up
  function swoop(c, D, C, t, spot) {
    var side = spot[0] < 0 ? -1 : 1, X = camera((t - 0.5) / 1.3, side, C), line = function (pts, col, lw, dash) { c.strokeStyle = col; c.lineWidth = lw; if (dash) c.setLineDash(dash); c.beginPath(); var pen = false; pts.forEach(function (q) { var z = X(q[0], q[1], q[2]); if (!z) { pen = false; return; } if (pen) c.lineTo(z[0], z[1]); else c.moveTo(z[0], z[1]); pen = true; }); c.stroke(); if (dash) c.setLineDash([]); };
    var arc = function (cx2, cy2, R, a0, a1, z) { var o = []; for (var i = 0; i <= 60; i++) { var q = mix(a0, a1, i / 60); o.push([cx2 + R * Math.cos(q), cy2 + R * Math.sin(q), z || 0]); } return o; }, a3 = Math.acos(22 / 23.75), WL = "#fff", on = cl((t + 0.1) / 0.25), pole = 1 - cl((t - 1.35) / 0.35);
    c.save(); c.globalAlpha *= on; c.lineCap = "round"; c.lineJoin = "round"; var y3 = 5.25 + 23.75 * Math.sin(a3);
    line([[22, 0, 0], [22, y3, 0]].concat(arc(0, 5.25, 23.75, a3, Math.PI - a3), [[-22, y3, 0], [-22, 0, 0]]), WL, 3); line([[-8, 0, 0], [-8, 19, 0], [8, 19, 0], [8, 0, 0], [-8, 0, 0]], WL, 3); line(arc(0, 19, 6, 0, Math.PI), WL, 3); line(arc(0, 19, 6, Math.PI, 6.2832), WL, 3, [13, 11]); line(arc(0, 5.25, 4, 0, Math.PI), WL, 3); line([[-3, 4, 0], [3, 4, 0]], WL, 3);
    c.save(); c.globalAlpha *= pole; line([[-3, 4, 9.2], [3, 4, 9.2], [3, 4, 13], [-3, 4, 13], [-3, 4, 9.2]], WL, 3); c.shadowColor = "#ff7a2f"; c.shadowBlur = 12; line(arc(0, 5.25, 0.8, 0, 6.2832, 10), "#ff9138", 5); c.restore(); if (pole < 1) { c.save(); c.globalAlpha *= 1 - pole; line(arc(0, 5.25, 0.75, 0, 6.2832), WL, 2.6); c.restore(); }
    // the ball, and the light behind it
    var bx = spot[0], by = spot[1], far = Math.max(7, Math.hypot(bx, by - 5.25)), sx = bx, sy = by; if (Math.hypot(bx, by - 5.25) < 7) { sx = side * 6; sy = 10; } var q = cl((t + 0.15) / 0.78), peak = 13 + far * 0.16, B = function (v) { return [mix(sx, 0, v), mix(sy, 5.25, v), mix(7, 10, v) + 4 * (peak - 8.5) * v * (1 - v) * 0.62]; };
    if (q > 0 && q < 1) { for (var i = 0; i < 16; i++) { var v1 = q - 0.34 * (i + 1) / 16, v0 = q - 0.34 * i / 16; if (v1 < 0) break; var p0 = B(v0), p1 = B(v1), z0 = X(p0[0], p0[1], p0[2]), z1 = X(p1[0], p1[1], p1[2]); if (z0 && z1) { c.strokeStyle = "rgba(240,170,60," + (0.75 * (1 - i / 16)).toFixed(2) + ")"; c.lineWidth = 11 * (1 - i / 17); c.beginPath(); c.moveTo(z0[0], z0[1]); c.lineTo(z1[0], z1[1]); c.stroke(); } } var b = B(q), bz = X(b[0], b[1], b[2]); if (bz) ball(c, bz[0], bz[1], Math.max(8, bz[2] * 0.42)); }
    var h = (t - 0.63) / 0.7; if (h > 0 && h < 1) { var rz = X(0, 5.25, 10); if (rz) { c.strokeStyle = "rgba(240,200,110," + (0.8 * (1 - h)).toFixed(2) + ")"; c.lineWidth = 5 * (1 - h) + 1; c.beginPath(); c.arc(rz[0], rz[1], 20 + 90 * out3(h), 0, 7); c.stroke(); } }
    var m = (t - 0.72) / 0.25; if (m > 0) { var sp = X(bx, by, 0); if (sp) { c.save(); c.shadowColor = D.color; c.shadowBlur = 30; c.fillStyle = D.color; c.beginPath(); c.arc(sp[0], sp[1], mix(21, 12, cl((t - 0.5) / 1.3)) * back(m), 0, 7); c.fill(); c.shadowBlur = 0; c.strokeStyle = "#ffb52e"; c.lineWidth = 4; c.stroke(); c.restore(); } }
    c.restore();
  }
  function plan(D) {
    var S = [], plays = [], sea = D.sea || {}, g = D.g, col = D.color, who = D.who, shots = sea.shots || [], B = D.plays, best = B[0], live = windows(D);
    var no = function (k) { return !!(D.chartsOnly || D.has && !D.has[k]); };
    var add = function (d, f, x) { S.push(Object.assign({ d: d, f: f }, x || {})); };
    // a highlight: his film if there is some, filling the frame, else the shot drawn
    var play = function (slot, d, lines, x) {
      if (no(slot)) return;                                // (a video file without a clip for this spot)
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
    var CH = half(W / 2, 1056, 1.37), bs = best.shot, bp = CH.P(bs[3], bs[4]), SP = [bs[3] / 10, bs[4] / 10], OUT = 0.5;
    if (!no(0)) add(4.95, function (c, u, d) {
      var k = D.clip && D.clip(0, u, d), t = u - d + OUT, e = io(t / OUT);
      if (!k) flight(c, u, d, B[0], D); else if (t <= 0) film(c, k, 0, 0, W, H);
      else if (k.hole) { c.clearRect(0, 0, W, H); } else { bg(c); c.save(); c.globalAlpha = 1 - 0.9 * e; var z = 1 - 0.5 * e; c.translate(W / 2 + 130 * e, H / 2 + 60 * e); c.scale(z, z); c.translate(-W / 2, -H / 2); film(c, k, 0, 0, W, H); c.restore(); }
      if (t > 0) { c.save(); c.globalAlpha = cl(t / 0.2); swoop(c, D, CH, t, SP); c.restore(); }
    }, { slot: 0, out: OUT });
    // 2. LIVE AND HISTORIC SHOT CHARTS: the camera swings up from the play until the floor is the chart; every shot of the season
    // falls in, his is pointed at
    add(2.75, function (c, u) {
      bg(c); var t = u + (no(0) ? 0 : OUT), flat = t >= 1.8; if (flat) { courtLines(c, CH, 1, "#fff", 3); var kb = CH.P(-80, 0), kc = CH.P(80, 0); c.strokeStyle = "#fff"; c.lineWidth = 3; c.beginPath(); c.moveTo(kb[0], kb[1]); c.lineTo(kc[0], kc[1]); c.stroke(); }
      var n = shots.length, up = (t - 1.45) / 0.75 * n; c.save(); if (!flat) { var A = camera((t - 0.5) / 1.3, SP[0] < 0 ? -1 : 1, CH); }
      shots.forEach(function (s, i) { var order = (i * 7919) % n; if (order > up) return; var q = flat ? CH.P(s.x, s.y) : A(s.x / 10, s.y / 10, 0); if (!q) return; c.globalAlpha = cl((up - order) / (n * 0.1)) * 0.95; c.fillStyle = s.made ? col : "#8b8b8b"; c.beginPath(); c.arc(q[0], q[1], 4.7, 0, 7); c.fill(); }); c.restore();
      if (!flat) swoop(c, D, CH, t, SP); else { c.save(); c.shadowColor = col; c.shadowBlur = 18; c.fillStyle = col; c.beginPath(); c.arc(bp[0], bp[1], 12, 0, 7); c.fill(); c.shadowBlur = 0; c.strokeStyle = "#ffb52e"; c.lineWidth = 4; c.stroke(); c.restore(); }
      title(c, ["LIVE", "SHOT CHARTS"], 272, t - 1.6); header(c, D, 382, t - 1.7);
      card(c, bp[0] < W * 0.42 ? bp[0] + 2 : bp[0] - 380, bp[1] + 46, 384, [[(bs[5] ? "Make" : "Miss") + " \u00b7 " + (bs[6] === 3 ? "3PT" : "2PT") + ", " + Math.round(ftOf(bs[3], bs[4])) + " ft", 25, GOLD, 800], Object.assign([res(best), 23, "#fff", 600], { win: won(best) }), { h: 8, draw: function () {} }, [day(when(best)), 20, "#a5a29b", 500], [clockTxt(best), 20, "#a5a29b", 500]], t - 2.0, D, { hint: false });
    });
    // 3. the site itself: the home page, then down to the live windows
    var tick = function (c, y, x0, pill) {                     // (the score ticker, with this game)
      var w = pill ? 372 : 360; c.save(); for (var i = -1; i < 4; i++) { var x = x0 + i * w; if (x > W || x < -w) continue;
        if (pill) { rr(c, x, y - 22, 336, 44, 22); c.fillStyle = "#0d0c09"; c.fill(); c.strokeStyle = "#c99b2e"; c.lineWidth = 2; c.stroke(); } c.fillStyle = "rgba(255,255,255,.3)"; c.fillRect(x - 18, y - 12, 1.5, 24);
        var z = x + (pill ? 22 : 18); if (D.pics.logo.away) contain(c, D.pics.logo.away, z, y - 11, 22, 22); txt(c, g.away.tri + " " + g.away.score, z + 32, y + 7, 19, D.colors.away, 700, "left", ARIAL); txt(c, "\u2013", z + 112, y + 7, 19, "#8f8c85", 400, "left", ARIAL); txt(c, g.home.score + " " + g.home.tri, z + 132, y + 7, 19, D.colors.home, 700, "left", ARIAL); if (D.pics.logo.home) contain(c, D.pics.logo.home, z + 214, y - 11, 22, 22); if (g.final) txt(c, "FINAL", z + 250, y + 6, 15, "#ffb1a8", 700, "left", ARIAL); else { dot(c, z + 254, y); txt(c, "LIVE", z + 268, y + 6, 15, "#ffb1a8", 700, "left", ARIAL); } } c.restore();
    };
    var site = function (c, scroll, u) {
      c.fillStyle = "#0a0906"; c.fillRect(0, 0, W, H); if (!PL.home) return; c.save(); c.beginPath(); c.rect(0, 100, W, H); c.clip(); c.translate(0, 100 - scroll); c.drawImage(PL.home, 0, 0);
      c.fillStyle = "#0c0a06"; c.fillRect(0, 103, W, 44); tick(c, 125, 20 - u * 26, false); c.fillStyle = "#0a0906"; c.fillRect(0, 877, W, 52); tick(c, 903, -52 - u * 34, true);
      // (its two windows: the shot chart's side, and the card of the player the reel is of)
      c.fillStyle = "#0b0a07"; c.fillRect(0, 938, W, 640); var k = 0.605, b = live.box; [["chart", -45], [who.kind === "team" ? "teams" : "player", 339]].forEach(function (z) { c.save(); c.translate(z[1], 942); c.scale(k, k * 1.3); c.beginPath(); c.rect(0, 0, 606, 802); c.clip(); c.scale(1, 1 / 1.3); c.translate(-b[0], -b[1]); c.save(); c.scale(1, 1); live.by[z[0]](c, 0); c.restore(); c.restore(); }); c.restore();
    };
    var SCROLL = 744;
    add(2.15, function (c, u) {
      site(c, SCROLL * io((u - 1.02) / 0.85), u); bar(c);
      var a = 1 - cl((u - 1.62) / 0.28), q = cl(u / 0.25) * a; c.save(); var sh = c.createLinearGradient(0, 560, 0, 900); sh.addColorStop(0, "rgba(6,5,4,0)"); sh.addColorStop(0.35, "rgba(6,5,4," + 0.72 * q + ")"); sh.addColorStop(0.7, "rgba(6,5,4," + 0.72 * q + ")"); sh.addColorStop(1, "rgba(6,5,4,0)"); c.fillStyle = sh; c.fillRect(0, 560, W, 340); c.globalAlpha = a; title(c, ["LIVE GAME", "ANALYTICS"], 690, u + 0.12, 87); c.restore();
      var w0 = (u - 1.82) / 0.3; if (w0 > 0) { c.save(); c.globalAlpha = cl(w0 * 2); var z = mix(0.82, 1, out3(w0)); c.translate(W / 2, 860 - 60 * (1 - out3(w0))); c.scale(z, z); c.translate(-W / 2, -860); live[0](c, 0); c.restore(); }
    }, { fade: 0.14 });
    var scoreboard = function (c) {
      var q = c.createLinearGradient(60, 110, 660, 448); q.addColorStop(0, rgba(blend(D.colors.away, "#000", 0.55), 1)); q.addColorStop(1, rgba(blend(D.colors.home, "#000", 0.55), 1)); c.fillStyle = q; c.fillRect(60, 110, 600, 338);
      [["away", 190], ["home", 530]].forEach(function (z) { if (D.pics.logo[z[0]]) contain(c, D.pics.logo[z[0]], z[1] - 80, 150, 160, 160); txt(c, String(g[z[0]].score), z[1], 400, 76, "#fff", 800, "center"); }); txt(c, g.final ? "FINAL" : "LIVE", W / 2, 290, 26, GOLD, 800, "center");
    };
    // ...every live window in turn, one of his highlights playing above them
    var TOT = 8.95, each = (TOT - 0.28) / live.length, back0 = null;
    add(TOT, function (c, u, d) {
      // (the page they're on, dark behind them)
      if (!back0) { back0 = document.createElement("canvas"); back0.width = W; back0.height = H; var bc = back0.getContext("2d"); site(bc, SCROLL, 2.15); bc.fillStyle = "rgba(4,4,4,.8)"; bc.fillRect(0, 100, W, H); }
      var kk = D.clip && D.clip(1, u, d), i = Math.min(live.length - 1, Math.floor(u / each)), r = u - i * each, sl = i < live.length - 1 ? io((r - each + 0.2) / 0.2) : 0, top = out3(u / 0.25);
      c.drawImage(back0, 0, 0); c.save(); rr(c, 60, 110, 600, 338, 20); c.clip(); if (kk) film(c, kk, 60, 110, 600, 338); else scoreboard(c); c.restore();
      c.save(); c.beginPath(); c.rect(0, 449, W, H); c.clip(); var n = i === live.length - 1 ? d - i * each - 0.35 : each - 0.28; c.save(); c.translate(-sl * 660, 0); live[i](c, io(cl(r / n)) * 0.25 + cl(r / n) * 0.75); c.restore(); if (sl > 0) { c.save(); c.translate((1 - sl) * 660, 0); live[i + 1](c, 0); c.restore(); } c.restore(); bar(c);
    }, { slot: 1, box: [60, 110, 600, 338] });
    // 4. a pass; a flash; his passing web
    play(2, 2.8, ["LIVE TRACKING", "PASSING WEBS"]);
    add(2.3, function (c, u) {
      bg(c); title(c, ["LIVE TRACKING", "PASSING WEBS"], 328, 9); header(c, D, 437, 9); var C = half(W / 2, 996, 1.48), ps = (sea.passes || []).slice(0, 5); c.save(); c.globalAlpha = 0.72; courtLines(c, C, 1, "#fff", 2.4); c.restore();
      var me = C.P(0, 222), spots = [[-178, 262], [162, 248], [212, 158], [-78, 62], [14, 66]], mx = ps.reduce(function (m, p) { return Math.max(m, p.n); }, 1), k = io((u - 0.02) / 0.35), L2 = ps.slice().sort(function (a, b) { return b.n - a.n; }), hot = 2, O = [L2[3], L2[1], L2[0], L2[2], L2[4]];
      O.forEach(function (p, i) { if (!p) return; var q = C.P(spots[i][0], spots[i][1]), y = q[1] - 26; c.save(); c.lineCap = "butt"; c.strokeStyle = rgba(blend(col, "#06101e", 0.35), 0.95); c.lineWidth = 5 + 15 * Math.pow(p.n / mx, 1.5); c.beginPath(); c.moveTo(me[0], me[1] - 34); c.lineTo(mix(me[0], q[0], k), mix(me[1] - 34, y, k)); c.stroke(); c.restore(); });
      var mid = function (s, x, y, z, k2, w2) { c.font = w2 + " " + z + "px " + SANS; var hw = c.measureText(s).width / 2; x = Math.max(8 + hw, Math.min(W - 8 - hw, x)); txt(c, s, x, y, z, k2, w2, "center"); };
      O.forEach(function (p, i) { if (!p) return; var q = C.P(spots[i][0], spots[i][1]), a = cl((u - 0.25 - i * 0.04) / 0.25); c.save(); c.globalAlpha = a; head(c, p, q[0], q[1], 84); var f = p.name.split(" "), nm = p.name.length > 14 ? f[0][0] + ". " + f.slice(1).join(" ") : p.name; mid(nm, q[0], q[1] + 20, 17, "#fff", 800); mid(p.n + " passes received", q[0], q[1] + 38, 12.5, "#b9b6ae", 600); if (p.fga) { mid(p.fgm + "/" + p.fga + " \u2013 " + Math.round(100 * p.fgm / p.fga) + "%", q[0], q[1] + 54, 12.5, "#b9b6ae", 600); } mid((p.ast || 0) + " assists", q[0], q[1] + 70, 12.5, "#b9b6ae", 600); c.restore(); });
      head(c, { img: sea.passer && sea.passer.img || who.photo, name: who.last }, me[0], me[1], 106); mid(sea.passer ? sea.passer.name : who.name, me[0], me[1] + 28, 19, "#fff", 800);
      var h = O[hot]; if (h) {
        var hq = C.P(spots[hot][0], spots[hot][1]), by = sea.passer ? sea.passer.last : who.last, M = sea.mate && sea.mate.id === h.id ? sea.mate : null, Z = M && ZN.map(function (z) { return [z[0], z[1], M.z[z[1]] || [0, 0]]; }).sort(function (a, b) { return b[2][1] - a[2][1]; }), cx = hq[0] - 265, cy = hq[1] + 46;
        ring(c, mix(W / 2, hq[0] - 90, io(u / 0.7)), mix(900, hq[1] - 40, io(u / 0.7)), 19, u < 0.95 ? u * 3 : 0);
        var rows = [[h.name, 20, GOLD, 800]]; if (M) { rows.push(["Shoots most from the " + Z[0][0].toLowerCase(), 16.5, "#fff", 600]); rows.push(["(" + Math.round(100 * Z[0][2][1] / M.n) + "% of his shots)", 16.5, "#fff", 600]); } rows.push([h.n + " passes from " + by + " \u00b7 " + (h.ast || 0) + " assists", 15.5, "#a5a29b", 600]);
        if (M) rows.push({ h: 190, draw: function (c2, x, y, w) { zones(c2, x, y + 12, w, 172, M, Z[0][1], D); } }); card(c, cx, cy, 256, rows, u - 0.8, D);
      }
    }, { flash: 1 });
    // 5. a basket; the heat map, and the hexes slide in after it: the area it was scored from, pointed at on both
    play(3, 4.27, ["SHOT CHARTS FOR", "EVERY PLAYER"]);
    var s3 = B[3].shot, z3 = zone(s3[3], s3[4], s3[6]), HC = half(W / 2, 1050, 1.37), sp3 = HC.P(s3[3], s3[4]), zn = ZN.filter(function (q) { return q[1] === z3; })[0][0], heat = null, inZ = shots.filter(function (s) { return zone(s.x, s.y, s.v) === z3; }), zm = inZ.filter(function (s) { return s.made; }).length, lgZ = (sea.zones || {})[z3];
    var bars = function (mine, lg) { return { h: 58, draw: function (c, x, y, w) { [[who.last, mine, col], ["Lg avg", lg, "#bdb9af"]].forEach(function (q, i) { var yy = y + 18 + i * 25; txt(c, q[0], x, yy + 4, 16, "#cfcbc2", 600, "left", SANS, 74); c.fillStyle = "#2a2a28"; rr(c, x + 82, yy - 7, w - 82, 10, 5); c.fill(); if (q[1] != null) { c.fillStyle = q[2]; rr(c, x + 82, yy - 7, Math.max(6, (w - 82) * q[1]), 10, 5); c.fill(); } }); } }; };
    add(1.75, function (c, u) {
      bg(c); title(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 256, 9); header(c, D, 369, 9); if (!heat) heat = heatMap(shots, col); c.save(); c.globalAlpha = out3(u / 0.5); c.imageSmoothingEnabled = true; var a = HC.P(-250, 400), b = HC.P(250, 0); c.drawImage(heat, a[0], a[1], b[0] - a[0], b[1] - a[1]); c.restore(); courtLines(c, HC, 1, "#fff", 2.6);
      var h = cl((u - 0.28) / 0.22); if (h > 0) { c.save(); c.globalAlpha = h; blob(c, HC, z3); c.fillStyle = "rgba(255,255,255,.17)"; c.fill(); c.strokeStyle = "rgba(255,255,255,.65)"; c.lineWidth = 2; c.stroke(); c.restore(); ring(c, sp3[0], sp3[1], 12, u - 0.28); }
      card(c, sp3[0] - 130, Math.max(sp3[1] + 40, 800), 290, [[zn, 22, GOLD, 800], [zm + "/" + inZ.length + " \u00b7 " + Math.round(100 * zm / Math.max(1, inZ.length)) + "% FG", 20, "#fff", 600], bars(zm / Math.max(1, inZ.length), lgZ)], u - 0.42, D);
    });
    var hx = null; add(1.5, function (c, u) {
      bg(c); title(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 296, 9); header(c, D, 409, 9); courtLines(c, HC, 1, "#fff", 2.6); if (!hx) hx = hexes(shots, s3); hx.list.forEach(function (q, i) { var k = back((u - 0.02 - (i % 23) * 0.006) / 0.2); if (k <= 0) return; var p = HC.P(q.x, q.y); hex(c, p[0], p[1], (4 + 9.5 * Math.sqrt(q.n / hx.mx)) * k); c.fillStyle = rgba(blend("#4a4a4a", col, cl(q.m / q.n * 1.6 - 0.15)), 1); c.fill(); });
      var LP = { lc: [-196, 78], rc: [196, 78], lw: [-172, 292], tk: [0, 345], rw: [172, 292], lm: [-142, 160], rm: [142, 160], pt: [0, 112] }; ZN.forEach(function (q) { var L = shots.filter(function (s) { return zone(s.x, s.y, s.v) === q[1]; }), m = L.filter(function (s) { return s.made; }).length; if (!L.length) return; var p = HC.P(LP[q[1]][0], LP[q[1]][1]), lg = (sea.zones || {})[q[1]]; c.save(); c.shadowColor = "#000"; c.shadowBlur = 8; c.globalAlpha = cl((u - 0.08) / 0.2); txt(c, m + "/" + L.length, p[0], p[1], 19, "#fff", 800, "center"); txt(c, (100 * m / L.length).toFixed(1) + "%" + (lg ? " / " + (100 * lg).toFixed(1) + "%" : ""), p[0], p[1] + 22, 18, "#fff", 800, "center"); c.restore(); });
      (function () { var yL = HC.P(0, 0)[1] + 18, x0 = HC.P(-250, 0)[0] + 24, x1 = HC.P(250, 0)[0] - 24, pale = "#dcdad4"; c.save(); c.globalAlpha = cl((u - 0.1) / 0.2);
        txt(c, "\u2193 FG%", x0, yL, 16, pale, 600, "left"); [0, 0.5, 1].forEach(function (k, i) { hex(c, x0 + 66 + i * 15, yL - 6, 7); c.fillStyle = blend("#4a4a4a", col, k); c.fill(); }); txt(c, "\u2191 FG%", x0 + 108, yL, 16, pale, 600, "left");
        txt(c, "\u2191 FGA", x1, yL, 16, pale, 600, "right"); [4, 6.5, 9].forEach(function (k, i) { hex(c, x1 - 108 + i * 19, yL - 6, k); c.fillStyle = col; c.fill(); }); txt(c, "\u2193 FGA", x1 - 120, yL, 16, pale, 600, "right"); c.restore(); })();
      var hh = hx.hot; if (hh) { var p2 = HC.P(hh.x, hh.y); ring(c, p2[0], p2[1], 14, u - 0.32); card(c, p2[0] - 130, Math.max(p2[1] + 36, 850), 290, [[hh.m + "/" + hh.n + " \u00b7 " + Math.round(100 * hh.m / hh.n) + "%", 22, GOLD, 800], bars(hh.m / hh.n, lgZ)], u - 0.45, D); }
    }, { slide: 1 });
    // 6. another; the season's trend and its calendar, this game pointed at on both
    play(4, 4.3, ["TRACK ALL OF", "THE BEST GAMES"]);
    var log = sea.log && sea.log.length ? sea.log : [{ date: D.date, pts: who.pts || 0 }], gi = log.length - 1; log.forEach(function (x, i) { if (Math.abs(x.date - when(B[4])) < Math.abs(log[gi].date - when(B[4]))) gi = i; }); var gm = log[gi], mxP = Math.ceil(log.reduce(function (m, x) { return Math.max(m, x.pts); }, 10) / 5) * 5, mnP = Math.max(0, Math.floor(log.reduce(function (m, x) { return Math.min(m, x.pts); }, 99) / 5) * 5 - 5);
    var gameCard = function (long) { return [[gm.pts + " PTS", 25, GOLD, 800]].concat(long && gm.reb != null ? [[gm.pts + " PTS / " + gm.reb + " REB / " + gm.ast + " AST", 19, "#fff", 600]] : []).concat([Object.assign([res(B[4]), 20, "#fff", 600], { win: won(B[4]) }), [day(when(B[4])), 18, "#9a968c", 500]]); };
    add(1.65, function (c, u) {
      bg(c); title(c, ["TRACK ALL OF", "THE BEST GAMES"], 238, 9); header(c, D, 356, 9); var x0 = 74, x1 = W - 26, y0 = 1050, y1 = 520, PX = function (i) { return log.length < 2 ? (x0 + x1) / 2 : mix(x0, x1, i / (log.length - 1)); }, PY = function (v) { return mix(y0, y1, (v - mnP) / (mxP - mnP)); }, k = io((u + 0.05) / 0.4) * (log.length - 1);
      for (var v = mnP; v <= mxP; v += Math.max(5, Math.round((mxP - mnP) / 40) * 5)) txt(c, String(v), x0 - 18, PY(v) + 6, 16, "#d8d4ca", 600, "right"); var lm = -1; log.forEach(function (q, i) { if (q.date.getMonth() !== lm) { lm = q.date.getMonth(); if (PX(i) < x1 - 20) txt(c, MON[lm], PX(i), y0 + 36, 16, "#d8d4ca", 600, "center"); } }); c.save(); c.translate(22, (y0 + y1) / 2); c.rotate(-Math.PI / 2); txt(c, who.name + " \u2013 PTS (Points), " + who.season, 0, 0, 16, "#e8e4da", 700, "center"); c.restore();
      var ln = function (f, color, lw) { c.beginPath(); for (var i = 0; i <= Math.floor(k); i++) { var X = PX(i), Y = PY(f(i)); if (i) c.lineTo(X, Y); else c.moveTo(X, Y); } var fr = k - Math.floor(k), i0 = Math.floor(k); if (fr > 0 && log[i0 + 1]) c.lineTo(mix(PX(i0), PX(i0 + 1), fr), mix(PY(f(i0)), PY(f(i0 + 1)), fr)); c.strokeStyle = color; c.lineWidth = lw; c.lineJoin = "round"; c.stroke(); };
      ln(function (i) { return log[i].pts; }, col, 3); log.forEach(function (q, i) { if (i <= k) { c.fillStyle = col; c.beginPath(); c.arc(PX(i), PY(q.pts), 3.6, 0, 7); c.fill(); } }); if (log.length > 4) ln(function (i) { var a = log.slice(Math.max(0, i - 4), i + 1); return a.reduce(function (s, q) { return s + q.pts; }, 0) / a.length; }, "#fff", 2.6);
      if (log.length > 4) { rr(c, x0, 478, 150, 26, 4); c.strokeStyle = "#444"; c.lineWidth = 1.5; c.stroke(); c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.moveTo(x0 + 8, 491); c.lineTo(x0 + 34, 491); c.stroke(); txt(c, "5-game rolling avg", x0 + 40, 496, 12, "#ddd", 600); }
      var qx = PX(gi), qy = PY(gm.pts); ring(c, qx, qy, 11, u - 0.38, col); card(c, qx - 240, qy - 150 < 480 ? qy + 22 : qy - 150, 262, gameCard(false), u - 0.5, D);
    });
    add(1.6, function (c, u) {
      bg(c); title(c, ["TRACK ALL OF", "THE BEST GAMES"], 200, 9); header(c, D, 312, 9); var t0 = new Date(log[0].date); t0.setHours(12, 0, 0, 0); t0.setDate(t0.getDate() - (t0.getDay() + 6) % 7); var last = log[log.length - 1].date, wk = Math.max(6, Math.floor((last - t0) / 6048e5) + 1), x0 = 74, x1 = W - 76, y0 = 446, rh = 96, cw = (x1 - x0) / wk, hot = null; ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach(function (d, i) { txt(c, d, x0 - 12, y0 + i * rh + rh / 2 + 6, 16, "#d8d4ca", 600, "right"); });
      var lm = -1; for (var w = 0; w < wk; w++) { var dd = new Date(t0.getTime() + w * 6048e5); if (dd.getMonth() !== lm) { lm = dd.getMonth(); txt(c, MON[lm], x0 + w * cw + cw / 2, y0 + 7 * rh + 26, 16, "#d8d4ca", 600, "center"); } }
      log.forEach(function (q, i) { var wi = Math.floor((q.date - t0) / 6048e5 + 0.02), di = (q.date.getDay() + 6) % 7, k = cl((u + 0.04 - wi / wk * 0.14) / 0.12); c.globalAlpha = k; c.fillStyle = rgba(blend("#15181d", col, cl((q.pts - mnP) / (mxP - mnP)) * 0.95 + 0.05), 1); c.fillRect(x0 + wi * cw, y0 + di * rh, cw + 0.6, rh); if (i === gi) hot = [x0 + wi * cw, y0 + di * rh]; }); c.globalAlpha = 1;
      for (var s = 0; s <= 60; s++) { c.fillStyle = rgba(blend("#15181d", col, 1 - s / 60), 1); c.fillRect(W - 58, 660 + s * 4, 12, 5); } txt(c, String(mxP), W - 38, 668, 14, "#d8d4ca", 600); txt(c, String(mnP), W - 38, 904, 14, "#d8d4ca", 600);
      if (hot && u > 0.38) { c.save(); c.shadowColor = "#fff"; c.shadowBlur = 16; c.fillStyle = rgba(blend(col, "#ffffff", 0.45), 1); c.fillRect(hot[0], hot[1], cw, rh); c.restore(); card(c, hot[0] - 210, hot[1] - 150 < y0 ? hot[1] + rh + 6 : hot[1] - 150, 282, gameCard(true), u - 0.5, D); }
    }, { slide: 1 });
    // 7. the clutch play; a flash; the clutch clock and the radar
    play(5, 2.95, ["INCLUDING", "CLUTCH MOMENTS"]);
    var Q = sea.quarters || {}, qk = Math.min(4, B[5].per || 4);
    add(1.85, function (c, u) {
      bg(c); title(c, ["INCLUDING", "CLUTCH MOMENTS"], 172, 9); header(c, D, 284, 9); var cx = W / 2, cy = 830, R = 325, hand = -Math.PI / 2 + 6.2832 * io((u - 0.05) / 0.75) * 1; txt(c, who.name, cx, 444, 27, "#fff", 700, "center", "'DejaVu Serif', Georgia, serif"); var mx = 1; [1, 2, 3, 4].forEach(function (q) { if (Q[q]) mx = Math.max(mx, Q[q].pts); });
      [1, 2, 3, 4].forEach(function (q) { var a0 = -Math.PI / 2 + (q - 1) * Math.PI / 2, v = Q[q] || { pts: 0, fgp: 0, pm: 0 }, on = u > 0.85 || hand >= a0 && hand < a0 + Math.PI / 2, nx2 = [1, 2, 3, 4].filter(function (z) { return z !== qk && Q[z]; }).sort(function (x, y) { return Q[y].pts - Q[x].pts; })[0] === q, sel2 = q === qk && u > 0.85, mid = a0 + Math.PI / 4; c.save(); c.globalAlpha = u > 0.85 ? sel2 ? 1 : nx2 ? 0.5 : 0.13 : on ? 1 : 0.13; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, a0, a0 + Math.PI / 2); c.closePath(); c.fillStyle = sel2 ? "#7d7d7d" : rgba(blend("#0b0d10", col, 0.12 + 0.75 * Math.pow(v.pts / mx, 3)), 1); c.fill(); if (sel2) { c.strokeStyle = "#fff"; c.lineWidth = 3; c.shadowColor = "#fff"; c.shadowBlur = 14; c.stroke(); } c.restore(); var tx = cx + Math.cos(mid) * R * 0.56, ty = cy + Math.sin(mid) * R * 0.5, dim = sel2 || on && u <= 0.85 ? "#fff" : nx2 && u > 0.85 ? "#8f8b82" : "#55524c", sf = "'DejaVu Serif', Georgia, serif"; txt(c, v.pts.toFixed(1) + " pts", tx, ty - 26, 24, dim, 700, "center", sf); txt(c, (100 * v.fgp).toFixed(1) + "% FG", tx, ty + 6, 20, dim, 400, "center", sf); txt(c, (v.pm > 0 ? "+" : "") + v.pm.toFixed(1) + " +/-", tx, ty + 36, 20, dim, 400, "center", sf); txt(c, "Q" + q, cx + (q === 1 || q === 2 ? 1 : -1) * 268, cy + (q === 1 || q === 4 ? -1 : 1) * 268, 27, "#fff", 700, "center", sf); });
      c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = 5; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(hand) * (R - 14), cy + Math.sin(hand) * (R - 14)); c.stroke(); c.fillStyle = "#fff"; c.beginPath(); c.arc(cx, cy, 9, 0, 7); c.fill();
      var q0 = Q[qk]; if (q0) card(c, qk === 4 || qk === 3 ? cx + 12 : cx - 350, 548, 340, [["Q" + qk, 23, GOLD, 800], [q0.pts.toFixed(1) + " PTS \u00b7 " + Math.round(100 * q0.fgp) + "% FG \u00b7 " + (q0.pm > 0 ? "+" : "") + q0.pm.toFixed(1) + " +/-", 20, "#fff", 600], { h: 128, draw: function (c, x, y, w) { var G = q0.games || []; txt(c, "Q" + qk + " points, game by game", x, y + 22, 17, "#cfcbc2", 600); if (G.length < 2) return; var m = Math.max.apply(null, G) || 1; c.beginPath(); G.forEach(function (v, i) { var X = x + w * i / (G.length - 1), Y = y + 104 - 66 * v / m; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.strokeStyle = col; c.lineWidth = 2.6; c.stroke(); c.lineTo(x + w, y + 106); c.lineTo(x, y + 106); c.fillStyle = rgba(col, 0.22); c.fill(); c.setLineDash([5, 4]); c.strokeStyle = "#ddd"; c.lineWidth = 1.4; var av = y + 104 - 66 * (G.reduce(function (s, v) { return s + v; }, 0) / G.length) / m; c.beginPath(); c.moveTo(x, av); c.lineTo(x + w, av); c.stroke(); c.setLineDash([]); } }], u - 0.95, D);
    }, { flash: 1 });
    var rad = sea.radar || [], AX = [["Playmaking", -72], ["Scoring", 0], ["Efficiency", 72], ["Defense", 144], ["Rebounding", 216]];
    if (rad.length) add(1.4, function (c, u) {
      bg(c); title(c, ["INCLUDING", "CLUTCH MOMENTS"], 216, 9); header(c, D, 328, 9); var cx = W / 2 - 22, cy = 806, R = 312; c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1.8; [0.2, 0.4, 0.6, 0.8, 1].forEach(function (f) { c.beginPath(); c.arc(cx, cy, R * f, 0, 7); c.stroke(); }); [20, 40, 60, 80, 100].forEach(function (f) { txt(c, f + "th", cx + Math.cos(-0.36) * R * f / 100, cy + Math.sin(-0.36) * R * f / 100 + 4, 13, "#a9a59b", 600, "center"); }); var V = AX.map(function (a) { var r = rad.filter(function (x) { return x[0].toLowerCase() === a[0].toLowerCase(); })[0]; return r ? r[1] : 0.5; });
      c.beginPath(); AX.forEach(function (a, i) { var an = a[1] * Math.PI / 180, k = back((u + 0.02 - i * 0.02) / 0.25), v = R * Math.max(0.05, V[i]) * k, X = cx + Math.cos(an) * v, Y = cy + Math.sin(an) * v; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.closePath(); var dk = cl((u - 0.5) / 0.2); c.fillStyle = rgba(col, 0.38 - 0.25 * dk); c.fill(); c.strokeStyle = rgba(col, 1 - 0.68 * dk); c.lineWidth = 3.5; c.stroke();
      AX.forEach(function (a, i) { var an = a[1] * Math.PI / 180; c.strokeStyle = "rgba(255,255,255,.3)"; c.lineWidth = 1.6; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(an) * R, cy + Math.sin(an) * R); c.stroke(); txt(c, a[0], Math.max(66, Math.min(W - 48, cx + Math.cos(an) * (R + 30))), cy + Math.sin(an) * (R + 28) + 6, 19, "#fff", 700, "center"); }); if (u > 0.5) { c.save(); c.globalAlpha = cl((u - 0.5) / 0.15); c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, R, -0.62, 0.62); c.closePath(); c.fillStyle = rgba(blend(col, "#ffffff", 0.25), 0.5); c.fill(); c.restore(); }
      var dots = sea.dots || [], sc = sea.scoring || {}; card(c, W - 316, cy + 20, 300, [["Scoring \u00b7 " + (sc.v != null ? sc.v.toFixed(1) + " PTS" : ""), 20, GOLD, 800], [Math.round(100 * V[1]) + "th percentile", 18, GOLD, 700], ["Every player, one dot each", 17, "#fff", 500], { h: 74, draw: function (c, x, y, w) { var m = Math.max.apply(null, dots.concat([10])); dots.forEach(function (v, i) { c.fillStyle = "rgba(200,196,186,.5)"; c.beginPath(); c.arc(x + w * v / m, y + 34 + ((i * 37) % 26 - 13), 2.4, 0, 7); c.fill(); }); if (sc.v != null) { c.fillStyle = col; c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.arc(x + w * sc.v / m, y + 34, 7, 0, 7); c.fill(); c.stroke(); } txt(c, "0", x, y + 68, 13, "#9a968c", 600); txt(c, m.toFixed(1), x + w, y + 68, 13, "#9a968c", 600, "right"); } }], u - 0.58, D);
      var bb = sea.bbref, bk = bb ? out3((u - 0.35) / 0.4) : 0; if (bk > 0) {
        c.save(); c.globalAlpha = bk; c.translate(0, (1 - bk) * 20); var N = [["PER", bb[0], 1], ["WIN SHARES", bb[1], 1], ["BPM", bb[3], 1], ["VORP", bb[4], 1]].filter(function (q) { return q[1] != null; }), bw = (W - 80) / N.length;
        N.forEach(function (q, i) { var x = 40 + i * bw; rr(c, x + 6, 1152, bw - 12, 86, 14); c.fillStyle = "rgba(12,11,8,.9)"; c.fill(); c.strokeStyle = "rgba(212,175,55,.7)"; c.lineWidth = 2; c.stroke(); txt(c, (q[0] === "BPM" && q[1] > 0 ? "+" : "") + q[1].toFixed(q[2]), x + bw / 2, 1196, 32, "#fff", 800, "center"); txt(c, q[0], x + bw / 2, 1224, 15, GOLD, 700, "center"); });
        txt(c, "Stats: Basketball-Reference.com", W / 2, 1262, 17, "#a9a59b", 600, "center"); c.restore();
      }
    }, { slide: 1 });
    // 8. search by shots: the area drawn by hand, in the app; then what's in it; then the play itself
    var s6 = B[6].shot, rx = 74, ry = 34, SC = half(360, 1190, 1.213), pathAt = function (C, k, z) { var o = []; for (var i = 0; i <= 60 * k; i++) { var a = -1.7 + i / 60 * 6.2832, w = 1 + 0.12 * Math.sin(a * 2 + 1) + 0.08 * Math.cos(a * 3); o.push(C.P(s6[3] + Math.cos(a) * rx * w, s6[4] + Math.sin(a) * ry * w * 1.25)); } return o; }, inside = function (s) { var a = Math.atan2((s.y - s6[4]) / 1.25 / ry, (s.x - s6[3]) / rx), w = 1 + 0.12 * Math.sin(a * 2 + 1) + 0.08 * Math.cos(a * 3); return Math.hypot((s.y - s6[4]) / 1.25 / ry, (s.x - s6[3]) / rx) < w; };
    var trace = function (c, p) { c.beginPath(); p.forEach(function (q, i) { if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); };
    add(1.4, function (c, u) {
      if (PL.search) c.drawImage(PL.search, 0, 0, W, H); else { c.fillStyle = "#0b0b0b"; c.fillRect(0, 0, W, H); courtLines(c, SC, 1, "#777", 2, true); bar(c); }
      c.fillStyle = "#242424"; c.fillRect(58, 454, 200, 40); txt(c, who.season, 63, 484, 23, "#f2f2f2", 400, "left", ARIAL); c.fillStyle = "#0e0e0b"; c.fillRect(320, 752, 90, 22);
      var k = io((u - 0.08) / 0.82), p = pathAt(SC, k); trace(c, p); if (k >= 1) { c.closePath(); c.fillStyle = "rgba(233,190,75,.16)"; c.fill(); c.setLineDash([11, 7]); } c.strokeStyle = "#ffd873"; c.lineWidth = 5; c.lineCap = "round"; c.stroke(); c.setLineDash([]);
      if (k < 1 && p.length) { var q = p[p.length - 1]; c.fillStyle = "rgba(190,190,190,.45)"; c.strokeStyle = "rgba(240,240,240,.85)"; c.lineWidth = 3; c.beginPath(); c.arc(q[0], q[1], 28, 0, 7); c.fill(); c.stroke(); }
    }, { fade: 0.14 });
    add(1.7, function (c, u) {
      bg(c); var k = io((u + 0.1) / 0.5), sc = mix(1.0, 3.0, k), ctr = [mix(W / 2, W / 2 - s6[3] * sc, k), mix(1192, 760 + s6[4] * sc, k)], C = half(ctr[0], ctr[1], sc); c.save(); c.beginPath(); c.rect(0, 540, W, H); c.clip(); c.globalAlpha = 0.8; courtLines(c, C, 1, "#cfcfcf", 2.8); c.globalAlpha = 1; trace(c, pathAt(C, 1)); c.closePath(); c.fillStyle = "rgba(90,70,14,.5)"; c.fill();
      shots.forEach(function (s) { var q = C.P(s.x, s.y), ins = inside(s); if (q[0] < -9 || q[0] > W + 9 || q[1] < 540 || q[1] > H) return; c.globalAlpha = ins ? 1 : 0.22; if (s.made) { c.fillStyle = col; c.beginPath(); c.arc(q[0], q[1], ins ? 7.5 : 5, 0, 7); c.fill(); } else { c.strokeStyle = "#b9b9b9"; c.lineWidth = 2.8; c.beginPath(); c.moveTo(q[0] - 6, q[1] - 6); c.lineTo(q[0] + 6, q[1] + 6); c.moveTo(q[0] + 6, q[1] - 6); c.lineTo(q[0] - 6, q[1] + 6); c.stroke(); } }); c.globalAlpha = 1; trace(c, pathAt(C, 1)); c.closePath(); c.setLineDash([15, 10]); c.strokeStyle = GOLD; c.lineWidth = 4.5; c.stroke(); c.setLineDash([]); c.restore();
      title(c, ["SEARCH SHOTS BY", "AREA WITH DRAWING"], 305, u + 0.3, 48); header(c, D, 414, u + 0.3); var q6 = C.P(s6[3], s6[4]); ring(c, q6[0], q6[1], 13, u - 0.42, col); card(c, q6[0] - 250, q6[1] + 44, 356, [["Make \u00b7 " + (s6[6] === 3 ? "3PT" : "2PT") + ", " + Math.round(ftOf(s6[3], s6[4])) + " ft", 25, GOLD, 800], Object.assign([res(B[6]), 23, "#fff", 600], { win: won(B[6]) }), [day(when(B[6])), 20, "#9a968c", 500], [clockTxt(B[6]), 20, "#9a968c", 500]], u - 0.52, D, { hint: false });
    });
    play(6, 3, null, { flash: 1 });
    // 9. the lineups: two-man (the top eight), a play, then three, four and five
    var scale = function (c, y0, y1) { for (var i = 0; i < 100; i++) { c.fillStyle = netCol(20 - i * 0.4); c.fillRect(W - 82, mix(y0, y1, i / 100), 18, (y1 - y0) / 100 + 1); } [20, 10, 0, -10, -20].forEach(function (v) { txt(c, (v > 0 ? "" : "") + v, W - 58, mix(y0, y1, (20 - v) / 40) + 5, 14, "#d8d4ca", 600); }); c.save(); c.translate(W - 12, (y0 + y1) / 2); c.rotate(-Math.PI / 2); txt(c, "Net Rating", 0, 0, 15, "#d8d4ca", 700, "center"); c.restore(); };
    var tline = function (c, y, u) { var k = out3(u / 0.4), s = (D.teamFull || who.sub).toUpperCase() + " \u00b7 " + who.season; c.save(); c.globalAlpha = k; c.font = "700 25px " + SANS; var sp = 3.4, w = spacedW(c, s, sp); if (w > W - 110) { c.font = "700 " + 25 * (W - 110) / w + "px " + SANS; sp *= (W - 110) / w; w = spacedW(c, s, sp); } if (D.pics.logo[D.side]) contain(c, D.pics.logo[D.side], W / 2 - w / 2 - 36, y - 24, 30, 30); c.fillStyle = D.bright; spaced(c, s, W / 2, y, sp); c.restore(); };
    if ((sea.l2 || []).length) add(1.9, function (c, u) {
      bg(c); title(c, ["TWO-MAN LINEUPS"], 326, 9, 49); tline(c, 361, 9); var N = sea.top8 || [], cx = 318, cy = 700, R = 240, pos = {}; N.forEach(function (n, i) { var a = -Math.PI / 2 + i / N.length * 6.2832; pos[n.id] = [cx + Math.cos(a) * R, cy + Math.sin(a) * R * 1.06]; }); var L = sea.l2.filter(function (x) { return pos[x.ids[0]] && pos[x.ids[1]]; }), me = L.filter(function (x) { return who.kind === "team" || x.ids.indexOf(String(who.nba)) >= 0; }).sort(function (a, b) { return b.net * Math.sqrt(b.min) - a.net * Math.sqrt(a.min); })[0] || L[0], mm = L.reduce(function (m, x) { return Math.max(m, x.min); }, 1);
      L.forEach(function (x, i) { var a = pos[x.ids[0]], b = pos[x.ids[1]], k = io((u + 0.05 - i * 0.004) / 0.25), h = x === me && u > 0.45; c.save(); c.strokeStyle = netCol(x.net); c.globalAlpha = u > 0.45 && !h ? 0.6 : 0.95; c.lineWidth = h ? 9 : 1.2 + 3.6 * Math.pow(x.min / mm, 1.5); if (h) { c.shadowColor = netCol(x.net); c.shadowBlur = 24; } c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(mix(a[0], b[0], k), mix(a[1], b[1], k)); c.stroke(); c.restore(); }); N.forEach(function (n) { var q = pos[n.id], up = q[1] < cy - 150; head(c, n, q[0], q[1] + 24, 70); txt(c, n.last, q[0], up ? q[1] - 36 : q[1] + 44, 16, "#fff", 700, "center"); }); scale(c, 420, 980);
      if (me) { var a = pos[me.ids[0]], b = pos[me.ids[1]], nm = me.ids.map(function (id) { return (N.filter(function (n) { return n.id === id; })[0] || {}).name || ""; }); card(c, (a[0] + b[0]) / 2 - 130, (a[1] + b[1]) / 2 + 24, 324, [[nm[0] + " +", 22, GOLD, 800], [nm[1], 22, GOLD, 800], [(me.net > 0 ? "+" : "") + me.net.toFixed(1) + " Net Rating", 21, "#fff", 600], [Math.round(me.min) + " min together", 19, "#cfcbc2", 500]], u - 0.55, D, { hint: false }); }
    });
    play(7, 2.15);
    [["THREE-MAN LINEUPS", "l3", 3], ["FOUR-MAN LINEUPS", "l4", 4], ["FIVE-MAN LINEUPS", "l5", 5]].forEach(function (z, zi) {
      var L = (sea[z[1]] || [])[0]; if (!L) return;
      add([1.85, 1.55, 1.6][zi], function (c, u) {
        bg(c); var ty = [354, 322, 330][zi]; title(c, [z[0]], ty, 9, 49); tline(c, ty + 36, 9); var n = z[2], cx = 330, cy = n === 3 ? 760 : 720, R = n === 3 ? 262 : 252, P = L.ids.map(function (id, i) { var a = -Math.PI / 2 + i / n * 6.2832; return [cx + Math.cos(a) * R * 1.03, cy + Math.sin(a) * R]; }), pair = function (a, b) { var x = (sea.l2 || []).filter(function (q) { return q.ids.indexOf(a) >= 0 && q.ids.indexOf(b) >= 0; })[0]; return x ? x.net : L.net; };
        P.forEach(function (p, i) { var q = P[(i + 1) % n], k = io((u + 0.06 - i * 0.02) / 0.2); c.strokeStyle = netCol(pair(L.ids[i], L.ids[(i + 1) % n])); c.lineWidth = 5; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(mix(p[0], q[0], k), mix(p[1], q[1], k)); c.stroke(); }); txt(c, (L.net > 0 ? "+" : "") + L.net.toFixed(1), cx, cy + (n === 3 ? 26 : 6), 40, "#fff", 800, "center"); txt(c, "Net Rating", cx, cy + (n === 3 ? 60 : 40), 17, "#9a968c", 600, "center"); txt(c, Math.round(L.min) + " min", cx, cy + (n === 3 ? 84 : 64), 16, "#77736b", 600, "center");
        P.forEach(function (p, i) { var m = (sea.byId || {})[L.ids[i]] || { name: L.names[i], last: String(L.names[i]).split(" ").slice(-1)[0] }; head(c, m, p[0], p[1] + 42, n === 3 ? 130 : 104); txt(c, m.last, p[0], p[1] + 66, 19, "#fff", 700, "center"); }); scale(c, 440, 990);
        var star = Math.max(0, L.ids.indexOf(String(who.nba))), oth = L.ids.filter(function (x, i) { return i !== star; }).map(function (id) { return { id: id, v: pair(L.ids[star], id), n: ((sea.byId || {})[id] || {}).name || L.names[L.ids.indexOf(id)] }; }).sort(function (a, b) { return b.v - a.v; }), sg = function (v) { return (v > 0 ? "+" : "") + v.toFixed(1); };
        if (oth.length > 1) card(c, P[star][0] - 156, P[star][1] + 82, 330, [[((sea.byId || {})[L.ids[star]] || {}).name || L.names[star], 21, GOLD, 800], ["Best with " + oth[0].n + " (" + sg(oth[0].v) + ") \u00b7", 18, "#a5a29b", 500], ["worst with " + oth[oth.length - 1].n + " (" + sg(oth[oth.length - 1].v) + ")", 18, "#a5a29b", 500]], u - 0.4, D);
      }, zi ? { slide: 1 } : { flash: 1 });
    });
    // 10. AND SO MUCH MORE: four pages of the dashboard at once
    var PG = [0, 1, 2, 3].map(function () { return null; });
    add(2.5, function (c, u, d) {
      c.fillStyle = "#060606"; c.fillRect(0, 0, W, H);
      for (var n = 0; n < 4; n++) {
        if (!PG[n]) { PG[n] = document.createElement("canvas"); PG[n].width = 720; PG[n].height = 1280; var pc = PG[n].getContext("2d"); pc.scale(2, 2); page(pc, D, n); }
        var e = out3((u - 0.02 - n * 0.05) / 0.34), x = (n % 2) * 360, y = Math.floor(n / 2) * 640; c.save(); c.globalAlpha = cl(e * 1.6); c.beginPath(); c.rect(x, y, 360, 640); c.clip(); c.drawImage(PG[n], x + (n % 2 ? 1 : -1) * 120 * (1 - e), y + (n > 1 ? 1 : -1) * 90 * (1 - e), 360, 640); c.restore();
      }
      var l = out3((u - 0.1) / 0.35); c.save(); c.shadowColor = "#e0a82e"; c.shadowBlur = 18; var lg = c.createLinearGradient(0, 0, 0, H); lg.addColorStop(0, "#d99a25"); lg.addColorStop(0.5, "#fff3b8"); lg.addColorStop(1, "#d99a25"); c.fillStyle = lg; c.fillRect(357, 640 - 640 * l, 6, 1280 * l); c.fillStyle = "#e8b83c"; c.fillRect(360 - 360 * l, 637, 720 * l, 6); c.restore();
      var gg = c.createLinearGradient(0, 540, 0, 740), k = cl((u - 0.1) / 0.3); gg.addColorStop(0, "rgba(0,0,0,0)"); gg.addColorStop(0.5, "rgba(0,0,0," + 0.5 * k + ")"); gg.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = gg; c.fillRect(0, 540, W, 200); title(c, ["AND SO", "MUCH MORE"], 617, u - 0.1, 68);
    }, { fade: 0.14 });
    // 11. the coin spins to its face, a glint crosses it; the site and the Instagram under it: the Kyrie reel's own ending
    add(3.9, function (c, u) {
      bg(c); var f = u * 30, n = f < 24 ? Math.floor(f) : f < 43 ? 23 : f < 55 ? 24 + Math.floor(f - 43) : 23; if (PL.coin) c.drawImage(PL.coin, n % 6 * 360, Math.floor(n / 6) * 336, 360, 336, 60, 230, 600, 560); else if (D.pics.coin) c.drawImage(D.pics.coin, W / 2 - 236, 288, 472, 472);
      if (PL.tail) [[0, 0, 82, 1.1], [82, 82, 88, 1.25]].forEach(function (q) { var a = out3((u - q[3]) / 0.35); if (a <= 0) return; c.save(); c.globalAlpha = a; c.drawImage(PL.tail, 0, q[0], W, q[2], 0, 800 + q[1] + (1 - a) * 16, W, q[2]); c.restore(); });
      var av = out3((u - 1.55) / 0.35); if (av > 0) { c.save(); c.globalAlpha = av; c.translate(0, (1 - av) * 16); c.strokeStyle = "rgba(212,175,55,.45)"; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2 - 150, 1004); c.lineTo(W / 2 + 150, 1004); c.stroke(); title(c, ["NOW AVAILABLE ON"], 1058, 9, 34); title(c, ["THE APP STORE"], 1112, 9, 46); title(c, ["& GOOGLE PLAY"], 1168, 9, 46); c.restore(); }
    }, { fade: 0.14 });

    var total = 0, starts = S.map(function (s) { var t = total; total += s.d; return t; });
    S.forEach(function (s, i) { if (s.slot != null) plays.push({ scene: i, slot: s.slot, at: starts[i], dur: s.d, out: s.out || 0, box: s.box || [0, 0, W, H] }); });
    function frame(c, t) {
      t = Math.max(0, Math.min(total - 0.001, t)); var i = S.length - 1; while (i > 0 && t < starts[i]) i--; var u = t - starts[i], s = S[i], nx = S[i + 1];
      c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip();
      // a slide: the next chart pushes this one off to the left
      if (s.slide && u < 0.2) { var k = io(0.5 + u / 0.4); c.save(); c.translate((1 - k) * W, 0); s.f(c, u, s.d); c.restore(); c.save(); c.translate(-k * W, 0); S[i - 1].f(c, S[i - 1].d + u, S[i - 1].d); c.restore(); }
      else if (nx && nx.slide && u > s.d - 0.2) { var k2 = io((u - s.d + 0.2) / 0.4); c.save(); c.translate(-k2 * W, 0); s.f(c, u, s.d); c.restore(); c.save(); c.translate((1 - k2) * W, 0); nx.f(c, 0, nx.d); c.restore(); }
      else s.f(c, u, s.d);
      // a dissolve: the picture before, fading away over this one
      if (s.fade && u < s.fade && i) { c.save(); c.globalAlpha = 1 - u / s.fade; var pv = S[i - 1]; if (pv.slot == null) pv.f(c, pv.d - 0.001, pv.d); c.restore(); }
      // a flash: cream, as if a camera went off
      var fl = s.flash ? 1 - cl(u / 0.3) : 0; if (nx && nx.flash) fl = Math.max(fl, cl((u - s.d + 0.1) / 0.1)); if (fl > 0) { c.fillStyle = "rgba(246,226,170," + (0.96 * fl).toFixed(3) + ")"; c.fillRect(0, 0, W, H); }
      c.restore();
    }
    frame.wall = wallOf; frame.total = total; frame.starts = starts; frame.plays = plays;
    return frame;
  }
  function head(c, p, x, y, w) { if (p && p.img) { var h = w * 0.73; cover(c, p.img, x - w / 2, y - h, w, h, true); } else { c.fillStyle = "#1c1c1e"; c.strokeStyle = GOLD; c.lineWidth = 2.5; c.beginPath(); c.arc(x, y - w * 0.36, w * 0.33, 0, 7); c.fill(); c.stroke(); txt(c, String(p && p.name || "").split(" ").map(function (q) { return q[0] || ""; }).slice(0, 2).join(""), x, y - w * 0.28, w * 0.26, "#fff", 800, "center"); } }
  function netCol(v) { var k = cl((v + 20) / 40), S = [[178, 18, 36], [222, 90, 42], [236, 183, 74], [231, 222, 120], [120, 190, 92], [14, 112, 62]], i = Math.min(4, Math.floor(k * 5)), f = k * 5 - i; return "rgb(" + S[i].map(function (a, j) { return Math.round(mix(a, S[i + 1][j], f)); }).join(",") + ")"; }
  // where a teammate shoots from, small: each area of the half court, lighter the more he shoots there; hot: his favorite, outlined
  function zones(c, x0, y0, w, h, M, hot, D) {
    var cw = 125, ch = Math.round(cw * h / w), cv = document.createElement("canvas"); cv.width = cw; cv.height = ch; var g = cv.getContext("2d"), im = g.createImageData(cw, ch), col = rgb(D.bright || D.color), mx = 0.01, sh = {}, P = {}; ZN.forEach(function (z) { sh[z[1]] = (M.z[z[1]] || [0, 0])[1] / Math.max(1, M.n); mx = Math.max(mx, sh[z[1]]); });
    var at = function (i, j) { var x = (i / cw - 0.5) * 500, y = (1 - j / ch) * 500 * ch / cw; return zone(x, y, Math.hypot(x, y - 52.5) > 237.5 || Math.abs(x) > 220 && y < 142 ? 3 : 2); };
    for (var j = 0; j < ch; j++) for (var i = 0; i < cw; i++) { var z = at(i, j), k = 0.14 + 0.62 * sh[z] / mx, edge = at(i + 1, j) !== z || at(i, j + 1) !== z, q = blend("#121212", col, edge ? 0.02 : k), o = (j * cw + i) * 4; im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = 255; (P[z] = P[z] || [0, 0, 0]); P[z][0] += i; P[z][1] += j; P[z][2]++; } g.putImageData(im, 0, 0);
    c.save(); rr(c, x0, y0, w, h, 4); c.clip(); c.drawImage(cv, x0, y0, w, h); c.restore(); c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1.2; rr(c, x0, y0, w, h, 4); c.stroke();
    Object.keys(P).forEach(function (z) { var p = P[z], s = M.z[z] || [0, 0], X = x0 + p[0] / p[2] / cw * w, Y = y0 + p[1] / p[2] / ch * h; if (!s[1]) return; if (z === "lc") X = x0 + 15; if (z === "rc") X = x0 + w - 15; txt(c, Math.round(100 * sh[z]) + "%", X, Y + 2, z === hot ? 15 : 12.5, "#fff", 800, "center"); txt(c, s[0] + "/" + s[1], X, Y + 14, 8.5, "#dcdad4", 600, "center"); });
  }
  function heatMap(shots, col) {
    var w = 100, h = 80, a = new Float32Array(w * h), cv = document.createElement("canvas"), mx = 0; cv.width = w; cv.height = h; var g = cv.getContext("2d"), im = g.createImageData(w, h), c = rgb(col);
    shots.forEach(function (s) { var x = (s.x + 250) / 5, y = (400 - s.y) / 5; for (var j = -24; j <= 24; j++) for (var i = -24; i <= 24; i++) { var X = Math.round(x + i), Y = Math.round(y + j); if (X >= 0 && Y >= 0 && X < w && Y < h) a[Y * w + X] += Math.exp(-(i * i + j * j) / 150); } });
    for (var i = 0; i < a.length; i++) { a[i] = Math.pow(a[i], 0.5); mx = Math.max(mx, a[i]); } for (i = 0; i < a.length; i++) { var v = Math.min(1, 0.16 + a[i] / mx * 0.9), q = blend(c, [255, 255, 255], Math.max(0, v - 0.8) * 0.6), ex = Math.min(1, (i % w) / 7, (w - 1 - i % w) / 7, Math.floor(i / w) / 9); im.data[i * 4] = q[0]; im.data[i * 4 + 1] = q[1]; im.data[i * 4 + 2] = q[2]; im.data[i * 4 + 3] = 205 * v * ex; } g.putImageData(im, 0, 0); return cv;
  }
  function blob(c, C, z) { var B = { pt: [0, 95, 118, 110], lm: [-130, 135, 88, 118], rm: [130, 135, 88, 118], tk: [0, 325, 120, 60], lw: [-175, 275, 92, 92], rw: [175, 275, 92, 92], lc: [-232, 68, 30, 82], rc: [232, 68, 30, 82] }[z]; c.beginPath(); for (var i = 0; i <= 40; i++) { var a = i / 40 * 6.2832, w = 1 + 0.09 * Math.sin(3 * a + 1) + 0.05 * Math.cos(2 * a), p = C.P(B[0] + B[2] * Math.cos(a) * w, Math.max(0, B[1] + B[3] * Math.sin(a) * w)); if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); } c.closePath(); }
  function hexes(shots, s0) { var R = 14, dx = R * Math.sqrt(3), dy = R * 1.5, M = {}; shots.forEach(function (s) { if (s.y > 400) return; var r = Math.round(s.y / dy), q = Math.round((s.x - (r % 2 ? dx / 2 : 0)) / dx), k = q + "," + r, o = M[k] || (M[k] = { x: q * dx + (r % 2 ? dx / 2 : 0), y: r * dy, n: 0, m: 0 }); o.n++; if (s.made) o.m++; }); var L = Object.keys(M).map(function (k) { return M[k]; }), mx = L.reduce(function (m, q) { return Math.max(m, q.n); }, 1), hot = null, bd = 1e9; L.forEach(function (q) { var d = Math.hypot(q.x - s0[3], q.y - s0[4]) - (q.n > 1 ? 6 : 0); if (q.m && d < bd) { bd = d; hot = q; } }); return { list: L, mx: Math.max(3, mx * 0.6), hot: hot }; }
  function hex(c, x, y, r) { r = Math.min(r, 19); c.beginPath(); for (var i = 0; i < 6; i++) { var a = Math.PI / 6 + i * Math.PI / 3; if (i) c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); else c.moveTo(x + r * Math.cos(a), y + r * Math.sin(a)); } c.closePath(); }
  function first() { return [{ slot: 0, dur: 4.95, box: [0, 0, W, H] }, { slot: 1, dur: 8.95, box: [60, 110, 600, 338] }]; }
  window.BAReelScenes = { first: first, plan: plan, fonts: fonts, zone: zone, ftOf: ftOf };
})();
