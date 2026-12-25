/* Bradley Analytics Film Room: the tracking worker. Everything heavy runs here, off the page, on the visitor's own
   computer or phone -- the film never leaves the device to be tracked.

   For every frame the page sends (an ImageBitmap):
     1. YOLO11 (Ultralytics, exported to ONNX, run by ONNX Runtime Web on the graphics card through WebGPU, or the
        processor through WebAssembly) finds the people and the ball
     2. each player's jersey colours are read from his torso, with a small non-face headwear/lower-body descriptor
        kept as a secondary re-identification cue
     3. the camera's own motion since the last frame is measured from the floor and the stands (sparse optical flow,
        pyramidal Lucas-Kanade, then a RANSAC affine fit), the way BoT-SORT's GMC does it
     4. the tracker (film-track.js: ByteTrack + camera motion + jersey/context appearance + re-identification) gives every player
        his identity, and the ball tracker follows the ball
   and the page gets back each player's box and identity, the ball and the camera's motion. Optional: YOLO11-pose
   for each player's joints (feet on the floor, a shooting motion). */
/* global ort, BAFilmTrack */
"use strict";
self.BA_FOLLOW_ONLY = true;
self.importScripts("film-track.js?v=5", "film-fast.js?v=1", "film-find.js?v=4", "film-ten.js?v=5", "film-lock.js?v=2");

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
  return Math.abs(p[0]) > court.L / 2 + 0.5 || Math.abs(p[1]) > court.W / 2 + 0.5;
}
var DIGIT_CLASS = [26, 93, 25, 94, 632, 631, 933, 29, 27, 1109];   // where "0".."9" are in the reader's 6625 characters
// letters a jersey digit gets read as (their places in the same list): I l | ! i -> 1, O o D Q -> 0, S s -> 5, Z z -> 2,
// B -> 8, b G -> 6, g q -> 9, T -> 7, A -> 4
var LOOKS = { 3587: 1, 2710: 1, 401: 1, 166: 1, 3538: 1, 4741: 0, 4245: 0, 1220: 0, 4731: 0, 1217: 5, 1033: 5, 4136: 2, 3316: 2, 3588: 8, 3463: 6, 5128: 6, 4548: 9, 2156: 9, 1381: 7, 1221: 4 };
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
  // (the sharper detector -- YOLO11s, seeing the picture at 1024 x 576 -- where a graphics card can run it: far-away and
  // half-hidden players found far more often)
  var baseDet = m.models.det, baseW = SW, baseH = SH;
  for (var i = 0; i < tries.length; i++) {
    try {
      if (tries[i] === "webgpu" && !(self.navigator && navigator.gpu)) continue;
      post({ type: "status", text: "Loading the player detector (" + (tries[i] === "webgpu" ? "graphics card" : "processor") + ")…" });
      // (the light one, taught on basketball, finds more of the ten than the big general one, eight times as fast; that one only when asked for)
      var sharp = m.models.detSharp && m.forceSharp;
      SW = sharp ? 1024 : baseW; SH = sharp ? 576 : baseH;
      det = await ort.InferenceSession.create(sharp ? m.models.detSharp : baseDet, { executionProviders: [tries[i]], graphOptimizationLevel: "all" });
      // (a graphics card too weak for the sharp one: the light one, or a game would take all night)
      if (sharp && !m.forceSharp) {
        var zz = function () { return det.run({ images: new ort.Tensor("float32", new Float32Array(3 * SW * SH), [1, 3, SH, SW]) }).then(function (o) { var q = o[det.outputNames[0]]; return q.getData ? q.getData() : q.data; }); };
        await zz(); await zz(); var tz = performance.now(); await zz(); await zz();
        if ((performance.now() - tz) / 2 > 140) { SW = baseW; SH = baseH; try { await det.release(); } catch (e2) {} det = await ort.InferenceSession.create(baseDet, { executionProviders: [tries[i]], graphOptimizationLevel: "all" }); }
      }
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
  if (m.film) filmPool({ ortBase: m.ortBase, models: { sharp: m.models.detSharp, wide: m.models.detWide } }, backend === "webgpu" ? 1 : Math.max(1, Math.min(4, ((navigator && navigator.hardwareConcurrency) || 4) - 1)));
  if (m.film && backend !== "webgpu" && !m.look2 && (((navigator && navigator.hardwareConcurrency) || 4) > 3 || /[?&]ball/.test(self.location.search))) startBall(m, 1);
  if (m.models.num) {
    try { numNet = await ort.InferenceSession.create(m.models.num, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }); } catch (e) { numNet = null; }
  }
  if (m.models.ball) { try { ballNet = await ort.InferenceSession.create(m.models.ball, { executionProviders: [backend], graphOptimizationLevel: "all" }); } catch (e) { ballNet = null; } }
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
  var K = self.BAFast; if (K && P.w * P.h <= 65536 && P.w === Q.w && P.h === Q.h) {
    var B = K.memory.buffer, n = Math.min(500, pts.length), q = new Float32Array(B, K.lkpts(), 4 * n); new Float32Array(B, K.grayA(), P.g.length).set(P.g); new Float32Array(B, K.grayB(), Q.g.length).set(Q.g);
    for (var z = 0; z < n; z++) { q[4 * z] = pts[z][0]; q[4 * z + 1] = pts[z][1]; } K.lk(n, P.w, P.h);
    return pts.slice(0, n).map(function (p, i) { return q[4 * i + 2] < -1e8 ? null : [q[4 * i + 2], q[4 * i + 3]]; });
  }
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
  if (pose && !m.lite && (frameNo % (m.poseEvery || 1) === 0)) {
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
  // (and how he looks beyond his jersey -- head and legs -- for the tracker's matching: teammates wear the same shirt)
  found.people.forEach(function (p) {
    var hd = region(lb.img, lb, p.box, 0.3, 0.7, 0.0, 0.13), lg = region(lb.img, lb, p.box, 0.2, 0.8, 0.66, 0.92);
    if (!hd || !lg) return;
    var v = [hd.lab[0] / 100, hd.lab[1] / 60, hd.lab[2] / 60, lg.lab[0] / 100, lg.lab[1] / 60, lg.lab[2] / 60, hd.sd / 80, lg.sd / 80], n = 0;
    v.forEach(function (x) { n += x * x; }); n = Math.sqrt(n) || 1; p.context = v.map(function (x) { return x / n; });
  });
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
  var b = balls.update(found.ball, motion, dtF);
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
  updateSlots(live, rgbNow, lb.img, lb);                        // the ten: each box in its player's place
  // User-confirmed tip-off assignments are stronger than OCR. Match the clicked starting-player box
  // to the first tracked detection by IoU, then pin its team and roster jersey number to that slot.
  // the people the coach marked "not a player" on the calibration frame: their boxes, followed all game
  if (notSeeds.length && m.t != null) {
    notSeeds = notSeeds.filter(function (a) {
      if (m.t < a.t - 0.75 / fps) return true;
      var best = null, biou = 0.2;
      live.forEach(function (t) { var v = BAFilmTrack.iou(t.box, a.box); if (v > biou) { biou = v; best = t; } });
      if (best) { notPlayer[best.id] = true; if (boundTo[best.id] != null) unbind(slots[boundTo[best.id]]); teamNow[best.id] = "ref"; return false; }
      return m.t < a.t + 3;
    });
  }
  if (manualSeeds && m.t != null && m.t >= manualSeeds.t - 0.75 / fps) {
    manualSeeds.people = manualSeeds.people.filter(function (a) {
      if (a.applied) return false;
      // (his box on the clicked frame is found once; from then on the tracker follows it until his place exists)
      var best = a.tid != null ? live.filter(function (t) { return t.id === a.tid; })[0] : null;
      if (a.tid == null) {
        var biou = 0.18;
        live.forEach(function (t) { var v = BAFilmTrack.iou(t.box, a.box); if (v > biou) { biou = v; best = t; } });
        if (best) a.tid = best.id;
      }
      if (!best) return m.t < manualSeeds.t + 6;
      var sk = boundTo[best.id], slot = sk != null ? slots[sk] : null;
      if (!slot) {                                     // (no place yet: one of his own now, on the team the tracker gives him)
        var tmA = teamNow[best.id];
        if ((tmA === "A" || tmA === "B") && (best.hits || 0) >= 2) slot = newSlot(tmA, best);
        else return m.t < manualSeeds.t + 6;
      }
      // (the roster is ours: this place's team -- the tracker's own name for it -- is our team from now on)
      ourSlotTeam = slot.team;
      if (a.number) {
        // A manually confirmed jersey number is unique within its team; never silently duplicate it.
        slots.forEach(function (other) { if (other !== slot && other.team === slot.team && String(other.num || "") === String(a.number)) { other.num = null; other.manual = false; } });
        slot.num = String(a.number); slot.manual = true; slot.rosterId = a.rosterId || null; slot.playerName = a.name || "";
        lockId[best.id] = String(a.number); lockNum[slot.team + ":" + a.number] = best.id;
      }
      a.applied = true; return false;
    });
    if (!manualSeeds.people.length) manualSeeds = null;
  }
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
  await maybeRead(bm, live, H, m.lite);   // (behind real time: our reader still every frame, the text reader every 4th)
  var show = {}, N = {};
  live.forEach(function (t) {
    var k = boundTo[t.id]; if (k == null || !onCourtStrict(t)) return;
    var s2 = slots[k], nn = s2.num || slotGuess(s2); show[SLOT0 + k] = s2.team; if (nn) N[SLOT0 + k] = nn;
  });
  for (var i = 0; i < live.length; i++) { var oid = slotOut(live[i]); if ((!m.lite && frameNo % 3 === 0) || !thumbs[oid]) await keepThumb(bm, live[i], oid); }
  bm.close();
  var P = live.map(function (t) {
    var r = [slotOut(t), Math.round(t.box[0]), Math.round(t.box[1]), Math.round(t.box[2]), Math.round(t.box[3]), Math.round(t.score * 100)];
    if (t.kps) r.push(t.kps.map(function (v, k) { return k % 3 === 2 ? Math.round(v * 100) : Math.round(v); }));
    return r;
  });
  // (every tracked player's team, placed in the ten or not yet: the shared engine draws them all -- assets/film/ba-track.js)
  var T = {};
  live.forEach(function (t) {
    if (isRef(t) || t.off || !onCourtStrict(t)) return;
    var tm = teamNow[t.id], o = slotOut(t);
    T[o] = tm === "A" || tm === "B" ? tm : "?";                     // ("?": a player, his team not known yet)
    if (!N[o] && lockId[t.id]) N[o] = lockId[t.id];                   // (his number, read already)
  });
  post({ type: "result", i: m.i, t: m.t, fw: m.fw || W, fh: m.fh || H, sent0: m.sent0, T: T, P: P, show: show, N: N, colors: teamColor, dbg: self.BA_DBG ? { net: netStat, tl: teamLab, sp: teamSpread, t: live.map(function (t) { var f = teamFit(t.id); return [t.id, teamNow[t.id] || "-", f ? [f.team, Math.round(f.d), Math.round(f.other)] : null, playerOf(t), boundTo[t.id] != null ? boundTo[t.id] : "", Math.round(t.box[3] - t.box[1]), isRef(t) ? "REF" : "", lookOf[t.id] && lookOf[t.id].torso ? lookOf[t.id].torso.lab.map(Math.round).concat(Math.round(lookOf[t.id].torso.sd)) : null]; }) } : null, B: b ? [Math.round(b.x), Math.round(b.y), Math.round(b.r), b.seen ? 1 : 0, Math.round(b.score * 100)] : null,
    M: motion ? motion.map(function (v, k) { return k === 2 || k === 5 ? Math.round(v * 100) / 100 : Math.round(v * 1e5) / 1e5; }) : null, cut: cut,
    ms: Math.round(performance.now() - t0), det: Math.round(tDet), n: found.people.length });
}
// ------------------------------------------------------------------ a video nobody calibrated (the YouTube highlights, the home page)
// The court is found by itself (film-find.js), then the ten on it are followed in feet (film-ten.js). One frame here:
//   the people and the ball (YOLO11) -> the camera's motion -> the court, held to its painted lines -> the ten and the
//   referees on it -> the numbers. No court in the picture (a close-up, a replay from the floor, a commercial): nobody.
var auto = null;                                       // { find, ten, last } while on
// The Film Room tracks every picture of a film, as fast as the computer can: the pictures sent ahead are looked at by more
// than one detector at once (film-det.js), each answer waited for and used in its turn.
var FILM = { pool: [], wait: [] };
function filmPool(m, n) { for (var i = 0; i < n; i++) startDet(Object.assign({}, m, { film: true }), backend === "webgpu" ? "webgpu" : "wasm").then(function (o) { if (!o) return; if (o.SW !== SW || o.SH !== SH) { o.w.terminate(); return; } o.w.onmessage = function (e) { var r = e.data || {}, j = o.busy; o.busy = null; if (r.ms) o.ms = Math.round(0.8 * o.ms + 0.2 * r.ms); if (j) j(r); feedFilm(); }; FILM.pool.push(o); feedFilm(); }); }
function feedFilm() { while (FILM.wait.length) { var o = FILM.pool.filter(function (q) { return !q.busy; })[0]; if (!o) return; var j = FILM.wait.shift(); o.busy = j.done; o.w.postMessage({ type: "run", id: 0, x: j.x }, [j.x.buffer]); } }
// a computer that needs long to find the players looks at every other picture; the one between is filled in from both sides of it
// (between(), below). FILM.half: decided from how long its detectors really take
function lookAhead(m) {
  FILM.last = m.i; var each = FILM.pool.length ? FILM.pool.reduce(function (a, q) { return a + q.ms; }, 0) / FILM.pool.length / FILM.pool.length : 0;
  if (each > 60) FILM.half = true; if (FILM.half && FILM.pool.length && !FILM.was && m.i > 8 && !m.pads) { FILM.was = true; m.lb = letterbox(m.bitmap); m.skip = true; return; }
  FILM.was = false; findIn(m); if (BL.hands.length && auto && auto.find && auto.find.v) m.ballP = askBall(m.bitmap, 0, m.i % 3 === 0);
}
function findIn(m) {
  var bm = m.bitmap, lb = m.lb || letterbox(bm), W = bm.width, H = bm.height; m.lb = lb;
  m.found = new Promise(function (res) { FILM.wait.push({ x: toFloats(lb.img), done: function (r) {
    if (!r.people) return res(null);
    var un = function (q) { return { box: [Math.max(0, (q[0] - lb.ox) / lb.k), Math.max(0, (q[1] - lb.oy) / lb.k), Math.min(W, (q[2] - lb.ox) / lb.k), Math.min(H, (q[3] - lb.oy) / lb.k)], score: q[4] }; }, ok = function (p) { return p.box[2] - p.box[0] > 2 && p.box[3] - p.box[1] > 2; };
    res({ people: r.people.map(un).filter(ok), ball: r.balls.map(un).filter(ok) });
  } }); feedFilm(); });
}
function autoStart(m) {
  self._seed = m.seed || null; self._still = !!m.fixed; var lens = (m.seed && m.seed.lens) || 0;
  auto = { find: new BAFilmFind.Finder(m.dims), ten: new BAFilmTen.Ten({ fps: m.fps || fps, court: m.dims || { L: 94, W: 50 } }), lost: 99, shot: 0, turn: 0 };
  auto.lens = lens; auto.ten.rosters = m.rosters || null; auto.pins = (m.pins || []).slice(); auto.nots = (m.nots || []).slice(); auto.thumbs = !!m.thumbs;
}
var findCv = null, findCx = null;
function findLines(bm, people, topOf) {
  var w = BAFilmFind.W, h = Math.round(bm.height * w / bm.width), k = w / bm.width;
  if (!findCv || findCv.height !== h) { findCv = new OffscreenCanvas(w, h); findCx = findCv.getContext("2d", { willReadFrequently: true }); findCx.imageSmoothingQuality = "high"; }
  var top = topOf ? topOf.top(h) : 0;
  findCx.drawImage(bm, 0, 0, w, h);
  var px = findCx.getImageData(0, 0, w, h).data, who = people.filter(function (p) { return p.score > 0.3; }).map(function (p) { return p.box.map(function (v) { return v * k; }); });
  // (a wide lens: the picture unbent first, so the floor's lines are straight again)
  var l = auto && auto.lens; if (l) {
    if (!auto.unb || auto.unb.h !== h) { var m = new Int32Array(w * h); for (var y = 0, i = 0; y < h; y++) for (var x = 0; x < w; x++, i++) { var q = BAFilmFind.bend(l, w / 2, h / 2, w / 2, x, y), a = Math.round(q[0]), b = Math.round(q[1]); m[i] = a >= 0 && b >= 0 && a < w && b < h ? b * w + a : -1; } auto.unb = { h: h, m: m }; }
    var M = auto.unb.m, o = new Uint8ClampedArray(px.length); for (var z = 0, j = 0; z < M.length; z++, j += 4) { var s = M[z] * 4; if (s >= 0) { o[j] = px[s]; o[j + 1] = px[s + 1]; o[j + 2] = px[s + 2]; } o[j + 3] = 255; }
    px = o; who = who.map(function (r) { var c = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(function (p) { return BAFilmFind.unbend(l, w / 2, h / 2, w / 2, p[0], p[1]); }), X = c.map(function (p) { return p[0]; }), Y = c.map(function (p) { return p[1]; }); return [Math.min.apply(null, X), Math.min.apply(null, Y), Math.max.apply(null, X), Math.max.apply(null, Y)]; });
  }
  return BAFilmFind.lines(px, h, who, top);
}
// the cloth's own colour in a part of someone's box: the colour most of it is -- skin (a bare arm across the chest) and
// the floor showing past him hardly count, so a man turned sideways still reads as his jersey
var CL = new Float32Array(9 * 9 * 9 * 4);
function cloth(img, lb, b, y0, y1) {
  var bw = b[2] - b[0], bh = b[3] - b[1], d = img.data, F = floor, n = 0;
  var X1 = Math.max(0, Math.round((b[0] + bw * 0.24) * lb.k + lb.ox)), X2 = Math.min(SW, Math.round((b[2] - bw * 0.24) * lb.k + lb.ox));
  var Y1 = Math.max(0, Math.round((b[1] + bh * y0) * lb.k + lb.oy)), Y2 = Math.min(SH, Math.round((b[1] + bh * y1) * lb.k + lb.oy));
  if (X2 - X1 < 3 || Y2 - Y1 < 3) return null;
  CL.fill(0);
  // what's behind him, just past his box on both sides (the same colour both sides: the painted floor)
  var side = function (xa, xb) { var c = [0, 0, 0], k = 0; for (var yy = Y1; yy < Y2; yy += 2) for (var xx = Math.max(0, xa); xx < Math.min(SW, xb); xx++) { var oo = (yy * SW + xx) * 4; c[0] += d[oo]; c[1] += d[oo + 1]; c[2] += d[oo + 2]; k++; } return k ? c.map(function (v) { return v / k; }) : null; };
  var L0 = Math.round(b[0] * lb.k + lb.ox), R0 = Math.round(b[2] * lb.k + lb.ox), ba = side(L0 - 5, L0 - 1), bb = side(R0 + 1, R0 + 5), bg = null;
  if (ba && bb && Math.abs(ba[0] - bb[0]) + Math.abs(ba[1] - bb[1]) + Math.abs(ba[2] - bb[2]) < 70) bg = [(ba[0] + bb[0]) / 2, (ba[1] + bb[1]) / 2, (ba[2] + bb[2]) / 2];
  for (var y = Y1; y < Y2; y++) for (var x = X1; x < X2; x++) {
    var o = (y * SW + x) * 4, r = d[o], g = d[o + 1], bl = d[o + 2], u = 1 - Math.abs((x + 0.5 - X1) / (X2 - X1) * 2 - 1), w = 0.12 + 0.88 * u * Math.sqrt(u);
    if (bg && Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(bl - bg[2]) < 60) w *= 0.45;      // (the paint he's standing in front of)
    if (F && Math.abs(r - F[0]) + Math.abs(g - F[1]) + Math.abs(bl - F[2]) < 55) w *= 0.12;
    else if (r > g && g >= bl && r - bl > 0.2 * r && r - bl < 0.66 * r && (r - g) > 0.08 * r && (r - g) < 0.42 * r) w *= 0.2;      // skin
    var q = ((r >> 5) * 81 + (g >> 5) * 9 + (bl >> 5)) * 4; CL[q] += w; CL[q + 1] += r * w; CL[q + 2] += g * w; CL[q + 3] += bl * w; n += w;
  }
  if (n < 5) return null;
  // the fullest corner of the colour cube, with the ones round it
  var best = -1, bi = 0, i, j, k;
  for (i = 0; i < 8; i++) for (j = 0; j < 8; j++) for (k = 0; k < 8; k++) { q = (i * 81 + j * 9 + k) * 4; var s = CL[q] + CL[q + 4] + CL[q + 36] + CL[q + 40] + CL[q + 324] + CL[q + 328] + CL[q + 360] + CL[q + 364]; if (s > best) { best = s; bi = q; } }
  var c = [0, 0, 0], ww = 0; [0, 4, 36, 40, 324, 328, 360, 364].forEach(function (z) { ww += CL[bi + z]; c[0] += CL[bi + z + 1]; c[1] += CL[bi + z + 2]; c[2] += CL[bi + z + 3]; });
  return ww ? { lab: lab([c[0] / ww, c[1] / ww, c[2] / ww]), sd: 0, share: ww / n } : null;
}
// how different this picture is from the last, the camera's motion taken out (a cut: very)
function changed(a, b, M, scale) {
  if (!a || !b || a.h !== b.h) return 0;
  var s = 0, n = 0, F = M ? [M[0], M[1], M[2] * scale, M[3], M[4], M[5] * scale] : [1, 0, 0, 0, 1, 0];
  for (var y = 6; y < a.h - 6; y += 5) for (var x = 6; x < a.w - 6; x += 5) { var u = F[0] * x + F[1] * y + F[2], v = F[3] * x + F[4] * y + F[5]; if (u < 1 || v < 1 || u > b.w - 2 || v > b.h - 2) continue; s += Math.abs(a.g[y * a.w + x] - px(b, u, v)); n++; }
  return n > 40 ? s / n : 99;
}
// how much a spot looks like the ball: its colour (leather, whatever the light), and not a mark on the floor -- something
// "seen" at the very same court spot again and again is paint
function ballLook(lb, q, Hp, A) {
  var x = (q.box[0] + q.box[2]) / 2, y = (q.box[1] + q.box[3]) / 2, r = Math.max(1, (q.box[2] - q.box[0]) * 0.28 * lb.k), d = lb.img.data, c = [0, 0, 0], n = 0;
  var X = Math.round(x * lb.k + lb.ox), Y = Math.round(y * lb.k + lb.oy); r = Math.max(1, Math.round(r));
  for (var yy = Y - r; yy <= Y + r; yy++) for (var xx = X - r; xx <= X + r; xx++) { if (xx < 0 || yy < 0 || xx >= SW || yy >= SH) continue; var o = (yy * SW + xx) * 4; c[0] += d[o]; c[1] += d[o + 1]; c[2] += d[o + 2]; n++; }
  if (!n) return 0; var L = lab(c.map(function (v) { return v / n; })), warm = L[1] + 0.8 * L[2];
  var s = q.score * (warm > 24 ? 1.35 : warm > 14 ? 1 : warm > 6 ? 0.55 : 0.22);
  var fl = BAFilmFind.toFloor(Hp, x, y), key = Math.round(fl[0] / 1.5) + "," + Math.round(fl[1] / 1.5), M = A.marks || (A.marks = {});
  M[key] = (M[key] || 0) + 1; if (M[key] > 6) s *= 0.15;
  return s;
}
// our own ball finder (models/ball-2.onnx): a heat map of where a basketball is, over the whole picture at 1280 wide.
// Gives [x, y, how sure] for its best few spots, in the picture's own pixels.
var ballNet = null, ballCv = null, ballCx = null;
// ... and beside the tracking, on the processor (film-ball.js): BL.hands, one or two of them, each asked only when it's free
var BL = { hands: [], id: 0, wait: [] };
function startBall(m, n) {
  if (!m.models.ball) return;
  for (var i = 0; i < n; i++) (function () {
    var w = new Worker("film-ball.js?v=1"), o = { w: w, busy: null };
    w.onerror = function () { o.dead = true; if (o.busy) { var f = o.busy; o.busy = null; f([]); } };
    w.onmessage = function (e) { var r = e.data || {}; if (r.type === "ready") { o.ms = r.ms; BL.hands.push(o); } else if (r.type === "failed") w.terminate(); else if (r.type === "found") { var f = o.busy; o.busy = null; if (r.ms) o.ms = r.ms; if (f) f(r.hits); var nx = BL.wait.shift(); if (nx) nx(); } };
    w.postMessage({ type: "init", ortBase: m.ortBase, model: m.models.ball });
  })();
}
// -> a promise of [[x, y, score]], or null when nobody is free (`queue`: wait for one, a few at most)
function askBall(bm, top, queue) {
  if (queue && BL.hands.length && !BL.hands.some(function (q) { return !q.busy && !q.dead; })) return BL.wait.length > 3 ? null : createImageBitmap(bm).then(function (c) { return new Promise(function (res) { BL.wait.push(function () { var p = askBall(c, top); if (!p) return res([]); p.then(function (h) { c.close(); res(h); }); }); }); });
  var o = BL.hands.filter(function (q) { return !q.busy && !q.dead; })[0]; if (!o) return null;
  return new Promise(function (res) { o.busy = res; createImageBitmap(bm).then(function (c) { o.w.postMessage({ type: "run", id: ++BL.id, bm: c, top: top || 0 }, [c]); }, function () { o.busy = null; res([]); }); });
}
// what the finder's spots are worth here: about a ball's size at that depth, the colour of one, over the court, not painted on it
function ballBoxes(hits, lb, Hp, A, ppf, far) {
  var br = 0.45 * ppf, L = hits.filter(function (q) { return !far || q[1] > far[1]; }).map(function (q) { return { box: [q[0] - br, q[1] - br, q[0] + br, q[1] + br], raw: q[2], score: q[2] }; });
  L.forEach(function (q) { q.look = Math.min(1.25, ballLook(lb, q, Hp, A) / q.raw); q.score = Math.min(1, q.raw * q.look); }); return L.filter(function (q) { return q.score > 0.12; });
}
async function ballHits(bm, W, H) {
  var w = 1280, h = Math.min(960, Math.round(1280 * H / W / 32) * 32), k = W / w, kh = H / h;
  if (!ballCv || ballCv.height !== h) { ballCv = new OffscreenCanvas(w, h); ballCx = ballCv.getContext("2d", { willReadFrequently: true }); }
  ballCx.drawImage(bm, 0, 0, w, h);
  var d = ballCx.getImageData(0, 0, w, h).data, n = w * h, x = new Float32Array(3 * n);
  for (var i = 0, j = 0; i < n; i++, j += 4) { x[i] = d[j] / 255; x[n + i] = d[j + 1] / 255; x[2 * n + i] = d[j + 2] / 255; }
  var o = (await ballNet.run({ x: new ort.Tensor("float32", x, [1, 3, h, w]) }))[ballNet.outputNames[0]], s = o.data, gw = o.dims[3], gh = o.dims[2], out = [];
  for (var y = 1; y < gh - 1; y++) for (var u = 1; u < gw - 1; u++) {
    var q = y * gw + u, v = s[q]; if (v < 0.3) continue;
    if (v < s[q - 1] || v < s[q + 1] || v < s[q - gw] || v < s[q + gw] || v < s[q - gw - 1] || v < s[q + gw + 1] || v < s[q - gw + 1] || v < s[q + gw - 1]) continue;
    out.push([(u * 4 + 2) * k, (y * 4 + 2) * kh, v]);
  }
  out.sort(function (a, b) { return b[2] - a[2]; });
  return out.filter(function (a, i) { for (var z = 0; z < i; z++) if (Math.hypot(a[0] - out[z][0], a[1] - out[z][1]) < 14 * k) return false; return true; }).slice(0, 4);
}
// the ball not found: a second look at the part of the picture it should be in, twice as close
async function ballCloser(bm, A, at, W, H) {
  var c = balls.p && balls.miss < 4 ? balls.p : null;
  if (!c) { var X = 0, Y = 0, n = 0; A.ten.men.forEach(function (q) { if (q.last === A.ten.frame && q.shown) { X += (q.box[0] + q.box[2]) / 2; Y += q.box[1]; n++; } }); if (!n) return []; c = [X / n, Y / n]; }
  var w = W / 2, h = H / 2, x0 = Math.max(0, Math.min(W - w, c[0] - w / 2)), y0 = Math.max(0, Math.min(H - h, c[1] - h * 0.55)), kk = Math.min(SW / w, SH / h);
  cx.fillStyle = "rgb(114,114,114)"; cx.fillRect(0, 0, SW, SH); cx.drawImage(bm, x0, y0, w, h, 0, 0, w * kk, h * kk);
  var out = await det.run({ images: toTensor(cx.getImageData(0, 0, SW, SH)) }), f = decode(out[det.outputNames[0]], { k: kk, ox: 0, oy: 0 }, w, h, "det");
  return f.ball.map(function (q) { return { box: [q.box[0] + x0, q.box[1] + y0, q.box[2] + x0, q.box[3] + y0], score: q.score }; });
}
function onlyTeams(T) { var o = {}; for (var k in T) if (T[k] !== "ref") o[k] = T[k]; return o; }
// ------------------------------------------------------------------ live: keeping up with a playing video, on any computer
// Finding the players is slow; following the camera isn't. So here every picture gets its camera and its court (a few
// thousandths of a second), and the players are found beside it, by detectors in workers of their own (film-det.js: one on
// the graphics card, or a few on the processor, taking turns). Each answer belongs to the moment its picture was taken:
// it's placed on the court there, then every man is carried to the present by his own speed and drawn through the
// present's court -- so a ring stays on its spot of floor while the camera turns, however slow the detector is.
var LV = null, dets = [];
function startDet(m, use) {
  return new Promise(function (res) {
    var w = new Worker("film-det.js?v=5"), o = { w: w, busy: null };
    var to = setTimeout(function () { w.terminate(); res(null); }, 60000);
    w.onerror = function () { clearTimeout(to); res(null); };
    w.onmessage = function (e) {
      var r = e.data || {};
      if (r.type === "ready") { clearTimeout(to); o.backend = r.backend; o.model = r.model; o.ms = r.ms; o.SW = r.SW; o.SH = r.SH; o.threads = r.threads || 1; res(o); }
      else if (r.type === "failed") { clearTimeout(to); w.terminate(); res(null); }
      else if (r.type === "found") { var sn = o.busy; o.busy = null; if (sn && r.people) o.ms = Math.round(0.8 * o.ms + 0.2 * r.ms); chain = chain.then(function () { return liveFound(sn, r).catch(function (er) { try { sn.bm.close(); } catch (e2) {} post({ type: "note", text: String(er && er.message || er) }); }); }); }
    };
    w.postMessage({ type: "init", ortBase: m.ortBase, models: m.models, w: m.w, h: m.h, use: use, film: m.film ? (SW === 1024 ? "sharp" : "light") : null });
  });
}
async function initLive(m) {
  fps = m.fps || 10;
  post({ type: "status", text: "Loading the player detector…" });
  var gpu = null, cpu = null, cores = (self.navigator && navigator.hardwareConcurrency) || 4, can = self.navigator && navigator.gpu && m.backend !== "wasm";
  // (the video and the page are drawn by the graphics card, so the processor is asked first: quick enough, and the card is never
  // touched. Only where it's slow is the card tried, and kept only if it finds the players in a blink, or the video would stutter)
  cpu = await startDet(m, "wasm");
  if (can && (!cpu || cpu.ms > 330)) { gpu = await startDet(m, "webgpu"); if (gpu && cpu && gpu.ms > 14) { gpu.w.terminate(); gpu = null; } else if (gpu && cpu) { cpu.w.terminate(); cpu = null; } }
  if (!gpu && !cpu) throw new Error("The player detector couldn't start in this browser.");
  dets = [gpu || cpu]; SW = dets[0].SW; SH = dets[0].SH; backend = dets[0].backend;
  cv = new OffscreenCanvas(SW, SH); cx = cv.getContext("2d", { willReadFrequently: true });
  tracker = new BAFilmTrack.Tracker({ fps: fps }); balls = new BAFilmTrack.BallTracker(fps);
  post({ type: "ready", backend: backend, model: dets[0].model, ms: dets[0].ms, threads: dets[0].threads, live: true });
  if (cores > 3 || /[?&]ball/.test(self.location.search)) startBall(m, 1);
  if (backend === "wasm" && dets[0].threads < 2) for (var i = 1, n = Math.max(1, Math.min(3, Math.floor(cores / 2) - 1)); i < n; i++) startDet(m, "wasm").then(function (o) { if (o) dets.push(o); });
  // (the jersey-number reader: small, on this worker, loaded behind)
  chain = chain.then(async function () {
    try { self.importScripts(m.ortBase + "ort.webgpu.min.js"); ort.env.wasm.wasmPaths = m.ortBase; ort.env.logLevel = "error"; ort.env.wasm.numThreads = 1; if (m.models.num) numNet = await ort.InferenceSession.create(m.models.num, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }); } catch (e) { numNet = null; }
  });
}
var NOCOURT = /[?&]nocourt/.test(self.location.search);          // (for tests: as if the court were never found)
var PATHS = [];                     // where film-lock.js saw everyone's feet, picture by picture (0..1): { t, pos: { id: [x, y] } }
function liveReset() { LV = { epoch: 0, people: [], snaps: [], detT: null, seq: 0, every: 0.2, n: 0, lookT: 0, fit: 0 }; }
function through(M, b) { return [M[0] * b[0] + M[1] * b[1] + M[2], M[3] * b[0] + M[4] * b[1] + M[5], M[0] * b[2] + M[1] * b[3] + M[2], M[3] * b[2] + M[4] * b[3] + M[5]]; }
function after(A, B) { return [A[0] * B[0] + A[1] * B[3], A[0] * B[1] + A[1] * B[4], A[0] * B[2] + A[1] * B[5] + A[2], A[3] * B[0] + A[4] * B[3], A[3] * B[1] + A[4] * B[4], A[3] * B[2] + A[4] * B[5] + A[5]]; }   // B first, then A
// a big change in the picture: a cut, or the same shot panned hard? When the court is still there, further along, it's the
// same shot: nobody's identity is lost, and how the picture moved comes from the two views of the court
function sameShot(A, bm, people, dt, k) {
  var f = A.find, v0 = f.v || A.vGood; if (!v0 || !(dt < 0.9)) return null;
  var L = findLines(bm, people, null), g = f.chase(L, dt, v0); if (!g) return null;
  var h = Math.round(bm.height * k), H0 = BAFilmFind.homog(v0, BAFilmFind.W, h), H1 = BAFilmFind.homog(g.v, BAFilmFind.W, h), I0 = BAFilmFind.inv(H0); if (!I0) return null;
  var to = function (x, y) { var w = I0[6] * x + I0[7] * y + I0[8], X = (I0[0] * x + I0[1] * y + I0[2]) / w, Y = (I0[3] * x + I0[4] * y + I0[5]) / w, z = H1[6] * X + H1[7] * Y + H1[8]; return [(H1[0] * X + H1[1] * Y + H1[2]) / z, (H1[3] * X + H1[4] * Y + H1[5]) / z]; };
  var cx0 = BAFilmFind.W / 2, cy0 = h * 0.6, p = to(cx0, cy0), px = to(cx0 + 40, cy0), py = to(cx0, cy0 + 40), a = (px[0] - p[0]) / 40, b = (py[0] - p[0]) / 40, d = (px[1] - p[1]) / 40, e = (py[1] - p[1]) / 40;
  f.v = g.v; f.s = g.s; f.bad = 0; f.tries = 0; A.lost = 0;
  return [a, b, (p[0] - a * cx0 - b * cy0) / k, d, e, (p[1] - d * cx0 - e * cy0) / k];
}
function swing(A, dt) { var f = A.find, v = f.v; if (!v) return; if (A.vGood && dt > 0 && dt < 0.9) f.vel = [(v[0] - A.vGood[0]) / dt, (v[1] - A.vGood[1]) / dt, Math.log(v[2] / A.vGood[2]) / dt]; else f.vel = null; A.vGood = v.slice(); }
// the picture, copied once from the graphics card into plain memory: everything after reads it there (each separate read of a
// picture on the card makes the card wait, and the video with it)
var softPool = [];
function soft(bm) {
  var W = bm.width, H = bm.height, c = null; for (var i = 0; i < softPool.length; i++) if (softPool[i].width === W && softPool[i].height === H) { c = softPool.splice(i, 1)[0]; break; }
  if (!c) { softPool = []; c = new OffscreenCanvas(W, H); c.g2 = c.getContext("2d", { willReadFrequently: true, alpha: false }); c.close = function () { if (!c.free) { c.free = true; if (softPool.length < 6) softPool.push(c); } }; }
  c.free = false; c.g2.drawImage(bm, 0, 0); bm.close(); return c;
}
var EASE = 0;                       // how much to hold back (0..3): the page says when the video's frames come late
function floorOf(I, k) { return [I[0] * k, I[1] * k, I[2], I[3] * k, I[4] * k, I[5], I[6] * k, I[7] * k, I[8]]; }
function shiftV(v, M, k, H) { return M ? BAFilmFind.Finder.prototype.shift.call({ v: v }, [M[0], M[1], M[2] * k, M[3], M[4], M[5] * k], { w: BAFilmFind.W, h: Math.round(H * k) }) : v; }
function looseOf(v, k, H) { return { G: BAFilmFind.homog(v, BAFilmFind.W, Math.round(H * k)) }; }
// the same men on a floor measured another way: G the old floor -> picture (640 wide), Hp the new picture -> floor
function moveTo(ten, G, Hp, k) {
  var put = function (X, Y) { var w = G[6] * X + G[7] * Y + G[8]; return BAFilmFind.toFloor(Hp, (G[0] * X + G[1] * Y + G[2]) / w / k, (G[3] * X + G[4] * Y + G[5]) / w / k); };
  ten.men.forEach(function (q) { var a = put(q.p[0], q.p[1]), b = put(q.p[0] + q.v[0] * 0.1, q.p[1] + q.v[1] * 0.1); if (!isFinite(a[0] + b[0] + a[1] + b[1])) return; q.p = a; q.v = [Math.max(-22, Math.min(22, (b[0] - a[0]) * 10)), Math.max(-22, Math.min(22, (b[1] - a[1]) * 10))]; q.P[0][0] += 1; q.P[1][0] += 2; });
}
// a floor from the people on it: the usual game camera (up in the stands at midcourt), zoomed so that they come out as tall as
// players are, wherever they stand. Not a close-up, not a crowd shot: at least four of a size with where they are
function fitLoose(people, W, H, k, near) {
  var P = offRow(people || [], W).filter(function (p) { var h = p.box[3] - p.box[1], w = p.box[2] - p.box[0]; return p.score > 0.35 && h > 0.07 * H && h < 0.5 * H && w < 0.8 * h && p.box[3] < H - 3; }); if (P.length < 4) return near && P.length > 1 ? near : null;
  var h = Math.round(H * k), best = null, all = P.map(function (p) { return p.box[3] - p.box[1]; }).sort(function (a, b) { return a - b; }); if (all[all.length >> 1] > 0.42 * H) return null;
  var spans = near ? [0.94, 0.97, 1, 1.03, 1.06].map(function (q) { return near[2] * q; }) : [28, 32, 36, 40, 44, 49, 54, 60, 66, 73, 80];
  [[92, 34], [80, 26], [112, 46]].forEach(function (c) { if (near && Math.abs(near[3] - c[0]) > 1) return; spans.forEach(function (sp) { (near ? [near[1]] : [-12, -6, 0, 6]).forEach(function (gy) {
    var v = [near ? near[0] : 0, gy, sp, c[0], c[1], 0, 0], I = BAFilmFind.inv(BAFilmFind.homog(v, BAFilmFind.W, h)); if (!I) return; var F = floorOf(I, k), e = 0, n = 0, Y = 0;
    P.forEach(function (p) { var x = (p.box[0] + p.box[2]) / 2, y = p.box[3], a = BAFilmFind.toFloor(F, x - 6, y), b = BAFilmFind.toFloor(F, x + 6, y), t = (p.box[3] - p.box[1]) * Math.hypot(a[0] - b[0], a[1] - b[1]) / 12, d = Math.min(1, Math.abs(t - 6.2) / 2.2); e += d; if (d < 0.75) { n++; Y += BAFilmFind.toFloor(F, x, y)[1]; } });
    if (n < 4) return; e = e / P.length + 0.012 * Math.abs(Y / n) + (near ? 0.05 * Math.abs(sp / near[2] - 1) : 0); if (!best || e < best.e) best = { e: e, v: v, n: n };
  }); }); });
  if (!best || (!near && best.e > 0.62)) return near || null;
  if (near) { var q = near.slice(); q[2] = 0.7 * near[2] + 0.3 * best.v[2]; return q; }
  return best.v;
}
// (no sidelines to go by: the crowd isn't standing on the floor. What's just under each man's feet is the floor's own colour
// for most of them; whoever stands on something else, or on something busy, isn't on it)
// the front row and the bench stand or sit shoulder to shoulder along the sideline: six pairs of feet or more on one straight
// line across the picture. They, and everyone behind them, aren't playing
function offRow(people, W) {
  var P = people.filter(function (p) { return p.score > 0.3; }), best = null, tol = 0.008 * W; if (P.length < 9) return people;
  for (var i = 0; i < P.length; i++) for (var j = i + 1; j < P.length; j++) {
    var a = P[i].box, b = P[j].box, x1 = (a[0] + a[2]) / 2, x2 = (b[0] + b[2]) / 2; if (Math.abs(x2 - x1) < 0.12 * W) continue; var m = (b[3] - a[3]) / (x2 - x1), c = a[3] - m * x1; if (Math.abs(m) > 0.4) continue;
    var on = 0, below = 0; P.forEach(function (p) { var x = (p.box[0] + p.box[2]) / 2, d = p.box[3] - m * x - c; if (Math.abs(d) < tol) on++; else if (d > 0) below++; });
    if (on >= 6 && below >= 3 && (!best || on + 0.3 * below > best.v)) best = { v: on + 0.3 * below, m: m, c: c };
  }
  if (!best) return people;
  return people.filter(function (p) { return p.box[3] - best.m * (p.box[0] + p.box[2]) / 2 - best.c > 1.4 * tol; });
}
function onWood(lb, people, Hp) {
  people = offRow(people, SW / lb.k);
  var d = lb.img.data, L = [];
  people.forEach(function (p) {
    var b = p.box, h = b[3] - b[1], w = b[2] - b[0], y1 = Math.round((b[3] + 0.02 * h) * lb.k + lb.oy), y2 = Math.max(y1 + 2, Math.round((b[3] + 0.12 * h) * lb.k + lb.oy)), x1 = Math.round((b[0] - 0.25 * w) * lb.k + lb.ox), x2 = Math.round((b[2] + 0.25 * w) * lb.k + lb.ox), s = [0, 0, 0], q = 0, n = 0;
    for (var y = Math.max(0, y1); y < Math.min(SH, y2); y++) for (var x = Math.max(0, x1); x < Math.min(SW, x2); x++) { var o = (y * SW + x) * 4, g = 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2]; s[0] += d[o]; s[1] += d[o + 1]; s[2] += d[o + 2]; q += g * g; n++; }
    p.wood = n > 5 ? { c: s.map(function (v) { return v / n; }) } : null; if (p.wood) { var m = 0.3 * p.wood.c[0] + 0.59 * p.wood.c[1] + 0.11 * p.wood.c[2]; p.wood.sd = Math.sqrt(Math.max(0, q / n - m * m)); if (p.score > 0.5) L.push(p.wood); }
  });
  if (L.length < 4) return people;
  // the floor's colours: whatever two or more of them stand on (the wood, the paint, the logo)
  var near = function (a, b) { return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); };
  return people.filter(function (p) { if (!p.wood) return true; var b = p.box, a = BAFilmFind.toFloor(Hp, (b[0] + b[2]) / 2 - 6, b[3]), c = BAFilmFind.toFloor(Hp, (b[0] + b[2]) / 2 + 6, b[3]), t = (b[3] - b[1]) * Math.hypot(a[0] - c[0], a[1] - c[1]) / 12; if (t < 4.1 && b[3] < SH / lb.k - 4) return false; if (p.score > 0.65 && t > 4.9 && t < 7.4) return true; if (p.wood.sd > 34) return false; return L.filter(function (q) { return near(q.c, p.wood.c) < 95; }).length >= 3; });
}
async function liveFrame(m) {
  var bm = soft(m.bitmap), W = bm.width, H = bm.height, t0 = performance.now(), A = auto, k = BAFilmFind.W / W;
  var gray = grayOf(bm), motion = cameraMotion(gray, { prev: LV.people }, W), was = prevGray, cut = false;
  if (motion && motion.cut) motion = null;
  var diff = changed(was, gray, motion, gray.w / W);
  if (was && diff > (motion ? 34 : 24)) { cut = true; motion = null; }
  prevGray = gray; frameNo++; LV.n++;
  var dt = lastT != null ? m.t - lastT : 0; lastT = m.t; if (dt > 2.5 || dt < 0) { cut = true; A.vGood = null; }
  var panned = null; if ((cut || (A.lost && A.lost < 9)) && A.vGood) { panned = sameShot(A, bm, LV.people, dt * (1 + A.lost), k); if (panned) { cut = false; motion = panned; } }
  if (cut) { LV.people = []; LV.peopleT = null; LV.epoch++; }
  if (motion) { LV.people.forEach(function (p) { p.box = through(motion, p.box); }); LV.snaps.forEach(function (s) { s.M = after(motion, s.M); }); }
  var pf = m.pad ? function (p) { return p; } : null; void pf;
  var got = NOCOURT ? null : A.find.step(findLines(bm, LV.people.concat(m.hide || []), cut ? null : A.find), cut, motion && !panned ? [motion[0], motion[1], motion[2] * k, motion[3], motion[4], motion[5] * k] : null);
  var Hp = null, jump = false;
  if (NOCOURT) got = null;
  if (got) {
    // (followed without the court until now: the same men, their places read off the real floor from here on)
    var eased = A.lv && !cut; if (eased) { var I0 = BAFilmFind.inv(got.H); if (I0) moveTo(A.ten, looseOf(shiftV(A.lv, motion, k, H), k, H).G, floorOf(I0, k), k); LV.epoch++; }
    if (cut || (!eased && (A.lost > 6 || (A.lost && A.v && Math.hypot(A.find.v[0] - A.v[0], A.find.v[1] - A.v[1]) > 14)))) { jump = true; A.ten.cut(); balls = new BAFilmTrack.BallTracker(fps); A.shot++; LV.detT = null; if (!cut) { LV.epoch++; } }
    A.lost = 0; A.lv = null; A.v = A.find.v.slice(); swing(A, dt);
    var I = BAFilmFind.inv(got.H); Hp = I && floorOf(I, k);
  } else {
    // no court to be found (its lines hidden, faint, or painted like nobody else's): the players are followed all the same, on
    // a floor worked out from their own sizes -- a man twice as small stands twice as far -- turned with the camera
    A.lost++; if (cut) { A.lv = null; A.v = null; A.ten.cut(); LV.detT = null; }
    var lv = A.lv ? shiftV(A.lv, motion, k, H) : A.v && A.lost < 4 ? shiftV(A.v, motion, k, H) : null, old = lv;
    if (!lv || ++LV.fit % 12 === 0) lv = fitLoose(LV.people, W, H, k, lv);
    if (lv) {
      var lo = looseOf(lv, k, H), now = floorOf(BAFilmFind.inv(lo.G), k); if (old && old !== lv) { moveTo(A.ten, looseOf(old, k, H).G, now, k); LV.epoch++; } if (!old) { A.ten.cut(); LV.detT = null; LV.epoch++; }
      A.lv = lv; got = { H: lo.G, s: 0, loose: true }; Hp = now;
    } else { if (A.lv || A.lost === 3) { A.ten.cut(); LV.detT = null; LV.epoch++; } A.lv = null; }
  }
  var t1 = performance.now(), kept = false;
  // (no court yet: where the people are is still worth knowing -- their edges aren't the floor's lines -- now and then)
  if (Hp || (LV.peopleT == null || m.t - LV.peopleT > 0.7 || m.t < LV.peopleT)) {
    var free = dets.filter(function (d) { return !d.busy; })[0];
    // (a few detectors take turns: evenly spaced, not all on the same moment)
    var gap = Math.max(dets.length > 1 ? 0.6 * dets[0].ms / 1000 / dets.length : 0, (backend === "webgpu" ? [0.09, 0.18, 0.3, 0.45] : [0.05, 0.16, 0.3, 0.5])[EASE], dets.length < 2 && dets[0].threads > 1 ? Math.min(0.3, 1.5 * dets[0].ms / 1000) : 0); if (EASE > 1 && free && dets.filter(function (d) { return d.busy; }).length) free = null;
    if (free && !(LV.sentT != null && m.t - LV.sentT < gap && m.t >= LV.sentT)) {
      var lb = letterbox(bm), sn = { bm: bm, W: W, H: H, lb: lb, Hp: Hp, t: m.t, epoch: LV.epoch, M: [1, 0, 0, 0, 1, 0], v: Hp ? (got.loose ? A.lv : A.find.v).slice() : null, loose: !!(got && got.loose), lite: m.lite }, bd = sn.loose || !Hp ? [0, SH] : band(), x = toFloats(lb.img, bd[0], bd[1]);
      free.busy = sn; LV.snaps.push(sn); LV.sentT = m.t; kept = true; free.w.postMessage({ type: "run", id: ++LV.seq, x: x, y0: bd[0], h: bd[1] }, [x.buffer]);
    }
  }
  // the ball, in its own time: this very picture, whenever its finder is free
  if (Hp && !got.loose && EASE < 2) {
    var fh0 = Math.round(H * k), fr = BAFilmFind.point(A.find.v, BAFilmFind.W, fh0, Math.max(-40, Math.min(40, A.find.v[0])), -A.find.C.W / 2, 20), P0 = askBall(bm, fr ? Math.max(0, Math.min(0.6, fr[1] / k / H)) : 0);
    if (P0) { var bs = { t: m.t, i: m.i, epoch: LV.epoch, M: [1, 0, 0, 0, 1, 0], Hp: Hp, v: A.find.v.slice(), lb: { k: SW / W < SH / H ? SW / W : SH / H } }; LV.snaps.push(bs); (function (sn, lbb) { P0.then(function (hits) { chain = chain.then(function () { try { liveBall(sn, hits, lbb, W, H, k); } catch (er) {} }); }); })(bs, kept ? lb : letterbox(bm)); }
  }
  if (!kept) bm.close();
  livePost(m, W, H, k, Hp, got, motion, cut || jump, diff, t0, t1);
}
// the ball finder's answer: every spot weighed, then the ball followed from the last answer to this one with the camera's own motion taken out
function liveBall(sn, hits, lb, W, H, k) {
  LV.snaps = LV.snaps.filter(function (s) { return s !== sn && s !== LV.ballSnap; });
  if (sn.epoch !== LV.epoch || !auto) { LV.ballSnap = null; return; }
  var A = auto, fh = Math.round(H * k), at = function (X, Y, Z) { var q = BAFilmFind.point(sn.v, BAFilmFind.W, fh, X, Y, Z); return q && [q[0] / k, q[1] / k, q[2] / k]; }, CD = A.find.C, mid = at(sn.v[0], sn.v[1], 4), far = at(Math.max(-40, Math.min(40, sn.v[0])), -CD.W / 2, 20), ppf = mid ? mid[2] : 10;
  var L = ballBoxes(hits, lb, sn.Hp, A, ppf, far), was = LV.ballSnap, mo = null, dt = was ? sn.t - was.t : 0;
  if (was && dt > 0 && dt < 1.5) { var b = sn.M, det = b[0] * b[4] - b[1] * b[3], inv = [b[4] / det, -b[1] / det, (b[1] * b[5] - b[4] * b[2]) / det, -b[3] / det, b[0] / det, (b[3] * b[2] - b[0] * b[5]) / det]; mo = after(inv, was.M); } else balls = new BAFilmTrack.BallTracker(fps);
  LV.ball = balls.update(L.filter(function (q) { return q.score > (balls.p ? 0.26 : 0.42); }), mo, dt || 1 / fps); if (LV.ball) { LV.ball.t = sn.t; LV.ball.M = sn.M; }
  LV.U = { i: sn.i, L: L.map(function (q) { return [(q.box[0] + q.box[2]) / 2, (q.box[1] + q.box[3]) / 2, q.score]; }) }; LV.ballSnap = sn; LV.snaps.push(sn);
}
function toFloats(img, y0, h) { var d = img.data, n = SW * (h || SH), f = new Float32Array(3 * n), q = 1 / 255; for (var i = 0, j = (y0 || 0) * SW * 4; i < n; i++, j += 4) { f[i] = d[j] * q; f[n + i] = d[j + 1] * q; f[2 * n + i] = d[j + 2] * q; } return f; }
// the men stand in one band of the picture; the stands above and the scorer's table and the captions below cost as much to search.
// So most looks are at that band alone, as sharp as ever -- around everyone the last look found, with room to run and for the camera
// to swing -- and every third one is at the whole picture, for whoever has come in at its edge. -> [first row, rows]
function band() {
  LV.whole = (LV.whole || 0) + 1; var B = LV.span; if (!B || B.n < 7 || dets[0].ms < 60 || LV.whole > 2 || Math.abs(LV.detT - B.t) > 0.05) { LV.whole = 0; return [0, SH]; }
  var y0 = Math.max(0, Math.floor((B.y1 - 0.07 * SH) / 32) * 32), h = Math.min(SH, Math.ceil((B.y2 + 0.06 * SH) / 32) * 32) - y0;     // (cut on the finder's own grid, so everyone's outline comes out the same either way) if (h > 0.84 * SH) { LV.whole = 0; return [0, SH]; }
  return [y0, h];
}
// a detector's answer: the men placed on the court at the moment of its picture
async function liveFound(sn, r) {
  LV.snaps = LV.snaps.filter(function (s) { return s !== sn; });
  if (!auto || !r.people || sn.epoch !== LV.epoch || (LV.detT != null && sn.t <= LV.detT)) { sn.bm.close(); return; }
  if (!sn.Hp) {
    var lb0 = sn.lb, q0 = function (q) { return through(sn.M, [(q[0] - lb0.ox) / lb0.k, (q[1] - lb0.oy) / lb0.k, (q[2] - lb0.ox) / lb0.k, (q[3] - lb0.oy) / lb0.k]); };
    if (!LV.peopleT) auto.find.tries = 0;           // (now that they're known: look for the court again straight away)
    LV.people = r.people.filter(function (q) { return q[4] > 0.3; }).map(function (q) { return { box: q0(q), score: q[4] }; }); LV.peopleT = sn.t; sn.bm.close(); return;
  }
  var A = auto, lb = sn.lb, W = sn.W, H = sn.H, k = BAFilmFind.W / W, t = performance.now();
  var un = function (q) { return [Math.max(0, (q[0] - lb.ox) / lb.k), Math.max(0, (q[1] - lb.oy) / lb.k), Math.min(W, (q[2] - lb.ox) / lb.k), Math.min(H, (q[3] - lb.oy) / lb.k)]; };
  var people = r.people.map(function (q) { return { box: un(q), score: q[4] }; }).filter(function (p) { return p.box[2] - p.box[0] > 2 && p.box[3] - p.box[1] > 2; });
  floorColor(lb.img, lb, people);
  A.ten.loosen(sn.loose); if (sn.loose) people = onWood(lb, people, sn.Hp);
  // (only those near the floor are worth describing)
  var Hp = sn.Hp, feet = function (p) { var x = (p.box[0] + p.box[2]) / 2, y = p.box[3], w = Hp[6] * x + Hp[7] * y + Hp[8]; return [(Hp[0] * x + Hp[1] * y + Hp[2]) / w, (Hp[3] * x + Hp[4] * y + Hp[5]) / w]; };
  people.forEach(function (p) {
    p.emb = null; var f = feet(p); if (!sn.loose && (Math.abs(f[0]) > 56 || Math.abs(f[1]) > 36)) return;
    var d = describe(lb.img, lb, p); p.torso = cloth(lb.img, lb, p.box, 0.17, 0.5) || d.torso; p.head = d.head; p.legs = d.legs; p.pants = cloth(lb.img, lb, p.box, 0.52, 0.7) || d.pants; p.dk = darkLegs(lb.img, lb, p.box, p.pants);
  });
  var dt = LV.detT == null ? 1 / fps : sn.t - LV.detT; LV.detT = sn.t; if (dt < 1.5) LV.every = 0.8 * LV.every + 0.2 * dt;
  // (each man is expected where he was really followed to, not where he was heading)
  var pa = null; PATHS.forEach(function (q) { if (Math.abs(q.t - sn.t) < (pa ? Math.abs(pa.t - sn.t) : 0.07)) pa = q; });
  if (pa) A.ten.men.forEach(function (q) {
    var s = pa.pos[SLOT0 + q.id]; if (!s) return; var x = s[0] * W, y = s[1] * H, w = Hp[6] * x + Hp[7] * y + Hp[8], X = (Hp[0] * x + Hp[1] * y + Hp[2]) / w, Y = (Hp[3] * x + Hp[4] * y + Hp[5]) / w;
    var ex = q.p[0] + q.v[0] * dt, ey = q.p[1] + q.v[1] * dt, g = Math.hypot(X - ex, Y - ey); if (!(g < 3 + 22 * dt)) return;
    q.p[0] = X - q.v[0] * dt; q.p[1] = Y - q.v[1] * dt;
  });
  var men = A.ten.update(people, Hp, dt, W, H);
  // (where they stand, top to bottom, in the finder's own picture)
  var sp = { t: sn.t, n: 0, y1: 1e9, y2: 0 }; A.ten.men.forEach(function (q) { sp.n++; sp.y1 = Math.min(sp.y1, q.box[1] * lb.k + lb.oy); sp.y2 = Math.max(sp.y2, q.box[3] * lb.k + lb.oy); }); LV.span = sp;
  LV.look = { t: sn.t, men: A.ten.men.filter(function (q) { return q.last === A.ten.frame; }).map(function (q) { var b = q.box; return [SLOT0 + q.id, (b[0] + b[2]) / 2 / W, (b[1] + b[3]) / 2 / H, (b[2] - b[0]) / W, (b[3] - b[1]) / H]; }) };
  LV.people = people.filter(function (p) { return p.score > 0.3; }).map(function (p) { return { box: through(sn.M, p.box), score: p.score }; });
  // the ball
  var fh = Math.round(H * k), at = function (X, Y, Z) { var q = BAFilmFind.point(sn.v, BAFilmFind.W, fh, X, Y, Z); return q && [q[0] / k, q[1] / k, q[2] / k]; };
  var CD = A.find.C, mid = at(sn.v[0], sn.v[1], 4), far = at(Math.max(-40, Math.min(40, sn.v[0])), -CD.W / 2, 20), ppf = mid ? mid[2] : 10;
  var bl = (r.balls || []).map(function (q) { return { box: un(q), score: q[4] }; }); bl.forEach(function (q) { q.score = ballLook(lb, q, Hp, A); });
  bl = bl.filter(function (q) { if (q.score <= 0.05) return false; var d = Math.max(q.box[2] - q.box[0], q.box[3] - q.box[1]); return d > 0.36 * ppf && d < 2 * ppf && (!far || q.box[3] > far[1]); });
  if (!BL.hands.length) { LV.ball = balls.update(bl, null, dt); if (LV.ball) { LV.ball.t = sn.t; LV.ball.M = sn.M; } }
  // the numbers: whoever stands clear and big enough, the ones known least first
  if (numNet && t - LV.lookT > 90) {
    LV.lookT = t;
    var big = men.filter(function (q) { return (q.team === "A" || q.team === "B") && q.det.clean && q.det.score > 0.5 && q.box[3] - q.box[1] >= Math.max(34, H * 0.06); });
    big.sort(function (a, c) { return (a.readAt || 0) + (a.numIs ? 12 : 0) - (c.readAt || 0) - (c.numIs ? 12 : 0); });
    big = big.slice(0, 5);
    if (big.length) try { var R = await netRead(sn.bm, big.map(function (q) { return q.box; })); R.forEach(function (q, z) { big[z].readAt = frameNo; if (q && q[2]) A.ten.read(big[z], q[2], 0); }); } catch (e) {}
  }
  A.ten.numbers();
  if (!teamColor.A || LV.seq % 5 === 0) {
    var sum = { A: [0, 0, 0, 0], B: [0, 0, 0, 0] };
    men.forEach(function (q) { var s = sum[q.team]; if (!s || !q.det.clean) return; var c = torsoColor(lb.img, lb, q.box); if (c) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; } });
    ["A", "B"].forEach(function (z) { var s = sum[z], o = teamRGB[z]; if (!s[3]) return; var c = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; teamRGB[z] = o ? [0.8 * o[0] + 0.2 * c[0], 0.8 * o[1] + 0.2 * c[1], 0.8 * o[2] + 0.2 * c[2]] : c; teamColor[z] = vivid(teamRGB[z]); });
  }
  if (sn.loose) LV.ball = null;                 // (the ball's size and height mean nothing without the real floor)
  A.ten.sideNow = A.ten.sides ? A.ten.sides() : null;
  sn.bm.close(); LV.lag = Math.round(performance.now() - t); LV.ran = (LV.ran || 0) + 1;
}
function livePost(m, W, H, k, Hp, got, motion, cut, diff, t0, t1) {
  var A = auto, P = [], T = {}, N = {}, F = {}, nm, rims = null, b = null;
  if (Hp && LV.detT != null) {
    var G = got.H, pic = function (X, Y) { var w = G[6] * X + G[7] * Y + G[8]; return [(G[0] * X + G[1] * Y + G[2]) / w / k, (G[3] * X + G[4] * Y + G[5]) / w / k]; };
    var ahead = Math.max(0, Math.min(0.7, m.t - LV.detT)), ten = A.ten, need = LV.every > 0.22 ? 2 : 3, keep = Math.max(0.3, 1.6 * LV.every);
    // (missed by the last look or two: carried on -- unless someone of his kind was seen right there, who is him)
    var fresh = ten.men.filter(function (q) { return q.last === ten.frame && q.hits >= need; });
    ten.men.forEach(function (q) {
      if (q.hits < need || ten.t - q.seenT > keep) return;
      if (q.last !== ten.frame && fresh.some(function (o) { return (o.team === q.team || !q.team || !o.team || q.team === "x" || o.team === "x") && Math.hypot(o.p[0] - q.p[0], o.p[1] - q.p[1]) < 4; })) return;
      var u = ahead * Math.exp(-ahead * 0.8), X = q.p[0] + q.v[0] * u, Y = q.p[1] + q.v[1] * u, f = pic(X, Y), a = pic(X - 1.5, Y), c = pic(X + 1.5, Y), s = Math.hypot(a[0] - c[0], a[1] - c[1]) / 3;
      // (his size: in feet, as last seen, at the zoom and the distance of now)
      if (q.pxAt !== q.last) { q.pxAt = q.last; q.ftH = q.det.pxft ? q.size[1] / q.det.pxft : 6.3; q.ftW = q.det.pxft ? q.size[0] / q.det.pxft : 2.6; q.tallS = q.tallS ? q.tallS + 0.2 * (q.ftH - q.tallS) : q.ftH; }
      var h = Math.max(4, Math.min(9, q.tallS)) * s, w = Math.max(1.6, Math.min(5.5, q.ftW)) * s, id = SLOT0 + q.id;
      if (!(h > 6) || f[0] < -w || f[0] > W + w || f[1] < 0 || f[1] - h > H) return;
      P.push([id, Math.round(f[0] - w / 2), Math.round(f[1] - h), Math.round(f[0] + w / 2), Math.round(f[1]), Math.round(q.score * 100)]);
      // (the teams aren't told apart in the first moment: on the floor all the same, "?")
      T[id] = q.team === "A" || q.team === "B" ? q.team : !ten.clothes.c && Math.abs(q.p[0]) < 47.5 && Math.abs(q.p[1]) < 25.5 ? "?" : "ref";
      if (T[id] !== "ref") { if (!got.loose) F[id] = [Math.round(X * 10) / 10, Math.round(Y * 10) / 10]; if ((q.numIs || q.guess) && T[id] !== "?") N[id] = q.numIs || q.guess; }
    });
    if (!got.loose) {
    var CD = A.find.C, fh = Math.round(H * k);
    rims = [-1, 1].map(function (sd) { var q = BAFilmFind.point(A.find.v, BAFilmFind.W, fh, sd * (CD.L / 2 - CD.rimIn), 0, 10); return q && q[0] / k > -60 && q[0] / k < W + 60 && q[1] / k > -60 ? [Math.round(q[0] / k * 10) / 10, Math.round(q[1] / k * 10) / 10, Math.round(7.5 * q[2] / k) / 10] : null; });
    var B = LV.ball; if (B && m.t - B.t < 0.45) { var z = through(B.M, [B.x, B.y, B.x, B.y]); b = [Math.round(z[0]), Math.round(z[1]), Math.round(B.r), B.seen ? 1 : 0, Math.round(B.score * 100)]; }
    }
  }
  // (the ball's spots belong to the picture they were found in, a moment ago: late = { i: that picture's number, L: [[x, y, score]] in its own pixels })
  var US = null; if (LV.U && Hp && !got.loose) { US = LV.U.L.length ? { i: LV.U.i, L: LV.U.L.map(function (q) { return [Math.round(q[0]), Math.round(q[1]), Math.round(q[2] * 100)]; }) } : null; LV.U = null; }
  var side = A.ten.sideNow;
  post({ type: "result", live: true, i: m.i, t: m.t, fw: W, fh: H, sent0: m.sent0, T: T, P: P, show: onlyTeams(T), N: N, F: F, R: rims, U: null, late: US, loose: got && got.loose ? 1 : 0, H: Hp && !got.loose ? Hp.map(function (v) { return +v.toPrecision(7); }) : null, colors: teamColor,
    home: side && A.ten.rosters ? (side.A === A.ten.rosters[0] ? "A" : "B") : null, B: b, look: Hp && LV.look && LV.look.t === LV.detT ? LV.look : null,
    M: motion ? motion.map(function (v, q) { return q === 2 || q === 5 ? Math.round(v * 100) / 100 : Math.round(v * 1e5) / 1e5; }) : null, cut: cut || (!Hp && A.lost === 1), court: Hp ? Math.round(got.s * 100) : 0, shot: A.shot,
    ms: Math.round(performance.now() - t0), fast: Math.round(t1 - t0), det: dets[0] ? dets[0].ms : 0, dets: dets.length, every: Math.round(LV.every * 1000), ran: LV.ran || 0 });
}
// the picture between two looks: each man seen in both is halfway between his two places on the floor (his own run), seen by
// that picture's own camera; his size and the ball likewise
function between(A, w, men, b, M) {
  var P = [], T = {}, N = {}, F = {}, k = w.k, G = w.G, pic = function (X, Y) { var z = G[6] * X + G[7] * Y + G[8], q = [(G[0] * X + G[1] * Y + G[2]) / z, (G[3] * X + G[4] * Y + G[5]) / z]; if (A.lens) { var h = Math.round(w.H * k); q = BAFilmFind.bend(A.lens, BAFilmFind.W / 2, h / 2, BAFilmFind.W / 2, q[0], q[1]); } return [q[0] / k, q[1] / k]; };
  men.forEach(function (q) {
    var o = null; w.was.forEach(function (z) { if (z.q === q) o = z; }); if (!o) return; var e = q.det.f || q.p, X = (o.p[0] + e[0]) / 2, Y = (o.p[1] + e[1]) / 2, f = pic(X, Y), hh = ((o.box[3] - o.box[1]) + (q.box[3] - q.box[1])) / 2, ww = ((o.box[2] - o.box[0]) + (q.box[2] - q.box[0])) / 2, id = SLOT0 + q.id;
    if (!isFinite(f[0] + f[1]) || f[0] < -ww || f[0] > w.W + ww || f[1] < 0 || f[1] - hh > w.H) return;
    P.push([id, Math.round(f[0] - ww / 2), Math.round(f[1] - hh), Math.round(f[0] + ww / 2), Math.round(f[1]), Math.round(q.score * 100)]); T[id] = q.team === "A" || q.team === "B" ? q.team : "ref"; if (T[id] !== "ref") { F[id] = [Math.round(X * 10) / 10, Math.round(Y * 10) / 10]; if (q.numIs || q.guess) N[id] = q.numIs || q.guess; }
  });
  var B = null; if (w.b && b && w.motion && M) { var a = through(w.motion, [w.b[0], w.b[1], w.b[0], w.b[1]]), d = M[0] * M[4] - M[1] * M[3], x = b.x - M[2], y = b.y - M[5], c = [(M[4] * x - M[1] * y) / d, (-M[3] * x + M[0] * y) / d]; if (Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.14 * w.W) B = [Math.round((a[0] + c[0]) / 2), Math.round((a[1] + c[1]) / 2), Math.round((w.b[2] + b.r) / 2), w.b[3] && b.seen ? 1 : 0, Math.round(50 * (w.b[4] + b.score))]; }
  var CD = A.find.C, fh = Math.round(w.H * k), rims = [-1, 1].map(function (sd) { var q = BAFilmFind.point(w.v, BAFilmFind.W, fh, sd * (CD.L / 2 - CD.rimIn), 0, 10); if (!q) return null; if (A.lens) { var z = BAFilmFind.bend(A.lens, BAFilmFind.W / 2, fh / 2, BAFilmFind.W / 2, q[0], q[1]); q = [z[0], z[1], q[2]]; } return q[0] / k > -60 && q[0] / k < w.W + 60 && q[1] / k > -60 ? [Math.round(q[0] / k * 10) / 10, Math.round(q[1] / k * 10) / 10, Math.round(7.5 * q[2] / k) / 10] : null; });
  var side = A.ten.sideNow;
  post({ type: "result", i: w.m.i, t: w.m.t, fw: w.m.fw || w.W, fh: w.m.fh || w.H, sent0: w.m.sent0, T: T, P: A.thumbs ? P.filter(function (q) { return T[q[0]] !== "ref"; }) : P, show: onlyTeams(T), N: N, F: F, R: rims, U: null, H: w.Hp.map(function (v) { return +v.toPrecision(7); }), colors: teamColor,
    home: side && A.ten.rosters ? (side.A === A.ten.rosters[0] ? "A" : "B") : null, B: B, M: w.motion.map(function (v, q) { return q === 2 || q === 5 ? Math.round(v * 100) / 100 : Math.round(v * 1e5) / 1e5; }), cut: false, court: Math.round(w.s * 100), shot: A.shot, ms: w.ms, det: 0, n: P.length, mid: 1 });
}
// the picture at 320 across, as the follower wants it (from the one made for the detector)
function small(lb) {
  var st = SW >= 1000 ? 3 : 2, w = Math.floor(SW / st), h = Math.floor(SH / st), d = lb.img.data, o = small.o && small.o.length === w * h * 4 ? small.o : (small.o = new Uint8ClampedArray(w * h * 4));
  for (var y = 0, j = 0; y < h; y++) for (var x = 0; x < w; x++, j += 4) { var i = (y * st * SW + x * st) * 4, a = i + 4, b = i + SW * 4, c = b + 4; o[j] = (d[i] + d[a] + d[b] + d[c]) >> 2; o[j + 1] = (d[i + 1] + d[a + 1] + d[b + 1] + d[c + 1]) >> 2; o[j + 2] = (d[i + 2] + d[a + 2] + d[b + 2] + d[c + 2]) >> 2; }
  return { px: BAFollow.split(o, w * h), w: w, h: h, k: 1 / st };
}
// at(id) -> where a man's feet were followed to in this picture: that's where he's expected
function toldBy(ten, at, Hp, dt) {
  ten.men.forEach(function (q) {
    var s = at(q.id); if (!s) return; var F = BAFilmFind.toFloor(Hp, s[0], s[1]), ex = q.p[0] + q.v[0] * dt, ey = q.p[1] + q.v[1] * dt, g = Math.hypot(F[0] - ex, F[1] - ey); if (!(g < 3 + 22 * dt)) return;
    var k = TOLD; q.p[0] += k * (F[0] - ex); q.p[1] += k * (F[1] - ey);
  });
}
var TOLD = 0.5;
async function autoFrame(m) {
  var bm = m.bitmap, W = bm.width, H = bm.height, t0 = performance.now(), lb = m.lb || letterbox(bm), A = auto;
  // (nothing after it yet: it has to be looked at itself)
  if (m.skip && (m.i >= FILM.last || !A.find.v || A.lost)) { m.skip = false; findIn(m); }
  var found = m.skip ? { people: lastPeople, ball: [] } : m.found ? await m.found : null, tDet;
  if (!found) { var out = await det.run({ images: toTensor(lb.img) }); found = decode(out[det.outputNames[0]], lb, W, H, "det"); }
  tDet = performance.now() - t0;
  var TM=[Math.round(performance.now()-t0)],T9=performance.now(),tk=function(){var n=performance.now();TM.push(Math.round(n-T9));T9=n;};var gray = grayOf(bm), motion = cameraMotion(gray, { prev: lastPeople }, W), was = prevGray, cut = false;
  if (motion && motion.cut) motion = null;
  var diff = changed(was, gray, motion, gray.w / W);
  if (was && diff > (motion ? 34 : 24)) { cut = true; motion = null; }
  prevGray = gray; lastPeople = found.people;
  var dt = lastT != null && m.t != null ? m.t - lastT : 0; lastT = m.t; frameNo++;
  if (dt > 1.6 || dt < 0) { cut = true; A.vGood = null; }
  if (m.skip && (cut || !motion)) { m.skip = false; findIn(m); found = await m.found || { people: [], ball: [] }; lastPeople = found.people; }
  if (m.skip) { found.people = lastPeople = found.people.map(function (p) { return { box: through(motion, p.box), score: p.score }; }); }
  var panned = null; if (!self._seed && !A.find.still && (cut || (A.lost && A.lost < 9)) && A.vGood) { panned = sameShot(A, bm, found.people, dt * (1 + A.lost), BAFilmFind.W / W); if (panned) { cut = false; motion = panned; } }
  floorColor(lb.img, lb, found.people);
  tk();
  // the court
  var k = BAFilmFind.W / W, v0 = A.find.v && A.find.v.slice();
  // (the coach's clicks: the camera's place, known from the first picture; held to from the one he clicked on)
  var LL = findLines(bm, found.people, cut || self._seed ? null : A.find), sd = self._seed;
  if (sd && !A.cam) { A.cam = BAFilmFind.solve(sd.pairs.map(function (p) { var q = A.lens ? BAFilmFind.unbend(A.lens, sd.W / 2, sd.H / 2, sd.W / 2, p.img[0], p.img[1]) : p.img; return [[q[0] * BAFilmFind.W / sd.W, q[1] * BAFilmFind.W / sd.W], p.court]; }), BAFilmFind.W, LL.h); if (A.cam) { A.find.prior = { back: A.cam.v[3], up: A.cam.v[4], side: A.cam.v[5], sd: 5 }; A.find.trust = true; A.find.locked = true; A.find.GOOD = 0.42; } else self._seed = null; }
  if (sd && A.cam && (m.t >= sd.t - 0.6 / fps || self._still)) { A.find.place(A.cam.v, LL, self._still); A.placed = A.find.s; self._seed = null; motion = null; }
  var got = A.find.step(LL, cut, motion && !panned ? [motion[0], motion[1], motion[2] * k, motion[3], motion[4], motion[5] * k] : null);
  tk();
  var P = [], T = {}, N = {}, F = {}, Hp = null, b = null, jump = false, rims = null, U = null;
  if (got) {
    // (found again after being lost, looking somewhere else: another shot)
    if (cut || A.lost > 6 || (A.lost && A.v && Math.hypot(A.find.v[0] - A.v[0], A.find.v[1] - A.v[1]) > 14)) { jump = true; A.ten.cut(); balls = new BAFilmTrack.BallTracker(fps); A.shot++; }
    A.lost = 0; A.v = A.find.v.slice(); swing(A, dt);
    var I = BAFilmFind.inv(got.H); Hp = I && [I[0] * k, I[1] * k, I[2], I[3] * k, I[4] * k, I[5], I[6] * k, I[7] * k, I[8]];
    if (Hp && A.lens) Hp.push(A.lens, W / 2, H / 2, W / 2, 1);
  } else A.lost++;
  // (a picture between two looks: kept until the next one says where everyone went)
  if (m.skip && Hp && !jump) {
    var FW0 = A.follow; if (FW0) { var s0 = small(lb), f0 = FW0.picture(s0.px, s0.w, s0.h, m.t != null ? m.t : frameNo / fps); void f0; }
    A.wait = { m: m, W: W, H: H, Hp: Hp, G: got.H, k: k, v: A.find.v.slice(), dt: dt, motion: motion, s: got.s, cut: cut, was: A.ten.men.filter(function (q) { return q.last === A.ten.frame; }).map(function (q) { return { q: q, p: (q.det.f || q.p).slice(), box: q.box.slice() }; }), b: A.lastB || null, ms: Math.round(performance.now() - t0) };
    bm.close(); return;
  }
  if (m.skip) { m.skip = false; findIn(m); found = await m.found || { people: [], ball: [] }; lastPeople = found.people; }
  var men0 = [], motion1 = motion, W8 = A.wait; A.wait = null; if (W8 && !jump && Hp) { dt += W8.dt; motion = motion && W8.motion ? after(motion, W8.motion) : motion; }
  if (Hp) {
    court = null;
    found.people.forEach(function (p) {
      p.emb = null; var d = describe(lb.img, lb, p); p.torso = cloth(lb.img, lb, p.box, 0.17, 0.5) || d.torso; p.head = d.head; p.legs = d.legs; p.pants = cloth(lb.img, lb, p.box, 0.52, 0.7) || d.pants; p.dk = darkLegs(lb.img, lb, p.box, p.pants);
    });
    // (each man is expected where his own patch of the picture went, not only where he was heading)
    var FW = A.follow || (A.follow = new BAFollow.Follow()), sm = small(lb), ft = m.t != null ? m.t : frameNo / fps; if (jump) FW.men = {};
    var fo = FW.picture(sm.px, sm.w, sm.h, ft), u = lb.k * sm.k; if (fo && fo.ok && !jump) toldBy(A.ten, function (id) { var s = fo.pos[id]; return s && [(s[0] * sm.w / sm.k - lb.ox) / lb.k, (s[1] * sm.h / sm.k - lb.oy) / lb.k]; }, Hp, dt); void u;
    var men = A.ten.update(found.people, Hp, jump ? 1 / fps : dt, W, H);
    men0 = men;
    FW.answer(men.map(function (q) { var b = q.box; return [q.id, ((b[0] + b[2]) / 2 * lb.k + lb.ox) * sm.k / sm.w, ((b[1] + b[3]) / 2 * lb.k + lb.oy) * sm.k / sm.h, (b[2] - b[0]) * lb.k * sm.k / sm.w, (b[3] - b[1]) * lb.k * sm.k / sm.h]; }), ft, A.ten.men.map(function (q) { return q.id; }));
    tk();
    // the ball: about its real size for where it is, and over the court (not a logo, a head or a light in the stands)
    var vv = A.find.v, fh = Math.round(H * k), at = function (X, Y, Z) { var q = BAFilmFind.point(vv, BAFilmFind.W, fh, X, Y, Z); if (!q) return q; var z = A.lens ? BAFilmFind.bend(A.lens, W / 2, H / 2, W / 2, q[0] / k, q[1] / k) : [q[0] / k, q[1] / k]; return [z[0], z[1], q[2] / k]; };
    var CD = A.find.C, mid = at(vv[0], vv[1], 4), far = at(Math.max(-40, Math.min(40, vv[0])), -CD.W / 2, 20), ppf = mid ? mid[2] : 10;
    // (live, under a playing video: the ball finder every third picture and no second look, so the page never lags)
    if (m.ballP) { var hb = await m.ballP; U = ballBoxes(hb, lb, Hp, A, ppf, far); found.ball = U; U = U.length ? U.map(function (q) { return [Math.round((q.box[0] + q.box[2]) / 2), Math.round((q.box[1] + q.box[3]) / 2), Math.round(q.score * 100)]; }) : null; }
    if (ballNet && (backend === "webgpu" || m.look2) && !m.lite && (!m.live || frameNo % 3 === 0)) try {
      U = (await ballHits(bm, W, H)).filter(function (q) { return !far || q[1] > far[1]; });
      var br = 0.45 * ppf; U.forEach(function (q) { if (q[2] > 0.45) found.ball.push({ box: [q[0] - br, q[1] - br, q[0] + br, q[1] + br], score: q[2] * 0.8 }); });
      U = U.length ? U.map(function (q) { return [Math.round(q[0]), Math.round(q[1]), Math.round(q[2] * 100)]; }) : null;
    } catch (e) { ballNet = null; }
    if (!(found.ball.length && found.ball[0].score > 0.25) && !m.lite && !m.live && (backend === "webgpu" || m.look2)) found.ball = found.ball.concat(await ballCloser(bm, A, at, W, H));
    if (!m.ballP) found.ball.forEach(function (q) { q.score = ballLook(lb, q, Hp, A); });
    found.ball = found.ball.filter(function (q) { return q.score > 0.05; }).filter(function (q) { var d = Math.max(q.box[2] - q.box[0], q.box[3] - q.box[1]); return d > 0.36 * ppf && d < 2 * ppf && (!far || q.box[3] > far[1]); });
    b = balls.update(found.ball, motion, jump ? 0 : dt);
    rims = [-1, 1].map(function (sd) { var q = at(sd * (CD.L / 2 - CD.rimIn), 0, 10); return q && q[0] > -60 && q[0] < W + 60 && q[1] > -60 ? [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(7.5 * q[2]) / 10] : null; });
    tk();
    // the numbers: whoever stands clear and big enough, a few each frame, the ones known least first
    if (numNet) {
      var big = men.filter(function (q) { return (q.team === "A" || q.team === "B") && q.det.clean && q.det.score > 0.5 && q.box[3] - q.box[1] >= Math.max(34, H * 0.06) && !(q.numIs && q.num[q.numIs] > 2.5 && frameNo - (q.readAt || 0) < 5); });
      big.sort(function (a, c) { return (a.readAt || 0) + (a.numIs ? 12 : 0) - (c.readAt || 0) - (c.numIs ? 12 : 0); });
      big = big.slice(0, m.lite ? 3 : 6);
      if (big.length) try { var R = await netRead(bm, big.map(function (q) { return q.box; })); R.forEach(function (r, z) { big[z].readAt = frameNo; if (r && r[2]) A.ten.read(big[z], r[2], Math.max(0, 1 - Object.keys(r[2]).reduce(function (s, n) { return s + r[2][n]; }, 0))); }); } catch (e) {}
    }
    // (the players the coach named, and the people he marked as not players, on the calibration frame: found here once)
    var near = function (a) { if (m.t < a.t - 0.75 / fps) return undefined; var bq = null, bo = 0.25; A.ten.men.forEach(function (q) { var o = BAFilmTrack.iou(q.box, a.box); if (q.last === A.ten.frame && o > bo) { bo = o; bq = q; } }); return bq; };
    if (A.pins.length) A.pins = A.pins.filter(function (a) { var q = near(a); if (q) { if (a.number) { q.pinned = String(a.number); q.rosterId = a.rosterId; q.playerName = a.name; } } return !q && m.t < a.t + 3; });
    if (A.nots.length) A.nots = A.nots.filter(function (a) { var q = near(a); if (q) q.never = true; return !q && m.t < a.t + 3; });
    tk(); var nm = A.ten.numbers();
    men.forEach(function (q) {
      var id = SLOT0 + q.id; P.push([id, Math.round(q.box[0]), Math.round(q.box[1]), Math.round(q.box[2]), Math.round(q.box[3]), Math.round(q.score * 100)]);
      T[id] = q.team === "A" || q.team === "B" ? q.team : "ref"; if (T[id] !== "ref") { F[id] = [Math.round(q.p[0] * 10) / 10, Math.round(q.p[1] * 10) / 10]; if (nm[q.id]) { N[id] = nm[q.id]; if (q.numIs) q.numWas = q.numIs; } }
    });
    A.ten.men.forEach(function (q) { if (q.team === "A" || q.team === "B") { var c = q.look && q.look.torso; if (c) colorOf[q.id] = c; } });
    if (frameNo % 5 === 0 || !teamColor.A) {
      var sum = { A: [0, 0, 0, 0], B: [0, 0, 0, 0] };
      men.forEach(function (q) { var s = sum[q.team]; if (!s || !q.det.clean) return; var c = torsoColor(lb.img, lb, q.box); if (c) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; } });
      ["A", "B"].forEach(function (z) { var s = sum[z], o = teamRGB[z]; if (!s[3]) return; var c = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; teamRGB[z] = o ? [0.8 * o[0] + 0.2 * c[0], 0.8 * o[1] + 0.2 * c[1], 0.8 * o[2] + 0.2 * c[2]] : c; teamColor[z] = vivid(teamRGB[z]); });
    }
  }
  if (Hp && A.thumbs && frameNo % 3 === 0) for (var z0 = 0; z0 < P.length; z0++) if (T[P[z0][0]] !== "ref") await keepThumb(bm, { box: P[z0].slice(1, 5) }, P[z0][0]);
  var side = A.ten.sideNow = A.ten.sides ? A.ten.sides() : null;
  A.lastB = b ? [b.x, b.y, b.r, b.seen, b.score] : null; if (W8) between(A, W8, Hp && !jump ? men0 : [], b, motion1);
  bm.close();
  post({ type: "result", i: m.i, t: m.t, fw: m.fw || W, fh: m.fh || H, sent0: m.sent0, T: T, P: A.thumbs ? P.filter(function (q) { return T[q[0]] !== "ref"; }) : P, show: onlyTeams(T), N: N, F: F, R: rims, U: U, H: Hp ? Hp.map(function (v) { return +v.toPrecision(7); }) : null, colors: teamColor,
    home: side && A.ten.rosters ? (side.A === A.ten.rosters[0] ? "A" : "B") : null,
    B: b ? [Math.round(b.x), Math.round(b.y), Math.round(b.r), b.seen ? 1 : 0, Math.round(b.score * 100)] : null,
    M: motion1 ? motion1.map(function (v, q) { return q === 2 || q === 5 ? Math.round(v * 100) / 100 : Math.round(v * 1e5) / 1e5; }) : null, cut: cut || jump || (!Hp && A.lost === 1), court: Hp ? Math.round(got.s * 100) : 0, shot: A.shot,
    tm: (tk(),TM), ms: Math.round(performance.now() - t0), det: Math.round(tDet), n: found.people.length });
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
async function recognize(X0, Y0, cw, ch, digitsOnly) {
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
  var txt = "", prev = 0, conf = 0, nc = 0, look = 0;
  if (digitsOnly) {
    // Reading for a jersey: the only answer there can be is one or two digits. At each step the reader's own
    // likelihoods are compared between "nothing here" and the ten digits only (letters can't win), and a digit's
    // likelihood is its sureness -- so a "3" the reader thought might be a "B" is still read as 3, but only as surely
    // as it really looked like a 3.
    var DC = DIGIT_CLASS, LK = Object.keys(LOOKS).map(Number);
    for (var t2 = 0; t2 < T; t2++) {
      var b2 = t2 * C, blank = od[b2], bd = -1, bp = 0, z;
      for (z = 0; z < 10; z++) { var pz = od[b2 + DC[z]]; if (pz > bp) { bp = pz; bd = z; } }
      for (z = 0; z < LK.length; z++) { var pl = od[b2 + LK[z]] * 0.8; if (pl > bp) { bp = pl; bd = LOOKS[LK[z]]; } }
      var cls = bp > blank && bp > 0.08 ? 100 + bd : 0;
      if (cls && cls !== prev) { txt += bd; conf += bp; nc++; }
      prev = cls;
    }
    if (txt.length >= 1 && txt.length <= 2 && nc) return [txt.replace(/^0(\d)$/, "$1"), conf / nc];
    return null;
  }
  for (var tt = 0; tt < T; tt++) {
    var best = 0, bv = -1, base = tt * C;
    for (var c = 0; c < C; c++) if (od[base + c] > bv) { bv = od[base + c]; best = c; }
    if (best !== 0 && best !== prev) {
      var dg = DIGIT_CLASS.indexOf(best), lk = LOOKS[best];
      if (dg < 0 && lk == null) { if (self.BA_OCRDBG) self.BA_OCRDBG.push("x" + best); return null; }
      if (dg < 0) { dg = lk; look++; }
      txt += dg; conf += bv; nc++;
    }
    prev = best;
  }
  // (a thin "11" read as "Il", a "0" as "O", a "5" as "S": jersey fonts aren't book fonts -- but a read of only
  // look-alike letters counts less)
  if (txt.length >= 1 && txt.length <= 2 && nc && conf / nc >= 0.5 && look < nc) return [txt.replace(/^0(\d)$/, "$1"), conf / nc * (look ? 0.85 : 1)];
  if (self.BA_OCRDBG) self.BA_OCRDBG.push("r:" + txt + ":" + (nc ? (conf / nc).toFixed(2) : 0) + ":" + look);
  return null;
}
var recCv = null, recCx = null;
async function readNumber(bm, t, o) {
  o = o || {};
  var b = t.box, w = b[2] - b[0], h = b[3] - b[1];
  var sx = b[0] + w * (o.x0 || 0), sy = b[1] + h * (o.y0 != null ? o.y0 : 0.12), sw = w * (1 - 2 * (o.x0 || 0)), sh = h * (o.hf || 0.4);
  var k = OD / Math.max(sw, sh), dw = Math.round(sw * k), dh = Math.round(sh * k), ox = (OD - dw) >> 1, oy = (OD - dh) >> 1;
  ocrCx.fillStyle = "#000"; ocrCx.fillRect(0, 0, OD, OD);
  ocrCx.drawImage(bm, sx, sy, sw, sh, ox, oy, dw, dh);
  var img = ocrCx.getImageData(0, 0, OD, OD), d = img.data, n = OD * OD, f = new Float32Array(3 * n);
  // the chest's light stretched to full range (a number in a dim gym, or a washed-out broadcast, stands out again)
  if (self.BA_STRETCH !== false) {
    var hist = new Uint32Array(256), cnt = 0, q, L;
    for (q = (oy * OD + ox) * 4; q < ((oy + dh) * OD) * 4; q += 4) { L = (d[q] * 77 + d[q + 1] * 150 + d[q + 2] * 29) >> 8; hist[L]++; cnt++; }
    var lo = 0, hi = 255, acc = 0;
    for (L = 0; L < 256; L++) { acc += hist[L]; if (acc > cnt * 0.02) { lo = L; break; } }
    acc = 0; for (L = 255; L >= 0; L--) { acc += hist[L]; if (acc > cnt * 0.02) { hi = L; break; } }
    if (hi - lo > 20 && hi - lo < 200) {
      var kk = 255 / (hi - lo);
      for (q = 0; q < d.length; q += 4) { d[q] = Math.max(0, Math.min(255, (d[q] - lo) * kk)); d[q + 1] = Math.max(0, Math.min(255, (d[q + 1] - lo) * kk)); d[q + 2] = Math.max(0, Math.min(255, (d[q + 2] - lo) * kk)); }
      ocrCx.putImageData(img, 0, 0);
    }
  }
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
    var r1 = await recognize(X0, Y0, X1 - X0, Y1 - Y0, o.digits);
    if (r1) reads.push(r1);
  }
  // (the number pass: nothing found as writing -- a small or soft number -- the middle of the chest read as it is)
  if (o.digits && !reads.length) {
    var r2 = await recognize(ox + dw * 0.18, oy + dh * 0.08, dw * 0.64, dh * 0.84, true);
    if (r2 && r2[1] >= 0.55) reads.push([r2[0], r2[1] * 0.9]);
  }
  return reads;
}
async function maybeRead(bm, live, H, lite) {
  // a torso is read only standing clear of everyone (overlapping a teammate, it's his number that gets read)
  var big = function (t) { return (t.box[3] - t.box[1]) >= Math.max(40, H * 0.06) && !t.off && t.det && t.det.clean && t.last === tracker.frame; };
  if (numNet && (lite || frameNo % 2 === 0)) {
    // our own reader: every clean player on the floor at once (cheap), his team's roster as the only answers for ours
    var all = live.filter(function (t) { return (t.box[3] - t.box[1]) >= Math.max(34, H * 0.045) && !t.off && t.det && t.det.clean && t.last === tracker.frame && teamNow[t.id] !== "ref"; });
    if (all.length) {
      try {
        netStat.calls++;
        var ours = all.filter(function (t) { var sk = boundTo[t.id]; return sk != null && isOurs(slots[sk].team) && allowNums; });
        var rest = all.filter(function (t) { return ours.indexOf(t) < 0; });
        var r1 = await netRead(bm, ours.map(function (t) { return t.box; }), allowNums), r2 = await netRead(bm, rest.map(function (t) { return t.box; }));
        ours.concat(rest).forEach(function (t, k) {
          var r = k < ours.length ? r1[k] : r2[k - ours.length];
          if (r) t.numDist = r[2];
          netStat.boxes++;
          if (self.BA_DBG && netStat.log.length < 400) netStat.log.push([Math.round(lastT * 10) / 10, t.id, boundTo[t.id] != null ? boundTo[t.id] : -1, Math.round(t.box[3] - t.box[1]), r && r[0], r ? Math.round(r[1] * 100) : 0]);
          if (!r || !r[0] || r[1] < 0.55) return;
          netStat.reads++;
          var v = nums[t.id] || (nums[t.id] = { votes: {}, n: 0 }); v.votes[r[0]] = (v.votes[r[0]] || 0) + r[1]; v.n++;
          if (boundTo[t.id] != null) slotRead(slots[boundTo[t.id]], [[r[0], r[1]]], live);
        });
      } catch (e) {}
    }
  }
  if (!ocrDet || (lite && frameNo % 4)) return;      // (behind the film: the slower text reader only now and then)
  var placed = live.filter(function (t) { return boundTo[t.id] != null && big(t); });
  var open = placed.filter(function (t) { return !slots[boundTo[t.id]].num; }), done = placed.filter(function (t) { return slots[boundTo[t.id]].num; });
  var pool = open.slice(), n = open.length ? 2 : 1;
  if (!open.length && frameNo % 2) return;
  if (done.length && (ocrTurn++ % 3 === 0 || !open.length)) pool.push(done.sort(function (a2, b2) { return (a2.readAt || 0) - (b2.readAt || 0); })[0]);
  if (!pool.length) {                                  // nobody placed yet: any player-sized box (his own reads)
    pool = live.filter(function (t) { return big(t) && teamNow[t.id] !== "ref"; });
    if (!pool.length) return;
  }
  // the biggest torsos first (the clearest numbers), the ones read longest ago
  pool.sort(function (a2, b2) { return ((a2.readAt || 0) - (b2.readAt || 0)) * 40 - ((a2.box[3] - a2.box[1]) - (b2.box[3] - b2.box[1])); });
  for (var i = 0; i < Math.min(n, pool.length); i++) {
    var t = pool[i]; t.readAt = frameNo;
    try {
      var reads = await readNumber(bm, t);
      if (numNet) {
        if (!t.numDist || frameNo % 2) { var nr = await netRead(bm, [t.box]); t.numDist = nr[0] && nr[0][2]; }
        if (t.numDist) reads = reads.filter(function (r0) { return (t.numDist[r0[0]] || 0) >= 0.02; });
      }
      var v = nums[t.id] || (nums[t.id] = { votes: {}, n: 0 });
      reads.forEach(function (r) { v.votes[r[0]] = (v.votes[r[0]] || 0) + r[1]; v.n++; });
      if (boundTo[t.id] != null) slotRead(slots[boundTo[t.id]], reads, live);
    } catch (e) {}
  }
}
// a sure number: his from now on. Another box that had it (his old one, lost) gives it up.
function lock(id, tm, n, live) {
  var key = tm + ":" + n, prev = lockNum[key];
  if (prev != null && prev !== id) {
    var alive = live.some(function (t) { return t.id === prev && onCourtStrict(t); });
    // A second detection must never steal an active player's jersey number. Keep the
    // original identity until it leaves the court; ambiguous OCR remains unlabelled.
    if (alive) return;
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
  var countBy = [0, 0, 0];
  km.labels.forEach(function (l) { countBy[l]++; });
  // First choice: the classic striped/grey official shirt. Also recognize a small, visually
  // distinct third on-court uniform group (officials often wear a solid colour unlike either team).
  // Requiring multiple detections and a clear gap from the two larger clusters avoids treating one
  // odd camera/lighting sample as an official.
  var centerGap = function (a, b) { var d = 0; for (var z = 0; z < a.length; z++) { var v = a[z] - b[z]; d += v * v; } return Math.sqrt(d / a.length); };
  var minorityDistinct = countBy[order[0]] >= 2 &&
    countBy[order[0]] <= Math.max(2, Math.floor(countBy[order[1]] * 0.72)) &&
    Math.min(centerGap(km.centers[order[0]], km.centers[order[1]]), centerGap(km.centers[order[0]], km.centers[order[2]])) > 0.12;
  if ((sz[order[0]] <= 0.6 * sz[order[1]] && st0 > 0.3 &&
       st0 >= Math.max(stripes(km.centers[order[1]]), stripes(km.centers[order[2]])) + 0.08) || minorityDistinct) refJ = order[0];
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
  if (notPlayer[t.id] || (boundTo[t.id] == null && nearNotPlayer(t))) return true;     // (the coach said so)
  if (refLook(lookOf[t.id])) return true;
  if (!refLike(t.emb, colorOf[t.id])) return false;
  return !(teamRef.A || teamRef.B);
}
// a referee, by how he looks over the last frames: a striped shirt (black and white or grey), or a plain grey shirt
// over black trousers -- unless one of the teams dresses like that itself
function greyish(l) { return l && Math.hypot(l[1], l[2]) < 11 && l[0] > 28 && l[0] < 80; }
function refLook(m) {
  if (!m || !m.torso) return false;
  var tl = m.torso.lab;
  if (Math.hypot(tl[1], tl[2]) >= 12) return false;                                  // (a referee's shirt has no colour)
  var teams = ["A", "B"].filter(function (k) { return teamLab[k]; });
  var teamStriped = teams.some(function (k) { return greyish(teamLab[k].lab) && (teamLab[k].st || 0) > 1.5; });
  if (m.torso.st >= 2.4 && !teamStriped) return true;                                 // stripes
  // a grey shirt (stripes too small to see) over black trousers, unlike both teams' jerseys
  var pants = m.pants && m.pants.lab;
  if (!pants || pants[0] >= 30 || Math.hypot(pants[1], pants[2]) >= 12 || tl[0] < 25 || tl[0] > 75 || teams.length < 2) return false;
  return teams.every(function (k) { return dLab(tl, teamLab[k].lab) > Math.max(12, 2.2 * (teamSpread[k] || 6)); });
}
// people the coach marked "not a player" (a referee, a coach): those boxes, and whoever stands where they stand
var notPlayer = {}, notPlayerAt = [];
function nearNotPlayer(t) {
  for (var i = 0; i < notPlayerAt.length; i++) { var q = notPlayerAt[i]; if (Math.abs(q.t - lastT) < 1.5 && BAFilmTrack.iou(q.box, t.box) > 0.3) return true; }
  return false;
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
  var d = img.data, s = [0, 0, 0], n = 0, all = [0, 0, 0], na = 0, F = floor, tot = 0, s2 = [0, 0, 0], n2 = 0;
  for (var y = Math.max(0, y1); y < Math.min(SH, y2); y++) for (var x = Math.max(0, x1); x < Math.min(SW, x2); x++) {
    var o = (y * SW + x) * 4, r = d[o], g = d[o + 1], bl = d[o + 2], mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    tot++;
    var col = mx > 40 && (mx - mn) / mx > 0.25;
    if (col) { s2[0] += r; s2[1] += g; s2[2] += bl; n2++; }
    // (the floor showing around him isn't his jersey)
    if (F && Math.abs(r - F[0]) + Math.abs(g - F[1]) + Math.abs(bl - F[2]) < 70) continue;
    all[0] += r; all[1] += g; all[2] += bl; na++;
    if (col) { s[0] += r; s[1] += g; s[2] += bl; n++; }
  }
  // (a jersey the colour of the floor -- the Celtics' green on a green-painted lane: "the floor" took most of the
  // torso, so the jersey is what's there after all; and lettering on a coloured jersey doesn't make it white)
  if (tot > 8 && na < tot * 0.4) { if (n2 > tot * 0.3) return [s2[0] / n2, s2[1] / n2, s2[2] / n2]; }
  if (n > na * 0.3) return [s[0] / n, s[1] / n, s[2] / n];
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
// ---- how each person looks, beyond his jersey: every frame, from the picture --------------------------------------
// His torso's colour (in Lab: how people see colour) and how striped it is (a referee's shirt), his head (hair and skin),
// his legs (skin, socks, shorts' hem) and his height (his box, in feet at the spot he stands, when the court is known).
// Teammates wear the same jersey: the head, the legs and the height are what tell them apart.
function lab(c) {
  var f = function (v) { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
  var r = f(c[0]), g = f(c[1]), b = f(c[2]);
  var x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  var h = function (v) { return v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116; };
  return [116 * h(y) - 16, 500 * (h(x) - h(y)), 200 * (h(y) - h(z))];
}
function region(img, lb, b, x0, x1, y0, y1) {          // the mean colour of a part of his box (not the floor), and its spread of light
  var bw = b[2] - b[0], bh = b[3] - b[1], d = img.data, F = floor;
  var X1 = Math.round((b[0] + bw * x0) * lb.k + lb.ox), X2 = Math.round((b[0] + bw * x1) * lb.k + lb.ox);
  var Y1 = Math.round((b[1] + bh * y0) * lb.k + lb.oy), Y2 = Math.round((b[1] + bh * y1) * lb.k + lb.oy);
  var s = [0, 0, 0], n = 0, l2 = 0;
  for (var y = Math.max(0, Y1); y < Math.min(SH, Y2); y++) for (var x = Math.max(0, X1); x < Math.min(SW, X2); x++) {
    var o = (y * SW + x) * 4, r = d[o], g = d[o + 1], bl = d[o + 2];
    if (F && Math.abs(r - F[0]) + Math.abs(g - F[1]) + Math.abs(bl - F[2]) < 60) continue;
    s[0] += r; s[1] += g; s[2] += bl; n++; var L = 0.3 * r + 0.59 * g + 0.11 * bl; l2 += L * L;
  }
  if (n < 4) return null;
  var m = [s[0] / n, s[1] / n, s[2] / n], Lm = 0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2];
  return { lab: lab(m), sd: Math.sqrt(Math.max(0, l2 / n - Lm * Lm)) };
}
function ftPerPx(t) {                                 // feet per pixel across the picture, where he stands (the court known)
  if (!court || court.lost) return null;
  var H = court.H, x = (t.box[0] + t.box[2]) / 2, y = t.box[3];
  var ap = function (px, py) { var w = H[6] * px + H[7] * py + H[8]; return [(H[0] * px + H[1] * py + H[2]) / w, (H[3] * px + H[4] * py + H[5]) / w]; };
  var a = ap(x - 10, y), c = ap(x + 10, y);
  return Math.hypot(c[0] - a[0], c[1] - a[1]) / 20;
}
// how much of his lower legs is the same dark cloth as his seat: a referee's trousers nearly all of it, a player's shorts
// end at the knee (skin, socks). null: too small to tell, or light shorts (0)
function darkLegs(img, lb, b, pants) {
  if (!pants) return null; if (pants.lab[0] > 34) return 0;
  var bw = b[2] - b[0], bh = b[3] - b[1], d = img.data, F = floor, n = 0, k = 0;
  var X1 = Math.max(0, Math.round((b[0] + bw * 0.22) * lb.k + lb.ox)), X2 = Math.min(SW, Math.round((b[0] + bw * 0.78) * lb.k + lb.ox)), Y1 = Math.max(0, Math.round((b[1] + bh * 0.72) * lb.k + lb.oy)), Y2 = Math.min(SH, Math.round((b[1] + bh * 0.92) * lb.k + lb.oy));
  if (Y2 - Y1 < 3 || X2 - X1 < 3) return null;
  // row by row: the darkest run across it is the leg (the floor shows between and beside)
  for (var y = Y1; y < Y2; y++) {
    var L = []; for (var x = X1; x < X2; x++) { var o = (y * SW + x) * 4, r = d[o], g = d[o + 1], bl = d[o + 2]; if (F && Math.abs(r - F[0]) + Math.abs(g - F[1]) + Math.abs(bl - F[2]) < 70) continue; L.push(0.3 * r + 0.59 * g + 0.11 * bl); }
    if (L.length < 2) continue; L.sort(function (p, q) { return p - q; }); var m = L[Math.floor(L.length * 0.3)]; n++; if (m < 46) k++;
  }
  return n < 3 ? null : k / n;
}
function describe(img, lb, t) {
  var b = t.box;
  var torso = region(img, lb, b, 0.28, 0.72, 0.2, 0.5), head = region(img, lb, b, 0.3, 0.7, 0.0, 0.13), legs = region(img, lb, b, 0.2, 0.8, 0.66, 0.92);
  var k = ftPerPx(t);
  if (torso) torso.st = stripeOf(img, lb, b);
  var pants = region(img, lb, b, 0.25, 0.75, 0.55, 0.68);
  return { torso: torso, head: head, legs: legs, pants: pants, h: k ? (b[3] - b[1]) * k : null };
}
// A referee's shirt, by its texture: vertical stripes survive averaging the torso down its columns, so the column
// profile swings light-dark-light again and again (a jersey's number or letters only once or twice). Returns the
// swings per 20 pixels of torso width (a striped shirt: 3 and up; a plain jersey: under 1).
function stripeOf(img, lb, b) {
  var bw = b[2] - b[0], bh = b[3] - b[1], d = img.data;
  var X1 = Math.max(0, Math.round((b[0] + bw * 0.22) * lb.k + lb.ox)), X2 = Math.min(SW, Math.round((b[2] - bw * 0.22) * lb.k + lb.ox));
  var Y1 = Math.max(0, Math.round((b[1] + bh * 0.2) * lb.k + lb.oy)), Y2 = Math.min(SH, Math.round((b[1] + bh * 0.48) * lb.k + lb.oy));
  if (X2 - X1 < 6 || Y2 - Y1 < 3) return 0;
  var P = [], x, y;
  for (x = X1; x < X2; x++) { var s = 0; for (y = Y1; y < Y2; y++) { var o = (y * SW + x) * 4; s += 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2]; } P.push(s / (Y2 - Y1)); }
  var ref = P[0], st = 0, n = 0;
  for (x = 1; x < P.length; x++) {
    var v = P[x];
    if (st >= 0 && v > ref) ref = v; else if (st <= 0 && v < ref) ref = v;
    if (st >= 0 && ref - v >= 16) { n++; st = -1; ref = v; } else if (st <= 0 && v - ref >= 16) { n++; st = 1; ref = v; }
  }
  return n * 20 / (X2 - X1);
}
function dLab(a, b) { return a && b ? Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.2, (a[2] - b[2]) * 1.2) : null; }
function avgInto(m, d, a) {                           // a running average of how he looks
  if (!d) return;
  ["torso", "head", "legs", "pants"].forEach(function (k) {
    if (!d[k]) return; var o = m[k];
    if (!o) m[k] = { lab: d[k].lab.slice(), sd: d[k].sd, st: d[k].st || 0 };
    else { for (var i = 0; i < 3; i++) o.lab[i] += a * (d[k].lab[i] - o.lab[i]); o.sd += a * (d[k].sd - o.sd); o.st += a * ((d[k].st || 0) - o.st); }
  });
  if (d.h != null) m.h = m.h == null ? d.h : m.h + a * (d.h - m.h);
}
// how unlike a teammate's look this is: head, legs, height (and a little of the torso: the number on it, the shading)
function lookD(m, d) {
  if (!m || !d) return 0;
  var s = 0, w = 0, x;
  if ((x = dLab(m.head && m.head.lab, d.head && d.head.lab)) != null) { s += 1.0 * x; w += 1.0; }
  if ((x = dLab(m.legs && m.legs.lab, d.legs && d.legs.lab)) != null) { s += 0.8 * x; w += 0.8; }
  if ((x = dLab(m.torso && m.torso.lab, d.torso && d.torso.lab)) != null) { s += 0.3 * x; w += 0.3; }
  if (m.h != null && d.h != null) { s += 0.9 * Math.abs(m.h - d.h) * 12; w += 0.9; }       // (an inch of height = 1 point)
  return w ? s / w : 0;
}
// ---- the teams, as people see them: each team's jersey (Lab) and how much it varies; anyone far from both isn't a player
var teamLab = {}, teamSpread = {}, lookOf = {};
function teamFit(id) {                                // { team, d, other } for a box, from his torso's look so far
  var m = lookOf[id]; if (!m || !m.torso || !teamLab.A || !teamLab.B) return null;
  var dA = dLab(m.torso.lab, teamLab.A.lab) + Math.max(0, m.torso.sd - teamLab.A.sd - 12) * 0.8;
  var dB = dLab(m.torso.lab, teamLab.B.lab) + Math.max(0, m.torso.sd - teamLab.B.sd - 12) * 0.8;
  return dA <= dB ? { team: "A", d: dA, other: dB } : { team: "B", d: dB, other: dA };
}
function accept(tm) { return Math.max(16, 2.6 * (teamSpread[tm] || 8)); }
// a player of a team: near his team's jersey, clearly nearer it than the other's, and not a referee's shirt
function playerOf(t) {
  // (the team groups -- jersey histograms, regrouped every second, referees apart -- decide the team; the jersey's
  // look only throws out someone dressed far from his group: a coach, an official in another colour)
  var tm = teamNow[t.id]; if (tm !== "A" && tm !== "B") return null;
  if (isRef(t)) return null;
  var m = lookOf[t.id];
  if (m && m.torso && teamLab[tm]) {
    var d = dLab(m.torso.lab, teamLab[tm].lab) + Math.max(0, m.torso.sd - teamLab[tm].sd - 14) * 0.8;
    if (d > Math.max(24, 3.2 * (teamSpread[tm] || 8))) return null;
  }
  return tm;
}
function learnTeams() {                               // the two jerseys, from the players the team groups agree on
  var acc = { A: [], B: [] };
  tracker.all().forEach(function (t) {
    var tm = teamNow[t.id], m = lookOf[t.id];
    if ((tm === "A" || tm === "B") && m && m.torso && (t.hits || 0) >= fps && !(t.offR > 0.5) && !isRef(t)) acc[tm].push(m.torso);
  });
  ["A", "B"].forEach(function (k) {
    var L = acc[k]; if (L.length < 2) return;
    var med = [0, 1, 2].map(function (i) { var v = L.map(function (x) { return x.lab[i]; }).sort(function (a, b) { return a - b; }); return v[v.length >> 1]; });
    var sd = L.map(function (x) { return x.sd; }).sort(function (a, b) { return a - b; })[L.length >> 1];
    var stv = L.map(function (x) { return x.st || 0; }).sort(function (a, b) { return a - b; })[L.length >> 1];
    var ds = L.map(function (x) { return dLab(x.lab, med); }).sort(function (a, b) { return a - b; });
    teamLab[k] = { lab: med, sd: sd, st: stv }; teamSpread[k] = ds[ds.length >> 1];
  });
}
function slotOut(t) { var k = boundTo[t.id]; return k != null ? SLOT0 + k : t.id; }
function onCourtStrict(t) {                           // standing on the court (a little give at the lines)
  if (court && court.lost) return false;               // no trustworthy court transform after a camera cut
  var p = feetOf(t); if (!p) return !t.off;
  return Math.abs(p[0]) <= court.L / 2 + 0.25 && Math.abs(p[1]) <= court.W / 2 + 0.25;
}
function onCourtShow(t) {                             // drawn: on the court (half a foot of give: his feet over the line)
  var p = feetOf(t); if (!p) return !t.off;
  return Math.abs(p[0]) <= court.L / 2 + 0.5 && Math.abs(p[1]) <= court.W / 2 + 0.5;
}
function nearOut(t) {                                 // out of bounds, but close (an inbounder): a placed player keeps his place
  var p = feetOf(t); if (!p) return true;
  return Math.abs(p[0]) <= court.L / 2 + 3.5 && Math.abs(p[1]) <= court.W / 2 + 3.5;
}
function slotNum(s) { return s.num || null; }
function slotGuess(s) {                               // not sure yet, but his reads agree: shown meanwhile
  var keys = Object.keys(s.votes); if (!keys.length) return null;
  var tot = 0; keys.forEach(function (k) { tot += s.votes[k]; });
  keys.sort(function (a, b) { return s.votes[b] - s.votes[a]; });
  var n = keys[0], v = s.votes[n];
  if (!(v >= 1.5 || (v >= 0.9 && s.best[n] >= 0.93)) || v < 0.7 * tot) return null;
  // (a teammate's number, or a teammate read as it more: not his)
  return slots.some(function (o) { return o !== s && o.team === s.team && (o.num === n || (!o.num && (o.votes[n] || 0) > v)); }) ? null : n;
}
var seed = null, manualSeeds = null, ourSlotTeam = null, notSeeds = [];
function trackRead(id) {                              // what this box's own reads say (only when they agree)
  var v = nums[id]; if (!v) return null;
  var top = Object.keys(v.votes).sort(function (a, b) { return v.votes[b] - v.votes[a]; })[0];
  return top && v.votes[top] >= 1.4 ? top : null;
}
function cosD(a, b) { if (!a || !b) return 0.3; var s = 0, na = 0, nb = 0; for (var i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return 1 - s / (Math.sqrt(na * nb) || 1); }
function bind(s, t) {
  if (s.tid != null && s.tid !== t.id) delete boundTo[s.tid];
  if (boundTo[t.id] != null && boundTo[t.id] !== s.k) { var o = slots[boundTo[t.id]]; if (o) o.tid = null; }
  s.tid = t.id; boundTo[t.id] = s.k; s.bad = 0; s.since = frameNo;
}
function unbind(s) { if (s.tid != null) delete boundTo[s.tid]; s.tid = null; }
function newSlot(team, t) {
  var s = { k: slots.length, team: team, tid: null, box: t.box.slice(), c: feetOf(t), last: frameNo, first: frameNo, frames: 0, votes: {}, best: {}, num: null, chk: {},
            emb: t.emb ? t.emb.slice() : null, nEmb: 0, rgb: colorOf[t.id] ? colorOf[t.id].slice() : null, bad: 0, look: {}, near: {} };
  avgInto(s.look, lookOf[t.id], 1);
  slots.push(s); bind(s, t);
  return s;
}
function swapBound(a, b) {                            // two places trade boxes (the tracker swapped the two players)
  var ta = a.tid, tb = b.tid;
  unbind(a); unbind(b);
  if (tb != null) { a.tid = tb; boundTo[tb] = a.k; }
  if (ta != null) { b.tid = ta; boundTo[ta] = b.k; }
  a.since = b.since = frameNo;
  hist.swaps.push([lastT, a.k, b.k]);
}
var nowLook = {};                                     // (this frame's look of each box)
function updateSlots(live, rgbNow, img, lb) {
  var here = {}, gap;
  live.forEach(function (t) {
    here[t.id] = t;
    var d = describe(img, lb, t); nowLook[t.id] = d;
    // (a marked referee: where he is now, so a new box of his after a crossing is his too)
    if (!notPlayer[t.id] && boundTo[t.id] == null && (t.hits || 0) <= fps && nearNotPlayer(t)) notPlayer[t.id] = true;
    if (notPlayer[t.id]) { var np = notPlayerAt.filter(function (q) { return q.id === t.id; })[0]; if (!np) notPlayerAt.push(np = { id: t.id }); np.t = lastT; np.box = t.box.slice(); }
    if (t.det && t.det.clean) { var m = lookOf[t.id] || (lookOf[t.id] = {}); avgInto(m, d, m.torso ? 0.15 : 1); }
  });
  if (frameNo % Math.max(1, Math.round(fps)) === 0) learnTeams();
  var exists = {}; tracker.tracks.forEach(function (t) { exists[t.id] = t; });
  // 1. each place keeps its box while the tracker still has it (a frame or two unseen behind someone is fine) --
  //    unless that box turns out not to be one of his team's players (a referee, someone off the court, the other team)
  slots.forEach(function (s2) {
    if (s2.tid == null) return;
    var t = exists[s2.tid];
    if (!t || frameNo - s2.last > fps * 1.5) { unbind(s2); return; }
    if (!here[s2.tid]) return;
    if (t.off && !nearOut(t)) { unbind(s2); return; }
    var pl = t.det && t.det.clean ? playerOf(t) : s2.team, now = nowLook[t.id];
    // this frame's jersey, standing clear of everyone: clearly the other team's, or nobody's (a referee, a coach)
    if (t.det && t.det.clean && now && now.torso && teamLab.A && teamLab.B) {
      var dOwn = dLab(now.torso.lab, teamLab[s2.team].lab), dOth = dLab(now.torso.lab, teamLab[s2.team === "A" ? "B" : "A"].lab);
      if (dOth < 0.5 * dOwn && dOwn > accept(s2.team)) s2.bad += 1;
      else if (dOwn > 2 * accept(s2.team)) s2.bad += 0.5;
      else s2.bad = Math.max(0, s2.bad - 0.5);
    }
    if (pl == null && (teamNow[t.id] === "ref" || isRef(t))) s2.bad += 1;
    if (s2.bad >= 3) { unbind(s2); s2.bad = 0; }
  });
  // 2. the boxes without a place, each to his team's best free place: near where that player was last seen (for the
  //    time since), looking like him (head, legs, height, jersey), with his number when it's been read
  var cands = live.filter(function (t) {
    if (boundTo[t.id] != null) return false;
    var tm = playerOf(t); if (!tm) return false;
    t.cand = tm;
    return (t.hits || 0) >= 2 && onCourtStrict(t);
  });
  var pairs = [];
  cands.forEach(function (t) {
    var tn = trackRead(t.id), fc = feetOf(t), h = Math.max(20, t.box[3] - t.box[1]), lk = lookOf[t.id] || nowLook[t.id];
    slots.forEach(function (s2) {
      if (s2.tid != null || s2.team !== t.cand) return;
      var sn = slotNum(s2);
      if (sn && tn && sn !== tn) return;                         // another number: never
      gap = (frameNo - s2.last) / fps;
      var d, reach;
      if (fc && s2.c) { d = Math.hypot(fc[0] - s2.c[0], fc[1] - s2.c[1]); reach = 5 + 15 * gap; }
      else { d = Math.hypot((t.box[0] + t.box[2]) / 2 - (s2.box[0] + s2.box[2]) / 2, t.box[3] - s2.box[3]) / h * 6; reach = 9 + 15 * gap; }
      var same = sn && tn && sn === tn;
      if (!same && d > reach) return;
      var cost = d / Math.max(1, reach) + 0.6 * cosD(s2.emb, t.emb) + lookD(s2.look, lk) / 30 + Math.min(1, gap / 20) * 0.3 - (same ? 5 : 0);
      pairs.push([cost, t, s2]);
    });
  });
  pairs.sort(function (a, b) { return a[0] - b[0]; });
  var usedT = {};
  pairs.forEach(function (p) { if (usedT[p[1].id] || p[2].tid != null) return; usedT[p[1].id] = 1; bind(p[2], p[1]); });
  // 3. someone new: a place of his own, when his team has room (five on the floor at most) and he's been seen a moment
  cands.forEach(function (t) {
    if (usedT[t.id] || boundTo[t.id] != null || (t.hits || 0) < Math.max(3, fps * 0.4)) return;
    var act = slots.filter(function (s2) { return s2.team === t.cand && (s2.tid != null || frameNo - s2.last < fps * 4); }).length;
    if (act < 5) newSlot(t.cand, t);
  });
  // 4. crossings: two teammates close together, then apart again. The tracker may have swapped them: whichever way
  //    round looks more like the two players (head, legs, height) -- and is where each was heading -- is kept.
  var bound = slots.filter(function (s2) { return s2.tid != null && here[s2.tid]; });
  for (var i = 0; i < bound.length; i++) for (var j = i + 1; j < bound.length; j++) {
    var a = bound[i], b = bound[j]; if (a.team !== b.team) continue;
    var ta = here[a.tid], tb = here[b.tid], close = BAFilmTrack.iou(ta.box, tb.box) > 0.05 ||
      Math.hypot((ta.box[0] + ta.box[2]) / 2 - (tb.box[0] + tb.box[2]) / 2, ta.box[3] - tb.box[3]) < 0.6 * Math.max(ta.box[2] - ta.box[0], tb.box[2] - tb.box[0]);
    var key = b.k;
    if (close) { a.near[key] = frameNo; b.near[a.k] = frameNo; continue; }
    if (a.near[key] == null) continue;
    if (frameNo - a.near[key] < 2) continue;                    // (apart for two frames: each one's look is his own again)
    delete a.near[key]; delete b.near[a.k];
    var la = nowLook[ta.id], lb2 = nowLook[tb.id];
    if (!la || !lb2 || !ta.det || !tb.det || !ta.det.clean || !tb.det.clean) continue;
    var keep = lookD(a.look, la) + lookD(b.look, lb2), swap = lookD(a.look, lb2) + lookD(b.look, la);
    var na = slotNum(a), nb = slotNum(b), ra = trackRead(ta.id), rb = trackRead(tb.id);
    if ((na && rb === na) || (nb && ra === nb)) swap -= 100;   // (a number read since says so)
    if (swap < 0.72 * keep && keep - swap > 6) swapBound(a, b);
  }
  // 5. each placed player: where he is, how he looks (learned only while he stands clear of everyone)
  slots.forEach(function (s2) {
    if (s2.tid == null || !here[s2.tid]) return;
    var t = here[s2.tid];
    s2.box = t.box.slice(); s2.c = feetOf(t) || s2.c; s2.last = frameNo; s2.frames++;
    var clean = t.det && t.det.clean && !Object.keys(s2.near).some(function (k) { return frameNo - s2.near[k] < 2; });
    if (clean) {
      if (t.emb) { if (!s2.emb) s2.emb = t.emb.slice(); else for (var i2 = 0; i2 < s2.emb.length; i2++) s2.emb[i2] = 0.92 * s2.emb[i2] + 0.08 * t.emb[i2]; s2.nEmb++; }
      avgInto(s2.look, nowLook[t.id], frameNo - s2.first < fps * 3 ? 0.25 : 0.06);
    }
    var c = rgbNow[t.id]; if (c) s2.rgb = s2.rgb ? [0.9 * s2.rgb[0] + 0.1 * c[0], 0.9 * s2.rgb[1] + 0.1 * c[1], 0.9 * s2.rgb[2] + 0.1 * c[2]] : c.slice();
  });
  // 6. the record for the clean-up at the end: each place's box this frame (and his look), on the court or not
  var rec = [];
  slots.forEach(function (s2) {
    if (s2.tid == null || !here[s2.tid]) return;
    var t = here[s2.tid], d = nowLook[t.id], fc = feetOf(t);
    rec.push([s2.k, t.id, d && d.torso && t.det && t.det.clean ? d.torso.lab.map(Math.round).concat([Math.round(d.torso.sd)]) : null, fc ? (onCourtShow(t) ? 1 : 0) : -1]);
  });
  hist.frames.push([lastT, rec]);
}
var hist = { frames: [], reads: [], swaps: [] };
// a jersey read for the box in a place: the place's number, voted
function slotRead(s, reads, live) {
  if (!reads.length) return;
  if (s.manual) { reads.forEach(function (r) { hist.reads.push([lastT, s.k, s.tid, r[0], 0]); }); return; }   // (named by the coach: his)
  var ok = isOurs(s.team) && allowNums ? allowNums : null;
  reads = reads.filter(function (r) { return !ok || ok.indexOf(r[0]) >= 0; });
  if (!reads.length) return;
  reads.forEach(function (r) { hist.reads.push([lastT, s.k, s.tid, r[0], Math.round(r[1] * 100) / 100]); });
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
      swapBound(s, other);
    } else if (other && t) {                           // he's that player, back (in this place by mistake): to his own place
      unbind(s); bind(other, t);
    } else if (t && s.frames < fps * 20) { s.num = n1; s.votes = {}; s.votes[n1] = 3; }    // (the first read was wrong)
    else if (t) { unbind(s); var ns = newSlot(s.team, t); ns.num = n1; ns.votes[n1] = 3; }  // a substitute who came on in his place
    return;
  }
  reads.forEach(function (r) { s.votes[r[0]] = (s.votes[r[0]] || 0) + r[1]; s.best[r[0]] = Math.max(s.best[r[0]] || 0, r[1]); });
  var keys = Object.keys(s.votes), tot = keys.reduce(function (a, k) { return a + s.votes[k]; }, 0);
  keys.sort(function (a, b) { return s.votes[b] - s.votes[a]; });
  var top = keys[0];
  if (!top || s.votes[top] < 2.2 || s.votes[top] < 0.65 * tot) return;
  // a number another place of his team has already: one player. Back in that place (the longer one) if it's free.
  var dup = slots.filter(function (o) { return o !== s && o.team === s.team && o.num === top; })[0];
  if (dup) {
    // (a number already his on the floor is never taken by someone else: an unsure read stays unread)
    if (dup.tid != null && live.some(function (x) { return x.id === dup.tid && onCourtStrict(x); })) { delete s.votes[top]; return; }
    if (dup.tid == null && s.tid != null) {
      var tl = live.filter(function (x) { return x.id === s.tid; })[0];
      if (tl) { unbind(s); bind(dup, tl); s.mergeInto = SLOT0 + dup.k; s.votes = {}; return; }
    }
    if ((dup.votes[top] || 0) >= s.votes[top]) { delete s.votes[top]; return; }
    dup.num = null; dup.votes = {};
  }
  s.num = top;
}
function isOurs(tm) {                                  // the team whose roster we were given: its numbers, else its jersey colour
  if (ourSlotTeam) return ourSlotTeam === tm;          // (the coach named our starters on the calibration frame)
  if (allowNums && allowNums.length) {
    var hit = { A: 0, B: 0 };
    slots.forEach(function (s2) { var n = s2.num || slotGuess(s2); if (n && allowNums.indexOf(n) >= 0) hit[s2.team]++; });
    if (hit.A !== hit.B && Math.max(hit.A, hit.B) >= 2) return (hit.A > hit.B ? "A" : "B") === tm;
  }
  if (!ourRGB || !teamLab.A || !teamLab.B) return false;
  var o = lab(ourRGB);
  return (dLab(o, teamLab.A.lab) <= dLab(o, teamLab.B.lab) ? "A" : "B") === tm;
}

