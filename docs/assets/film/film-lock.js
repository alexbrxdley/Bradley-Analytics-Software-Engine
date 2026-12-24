/* Bradley Video Tracking Software: between the tracker's answers.
   The tracker needs a moment to answer; the camera and the players keep moving meanwhile. This small worker looks at a
   thumbnail (320 across) of every picture: it measures how the camera moved since the one before, and follows each player the
   tracker last found by his own patch of the picture, so a ring rides with the man on screen instead of on a guess of where he
   was going. It has a thread of its own: neither the video nor the page waits for it.
   in  { bitmap, t }                          a picture
       { men: [[id, x, y, w, h, vx, vy]], t } the tracker's answer for the picture taken at t (middle, size and his own run a second)
   out { t, ok, pos: { id: [x, y] } }         where each one's feet are in the newest picture (ok false: the shot changed) */
(function (root) {
  "use strict";
  function half(I, w, h) {
    var W = w >> 1, H = h >> 1, O = new Float32Array(W * H);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var i = y * 2 * w + x * 2; O[y * W + x] = (I[i] + I[i + 1] + I[i + w] + I[i + w + 1]) / 4; }
    return { d: O, w: W, h: H };
  }
  function pyr(I, w, h) { var a = [{ d: I, w: w, h: h }]; while (a.length < 4) { var l = a[a.length - 1]; a.push(half(l.d, l.w, l.h)); } return a; }
  // the move that lays picture A on picture B: B(s * (p - c) + c + d) = A(p), found coarse to fine; the players, the score box
  // and anything else that doesn't move with the floor counts for little (each spot weighed by how well it agrees)
  function align(A, B, init) {
    var s = init ? init[0] : 1, dx = init ? init[1] * A[0].w : 0, dy = init ? init[2] * A[0].w : 0, err = 0, cover = 0;
    for (var L = A.length - 1; L >= 0; L--) {
      var a = A[L], b = B[L], w = a.w, h = a.h, k = 1 / (1 << L), cx = w / 2, cy = h / 2, n = L ? 9 : 4, sig = 12;
      for (var it = 0; it < n; it++) {
        var h00 = 0, h01 = 0, h02 = 0, h11 = 0, h12 = 0, h22 = 0, g0 = 0, g1 = 0, g2 = 0, sw = 0, se = 0, cnt = 0, X = dx * k, Y = dy * k, step = L ? 1 : 2;
        for (var y = 1; y < h - 1; y += 1) for (var x = 1 + (y % step); x < w - 1; x += step) {
          var u = x - cx, v = y - cy, px = s * u + cx + X, py = s * v + cy + Y;
          if (px < 1 || py < 1 || px >= w - 2 || py >= h - 2) continue;
          var ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, i = iy * w + ix, q = b.d;
          var v00 = q[i], v10 = q[i + 1], v01 = q[i + w], v11 = q[i + w + 1];
          var val = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy, e = val - a.d[y * w + x];
          var gx = (v10 - v00) * (1 - fy) + (v11 - v01) * fy, gy = (v01 - v00) * (1 - fx) + (v11 - v10) * fx;
          var r = e / sig, wt = 1 / ((1 + r * r) * (1 + r * r)), js = (gx * u + gy * v) / w;
          h00 += wt * js * js; h01 += wt * js * gx; h02 += wt * js * gy; h11 += wt * gx * gx; h12 += wt * gx * gy; h22 += wt * gy * gy;
          g0 += wt * js * e; g1 += wt * gx * e; g2 += wt * gy * e; se += Math.abs(e); sw += wt; cnt++;
        }
        if (cnt < 40) return null;
        h00 += 1; h11 += 1; h22 += 1;
        var c0 = h11 * h22 - h12 * h12, c1 = h02 * h12 - h01 * h22, c2 = h01 * h12 - h02 * h11, D = h00 * c0 + h01 * c1 + h02 * c2; if (!(Math.abs(D) > 1e-9)) return null;
        var d0 = (c0 * g0 + c1 * g1 + c2 * g2) / D, d1 = (c1 * g0 + (h00 * h22 - h02 * h02) * g1 + (h01 * h02 - h00 * h12) * g2) / D, d2 = (c2 * g0 + (h01 * h02 - h00 * h12) * g1 + (h00 * h11 - h01 * h01) * g2) / D;
        s -= d0 / w; dx -= d1 / k; dy -= d2 / k; err = se / cnt; cover = sw / cnt; sig = Math.max(6, err * 1.5);
        if (Math.abs(d1) + Math.abs(d2) < 0.01 && Math.abs(d0) < 0.02) break;
      }
      if (!(s > 0.7 && s < 1.4)) return null;
    }
    return { m: [s, dx / A[0].w, dy / A[0].w], err: err, cover: cover };
  }
  // the picture as brightness and two colours (blue to yellow, red to green), and its brightness alone
  function split(px, n) { var c = new Float32Array(n * 3), g = new Float32Array(n); for (var i = 0, j = 0, k = 0; i < n; i++, j += 4, k += 3) { var R = px[j], G = px[j + 1], B = px[j + 2], y = R * 0.3 + G * 0.59 + B * 0.11; g[i] = c[k] = y; c[k + 1] = (B - y) * 0.6; c[k + 2] = (R - y) * 0.7; } return { g: g, c: c }; }
  function Lock() { this.P = null; this.m = null; }
  Lock.prototype.look = function (g, w, h) {
    var Q = pyr(g, w, h), P = this.P; this.P = Q; if (!P || P[0].w !== w || P[0].h !== h) { this.m = null; return { m: [1, 0, 0], ok: false, cut: !P ? false : true }; }
    var a = align(P, Q, null), b = this.m ? align(P, Q, this.m) : null, r = !a ? b : !b ? a : b.err < a.err ? b : a;
    var ok = !!r && r.cover > 0.45 && r.err < 26; this.m = ok ? r.m : null;
    return { m: ok ? r.m : [1, 0, 0], ok: ok, cut: !ok, err: r && r.err, cover: r && r.cover };
  };
  var K = { pr: 0.05, mx: 999, g: 0.45, c: 0.8, cap: 90, old: 0.3, ex: 0.28, ey: 0.42, r: 60 };      // (how closely he's held to his run, how alike his patch must be, how fast his run is relearned)
  // everyone the tracker found, followed from its picture to the newest
  function Follow() { this.L = new Lock(); this.F = []; this.men = {}; this.mt = -1; }
  Follow.prototype.picture = function (I, w, h, t) {
    var F = this.F, q = half(I.g, w, h), c = this.L.look(q.d, q.w, q.h);
    if (F.length && t <= F[F.length - 1].t) { F.length = 0; this.men = {}; }
    F.push({ c: I.c, w: w, h: h, t: t, m: c.m, ok: c.ok }); while (F.length > 40 || (F.length && t - F[0].t > 1.6)) F.shift();
    if (F.length > 1) { if (c.ok) this.step(F[F.length - 2], F[F.length - 1]); else this.men = {}; }
    this.mark(F[F.length - 1]);
    return this.out();
  };
  // (those the last look missed but the tracker still counts on are followed on from where they were: keep, their ids)
  Follow.prototype.answer = function (men, t, keep) {
    var F = this.F, i = -1, best = 0.09; for (var k = 0; k < F.length; k++) { var d = Math.abs(F[k].t - t); if (d < best) { best = d; i = k; } }
    var old = this.men, M = this.men = {}; if (i < 0) { this.men = old; return null; } var f = F[i];
    men.forEach(function (p) { M[p[0]] = { x: p[1] * f.w, y: p[2] * f.h, w: p[3] * f.w, h: p[4] * f.h, vx: (p[5] || 0) * f.w, vy: (p[6] || 0) * f.h }; });
    this.mark(f); for (k = i + 1; k < F.length; k++) { if (!F[k].ok) { this.men = {}; return this.out(); } this.step(F[k - 1], F[k]); this.mark(F[k]); }
    (keep || []).forEach(function (id) { var o = old[id]; if (M[id] || !o || (o.kept = (o.kept || 0) + 1) > 2) return; if (Object.keys(M).some(function (j) { return Math.hypot(M[j].x - o.x, (M[j].y - o.y) * 0.6) < 0.5 * M[j].w; })) return; M[id] = o; });
    return this.out();
  };
  // where everyone's feet were in this picture, kept with it
  Follow.prototype.mark = function (f) { var o = f.pos = {}, M = this.men; Object.keys(M).forEach(function (id) { o[id] = [M[id].x / f.w, (M[id].y + M[id].h / 2) / f.h]; }); };
  Follow.prototype.path = function (t) { return this.F.filter(function (f) { return f.t >= t - 0.001 && f.pos; }).map(function (f) { return { t: f.t, pos: f.pos }; }); };
  Follow.prototype.out = function () {
    var f = this.F[this.F.length - 1]; if (!f) return null; this.mark(f); return { t: f.t, ok: f.ok, pos: f.pos };
  };
  // one picture on: each man's patch (his shape and his colours) looked for around where the floor and his own run would take him,
  // compared both with how he looked a picture ago and how he looked when he was really seen; two men never end on one patch
  Follow.prototype.step = function (A, B) {
    var M = this.men, w = A.w, h = A.h, s = B.m[0], dt = Math.max(0.01, B.t - A.t), a = A.c, b = B.c, ids = Object.keys(M);
    ids.forEach(function (id) {
      var p = M[id], cx = s * (p.x - w / 2) + w / 2 + B.m[1] * w, cy = s * (p.y - h / 2) + h / 2 + B.m[2] * w;       // (the floor's own move)
      var ex = Math.max(2, p.w * K.ex), ey = Math.max(4, p.h * K.ey), R = Math.min(11, Math.ceil(1.5 + K.r * dt)), sx = ex > 9 ? 2 : 1, sy = ey > 9 ? 2 : 1;
      var U = [], x0 = Math.round(p.x), y0 = Math.round(p.y), u, v, X, Y, z, nu = Math.floor(ex), nv = Math.floor(ey);
      for (v = -nv; v <= nv; v += sy) for (u = -nu; u <= nu; u += sx) { X = x0 + u; Y = y0 + v; if (X >= 0 && Y >= 0 && X < w && Y < h) U.push(u, v); }
      var n = U.length / 2; if (n < 12) { p.x = cx; p.y = cy; p.q = 60; return; }
      var T = new Float32Array(n * 3), Wt = new Float32Array(n), first = !p.T0 || Math.abs(p.s0 - p.w) > 0.2 * p.s0;
      for (z = 0; z < n; z++) {
        u = U[2 * z]; v = U[2 * z + 1]; var q = ((y0 + v) * w + x0 + u) * 3; T[3 * z] = a[q]; T[3 * z + 1] = a[q + 1]; T[3 * z + 2] = a[q + 2]; Wt[z] = Math.exp(-1.6 * (u * u / (ex * ex) + 0.6 * v * v / (ey * ey)));
      }
      if (first) { p.T0 = {}; for (z = 0; z < n; z++) p.T0[U[2 * z] + "," + U[2 * z + 1]] = z; p.D0 = T; p.s0 = p.w; }
      var Z0 = new Int32Array(n); for (z = 0; z < n; z++) { var g0 = p.T0[U[2 * z] + "," + U[2 * z + 1]]; Z0[z] = g0 == null ? -1 : g0; }
      var bx = Math.round(cx + p.vx * dt - p.x), by = Math.round(cy + p.vy * dt - p.y), S = 2 * R + 1, C = new Float32Array(S * S), mn = 1e12, mi = 0, fx = cx + p.vx * dt - x0, fy = cy + p.vy * dt - y0;
      for (var j = -R; j <= R; j++) for (var i = -R; i <= R; i++) {
        var e = 0, sw = 0, ox = x0 + bx + i, oy = y0 + by + j;
        for (z = 0; z < n; z++) {
          X = ox + U[2 * z]; Y = oy + U[2 * z + 1]; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; q = (Y * w + X) * 3; var wt = Wt[z];
          var d = Math.abs(b[q] - T[3 * z]) + K.c * (Math.abs(b[q + 1] - T[3 * z + 1]) + Math.abs(b[q + 2] - T[3 * z + 2])); if (d > K.cap) d = K.cap;
          var k0 = Z0[z]; if (k0 >= 0) { var D0 = p.D0, d2 = Math.abs(b[q] - D0[3 * k0]) + K.c * (Math.abs(b[q + 1] - D0[3 * k0 + 1]) + Math.abs(b[q + 2] - D0[3 * k0 + 2])); if (d2 > K.cap) d2 = K.cap; d = d * (1 - K.old) + d2 * K.old; }
          e += wt * d; sw += wt;
        }
        var gx = bx + i - fx, gy = by + j - fy, c = sw > 0 ? e / sw + K.pr * (gx * gx + 1.5 * gy * gy) / (1 + 20 * dt) : 99; C[(j + R) * S + i + R] = c; if (c < mn) { mn = c; mi = (j + R) * S + i + R; }
      }
      var I = mi % S, J = (mi / S) | 0, sub = function (l, m, r) { var d = l - 2 * m + r; return d > 1e-6 ? Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / d)) : 0; };
      var nx = p.x + bx + I - R + (I > 0 && I < S - 1 ? sub(C[mi - 1], mn, C[mi + 1]) : 0), ny = p.y + by + J - R + (J > 0 && J < S - 1 ? sub(C[mi - S], mn, C[mi + S]) : 0);
      p.q = p.q == null ? mn : 0.6 * p.q + 0.4 * mn; if (mn > K.mx) { nx = cx + p.vx * dt; ny = cy + p.vy * dt; }                 // (hidden behind someone: his run goes on)
      p.vx += K.g * ((nx - cx) / dt - p.vx); p.vy += K.g * ((ny - cy) / dt - p.vy); p.x = nx; p.y = ny; p.w *= s; p.h *= s;
    });
  };
  if (typeof module !== "undefined" && module.exports) { module.exports = { Lock: Lock, Follow: Follow, K: K, split: split }; return; }
  // (inside the Film Room's tracker: only the follower itself)
  if (root.BA_FOLLOW_ONLY) { root.BAFollow = { Follow: Follow, split: split }; return; }
  var L = new Follow(), cv = null, cx = null, port = null;           // (port: straight to the tracker, which matches its next look by these paths)
  root.onmessage = function (e) {
    var d = e.data, b = d.bitmap, r; if (d.reset) { L = new Follow(); return; }
    if (d.port) { port = d.port; return; }
    if (d.men) { r = L.answer(d.men, d.t, d.keep); if (port) port.postMessage({ from: d.t, path: L.path(d.t) }); if (r) root.postMessage({ t: r.t, ok: r.ok, pos: r.pos, of: d.t }); return; }
    if (!cv || cv.width !== b.width || cv.height !== b.height) { cv = new OffscreenCanvas(b.width, b.height); cx = cv.getContext("2d", { willReadFrequently: true }); }
    cx.drawImage(b, 0, 0); b.close(); r = L.picture(split(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width * cv.height), cv.width, cv.height, d.t);
    if (port) port.postMessage({ from: r.t, path: [{ t: r.t, pos: r.pos }] });
    root.postMessage({ t: r.t, ok: r.ok, pos: r.pos, pic: 1 });
  };
})(typeof self !== "undefined" ? self : this);
