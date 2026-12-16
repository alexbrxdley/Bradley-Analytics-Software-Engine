/* Bradley Analytics Film Room: the tracking worker. Everything heavy runs here, off the page, on the visitor's own
   computer or phone -- the film never leaves the device to be tracked.

   For every frame the page sends (an ImageBitmap):
     1. YOLO11 (Ultralytics, exported to ONNX, run by ONNX Runtime Web on the graphics card through WebGPU, or the
        processor through WebAssembly) finds the people and the ball
     2. each player's jersey colours are read from his torso (a small colour histogram: his "appearance")
     3. the camera's own motion since the last frame is measured from the floor and the stands (sparse optical flow,
        pyramidal Lucas-Kanade, then a RANSAC affine fit), the way BoT-SORT's GMC does it
     4. the tracker (film-track.js: ByteTrack + camera motion + appearance + re-identification) gives every player
        his identity, and the ball tracker follows the ball
   and the page gets back each player's box and identity, the ball and the camera's motion. Optional: YOLO11-pose
   for each player's joints (feet on the floor, a shooting motion). */
/* global ort, BAFilmTrack */
"use strict";
self.importScripts("film-track.js");

var S = 640;                                     // the models' input size
var det = null, pose = null, backend = "", tracker = null, balls = null, usePose = false;
var cv = null, cx = null, prevGray = null, roi = null, thumbs = {}, frameNo = 0, fps = 10;
var GW = 256;                                    // the camera-motion picture's width

function post(m, tr) { self.postMessage(m, tr || []); }

// ------------------------------------------------------------------ the models
async function init(m) {
  self.importScripts(m.ortBase + "ort.webgpu.min.js");
  ort.env.wasm.wasmPaths = m.ortBase;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  ort.env.logLevel = "error";
  var tries = m.backend === "wasm" ? ["wasm"] : ["webgpu", "wasm"];
  for (var i = 0; i < tries.length; i++) {
    try {
      if (tries[i] === "webgpu" && !(self.navigator && navigator.gpu)) continue;
      post({ type: "status", text: "Loading the player detector (" + (tries[i] === "webgpu" ? "graphics card" : "processor") + ")…" });
      det = await ort.InferenceSession.create(m.models.det, { executionProviders: [tries[i]], graphOptimizationLevel: "all" });
      if (m.usePose && m.models.pose) pose = await ort.InferenceSession.create(m.models.pose, { executionProviders: [tries[i]], graphOptimizationLevel: "all" });
      backend = tries[i];
      break;
    } catch (e) { det = null; pose = null; if (i === tries.length - 1) throw e; }
  }
  usePose = !!pose;
  fps = m.fps || 10;
  tracker = new BAFilmTrack.Tracker({ fps: fps, appearanceWeight: 0.35 });
  balls = new BAFilmTrack.BallTracker(fps);
  cv = new OffscreenCanvas(S, S); cx = cv.getContext("2d", { willReadFrequently: true });
  // warm the model up once (the first run compiles the graphics card's programs)
  var t0 = performance.now();
  await det.run({ images: new ort.Tensor("float32", new Float32Array(3 * S * S), [1, 3, S, S]) });
  post({ type: "ready", backend: backend, warm: Math.round(performance.now() - t0), pose: usePose });
}