// ------------------------------------------------------------------ the clean-up at the end (the whole film known)
// Like a person going back over the film: each stretch a box spent in a place is looked at as a whole.
//  - a stretch whose jersey isn't the team's (a referee, a coach who stepped on) or that was mostly off the court: out
//  - each place's number: what all its stretches' reads say, one number a player on each team
//  - a stretch whose own reads say it's another player of his team (the tracker swapped them, and the swap wasn't
//    caught while tracking): moved to that player's place, when that place is free then -- or the two traded back
// The page applies it to every saved frame, so a saved film shows the cleaned-up tracking.
function cleanUp() {
  var segs = [], open = {}, gapT = 1.2;
  hist.frames.forEach(function (fr) {
    var t = fr[0], seen = {};
    fr[1].forEach(function (e) {
      var k = e[0], s = open[k];
      if (!s || s.tid !== e[1] || t - s.t1 > gapT) { s = open[k] = { k: k, tid: e[1], t0: t, t1: t, n: 0, on: 0, onN: 0, col: [], reads: {} }; segs.push(s); }
      s.t1 = t; s.n++; seen[k] = 1;
      if (e[2]) s.col.push(e[2]);
      if (e[3] >= 0) { s.onN++; if (e[3] === 1) s.on++; }
    });
  });
  // swaps made while tracking change a place's box: a new stretch from that moment
  hist.reads.forEach(function (r) {
    var s = segs.filter(function (x) { return x.k === r[1] && x.tid === r[2] && r[0] >= x.t0 - 0.01 && r[0] <= x.t1 + 0.01; })[0];
    if (s) s.reads[r[3]] = (s.reads[r[3]] || 0) + r[4];
  });
  var teamOfK = {}; slots.forEach(function (s2) { teamOfK[s2.k] = s2.team; });
  var med = function (arr) { var v = arr.slice().sort(function (a, b) { return a - b; }); return v[v.length >> 1]; };
  segs.forEach(function (s) {
    s.team = teamOfK[s.k];
    if (s.col.length) s.lab = [0, 1, 2].map(function (i) { return med(s.col.map(function (c) { return c[i]; })); }), s.sd = med(s.col.map(function (c) { return c[3]; }));
  });
  // each team's jersey, from its long stretches
  var proto = {};
  ["A", "B"].forEach(function (tm) {
    var L = segs.filter(function (s) { return s.team === tm && s.lab && s.n >= 3; });
    if (L.length < 2) return;
    var w = []; L.forEach(function (s) { for (var i = 0; i < Math.min(30, s.n); i++) w.push(s); });
    proto[tm] = { lab: [0, 1, 2].map(function (i) { return med(w.map(function (s) { return s.lab[i]; })); }), sd: med(w.map(function (s) { return s.sd; })) };
    var ds = L.map(function (s) { return dLab(s.lab, proto[tm].lab); });
    proto[tm].spread = med(ds);
  });
  var drop = [], moves = [];
  segs.forEach(function (s) {
    var p = proto[s.team], q = proto[s.team === "A" ? "B" : "A"];
    var off = s.onN >= 3 && s.on / s.onN < 0.4;
    var bad = false;
    if (p && s.lab && s.col.length >= 2) {
      var d = dLab(s.lab, p.lab) + Math.max(0, s.sd - p.sd - 12) * 0.8, dq = q ? dLab(s.lab, q.lab) : 1e9;
      bad = d > Math.max(18, 2.8 * (p.spread || 8)) && (d > 0.75 * dq || d > 3.5 * Math.max(6, p.spread || 8));
      if (dq < 0.55 * d && d > Math.max(14, 2 * (p.spread || 8))) s.wrongTeam = true;
    }
    if (off || bad) { s.dead = true; drop.push([SLOT0 + s.k, s.t0, s.t1]); }
  });
  // each place's number: its stretches' reads together, one place per number on a team (the place read as it most)
  var votes = {};
  segs.forEach(function (s) { if (s.dead) return; var v = votes[s.k] || (votes[s.k] = {}); Object.keys(s.reads).forEach(function (n) { v[n] = (v[n] || 0) + s.reads[n]; }); });
  var final = {}, taken = { A: {}, B: {} }, cl = [];
  slots.forEach(function (s2) { if (s2.manual && s2.num) { final[s2.k] = s2.num; taken[s2.team][s2.num] = s2.k; } });   // (named by the coach)
  Object.keys(votes).forEach(function (k) { Object.keys(votes[k]).forEach(function (n) { cl.push([votes[k][n], +k, n]); }); });
  cl.sort(function (a, b) { return b[0] - a[0]; });
  cl.forEach(function (c) {
    var k = c[1], n = c[2], tm = teamOfK[k]; if (final[k] || taken[tm][n] != null) return;
    var tot = 0; Object.keys(votes[k]).forEach(function (x) { tot += votes[k][x]; });
    if (c[0] >= 1.4 && c[0] >= 0.5 * tot) { final[k] = n; taken[tm][n] = k; }
  });
  slots.forEach(function (s2) { if (s2.num && !final[s2.k] && taken[s2.team][s2.num] == null) { final[s2.k] = s2.num; taken[s2.team][s2.num] = s2.k; } });
  // stretches that read as another player of the team: to his place (free then), or the two trade
  segs.forEach(function (s) {
    if (s.dead) return;
    var keys = Object.keys(s.reads); if (!keys.length) return;
    keys.sort(function (a, b) { return s.reads[b] - s.reads[a]; });
    var n = keys[0], v = s.reads[n], tot = 0; keys.forEach(function (x) { tot += s.reads[x]; });
    if (!(v >= 1.4 || (v >= 0.95 && v === tot)) || v < 0.7 * tot || final[s.k] === n) return;
    var to = taken[s.team][n]; if (to == null || to === s.k) return;
    var clash = segs.filter(function (x) { return !x.dead && x.k === to && x.t0 <= s.t1 && x.t1 >= s.t0; });
    if (!clash.length) { moves.push([SLOT0 + s.k, s.t0, s.t1, SLOT0 + to]); s.k = to; return; }
    if (clash.length === 1) {
      var x = clash[0], xr = x.reads[final[s.k]] || 0, xo = 0; Object.keys(x.reads).forEach(function (y) { if (y !== final[s.k]) xo += x.reads[y]; });
      if (xr >= xo && Math.abs(x.t0 - s.t0) < 1.5 && Math.abs(x.t1 - s.t1) < 1.5) {
        var t0 = Math.min(s.t0, x.t0), t1 = Math.max(s.t1, x.t1);
        moves.push([SLOT0 + s.k, t0, t1, SLOT0 + to, SLOT0 + to, SLOT0 + s.k]);   // (a trade: both ways at once)
        var kk = s.k; s.k = to; x.k = kk;
      }
    }
  });
  return { drop: drop, moves: moves, nums: final, segs: segs.length, dropped: drop.length };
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
  var rd = people.filter(function (p) { return p.team !== "ref" && (p.box[3] - p.box[1]) >= 34; });
  try { (await netRead(bm, rd.map(function (p) { return p.box; }))).forEach(function (r, k) { rd[k].dist = r[2]; if (r[0] && r[1] >= 0.55) { rd[k].num = r[0]; rd[k].conf = r[1]; } }); } catch (e) {}
  if (ocrDet) for (var i = 0; i < people.length; i++) {
    var p = people[i]; if (p.team === "ref" || (p.box[3] - p.box[1]) < 34) continue;
    try {
      var r = await readNumber(bm, { box: p.box }); r.sort(function (a, b) { return b[1] - a[1]; });
      // (the text reader's answer only if ours doesn't rule it out: it reads a thin "11" as "1", a soft "11" as "8")
      if (r[0] && p.dist && !((p.dist[r[0][0]] || 0) >= 0.02)) r = [];
      if (r[0] && (!p.num || (r[0][0] !== p.num && r[0][1] >= 0.9 && p.conf < 0.75))) { p.num = r[0][0]; p.conf = r[0][1]; }
      else if (r[0] && r[0][0] === p.num) p.conf = Math.min(1, p.conf + 0.15);
    } catch (e) {}
  }
  bm.close(); floor = keepFloor;
  post({ type: "probe", ocr: self.BA_OCRDBG ? self.BA_OCRDBG.splice(0) : null, people: people.map(function (p) { return { box: p.box.map(Math.round), team: p.team || "x", num: p.num || null, conf: p.conf || 0, rgb: p.rgb ? p.rgb.map(Math.round) : null }; }), colors: colors });
}

