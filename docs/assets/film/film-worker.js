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
self.importScripts("film-track.js?v=3");

var SW = 640, SH = 640;                          // the models' input size (640 x 384 for widescreen film: no bars to look at)
var det = null, pose = null, backend = "", tracker = null, balls = null, usePose = false;
var cv = null, cx = null, prevGray = null, roi = null, thumbs = {}, frameNo = 0, fps = 10;
var GW = 256;                                    // the camera-motion picture's width
// jersey numbers
var ocrDet = null, ocrRec = null, ocrCv = null, ocrCx = null, OD = 320, nums = {}, ocrTurn = 0;
// numbers locked to players: once a player's number is read surely, it's his (lockId[track] = "32", lockNum["A:32"] = track);
// last seen of a locked player (to hand his number to the new box he comes back as)
var lockId = {}, lockNum = {}, lockSeen = {};
// the court, from the calibration (picture -> feet), carried along with the camera's motion: who's off it
var court = null;
function aff3(A) { return [A[0], A[1], A[2], A[3], A[4], A[5], 0, 0, 1]; }
function mul3(a, b) { var o = []; for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return o; }
function inv3(m) {
  var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
  var A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g, det = a * A + b * B + c * Cc;
  if (!det) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, Cc / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
function feetOf(t) {
  if (!court || court.lost) return null;
  var H = court.H, x = (t.box[0] + t.box[2]) / 2, y = t.box[3], w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}
function offCourt(t) {
  var p = feetOf(t); if (!p) return false;
  return Math.abs(p[0]) > court.L / 2 + 2.5 || Math.abs(p[1]) > court.W / 2 + 2.5;
}
var DIGIT_CLASS = [26, 93, 25, 94, 632, 631, 933, 29, 27, 1109];   // where "0".."9" are in the reader's 6625 characters
// the teams, worked out as the film goes (jersey colours): who's a referee, each team's colour
var colorOf = {}, teamNow = {}, teamColor = {}, lastTeams = 0;

function post(m, tr) { self.postMessage(m, tr || []); }

// ------------------------------------------------------------------ the models
async function init(m) {
  self.importScripts(m.ortBase + "ort.webgpu.min.js");
  ort.env.wasm.wasmPaths = m.ortBase;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  ort.env.logLevel = "error";
  var tries = m.backend === "wasm" ? ["wasm"] : ["webgpu", "wasm"];
  if (m.wide && m.models.detWide) { SW = 640; SH = 384; m.models.det = m.models.detWide; if (m.models.poseWide) m.models.pose = m.models.poseWide; }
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
  // jersey numbers: PaddleOCR's text finder and reader (PP-OCRv3, through RapidOCR's ONNX copies), loaded quietly --
  // tracking works without them
  if (m.models.ocrDet && m.models.ocrRec) {
    try {
      post({ type: "status", text: "Loading the jersey-number reader…" });
      ocrDet = await ort.InferenceSession.create(m.models.ocrDet, { executionProviders: [backend], graphOptimizationLevel: "all" });
      ocrRec = await ort.InferenceSession.create(m.models.ocrRec, { executionProviders: [backend], graphOptimizationLevel: "all" });
      ocrCv = new OffscreenCanvas(OD, OD); ocrCx = ocrCv.getContext("2d", { willReadFrequently: true });
    } catch (e) { ocrDet = ocrRec = null; }
  }
  tracker = new BAFilmTrack.Tracker({ fps: fps, appearanceWeight: 0.35 });
  balls = new BAFilmTrack.BallTracker(fps);
  cv = new OffscreenCanvas(SW, SH); cx = cv.getContext("2d", { willReadFrequently: true });
  // warm the model up once (the first run compiles the graphics card's programs)
  var t0 = performance.now();
  await det.run({ images: new ort.Tensor("float32", new Float32Array(3 * SW * SH), [1, 3, SH, SW]) });
  post({ type: "ready", backend: backend, warm: Math.round(performance.now() - t0), pose: usePose });
}

// ------------------------------------------------------------------ one frame
function letterbox(bm) {
  var k = Math.min(SW / bm.width, SH / bm.height), w = Math.round(bm.width * k), h = Math.round(bm.height * k);
  var ox = Math.floor((SW - w) / 2), oy = Math.floor((SH - h) / 2);
  cx.fillStyle = "rgb(114,114,114)"; cx.fillRect(0, 0, SW, SH);
  cx.drawImage(bm, 0, 0, bm.width, bm.height, ox, oy, w, h);
  var img = cx.getImageData(0, 0, SW, SH);
  return { k: k, ox: ox, oy: oy, img: img };
}
function toTensor(img) {
  var d = img.data, n = SW * SH, f = new Float32Array(3 * n);
  for (var i = 0, j = 0; i < n; i++, j += 4) { f[i] = d[j] / 255; f[n + i] = d[j + 1] / 255; f[2 * n + i] = d[j + 2] / 255; }
  return new ort.Tensor("float32", f, [1, 3, SH, SW]);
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
  for (var y = Math.max(0, y1); y < Math.min(SH, y2); y++) for (var x = Math.max(0, x1); x < Math.min(SW, x2); x++) {
    var o = (y * SW + x) * 4, r = d[o] / 255, g = d[o + 1] / 255, bl = d[o + 2] / 255;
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
async function keepThumb(bm, t, key) {
  var b = t.box, w = b[2] - b[0], h = b[3] - b[1];
  if (key == null) key = t.id;
  var old = thumbs[key];
  if (old && old.area >= w * h) return;
  if (h < 40) return;
  try {
    var c = new OffscreenCanvas(64, 128), x = c.getContext("2d");
    var sx = Math.max(0, b[0] - w * 0.1), sy = Math.max(0, b[1] - h * 0.05), sw = Math.min(bm.width - sx, w * 1.2), sh = Math.min(bm.height - sy, h * 1.1);
    x.fillStyle = "#111"; x.fillRect(0, 0, 64, 128);
    var k = Math.min(64 / sw, 128 / sh);
    x.drawImage(bm, sx, sy, sw, sh, (64 - sw * k) / 2, (128 - sh * k) / 2, sw * k, sh * k);
    thumbs[key] = { area: w * h, canvas: c };
  } catch (e) {}
}

var lastPeople = [], lastT = null, floor = null;
// the court's own colour (the wood): measured just under the players' feet, frame by frame (smoothed), so it can be
// left out of each player's jersey colour
function floorColor(img, lb, people) {
  var d = img.data, sum = [0, 0, 0], n = 0;
  people.forEach(function (p) {
    var b = p.box, h = b[3] - b[1]; if (p.score < 0.4 || h < 20) return;
    var y1 = Math.round((b[3] + h * 0.03) * lb.k + lb.oy), y2 = Math.round((b[3] + h * 0.1) * lb.k + lb.oy);
    var x1 = Math.round((b[0] - (b[2] - b[0]) * 0.4) * lb.k + lb.ox), x2 = Math.round((b[2] + (b[2] - b[0]) * 0.4) * lb.k + lb.ox);
    for (var y = Math.max(0, y1); y < Math.min(SH, y2); y += 2) for (var x = Math.max(0, x1); x < Math.min(SW, x2); x += 2) {
      var o = (y * SW + x) * 4; sum[0] += d[o]; sum[1] += d[o + 1]; sum[2] += d[o + 2]; n++;
    }
  });
  if (n < 30) return;
  var c = [sum[0] / n, sum[1] / n, sum[2] / n];
  floor = floor ? [0.8 * floor[0] + 0.2 * c[0], 0.8 * floor[1] + 0.2 * c[1], 0.8 * floor[2] + 0.2 * c[2]] : c;
}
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
  floorColor(lb.img, lb, found.people);
  var gray = grayOf(bm), motion = cameraMotion(gray, { prev: lastPeople }, W), cut = false;
  if (motion && motion.cut) { cut = true; motion = null; }
  prevGray = gray; lastPeople = found.people;
  if (cut) {                                       // a different camera: start the boxes' motion over (identities stay)
    tracker.tracks.forEach(function (t) { t.kf.v = [0, 0, 0, 0]; });
  }
  // the court calibrated later in the film than tip-off: known from that moment on
  if (courtAt && m.t != null && m.t >= courtAt.t - 0.6 / fps) { court = courtAt; courtAt = null; }
  // the court moves with the camera (a cut to another camera: unknown from then on)
  if (court) { if (cut) court.lost = true; else if (motion && !court.fixed) { var Mi = inv3(aff3(motion)); if (Mi) court.H = mul3(court.H, Mi); } }
  var dtF = lastT != null && m.t != null ? m.t - lastT : 0; lastT = m.t;
  var live = tracker.update(found.people, motion, dtF);
  var b = balls.update(found.ball, motion);
  frameNo++;
  live.forEach(function (t) {                                     // off the court this frame? (and how often he is)
    t.off = offCourt(t); t.offR = (t.offR == null ? (t.off ? 1 : 0) : 0.85 * t.offR + 0.15 * (t.off ? 1 : 0));
  });
  var rgbNow = {};
  live.forEach(function (t) {
    var rgb = torsoColor(lb.img, lb, t.box);                    // (his torso in this frame)
    if (rgb) { rgbNow[t.id] = rgb; var c0 = colorOf[t.id]; colorOf[t.id] = c0 ? [0.85 * c0[0] + 0.15 * rgb[0], 0.85 * c0[1] + 0.15 * rgb[1], 0.85 * c0[2] + 0.15 * rgb[2]] : rgb; }
  });
  if (frameNo - lastTeams >= fps) { lastTeams = frameNo; updateTeams(); } else joinNearest(live);
  updateSlots(live, rgbNow);                                    // the ten: each box in its player's place
  if (seed && m.t != null && m.t >= seed.t - 0.6 / fps) {        // the numbers read on the calibration frame: theirs
    // (each one once his place exists; the camera moves a little meanwhile, so his box is followed by the tracker's)
    seed.people = seed.people.filter(function (sp) {
      if (!sp.tid) { var bo = 0.4; live.forEach(function (t) { var o = BAFilmTrack.iou(t.box, sp.box); if (o > bo) { bo = o; sp.tid = t.id; } }); if (!sp.tid) return false; }
      if (boundTo[sp.tid] == null) return true;
      slotRead(slots[boundTo[sp.tid]], [[sp.num, sp.conf], [sp.num, sp.conf]], live);
      return false;
    });
    if (!seed.people.length || m.t > seed.t + 3) seed = null;
  }
  await maybeRead(bm, live, H);
  var show = {}, N = {};
  live.forEach(function (t) {
    var k = boundTo[t.id]; if (k == null) return;
    var s2 = slots[k], nn = s2.num || slotGuess(s2); show[SLOT0 + k] = s2.team; if (nn) N[SLOT0 + k] = nn;
  });
  for (var i = 0; i < live.length; i++) { var oid = slotOut(live[i]); if (frameNo % 3 === 0 || !thumbs[oid]) await keepThumb(bm, live[i], oid); }
  bm.close();
  var P = live.map(function (t) {
    var r = [slotOut(t), Math.round(t.box[0]), Math.round(t.box[1]), Math.round(t.box[2]), Math.round(t.box[3]), Math.round(t.score * 100)];
    if (t.kps) r.push(t.kps.map(function (v, k) { return k % 3 === 2 ? Math.round(v * 100) : Math.round(v); }));
    return r;
  });
  post({ type: "result", i: m.i, t: m.t, P: P, show: show, N: N, colors: teamColor, dbg: self.BA_DBG ? live.map(function (t) { return [t.id, teamNow[t.id] || "-", (colorOf[t.id] || []).map(Math.round), t.nEmb || 0, t.hits || 0, Math.round(t.box[3] - t.box[1])]; }) : null, B: b ? [Math.round(b.x), Math.round(b.y), Math.round(b.r), b.seen ? 1 : 0, Math.round(b.score * 100)] : null,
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

// ------------------------------------------------------------------ jersey numbers (read while tracking, voted on)
// The torso of one player whose box is big enough to read, every other frame (taking turns): the text finder looks
// for writing on it, the reader reads each piece it finds, and only a read that's one or two digits counts. Every
// player gets many reads over the film; his number is the one most of them agree on (film-analytics.js).
// the text reader on one piece of the chest (in the 320 x 320 picture): "32" and how sure, or null (not one or two digits)
async function recognize(X0, Y0, cw, ch) {
  if (cw < 4 || ch < 4) return null;
  var RW = Math.min(320, Math.max(16, Math.ceil(cw * 48 / ch)));
  var rc = recCv || (recCv = new OffscreenCanvas(320, 48)), rx = recCx || (recCx = rc.getContext("2d", { willReadFrequently: true }));
  rx.fillStyle = "#808080"; rx.fillRect(0, 0, 320, 48);
  rx.drawImage(ocrCv, X0, Y0, cw, ch, 0, 0, RW, 48);
  var rd = rx.getImageData(0, 0, 320, 48).data, rn = 320 * 48, rf = new Float32Array(3 * rn), i, j;
  for (i = 0, j = 0; i < rn; i++, j += 4) {
    var inside = (i % 320) < RW;
    rf[i] = inside ? (rd[j + 2] / 255 - 0.5) / 0.5 : 0; rf[rn + i] = inside ? (rd[j + 1] / 255 - 0.5) / 0.5 : 0; rf[2 * rn + i] = inside ? (rd[j] / 255 - 0.5) / 0.5 : 0;
  }
  var ro = await ocrRec.run({ x: new ort.Tensor("float32", rf, [1, 3, 48, 320]) });
  var out = ro[ocrRec.outputNames[0]], T = out.dims[1], C = out.dims[2], od = out.data;
  var txt = "", prev = 0, conf = 0, nc = 0;
  for (var tt = 0; tt < T; tt++) {
    var best = 0, bv = -1, base = tt * C;
    for (var c = 0; c < C; c++) if (od[base + c] > bv) { bv = od[base + c]; best = c; }
    if (best !== 0 && best !== prev) {
      var dg = DIGIT_CLASS.indexOf(best);
      if (dg < 0) return null;
      txt += dg; conf += bv; nc++;
    }
    prev = best;
  }
  if (txt.length >= 1 && txt.length <= 2 && nc && conf / nc >= 0.5) return [txt.replace(/^0(\d)$/, "$1"), conf / nc];
  return null;
}
var recCv = null, recCx = null;
async function readNumber(bm, t) {
  var b = t.box, w = b[2] - b[0], h = b[3] - b[1];
  var sx = b[0], sy = b[1] + h * 0.12, sw = w, sh = h * 0.4;
  var k = OD / Math.max(sw, sh), dw = Math.round(sw * k), dh = Math.round(sh * k), ox = (OD - dw) >> 1, oy = (OD - dh) >> 1;
  ocrCx.fillStyle = "#000"; ocrCx.fillRect(0, 0, OD, OD);
  ocrCx.drawImage(bm, sx, sy, sw, sh, ox, oy, dw, dh);
  var img = ocrCx.getImageData(0, 0, OD, OD), d = img.data, n = OD * OD, f = new Float32Array(3 * n);
  var M = [0.485, 0.456, 0.406], SD = [0.229, 0.224, 0.225];
  for (var i = 0, j = 0; i < n; i++, j += 4) {            // (blue, green, red: the order the model was trained in)
    f[i] = (d[j + 2] / 255 - M[0]) / SD[0]; f[n + i] = (d[j + 1] / 255 - M[1]) / SD[1]; f[2 * n + i] = (d[j] / 255 - M[2]) / SD[2];
  }
  var o = await ocrDet.run({ x: new ort.Tensor("float32", f, [1, 3, OD, OD]) });
  var prob = o[ocrDet.outputNames[0]].data;
  // the pieces of writing: connected spots of the "text here" map
  var lab = new Int32Array(n), boxes = [], stack = [];
  for (var p = 0; p < n; p++) {
    if (lab[p] || prob[p] <= 0.3) continue;
    var id = boxes.length + 1, x0 = OD, y0 = OD, x1 = 0, y1 = 0, area = 0, sum = 0;
    lab[p] = id; stack.push(p);
    while (stack.length) {
      var q = stack.pop(), qx = q % OD, qy = (q / OD) | 0;
      area++; sum += prob[q];
      if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
      var nb = [q - 1, q + 1, q - OD, q + OD];
      for (var z = 0; z < 4; z++) {
        var r = nb[z];
        if (r < 0 || r >= n || lab[r] || prob[r] <= 0.3) continue;
        if ((z === 0 && qx === 0) || (z === 1 && qx === OD - 1)) continue;
        lab[r] = id; stack.push(r);
      }
    }
    if (y1 - y0 >= 6 && area >= 20 && sum / area >= 0.5) boxes.push([x0, y0, x1 + 1, y1 + 1, area]);
  }
  var reads = [];
  boxes.sort(function (p1, p2) { return p2[4] - p1[4]; });
  for (var bi = 0; bi < boxes.length && bi < 3; bi++) {
    var bx = boxes[bi], bw0 = bx[2] - bx[0], bh0 = bx[3] - bx[1], grow = bx[4] * 1.6 / (2 * (bw0 + bh0));
    var X0 = Math.max(0, bx[0] - grow), Y0 = Math.max(0, bx[1] - grow), X1 = Math.min(OD, bx[2] + grow), Y1 = Math.min(OD, bx[3] + grow);
    var r1 = await recognize(X0, Y0, X1 - X0, Y1 - Y0);
    if (r1) reads.push(r1);
  }
  return reads;
}
async function maybeRead(bm, live, H) {
  if (!ocrDet) return;
  var big = function (t) { return (t.box[3] - t.box[1]) >= Math.max(44, H * 0.07) && !t.off; };
  var placed = live.filter(function (t) { return boundTo[t.id] != null && big(t); });
  var open = placed.filter(function (t) { return !slots[boundTo[t.id]].num; }), done = placed.filter(function (t) { return slots[boundTo[t.id]].num; });
  // every frame while someone's number isn't known; then a check every third frame (a swap after a crossing)
  if (!open.length && frameNo % 3) return;
  var turn = ocrTurn++, pool = (turn % 4 === 3 && done.length) || !open.length ? done : open;
  if (!pool.length) {                                  // nobody placed yet: any player-sized box (his own reads)
    pool = live.filter(function (t) { return big(t) && teamNow[t.id] !== "ref"; });
    if (!pool.length || frameNo % 2) return;
  }
  // the one read longest ago
  var t = pool.slice().sort(function (a2, b2) { return (a2.readAt || 0) - (b2.readAt || 0); })[0];
  t.readAt = frameNo;
  try {
    var reads = await readNumber(bm, t);
    var v = nums[t.id] || (nums[t.id] = { votes: {}, n: 0 });
    reads.forEach(function (r) { v.votes[r[0]] = (v.votes[r[0]] || 0) + r[1]; v.n++; });
    if (boundTo[t.id] != null) slotRead(slots[boundTo[t.id]], reads, live);
  } catch (e) {}
}
// a sure number: his from now on. Another box that had it (his old one, lost) gives it up.
function lock(id, tm, n, live) {
  var key = tm + ":" + n, prev = lockNum[key];
  if (prev != null && prev !== id) {
    var alive = live.some(function (t) { return t.id === prev && !t.off; });
    if (alive) {                                               // two on the floor with it: the one read more surely keeps it
      var a = nums[id], b = nums[prev];
      if (b && a && (b.votes[n] || 0) >= (a.votes[n] || 0)) return;
    }
    delete lockId[prev];
  }
  if (lockId[id]) delete lockNum[tm + ":" + lockId[id]];
  lockId[id] = n; lockNum[key] = id;
}
// a locked player read again: the same number (all good), or -- twice running, surely -- another one. If that other
// number is a teammate's on the floor, the two boxes swapped players in a crossing: their numbers swap back.
function checkLock(t, tm, reads, live) {
  var n0 = lockId[t.id], v = nums[t.id] || (nums[t.id] = { votes: {}, n: 0 }), sure = reads.filter(function (r) { return r[1] >= 0.75; });
  v.chk = v.chk || {};
  if (sure.some(function (r) { return r[0] === n0; })) { v.chk = {}; return; }
  sure.forEach(function (r) { v.chk[r[0]] = (v.chk[r[0]] || 0) + 1; });
  var n1 = Object.keys(v.chk).filter(function (k) { return v.chk[k] >= 2; })[0];
  if (!n1) return;
  v.chk = {};
  var other = lockNum[tm + ":" + n1];
  if (other != null && other !== t.id && live.some(function (x) { return x.id === other; })) {
    lockId[other] = n0; lockNum[tm + ":" + n0] = other;
    lockId[t.id] = n1; lockNum[tm + ":" + n1] = t.id;
    if (nums[other]) nums[other].chk = {};
  } else {
    if (other != null && other !== t.id) delete lockId[other];
    delete lockNum[tm + ":" + n0]; lockId[t.id] = n1; lockNum[tm + ":" + n1] = t.id;
  }
}
// a player lost for a moment comes back as a new box: near where he was last seen, his team, soon -- his number goes with him
function inheritNumbers(live) {
  var here = {};
  live.forEach(function (t) { here[t.id] = 1; if (lockId[t.id]) lockSeen[t.id] = { f: frameNo, box: t.box.slice() }; });
  var gone = Object.keys(lockSeen).filter(function (id) { return !here[id] && frameNo - lockSeen[id].f <= Math.max(6, fps * 2); });
  if (!gone.length) return;
  live.forEach(function (t) {
    if (lockId[t.id] || (t.hits || 0) > fps * 3) return;
    var best = null, bd = 1e9;
    gone.forEach(function (id) {
      var b = lockSeen[id].box, h = Math.max(20, b[3] - b[1]);
      var d = Math.hypot((b[0] + b[2]) / 2 - (t.box[0] + t.box[2]) / 2, b[3] - t.box[3]) / h;
      var tmOld = teamNow[id], tmNew = teamNow[t.id];
      if (tmNew && tmOld && tmNew !== tmOld) return;
      if (d < 1.4 && d < bd) { bd = d; best = id; }
    });
    if (best == null) return;
    var n = lockId[best], tm = teamNow[best] || teamNow[t.id] || "?";
    delete lockId[best]; delete lockSeen[best];
    lockId[t.id] = n; lockNum[tm + ":" + n] = t.id;
    if (!teamNow[t.id] && teamNow[best]) teamNow[t.id] = teamNow[best];
    gone = gone.filter(function (x) { return x !== best; });
  });
}
function numberNow(id) {                              // a number shown while tracking: a locked one, or once the reads agree
  if (lockId[id]) return lockId[id];
  var v = nums[id]; if (!v) return null;
  if (v.done) return v.done;
  var top = Object.keys(v.votes).sort(function (a, b) { return v.votes[b] - v.votes[a]; })[0];
  return top && v.votes[top] >= 1.6 ? top : null;
}

// ------------------------------------------------------------------ the teams, as the film goes
// Every second: the jerseys of everyone tracked so far (weighted by how long they've been seen) in three groups; the
// smallest, mostly black / white / grey group is the referees; the other two are the teams, each shown in its own
// jersey colour. Then at most five players a team are shown at once (the ones seen longest and surest): the benches
// and the crowd are left out.
function kmeans(X, w, k) {
  // k-means++ starts (the heaviest jersey first, then the farthest ones), a few tries, the tightest grouping kept
  var n = X.length, best = null;
  function d2(a, b) { var s = 0; for (var q = 0; q < a.length; q++) { var e = a[q] - b[q]; s += e * e; } return s; }
  for (var tryN = 0; tryN < 4; tryN++) {
    var c = [], lab = new Array(n).fill(0), first = 0;
    for (var i = 1; i < n; i++) if (w[i] > w[first]) first = i;
    c.push(X[(first + tryN * 7) % n].slice());
    while (c.length < k) {
      var far = 0, fd = -1;
      for (i = 0; i < n; i++) { var m = 1e9; for (var j = 0; j < c.length; j++) m = Math.min(m, d2(X[i], c[j])); m *= w[i]; if (m > fd) { fd = m; far = i; } }
      c.push(X[far].slice());
    }
    var inertia = 0;
    for (var it = 0; it < 15; it++) {
      inertia = 0;
      for (i = 0; i < n; i++) { var bd = 1e9; for (j = 0; j < k; j++) { var dd = d2(X[i], c[j]); if (dd < bd) { bd = dd; lab[i] = j; } } inertia += bd * w[i]; }
      for (j = 0; j < k; j++) { var sm = new Array(X[0].length).fill(0), ws = 0; for (i = 0; i < n; i++) if (lab[i] === j) { ws += w[i]; for (var q = 0; q < sm.length; q++) sm[q] += w[i] * X[i][q]; } if (ws) c[j] = sm.map(function (v) { return v / ws; }); }
    }
    if (!best || inertia < best.inertia) best = { labels: lab.slice(), centers: c, inertia: inertia };
  }
  return best;
}
function updateTeams() {
  var ts = tracker.all().filter(function (t) { return t.emb && (t.hits || 0) >= Math.max(3, fps / 2) && colorOf[t.id]; });
  if (ts.length < 4) return;
  // each player: his jersey's colour histogram plus his shirt's average colour (its tint and brightness)
  ts = ts.filter(function (t) { return !(t.offR > 0.5); });          // (the benches and the coaches don't make the teams)
  ts = ts.filter(function (t) { if (isRef(t)) { teamNow[t.id] = "ref"; return false; } return true; });   // (the referees: their shirts)
  if (ts.length < 4) return;
  var X = ts.map(featOf), w = ts.map(function (t) { return Math.sqrt(t.hits || 1); });
  var km = kmeans(X, w, 3), sz = [0, 0, 0];
  km.labels.forEach(function (l, i) { sz[l] += w[i]; });
  // referees: stripes, so both a lot of black and a lot of white at once (a white or a black jersey has only one)
  var stripes = function (cc) { return Math.min(cc[72], cc[74]) + 0.5 * cc[73]; };
  var order = [0, 1, 2].sort(function (a, b) { return sz[a] - sz[b]; }), refJ = -1;
  var st0 = stripes(km.centers[order[0]]);
  if (sz[order[0]] <= 0.6 * sz[order[1]] && st0 > 0.3 && st0 >= Math.max(stripes(km.centers[order[1]]), stripes(km.centers[order[2]])) + 0.08) refJ = order[0];
  if (refJ < 0) {                                   // (no group that looks like referees: just the two teams)
    km = kmeans(X, w, 2); sz = [0, 0]; km.labels.forEach(function (l, i) { sz[l] += w[i]; });
  }
  var teamJs = (refJ < 0 ? [0, 1] : [0, 1, 2].filter(function (j) { return j !== refJ; })).sort(function (a, b) { return sz[b] - sz[a]; }).slice(0, 2);
  var names = {}; names[teamJs[0]] = "A"; if (teamJs[1] != null) names[teamJs[1]] = "B"; if (refJ >= 0) names[refJ] = "ref";
  // each team keeps its name from one second to the next (the group with more of last second's A is A)
  if (teamJs[1] != null) {
    var vote = function (j, nm) { var v = 0; ts.forEach(function (t, i) { if (km.labels[i] === j && teamNow[t.id] === nm) v += w[i]; }); return v; };
    if (vote(teamJs[0], "A") + vote(teamJs[1], "B") < vote(teamJs[0], "B") + vote(teamJs[1], "A")) { names[teamJs[0]] = "B"; names[teamJs[1]] = "A"; }
  }
  var rgb = { A: [0, 0, 0, 0], B: [0, 0, 0, 0] };
  ts.forEach(function (t, i) {
    var tm = names[km.labels[i]] || "x"; teamNow[t.id] = tm;
    if (rgb[tm]) { var cc = colorOf[t.id]; rgb[tm][0] += cc[0] * w[i]; rgb[tm][1] += cc[1] * w[i]; rgb[tm][2] += cc[2] * w[i]; rgb[tm][3] += w[i]; }
  });
  ["A", "B"].forEach(function (k) { var r = rgb[k]; if (r[3]) { teamRGB[k] = [r[0] / r[3], r[1] / r[3], r[2] / r[3]]; teamColor[k] = vivid(teamRGB[k]); } });
  // (a team in dark grey or black jerseys: its players could pass for referees -- then nobody's a referee by his shirt alone)
  teamRef = {}; ["A", "B"].forEach(function (nm) { var c = teamRGB[nm]; if (!c) return; var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]); teamRef[nm] = (mx ? (mx - mn) / mx : 0) < 0.15 && (c[0] + c[1] + c[2]) / 3 < 110; });
  teamCenters = {}; Object.keys(names).forEach(function (j) { teamCenters[names[j]] = km.centers[j]; });
}
function featOf(t) {                                  // a player's jersey: its colour histogram, tint and brightness
  return featRGB(t.emb, colorOf[t.id]);
}
function featRGB(emb, c) {                            // (the shirt's own colour counts for most: the histogram has the floor and arms in it too)
  var f = emb.slice();
  f.push(3 * (c[0] - c[1]) / 255, 3 * (c[1] - c[2]) / 255, 3 * (c[0] - c[2]) / 255, 2.4 * (c[0] + c[1] + c[2]) / 765);
  return f;
}
// a referee's shirt: grey (no colour) and either striped (black and white) or a dark grey with black -- unlike both teams
function refLike(emb, c) {
  if (!emb || !c) return false;
  var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]), sat = mx ? (mx - mn) / mx : 0, v = (c[0] + c[1] + c[2]) / 3;
  if (sat >= 0.35) return false;
  var stripes = emb[72] >= 0.28 && emb[74] >= 0.28, grey = emb[72] + emb[73] >= 0.8 && emb[74] <= 0.2 && v <= 115;
  return stripes || grey;
}
var teamRef = {};                                     // (a team that wears dark grey or black itself)
function isRef(t) {
  if (!refLike(t.emb, colorOf[t.id])) return false;
  return !(teamRef.A || teamRef.B);
}
// a player who's just appeared joins the team whose jerseys his is nearest straight away (not at the next regroup)
var teamCenters = {};
function joinNearest(live) {
  var names = Object.keys(teamCenters); if (names.length < 2) return;
  live.forEach(function (t) {
    if (teamNow[t.id] || !t.emb || !colorOf[t.id]) return;
    var f = featOf(t), best = null, bd = 1e9;
    names.forEach(function (k) { var c = teamCenters[k], d = 0; for (var i = 0; i < f.length; i++) d += (f[i] - c[i]) * (f[i] - c[i]); if (d < bd) { bd = d; best = k; } });
    if (best) teamNow[t.id] = best;
  });
}
function vivid(c) {                                   // a jersey's colour, made bright enough to see on the film
  var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
  if ((mx - mn) / Math.max(1, mx) < 0.3) return mx > 105 ? "#F4F4F4" : "#9AA3AD";     // white / dark grey jerseys
  // a coloured jersey: its hue, made rich and bright (a TV picture or a gym's light washes it out)
  var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, M = mx / 255, d = (mx - mn) / 255, h;
  h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  var S = 0.78, V = 0.95, C = V * S, X = C * (1 - Math.abs((h / 60) % 2 - 1)), m0 = V - C, rgb;
  rgb = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
  return "#" + rgb.map(function (v) { return ("0" + Math.round((v + m0) * 255).toString(16)).slice(-2); }).join("");
}
function torsoColor(img, lb, b) {                     // the torso's main colour (its coloured pixels, else all of them)
  var bw = b[2] - b[0], bh = b[3] - b[1];
  var x1 = Math.round((b[0] + bw * 0.3) * lb.k + lb.ox), x2 = Math.round((b[2] - bw * 0.3) * lb.k + lb.ox);
  var y1 = Math.round((b[1] + bh * 0.2) * lb.k + lb.oy), y2 = Math.round((b[1] + bh * 0.48) * lb.k + lb.oy);
  var d = img.data, s = [0, 0, 0], n = 0, all = [0, 0, 0], na = 0, F = floor;
  for (var y = Math.max(0, y1); y < Math.min(SH, y2); y++) for (var x = Math.max(0, x1); x < Math.min(SW, x2); x++) {
    var o = (y * SW + x) * 4, r = d[o], g = d[o + 1], bl = d[o + 2], mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    // (the floor showing around him isn't his jersey)
    if (F && Math.abs(r - F[0]) + Math.abs(g - F[1]) + Math.abs(bl - F[2]) < 70) continue;
    all[0] += r; all[1] += g; all[2] += bl; na++;
    if (mx > 40 && (mx - mn) / mx > 0.25) { s[0] += r; s[1] += g; s[2] += bl; n++; }
  }
  if (n > na * 0.45) return [s[0] / n, s[1] / n, s[2] / n];
  return na > 6 ? [all[0] / na, all[1] / na, all[2] / na] : null;
}
function shownNow(live) {                              // what's drawn while tracking: no referees, at most 5 a team
  var by = { A: [], B: [] };
  live.forEach(function (t) { var tm = teamNow[t.id]; if (by[tm] && !t.off) by[tm].push(t); });
  var keep = {};
  ["A", "B"].forEach(function (k) {
    by[k].sort(function (a, b) { return (b.hits || 0) * b.score - (a.hits || 0) * a.score; }).slice(0, 5).forEach(function (t) { keep[t.id] = k; });
  });
  return keep;
}

// ------------------------------------------------------------------ the ten
// Ten places on the floor, five a team, each one player's for the whole film. A box from the tracker (one person,
// as long as the tracker can follow him) is put in a place; when the tracker loses him and he comes back as a new box
// (behind a teammate, a crossing, a camera move), the new box goes back into his place: the nearest free place of his
// team, near where he was last seen for the time that's passed, with his jersey -- and, once his number has been read,
// a box reading his number goes to his place wherever it is, and a box reading another number never does. So a player
// whose number is known is never lost: #32 is #32 from tip-off to the final horn.
//  - only players: the referees (their stripes) and anyone off the court (the benches, the coaches, the table, the crowd)
//    never get a place; a player stepping out of bounds to inbound the ball keeps his
//  - two boxes that swapped players in a crossing are put back: by their jerseys (a box in a place of the other team
//    whose jersey reads as the other team's, three frames running) and by their numbers (a place whose number is read
//    as a teammate's, twice, surely)
//  - substitutions: a new player coming on gets a place of his own (a place free for a while, or a sixth one), so his
//    numbers and his stats are never the player's he replaced
var SLOT0 = 900000, slots = [], boundTo = {}, teamRGB = {}, allowNums = null, ourRGB = null, courtAt = null;
function slotOut(t) { var k = boundTo[t.id]; return k != null ? SLOT0 + k : t.id; }
function onCourtStrict(t) {                           // standing on the court (a little give at the lines)
  var p = feetOf(t); if (!p) return !t.off;
  return Math.abs(p[0]) <= court.L / 2 + 0.75 && Math.abs(p[1]) <= court.W / 2 + 0.75;
}
function nearOut(t) {                                 // out of bounds, but close (an inbounder): a placed player keeps his place
  var p = feetOf(t); if (!p) return true;
  return Math.abs(p[0]) <= court.L / 2 + 5 && Math.abs(p[1]) <= court.W / 2 + 5;
}
function slotNum(s) { return s.num || null; }
function slotGuess(s) {                               // not sure yet, but most of his reads agree: shown meanwhile
  var keys = Object.keys(s.votes); if (!keys.length) return null;
  var tot = 0; keys.forEach(function (k) { tot += s.votes[k]; });
  keys.sort(function (a, b) { return s.votes[b] - s.votes[a]; });
  var n = keys[0], v = s.votes[n];
  if (v < 1.5 || v < 0.75 * tot) return null;
  // (a teammate's number, or a teammate read as it more: not his)
  return slots.some(function (o) { return o !== s && o.team === s.team && (o.num === n || (!o.num && (o.votes[n] || 0) > v)); }) ? null : n;
}
var seed = null;
function trackRead(id) {                              // what this box's own reads say (only when they agree)
  var v = nums[id]; if (!v) return null;
  var top = Object.keys(v.votes).sort(function (a, b) { return v.votes[b] - v.votes[a]; })[0];
  return top && v.votes[top] >= 1.4 ? top : null;
}
function cosD(a, b) { if (!a || !b) return 0.3; var s = 0, na = 0, nb = 0; for (var i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return 1 - s / (Math.sqrt(na * nb) || 1); }
function instantTeam(rgb) {                           // the team this jersey looks like right now (its colour)
  if (!rgb || !teamRGB.A || !teamRGB.B) return null;
  var d = function (c) { return Math.abs(rgb[0] - c[0]) + Math.abs(rgb[1] - c[1]) + Math.abs(rgb[2] - c[2]); };
  var a = d(teamRGB.A), b = d(teamRGB.B);
  if (Math.abs(a - b) < 45) return null;              // (not clearly either)
  return a < b ? "A" : "B";
}
function bind(s, t) {
  if (s.tid != null && s.tid !== t.id) delete boundTo[s.tid];
  if (boundTo[t.id] != null && boundTo[t.id] !== s.k) { var o = slots[boundTo[t.id]]; if (o) o.tid = null; }
  s.tid = t.id; boundTo[t.id] = s.k; s.bad = 0;
}
function unbind(s) { if (s.tid != null) delete boundTo[s.tid]; s.tid = null; }
function newSlot(team, t) {
  var s = { k: slots.length, team: team, tid: null, box: t.box.slice(), c: feetOf(t), last: frameNo, first: frameNo, frames: 0, votes: {}, num: null, chk: {},
            emb: t.emb ? t.emb.slice() : null, nEmb: 0, rgb: colorOf[t.id] ? colorOf[t.id].slice() : null, bad: 0 };
  slots.push(s); bind(s, t);
  return s;
}
function updateSlots(live, rgbNow) {
  var here = {}, gap, s;
  live.forEach(function (t) { here[t.id] = t; });
  var exists = {}; tracker.tracks.forEach(function (t) { exists[t.id] = t; });
  // 1. each place keeps its box while the tracker still has it (a frame or two unseen behind someone is fine)
  slots.forEach(function (s2) {
    if (s2.tid == null) return;
    var t = exists[s2.tid];
    if (!t || frameNo - s2.last > fps * 1.5) { unbind(s2); return; }
    if (!here[s2.tid]) return;
    if (teamNow[t.id] === "ref" || isRef(t)) { teamNow[t.id] = "ref"; unbind(s2); return; }
    if (t.off && !nearOut(t)) { unbind(s2); return; }
    // his jersey this frame, when it's clearly the other team's (and he's standing clear of everyone), three times running:
    // the tracker swapped him with someone in a crossing
    var it = t.det && t.det.clean ? instantTeam(rgbNow[t.id]) : null;
    if (it && it !== s2.team) s2.bad++; else if (it === s2.team) s2.bad = 0;
    var tmN = teamNow[t.id]; if ((tmN === "A" || tmN === "B") && tmN !== s2.team) s2.bad += 1.5 / fps;   // (and the team groups, over a couple of seconds)
    if (s2.bad >= 3) { unbind(s2); teamNow[t.id] = it; colorOf[t.id] = rgbNow[t.id].slice(); }
  });
  // 2. the boxes without a place, each to his team's best free place
  var cands = live.filter(function (t) {
    if (boundTo[t.id] != null) return false;
    var tm = teamNow[t.id]; if (tm !== "A" && tm !== "B") return false;
    if (isRef(t)) { teamNow[t.id] = "ref"; return false; }
    return (t.hits || 0) >= 2 && onCourtStrict(t);
  });
  var pairs = [];
  cands.forEach(function (t) {
    var tn = trackRead(t.id), fc = feetOf(t), h = Math.max(20, t.box[3] - t.box[1]);
    slots.forEach(function (s2) {
      if (s2.tid != null || s2.team !== teamNow[t.id]) return;
      var sn = slotNum(s2);
      if (sn && tn && sn !== tn) return;                         // another number: never
      gap = (frameNo - s2.last) / fps;
      var d, reach;
      if (fc && s2.c) { d = Math.hypot(fc[0] - s2.c[0], fc[1] - s2.c[1]); reach = 5 + 15 * gap; }
      else { d = Math.hypot((t.box[0] + t.box[2]) / 2 - (s2.box[0] + s2.box[2]) / 2, t.box[3] - s2.box[3]) / h * 6; reach = 9 + 15 * gap; }
      var same = sn && tn && sn === tn;
      if (!same && d > reach) return;
      var cost = d / Math.max(1, reach) + 0.9 * cosD(s2.emb, t.emb) + Math.min(1, gap / 20) * 0.3 - (same ? 5 : 0);
      pairs.push([cost, t, s2]);
    });
  });
  pairs.sort(function (a, b) { return a[0] - b[0]; });
  var usedT = {};
  pairs.forEach(function (p) { if (usedT[p[1].id] || p[2].tid != null) return; usedT[p[1].id] = 1; bind(p[2], p[1]); });
  // 3. someone new: a place of his own, when his team has room (five on the floor at most) and he's been seen a moment
  cands.forEach(function (t) {
    if (usedT[t.id] || boundTo[t.id] != null || (t.hits || 0) < Math.max(3, fps * 0.4)) return;
    var tm = teamNow[t.id];
    var act = slots.filter(function (s2) { return s2.team === tm && (s2.tid != null || frameNo - s2.last < fps * 4); }).length;
    if (act < 5) newSlot(tm, t);
  });
  // 4. each placed player: where he is, how he looks
  slots.forEach(function (s2) {
    if (s2.tid == null || !here[s2.tid]) return;
    var t = here[s2.tid];
    s2.box = t.box.slice(); s2.c = feetOf(t) || s2.c; s2.last = frameNo; s2.frames++;
    if (t.emb && t.det && t.det.clean) {
      if (!s2.emb) s2.emb = t.emb.slice(); else for (var i = 0; i < s2.emb.length; i++) s2.emb[i] = 0.92 * s2.emb[i] + 0.08 * t.emb[i];
      s2.nEmb++;
    }
    var c = rgbNow[t.id]; if (c) s2.rgb = s2.rgb ? [0.9 * s2.rgb[0] + 0.1 * c[0], 0.9 * s2.rgb[1] + 0.1 * c[1], 0.9 * s2.rgb[2] + 0.1 * c[2]] : c.slice();
  });
}
// a jersey read for the box in a place: the place's number, voted
function slotRead(s, reads, live) {
  if (!reads.length) return;
  var ok = isOurs(s.team) && allowNums ? allowNums : null;
  reads = reads.filter(function (r) { return !ok || ok.indexOf(r[0]) >= 0; });
  if (!reads.length) return;
  if (s.num) {                                         // his number again: all good. Another one, twice and surely: see whose
    var sure = reads.filter(function (r) { return r[1] >= 0.75; });
    if (reads.some(function (r) { return r[0] === s.num; })) { s.chk = {}; return; }
    sure.forEach(function (r) { s.chk[r[0]] = (s.chk[r[0]] || 0) + 1; });
    var n1 = Object.keys(s.chk).filter(function (k) { return s.chk[k] >= 2; })[0];
    if (!n1) return;
    s.chk = {};
    var other = slots.filter(function (o) { return o !== s && o.team === s.team && o.num === n1; })[0];
    var t = live.filter(function (x) { return x.id === s.tid; })[0];
    if (other && other.tid != null && t) {             // two teammates' boxes swapped in a crossing: swap them back
      var ot = other.tid; unbind(other); unbind(s); boundTo[t.id] = other.k; other.tid = t.id;
      var tt = live.filter(function (x) { return x.id === ot; })[0]; if (tt) { s.tid = ot; boundTo[ot] = s.k; }
    } else if (other && t) {                           // he's that player, back (in this place by mistake): to his own place
      unbind(s); bind(other, t);
    } else if (t && s.frames < fps * 20) { s.num = n1; s.votes = {}; s.votes[n1] = 3; }    // (the first read was wrong)
    else if (t) { unbind(s); var ns = newSlot(s.team, t); ns.num = n1; ns.votes[n1] = 3; }  // a substitute who came on in his place
    return;
  }
  reads.forEach(function (r) { s.votes[r[0]] = (s.votes[r[0]] || 0) + r[1]; });
  var keys = Object.keys(s.votes), tot = keys.reduce(function (a, k) { return a + s.votes[k]; }, 0);
  keys.sort(function (a, b) { return s.votes[b] - s.votes[a]; });
  var top = keys[0];
  if (!top || s.votes[top] < 2.4 || s.votes[top] < 0.65 * tot) return;
  // a number another place of his team has already: one player. Back in that place (the longer one) if it's free.
  var dup = slots.filter(function (o) { return o !== s && o.team === s.team && o.num === top; })[0];
  if (dup) {
    if (dup.tid == null && s.tid != null) {
      var tl = live.filter(function (x) { return x.id === s.tid; })[0];
      if (tl) { unbind(s); bind(dup, tl); s.mergeInto = SLOT0 + dup.k; s.votes = {}; return; }
    }
    if ((dup.votes[top] || 0) >= s.votes[top]) { delete s.votes[top]; return; }
    dup.num = null; dup.votes = {};
  }
  s.num = top;
}
function isOurs(tm) {                                  // the team whose roster we were given (by its jersey colour)
  if (!ourRGB || !teamRGB.A || !teamRGB.B) return false;
  var d = function (c) { return Math.abs(ourRGB[0] - c[0]) + Math.abs(ourRGB[1] - c[1]) + Math.abs(ourRGB[2] - c[2]); };
  return (d(teamRGB.A) <= d(teamRGB.B) ? "A" : "B") === tm;
}

// ------------------------------------------------------------------ one picture, looked at closely (the calibration frame)
// Everyone in it: his box, his team (the jerseys in two groups, and the referees' stripes) and his number -- every
// player's torso read, not just one a frame. Nothing is kept for the tracking.
async function probe(m) {
  var bm = m.bitmap, W = bm.width, H = bm.height, keepFloor = floor;
  var lb = letterbox(bm);
  var out = await det.run({ images: toTensor(lb.img) });
  var people = decode(out[det.outputNames[0]], lb, W, H, "det").people.filter(function (p) { return p.score >= 0.3; }).slice(0, 24);
  people.forEach(function (p) { p.emb = appearance(lb.img, lb, p.box); });
  floorColor(lb.img, lb, people);
  people.forEach(function (p) { p.rgb = torsoColor(lb.img, lb, p.box); });
  var withC = people.filter(function (p) { return p.emb && p.rgb; });
  withC = withC.filter(function (p) { if (refLike(p.emb, p.rgb)) { p.team = "ref"; return false; } return true; });
  var colors = {};
  if (withC.length >= 4) {
    var X = withC.map(function (p) { return featRGB(p.emb, p.rgb); }), w = withC.map(function (p) { return p.score; });
    var km = kmeans(X, w, 2), sz = [0, 0];
    km.labels.forEach(function (l) { sz[l]++; });
    var nm = sz[0] >= sz[1] ? ["A", "B"] : ["B", "A"];
    var sum = { A: [0, 0, 0, 0], B: [0, 0, 0, 0] };
    withC.forEach(function (p, i) { p.team = nm[km.labels[i]]; var r = sum[p.team]; r[0] += p.rgb[0]; r[1] += p.rgb[1]; r[2] += p.rgb[2]; r[3]++; });
    ["A", "B"].forEach(function (k) { var r = sum[k]; if (r[3]) colors[k] = vivid([r[0] / r[3], r[1] / r[3], r[2] / r[3]]); colors[k + "rgb"] = r[3] ? [r[0] / r[3], r[1] / r[3], r[2] / r[3]] : null; });
  }
  if (ocrDet) for (var i = 0; i < people.length; i++) {
    var p = people[i]; if (p.team === "ref" || (p.box[3] - p.box[1]) < 34) continue;
    try { var r = await readNumber(bm, { box: p.box }); r.sort(function (a, b) { return b[1] - a[1]; }); if (r[0]) { p.num = r[0][0]; p.conf = r[0][1]; } } catch (e) {}
  }
  bm.close(); floor = keepFloor;
  post({ type: "probe", people: people.map(function (p) { return { box: p.box.map(Math.round), team: p.team || "x", num: p.num || null, conf: p.conf || 0, rgb: p.rgb ? p.rgb.map(Math.round) : null }; }), colors: colors });
}

async function finish() {
  var tracks = tracker.all().map(function (t) {
    var v = nums[t.id];
    return { id: t.id, start: t.start, last: t.last, hits: t.hits, nEmb: t.nEmb, emb: t.emb ? t.emb.map(function (v2) { return Math.round(v2 * 1000) / 1000; }) : null,
      num: lockId[t.id] ? (function (o) { o[lockId[t.id]] = 99; return o; })({}) : v ? v.votes : null, off: t.offR != null ? Math.round(t.offR * 100) / 100 : null, rgb: colorOf[t.id] ? colorOf[t.id].map(Math.round) : null };
  });
  // the ten (and any substitutes): one track each, its team and its number known
  slots.forEach(function (s2) {
    if (s2.frames < 2) return;
    var nm = {}; if (s2.num) nm[s2.num] = 99;
    tracks.push({ id: SLOT0 + s2.k, slot: s2.k, team: s2.team, hits: s2.frames, nEmb: s2.nEmb, emb: s2.emb ? s2.emb.map(function (v2) { return Math.round(v2 * 1000) / 1000; }) : null,
                  num: s2.num ? nm : (Object.keys(s2.votes).length ? s2.votes : null), off: 0, rgb: s2.rgb ? s2.rgb.map(Math.round) : null, mergeInto: s2.mergeInto || null });
  });
  tracks.forEach(function (t) { if (t.slot == null && teamNow[t.id]) t.team0 = teamNow[t.id]; });
  var pics = {};
  for (var id in thumbs) {
    try { pics[id] = await thumbs[id].canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }); } catch (e) {}
  }
  post({ type: "done", tracks: tracks, thumbs: pics, colors: teamColor });
}

