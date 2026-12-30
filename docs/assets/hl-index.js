/* The Highlight Index: every NBA highlight video cut into its single plays, each play matched to the play-by-play.

   It is the base the rest stands on: the app's stories (one play per story), the Reel Generator (a player's plays),
   and the tracking (only the live action, never the replays).

   How a video is indexed (on a computer, assets/../indexer.html): the video plays in YouTube's own player on the page
   (muted, at double speed); the page's tab is shared with the page itself (Chrome / Edge: "Share this tab"), and only
   the player's rectangle is read. Nothing is downloaded or kept but numbers: where each play starts and ends.

   1. Cuts. Every picture is shrunk to 96x54; a camera cut is a big jump in the pixels and in the colours at once.
   2. The score bug. The strip along the bottom that doesn't change while everything else does is the broadcast's
      score bug: found by itself (any network's bug, wherever it sits), and from then on each picture says whether
      the bug is on screen (the game camera) or not (a replay, a slow-motion angle, a crowd shot).
   3. Reading the bug. Right before and right after every cut, and every few seconds in between, the bug is read
      (Tesseract, in the browser): the period and the game clock (and the score, when it reads cleanly).
   4. Plays. A new play starts where the game camera comes back with a clock that has jumped ahead -- the editor cut
      to a later moment of the game. Close-ups and replays stay with the play they belong to.
   5. Who and what. Each play's period and clock span are looked up in ESPN's play-by-play of the game: the basket
      (or the block, the steal) in that span, with its players, its team, its text and the score after it.

   BAHLIndex.session({ video, crop, clock, onProgress })   -> { stop(), finish(gameId) -> Promise<index> }
       video: a <video> showing the captured tab; crop(): [sx, sy, sw, sh] of the player in it (or null: all of it);
       clock(): the YouTube video's own time (seconds) right now.
   BAHLIndex.get(videoId) -> Promise<index | null>        the index kept for a video (worker: /hlidx/<videoId>)
   BAHLIndex.list()        -> Promise<{ videoId: { g, n, at } }>
   BAHLIndex.save(index)   -> Promise
   index: { vid, g (ESPN game id), dur, plays: [{ s, e, per, clk, ev, k (kind), x (text), tm (team), p: [[espnId, name]], sc: [away, home] }] }
*/
(function () {
  "use strict";
  if (window.BAHLIndex) return;
  var BASE = ((document.currentScript && document.currentScript.src) || "/assets/hl-index.js").replace(/hl-index\.js(\?.*)?$/, "");
  var TESS = BASE + "vendor/tesseract/";

  // ------------------------------------------------------------------ the bug reader (Tesseract, one worker)
  var ocrP = null;
  function ocr() {
    if (ocrP) return ocrP;
    ocrP = new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = TESS + "tesseract.min.js";
      s.onload = function () {
        Tesseract.createWorker("eng", 1, { workerPath: TESS + "worker.min.js", corePath: TESS, langPath: TESS, gzip: true, workerBlobURL: false })
          .then(function (w) {
            return w.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:. " }).then(function () { res(w); });
          }, rej);
      };
      s.onerror = function () { rej(new Error("The bug reader couldn't load.")); };
      document.head.appendChild(s);
    });
    ocrP.catch(function () { ocrP = null; });
    return ocrP;
  }
  // a bug picture made easy to read: around every pixel, the colour most of its neighbourhood has (the panel it sits
  // on, light or dark, whatever the network's colours) -- and each pixel's distance from it: dark text on white
  // everywhere, the big digits solid. Then the bug's lines of text are found (rows crossed by many strokes; the panels'
  // long border lines aren't) and the tallest two are given to the reader, the tallest first.
  var IH = null;
  function prepBug(src, w, h) {
    var g = src.getContext("2d").getImageData(0, 0, w, h).data, n = w * h, a = new Uint8Array(n), i, x, y, b;
    for (i = 0; i < n; i++) a[i] = (g[i * 4] * 77 + g[i * 4 + 1] * 150 + g[i * 4 + 2] * 29) >> 8;
    var W1 = w + 1, sz = 32 * (h + 1) * W1;
    if (!IH || IH.length < sz) IH = new Int32Array(sz);
    var ih = IH, plane = (h + 1) * W1;
    for (b = 0; b < 32; b++) { var o = b * plane; for (x = 0; x <= w; x++) ih[o + x] = 0; }
    for (y = 1; y <= h; y++) {
      for (b = 0; b < 32; b++) ih[b * plane + y * W1] = 0;
      var row = new Int32Array(32);
      for (x = 1; x <= w; x++) {
        row[a[(y - 1) * w + x - 1] >> 3]++;
        for (b = 0; b < 32; b++) { var k = b * plane + y * W1 + x; ih[k] = ih[k - W1] + row[b]; }
      }
    }
    var ry = Math.max(3, Math.round(h * 0.16)), rx = Math.max(6, Math.round(h * 0.35)), ink = new Uint8Array(n), out = document.createElement("canvas");
    out.width = w; out.height = h;
    var oc = out.getContext("2d"), od = oc.createImageData(w, h);
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - ry), y1 = Math.min(h, y + ry + 1);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - rx), x1 = Math.min(w, x + rx + 1), best = 0, bc = -1;
        for (b = 0; b < 32; b++) {
          var P = b * plane, c = ih[P + y1 * W1 + x1] - ih[P + y0 * W1 + x1] - ih[P + y1 * W1 + x0] + ih[P + y0 * W1 + x0];
          if (c > bc) { bc = c; best = b; }
        }
        var d = Math.abs(a[y * w + x] - (best * 8 + 4)), v = 255 - Math.max(0, Math.min(255, (d - 28) * 4)), j = (y * w + x) * 4;
        od.data[j] = od.data[j + 1] = od.data[j + 2] = v; od.data[j + 3] = 255; ink[y * w + x] = v < 128 ? 1 : 0;
      }
    }
    oc.putImageData(od, 0, 0);
    // the lines of text: rows crossed by many strokes
    var bands = [], st = -1;
    for (y = 0; y <= h; y++) {
      var tr = 0; if (y < h) for (x = 1; x < w; x++) if (ink[y * w + x] !== ink[y * w + x - 1]) tr++;
      var on = y < h && tr >= 12;
      if (on && st < 0) st = y;
      if (!on && st >= 0) { if (bands.length && st - bands[bands.length - 1][1] <= 2) bands[bands.length - 1][1] = y - 1; else bands.push([st, y - 1]); st = -1; }
    }
    if (!bands.length) bands = [[0, h - 1]];
    // (the whole block too: a bug of two stacked rows -- the clock on one, the period on the other -- is read as one)
    var whole = [bands[0][0], bands[bands.length - 1][1]];
    bands.sort(function (p, q) { return (q[1] - q[0]) - (p[1] - p[0]); });
    return [whole].concat(bands.slice(0, 2)).map(function (bd) {
      var y0 = Math.max(0, bd[0] - 3), y1 = Math.min(h - 1, bd[1] + 3), lh = y1 - y0 + 1, S2 = lh < 30 ? 3 : 2;
      var big = document.createElement("canvas"); big.width = w * S2; big.height = lh * S2 + 16;
      var bx = big.getContext("2d"); bx.fillStyle = "#fff"; bx.fillRect(0, 0, big.width, big.height); bx.imageSmoothingQuality = "high";
      bx.drawImage(out, 0, y0, w, lh, 0, 8, w * S2, lh * S2);
      return big;
    });
  }
  // "DAL 22 BOS 31 2ND 10:28 12" -> { per: 2, clk: 628, sc: [22, 31] }   (any network: the clock is the anchor)
  function parseBug(text) {
    var t = String(text || "").toUpperCase().replace(/[^A-Z0-9:. ]/g, " ").replace(/\s+/g, " ").trim();
    if (!t) return null;
    // (letters read for digits next to digits)
    t = t.replace(/([A-Z])0(?=[A-Z]|\s|$)/g, "$1O").replace(/(\d)O(?=\d)/g, "$10").replace(/(\d)[IL](?=\d)/g, "$11").replace(/O(?=\d:)/g, "0");
    var m = /(\d{1,2}):([0-5]\d)(?!\d)/.exec(t), clk = null, at = -1, len = 0;
    if (m && +m[1] <= 12) { clk = +m[1] * 60 + +m[2]; at = m.index; len = m[0].length; }
    var per = null, before = at >= 0 ? t.slice(0, at).trim() : t;
    if (at < 0) {                                              // (the last minute: "45.3", right after the period)
      var p2 = /(?:^|\s)(\d)(?:ST|ND|RD|TH)?\s+(\d{1,2})\.(\d)(?!\d)/.exec(t);
      if (p2 && +p2[1] >= 1 && +p2[1] <= 4 && +p2[2] < 60) { per = +p2[1]; clk = +p2[2] + +p2[3] / 10; before = t.slice(0, p2.index); }
    }
    if (clk == null) return null;
    if (per == null) {
      var ot = /(\d)?\s*OT\s*$/.exec(before);
      if (ot) per = 4 + (+ot[1] || 1);
      else {
        var q = /Q\s*([1-4])\s*$/.exec(before) || /([1-4])\s*(?:ST|ND|RD|TH)?\s*(?:QTR|Q)?\s*$/.exec(before);
        if (q) { per = +q[1]; before = before.slice(0, q.index); }
      }
    }
    // (a bug of stacked rows: the period can be anywhere -- "4TH" under the clock -- and each score sits by its team)
    if (per == null || !/(ST|ND|RD|TH|Q|OT)/.test(before)) {
      var g1 = /(?:^|\s|\D)([1-4])\s?(ST|ND|RD|TH)(?![A-Z])/.exec(t) || /(?:^|\s)Q\s?([1-4])(?!\d)/.exec(t) || /(?:^|\s)([1-4])(?:ST|ND|RD|TH)?\s?QTR/.exec(t);
      var g2 = /(?:^|\s)(\d)?\s?OT(?![A-Z])/.exec(t);
      if (g1) per = +g1[1]; else if (g2) per = 4 + (+g2[1] || 1);
    }
    if (per == null && at >= 0) {                                  // ("7:18 ... 4 14": the period, its TH too small to read)
      var after = " " + t.slice(at + len) + " ", lones = after.match(/\s[1-4](?=\s)/g);
      if (lones) per = +lones[lones.length - 1].trim();
    }
    var pairs = [], pr = /(?:^|\s)([A-Z]{2,4})\s+(\d{1,3})(?!\d|:|\.)/g, mm;
    while ((mm = pr.exec(t))) if (!/^(ST|ND|RD|TH|QTR|OT|TO|FOULS?|BONUS)$/.test(mm[1]) && +mm[2] <= 199) pairs.push(+mm[2]);
    var nums = (before.match(/\d{1,3}/g) || []).map(Number).filter(function (n) { return n <= 199; });
    var sc = pairs.length >= 2 ? [pairs[0], pairs[1]] : nums.length >= 2 ? [nums[nums.length - 2], nums[nums.length - 1]] : null;
    if (per && per <= 4 && clk > 720) return null;
    return { per: per, clk: clk, sc: sc, raw: t };
  }

  // ------------------------------------------------------------------ one indexing session
  function session(o) {
    var video = o.video, W = 96, H = 54, BW = 240, BH = 44, stopped = false;
    var sm = document.createElement("canvas"); sm.width = W; sm.height = H; var smx = sm.getContext("2d", { willReadFrequently: true });
    var band = document.createElement("canvas"); band.width = BW; band.height = BH; var bdx = band.getContext("2d", { willReadFrequently: true });
    var S = [], cuts = [], recent = [], prevG = null, prevH = null, lastCut = -9, lastOcrT = -9, box = null, boxAt = 0;
    var jobs = [], busy = false, reads = [], pending = [], dbg = [], rawPlays = null;        // (bug pictures waiting to be read, and what they said)
    var BAND_Y = 0.72;                                             // (the bottom 28% of the picture is where bugs live)
    var bugCv = [mk(), mk()], bugI = 0;
    function mk() { return document.createElement("canvas"); }
    function src() {
      var c = o.crop ? o.crop() : null;
      return c || [0, 0, video.videoWidth, video.videoHeight];
    }
    function hueHist(d) {
      var h = new Float32Array(64), n = 0;
      for (var i = 0; i < d.length; i += 8) { h[((d[i] >> 6) << 4) | ((d[i + 1] >> 6) << 2) | (d[i + 2] >> 6)]++; n++; }
      for (var k = 0; k < 64; k++) h[k] /= n;
      return h;
    }
    function frame() {
      if (stopped || !video.videoWidth) return;
      var c = src(); if (c[2] < 64 || c[3] < 36) return;
      var t = o.clock();
      if (t == null || isNaN(t)) return;
      if (S.length && Math.abs(t - S[S.length - 1].t) < 0.02) return;   // (not playing: nothing new)
      if (o.playing && !o.playing()) return;
      smx.drawImage(video, c[0], c[1], c[2], c[3], 0, 0, W, H);
      var d = smx.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H), floor = 0, fn = 0;
      for (var i = 0, j = 0; i < W * H; i++, j += 4) {
        var R = d[j], G = d[j + 1], B = d[j + 2]; g[i] = (R * 77 + G * 150 + B * 29) >> 8;
        var y = (i / W) | 0;
        if (y > H * 0.3 && y < H * 0.75) {                      // (the floor: hardwood's warm tan)
          fn++;
          var mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          if (mx > 90 && R >= G && G >= B && (mx - mn) > mx * 0.18 && (mx - mn) < mx * 0.75 && R - B > 40) floor++;
        }
      }
      var sum = 0, sq = 0; for (i = 0; i < W * H; i += 3) { sum += g[i]; sq += g[i] * g[i]; }
      var nn = Math.ceil(W * H / 3), sdv = Math.sqrt(Math.max(0, sq / nn - (sum / nn) * (sum / nn)));
      if (sdv < 9) return;                                         // (a blank picture: the player loading, a fade)
      var hh = hueHist(d), diff = 0, hd = 0;
      if (prevG) { for (i = 0; i < W * H; i++) diff += Math.abs(g[i] - prevG[i]); diff /= W * H; for (i = 0; i < 64; i++) hd += Math.abs(hh[i] - prevH[i]); hd /= 2; }
      prevG = g; prevH = hh;
      // the bottom strip, small, for finding the bug and seeing whether it's there
      bdx.drawImage(video, c[0], c[1] + c[3] * BAND_Y, c[2], c[3] * (1 - BAND_Y), 0, 0, BW, BH);
      var bd = bdx.getImageData(0, 0, BW, BH).data, bg = new Uint8Array(BW * BH);
      for (i = 0, j = 0; i < BW * BH; i++, j += 4) bg[i] = (bd[j] * 77 + bd[j + 1] * 150 + bd[j + 2] * 29) >> 8;
      // (a cut: far more change than the last few pictures had -- even between two wide shots of the same floor)
      var avg = recent.length ? recent.reduce(function (x, y) { return x + y; }, 0) / recent.length : 10;
      var cut = S.length > 0 && t - lastCut > 0.3 && ((diff > 20 && diff > 2.0 * avg && (hd > 0.04 || diff > 35)) || (diff > 30 && hd > 0.22) || diff > 60 || hd > 0.45);
      recent.push(diff); if (recent.length > 5) recent.shift();
      if (S.length && t < S[S.length - 1].t - 0.5) { cut = true; }   // (the video went back: a seek)
      var rec = { t: t, cut: cut, floor: fn ? floor / fn : 0, b: bg };
      S.push(rec);
      // the bug, once there's enough to see what stays still
      if (!box && S.length >= 60 && cuts.length >= 2 && S.length - boxAt >= 10 || box && S.length - boxAt >= 300) findBox();
      // read the bug: the last picture before a cut, half a second after one, and every 3 s in between
      if (cut) { cuts.push(t); lastCut = t; if (prevBug) queue(prevBug, prevBugT); pendingAfter = t + 0.5; }
      if (pendingAfter && t >= pendingAfter) { pendingAfter = 0; grabBug(c, t, true); }
      else if (t - lastOcrT > 1) grabBug(c, t, true);
      else grabBug(c, t, false);
      if (o.onProgress && S.length % 15 === 0) o.onProgress({ t: t, cuts: cuts.length, reads: reads.length, box: !!box, queued: jobs.length });
    }
    var prevBug = null, prevBugT = 0, pendingAfter = 0;
    function grabBug(c, t, read) {
      // (until the bug is found: the whole bottom strip, cut down later)
      var bx = box ? [c[0] + box[0] * c[2], c[1] + box[1] * c[3], box[2] * c[2], box[3] * c[3]] : [c[0], c[1] + c[3] * BAND_Y, c[2], c[3] * (1 - BAND_Y)];
      var k = Math.min(1, 900 / bx[2]), cw = Math.max(8, Math.round(bx[2] * k)), ch = Math.max(8, Math.round(bx[3] * k));
      var cv = bugCv[bugI = 1 - bugI]; if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
      cv.getContext("2d", { willReadFrequently: true }).drawImage(video, bx[0], bx[1], bx[2], bx[3], 0, 0, cw, ch);
      prevBug = { cv: cv, boxed: !!box }; prevBugT = t;
      if (read) { lastOcrT = t; queue(prevBug, t); }
    }
    function queue(b, t) {
      // (a copy: the two working canvases are reused)
      var cp = document.createElement("canvas"); cp.width = b.cv.width; cp.height = b.cv.height; cp.getContext("2d").drawImage(b.cv, 0, 0);
      var job = { t: t, cv: cp, boxed: b.boxed };
      if (!b.boxed) { pending.push(job); return; }
      if (jobs.length > 40) jobs.splice(1, 1);                  // (far behind: drop a middle one)
      jobs.push(job); pump();
    }
    function pump() {
      if (busy || !jobs.length) return;
      busy = true;
      var job = jobs.shift();
      ocr().then(function (w) {
        // three ways of reading the same bug, until one gives the clock and the period (what one misses another often
        // gets): the picture as it is, word by word wherever they sit (a corner bug of stacked rows); the bug's tallest
        // line, cleaned up (one long bar across the bottom); the whole bug, cleaned up, as a block
        var raw = document.createElement("canvas"); raw.width = job.cv.width * 2; raw.height = job.cv.height * 2;
        var rx = raw.getContext("2d"); rx.imageSmoothingQuality = "high"; rx.drawImage(job.cv, 0, 0, raw.width, raw.height);
        var lines = prepBug(job.cv, job.cv.width, job.cv.height);
        var tries = [[raw, "11"], [lines[1] || lines[0], "7"], [lines[0], "6"]], got = null;
        return (function one(k) {
          if (k >= tries.length) return;
          return w.setParameters({ tessedit_pageseg_mode: tries[k][1] }).then(function () { return w.recognize(tries[k][0]); }).then(function (r) {
            var v = parseBug(r.data.text);
            if (window.__hlDebug && dbg.length < 60) dbg.push({ t: job.t, text: r.data.text, img: dbg.length < 12 ? tries[k][0].toDataURL("image/png") : null, ok: !!v });
            if (v) {
              if (!got) got = v;
              else { if (got.per == null && v.per != null && Math.abs(v.clk - got.clk) < 2) got.per = v.per; if (!got.sc && v.sc) got.sc = v.sc; }
            }
            if (got && got.per != null && got.sc) return;
            return one(k + 1);
          });
        })(0).then(function () { if (got) { got.t = job.t; got.pe = got.per; reads.push(got); } });
      }).catch(function () {}).then(function () { busy = false; pump(); });
    }
    // the bug: the edges in the bottom strip that stay put (its frame, its panels, its team names) while the picture
    // moves under them -- the floor's lines move with the camera, the bug's don't
    function findBox() {
      boxAt = S.length;
      var n = Math.min(S.length, 450), from = S.length - n, e = new Float32Array(BW * BH), i, k, x, y;
      for (k = from; k < S.length; k++) {
        var b = S[k].b;
        for (y = 0; y < BH - 1; y++) for (x = 0; x < BW - 1; x++) { i = y * BW + x; if (Math.max(Math.abs(b[i + 1] - b[i]), Math.abs(b[i + BW] - b[i])) > 24) e[i]++; }
      }
      var pers = new Uint8Array(BW * BH), rows = [];
      for (i = 0; i < BW * BH; i++) pers[i] = e[i] / n > 0.5 ? 1 : 0;
      for (y = 0; y < BH; y++) { var c = 0; for (x = 0; x < BW; x++) c += pers[y * BW + x]; rows.push(c); }
      // the band of rows holding most of them, then its columns
      var tot = rows.reduce(function (a, v) { return a + v; }, 0); if (tot < BW * 0.4) return;
      var y1 = -1, y2 = -1, bestR = 0, thr = Math.max(BW * 0.04, 0.25 * Math.max.apply(null, rows));
      for (y = 0; y < BH; y++) {
        if (rows[y] < thr) continue;
        var ya = y, yb = y, sr = 0, gp = 0;
        for (var yy = y; yy < BH; yy++) { if (rows[yy] >= thr) { yb = yy; gp = 0; sr += rows[yy]; } else if (++gp > 2) break; }
        if (sr > bestR) { bestR = sr; y1 = ya; y2 = yb; }
        y = yb;
      }
      if (y1 < 0 || y2 - y1 < 3 || y2 - y1 > BH * 0.7) return;
      var cols = []; for (x = 0; x < BW; x++) { var cc = 0; for (y = y1; y <= y2; y++) cc += pers[y * BW + x]; cols.push(cc); }
      // (the run of columns -- small gaps allowed -- holding the most edges: the bug, not a logo on the floor)
      var runs = [], rs = -1, gap = 0, sum2 = 0;
      for (x = 0; x <= BW; x++) {
        var on = x < BW && cols[x] >= 2;
        if (on) { if (rs < 0) { rs = x; sum2 = 0; } gap = 0; sum2 += cols[x]; }
        else if (rs >= 0 && (++gap > 4 || x === BW)) { runs.push([rs, x - gap, sum2]); rs = -1; gap = 0; }
      }
      if (!runs.length) return;
      runs.sort(function (a2, b2) { return b2[2] - a2[2]; });
      var x1 = runs[0][0], x2 = runs[0][1];
      if (x2 - x1 < BW * 0.12) return;
      if (box) {                                                   // (found already: a new guess only if it's the same place)
        var ox1 = box.cols[0], ox2 = box.cols[1], inter = Math.max(0, Math.min(ox2, x2) - Math.max(ox1, x1)), uni = Math.max(ox2, x2) - Math.min(ox1, x1);
        if (inter / Math.max(1, uni) < 0.6) return;
      }
      var pad = 2;
      var nb = [Math.max(0, (x1 - pad) / BW), BAND_Y + (1 - BAND_Y) * Math.max(0, (y1 - pad) / BH), Math.min(1, (x2 - x1 + 2 * pad) / BW), (1 - BAND_Y) * Math.min(1, (y2 - y1 + 2 * pad) / BH)];
      var first = !box; box = nb; box.rows = [y1, y2]; box.cols = [x1, x2]; box.pers = pers;
      if (first) {                                                 // (the strips kept so far: cut down to the bug, read)
        var keep = pending; pending = [];
        keep.forEach(function (j) {
          var sx = box[0] * j.cv.width, sy = (box[1] - BAND_Y) / (1 - BAND_Y) * j.cv.height, sw = box[2] * j.cv.width, sh = box[3] / (1 - BAND_Y) * j.cv.height;
          var cp = document.createElement("canvas"); cp.width = Math.max(8, Math.round(sw)); cp.height = Math.max(8, Math.round(sh));
          cp.getContext("2d").drawImage(j.cv, sx, sy, sw, sh, 0, 0, cp.width, cp.height);
          jobs.push({ t: j.t, cv: cp, boxed: true });
        });
        pump();
      }
    }
    function bugOn(rec) {
      if (!box) return false;
      var p = box.pers, b = rec.b, ok = 0, n = 0;
      for (var y = box.rows[0]; y <= box.rows[1]; y++) for (var x = box.cols[0]; x <= box.cols[1]; x++) {
        var i = y * BW + x; if (!p[i] || x >= BW - 1 || y >= BH - 1) continue; n++;
        if (Math.max(Math.abs(b[i + 1] - b[i]), Math.abs(b[i + BW] - b[i])) > 16) ok++;
      }
      return n ? ok / n > 0.45 : false;
    }

    // the frames: up to 15 a second (a timer: the captured video isn't on the page, so it gets no frame callbacks)
    var tick = setInterval(function () { if (stopped) return; try { frame(); } catch (e) { if (!session.err) { session.err = String(e && e.stack || e); if (window.console) console.error("hl-index: " + session.err); } } }, 66);
    ocr().catch(function () {});

    function stop() { stopped = true; clearInterval(tick); }

    // ---------------------------------------------------------------- after the video: the plays
    function settle() {                                            // (the reader catching up)
      return new Promise(function (res) {
        var t0 = performance.now();
        (function w() { if ((!busy && !jobs.length) || performance.now() - t0 > 60000) return res(); setTimeout(w, 200); })();
      });
    }
    function finish(gameId, dur) {
      stop();
      return settle().then(function () { return plays(gameId, dur); });
    }
    function elapsed(per, clk) { return per <= 4 ? (per - 1) * 720 + (720 - clk) : 2880 + (per - 5) * 300 + (300 - clk); }
    function plays(gameId, dur) {
      S.sort(function (a, b) { return a.t - b.t; });
      var end = dur || (S.length ? S[S.length - 1].t + 0.2 : 0);
      // the shots, from the cuts
      var cs = [0].concat(cuts.filter(function (c) { return c > 0.25; }).sort(function (a, b) { return a - b; })), shots = [];
      for (var i = 0; i < cs.length; i++) {
        var s = cs[i], e = i + 1 < cs.length ? cs[i + 1] : end;
        if (e - s < 0.15) continue;
        var in_ = S.filter(function (r) { return r.t >= s && r.t < e; });
        var on = in_.filter(bugOn).length / Math.max(1, in_.length), fl = in_.reduce(function (a, r) { return a + r.floor; }, 0) / Math.max(1, in_.length);
        shots.push({ s: s, e: e, bug: on > 0.5, floor: fl, r: [] });
      }
      // the readings: the period filled in from its neighbours, then only those that go forward in the game
      reads.sort(function (a, b) { return a.t - b.t; });
      // the period: one per shot (it can't change without a cut) -- the one most of the shot's readings say, so a
      // misread now and then ("2ND" read as a 1) is outvoted; a shot with none read gets the one before, or the next
      // one when the clock has gone UP since (in one period the clock only goes down)
      var lastPer = null, lastClk = null;
      shots.forEach(function (sh) {
        var rs = reads.filter(function (r) { return r.t >= sh.s && r.t < sh.e; });
        if (!rs.length) return;
        var votes = {}; rs.forEach(function (r) { if (r.pe) votes[r.pe] = (votes[r.pe] || 0) + 1; });
        var per = null, top = 0; Object.keys(votes).forEach(function (k) { if (votes[k] > top || (votes[k] === top && lastPer && +k === lastPer)) { top = votes[k]; per = +k; } });
        var clk0 = rs[0].clk;
        if (!per && lastPer) per = lastClk != null && clk0 > lastClk + 3 ? lastPer + 1 : lastPer;
        // (overtime only when the fourth quarter's clock was nearly out, or the bug says so more than once)
        if (per && per > 4 && lastPer === 4 && top < 2 && !(lastClk != null && lastClk < 60)) per = 4;
        if (per && lastPer && per < lastPer && top < 3) per = lastPer;           // (the game doesn't go back a period)
        rs.forEach(function (r) { r.per = per; });
        if (per) { lastPer = per; lastClk = rs[rs.length - 1].clk; }
      });
      var nextPer2 = null;
      for (var ri = reads.length - 1; ri >= 0; ri--) { if (reads[ri].per) nextPer2 = reads[ri].per; else reads[ri].per = nextPer2; }
      var R = reads.filter(function (r) { return r.per; }).map(function (r) { r.el = elapsed(r.per, r.clk); return r; });
      function fit(rs) {
        var best = null;
        rs.forEach(function (an) {
          [1, 0].forEach(function (k) {
            var inl = rs.filter(function (r) { return Math.abs(r.el - (an.el + k * (r.t - an.t))) < 1.6; });
            if (!best || inl.length > best.inl.length || (inl.length === best.inl.length && k === 1 && best.k === 0)) best = { an: an, k: k, inl: inl };
          });
        });
        return best;
      }
      // (a cut that wasn't seen -- two wide shots of the same floor -- shows in the clock: the shot is split where it jumps)
      for (var si = 0; si < shots.length; si++) {
        var sh0 = shots[si], rs0 = R.filter(function (r) { return r.t >= sh0.s && r.t < sh0.e; });
        if (rs0.length < 4) continue;
        for (var q = 2; q <= rs0.length - 2; q++) {
          var A = fit(rs0.slice(0, q)), Bf = fit(rs0.slice(q));
          if (A.inl.length < 2 || Bf.inl.length < 2) continue;
          var aEnd = A.an.el + A.k * (rs0[q - 1].t - A.an.t), bStart = Bf.an.el + Bf.k * (rs0[q].t - Bf.an.t);
          if (bStart - aEnd > 3 + (rs0[q].t - rs0[q - 1].t)) {
            var at = (rs0[q - 1].t + rs0[q].t) / 2;
            shots.splice(si + 1, 0, { s: at, e: sh0.e, bug: sh0.bug, floor: sh0.floor, r: [] }); sh0.e = at;
            break;
          }
        }
      }
      // each shot's clock: the line through its readings that most of them agree with -- the clock running with the
      // video (a second a second) or stopped -- so a misread digit drops out
      shots.forEach(function (sh) {
        var rs = R.filter(function (r) { return r.t >= sh.s - 0.05 && r.t < sh.e + 0.05; });
        if (!rs.length) return;
        var best = fit(rs);
        if (best.inl.length < 2 && rs.length > 1) return;           // (nothing agrees: not trusted)
        var f = function (t) { return best.an.el + best.k * (t - best.an.t); };
        sh.el0 = f(Math.max(sh.s, best.inl[0].t - 0.5)); sh.el1 = f(Math.min(sh.e, best.inl[best.inl.length - 1].t + 0.5));
        sh.per = best.an.per; sh.n = best.inl.length;
        var sc = best.inl.filter(function (r) { return r.sc; }); sh.sc = sc.length ? sc[sc.length - 1].sc : null;
        sh.r = best.inl;
      });
      // (across the shots, the game only goes forward: a shot whose clock goes back is a replay with the bug on, or a misread)
      var withC = shots.filter(function (x) { return x.el0 != null; }), len = [], prv = [], i2, k2;
      for (i2 = 0; i2 < withC.length; i2++) {
        len[i2] = withC[i2].n || 1; prv[i2] = -1;
        for (k2 = 0; k2 < i2; k2++) if (withC[k2].el1 <= withC[i2].el0 + 2 && len[k2] + (withC[i2].n || 1) > len[i2]) { len[i2] = len[k2] + (withC[i2].n || 1); prv[i2] = k2; }
      }
      var top = -1; for (i2 = 0; i2 < withC.length; i2++) if (top < 0 || len[i2] > len[top]) top = i2;
      var keepS = {}; while (top >= 0) { keepS[withC[top].s] = 1; top = prv[top]; }
      shots.forEach(function (x) { if (x.el0 != null && !keepS[x.s]) { x.el0 = x.el1 = null; x.r = []; x.replay = 1; } });
      // the plays: a new one where the game camera comes back with the clock moved on
      var out = [], cur = null, lastEl = null, sinceBug = 0;
      shots.forEach(function (sh) {
        var el0 = sh.el0 != null ? sh.el0 : null, el1 = sh.el1 != null ? sh.el1 : null;
        var isLive = (sh.bug || el0 != null) && !sh.replay;
        var jump = isLive && el0 != null && lastEl != null && el0 - lastEl > 3;
        var back = isLive && !cur;
        var afterReplay = isLive && cur && sinceBug > 0 && (el0 == null || lastEl == null || el0 - lastEl > 1);
        if (jump || back || afterReplay) {
          if (cur) out.push(cur);
          cur = { s: sh.s, e: sh.e, r: [] };
        }
        if (cur) { cur.e = sh.e; if (el0 != null) { cur.els = (cur.els || []).concat([el0, el1]); cur.per = sh.per; if (sh.sc) cur.sc = sh.sc; } }
        if (isLive) { sinceBug = 0; if (el1 != null) lastEl = el1; } else sinceBug++;
      });
      if (cur) out.push(cur);
      out = out.filter(function (p) { return p.e - p.s >= 2; }).map(function (p) {
        var els = p.els || [];
        return { s: Math.round(p.s * 10) / 10, e: Math.round(Math.min(p.e, p.s + 30) * 10) / 10, per: p.per || null,
          el0: els.length ? Math.min.apply(null, els) : null, el1: els.length ? Math.max.apply(null, els) : null, sc: p.sc || null };
      });
      rawPlays = out.map(function (p) { return [p.s, p.e, p.per, p.el0 != null ? Math.round(p.el0) : null, p.el1 != null ? Math.round(p.el1) : null]; });
      return match(out, gameId).then(function (pl) { return { vid: o.vid || null, g: gameId || null, dur: Math.round(end), at: new Date().toISOString(), v: 1, plays: pl }; });
    }
    return { stop: stop, finish: finish, stats: function () { var c = src(); return { vw: video.videoWidth, crop: c && c.map(Math.round), t: o.clock(), err: session.err || null, frames: S.length, cuts: cuts.length, reads: reads.length, box: box ? box.slice(0, 4) : null, queued: jobs.length }; },
      _debug: function () { return { reads: reads, cuts: cuts, box: box, ocr: dbg, plays: rawPlays }; } };
  }

  // ------------------------------------------------------------------ who and what: ESPN's play-by-play
  var ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=";
  function kindOf(p) {
    var t = String((p.type && p.type.text) || "") + " " + String(p.text || ""), low = t.toLowerCase();
    if (/block/.test(low)) return "blk";
    if (/steal/.test(low)) return "stl";
    if (p.scoringPlay) {
      if (/free throw/.test(low)) return "ft";
      if (/dunk/.test(low)) return "dunk";
      if (/alley oop/.test(low)) return "oop";
      if ((p.scoreValue || 0) >= 3 || /three point/.test(low)) return "3";
      if (/layup/.test(low)) return "lay";
      return "2";
    }
    return "o";
  }
  function weight(k) { return { "3": 6, dunk: 7, oop: 8, lay: 5, "2": 5, ft: 1, blk: 5, stl: 4, o: 0 }[k] || 0; }
  function clockSecs(d) { var m = /(\d+):(\d+)/.exec(String(d || "")); if (m) return +m[1] * 60 + +m[2]; var f = parseFloat(d); return isNaN(f) ? null : f; }
  function match(list, gameId) {
    if (!gameId) return Promise.resolve(list.map(slim));
    return fetch(ESPN + encodeURIComponent(gameId)).then(function (r) { return r.json(); }).then(function (j) {
      var names = {}, teams = {};
      ((j.boxscore && j.boxscore.players) || []).forEach(function (tp) {
        (tp.statistics || []).forEach(function (st) { (st.athletes || []).forEach(function (a) { if (a.athlete) names[a.athlete.id] = a.athlete.displayName; }); });
      });
      ((j.header && j.header.competitions && j.header.competitions[0].competitors) || []).forEach(function (c) { teams[c.team.id] = c.team.abbreviation; });
      var ev = (j.plays || []).map(function (p) {
        var per = p.period && p.period.number, c = clockSecs(p.clock && p.clock.displayValue);
        if (!per || c == null) return null;
        var el = per <= 4 ? (per - 1) * 720 + (720 - c) : 2880 + (per - 5) * 300 + (300 - c);
        return { p: p, el: el, k: kindOf(p) };
      }).filter(Boolean);
      var used = {}, prevEl = -1;
      // plays without a reading of their own: between their neighbours
      list.forEach(function (pl, i) {
        if (pl.el0 != null) return;
        var a = null, b = null, k;
        for (k = i - 1; k >= 0; k--) if (list[k].el1 != null) { a = list[k].el1; break; }
        for (k = i + 1; k < list.length; k++) if (list[k].el0 != null) { b = list[k].el0; break; }
        if (a != null || b != null) { pl.el0 = a != null ? a : b - 60; pl.el1 = b != null ? b : a + 60; pl.guess = 1; }
      });
      return list.map(function (pl, idx) {
        var out = slim(pl);
        if (pl.el0 == null) return out;
        // (the basket is often after the last clock reading -- the replay follows -- but before the next play starts)
        var nx = null; for (var q2 = idx + 1; q2 < list.length; q2++) if (list[q2].el0 != null) { nx = list[q2].el0; break; }
        // (and it can be just before the first reading -- the clip can start on the replay -- but after the play before)
        var pv = null; for (var q3 = idx - 1; q3 >= 0; q3--) if (list[q3].el1 != null) { pv = list[q3].el1; break; }
        var lo = pl.guess ? pl.el0 : Math.max(pl.el0 - 15, pv != null ? pv + 0.5 : -1e9), hi = Math.min(pl.el1 + (pl.guess ? 0 : 25), nx != null ? nx + 1 : 1e9), bestE = null, bestS = -1;
        ev.forEach(function (e) {
          if (e.el < lo || e.el > hi || used[e.p.id] || e.el < prevEl - 1) return;
          var s = weight(e.k);
          if (pl.sc && e.p.scoringPlay) {
            var a = e.p.awayScore, h = e.p.homeScore;
            if ((pl.sc[0] === a && pl.sc[1] === h) || (pl.sc[0] === h && pl.sc[1] === a)) s += 5;
          }
          s += (e.el - lo) / Math.max(1, hi - lo) * 0.5;           // (later in the span: the play the clip builds to)
          if (s > bestS) { bestS = s; bestE = e; }
        });
        if (!bestE || bestS < 1) return out;
        used[bestE.p.id] = 1; prevEl = bestE.el;
        var p = bestE.p;
        out.ev = p.id; out.k = bestE.k; out.x = p.text || ""; out.per = p.period.number; out.clk = p.clock.displayValue;
        out.tm = p.team ? teams[p.team.id] || null : null;
        out.p = (p.participants || []).map(function (q) { var id = q.athlete && q.athlete.id; return id ? [id, names[id] || ""] : null; }).filter(Boolean);
        out.sc = [p.awayScore, p.homeScore];
        if (pl.guess) out.guess = 1;
        return out;
      });
    }).catch(function () { return list.map(slim); });
  }
  function slim(pl) { var o = { s: pl.s, e: pl.e }; if (pl.per) o.per = pl.per; if (pl.sc) o.sc = pl.sc; return o; }

  // ------------------------------------------------------------------ kept by the worker (worker/src/hlidx.js)
  var cache = {};
  function get(vid) {
    if (!vid) return Promise.resolve(null);
    // (an index with no play matched to the play-by-play -- its score bug never read -- isn't used anywhere)
    if (!cache[vid]) cache[vid] = fetch("/hlidx/" + encodeURIComponent(vid)).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (ix) { return ix && ix.plays && ix.plays.some(function (p) { return p.ev; }) ? ix : null; }).catch(function () { return null; });
    return cache[vid];
  }
  function list() { return fetch("/hlidx/list", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }); }
  function save(ix) {
    delete cache[ix.vid];
    // (a save the server refused throws, so the indexer never marks a video done that wasn't really kept)
    return fetch("/hlidx/" + encodeURIComponent(ix.vid), { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, window.BAAccount && BAAccount.token && BAAccount.token() ? { Authorization: "Bearer " + BAAccount.token() } : {}), body: JSON.stringify(ix) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok || !b.ok) throw new Error(b.error || "the server said " + r.status); return b; }); });
  }

  window.BAHLIndex = { session: session, get: get, list: list, save: save, parseBug: parseBug, kindOf: kindOf, weight: weight, _match: match };
})();