// ------------------------------------------------------------------ the jersey-number reader (our own model)
// A small network trained only on jersey numbers (thousands of fonts, colours, folds, arms in the way, blur and
// TV compression): it looks at the chest of a player's box -- 40x40 grey -- and says how sure it is that there's a
// number there, which first digit and which second. Much surer than a general text reader on a small, soft number,
// and cheap enough to read every clean player every few frames.
var numNet = null, netCv = null, netCx = null, netStat = { calls: 0, boxes: 0, reads: 0, log: [] };
var NET_VIEWS = [[0.42, 0.32], [0.38, 0.28], [0.38, 0.37]];
function netDecode(p, o) {                            // 23 numbers -> [[number, sureness]...], and how sure "no number"
  var pc0 = p[o], pc1 = p[o + 1], pc2 = p[o + 2], out = {};
  for (var a = 0; a < 10; a++) {
    out[String(a)] = pc1 * p[o + 3 + a];
    for (var b = 0; b < 10; b++) { if (a === 0 && b !== 0) continue; out["" + a + b] = pc2 * p[o + 3 + a] * p[o + 13 + b]; }
  }
  return { none: pc0, nums: out };
}
async function netRead(bm, boxes, allow) {
  if (!numNet || !boxes.length) return [];
  var V = NET_VIEWS.length, N = boxes.length * V, x = new Float32Array(N * 2304);
  if (!netCv) { netCv = new OffscreenCanvas(48, 48); netCx = netCv.getContext("2d", { willReadFrequently: true }); netCx.imageSmoothingEnabled = true; netCx.imageSmoothingQuality = "high"; }
  for (var i = 0; i < boxes.length; i++) {
    var b = boxes[i], h = b[3] - b[1], cx = (b[0] + b[2]) / 2;
    for (var v = 0; v < V; v++) {
      var S = NET_VIEWS[v][0] * h, cy = b[1] + NET_VIEWS[v][1] * h;
      netCx.fillStyle = "#777"; netCx.fillRect(0, 0, 48, 48);
      netCx.drawImage(bm, cx - S / 2, cy - S / 2, S, S, 0, 0, 48, 48);
      var d = netCx.getImageData(0, 0, 48, 48).data, base = (i * V + v) * 2304;
      for (var q = 0, j = 0; q < 2304; q++, j += 4) x[base + q] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    }
  }
  var o = await numNet.run({ x: new ort.Tensor("float32", x, [N, 1, 48, 48]) });
  var p = o[numNet.outputNames[0]].data, res = [];
  for (i = 0; i < boxes.length; i++) {
    var sum = {}, none = 0;
    for (v = 0; v < V; v++) {
      var dv = netDecode(p, (i * V + v) * 23); none += dv.none / V;
      for (var k in dv.nums) sum[k] = (sum[k] || 0) + dv.nums[k] / V;
    }
    var best = null, bp = 0;
    for (k in sum) if ((!allow || allow.indexOf(k) >= 0) && sum[k] > bp) { bp = sum[k]; best = k; }
    // (among the numbers allowed -- his team's roster -- the surest, as sure as it is of all the numbers there are)
    res.push(best && bp > none ? [best, bp, sum] : [null, 0, sum]);
  }
  return res;
}

