/* Bradley Video Tracking Software: one tracking engine for every video on the site.

   The same engine runs everywhere a video is tracked:
     - the Film Room (My Team): a team's own film, tracked on the coach's own device;
     - the YouTube highlights above the live game windows, when the tracking switch is on (assets/highlight-track.js);
     - the Celtics video on the home page: tracked ahead of time by this same engine, so it plays back with no work at all
       (assets/film/celtics-track.json, made by scripts/film/track_demo.py with the very same tracker).

   The tracker itself is film-worker.js (YOLO11 finding the players, their jersey colours, the camera's motion, our own
   jersey-number reader, and film-track.js giving each player his identity). This file is everything around it:

   1. Feeding it without lag. Only one picture is ever waiting for the tracker: the next is taken the moment it answers
      (from the video exactly as shown -- requestVideoFrameCallback), scaled down first, and when the tracker falls behind
      the slow extras are skipped. The video itself is never slowed, paused or touched.
   2. Smooth at the screen's own rate. The tracker answers a few to fifteen times a second; between its answers each
      player's outline glides where he is going (an alpha-beta filter on his position, size and speed, carried forward to
      the frame on screen -- the tracker's own delay taken out), so the rings stay under the players at 60 frames a second.
   3. Only what's real. His outline shows once a player has been followed for a moment, fades in and out, and only the ten
      on the floor get one (referees, benches and the crowd don't). A camera cut clears everything at once; a close-up
      or a replay angle (players too big for the game camera) hides the rings until the game camera is back.
   4. One look. A square outline around each player in his team's colour, his number (and name, when the rosters are known) over
      his head, a fading trail where his feet have been, and each team's spacing on the floor
      (its shape, dashed). Each part can be turned off (BATrack.setLook), kept on this device.

   BATrack.live({ video, canvas, place, crop, wide, fps, onStatus })     track a playing <video> (or a stream in a <video>)
       place() -> { x, y, w, h } where the tracked picture sits in the canvas (CSS pixels); crop() -> [sx, sy, sw, sh] or null
       -> Promise of { stop(), stats() }
   BATrack.replay({ video, canvas, data, place })                          draw a tracked file over its own video
       (video: anything with a currentTime -- a <video>, or the YouTube player's clock)
   BATrack.paint                                                           the look: box(), tag() (the Film Room uses it too)
   BATrack.Smoother                                                        the in-between motion (shared by both) */