var chain = Promise.resolve();
self.onmessage = function (e) {
  var m = e.data || {};
  chain = chain.then(function () {
    if (m.type === "init") return init(m).catch(function (err) { post({ type: "error", where: "init", text: String(err && err.message || err) }); });
    if (m.type === "roi") { roi = m.poly || null; return; }
    if (m.type === "court") {
      var cc = m.H ? { H: m.H.slice(), L: m.L, W: m.W, fixed: !!m.fixed, lost: false, t: m.t || 0 } : null;
      if (cc && m.later) { courtAt = cc; court = null; } else court = cc;
      return;
    }
    if (m.type === "seed") { seed = m.people && m.people.length ? { t: m.t || 0, people: m.people } : null; return; }
    if (m.type === "roster") { allowNums = m.nums && m.nums.length ? m.nums.map(String) : null; ourRGB = m.rgb || null; return; }
    if (m.type === "probe") return probe(m).catch(function (err) { post({ type: "probe", error: String(err && err.message || err), people: [] }); try { m.bitmap.close(); } catch (e2) {} });
    if (m.type === "dbg") { self.BA_DBG = true; return; }
    if (m.type === "frame") return frame(m).catch(function (err) { post({ type: "error", where: "frame", i: m.i, text: String(err && err.message || err) }); try { m.bitmap.close(); } catch (e2) {} });
    if (m.type === "finish") return finish();
    if (m.type === "reset") { tracker = new BAFilmTrack.Tracker({ fps: m.fps || fps }); balls = new BAFilmTrack.BallTracker(m.fps || fps); prevGray = null; thumbs = {}; frameNo = 0;
      nums = {}; colorOf = {}; teamNow = {}; teamColor = {}; lastTeams = 0; lastT = null; floor = null; teamCenters = {}; lockId = {}; lockNum = {}; lockSeen = {}; slots = []; boundTo = {}; teamRGB = {}; courtAt = null; return; }
  });
};