// (tracked with the court found by itself: everyone who was one of the ten, a track each, his team and number known)
async function autoFinish() {
  var pics = {}, tracks = auto.ten.all().filter(function (q) { return (q.wasTeam || q.team) && q.hits >= 8; }).map(function (q) {
    var tm = q.wasTeam || q.team, n = q.pinned || q.numWas, nm = {}; if (n) nm[n] = 99;
    return { id: SLOT0 + q.id, slot: q.id, team: tm, hits: q.hits, nEmb: 0, emb: null, num: n ? nm : null, off: 0, manual: !!q.pinned, rosterId: q.rosterId || null, playerName: q.playerName || null, rgb: teamRGB[tm] ? teamRGB[tm].map(Math.round) : null, mergeInto: null };
  });
  for (var id in thumbs) { try { pics[id] = await thumbs[id].canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }); } catch (e) {} }
  post({ type: "done", tracks: tracks, thumbs: pics, colors: teamColor, fix: null, teamRGB: teamRGB });
}
// one still picture: where the court is in it (the Film Room's calibration step). -> the picture -> court feet, or null
async function findCourt(m) {
  var bm = m.bitmap, W = bm.width, lb = letterbox(bm), out = await det.run({ images: toTensor(lb.img) }), ppl = decode(out[det.outputNames[0]], lb, W, bm.height, "det").people;
  var fd = new BAFilmFind.Finder(m.dims), got = fd.step(findLines(bm, ppl), true, null), k = BAFilmFind.W / W, I = got && BAFilmFind.inv(got.H);
  bm.close();
  post({ type: "courtfound", s: got ? got.s : 0, H: I ? [I[0] * k, I[1] * k, I[2], I[3] * k, I[4] * k, I[5], I[6] * k, I[7] * k, I[8]] : null });
}
async function finish() {
  if (auto) return autoFinish();
  var tracks = tracker.all().map(function (t) {
    var v = nums[t.id];
    return { id: t.id, start: t.start, last: t.last, hits: t.hits, nEmb: t.nEmb, emb: t.emb ? t.emb.map(function (v2) { return Math.round(v2 * 1000) / 1000; }) : null,
      num: lockId[t.id] ? (function (o) { o[lockId[t.id]] = 99; return o; })({}) : v ? v.votes : null, off: t.offR != null ? Math.round(t.offR * 100) / 100 : null, rgb: colorOf[t.id] ? colorOf[t.id].map(Math.round) : null };
  });
  var fix = cleanUp();
  // the ten (and any substitutes): one track each, its team and its number known
  slots.forEach(function (s2) {
    if (s2.frames < 2) return;
    var n0 = fix.nums[s2.k] || s2.num, nm = {}; if (n0) nm[n0] = 99;
    tracks.push({ id: SLOT0 + s2.k, slot: s2.k, team: s2.team, hits: s2.frames, nEmb: s2.nEmb, emb: s2.emb ? s2.emb.map(function (v2) { return Math.round(v2 * 1000) / 1000; }) : null,
                  num: n0 ? nm : (Object.keys(s2.votes).length ? s2.votes : null), off: 0, manual: !!s2.manual, rosterId: s2.rosterId || null, playerName: s2.playerName || null, ours: ourSlotTeam ? s2.team === ourSlotTeam : undefined, rgb: s2.rgb ? s2.rgb.map(Math.round) : null, mergeInto: s2.mergeInto || null });
  });
  tracks.forEach(function (t) { if (t.slot == null && teamNow[t.id]) t.team0 = teamNow[t.id]; });
  var pics = {};
  for (var id in thumbs) {
    try { pics[id] = await thumbs[id].canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }); } catch (e) {}
  }
  post({ type: "done", tracks: tracks, thumbs: pics, colors: teamColor, fix: fix, teamRGB: teamRGB });
}

