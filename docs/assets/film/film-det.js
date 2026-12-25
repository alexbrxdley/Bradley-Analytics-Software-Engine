/* Bradley Video Tracking Software: one player detector, in a worker of its own (film-worker.js starts one or more).

   Live tracking has to keep up with a playing video on any computer, and finding the players is the slow step. So it runs
   beside the tracker, never in its way: the tracker follows the camera and the court on every picture, and each answer from
   here -- a moment old by then -- is placed at the time its picture was taken.

   Which model: the light one trained on basketball (ba-players.onnx, 640 x 384), on the graphics card or the processor. It's timed here,
   on this computer.

   in:  { type: "init", ortBase, models: { sharp, wide, ball }, use: "webgpu" | "wasm" }     { type: "run", id, x, ball }
   out: { type: "ready", backend, model, ms, SW, SH }    { type: "found", id, people: [[x1, y1, x2, y2, score]], balls, ms }  (model pixels) */
"use strict";
var S = null, SW = 640, SH = 384, chain = Promise.resolve();
function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }
async function load(url, use, w, h) {
  var s = await ort.InferenceSession.create(url, { executionProviders: [use], graphOptimizationLevel: "all" }), ts = [];
  for (var i = 0; i < (use === "webgpu" ? 6 : 3); i++) {
    var t = performance.now(), o = await s.run({ images: new ort.Tensor("float32", new Float32Array(3 * w * h), [1, 3, h, w]) });
    await o[s.outputNames[0]].getData(); ts.push(performance.now() - t);
  }
  // (on the processor: its best run. The page is busiest just as the tracker starts, and a time taken then makes a quick computer look slow)
  return { s: s, ms: use === "webgpu" ? med(ts.slice(2)) : Math.min.apply(null, ts), w: w, h: h };
}
async function init(m) {
  self.importScripts(m.ortBase + "ort.webgpu.min.js");
  ort.env.wasm.wasmPaths = m.ortBase; ort.env.logLevel = "error";
  // (in the engine room -- engine.html -- several cores share one look; always some left over for the video and the page. In the Film
  // Room the pictures are shared out instead, a core each)
  ort.env.wasm.numThreads = self.crossOriginIsolated && !m.film ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) * 0.6))) : 1;
  var r = null, name = "light";
  if (m.film) { r = await load(m.film === "sharp" ? m.models.sharp : m.models.wide, m.use, m.film === "sharp" ? 1024 : m.w || 640, m.film === "sharp" ? 576 : m.h || 384); name = m.film; }
  else if (m.use === "webgpu") {
    if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error("no graphics card");
    // (one model everywhere: the light one, trained on basketball. Tested against the big one it finds more of the players, in an
    // eighth of the time, and the graphics card has the page and the playing video to draw as well)
    r = await load(m.models.wide, "webgpu", m.w || 640, m.h || 384); name = "light";
  } else {
    // (sharp enough to tell ten men apart at 640 across; a computer that would need too long for that looks at a smaller picture, with
    // a finder taught at that size)
    r = await load(m.models.wide, "wasm", m.w || 640, m.h || 384);
    if (m.models.small && r.ms > (ort.env.wasm.numThreads > 1 ? 190 : 260)) { try { var q = await load(m.models.small, "wasm", 448, 256); try { await r.s.release(); } catch (e) {} r = q; name = "small"; } catch (e) {} }
  }
  S = r.s; SW = r.w; SH = r.h;
  self.postMessage({ type: "ready", backend: m.use, model: name, ms: Math.round(r.ms), SW: SW, SH: SH, threads: ort.env.wasm.numThreads });
}
function iou(a, b) { var ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), iy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); if (ix <= 0 || iy <= 0) return 0; var i = ix * iy; return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i); }
function nms(L, thr) { L.sort(function (a, b) { return b[4] - a[4]; }); var o = []; L.forEach(function (d) { for (var i = 0; i < o.length; i++) if (iou(o[i], d) > thr) return; o.push(d); }); return o; }
async function run(m) {
  var t0 = performance.now(), out = await S.run({ images: new ort.Tensor("float32", m.x, [1, 3, m.h || SH, SW]) }), o = out[S.outputNames[0]], d = await o.getData(), N = o.dims[2], P = [], B = [];
  for (var i = 0; i < N; i++) {
    var sp = d[4 * N + i], sb = d[36 * N + i];
    if (sp < 0.1 && sb < 0.06) continue;
    var x = d[i], y = d[N + i] + (m.y0 || 0), w = d[2 * N + i], h = d[3 * N + i], q = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
    if (sp >= 0.1) P.push(q.concat(sp));
    if (sb >= 0.06 && w < SW * 0.08) B.push(q.concat(sb));
  }
  self.postMessage({ type: "found", id: m.id, people: nms(P, 0.6).slice(0, 80), balls: nms(B, 0.4).slice(0, 5), ms: Math.round(performance.now() - t0) });
}
self.onmessage = function (e) {
  var m = e.data || {};
  chain = chain.then(function () {
    if (m.type === "init") return init(m).catch(function (er) { self.postMessage({ type: "failed", text: String(er && er.message || er) }); });
    if (m.type === "run") return run(m).catch(function (er) { self.postMessage({ type: "found", id: m.id, people: null, balls: [], text: String(er && er.message || er) }); });
  });
};
