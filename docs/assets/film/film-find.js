/* Bradley Analytics Film Room: finding the court by itself (runs in the film worker, film-worker.js).

   Nobody calibrates a highlight video, so the tracker has to know the floor on its own: without it, a fan in a green
   shirt and a referee look as much like players as the players do. This finds the court's painted lines in the picture
   and works out the camera that would see them that way:

     1. lines(): every pixel's "how much is this a painted line, and which way does it run" (the picture's second
        derivatives, eight directions, evened out so the busy stands don't outshout the floor)
     2. search(): a game camera is always up in the stands at midcourt, turning and zooming. So a view is five numbers:
        the spot on the floor it's centred on, how wide it's zoomed, and how far back and how high it stands. Some
        thousands of views are tried; the court's lines (sidelines, lanes, circles, arcs), drawn as each would see them,
        are scored by how many land on a real line running the same way
     3. refine(): the best few are nudged until the drawn lines sit on the real ones; the camera's own place in the
        building is learned as the video goes, and held
     4. follow(): from then on, one small correction a frame, carried by the camera's motion

   No court found (a close-up, a replay from the baseline, a commercial, a studio) means just that: nothing is drawn.

   Court feet, as everywhere in the Film Room: centre (0, 0), x along the length, y across (+y: the camera's side). */