var chain = Promise.resolve();
self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type === "ease") { EASE = m.level; return; }
  if (m.type === "frame" && auto && !LV && FILM.pool.length) try { lookAhead(m); } catch (er) { m.found = m.lb = null; }
  chain = chain.then(function () {
    if (m.type === "paths") { PATHS = []; m.port.onmessage = function (e) { var d = e.data; PATHS = PATHS.filter(function (p) { return p.t < d.from - 0.001 && d.from - p.t < 2.5; }).concat(d.path); }; return; }
    if (m.type === "initlive") return initLive(m).catch(function (err) { post({ type: "error", where: "init", text: String(err && err.message || err) }); });
    if (m.type === "init") return init(m).catch(function (err) { post({ type: "error", where: "init", text: String(err && err.message || err) }); });
    if (m.type === "roi") { roi = m.poly || null; return; }
    if (m.type === "court") {
      var cc = m.H ? { H: m.H.slice(), L: m.L, W: m.W, fixed: !!m.fixed, lost: false, t: m.t || 0 } : null;
      if (cc && m.later) { courtAt = cc; court = null; } else court = cc;
      return;
    }
    if (m.type === "seed") { seed = m.people && m.people.length ? { t: m.t || 0, people: m.people } : null; return; }
    if (m.type === "notPlayers") { notSeeds = (m.people || []).map(function (a) { return { box: (a.box || []).slice(), t: a.t || 0 }; }); notPlayerAt = notSeeds.slice(); return; }
    if (m.type === "manualAssignments") { manualSeeds = m.people && m.people.length ? { t: m.t || 0, people: m.people.map(function (a) { return Object.assign({}, a, { box: (a.box || []).slice(), applied: false }); }) } : null; return; }
    if (m.type === "roster") { allowNums = m.nums && m.nums.length ? m.nums.map(String) : null; ourRGB = m.rgb || null; return; }
    if (m.type === "probe") return probe(m).catch(function (err) { post({ type: "probe", error: String(err && err.message || err), people: [] }); try { m.bitmap.close(); } catch (e2) {} });
    if (m.type === "dbg") { self.BA_DBG = true; if (m.ocr) self.BA_OCRDBG = []; return; }
    if (m.type === "auto") { if (m.on === false) auto = null; else autoStart(m); return; }
    if (m.type === "rosters") { if (auto) auto.ten.rosters = m.nums || null; return; }
    if (m.type === "frame") return (LV && auto ? liveFrame(m) : auto ? autoFrame(m) : frame(m)).catch(function (err) { if (auto && auto.wait) { post({ type: "error", where: "frame", i: auto.wait.m.i, text: "between" }); auto.wait = null; } post({ type: "error", where: "frame", i: m.i, text: String(err && err.message || err) }); try { m.bitmap.close(); } catch (e2) {} });
    if (m.type === "findcourt") return findCourt(m).catch(function (err) { post({ type: "courtfound", H: null, error: String(err && err.message || err) }); });
    if (m.type === "finish") return finish();
    if (m.type === "reset") { tracker = new BAFilmTrack.Tracker({ fps: m.fps || fps }); balls = new BAFilmTrack.BallTracker(m.fps || fps); prevGray = null; thumbs = {}; frameNo = 0;
      ourSlotTeam = null; nums = {}; colorOf = {}; teamNow = {}; teamColor = {}; lastTeams = 0; lastT = null; floor = null; teamCenters = {}; lockId = {}; lockNum = {}; lockSeen = {}; slots = []; boundTo = {}; teamRGB = {}; courtAt = null; hist = { frames: [], reads: [], swaps: [] }; lookOf = {}; teamLab = {}; teamSpread = {}; manualSeeds = null; seed = null; notSeeds = []; notPlayer = {}; notPlayerAt = []; LV = null; if (m.live) liveReset(); if (m.auto) autoStart(m); else auto = null; return; }
  });
};