(function () {
  "use strict";
  if (window.BATrack) return;
  var BASE = ((document.currentScript && document.currentScript.src) || "/assets/film/ba-track.js").replace(/ba-track\.js(\?.*)?$/, "");

  // ------------------------------------------------------------------ the look
  function hexRgb(c) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(c || "")); if (!m) return [245, 211, 112];
    var n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255];
  }
  function rr(cx, x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }
  var paint = {
    // the square outline around a player: (x1, y1, x2, y2) his box in canvas pixels
    box: function (cx, x1, y1, x2, y2, color, a, hot) {
      var c = hexRgb(color), w = x2 - x1, h = y2 - y1, px = w * 0.07, py = h * 0.03, x = Math.round(x1 - px) + 0.5, y = Math.round(y1 - py) + 0.5, bw = Math.round(w + 2 * px), bh = Math.round(h + 2 * py), lw = Math.max(1.8, Math.min(4, w * 0.05)) * (hot ? 1.5 : 1);
      cx.save(); cx.globalAlpha = a; cx.lineJoin = "miter";
      if (hot) { cx.fillStyle = "rgba(" + c.join(",") + ",.16)"; cx.fillRect(x, y, bw, bh); }
      cx.lineWidth = lw + 2.2; cx.strokeStyle = "rgba(0,0,0,.5)"; cx.strokeRect(x, y, bw, bh);        // (a dark edge, so it's clear on any floor)
      cx.lineWidth = lw; cx.strokeStyle = "rgb(" + c.join(",") + ")"; cx.strokeRect(x, y, bw, bh);
      cx.restore();
    },
    // his number (or a name) over his head
    tag: function (cx, x1, y1, x2, text, color, a) {
      if (!text) return;
      y1 -= (x2 - x1) * 0.06; var w = x2 - x1, cxm = (x1 + x2) / 2, fs = Math.max(11, Math.min(22, w * 0.36)), c = hexRgb(color);
      cx.save(); cx.globalAlpha = a;
      cx.font = "800 " + fs + "px Inter, Helvetica Neue, Helvetica, Arial, sans-serif";
      var tw = cx.measureText(text).width + fs * 0.9, th = fs * 1.4, ty = y1 - th - fs * 0.35;
      cx.fillStyle = "rgba(10,10,12,.82)"; rr(cx, cxm - tw / 2, ty, tw, th, Math.min(4, th / 4)); cx.fill();
      cx.lineWidth = Math.max(1, fs * 0.09); cx.strokeStyle = "rgb(" + c.join(",") + ")"; cx.stroke();
      cx.fillStyle = "#fff"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(text, cxm, ty + th / 2 + fs * 0.04);
      cx.restore();
    },
    // the small label in the corner while it's on
    badge: function (cx, x, y, live) {
      cx.save(); cx.font = "800 10px Inter, Helvetica Neue, Helvetica, Arial, sans-serif"; cx.textAlign = "left"; cx.textBaseline = "middle";
      var t = "BRADLEY VIDEO TRACKING", tw = cx.measureText(t).width + (live ? 34 : 20);
      cx.fillStyle = "rgba(10,10,12,.66)"; rr(cx, x, y, tw, 20, 10); cx.fill();
      if (live) { cx.fillStyle = "#ff3b30"; cx.beginPath(); cx.arc(x + 12, y + 10, 3.5, 0, 6.2832); cx.fill(); }
      cx.fillStyle = "#F5D370"; cx.fillText(t, x + (live ? 22 : 10), y + 10.5); cx.restore();
    }
  };

  // ------------------------------------------------------------------ the in-between motion
  // Each player: centre (x, y) and size (w, h), with their speeds; every answer from the tracker pulls the estimate toward
  // what it saw (alpha) and corrects its speed (beta); the frame on screen gets the estimate carried to its own time.
  function warp(G, x, y) { var w = G[6] * x + G[7] * y + G[8]; return [(G[0] * x + G[1] * y + G[2]) / w, (G[3] * x + G[4] * y + G[5]) / w]; }
  function mul3(a, b) { var o = []; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; }
  function inv3(m) {
    var a = m[4] * m[8] - m[5] * m[7], b = m[5] * m[6] - m[3] * m[8], c = m[3] * m[7] - m[4] * m[6], d = m[0] * a + m[1] * b + m[2] * c; if (!d) return null;
    return [a / d, (m[2] * m[7] - m[1] * m[8]) / d, (m[1] * m[5] - m[2] * m[4]) / d, b / d, (m[0] * m[8] - m[2] * m[6]) / d, (m[2] * m[3] - m[0] * m[5]) / d, c / d, (m[1] * m[6] - m[0] * m[7]) / d, (m[0] * m[4] - m[1] * m[3]) / d];
  }
  function Smoother(o) {
    o = o || {};
    this.A = o.alpha || 0.62; this.B = o.beta || 0.22; this.tracks = {}; this.trail = {}; this.colors = {}; this.closeup = 0; this.fw = 1; this.fh = 1; this.lastT = -1; this.gap = 0.1;
  }
  Smoother.prototype.reset = function () { this.tracks = {}; this.trail = {}; this.closeup = 0; this.cam = null; this.H = null; this.lk = null; };
  // where film-lock.js sees each man in the newest picture: { t, ok, pos: { id: [x, y] } } (0..1), and how fast he's going across it
  Smoother.prototype.seen = function (r) {
    if (!r.ok) { this.tracks = {}; this.trail = {}; this.lk = null; this.cam = null; this.H = null; this.cutT = r.t; return; }                                    // (the shot changed: nothing from before it is drawn)
    var o = this.lk, v = {}, self = this, dt = o ? r.t - o.t : 0;
    Object.keys(r.pos).forEach(function (id) {
      var p = r.pos[id], q = o && o.pos[id], u = (o && o.v[id]) || null; if (!q || dt > 0.4) { v[id] = u || null; return; } if (dt < 0.004) { v[id] = u; return; }
      var a = [(p[0] - q[0]) * self.fw / dt, (p[1] - q[1]) * self.fh / dt]; v[id] = u ? [u[0] + 0.45 * (a[0] - u[0]), u[1] + 0.45 * (a[1] - u[1])] : a;
    });
    this.lk = { t: r.t, pos: r.pos, v: v };
  };
  // one answer: t (seconds, the picture's own time), P [[id, x1, y1, x2, y2, score]], show {id: team}, N {id: number}
  Smoother.prototype.push = function (t, r, fw, fh) {
    var self = this; this.fw = fw || this.fw; this.fh = fh || this.fh;
    if (this.cutT != null && t < this.cutT - 0.001 && t > this.cutT - 3) return;                               // (an answer about the shot before this one: too late to draw)
    if (r.cut || (this.lastT >= 0 && (t < this.lastT - 0.05 || t > this.lastT + 2.5))) this.reset();       // (a cut, a jump back, a long gap)
    if (this.lastT >= 0 && t > this.lastT) this.gap = this.gap * 0.8 + Math.min(1.5, t - this.lastT) * 0.2;   // (how often answers come)
    this.lastDt = this.lastT >= 0 ? t - this.lastT : 0; this.lastT = t;
    // (the trails stay on the floor while the camera pans: every point carried with the camera's own motion)
    if (r.M && r.M.length === 6) { var M = r.M; Object.keys(this.trail).forEach(function (id) { self.trail[id].forEach(function (q) { var x = q[1], y = q[2]; q[1] = M[0] * x + M[1] * y + M[2]; q[2] = M[3] * x + M[4] * y + M[5]; }); }); }
    // the camera's own move since the last answer, taken out of every man's: what's left is his running, and the camera's speed
    // carries all the rings together to the picture on screen
    var step = this.lastDt, G = null, H0 = this.H; this.H = r.H && r.H.length === 9 ? r.H : null;
    if (step > 0.01 && step < 1) {
      if (this.H && H0) { var I = inv3(this.H); if (I) G = mul3(I, H0); }
      if (!G && r.M && r.M.length === 6) G = [r.M[0], r.M[1], r.M[2], r.M[3], r.M[4], r.M[5], 0, 0, 1];
    }
    if (G) {
      Object.keys(this.tracks).forEach(function (id) {
        var k = self.tracks[id], f = warp(G, k.x, k.y + k.h / 2), s = Math.abs(warp(G, k.x + 10, k.y + k.h / 2)[0] - warp(G, k.x - 10, k.y + k.h / 2)[0]) / 20;
        if (!(s > 0.7 && s < 1.4)) s = 1; k.w *= s; k.h *= s; k.x = f[0]; k.y = f[1] - k.h / 2;
      });
      var c = [[0.2, 0.55], [0.8, 0.55], [0.5, 0.9]].map(function (q) { var x = q[0] * self.fw, y = q[1] * self.fh, z = warp(G, x, y); return [(z[0] - x) / step, (z[1] - y) / step]; });
      this.cam = this.cam ? this.cam.map(function (o, i) { return [o[0] + 0.6 * (c[i][0] - o[0]), o[1] + 0.6 * (c[i][1] - o[1])]; }) : c;
    } else this.cam = null;
    if (r.colors) ["A", "B"].forEach(function (k) { if (r.colors[k] && !self.colors[k + "lock"]) { self.colors[k] = r.colors[k]; } });
    var show = Object.assign({}, r.T || {}, r.show || {}), N = r.N || {}, heights = [];      // (placed in the ten, or followed and on a team)
    (r.P || []).forEach(function (p) {
      var id = String(p[0]), team = show[id];
      if (!team || team === "ref") return;                      // (only the ten on the floor)
      var x = (p[1] + p[3]) / 2, y = (p[2] + p[4]) / 2, w = p[3] - p[1], h = p[4] - p[2];
      // (the stands and the far crowd: feet high up the picture, or a body far smaller than a player's)
      if (p[4] < self.fh * 0.3 || h < self.fh * 0.055) return;
      heights.push(h / self.fh);
      var k = self.tracks[id];
      if (!k) { self.tracks[id] = { x: x, y: y, w: w, h: h, vx: 0, vy: 0, vw: 0, vh: 0, t: t, first: t, last: t, seen: 1, team: team, num: N[id] || null }; return; }
      var dt = Math.max(0.02, t - k.t);
      var px = k.x + k.vx * dt, py = k.y + k.vy * dt, pw = k.w + k.vw * dt, ph = k.h + k.vh * dt;
      // (a jump much bigger than a player can move: a new man in that slot -- start him fresh)
      if (Math.abs(x - px) > Math.max(w, k.w) * 2.2 || Math.abs(y - py) > Math.max(h, k.h) * 1.2) { self.tracks[id] = { x: x, y: y, w: w, h: h, vx: 0, vy: 0, vw: 0, vh: 0, t: t, first: t, last: t, seen: 1, team: team, num: N[id] || null }; return; }
      var A = self.A, B = self.B / dt;
      k.x = px + A * (x - px); k.vx += B * (x - px);
      k.y = py + A * (y - py); k.vy += B * (y - py);
      k.w = pw + 0.22 * (w - pw); k.vw = 0;                                     // (his box doesn't swell and shrink with every swing of an arm)
      k.h = ph + 0.3 * (h - ph); k.vh = 0;
      var vmax = Math.max(k.w, k.h) * 3;                       // (no one crosses the screen in a second)
      k.vx = Math.max(-vmax, Math.min(vmax, k.vx)); k.vy = Math.max(-vmax, Math.min(vmax, k.vy));
      k.t = t; k.last = t; k.seen++; k.team = team; if (N[id]) k.num = N[id];
    });
    // a close-up or a replay angle: players far bigger than the game camera shows them -- the rings wait
    heights.sort(function (a, b) { return a - b; });
    var med = heights.length ? heights[heights.length >> 1] : 0;
    if (heights.length && med > 0.4) this.closeup = Math.min(3, this.closeup + 1); else if (heights.length >= 3) this.closeup = Math.max(0, this.closeup - 1);
    // (gone a while: dropped)
    Object.keys(this.tracks).forEach(function (id) { if (t - self.tracks[id].last > Math.max(1.2, self.gap * 4)) delete self.tracks[id]; });
  };
  // where everyone is at time t (the frame on screen): [{ id, box: [x1, y1, x2, y2], team, num, a }]
  Smoother.prototype.at = function (t) {
    var out = [], self = this;
    if (this.closeup >= 2) return out;
    Object.keys(this.tracks).forEach(function (id) {
      var k = self.tracks[id]; if (k.seen < 2) return;
      var hold = Math.max(0.55, self.gap * 2.6), since = t - k.last; if (since > hold) return;
      var dt = Math.max(-0.25, Math.min(Math.max(0.35, self.gap * 1.2), t - k.t));
      var cv = [0, 0], C = self.cam;
      // (the camera's speed at his spot; a pan can stop at any moment, so never carried far)
      if (C) { var ux = (k.x / self.fw - 0.2) / 0.6, uy = ((k.y + k.h / 2) / self.fh - 0.55) / 0.35; cv = [0, 1].map(function (q) { var l = C[0][q] + (C[1][q] - C[0][q]) * ux; return l + (C[2][q] - (C[0][q] + C[1][q]) / 2) * uy; }); }
      var cd = dt > 0 ? Math.min(dt, 0.3) : dt;
      var x = k.x + k.vx * dt + cv[0] * cd, y = k.y + k.vy * dt + cv[1] * cd, w = Math.max(4, k.w + k.vw * dt), h = Math.max(8, k.h + k.vh * dt);
      // (seen in a newer picture than the tracker's: there, and only the last blink guessed)
      var L = self.lk, sp = L && t - L.t < 0.35 && L.pos[id];
      if (sp) { var lt = Math.max(0, Math.min(0.12, t - L.t)), lv = L.v[id] || [0, 0]; x = sp[0] * self.fw + lv[0] * lt; y = sp[1] * self.fh + lv[1] * lt - h / 2; }
      else if (L && t - L.t < 0.35) return;                                      // (followed, and lost: not guessed at)
      else if (Math.hypot(x - k.x, y - k.y) > 0.09 * self.fw) return;                 // (carried further than anyone should be: he's looked for again, not guessed at)
      var fadeAt = hold * 0.6, a = Math.min(1, (k.seen - 1) / 2) * (since > fadeAt ? Math.max(0, 1 - (since - fadeAt) / (hold - fadeAt)) : 1);
      if (a <= 0.02) return;
      out.push({ id: id, box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2], team: k.team, num: k.num, a: a });
    });
    // (never two rings on one man: the one with a number, or followed longer, stays)
    out.sort(function (a, b) { var A = self.tracks[a.id], B = self.tracks[b.id]; return (B.num ? 1e4 : 0) + B.seen - (A.num ? 1e4 : 0) - A.seen; });
    var one = []; out.forEach(function (o) { var w = o.box[2] - o.box[0], x = (o.box[0] + o.box[2]) / 2; if (!one.some(function (q) { return Math.hypot((q.box[0] + q.box[2]) / 2 - x, q.box[3] - o.box[3]) < 0.4 * Math.min(w, q.box[2] - q.box[0]); })) one.push(o); });
    return one;
  };

  // ------------------------------------------------------------------ drawing over a video
  function fitCanvas(cv) {
    var r = cv.getBoundingClientRect(), dpr = Math.min(1.5, window.devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    return { w: r.width, h: r.height, dpr: dpr };
  }
  // the look (the switch's chips): rings + numbers, name tags, trails, the team's spacing -- any mix, kept on this device
  var LOOK_KEY = "ba-track-look", LOOK = { rings: true, names: true, trails: true, spacing: true };
  try { var sv = JSON.parse(localStorage.getItem(LOOK_KEY) || "null"); if (sv) Object.keys(LOOK).forEach(function (k) { if (typeof sv[k] === "boolean") LOOK[k] = sv[k]; }); } catch (e) {}
  function setLook(k, on) { LOOK[k] = !!on; try { localStorage.setItem(LOOK_KEY, JSON.stringify(LOOK)); } catch (e) {} }
  function hull(pts) {
    pts = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var cr = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }, lo = [], up = [];
    pts.forEach(function (p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); });
    for (var i = pts.length - 1; i >= 0; i--) { var p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function rgbaOf(col, a) { var c = hexRgb(col); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a.toFixed(3) + ")"; }
  function drawAll(cv, sm, t, place, opts) {
    var g = fitCanvas(cv), cx = cv.getContext("2d"), pl = place ? place() : { x: 0, y: 0, w: g.w, h: g.h };
    cx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0); cx.clearRect(0, 0, g.w, g.h);
    if (!pl || pl.w < 10) return;
    var look = opts.look || LOOK, kx = pl.w / sm.fw, ky = pl.h / sm.fh, list = sm.at(t); if (opts.live && list.length < 3) list = [];                 // (one or two alone, right after a cut: not the ten yet)
    var X = function (x) { return pl.x + x * kx; }, Y = function (y) { return pl.y + y * ky; };
    cx.save(); cx.beginPath(); cx.rect(pl.x, pl.y, pl.w, pl.h); cx.clip();
    list.sort(function (a, b) { return a.box[3] - b.box[3]; });            // (the ones further back first)
    var cols = opts.colors || sm.colors, colOf = function (o) { return cols[o.team] || (o.team === "A" ? "#F5D370" : o.team === "B" ? "#DDE3EA" : "#B9C0C8"); };
    // the trails: where each man's feet have been this last second (kept in the picture's own pixels, moved with the camera)
    var seen = {};
    list.forEach(function (o) {
      seen[o.id] = 1;
      var tr = sm.trail[o.id] || (sm.trail[o.id] = []), fx = (o.box[0] + o.box[2]) / 2, fy = o.box[3];
      if (!tr.length || t - tr[tr.length - 1][0] > 0.05 || t < tr[tr.length - 1][0]) tr.push([t, fx, fy]);
      while (tr.length && (t - tr[0][0] > 1.1 || tr[0][0] > t)) tr.shift();
    });
    Object.keys(sm.trail).forEach(function (id) { if (!seen[id]) delete sm.trail[id]; });
    // the spacing: each team's shape on the floor (three or more of them in the picture)
    if (look.spacing) ["A", "B"].forEach(function (tm) {
      var pts = list.filter(function (o) { return o.team === tm && o.a > 0.5; }).map(function (o) { return [X((o.box[0] + o.box[2]) / 2), Y(o.box[3])]; });
      if (pts.length < 3) return;
      var h = hull(pts), col = cols[tm] || (tm === "A" ? "#F5D370" : "#DDE3EA");
      cx.beginPath(); h.forEach(function (p, i) { if (i) cx.lineTo(p[0], p[1]); else cx.moveTo(p[0], p[1]); }); cx.closePath();
      cx.fillStyle = rgbaOf(col, 0.09); cx.fill();
      cx.setLineDash([6, 5]); cx.lineWidth = 1.4; cx.strokeStyle = rgbaOf(col, 0.62); cx.stroke(); cx.setLineDash([]);
    });
    if (look.trails) list.forEach(function (o) {
      var tr = sm.trail[o.id]; if (!tr || tr.length < 3) return;
      var col = colOf(o), lw = Math.max(1.5, (o.box[2] - o.box[0]) * kx * 0.07);
      cx.lineCap = "round"; cx.lineWidth = lw;
      for (var i = 1; i < tr.length; i++) {
        var k = i / tr.length;
        cx.strokeStyle = rgbaOf(col, 0.7 * k * o.a);
        cx.beginPath(); cx.moveTo(X(tr[i - 1][1]), Y(tr[i - 1][2])); cx.lineTo(X(tr[i][1]), Y(tr[i][2])); cx.stroke();
      }
    });
    if (look.rings !== false) list.forEach(function (o) {
      paint.box(cx, X(o.box[0]), Y(o.box[1]), X(o.box[2]), Y(o.box[3]), colOf(o), o.a);
    });
    if (opts.numbers !== false) list.forEach(function (o) {
      if (!o.num) return;
      var nm = look.names && opts.name ? opts.name(o.num, o.team) : null;
      paint.tag(cx, X(o.box[0]), Y(o.box[1]), X(o.box[2]), "#" + o.num + (nm ? " " + nm : ""), colOf(o), o.a);
    });
    cx.restore();
    if (opts.badge) paint.badge(cx, pl.x + 8, pl.y + 8, opts.live);
  }

  // ------------------------------------------------------------------ the page rests while a video is tracked
  // The page's gold shimmers, breathing dots and drifting grid are drawn by the same graphics chip as the video. While a video is
  // being tracked they hold still, so all of it goes to the video; they go on as they were when it's over.
  var calmN = 0, held = [], calmTick = 0;
  function hold() {
    if (!document.getAnimations) return;
    document.getAnimations().forEach(function (a) { try { var fx = a.effect; if (a.playState !== "running" || !fx || !fx.getTiming || fx.getTiming().iterations !== Infinity || !a.animationName) return; a.pause(); held.push(a); } catch (e) {} });
  }
  function restPage(on) {
    calmN = Math.max(0, calmN + (on ? 1 : -1)); document.documentElement.classList.toggle("ba-calm", calmN > 0);
    if (calmN && !calmTick) { hold(); calmTick = setInterval(hold, 2000); }
    if (!calmN && calmTick) { clearInterval(calmTick); calmTick = 0; held.splice(0).forEach(function (a) { try { if (a.playState === "paused") a.play(); } catch (e) {} }); }
  }
  // ------------------------------------------------------------------ the engine room
  // The tracker's workers are started in an unseen page of their own (engine.html), where the browser lets several processor cores
  // share one look at the players: three to four times quicker, with nothing changed on the website itself. A Line is used just like
  // a Worker; where the engine room isn't offered (Safari, Firefox, an older Chrome) it simply is one.
  var room = null, lineN = 0;
  function engineRoom() {
    if (room) return room;
    return (room = new Promise(function (res) {
      if (!document.body || !window.MessageChannel || !window.chrome || /[?&]noroom/.test(location.search)) return res(null);
      var f = document.createElement("iframe"), over = false, end = function (r) { if (over) return; over = true; removeEventListener("message", on); if (!r) f.remove(); res(r); };
      var on = function (e) { if (e.source === f.contentWindow && e.origin === location.origin && e.data && e.data.type === "room") end(e.data.iso ? f : null); };
      addEventListener("message", on); f.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.title = "Video tracking engine"; f.src = BASE + "engine.html?v=1"; document.body.appendChild(f); setTimeout(function () { end(null); }, 4000);
    }));
  }
  function Line(name) {
    var self = this, wait = [], p = null, w = null, id = ++lineN, dead = false, frame = null; this.onmessage = null; this.onerror = null;
    this.postMessage = function (m, tr) { if (dead) return; if (p) p.postMessage(m, tr || []); else if (w) w.postMessage(m, tr || []); else wait.push([m, tr || []]); };
    this.terminate = function () { dead = true; if (w) w.terminate(); if (frame) frame.contentWindow.postMessage({ type: "end", id: id }, location.origin); if (p) p.close(); wait = []; };
    engineRoom().then(function (f) {
      if (dead) return;
      if (f) { var ch = new MessageChannel(); frame = f; p = ch.port1; self.shared = true; p.onmessage = function (e) { if (dead) return; if (e.data && e.data.__err) { if (self.onerror) self.onerror(new Error(e.data.__err)); return; } if (self.onmessage) self.onmessage(e); }; f.contentWindow.postMessage({ type: "worker", url: name, id: id }, location.origin, [ch.port2]); }
      else { w = new Worker(BASE + name); w.onmessage = function (e) { if (!dead && self.onmessage) self.onmessage(e); }; w.onerror = function (e) { if (!dead && self.onerror) self.onerror(e); }; }
      wait.splice(0).forEach(function (q) { self.postMessage(q[0], q[1]); });
    });
  }

  // ------------------------------------------------------------------ the tracker (one per page, kept warm)
  var shared = null;
  function engine(o) {
    if (shared) return shared;
    shared = new Promise(function (res, rej) {
      var w = new Line("film-worker.js?v=19");
      var to = setTimeout(function () { rej(new Error("The tracker took too long to load.")); }, 90000);
      w.onerror = function () { clearTimeout(to); rej(new Error("The tracker couldn't load.")); };
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "status" && o && o.onStatus) o.onStatus(m.text);
        if (m.type === "ready") { clearTimeout(to); w.onmessage = null; res({ w: w, backend: m.backend }); }
        else if (m.type === "error") { clearTimeout(to); rej(new Error(m.text || "The tracker couldn't load.")); }
      };
      w.postMessage({ type: "init", ortBase: BASE + "ort/", models: { det: BASE + "models/yolo11n.onnx", detWide: BASE + "models/ba-players.onnx", num: BASE + "models/jersey-48.onnx", ball: BASE + "models/ball-2.onnx", detSharp: BASE + "models/yolo11s-1024.onnx" },
        wide: !o || o.wide !== false, usePose: false, fps: (o && o.fps) || 10 });
    });
    shared.catch(function () { shared = null; });
    return shared;
  }

  // ------------------------------------------------------------------ live: a playing video
  // (a tracker of its own, made for keeping up: film-worker.js's live path, its detectors in workers beside it)
  var liveP = null;
  function liveEngine(o) {
    if (liveP) return liveP;
    liveP = new Promise(function (res, rej) {
      var w = new Line("film-worker.js?v=19"), to = setTimeout(function () { rej(new Error("The tracker took too long to load.")); }, 120000);
      w.onerror = function () { clearTimeout(to); rej(new Error("The tracker couldn't load.")); };
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "status" && o && o.onStatus) o.onStatus(m.text);
        if (m.type === "ready") { clearTimeout(to); w.onmessage = null; res({ w: w, backend: m.backend, model: m.model, ms: m.ms, threads: m.threads }); }
        else if (m.type === "error") { clearTimeout(to); w.terminate(); rej(new Error(m.text || "The tracker couldn't load.")); }
      };
      w.postMessage({ type: "initlive", ortBase: BASE + "ort/", backend: o && o.backend, fps: (o && o.fps) || 10, models: { wide: BASE + "models/ba-players-d.onnx", small: BASE + "models/ba-players-s.onnx", ball: BASE + "models/ball-2.onnx", num: BASE + "models/jersey-48.onnx" } });
    });
    liveP.catch(function () { liveP = null; });
    return liveP;
  }
  function live(o) {
    var video = o.video, cv = o.canvas, sm = new Smoother(), stopped = false, busy = false, pc = null, px = null, i = 0, raf = 0, vfc = 0, st = { sent: 0, got: 0, ms: 0, backend: "" };
    var stream = !!video.srcObject;
    // (a shared picture reaches this page a moment after it was on screen: its own time, where the browser gives it)
    var shot = null, usedN = -1, shotN = 0, timed = stream && !o.clock && !!video.requestVideoFrameCallback;
    function clock() { if (o.clock) return o.clock(); return stream ? performance.now() / 1000 : video.currentTime; }
    return liveEngine(o).then(function (E) {
      if (stopped) return null; restPage(true); var rested = true;
      st.backend = E.backend; st.model = E.model; st.threads = E.threads; st.detMs = E.ms;
      E.w.postMessage({ type: "reset", fps: o.fps || 10, auto: true, live: true, rosters: o.rosters || null });
      if (o.later) o.later.then(function (R) { if (R && !stopped) E.w.postMessage({ type: "rosters", nums: R }); });
      E.w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "error" && m.where === "frame") { busy = false; return; }
        if (m.type !== "result" || stopped) return;
        busy = false; st.got++; st.ms = st.ms ? st.ms * 0.8 + (performance.now() - m.sent0) * 0.2 : (performance.now() - (m.sent0 || performance.now()));
        m.at = timed ? m.t * 1000 : m.sent0;
        // (not the game camera for a moment: nobody's ring stays up)
        st.lost = m.court || m.loose ? 0 : (st.lost || 0) + 1; st.court = !!m.court; st.last = m; if (st.lost >= 3) sm.reset();
        sm.push(m.t, m, m.fw, m.fh);
        if (lock && m.look && m.look.t !== st.lookT) { st.lookT = m.look.t; lock.postMessage({ men: m.look.men, t: m.look.t, keep: Object.keys(sm.tracks) }); }        // (a new look at the players: followed from its own picture)
        if (o.onResult) try { o.onResult(m); } catch (er) {}
        grab();                                                     // (the next picture, straight away)
      };
      // between the answers: every new picture's thumbnail to film-lock.js, which keeps each ring on its man
      var lock = null, lockBusy = 0, lastL = 0;
      try { lock = new Line("film-lock.js?v=2"); lock.onerror = function () { lock = null; }; lock.onmessage = function (e) { var d = e.data; if (d.pic) { lockBusy = 0; st.lk = Math.round(performance.now() - lastL); } if (!stopped) sm.seen(d); }; } catch (er) { lock = null; }
      if (lock) { var ch = new MessageChannel(); lock.postMessage({ port: ch.port1 }, [ch.port1]); E.w.postMessage({ type: "paths", port: ch.port2 }, [ch.port2]); }
      function follow(t) {
        var n = performance.now(); if (!lock || stopped || document.hidden || (lockBusy && n - lockBusy < 1500) || n - lastL < [30, 40, 60, 80][ease] || !video.videoWidth || (o.part && o.part())) return;
        var c = o.crop ? o.crop() : null; if (o.crop && !c) return; var sw = c ? c[2] : video.videoWidth, sh = c ? c[3] : video.videoHeight; if (sw < 40 || sh < 40) return;
        lockBusy = lastL = n;
        createImageBitmap(video, c ? c[0] : 0, c ? c[1] : 0, sw, sh, { resizeWidth: 320, resizeHeight: Math.round(sh * 160 / sw) * 2, resizeQuality: "low" }).then(function (b) { if (!lock) return b.close(); lock.postMessage({ bitmap: b, t: t }, [b]); }).catch(function () { lockBusy = 0; });
      }
      function grab() {
        if (stopped || busy || document.hidden) return;
        if (!stream && (video.paused || video.ended)) return;
        if (o.clock && o.clock() === st.lastC) return; st.lastC = o.clock ? o.clock() : 0;
        if (!video.videoWidth) return;
        if (timed && (shotN === usedN || shot == null)) return;                // (nothing new to look at)
        var nowG = performance.now(); if (nowG - lastG < Math.max([62, 85, 120, 170][ease], stream ? st.ms * 1.4 : 0)) return;      // (over a video in the page: the graphics card rests between looks, so the video itself never waits)
        lastG = nowG;
        var c = o.crop ? o.crop() : null;
        if (o.crop && !c) return;
        var sx = c ? c[0] : 0, sy = c ? c[1] : 0, sw = c ? c[2] : video.videoWidth, sh = c ? c[3] : video.videoHeight;
        if (sw < 40 || sh < 40) return;
        // (small enough to be quick, big enough for the numbers on the jerseys)
        // (only part of the player in view -- scrolled half off the page: the part is put back where it belongs in the whole
        // picture, so the camera is still worked out right)
        var part = o.part ? o.part() : null, t = timed ? shot : clock(), outW, outH, get; usedN = shotN;
        busy = true; st.sent++;
        if (part) {
          outW = Math.round(Math.min(sw / part[2], 1280)); outH = Math.round(outW * part[4]);
          if (!pc || pc.width !== outW || pc.height !== outH) { pc = new OffscreenCanvas(outW, outH); px = pc.getContext("2d"); }
          px.fillStyle = "#000"; px.fillRect(0, 0, outW, outH); px.drawImage(video, sx, sy, sw, sh, part[0] * outW, part[1] * outH, part[2] * outW, part[3] * outH);
          get = createImageBitmap(pc);
        } else { outW = Math.round(Math.min(sw, 1280)); outH = Math.round(sh * outW / sw); get = createImageBitmap(video, sx, sy, sw, sh, { resizeWidth: outW, resizeHeight: outH, resizeQuality: "medium" }); }
        get.then(function (bm) {
          if (stopped) { bm.close(); busy = false; return; }
          E.w.postMessage({ type: "frame", bitmap: bm, i: i++, t: t, fw: outW, fh: outH, sent0: performance.now() }, [bm]);
        }).catch(function () { busy = false; });
      }
      // (the worker answers with the frame's size and send time echoed back)
      // the video comes first: the time between the page's own frames is watched, and when they come late the tracker holds back
      // a step (fewer pictures, fewer looks), and comes forward again after a calm while
      var ease = stream ? 1 : 0, lastG = 0, lastF = 0, gaps = [], base = 0, calm = 0, lastD = 0;
      function pace(now) {
        if (lastF && !document.hidden && now - lastF < 1000) gaps.push(now - lastF); lastF = now; if (gaps.length < 90) return;
        var g = gaps.sort(function (a, b) { return a - b; }), p90 = g[Math.floor(g.length * 0.9)], md = g[g.length >> 1]; gaps = []; base = base ? Math.min(base, md) : md; st.pace = Math.round(p90);
        var late = p90 > Math.max(24, base * 1.9), was = ease; if (late) { ease = Math.min(3, ease + 1); calm = 0; } else if (++calm > 8 + 8 * (st.eased || 0) && ease) { ease--; calm = 0; }
        if (ease !== was) { if (ease > was) st.eased = (st.eased || 0) + 1; st.ease = ease; E.w.postMessage({ type: "ease", level: ease }); }
      }
      function loop(now) {
        if (stopped) return;
        pace(now || performance.now());
        if ((now || 0) - lastD < 11) { raf = requestAnimationFrame(loop); return; }                // (a 120 or 144 Hz screen: every other frame is plenty)
        lastD = now || 0;
        drawAll(cv, sm, clock(), o.place, { badge: o.badge !== false, live: true, colors: o.colors, name: o.name, look: o.look });
        if (!busy) grab();
        raf = requestAnimationFrame(loop);
      }
      raf = requestAnimationFrame(loop);
      if (!stream && video.requestVideoFrameCallback) {
        var onv = function () { if (stopped) return; follow(clock()); if (!busy) grab(); vfc = video.requestVideoFrameCallback(onv); };
        vfc = video.requestVideoFrameCallback(onv);
      }
      if (timed) {
        var onf = function (now, md) {
          if (stopped) return; var n = performance.now(), ct = md && md.captureTime, was = shot;
          shot = (ct && n - ct > 0 && n - ct < 600 ? ct : n - 60) / 1000; if (was != null && shot <= was) shot = was + 0.001; shotN++; follow(shot);
          if (!busy) grab(); vfc = video.requestVideoFrameCallback(onf);
        };
        vfc = video.requestVideoFrameCallback(onf);
      }
      if (video.addEventListener) video.addEventListener("seeked", function () { sm.reset(); sm.cutT = null; });
      return {
        stop: function () { stopped = true; if (rested) { rested = false; restPage(false); } if (lock) { lock.terminate(); lock = null; } cancelAnimationFrame(raf); if (vfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(vfc); var g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); },
        stats: function () { return { sent: st.sent, answered: st.got, ms: Math.round(st.ms), backend: st.backend, model: st.model, threads: st.threads || 1, look: st.detMs || 0, court: !!st.court, loose: !!(st.last && st.last.loose), every: st.last ? st.last.every : 0, ease: st.ease || 0, follow: st.lk || 0, pace: st.pace || 0, dets: st.last ? st.last.dets : 0, det: st.last ? st.last.det : 0, fast: st.last ? st.last.fast : 0, players: sm.at(clock()).length, closeup: sm.closeup >= 2 }; }
      };
    });
  }

  // ------------------------------------------------------------------ replay: a video tracked ahead of time
  // data: { fw, fh, colors: { A, B }, frames: [[t, [[id, x1, y1, x2, y2], ...], { id: team }, { id: number }, cut]] }
  function replay(o) {
    var video = o.video, cv = o.canvas, d = o.data, sm = new Smoother(), at = 0, raf = 0, stopped = false, last = -1;
    sm.fw = d.fw; sm.fh = d.fh;
    function feed(t) {
      if (t < last - 0.05) { sm.reset(); at = 0; }                // (looped back to the start)
      if (t > last + 2) { sm.reset(); while (at < d.frames.length && d.frames[at][0] < t - 0.6) at++; }   // (jumped ahead)
      last = t;
      // every answer up to now (a little behind, as the tracker would have been), then the in-between motion
      while (at < d.frames.length && d.frames[at][0] <= t) {
        var f = d.frames[at++];
        sm.push(f[0], { P: f[1], show: f[2], N: f[3], cut: f[4] }, d.fw, d.fh);
      }
    }
    // everything is known already, so between two answers each man is simply where he was going: no guess, no trailing
    var guess = sm.at.bind(sm);
    sm.at = function (t) {
      var out = guess(t), a = d.frames[at - 1], b = d.frames[at]; if (!a || !b || b[4] || b[0] - a[0] > 0.8 || b[0] <= a[0]) return out;
      var u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))), A = {}, B = {}; a[1].forEach(function (p) { A[p[0]] = p; }); b[1].forEach(function (p) { B[p[0]] = p; });
      out.forEach(function (o) { var p = A[o.id], q = B[o.id]; if (p && q && Math.abs(p[1] - q[1]) < 0.2 * d.fw) { var h = o.box[3] - o.box[1], w = o.box[2] - o.box[0], x = (p[1] + p[3] + (q[1] + q[3] - p[1] - p[3]) * u) / 2, y = p[4] + (q[4] - p[4]) * u; o.box = [x - w / 2, y - h, x + w / 2, y]; } });
      return out;
    };
    function loop() {
      if (stopped) return;
      var t = video.currentTime;
      feed(t);
      drawAll(cv, sm, t, o.place, { colors: d.colors, badge: o.badge, live: false, name: o.name, look: o.look });
      raf = requestAnimationFrame(loop);
    }
    if (video.addEventListener) video.addEventListener("seeked", function () { sm.reset(); at = 0; last = -1; });
    raf = requestAnimationFrame(loop); restPage(true); var rested = true;
    return { stop: function () { stopped = true; if (rested) { rested = false; restPage(false); } cancelAnimationFrame(raf); var g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); }, players: function () { return sm.at(last).length; } };
  }

  // where a video's picture sits inside its box (object-fit: contain / cover), in the canvas's CSS pixels
  function placeOf(video, cv, fit) {
    return function () {
      var r = video.getBoundingClientRect(), c = cv.getBoundingClientRect(), vw = video.videoWidth || 16, vh = video.videoHeight || 9;
      var k = (fit === "cover" ? Math.max : Math.min)(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
      return { x: r.left - c.left + (r.width - w) / 2, y: r.top - c.top + (r.height - h) / 2, w: w, h: h };
    };
  }

  window.BATrack = { live: live, calm: restPage, worker: function (name) { return new Line(name); }, replay: replay, engine: engine, liveEngine: liveEngine, paint: paint, Smoother: Smoother, placeOf: placeOf, draw: drawAll, look: LOOK, setLook: setLook };
})();