// ------------------------------------------------------------------ one frame
function letterbox(bm) {
  var k = Math.min(S / bm.width, S / bm.height), w = Math.round(bm.width * k), h = Math.round(bm.height * k);
  var ox = Math.floor((S - w) / 2), oy = Math.floor((S - h) / 2);
  cx.fillStyle = "rgb(114,114,114)"; cx.fillRect(0, 0, S, S);
  cx.drawImage(bm, 0, 0, bm.width, bm.height, ox, oy, w, h);
  var img = cx.getImageData(0, 0, S, S);
  return { k: k, ox: ox, oy: oy, img: img };
}
function toTensor(img) {
  var d = img.data, n = S * S, f = new Float32Array(3 * n);
  for (var i = 0, j = 0; i < n; i++, j += 4) { f[i] = d[j] / 255; f[n + i] = d[j + 1] / 255; f[2 * n + i] = d[j + 2] / 255; }
  return new ort.Tensor("float32", f, [1, 3, S, S]);
}
// YOLO's raw output ([1, 4 + classes (+ joints), 8400]): people (class 0) and the ball (COCO "sports ball", 32)
function decode(out, lb, W, H, kind) {
  var data = out.data, dims = out.dims, C = dims[1], N = dims[2], people = [], ball = [];
  for (var a = 0; a < N; a++) {
    var sp = data[4 * N + a];
    var sb = kind === "det" ? data[(4 + 32) * N + a] : 0;
    if (sp < 0.1 && sb < 0.06) continue;
    var cxp = data[a], cyp = data[N + a], w = data[2 * N + a], h = data[3 * N + a];
    var x1 = (cxp - w / 2 - lb.ox) / lb.k, y1 = (cyp - h / 2 - lb.oy) / lb.k, x2 = (cxp + w / 2 - lb.ox) / lb.k, y2 = (cyp + h / 2 - lb.oy) / lb.k;
    x1 = Math.max(0, x1); y1 = Math.max(0, y1); x2 = Math.min(W, x2); y2 = Math.min(H, y2);
    if (x2 - x1 < 2 || y2 - y1 < 2) continue;
    if (sp >= 0.1) {
      var o = { box: [x1, y1, x2, y2], score: sp };
      if (kind === "pose") {                       // 17 joints: x, y, visibility
        var k = [];
        for (var j = 0; j < 17; j++) k.push(((data[(5 + 3 * j) * N + a]) - lb.ox) / lb.k, ((data[(6 + 3 * j) * N + a]) - lb.oy) / lb.k, data[(7 + 3 * j) * N + a]);
        o.kps = k;
      }
      people.push(o);
    }
    if (sb >= 0.06 && (x2 - x1) < W * 0.08) ball.push({ box: [x1, y1, x2, y2], score: sb });
  }
  void C;
  return { people: nms(people, 0.6), ball: nms(ball, 0.4).slice(0, 5) };
}
function nms(list, thr) {
  list.sort(function (a, b) { return b.score - a.score; });
  var keep = [];
  for (var i = 0; i < list.length && keep.length < 120; i++) {
    var ok = true;
    for (var j = 0; j < keep.length; j++) if (BAFilmTrack.iou(list[i].box, keep[j].box) > thr) { ok = false; break; }
    if (ok) keep.push(list[i]);
  }
  return keep;
}

// ------------------------------------------------------------------ appearance: the jersey's colours
// a 75-bin histogram of the torso (8 hues x 3 saturations x 3 brightnesses, plus black / grey / white), square-rooted
// and normalised (so a cosine compares two jerseys fairly)
function appearance(img, lb, b) {
  var bw = b[2] - b[0], bh = b[3] - b[1];
  var x1 = Math.round((b[0] + bw * 0.28) * lb.k + lb.ox), x2 = Math.round((b[2] - bw * 0.28) * lb.k + lb.ox);
  var y1 = Math.round((b[1] + bh * 0.18) * lb.k + lb.oy), y2 = Math.round((b[1] + bh * 0.52) * lb.k + lb.oy);
  if (x2 - x1 < 2 || y2 - y1 < 2) return null;
  var hst = new Float32Array(75), d = img.data, n = 0;
  for (var y = Math.max(0, y1); y < Math.min(S, y2); y++) for (var x = Math.max(0, x1); x < Math.min(S, x2); x++) {
    var o = (y * S + x) * 4, r = d[o] / 255, g = d[o + 1] / 255, bl = d[o + 2] / 255;
    var mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), v = mx, s = mx ? (mx - mn) / mx : 0, bin;
    if (s < 0.22 || v < 0.16) bin = 72 + (v < 0.3 ? 0 : v < 0.7 ? 1 : 2);
    else {
      var hh = mx === r ? ((g - bl) / (mx - mn)) % 6 : mx === g ? (bl - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      hh = (hh * 60 + 360) % 360;
      bin = Math.floor(hh / 45) * 9 + (s < 0.5 ? 0 : s < 0.75 ? 1 : 2) * 3 + (v < 0.45 ? 0 : v < 0.75 ? 1 : 2);
    }
    hst[bin]++; n++;
  }
  if (n < 6) return null;
  var ss = 0;
  for (var i = 0; i < 75; i++) { hst[i] = Math.sqrt(hst[i] / n); ss += hst[i] * hst[i]; }
  ss = Math.sqrt(ss) || 1;
  var out = new Array(75);
  for (i = 0; i < 75; i++) out[i] = hst[i] / ss;
  return out;
}

