/* Bradley Video Tracking Software: the ball finder, in a worker of its own (film-worker.js starts it).

   The ball is ten pixels wide in a game picture: the player finder, which sees the picture at 640 across, hardly ever has it. This
   one (models/ball-2.onnx, our own small net) looks at 1280 across, at the rows between the far stands and the bottom of the picture,
   beside the tracking and never in its way: a picture is only sent when this worker is free.

   in:  { type: "init", ortBase, model }                 { type: "run", id, bm (ImageBitmap), top: how much of the picture's top to leave out, 0..1 }
   out: { type: "ready", ms }  { type: "failed", text }  { type: "found", id, hits: [[x, y, score]] (the picture's own pixels), ms } */
"use strict";
var S = null, cv = null, cx = null, chain = Promise.resolve();
async function init(m) {
  self.importScripts(m.ortBase + "ort.webgpu.min.js");
  ort.env.wasm.wasmPaths = m.ortBase; ort.env.logLevel = "error"; ort.env.wasm.numThreads = 1;
  S = await ort.InferenceSession.create(m.model, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  var t = performance.now(); await S.run({ x: new ort.Tensor("float32", new Float32Array(3 * 1280 * 448), [1, 3, 448, 1280]) });
  self.postMessage({ type: "ready", ms: Math.round(performance.now() - t) });
}
async function run(m) {
  var t0 = performance.now(), bm = m.bm, W = bm.width, H = bm.height, w = 1280, h = Math.min(960, Math.round(1280 * H / W / 32) * 32), k = W / w, kh = H / h, y0 = Math.max(0, Math.min(h - 256, Math.floor((m.top || 0) * h / 32) * 32)), n = w * (h - y0);
  if (!cv || cv.height !== h) { cv = new OffscreenCanvas(w, h); cx = cv.getContext("2d", { willReadFrequently: true, alpha: false }); }
  cx.drawImage(bm, 0, 0, w, h); bm.close();
  var d = cx.getImageData(0, y0, w, h - y0).data, x = new Float32Array(3 * n), q8 = 1 / 255;
  for (var i = 0, j = 0; i < n; i++, j += 4) { x[i] = d[j] * q8; x[n + i] = d[j + 1] * q8; x[2 * n + i] = d[j + 2] * q8; }
  var o = (await S.run({ x: new ort.Tensor("float32", x, [1, 3, h - y0, w]) }))[S.outputNames[0]], s = o.data, gw = o.dims[3], gh = o.dims[2], out = [];
  for (var y = 1; y < gh - 1; y++) for (var u = 1; u < gw - 1; u++) {
    var q = y * gw + u, v = s[q]; if (v < 0.25) continue;
    if (v < s[q - 1] || v < s[q + 1] || v < s[q - gw] || v < s[q + gw] || v < s[q - gw - 1] || v < s[q + gw + 1] || v < s[q - gw + 1] || v < s[q + gw - 1]) continue;
    out.push([(u * 4 + 2) * k, (y * 4 + 2 + y0) * kh, v]);
  }
  out.sort(function (a, b) { return b[2] - a[2]; });
  out = out.filter(function (a, i2) { for (var z = 0; z < i2; z++) if (Math.hypot(a[0] - out[z][0], a[1] - out[z][1]) < 14 * k) return false; return true; }).slice(0, 5);
  self.postMessage({ type: "found", id: m.id, hits: out, ms: Math.round(performance.now() - t0) });
}
self.onmessage = function (e) {
  var m = e.data || {};
  chain = chain.then(function () {
    if (m.type === "init") return init(m).catch(function (er) { self.postMessage({ type: "failed", text: String(er && er.message || er) }); });
    if (m.type === "run") return run(m).catch(function () { self.postMessage({ type: "found", id: m.id, hits: [], ms: 0 }); });
  });
};
