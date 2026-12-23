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
      player's ring glides where he is going (an alpha-beta filter on his position, size and speed, carried forward to
      the frame on screen -- the tracker's own delay taken out), so the rings stay under the players at 60 frames a second.
   3. Only what's real. A ring shows once a player has been followed for a moment, fades in and out, and only the ten
      on the floor get one (referees, benches and the crowd don't). A camera cut clears everything at once; a close-up
      or a replay angle (players too big for the game camera) hides the rings until the game camera is back.
   4. One look. Each team's ring in its own jersey colour, his number (and name, when the rosters are known) over his
      head, a soft glow on the floor, a fading trail where his feet have been, and each team's spacing on the floor
      (its shape, dashed). Each part can be turned off (BATrack.setLook), kept on this device.

   BATrack.live({ video, canvas, place, crop, wide, fps, onStatus })     track a playing <video> (or a stream in a <video>)
       place() -> { x, y, w, h } where the tracked picture sits in the canvas (CSS pixels); crop() -> [sx, sy, sw, sh] or null
       -> Promise of { stop(), stats() }
   BATrack.replay({ video, canvas, data, place })                          draw a tracked file over its own video
       (video: anything with a currentTime -- a <video>, or the YouTube player's clock)
   BATrack.paint                                                           the look: ring(), tag() (the Film Room uses it too)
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
    // the ring on the floor under a player: (x1, y1, x2, y2) his box in canvas pixels
    ring: function (cx, x1, y1, x2, y2, color, a, hot) {
      var w = x2 - x1, cxm = (x1 + x2) / 2, cy = y2 - w * 0.03, rx = w * 0.66, ry = Math.max(3, w * 0.21), c = hexRgb(color);
      var rgba = function (k) { return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (k * a).toFixed(3) + ")"; };
      cx.save();
      // the glow on the floor
      var g = cx.createRadialGradient(cxm, cy, 0, cxm, cy, rx * 1.25);
      g.addColorStop(0, rgba(0.34)); g.addColorStop(0.55, rgba(0.16)); g.addColorStop(1, rgba(0));
      cx.fillStyle = g; cx.beginPath(); cx.ellipse(cxm, cy, rx * 1.25, ry * 1.35, 0, 0, 6.2832); cx.fill();
      // the ring, a darker edge under a bright one
      var lw = Math.max(1.6, w * 0.055);
      cx.lineWidth = lw + 2; cx.strokeStyle = "rgba(0,0,0," + (0.35 * a).toFixed(3) + ")";
      cx.beginPath(); cx.ellipse(cxm, cy, rx, ry, 0, 0, 6.2832); cx.stroke();
      cx.lineWidth = lw; cx.strokeStyle = rgba(hot ? 1 : 0.95);
      cx.beginPath(); cx.ellipse(cxm, cy, rx, ry, 0, 0, 6.2832); cx.stroke();
      // the bright arc in front (the ring catches the light)
      cx.lineWidth = lw * 0.55; cx.strokeStyle = "rgba(255,255,255," + (0.55 * a).toFixed(3) + ")";
      cx.beginPath(); cx.ellipse(cxm, cy, rx, ry, 0, 0.35, 2.8); cx.stroke();
      cx.restore();
    },
    // his number (or a name) over his head
    tag: function (cx, x1, y1, x2, text, color, a) {
      if (!text) return;
      var w = x2 - x1, cxm = (x1 + x2) / 2, fs = Math.max(10, Math.min(20, w * 0.36)), c = hexRgb(color);
      cx.save(); cx.globalAlpha = a;
      cx.font = "800 " + fs + "px Inter, Helvetica Neue, Helvetica, Arial, sans-serif";
      var tw = cx.measureText(text).width + fs * 0.9, th = fs * 1.4, ty = y1 - th - fs * 0.35;
      cx.fillStyle = "rgba(10,10,12,.78)"; rr(cx, cxm - tw / 2, ty, tw, th, th / 2); cx.fill();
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
  function Smoother(o) {
    o = o || {};
    this.A = o.alpha || 0.62; this.B = o.beta || 0.22; this.tracks = {}; this.trail = {}; this.colors = {}; this.closeup = 0; this.fw = 1; this.fh = 1; this.lastT = -1; this.gap = 0.1;
  }
  Smoother.prototype.reset = function () { this.tracks = {}; this.trail = {}; this.closeup = 0; };
  // one answer: t (seconds, the picture's own time), P [[id, x1, y1, x2, y2, score]], show {id: team}, N {id: number}
  Smoother.prototype.push = function (t, r, fw, fh) {
    var self = this; this.fw = fw || this.fw; this.fh = fh || this.fh;
    if (r.cut || (this.lastT >= 0 && (t < this.lastT - 0.05 || t > this.lastT + 2.5))) this.reset();       // (a cut, a jump back, a long gap)
    if (this.lastT >= 0 && t > this.lastT) this.gap = this.gap * 0.8 + Math.min(1.5, t - this.lastT) * 0.2;   // (how often answers come)
    this.lastT = t;
    // (the trails stay on the floor while the camera pans: every point carried with the camera's own motion)
    if (r.M && r.M.length === 6) { var M = r.M; Object.keys(this.trail).forEach(function (id) { self.trail[id].forEach(function (q) { var x = q[1], y = q[2]; q[1] = M[0] * x + M[1] * y + M[2]; q[2] = M[3] * x + M[4] * y + M[5]; }); }); }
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
      k.w = pw + 0.45 * (w - pw); k.vw = (k.vw + 0.1 / dt * (w - pw)) * 0.8;
      k.h = ph + 0.45 * (h - ph); k.vh = (k.vh + 0.1 / dt * (h - ph)) * 0.8;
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
      var x = k.x + k.vx * dt, y = k.y + k.vy * dt, w = Math.max(4, k.w + k.vw * dt), h = Math.max(8, k.h + k.vh * dt);
      var fadeAt = hold * 0.6, a = Math.min(1, (k.seen - 1) / 2) * (since > fadeAt ? Math.max(0, 1 - (since - fadeAt) / (hold - fadeAt)) : 1);
      if (a <= 0.02) return;
      out.push({ id: id, box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2], team: k.team, num: k.num, a: a });
    });
    return out;
  };

  // ------------------------------------------------------------------ drawing over a video
  function fitCanvas(cv) {
    var r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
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
    var look = opts.look || LOOK, kx = pl.w / sm.fw, ky = pl.h / sm.fh, list = sm.at(t);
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
      paint.ring(cx, X(o.box[0]), Y(o.box[1]), X(o.box[2]), Y(o.box[3]), colOf(o), o.a);
    });
    if (opts.numbers !== false) list.forEach(function (o) {
      if (!o.num) return;
      var nm = look.names && opts.name ? opts.name(o.num, o.team) : null;
      paint.tag(cx, X(o.box[0]), Y(o.box[1]), X(o.box[2]), "#" + o.num + (nm ? " " + nm : ""), colOf(o), o.a);
    });
    cx.restore();
    if (opts.badge) paint.badge(cx, pl.x + 8, pl.y + 8, opts.live);
  }

  // ------------------------------------------------------------------ the tracker (one per page, kept warm)
  var shared = null;
  function engine(o) {
    if (shared) return shared;
    shared = new Promise(function (res, rej) {
      var w = new Worker(BASE + "film-worker.js?v=13");
      var to = setTimeout(function () { rej(new Error("The tracker took too long to load.")); }, 90000);
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "status" && o && o.onStatus) o.onStatus(m.text);
        if (m.type === "ready") { clearTimeout(to); w.onmessage = null; res({ w: w, backend: m.backend }); }
        else if (m.type === "error") { clearTimeout(to); rej(new Error(m.text || "The tracker couldn't load.")); }
      };
      w.postMessage({ type: "init", ortBase: BASE + "ort/", models: { det: BASE + "models/yolo11n.onnx", detWide: BASE + "models/yolo11n-wide.onnx", num: BASE + "models/jersey-num.onnx", ball: BASE + "models/ball.onnx", detSharp: BASE + "models/yolo11s-1024.onnx" },
        wide: !o || o.wide !== false, usePose: false, fps: (o && o.fps) || 10 });
    });
    shared.catch(function () { shared = null; });
    return shared;
  }

  // ------------------------------------------------------------------ live: a playing video
  function live(o) {
    var video = o.video, cv = o.canvas, sm = new Smoother(), stopped = false, busy = false, i = 0, raf = 0, vfc = 0, st = { sent: 0, got: 0, ms: 0, backend: "" };
    var stream = !!video.srcObject;
    function clock() { return stream ? performance.now() / 1000 : video.currentTime; }
    return engine(o).then(function (E) {
      if (stopped) return null;
      st.backend = E.backend;
      E.w.postMessage({ type: "reset", fps: o.fps || 10, auto: o.auto !== false, rosters: o.rosters || null });
      if (o.later) o.later.then(function (R) { if (R && !stopped) E.w.postMessage({ type: "rosters", nums: R }); });
      E.w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "error" && m.where === "frame") { busy = false; return; }
        if (m.type !== "result" || stopped) return;
        busy = false; st.got++; st.ms = st.ms ? st.ms * 0.8 + (performance.now() - m.sent0) * 0.2 : (performance.now() - (m.sent0 || performance.now()));
        // (not the game camera for a moment: nobody's ring stays up. A video whose court it can't find -- an odd angle, a
        // small or blurry picture -- goes back to following the players in the picture, so it still gets its rings)
        if (m.court !== undefined) {
          st.cn = (st.cn || 0) + 1; if (m.court) st.cf = (st.cf || 0) + 1; st.lost = m.court ? 0 : (st.lost || 0) + 1;
          if (st.lost >= 3) sm.reset();
          if (st.cn >= 30 && st.cf / st.cn < 0.45 && !st.classic) { st.classic = true; E.w.postMessage({ type: "reset", fps: o.fps || 10, auto: false }); sm.reset(); }
        }
        sm.push(m.t, m, m.fw, m.fh);
        if (o.onResult) try { o.onResult(m); } catch (er) {}
        grab();                                                     // (the next picture, straight away)
      };
      function grab() {
        if (stopped || busy || document.hidden) return;
        if (!stream && (video.paused || video.ended)) return;
        if (!video.videoWidth) return;
        var c = o.crop ? o.crop() : null;
        if (o.crop && !c) return;
        var sx = c ? c[0] : 0, sy = c ? c[1] : 0, sw = c ? c[2] : video.videoWidth, sh = c ? c[3] : video.videoHeight;
        if (sw < 40 || sh < 40) return;
        // (small enough to be quick, big enough for the numbers on the jerseys)
        var outW = Math.round(Math.min(sw, 1280)), outH = Math.round(sh * outW / sw), t = clock();
        busy = true; st.sent++;
        createImageBitmap(video, sx, sy, sw, sh, { resizeWidth: outW, resizeHeight: outH, resizeQuality: "medium" }).then(function (bm) {
          if (stopped) { bm.close(); busy = false; return; }
          // (behind: the slow extras wait, so it keeps up)
          var lite = st.ms > 260;
          E.w.postMessage({ type: "frame", bitmap: bm, i: i++, t: t, lite: lite, live: true, fw: outW, fh: outH, sent0: performance.now() }, [bm]);
        }).catch(function () { busy = false; });
      }
      // (the worker answers with the frame's size and send time echoed back)
      function loop() {
        if (stopped) return;
        drawAll(cv, sm, clock(), o.place, { badge: o.badge !== false, live: true, colors: o.colors, name: o.name, look: o.look });
        if (!busy) grab();
        raf = requestAnimationFrame(loop);
      }
      raf = requestAnimationFrame(loop);
      if (!stream && video.requestVideoFrameCallback) {
        var onv = function () { if (stopped) return; if (!busy) grab(); vfc = video.requestVideoFrameCallback(onv); };
        vfc = video.requestVideoFrameCallback(onv);
      }
      if (video.addEventListener) video.addEventListener("seeked", function () { sm.reset(); });
      return {
        stop: function () { stopped = true; cancelAnimationFrame(raf); if (vfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(vfc); var g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); },
        stats: function () { return { sent: st.sent, answered: st.got, ms: Math.round(st.ms), backend: st.backend, players: sm.at(clock()).length, closeup: sm.closeup >= 2 }; }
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
    function loop() {
      if (stopped) return;
      var t = video.currentTime;
      feed(t);
      drawAll(cv, sm, t, o.place, { colors: d.colors, badge: o.badge, live: false, name: o.name, look: o.look });
      raf = requestAnimationFrame(loop);
    }
    if (video.addEventListener) video.addEventListener("seeked", function () { sm.reset(); at = 0; last = -1; });
    raf = requestAnimationFrame(loop);
    return { stop: function () { stopped = true; cancelAnimationFrame(raf); var g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); }, players: function () { return sm.at(last).length; } };
  }

  // where a video's picture sits inside its box (object-fit: contain / cover), in the canvas's CSS pixels
  function placeOf(video, cv, fit) {
    return function () {
      var r = video.getBoundingClientRect(), c = cv.getBoundingClientRect(), vw = video.videoWidth || 16, vh = video.videoHeight || 9;
      var k = (fit === "cover" ? Math.max : Math.min)(r.width / vw, r.height / vh), w = vw * k, h = vh * k;
      return { x: r.left - c.left + (r.width - w) / 2, y: r.top - c.top + (r.height - h) / 2, w: w, h: h };
    };
  }

  window.BATrack = { live: live, replay: replay, engine: engine, paint: paint, Smoother: Smoother, placeOf: placeOf, draw: drawAll, look: LOOK, setLook: setLook };
})();