// ------------------------------------------------------------------ the camera's motion (BoT-SORT's GMC)
function grayOf(bm) {
  var gh = Math.round(GW * bm.height / bm.width), c = new OffscreenCanvas(GW, gh), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(bm, 0, 0, GW, gh);
  var d = x.getImageData(0, 0, GW, gh).data, g = new Float32Array(GW * gh);
  for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  return { w: GW, h: gh, g: g };
}
function down(im) {                                   // half size (a pyramid level)
  var w = im.w >> 1, h = im.h >> 1, g = new Float32Array(w * h);
  for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
    var o = 2 * y * im.w + 2 * x;
    g[y * w + x] = (im.g[o] + im.g[o + 1] + im.g[o + im.w] + im.g[o + im.w + 1]) / 4;
  }
  return { w: w, h: h, g: g };
}
function px(im, x, y) {                               // bilinear sample
  if (x < 0) x = 0; if (y < 0) y = 0; if (x > im.w - 1.001) x = im.w - 1.001; if (y > im.h - 1.001) y = im.h - 1.001;
  var x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, o = y0 * im.w + x0;
  return (im.g[o] * (1 - fx) + im.g[o + 1] * fx) * (1 - fy) + (im.g[o + im.w] * (1 - fx) + im.g[o + im.w + 1] * fx) * fy;
}
// pyramidal Lucas-Kanade: where each point of the previous picture went
function lk(P, Q, pts) {
  var levels = 3, pyrP = [P], pyrQ = [Q], R = 4;
  for (var l = 1; l < levels; l++) { pyrP.push(down(pyrP[l - 1])); pyrQ.push(down(pyrQ[l - 1])); }
  return pts.map(function (p) {
    var gx = 0, gy = 0, ok = true;
    for (var l = levels - 1; l >= 0; l--) {
      var A = pyrP[l], B = pyrQ[l], s = 1 / (1 << l), x0 = p[0] * s, y0 = p[1] * s;
      gx *= 2; gy *= 2; if (l === levels - 1) { gx = 0; gy = 0; }
      var Ixx = 0, Iyy = 0, Ixy = 0, ix = [], iy = [], iv = [];
      for (var dy = -R; dy <= R; dy++) for (var dx = -R; dx <= R; dx++) {
        var X = x0 + dx, Y = y0 + dy, a = (px(A, X + 1, Y) - px(A, X - 1, Y)) / 2, b = (px(A, X, Y + 1) - px(A, X, Y - 1)) / 2;
        Ixx += a * a; Iyy += b * b; Ixy += a * b; ix.push(a); iy.push(b); iv.push(px(A, X, Y));
      }
      var det = Ixx * Iyy - Ixy * Ixy;
      if (det < 1e-3) { ok = false; break; }
      var vx = 0, vy = 0;
      for (var it = 0; it < 8; it++) {
        var bx = 0, by = 0, k = 0;
        for (dy = -R; dy <= R; dy++) for (dx = -R; dx <= R; dx++, k++) {
          var e = iv[k] - px(B, x0 + dx + gx + vx, y0 + dy + gy + vy);
          bx += e * ix[k]; by += e * iy[k];
        }
        var ux = (Iyy * bx - Ixy * by) / det, uy = (Ixx * by - Ixy * bx) / det;
        vx += ux; vy += uy;
        if (ux * ux + uy * uy < 0.0009) break;
      }
      gx += vx; gy += vy;
    }
    return ok ? [p[0] + gx, p[1] + gy] : null;
  });
}
// the points to follow: corners with texture (Shi-Tomasi), away from the people (who move on their own)
function features(im, people, scale) {
  var out = [], step = 10, R = 3;
  for (var y = 12; y < im.h - 12; y += step) for (var x = 12; x < im.w - 12; x += step) {
    var bad = false;
    for (var i = 0; i < people.length; i++) {
      var b = people[i].box;
      if (x >= b[0] * scale - 4 && x <= b[2] * scale + 4 && y >= b[1] * scale - 4 && y <= b[3] * scale + 4) { bad = true; break; }
    }
    if (bad) continue;
    var Ixx = 0, Iyy = 0, Ixy = 0;
    for (var dy = -R; dy <= R; dy++) for (var dx = -R; dx <= R; dx++) {
      var o = (y + dy) * im.w + x + dx, a = (im.g[o + 1] - im.g[o - 1]) / 2, b2 = (im.g[o + im.w] - im.g[o - im.w]) / 2;
      Ixx += a * a; Iyy += b2 * b2; Ixy += a * b2;
    }
    var tr = Ixx + Iyy, lam = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - (Ixx * Iyy - Ixy * Ixy)));
    if (lam > 60) out.push([x, y, lam]);
  }
  out.sort(function (a, b) { return b[2] - a[2]; });
  return out.slice(0, 160);
}
function affineFrom(pairs) {                           // least squares x' = a x + b y + c, y' = d x + e y + f
  var n = pairs.length, S0 = [0, 0, 0, 0, 0, 0, 0, 0, 0], bx = [0, 0, 0], by = [0, 0, 0];
  for (var i = 0; i < n; i++) {
    var x = pairs[i][0], y = pairs[i][1], u = pairs[i][2], v = pairs[i][3], r = [x, y, 1];
    for (var a = 0; a < 3; a++) { for (var b = 0; b < 3; b++) S0[a * 3 + b] += r[a] * r[b]; bx[a] += r[a] * u; by[a] += r[a] * v; }
  }
  var inv = inv3(S0);
  if (!inv) return null;
  var p = [0, 1, 2].map(function (k) { return inv[k * 3] * bx[0] + inv[k * 3 + 1] * bx[1] + inv[k * 3 + 2] * bx[2]; });
  var q = [0, 1, 2].map(function (k) { return inv[k * 3] * by[0] + inv[k * 3 + 1] * by[1] + inv[k * 3 + 2] * by[2]; });
  return [p[0], p[1], p[2], q[0], q[1], q[2]];
}
function inv3(m) {
  var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
  var A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, D = a * A + b * B + c * C;
  if (Math.abs(D) < 1e-9) return null;
  return [A / D, -(b * i - c * h) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, -(a * f - c * d) / D, C / D, -(a * h - b * g) / D, (a * e - b * d) / D];
}
function cameraMotion(gray, people, fullW) {
  if (!prevGray || prevGray.h !== gray.h) return null;
  var scale = gray.w / fullW;
  var pts = features(prevGray, people.prev || [], scale);
  if (pts.length < 12) return null;
  var to = lk(prevGray, gray, pts), pairs = [];
  pts.forEach(function (p, i) { if (to[i]) pairs.push([p[0], p[1], to[i][0], to[i][1]]); });
  if (pairs.length < 10) return null;
  // RANSAC: the motion most of the points agree on (the camera), not the few that moved with a player
  var best = null, bestIn = [], it, seed = 12345;
  function rnd(n) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }
  for (it = 0; it < 80; it++) {
    var s = [pairs[rnd(pairs.length)], pairs[rnd(pairs.length)], pairs[rnd(pairs.length)]];
    var A = affineFrom(s);
    if (!A) continue;
    var inl = pairs.filter(function (p) { var u = A[0] * p[0] + A[1] * p[1] + A[2] - p[2], v = A[3] * p[0] + A[4] * p[1] + A[5] - p[3]; return u * u + v * v < 0.8; });
    if (inl.length > bestIn.length) { bestIn = inl; best = A; }
  }
  if (!best || bestIn.length < Math.max(8, pairs.length * 0.3)) return null;
  var F = affineFrom(bestIn) || best;
  // a camera only pans, tilts and zooms: anything wilder is a cut to another camera (the tracker starts fresh)
  var sc = Math.sqrt(Math.abs(F[0] * F[4] - F[1] * F[3]));
  if (sc < 0.85 || sc > 1.18 || Math.abs(F[1]) > 0.06 || Math.abs(F[3]) > 0.06) return { cut: true };
  return [F[0], F[1], F[2] / scale, F[3], F[4], F[5] / scale];
}