(function (root) {
  "use strict";
  var W = 640, NB = 8;
  // the same maths, compiled (film-fast.js): several times quicker. FN: which picture's lines its memory holds
  var FA = root.BAFast || null, FN = 0, FP = null, FH = 0;
  function mem(p, n) { return new Float32Array(FA.memory.buffer, p, n); }
  function court(P) { if (FP === P && FH === FA.memory.buffer.byteLength) return; FP = P; FH = FA.memory.buffer.byteLength; var a = mem(FA.points(), P.length * 5); for (var i = 0; i < P.length; i++) for (var j = 0; j < 5; j++) a[i * 5 + j] = P[i][j]; }
  function fastLines(rgba, h, people, top) {
    var y0 = Math.max(0, Math.min(h - 40, (top || 0) | 0) & ~3), at = FA.room(h); if (!at) { FA = null; return lines(rgba, h, people, top); }
    FP = null; new Uint8Array(FA.memory.buffer, at, W * h * 4).set(rgba); var n = Math.min(400, (people || []).length), o = mem(FA.out(), 4 * n + 4); for (var i = 0; i < n; i++) for (var j = 0; j < 4; j++) o[i * 4 + j] = people[i][j];
    FA.lines(h, n, y0); return { w: W, h: h, cw: W >> 2, ch: h >> 2, top: y0, fast: ++FN, q: false };
  }
  function mine(L, P) { if (L.fast !== FN) throw new Error("another picture's lines"); court(P); return true; }

  // ------------------------------------------------------------------ the lines of the court, as points with directions
  function model(C) {
    var P = [], X = C.L / 2, Y = C.W / 2, id = 0;
    function seg(x1, y1, x2, y2, w, step) {
      var n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / (step || 2))), dx = (x2 - x1) / n, dy = (y2 - y1) / n, l = Math.hypot(dx, dy);
      for (var i = 0; i <= n; i++) P.push([x1 + dx * i, y1 + dy * i, dx / l, dy / l, w, id]);
      id++;
    }
    function arc(cx, cy, r, a0, a1, w) {
      var n = Math.max(6, Math.round(Math.abs(a1 - a0) * r / 1.6));
      for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a), -Math.sin(a), Math.cos(a), w, id]); }
      id++;
    }
    seg(-X, -Y, X, -Y, 1.2); seg(-X, Y, X, Y, 1.0); seg(0, -Y, 0, Y, 1);
    arc(0, 0, 6, 0, Math.PI * 2, 0.5);
    [-1, 1].forEach(function (s) {
      var bx = s * (X - C.rimIn), ft = s * (X - 19), lw = C.lane / 2, ax = Math.sqrt(C.three * C.three - C.corner * C.corner), t = Math.asin(C.corner / C.three);
      seg(s * X, -Y, s * X, Y, 1.2);
      seg(s * X, -lw, ft, -lw, 1.3, 1.5); seg(s * X, lw, ft, lw, 1.3, 1.5); seg(ft, -lw, ft, lw, 1.3, 1.5);
      seg(s * X, -C.corner, bx - s * ax, -C.corner, 1.1); seg(s * X, C.corner, bx - s * ax, C.corner, 1.1);
      if (s > 0) arc(bx, 0, C.three, Math.PI - t, Math.PI + t, 1.2); else arc(bx, 0, C.three, -t, t, 1.2);
      if (s > 0) arc(ft, 0, 6, Math.PI / 2, Math.PI * 1.5, 0.8); else arc(ft, 0, 6, -Math.PI / 2, Math.PI / 2, 0.8);
    });
    return P;
  }

  // ------------------------------------------------------------------ the picture's lines
  function blur(a, w, h, r, y0) {                              // box blur, twice (near enough a bell)
    var o = new Float32Array(a.length), n = 2 * r + 1, x, y, s;
    for (var pass = 0; pass < 2; pass++) {
      for (y = y0 || 0; y < h; y++) { s = 0; var q = y * w; for (x = -r; x <= r; x++) s += a[q + Math.max(0, Math.min(w - 1, x))]; for (x = 0; x < w; x++) { o[q + x] = s / n; s += a[q + Math.min(w - 1, x + r + 1)] - a[q + Math.max(0, x - r)]; } }
      for (x = 0; x < w; x++) { s = 0; for (y = -r; y <= r; y++) s += o[Math.max(0, Math.min(h - 1, y)) * w + x]; for (y = 0; y < h; y++) { a[y * w + x] = s / n; s += o[Math.min(h - 1, y + r + 1) * w + x] - o[Math.max(0, y - r) * w + x]; } }
    }
    return a;
  }
  // rgba: a W x h picture. people: boxes in its own pixels (their edges aren't the floor's).
  // top: the first row worth looking at (once the court's found, the stands above it are skipped).
  function lines(rgba, h, people, top) {
    if (FA) return fastLines(rgba, h, people, top);
    var w = W, n = w * h, G = new Float32Array(n), i, j, x, y, b, y0 = Math.max(0, Math.min(h - 40, (top || 0) | 0) & ~3);
    for (i = y0 * w, j = i * 4; i < n; i++, j += 4) G[i] = 0.35 * rgba[j] + 0.5 * rgba[j + 1] + 0.15 * rgba[j + 2];
    var g = new Float32Array(n);
    for (y = y0 + 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; g[i] = (4 * G[i] + 2 * (G[i - 1] + G[i + 1] + G[i - w] + G[i + w]) + G[i - w - 1] + G[i - w + 1] + G[i + w - 1] + G[i + w + 1]) * 0.0625; }
    var S = new Float32Array(n), D = new Uint8Array(n), TB = NB / Math.PI;
    for (y = y0 + 3; y < h - 3; y++) for (x = 3; x < w - 3; x++) {
      i = y * w + x; var c = g[i], l = g[i - 1], r = g[i + 1], u = g[i - w], d = g[i + w];
      var xx = g[i - 2] + g[i + 2] - 2 * c, yy = g[i - 2 * w] + g[i + 2 * w] - 2 * c, gx = r - l, gy = d - u;
      if (xx * xx + yy * yy + gx * gx + gy * gy < 20) { S[i] = Math.abs(gx) * 0.4; continue; }          // (plain floor)
      var xy = (g[i - 2 * w - 2] + g[i + 2 * w + 2] - g[i - 2 * w + 2] - g[i + 2 * w - 2]) * 0.25;
      // a thin line: a strong bend across it, little along it
      var tr = (xx + yy) / 2, df = Math.sqrt((xx - yy) * (xx - yy) / 4 + xy * xy), l1 = tr - df, l2 = tr + df, neg = Math.abs(l1) > Math.abs(l2), big = neg ? l1 : l2, oth = neg ? l2 : l1;
      var rid = Math.max(0, Math.abs(big) - 1.6 * Math.abs(oth)), an;
      // (a bright line counts more than a dark one: nearly every court's lines are white)
      if (big > 0) rid *= 0.55;
      var ed = 0.42 * Math.sqrt(gx * gx + gy * gy);
      if (rid >= ed) { an = 0.5 * Math.atan2(2 * xy, xx - yy); if (!neg) an += Math.PI / 2; } else an = Math.atan2(gy, gx) + Math.PI / 2;
      S[i] = Math.min(60, Math.max(rid, ed)); if (an < 0) an += Math.PI; if (an >= Math.PI) an -= Math.PI; D[i] = (an * TB + 0.5 | 0) % NB;
    }
    var mask = new Uint8Array(n);
    (people || []).forEach(function (p) { var x1 = Math.max(0, Math.floor(p[0]) - 2), x2 = Math.min(w, Math.ceil(p[2]) + 2), y1 = Math.max(0, Math.floor(p[1]) - 2), y2 = Math.min(h, Math.ceil(p[3]) + 2); for (var yy2 = y1; yy2 < y2; yy2++) for (var xx2 = x1; xx2 < x2; xx2++) mask[yy2 * w + xx2] = 1; });
    var E = Float32Array.from(S); blur(E, w, h, 9, y0);
    var fine = [], raw = [];
    for (b = 0; b < NB; b++) { fine.push(new Float32Array(n)); raw.push(new Float32Array(0)); }
    // each line with a soft shoulder three pixels wide, so a near miss still pulls the right way; and a little in the
    // directions next to its own
    var KS = [[0, 1], [1, 0.8], [-1, 0.8], [w, 0.8], [-w, 0.8], [2, 0.5], [-2, 0.5], [2 * w, 0.5], [-2 * w, 0.5], [3, 0.25], [-3, 0.25], [3 * w, 0.25], [-3 * w, 0.25]];
    var KO = KS.map(function (k) { return k[0]; }), KV = KS.map(function (k) { return k[1]; });
    for (y = Math.max(4, y0 + 4); y < h - 4; y++) for (x = 4; x < w - 4; x++) {
      i = y * w + x; if (S[i] < 3 || mask[i]) continue;
      var v = Math.min(1, S[i] / (E[i] * 2.2 + 7)); if (v < 0.12) continue; b = D[i];
      var f0 = fine[b], f1 = fine[(b + 1) % NB], f2 = fine[(b + NB - 1) % NB];
      for (j = 0; j < 13; j++) { var q = i + KO[j], vv = v * KV[j]; if (f0[q] < vv) f0[q] = vv; vv *= 0.6; if (f1[q] < vv) f1[q] = vv; if (f2[q] < vv) f2[q] = vv; }
    }
    var L = { w: w, h: h, fine: fine, cw: w >> 2, ch: h >> 2, mask: mask, top: y0 }, co = null;
    // the quarter-size maps the search starts on (only made when there's a search)
    Object.defineProperty(L, "coarse", { get: function () {
      if (co) return co; co = [];
      for (var b = 0; b < NB; b++) {
        var cw = L.cw, ch = L.ch, cc = new Float32Array(cw * ch), f = fine[b], x, y, q;
        for (y = 0; y < ch * 4; y++) for (x = 0; x < cw * 4; x++) { q = (y >> 2) * cw + (x >> 2); var vv = f[y * w + x]; if (vv > cc[q]) cc[q] = vv; }
        co.push(cc);
      }
      return co;
    } });
    return L;
  }

  // ------------------------------------------------------------------ a view of the court
  // v = [gx, gy, span, back, up, side, roll]: looking at floor point (gx, gy), `span` feet across the picture there, from
  // `side` feet along and `back` feet out from midcourt, `up` feet high. -> the floor-to-picture homography (row-major 3x3)
  function homog(v, w, h) {
    var gx = v[0], gy = v[1], cx = v[5], cy = v[3], cz = v[4];
    var fx = gx - cx, fy = gy - cy, fz = -cz, d = Math.sqrt(fx * fx + fy * fy + fz * fz); fx /= d; fy /= d; fz /= d;
    var f = w * d / v[2];
    // right = across the picture (level), down = down the picture. (court y points toward the camera: x right, y down, z up)
    var rx = -fy, ry = fx, rl = Math.hypot(rx, ry); rx /= rl; ry /= rl;
    // (forward x right, with z up: the picture's downward direction)
    var dx = fz * ry * -1, dy = fz * rx, dz = -(fx * ry * -1 + fy * rx);
    // make sure it points down in the world
    if (dz > 0) { dx = -dx; dy = -dy; dz = -dz; }
    if (v[6]) { var cr = Math.cos(v[6]), sr = Math.sin(v[6]), ax = rx * cr + dx * sr, ay = ry * cr + dy * sr, az = dz * sr, bx = dx * cr - rx * sr, by = dy * cr - ry * sr, bz = dz * cr; rx = ax; ry = ay; var rz = az; dx = bx; dy = by; dz = bz; } else rz = 0;
    var u0 = w / 2, v0 = h / 2;
    var r = [rx, ry, -(rx * cx + ry * cy + rz * cz)], q = [dx, dy, -(dx * cx + dy * cy + dz * cz)], z = [fx, fy, -(fx * cx + fy * cy + fz * cz)];
    return [f * r[0] + u0 * z[0], f * r[1] + u0 * z[1], f * r[2] + u0 * z[2], f * q[0] + v0 * z[0], f * q[1] + v0 * z[1], f * q[2] + v0 * z[2], z[0], z[1], z[2]];
  }
  // where a point in the air (X, Y feet, Z feet up) is in the picture, seen as v; and how many pixels a foot is there
  function point(v, w, h, X, Y, Z) {
    var H = homog(v, w, h), c = [v[5], v[3], v[4]], z0 = H[6] * X + H[7] * Y + H[8];
    // (lifting a point by Z is sliding it away along the line from the camera: the floor point the camera sees behind it)
    var k = c[2] / Math.max(1, c[2] - Z), x2 = c[0] + (X - c[0]) * k, y2 = c[1] + (Y - c[1]) * k, z = H[6] * x2 + H[7] * y2 + H[8];
    return z > 1 ? [(H[0] * x2 + H[1] * y2 + H[2]) / z, (H[3] * x2 + H[4] * y2 + H[5]) / z, w * Math.hypot(v[0] - c[0], v[1] - c[1], c[2]) / v[2] / Math.max(1, z0)] : null;
  }
  var KD = Math.PI / NB;
  // how well the court, seen this way, lies on the picture's lines (0..1), counting each line on its own too
  function scoreAt(P, v, L) { if (!L.fast) return score(P, homog(v, L.w, L.h), L, false, 1); mine(L, P); mem(FA.out(), 7).set(v); return FA.score1(P.length, L.h, 0, 1); }
  function score(P, H, L, coarse, step, detail) {
    var s = 0, ws = 0, w = L.w, h = L.h, k = coarse ? 0.25 : 1, mw = coarse ? L.cw : w, maps = coarse ? L.coarse : L.fine, per = detail ? {} : null, tot = 0;
    for (var i = 0; i < P.length; i += step) {
      var p = P[i], X = p[0], Y = p[1], z = H[6] * X + H[7] * Y + H[8]; tot += p[4];
      if (z <= 1) continue;
      var x = (H[0] * X + H[1] * Y + H[2]) / z, y = (H[3] * X + H[4] * Y + H[5]) / z;
      if (x < 6 || y < 6 || x > w - 7 || y > h - 7) continue;
      var xi = x + 0.5 | 0, yi = y + 0.5 | 0;
      if (L.mask[yi * w + xi]) continue;
      var dx = ((H[0] - x * H[6]) * p[2] + (H[1] - x * H[7]) * p[3]), dy = ((H[3] - y * H[6]) * p[2] + (H[4] - y * H[7]) * p[3]);
      // (the line's direction, 0..180 degrees, by a quick formula good to a twentieth of a degree)
      var ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy, mn = ax < ay ? ax : ay, mx = ax < ay ? ay : ax, t = mx ? mn / mx : 0, t2 = t * t, a = ((-0.0464964749 * t2 + 0.15931422) * t2 - 0.327622764) * t2 * t + t; if (ay > ax) a = 1.57079637 - a; if ((dx < 0) !== (dy < 0) && dx && dy) a = Math.PI - a; var b = (a / KD + 0.5 | 0) % NB;
      var val = maps[b][(y * k | 0) * mw + (x * k | 0)];
      s += p[4] * val; ws += p[4];
      if (per) { var q = per[p[5]] || (per[p[5]] = [0, 0]); q[0] += val; q[1]++; }
    }
    if (detail) return { s: ws ? s / ws : 0, seen: ws / tot, per: per };
    // (a view that shows hardly any lines can't be told apart from chance)
    return ws / tot < 0.12 ? 0 : s / ws - 0.03 * Math.max(0, 0.3 - ws / tot) * 10;
  }

  function refine(P, v, L, prior, wide) {
    if (L.fast) { mine(L, P); var o = mem(FA.out(), 11); o.set(v); o[7] = prior ? prior.back : 0; o[8] = prior ? prior.up : 0; o[9] = prior ? prior.side : 0; o[10] = prior ? prior.sd : 0; var fs = FA.refine(P.length, L.h, wide ? 1 : 0); return { v: Array.from(mem(FA.out(), 7)), s: fs }; }
    // coordinate search with shrinking steps (the score is bumpy: no derivatives)
    var st = wide ? [2.4, 2.0, 0.045 * v[2], 4, 2.2, 1.5, 0.006] : [0.8, 0.7, 0.014 * v[2], prior ? 0.6 : 1.5, prior ? 0.35 : 0.9, prior ? 0.4 : 0.8, 0.002];
    var pen = function (x) {
      var e = 0;
      if (prior) { e += Math.pow((x[3] - prior.back) / prior.sd, 2) + Math.pow((x[4] - prior.up) / (prior.sd * 0.5), 2) + Math.pow((x[5] - prior.side) / prior.sd, 2); }
      else { e += Math.pow((x[3] - 92) / 30, 2) * 0.5 + Math.pow((x[4] - 34) / 14, 2) * 0.5 + Math.pow(x[5] / 9, 2); }
      return 0.012 * e + 0.004 * Math.pow(x[6] / 0.01, 2);
    };
    var f = function (x) { return score(P, homog(x, L.w, L.h), L, false, 1) - pen(x); };
    var best = v.slice(), bs = f(best), n = 0;
    for (var round = 0; round < (wide ? 7 : 5); round++) {
      var any = true, it = 0;
      while (any && it++ < 5) {
        any = false;
        for (var d = 0; d < 7; d++) for (var sg = -1; sg <= 1; sg += 2) {
          var x = best.slice(); x[d] += sg * st[d]; n++;
          var s = f(x); if (s > bs + 1e-5) { bs = s; best = x; any = true; }
        }
        // (together: a pan with its zoom, and the depth pair -- narrow valleys one step at a time can't cross)
        for (var c = 0; c < 6; c++) { x = best.slice(); var sgn = c & 1 ? 1 : -1; if (c < 2) { x[1] += sgn * st[1]; x[2] -= sgn * st[2]; } else if (c < 4) { x[3] += sgn * st[3]; x[4] += sgn * st[4]; } else { x[1] += sgn * st[1]; x[4] += sgn * st[4]; } s = f(x); if (s > bs + 1e-5) { bs = s; best = x; any = true; } }
      }
      st = st.map(function (q) { return q * 0.5; });
    }
    return { v: best, s: score(P, homog(best, L.w, L.h), L, false, 1) };
  }

  function search(P, L, prior, near) {
    var cams = prior ? [[prior.back, prior.up, prior.side]] : [[74, 24, 0], [74, 36, 0], [96, 27, 0], [92, 40, 0], [112, 36, 0], [112, 48, 0], [135, 50, 0]];
    var H0 = [], top = [];
    if (L.fast) {
      mine(L, P); if (L.q !== true) { FA.quarter(L.h); L.q = true; }
      cams.forEach(function (c) {
        mem(FA.out(), 9).set([c[0], c[1], c[2], near ? near[2] * 0.8 : 34, near ? near[2] * 1.26 : 100, near ? near[0] - 13 : -42, near ? near[0] + 13 : 42, near ? near[1] - 6 : -28, near ? near[1] + 6 : 14]);
        var n = FA.grid(P.length, L.h), o = mem(FA.out(), n * 4), cut = top.length >= 160 ? top[159].s : 0;
        for (var i = 3; i < n * 4; i += 4) if (o[i] > cut) top.push({ v: [o[i - 3], o[i - 2], o[i - 1], c[0], c[1], c[2], 0], s: o[i] });
        top.sort(function (a, b) { return b.s - a.s; }); if (top.length > 160) top.length = 160;
      });
    } else cams.forEach(function (c) {
      for (var span = near ? near[2] * 0.8 : 34; span < (near ? near[2] * 1.26 : 100); span *= 1.075) for (var gx = near ? near[0] - 13 : -42; gx <= (near ? near[0] + 13 : 42); gx += span / 26) for (var gy = near ? near[1] - 6 : -28; gy <= (near ? near[1] + 6 : 14); gy += span / 30) {
        var v = [gx, gy, span, c[0], c[1], c[2], 0], s = score(P, homog(v, L.w, L.h), L, true, 4);
        if (top.length < 160 || s > top[top.length - 1].s) { top.push({ v: v, s: s }); if (top.length > 700) { top.sort(function (a, b) { return b.s - a.s; }); top.length = 160; } }
      }
    });
    void H0;
    top.sort(function (a, b) { return b.s - a.s; });
    // the best few that differ from each other, then nudged into place
    var pick = [];
    top.forEach(function (t) { if (pick.length < 26 && !pick.some(function (q) { return Math.abs(q.v[0] - t.v[0]) < 3 && Math.abs(q.v[1] - t.v[1]) < 3 && Math.abs(q.v[2] / t.v[2] - 1) < 0.07; })) pick.push(t); });
    var res = pick.map(function (t) { return refine(P, t.v, L, prior, true); }).sort(function (a, b) { return b.s - a.s; });
    return { best: res[0] || null, next: res.filter(function (r) { return Math.abs(r.v[0] - res[0].v[0]) > 6 || Math.abs(r.v[2] / res[0].v[2] - 1) > 0.2; })[0] || null, all: res };
  }

  // ------------------------------------------------------------------ the finder, frame by frame
  function Finder(C) { this.C = C || { L: 94, W: 50, rimIn: 5.25, lane: 16, three: 23.75, corner: 22 }; this.P = model(this.C); this.v = null; this.s = 0; this.bad = 0; this.prior = null; this.cams = []; this.tries = 0; this.ok = 0; }
  Finder.prototype.GOOD = 0.5; Finder.prototype.KEEP = 0.4;
  Finder.prototype.reset = function () { this.v = null; this.s = 0; this.bad = 0; this.ok = 0; this.tries = 0; this.usual = 0; };
  Finder.prototype.forget = function () { this.reset(); this.prior = null; this.cams = []; };
  // The coach clicked a few spots of the court on one picture: the camera that sees them there. Every gym's camera stands
  // somewhere else (a corner, a balcony, behind a basket), so its place comes from the clicks alone; from then on the lines
  // are followed from that place, all game. pairs: [[x, y] in this picture's pixels (W wide), [X, Y] feet]. -> { v, err }
  function solve(pairs, w, h) {
    var res = function (v) { var H = homog(v, w, h), o = []; pairs.forEach(function (p) { var X = p[1][0], Y = p[1][1], z = H[6] * X + H[7] * Y + H[8]; if (!(z > 1)) { o.push(400, 400); return; } o.push((H[0] * X + H[1] * Y + H[2]) / z - p[0][0], (H[3] * X + H[4] * Y + H[5]) / z - p[0][1]); });
      o.push((v[4] - 18) * 0.05, v[6] * 60, Math.max(0, 5 - v[4]) * 20, Math.max(0, v[4] - 70) * 2, Math.max(0, Math.hypot(v[3], v[5]) - 170)); return o; };
    var sq = function (r) { return r.reduce(function (s, q) { return s + q * q; }, 0); }, best = null, mx = 0, my = 0; pairs.forEach(function (p) { mx += p[1][0] / pairs.length; my += p[1][1] / pairs.length; });
    [[45, 0], [75, 0], [110, 0], [45, 35], [45, -35], [-45, 0], [-80, 0], [0, 70], [0, -70], [40, 60], [40, -60], [-40, 60], [-40, -60]].forEach(function (c) { [35, 70].forEach(function (sp) {
      var v = [mx, my, sp, c[0], 16, c[1], 0], e = res(v), E = sq(e), lam = 1e-2, D = [0.05, 0.05, 0.1, 0.1, 0.1, 0.1, 1e-4];
      for (var it = 0; it < 60; it++) {
        var J = D.map(function (d, j) { var x = v.slice(); x[j] += d; return res(x).map(function (q, i) { return (q - e[i]) / d; }); }), A = [], b = [], i, j, k;
        for (i = 0; i < 7; i++) { A.push([]); for (j = 0; j < 7; j++) { var s2 = 0; for (k = 0; k < e.length; k++) s2 += J[i][k] * J[j][k]; A[i].push(s2); } var g = 0; for (k = 0; k < e.length; k++) g += J[i][k] * e[k]; b.push(-g); }
        var M = A.map(function (row, q) { var o = row.slice(); o[q] += lam * (row[q] + 1e-9); o.push(b[q]); return o; }), bad = false;
        for (i = 0; i < 7 && !bad; i++) { var pv = i; for (j = i + 1; j < 7; j++) if (Math.abs(M[j][i]) > Math.abs(M[pv][i])) pv = j; if (Math.abs(M[pv][i]) < 1e-14) { bad = true; break; } var t = M[i]; M[i] = M[pv]; M[pv] = t; for (j = 0; j < 7; j++) if (j !== i) { var f = M[j][i] / M[i][i]; for (k = i; k < 8; k++) M[j][k] -= f * M[i][k]; } }
        if (bad) break; var x2 = v.map(function (q, z) { return q + M[z][7] / M[z][z]; }); if (x2[4] < 3) x2[4] = 3; if (x2[2] < 6) x2[2] = 6;
        var e2 = res(x2), E2 = sq(e2); if (E2 < E) { var gain = E - E2; v = x2; e = e2; E = E2; lam *= 0.35; if (gain < 1e-6) break; } else { lam *= 5; if (lam > 1e8) break; }
      }
      if (isFinite(E) && (!best || E < best.E)) best = { v: v, E: E };
    }); });
    if (!best) return null; var ee = res(best.v).slice(0, pairs.length * 2); return { v: best.v, err: Math.sqrt(sq(ee) / pairs.length) };
  }
  // hold on to a camera that was shown (clicked), even where the gym's lines are faint: its place is known for good
  Finder.prototype.place = function (v, L, fixed) {
    this.prior = { back: v[3], up: v[4], side: v[5], sd: 5 }; this.trust = true; this.fixed = !!fixed;
    var r = L ? refine(this.P, v, L, this.prior, true) : { v: v, s: 0 }, s0 = L ? scoreAt(this.P, v, L) : 0;
    if (r.s < s0 + 0.02) r = { v: v, s: s0 };
    this.v = r.v; this.s = r.s; this.bad = 0; this.tries = 0; this.usual = Math.max(0.2, r.s); this.prior = { back: r.v[3], up: r.v[4], side: r.v[5], sd: 3 }; this.locked = true;
    if (this.fixed) this.still = r.v.slice();
    return r;
  };
  // where the court's far side is in the picture: nothing above it needs looking at
  Finder.prototype.top = function (h) { if (!this.v || this.s < 0.5) return 0; var H = homog(this.v, W, h), Y = -this.C.W / 2, m = h; for (var x = -this.C.L / 2; x <= this.C.L / 2; x += 8) { var z = H[6] * x + H[7] * Y + H[8], u = (H[0] * x + H[1] * Y + H[2]) / z, v = (H[3] * x + H[4] * Y + H[5]) / z; if (z > 1 && u > -20 && u < W + 20) m = Math.min(m, v); } return Math.max(0, m - 34); };
  // L: lines() of this frame. motion: the picture's own motion since the last (an affine in this picture's pixels) or null.
  // -> { H: floor feet -> picture (W x h pixels), s } or null
  Finder.prototype.step = function (L, cut, moved) {
    if (this.still) { this.s = scoreAt(this.P, this.still, L); this.v = this.still; return { H: homog(this.still, L.w, L.h), s: Math.max(0.5, this.s) }; }   // (a camera on a tripod: it never moves)
    if (cut && !this.trust) this.reset();
    if (this.v) {
      var from = moved ? this.shift(moved, L) : this.v, r = refine(this.P, from, L, this.prior, false), usual = this.usual || 0.6;
      // (sitting on the lines less well than it has been: a fast pan got ahead of it -- a wider look, then a fresh one)
      if (r.s < 0.86 * usual) { var r2 = refine(this.P, from, L, this.prior, true); if (r2.s > r.s) r = r2; }
      if (r.s < 0.74 * usual) { var g2 = search(this.P, L, this.prior, from).best; if (g2 && g2.s > r.s + 0.03) r = g2; }
      if (r.s >= this.KEEP) { this.v = r.v; this.s = r.s; this.bad = 0; this.ok++; this.usual = this.usual ? 0.94 * this.usual + 0.06 * r.s : r.s; this.learn(); return { H: homog(r.v, L.w, L.h), s: r.s }; }
      // (a camera the coach placed: carried by the picture's own motion over the faint stretches, and looked for again from its place)
      if (this.trust) {
        this.bad++; if (r.s < 0.6 * usual && this.bad % 6 === 5) { var g3 = search(this.P, L, this.prior).best; if (g3 && g3.s > r.s + 0.08 && g3.s > 0.75 * usual) { this.v = g3.v; this.s = g3.s; this.bad = 0; return { H: homog(g3.v, L.w, L.h), s: g3.s }; } }
        this.v = r.s > 0.7 * usual ? r.v : from; this.s = r.s; if (r.s > 0.8 * usual) this.usual = 0.97 * usual + 0.03 * r.s;
        if (this.bad < 90) return { H: homog(this.v, L.w, L.h), s: Math.max(0.41, r.s), weak: true };
      } else if (++this.bad <= 3) { this.s = r.s; this.v = from; return { H: homog(from, L.w, L.h), s: r.s, weak: true }; }
      this.reset(); return null;
    }
    // (nothing found a few times running -- a commercial, a close-up: look again only now and then)
    this.tries++; if (this.tries > 3 && this.tries % 5) return null;
    var g = search(this.P, L, this.prior), b = g.best;
    if ((!b || b.s < this.GOOD) && this.prior) { g = search(this.P, L, null); b = g.best; }
    this.last = g;
    if (!b || b.s < this.GOOD || (g.next && b.s - g.next.s < 0.035)) return null;
    this.v = b.v; this.s = b.s; this.bad = 0; this.tries = 0;
    return { H: homog(b.v, L.w, L.h), s: b.s };
  };
  // the picture changed all at once: a cut, or only a fast swing of the camera? The court looked for where the swing was
  // taking it, and around. -> { v, s } when it's there (no cut), else null
  Finder.prototype.chase = function (L, dt, from) {
    var v = (from || this.v); if (!v) return null; var w = this.vel || [0, 0, 0], q = v.slice(), k = Math.min(0.5, dt || 0.1); q[0] += w[0] * k; q[1] += w[1] * k; q[2] *= Math.exp(w[2] * k);
    var g = search(this.P, L, this.prior || { back: v[3], up: v[4], side: v[5], sd: 4 }, q).best; if (g && g.s >= Math.max(0.47, 0.72 * (this.usual || 0.6))) return g;
    g = search(this.P, L, this.prior || { back: v[3], up: v[4], side: v[5], sd: 4 }, v).best; return g && g.s >= Math.max(0.47, 0.72 * (this.usual || 0.6)) ? g : null;
  };
  // the picture moved: the same view, looking where the middle of the picture now is
  Finder.prototype.shift = function (M, L) {
    var H = homog(this.v, L.w, L.h), I = inv(H), v = this.v.slice(), det = M[0] * M[4] - M[1] * M[3]; if (!I || !(det > 0.2)) return v;
    // where this frame's centre was in the last one
    var bx = L.w / 2 - M[2], by = L.h / 2 - M[5], ox = (M[4] * bx - M[1] * by) / det, oy = (-M[3] * bx + M[0] * by) / det;
    var z = I[6] * ox + I[7] * oy + I[8]; v[0] = (I[0] * ox + I[1] * oy + I[2]) / z; v[1] = (I[3] * ox + I[4] * oy + I[5]) / z; v[2] = v[2] / Math.sqrt(det);
    return v;
  };
  Finder.prototype.learn = function () {                  // the camera's place in the building: the middle of what's been found
    if (this.locked) return;
    if (this.ok < 3 || this.s < 0.4) return;
    this.cams.push([this.v[3], this.v[4], this.v[5]]); if (this.cams.length > 60) this.cams.shift();
    if (this.cams.length < 8) return;
    var med = function (a) { a.sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }, c = this.cams;
    this.prior = { back: med(c.map(function (q) { return q[0]; })), up: med(c.map(function (q) { return q[1]; })), side: med(c.map(function (q) { return q[2]; })), sd: c.length > 30 ? 2.5 : 6 };
  };
  function inv(m) {
    var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8], A = e * i - f * h, B = -(d * i - f * g), Q = d * h - e * g, det = a * A + b * B + c * Q;
    return det ? [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, Q / det, -(a * h - b * g) / det, (a * e - b * d) / det] : null;
  }
  // ------------------------------------------------------------------ the lens
  // A wide-angle camera (an action camera on a tripod, a gym's own camera) bends the floor's straight lines. One number l
  // says how much; straight = c + (p - c)(1 + l) / (1 + l r2), r2 = (|p - c| / R)^2, R half the picture's width: the sides stay
  // where they are, the rest is unbent around them. A mapping with a lens carries it after its nine numbers: [l, cx, cy, R, 1].
  function unbend(l, cx, cy, R, x, y) { var a = (x - cx) / R, b = (y - cy) / R, s = (1 + l) / (1 + l * (a * a + b * b)); return [cx + a * s * R, cy + b * s * R]; }
  function bend(l, cx, cy, R, x, y) {
    var a = (x - cx) / R / (1 + l), b = (y - cy) / R / (1 + l), u = Math.hypot(a, b); if (u < 1e-6 || !l) return [x, y];
    var q = 1 - 4 * l * u * u, d = (1 - Math.sqrt(Math.max(0, q))) / (2 * l * u); return [cx + a / u * d * R, cy + b / u * d * R];
  }
  function toFloor(H, x, y) { if (H.length > 9) { var q = unbend(H[9], H[10], H[11], H[12], x, y); x = q[0]; y = q[1]; } var w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; }
  // how bent: every long, smooth edge in the picture (the floor's lines, beams, walls) is followed; the lens that makes most of
  // them straight is the one. d: RGBA, w x h. -> l (0: an ordinary lens)
  function lens(d, w, h) {
    var n = w * h, g = new Float32Array(n), t = new Float32Array(n), i, x, y;
    for (i = 0; i < n; i++) g[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    for (var ps = 0; ps < 2; ps++) {
      for (y = 0; y < h; y++) for (x = 1, i = y * w + 1; x < w - 1; x++, i++) t[i] = (g[i - 1] + 2 * g[i] + g[i + 1]) / 4;
      for (y = 1; y < h - 1; y++) for (x = 1, i = y * w + 1; x < w - 1; x++, i++) g[i] = (t[i - w] + 2 * t[i] + t[i + w]) / 4;
    }
    var gx = new Float32Array(n), gy = new Float32Array(n), m = new Float32Array(n), on = new Uint8Array(n), seeds = [];
    for (y = 3; y < h - 3; y++) for (x = 3, i = y * w + 3; x < w - 3; x++, i++) { gx[i] = (2 * (g[i + 1] - g[i - 1]) + g[i + 1 - w] - g[i - 1 - w] + g[i + 1 + w] - g[i - 1 + w]) / 8; gy[i] = (2 * (g[i + w] - g[i - w]) + g[i + w - 1] - g[i - w - 1] + g[i + w + 1] - g[i - w + 1]) / 8; m[i] = Math.hypot(gx[i], gy[i]); }
    for (y = 4; y < h - 4; y++) for (x = 4, i = y * w + 4; x < w - 4; x++, i++) {
      if (m[i] < 3) continue; var hz = Math.abs(gx[i]) > Math.abs(gy[i]), sg = gx[i] * gy[i] > 0 ? 1 : -1, r = Math.min(Math.abs(gx[i]), Math.abs(gy[i])) / Math.max(Math.abs(gx[i]), Math.abs(gy[i]));
      var o1 = r > 0.41 ? 1 + sg * w : hz ? 1 : w; if (m[i] >= m[i - o1] && m[i] > m[i + o1]) { on[i] = 1; if (m[i] > 7) seeds.push(i); }
    }
    seeds.sort(function (a, b) { return m[b] - m[a]; });
    var walk = function (i0, s) {
      var out = [], x = i0 % w, y = (i0 / w) | 0, dx = -gy[i0] / m[i0] * s, dy = gx[i0] / m[i0] * s;
      for (;;) {
        var hit = -1, st, k, o; for (st = 1; st < 4 && hit < 0; st++) for (k = 0; k < 3; k++) { o = k === 2 ? -1 : k; var qx = Math.round(x + dx * st - dy * o), qy = Math.round(y + dy * st + dx * o); if (qx < 4 || qy < 4 || qx >= w - 4 || qy >= h - 4) continue; if (on[qy * w + qx] === 1) { hit = qy * w + qx; break; } }
        if (hit < 0) return out; var tx = -gy[hit] / m[hit], ty = gx[hit] / m[hit], c = tx * dx + ty * dy; if (c < 0) { tx = -tx; ty = -ty; c = -c; } if (c < 0.9) return out;
        dx = 0.8 * dx + 0.2 * tx; dy = 0.8 * dy + 0.2 * ty; var L = Math.hypot(dx, dy); dx /= L; dy /= L; on[hit] = 2; x = hit % w; y = (hit / w) | 0; out.push([x, y]);
      }
    };
    var C = [], need = 0.115 * w;
    seeds.forEach(function (s) { if (on[s] !== 1) return; on[s] = 2; var a = walk(s, 1), b = walk(s, -1); if (a.length + b.length + 1 < need) return; C.push(b.reverse().concat([[s % w, (s / w) | 0]], a).filter(function (q, z) { return z % 3 === 0; })); });
    if (C.length < 6) return 0;
    var cost = function (l) {
      var S = 0, W0 = 0; C.forEach(function (c) {
        var N = c.length, mx = 0, my = 0, a = 0, b = 0, e = 0, P = c.map(function (p) { var q = unbend(l, w / 2, h / 2, w / 2, p[0], p[1]); mx += q[0] / N; my += q[1] / N; return q; });
        P.forEach(function (q) { var u = q[0] - mx, v = q[1] - my; a += u * u; b += u * v; e += v * v; });
        var tr = a + e, dt = Math.sqrt(Math.max(0, (a - e) * (a - e) + 4 * b * b)), lo = Math.max(0, (tr - dt) / 2), hi = (tr + dt) / 2, len = Math.sqrt(12 * hi / N), r = Math.sqrt(lo / N) / len * 250; S += N * Math.min(1, r * r); W0 += N;
      }); return S / W0;
    };
    var c0 = cost(0), best = 0, bc = c0; for (var l = -0.6; l < 0; l += 0.025) { var q = cost(l); if (q < bc) { bc = q; best = l; } }
    return best < -0.07 && bc < 0.8 * c0 ? Math.round(best * 1000) / 1000 : 0;
  }
  root.BAFilmFind = { lens: lens, bend: bend, unbend: unbend, toFloor: toFloor, solve: solve, Finder: Finder, lines: lines, model: model, homog: homog, score: score, search: search, refine: refine, inv: inv, point: point, W: W };
})(typeof self !== "undefined" ? self : globalThis);