// ------------------------------------------------------------------ a player's picture (for naming him later)
async function keepThumb(bm, t) {
  var b = t.box, w = b[2] - b[0], h = b[3] - b[1];
  var old = thumbs[t.id];
  if (old && old.area >= w * h) return;
  if (h < 40) return;
  try {
    var c = new OffscreenCanvas(64, 128), x = c.getContext("2d");
    var sx = Math.max(0, b[0] - w * 0.1), sy = Math.max(0, b[1] - h * 0.05), sw = Math.min(bm.width - sx, w * 1.2), sh = Math.min(bm.height - sy, h * 1.1);
    x.fillStyle = "#111"; x.fillRect(0, 0, 64, 128);
    var k = Math.min(64 / sw, 128 / sh);
    x.drawImage(bm, sx, sy, sw, sh, (64 - sw * k) / 2, (128 - sh * k) / 2, sw * k, sh * k);
    thumbs[t.id] = { area: w * h, canvas: c };
  } catch (e) {}
}

var lastPeople = [];
async function frame(m) {
  var bm = m.bitmap, W = bm.width, H = bm.height, t0 = performance.now();
  var lb = letterbox(bm);
  var out = await det.run({ images: toTensor(lb.img) });
  var found = decode(out[det.outputNames[0]], lb, W, H, "det");
  if (pose && (frameNo % (m.poseEvery || 1) === 0)) {
    try {
      var po = await pose.run({ images: toTensor(lb.img) });
      var pp = decode(po[pose.outputNames[0]], lb, W, H, "pose").people;
      found.people.forEach(function (p) {          // each player's joints, from the pose model's matching box
        var best = null, bi = 0.5;
        pp.forEach(function (q) { var o = BAFilmTrack.iou(p.box, q.box); if (o > bi) { bi = o; best = q; } });
        if (best) p.kps = best.kps;
      });
    } catch (e) {}
  }
  var tDet = performance.now() - t0;
  // only the area the film's court covers (a fixed camera, calibrated): the crowd and the benches stay out
  if (roi) found.people = found.people.filter(function (p) { return inPoly([(p.box[0] + p.box[2]) / 2, p.box[3]], roi); });
  found.people.forEach(function (p) { p.emb = appearance(lb.img, lb, p.box); });
  var gray = grayOf(bm), motion = cameraMotion(gray, { prev: lastPeople }, W), cut = false;
  if (motion && motion.cut) { cut = true; motion = null; }
  prevGray = gray; lastPeople = found.people;
  if (cut) {                                       // a different camera: start the boxes' motion over (identities stay)
    tracker.tracks.forEach(function (t) { t.kf.v = [0, 0, 0, 0]; });
  }
  var live = tracker.update(found.people, motion);
  var b = balls.update(found.ball, motion);
  frameNo++;
  for (var i = 0; i < live.length; i++) if (frameNo % 3 === 0 || !thumbs[live[i].id]) await keepThumb(bm, live[i]);
  bm.close();
  var P = live.map(function (t) {
    var r = [t.id, Math.round(t.box[0]), Math.round(t.box[1]), Math.round(t.box[2]), Math.round(t.box[3]), Math.round(t.score * 100)];
    if (t.kps) r.push(t.kps.map(function (v, k) { return k % 3 === 2 ? Math.round(v * 100) : Math.round(v); }));
    return r;
  });
  post({ type: "result", i: m.i, t: m.t, P: P, B: b ? [Math.round(b.x), Math.round(b.y), Math.round(b.r), b.seen ? 1 : 0, Math.round(b.score * 100)] : null,
    M: motion ? motion.map(function (v, k) { return k === 2 || k === 5 ? Math.round(v * 100) / 100 : Math.round(v * 1e5) / 1e5; }) : null, cut: cut,
    ms: Math.round(performance.now() - t0), det: Math.round(tDet), n: found.people.length });
}
function inPoly(p, poly) {
  var c = false;
  for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    var a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

async function finish() {
  var tracks = tracker.all().map(function (t) {
    return { id: t.id, start: t.start, last: t.last, hits: t.hits, nEmb: t.nEmb, emb: t.emb ? t.emb.map(function (v) { return Math.round(v * 1000) / 1000; }) : null };
  });
  var pics = {};
  for (var id in thumbs) {
    try { pics[id] = await thumbs[id].canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }); } catch (e) {}
  }
  post({ type: "done", tracks: tracks, thumbs: pics });
}

var chain = Promise.resolve();
self.onmessage = function (e) {
  var m = e.data || {};
  chain = chain.then(function () {
    if (m.type === "init") return init(m).catch(function (err) { post({ type: "error", where: "init", text: String(err && err.message || err) }); });
    if (m.type === "roi") { roi = m.poly || null; return; }
    if (m.type === "frame") return frame(m).catch(function (err) { post({ type: "error", where: "frame", i: m.i, text: String(err && err.message || err) }); try { m.bitmap.close(); } catch (e2) {} });
    if (m.type === "finish") return finish();
    if (m.type === "reset") { tracker = new BAFilmTrack.Tracker({ fps: m.fps || fps }); balls = new BAFilmTrack.BallTracker(m.fps || fps); prevGray = null; thumbs = {}; frameNo = 0; return; }
  });
};
