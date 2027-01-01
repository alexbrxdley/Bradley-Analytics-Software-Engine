/* Reading a game's highlight video: when each basket goes in, found by itself. Used by the Reel Generator.

   On a computer (Chrome or Edge). The video plays in YouTube's own player, in eight places at once, muted, with only the
   bottom of the picture (the score bug) showing; the tab is shared with the page itself ("Share this tab"), and the game
   clock on the bug is read from the picture a few times a second. Nothing is downloaded or kept but numbers.

   1. The clock: two dots, one over the other, with digits on both sides -- any network's bug, wherever it sits.
   2. Each reading is a moment of the video and a game clock. The video runs in the game's order, so the quarter follows
      from the clock starting over; readings that don't fit are dropped.
   3. ESPN's play-by-play has the clock of every basket: between the readings around it, that's the moment it goes in.

   BAReelScan.can()                                   this browser can do it
   BAReelScan.share()           -> Promise<cap>       asks for the tab (call it straight from a click)
   BAReelScan.read(o)           -> Promise<index>     o: { vid, g (ESPN game id), cap, box (element it shows itself in), player, on(progress 0..1, found) }
   index: the Highlight Index's (assets/hl-index.js); every play is 10 seconds long, the ball in the basket at 5.5 */
(function () {
  "use strict";
  if (window.BAReelScan) return;
  var BASE = ((document.currentScript && document.currentScript.src) || "/assets/reel-scan.js").replace(/reel-scan\.js(\?.*)?$/, ""), TESS = BASE + "vendor/tesseract/";
  var N = 8, PW = 640, PH = 360, CROP_X = 66, CROP_H = 92, RATE = 2;
  function can() { return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && (window.CropTarget || window.RestrictionTarget) && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && innerWidth >= 700); }

  // ------------------------------------------------------------ the reader
  var pool = null;
  function readers() {
    if (pool) return pool;
    pool = new Promise(function (res, rej) {
      if (window.Tesseract) return res(); var s = document.createElement("script"); s.src = TESS + "tesseract.min.js"; s.onload = res; s.onerror = function () { rej(new Error("The clock reader couldn't load. Check your connection and try again.")); }; document.head.appendChild(s);
    }).then(function () {
      var n = Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 4) >> 1)), L = [];
      for (var i = 0; i < n; i++) L.push(Tesseract.createWorker("eng", 1, { workerPath: TESS + "worker.min.js", corePath: TESS, langPath: TESS, gzip: true, workerBlobURL: false }).then(function (w) { return w.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "0123456789:." }).then(function () { return w; }); }));
      return Promise.all(L);
    });
    pool.catch(function () { pool = null; });
    return pool;
  }
  function grayOf(cv) { var d = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data, n = cv.width * cv.height, g = new Uint8Array(n); for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8; return g; }
  // the connected shapes lighter (or darker) than a level: [x0, y0, x1, y1, pixels]
  var LAB = null, STK = null;
  function shapes(g, w, h, th, light) {
    var n = w * h, out = []; if (!LAB || LAB.length < n) { LAB = new Uint8Array(n); STK = new Int32Array(n); } LAB.fill(0, 0, n);
    for (var i = 0; i < n; i++) {
      if (LAB[i] || (light ? g[i] < th : g[i] > th)) continue;
      var sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, c = 0; STK[sp++] = i; LAB[i] = 1;
      while (sp) {
        var p = STK[--sp], x = p % w, y = (p / w) | 0; c++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && !LAB[p - 1] && (light ? g[p - 1] >= th : g[p - 1] <= th)) { LAB[p - 1] = 1; STK[sp++] = p - 1; }
        if (x < w - 1 && !LAB[p + 1] && (light ? g[p + 1] >= th : g[p + 1] <= th)) { LAB[p + 1] = 1; STK[sp++] = p + 1; }
        if (y > 0 && !LAB[p - w] && (light ? g[p - w] >= th : g[p - w] <= th)) { LAB[p - w] = 1; STK[sp++] = p - w; }
        if (y < h - 1 && !LAB[p + w] && (light ? g[p + w] >= th : g[p + w] <= th)) { LAB[p + w] = 1; STK[sp++] = p + w; }
      }
      if (c >= 2 && y1 - y0 < h * 0.6 && x1 - x0 < w * 0.25) out.push([x0, y0, x1, y1, c]);
    }
    return out;
  }
  // clocks in the picture: [x0, y0, x1, y1] round the digits and the colon. near: where the last ones were (only looked at there)
  function clocks(g, w, h, near) {
    var found = [], lv = [70, 100, 130, 160, 190, 215];
    for (var k = 0; k < lv.length * 2; k++) {
      var light = k < lv.length, S = shapes(g, w, h, lv[k % lv.length], light), dots = S.filter(function (s) { var a = s[2] - s[0] + 1, b = s[3] - s[1] + 1; return b <= 8 && a <= 8 && a <= b * 2.2 && b <= a * 2.6; });
      for (var i = 0; i < dots.length; i++) for (var j = 0; j < dots.length; j++) {
        var a = dots[i], b = dots[j]; if (i === j || b[1] <= a[3]) continue;
        var ah = a[3] - a[1] + 1, bh = b[3] - b[1] + 1, cx = (a[0] + a[2]) / 2; if (Math.abs(cx - (b[0] + b[2]) / 2) > 1.6 || Math.abs(ah - bh) > 2) continue;
        var C = b[3] - a[1] + 1, mid = (a[1] + b[3]) / 2; if (C < 5 || C > 30 || b[1] - a[3] < 1.5 || C > ah * 9) continue;
        var D = S.filter(function (s) { var sh = s[3] - s[1] + 1, sw = s[2] - s[0] + 1; return sh >= C * 1.05 && sh <= C * 3 && sw <= sh * 1.15 && Math.abs((s[1] + s[3]) / 2 - mid) < sh * 0.28; });
        if (D.length < 2) continue;
        var R = D.filter(function (s) { return s[0] > a[2] - 1; }).sort(function (p, q) { return p[0] - q[0]; }), L = D.filter(function (s) { return s[2] < a[0] + 1; }).sort(function (p, q) { return q[2] - p[2]; });
        if (!R.length) continue; var H = R[0][3] - R[0][1] + 1, same = function (s) { return Math.abs(s[3] - s[1] + 1 - H) <= Math.max(2, H * 0.18); };
        if (R[0][0] - a[2] > H * 0.55) continue; var x1 = R[0][2], n = 1; if (R[1] && same(R[1]) && R[1][0] - x1 < H * 0.45) { x1 = R[1][2]; n++; } if (n < 2) continue;
        var x0 = a[0], m = 0; for (var q = 0; q < 2 && L[q] && same(L[q]) && x0 - L[q][2] < H * 0.5; q++) { x0 = L[q][0]; m++; }
        if (!m) { if (R[2] && same(R[2]) && R[2][0] - x1 < H * 0.7) x1 = R[2][2]; else continue; x0 = R[0][0]; }        // (":58.6", the last minute)
        found.push([x0, R[0][1], x1, R[0][3], m]);
      }
      if (found.length && near) break;
    }
    return found;
  }
  // one clock, made black on white and big
  var OC = [];
  function cut(cv, b) {
    var p = 3, sx = Math.max(0, b[0] - p), sy = Math.max(0, b[1] - p), sw = Math.min(cv.width, b[2] + p + 1) - sx, sh = Math.min(cv.height, b[3] + p + 1) - sy, K = 40 / (b[3] - b[1] + 1), o = document.createElement("canvas"); o.width = Math.round(sw * K) + 24; o.height = Math.round(sh * K) + 24;
    var c = o.getContext("2d", { willReadFrequently: true }); c.imageSmoothingQuality = "high"; c.fillStyle = "#fff"; c.fillRect(0, 0, o.width, o.height); var W = o.width - 24, H = o.height - 24; c.drawImage(cv, sx, sy, sw, sh, 12, 12, W, H);
    var d = c.getImageData(12, 12, W, H), v = d.data, hist = new Uint32Array(256), i, T = W * H, sum = 0, wb = 0, sb = 0, mx = 0, th = 127;
    for (i = 0; i < v.length; i += 4) { var g = (v[i] * 77 + v[i + 1] * 150 + v[i + 2] * 29) >> 8; v[i] = g; hist[g]++; } for (i = 0; i < 256; i++) sum += i * hist[i];
    for (i = 0; i < 256; i++) { wb += hist[i]; if (!wb) continue; var wf = T - wb; if (!wf) break; sb += i * hist[i]; var z = wb * wf * Math.pow(sb / wb - (sum - sb) / wf, 2); if (z > mx) { mx = z; th = i; } }
    // (the background: what's along the edge)
    var eg = 0, en = 0; for (i = 0; i < W; i++) { eg += v[i * 4] + v[((H - 1) * W + i) * 4]; en += 2; } var inv = eg / en < th;
    for (i = 0; i < v.length; i += 4) { var q = inv ? 255 - v[i] : v[i], t = inv ? 255 - th : th; q = Math.max(0, Math.min(255, (q - t) * 4 + 128)); v[i] = v[i + 1] = v[i + 2] = q; v[i + 3] = 255; }
    c.putImageData(d, 12, 12); return o;
  }
  function secsOf(t, m) {
    t = String(t || "").replace(/\s/g, ""); var q;
    if (m) { q = /^(\d{1,2}):([0-5]\d)$/.exec(t); return q && +q[1] <= 12 && (+q[1] < 12 || q[2] === "00") ? +q[1] * 60 + +q[2] : null; }
    q = /^:?([0-5]?\d)\.(\d)$/.exec(t); if (q) return +q[1] + +q[2] / 10; q = /^([0-5]\d)(\d)$/.exec(t); return q ? +q[1] + +q[2] / 10 : null;
  }
  // a strip's clock -> Promise<seconds left | null>
  function readStrip(w, cv) {
    var L = clocks(grayOf(cv), cv.width, cv.height), tried = [], out = null;
    L = L.filter(function (b) { if (tried.some(function (t) { return Math.abs(t[0] - b[0]) + Math.abs(t[1] - b[1]) + Math.abs(t[2] - b[2]) < 7; })) return false; tried.push(b); return true; }).sort(function (a, b) { return b[4] - a[4] || (b[3] - b[1]) - (a[3] - a[1]); }).slice(0, 4);
    return L.reduce(function (pr, b) { return pr.then(function () { if (out) return; return w.recognize(cut(cv, b)).then(function (r) { var s = secsOf(r.data.text, b[4]); if (s != null && r.data.confidence > (b[4] ? 55 : 30)) out = { clk: s, box: b, conf: r.data.confidence }; }); }); }, Promise.resolve()).then(function () { return out; });
  }

  // ------------------------------------------------------------ from readings to baskets
  function elapsed(per, clk) { return per <= 4 ? per * 720 - clk : 2880 + (per - 4) * 300 - clk; }
  // the quarter of each reading, and the ones that don't fit dropped: the longest run that only goes forward in the game
  function chain(reads, pers, dur) {
    var R = reads.slice().sort(function (a, b) { return a.t - b.t; }), end = elapsed(pers, 0), P = [], i, j;
    R.forEach(function (r) { for (var p = 1; p <= pers; p++) { if (p > 4 && r.clk > 300) continue; var el = elapsed(p, r.clk); P.push({ t: r.t, el: el, per: p, clk: r.clk, w: 1 - 0.35 * Math.min(1, Math.abs(el / end - r.t / dur) * 2) }); } });
    for (i = 0; i < P.length; i++) { P[i].s = P[i].w; P[i].b = -1; for (j = i - 1; j >= 0 && j > i - 900; j--) { var dt = P[i].t - P[j].t, de = P[i].el - P[j].el; if (dt <= 0.01 || de < -1.2) continue; var run = Math.abs(de - dt) < 1.6 || Math.abs(de) < 1.1 ? 0.25 : 0; if (P[j].s + P[i].w + run > P[i].s) { P[i].s = P[j].s + P[i].w + run; P[i].b = j; } } }
    var top = -1; for (i = 0; i < P.length; i++) if (top < 0 || P[i].s > P[top].s) top = i; var out = []; while (top >= 0) { out.unshift(P[top]); top = P[top].b; } return out;
  }
  // when the game clock says el -> the moment in the video, or null when that bit of the game isn't in it
  function place(C, el) {
    var a = null, b = null; for (var i = 0; i < C.length; i++) { if (C[i].el <= el + 0.6) a = C[i]; else { b = C[i]; break; } }
    var da = a ? el - a.el : 1e9, db = b ? b.el - el : 1e9;
    if (a && b && Math.abs((b.el - a.el) - (b.t - a.t)) < 2.2 && b.t - a.t < 40) return a.t + Math.max(0, da);
    // (the clip stops being readable -- the replay -- just after the basket, or starts on it)
    if (a && da <= 6 && (!b || a.t + da < b.t)) return a.t + Math.max(0, da);
    if (b && db <= 2.5) return b.t - db;
    return null;
  }
  function clockOf(d) { var m = /(\d+):(\d+)/.exec(String(d || "")); return m ? +m[1] * 60 + +m[2] : parseFloat(d) || 0; }
  // ESPN's baskets (and blocks and steals), each with its moment -> the index
  function plays(C, j) {
    var K = window.BAHLIndex, names = {}, teams = {}, home = null, out = [];
    ((j.boxscore && j.boxscore.players) || []).forEach(function (tp) { (tp.statistics || []).forEach(function (st) { (st.athletes || []).forEach(function (a) { if (a.athlete) names[a.athlete.id] = a.athlete.displayName; }); }); });
    ((j.header && j.header.competitions && j.header.competitions[0].competitors) || []).forEach(function (c) { teams[c.team.id] = c.team.abbreviation; if (c.homeAway === "home") home = String(c.team.id); });
    (j.plays || []).forEach(function (p) {
      var k = K.kindOf(p); if (K.weight(k) < 4 || !p.period || !p.clock) return; var per = p.period.number, t = place(C, elapsed(per, clockOf(p.clock.displayValue))); if (t == null || t < 5.5) return;
      out.push({ s: Math.round((t - 5.5) * 10) / 10, e: Math.round((t - 5.5) * 10) / 10 + 10, per: per, clk: p.clock.displayValue, ev: p.id, k: k, x: p.text || "", tm: p.team ? teams[p.team.id] || null : null, sc: [p.awayScore, p.homeScore], at: t, hm: p.team ? String(p.team.id) === home : null, made: !!p.scoringPlay,
        p: (p.participants || []).map(function (q) { var id = q.athlete && q.athlete.id; return id ? [id, names[id] || ""] : null; }).filter(Boolean) });
    });
    return out;
  }
  // which side of a picture the basket is on: the floor is smooth, the crowd behind the basket isn't -> where the floor's middle is, 0..1
  function floorAt(cv) {
    var w = cv.width, h = cv.height, g = grayOf(cv), n = 0, sx = 0; for (var y = Math.floor(h * 0.42); y < h * 0.84; y++) for (var x = 0; x < w - 1; x++) { var i = y * w + x; if (g[i] > 70 && Math.abs(g[i + 1] - g[i]) + Math.abs(g[i + w] - g[i]) < 14) { n++; sx += x; } } return n > w * h * 0.04 ? sx / n / w : null;
  }

  // ------------------------------------------------------------ the tab, shared with itself
  function share() {
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude" }).then(function (st) {
      var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = st; v.play().catch(function () {});
      return { stream: st, video: v, stop: function () { st.getTracks().forEach(function (t) { t.stop(); }); } };
    });
  }
  function read(o) {
    var dead = false, reads = [], jobs = [], P = [], dur = 0, t0 = performance.now(), cap = o.cap, v = cap.video, ended = null;
    cap.stream.getVideoTracks()[0].addEventListener("ended", function () { ended = new Error("Sharing was stopped before the video was read."); });
    // the players: as many columns as fit, the whole width of the picture when there's room
    var full = innerWidth >= 2 * PW + 8, sw = full ? PW : PW - 2 * CROP_X, cols = Math.max(1, Math.min(4, Math.floor(innerWidth / (sw + 4)))), host = o.box; host.innerHTML = ""; host.style.width = cols * (sw + 4) - 4 + "px"; host.style.height = Math.ceil(N / cols) * (CROP_H + 4) - 4 + "px";
    for (var i = 0; i < N; i++) { var d = document.createElement("div"); d.style.cssText = "position:absolute;overflow:hidden;background:#000;left:" + (i % cols) * (sw + 4) + "px;top:" + Math.floor(i / cols) * (CROP_H + 4) + "px;width:" + sw + "px;height:" + CROP_H + "px"; host.appendChild(d); P.push({ d: d, pl: null, seg: null, last: -9 }); }
    var mk = function (q, at) { q.pl = o.player(q.d, o.vid, { play: true, start: at }); q.pl.f.style.cssText = "position:absolute;border:0;max-width:none;width:" + PW + "px;height:" + PH + "px;left:" + (full ? 0 : -CROP_X) + "px;top:" + (CROP_H - PH) + "px"; };
    // the first player says how long the video is; then each gets its part
    mk(P[0], 0);
    var todo = [];
    // the parts of the video nobody has read yet
    function gaps() { var T = reads.map(function (r) { return r.t; }).concat([0, dur]).sort(function (a, b) { return a - b; }), G = []; for (var i = 1; i < T.length; i++) if (T[i] - T[i - 1] > 7) G.push([T[i - 1], T[i]]); return G; }
    function start() { var len = dur / N; P.forEach(function (q, i) { q.seg = [Math.max(0, i * len - 3), (i + 1) * len]; if (i) setTimeout(function () { if (!dead) mk(q, Math.floor(q.seg[0])); }, i * 220); q.since = performance.now(); }); }
    var box = { done: 0 };
    return readers().then(function (W) {
      return new Promise(function (res, rej) {
        var busy = W.map(function () { return false; }), pass = 1, tick = setInterval(function () { try { step(); } catch (e) { stop(); rej(e); } }, 120), slow = performance.now();
        function stop() { dead = true; clearInterval(tick); P.forEach(function (q) { if (q.pl) q.pl.end(); }); }
        function pump() { W.forEach(function (w, i) { if (busy[i] || !jobs.length) return; busy[i] = true; var j = jobs.shift(); readStrip(w, j.cv).then(function (r) { if (r) reads.push({ t: j.t, clk: r.clk }); }).catch(function () {}).then(function () { busy[i] = false; pump(); }); }); }
        function step() {
          var now = performance.now(); if (o.stopped && o.stopped()) { stop(); return rej(new Error("stopped")); } if (ended) { stop(); return rej(ended); }
          if (document.hidden) { slow = now; return; }
          if (!dur) { if (P[0].pl.dur > 30) { dur = P[0].pl.dur; start(); slow = now; } else if (P[0].pl.err || now - t0 > 30000) { stop(); rej(new Error("YouTube's player didn't start. Try again.")); } return; }
          var left = 0, rest = 0;
          P.forEach(function (q) {
            if (!q.pl) { left++; rest += q.seg[1] - q.seg[0]; return; } if (!q.seg) return;
            if (q.pl.ok && q.pl.rate !== RATE && now - (q.rt || 0) > 1500) { q.rt = now; q.pl.cmd("setPlaybackRate", [RATE]); }
            var t = q.pl.now(); if (q.pl.state !== 1 && q.pl.state !== 3 && now - (q.kick || 0) > 3000 && t < q.seg[1]) { q.kick = now; q.pl.cmd("playVideo"); }
            if (t >= q.seg[1] || q.pl.state === 0) { q.seg = null; return; } left++; rest += q.seg[1] - Math.max(t, q.seg[0]);
            if (q.pl.state !== 1 || !v.videoWidth || t - q.last < 0.9 && t >= q.last) return;
            // (the picture shared is a moment old: about a tenth of a second)
            var b = q.d.getBoundingClientRect(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight, cv = document.createElement("canvas"); cv.width = sw; cv.height = CROP_H; cv.getContext("2d", { willReadFrequently: true }).drawImage(v, b.left * kx, b.top * ky, b.width * kx, b.height * ky, 0, 0, sw, CROP_H);
            q.last = t; if (jobs.length > 60) jobs.splice(Math.floor(Math.random() * 50), 1); jobs.push({ t: t - 0.15 * q.pl.rate, cv: cv });
          });
          pump();
          // a player that's finished takes a part that's still unread, or half of the longest one left
          P.forEach(function (q) {
            if (q.seg || !q.pl) return; var big = null; P.forEach(function (x) { if (x.seg && x.pl && x.seg[1] - Math.max(x.pl.now(), x.seg[0]) > 40 && (!big || x.seg[1] - x.pl.now() > big.seg[1] - big.pl.now())) big = x; });
            if (big) { var m = (Math.max(big.pl.now(), big.seg[0]) + big.seg[1]) / 2; q.seg = [m - 3, big.seg[1]]; big.seg[1] = m; } else if (todo.length) { var G = todo.shift(); q.seg = [Math.max(0, G[0] - 4), G[1] + 1]; } else return;
            q.last = -9; q.pl.seek(q.seg[0]); left++;
          });
          if (pass === 1) o.on(Math.min(0.88, Math.max(0, 1 - rest / dur) * 0.88), reads.length);
          if (!left && !todo.length && !jobs.length && busy.indexOf(true) < 0) {
            var C = chain(reads, o.periods || 4, dur); if (pass === 1) { pass = 2; todo = gaps().filter(function (G) { var a = null, b = null; C.forEach(function (c) { if (c.t <= G[0] + 0.1) a = c; if (!b && c.t >= G[1] - 0.1) b = c; }); return b || a && a.el < elapsed(o.periods || 4, 0) - 20; }).slice(0, 40); o.on(0.92, reads.length); if (todo.length) return; }
            clearInterval(tick); return res({ chain: C, dur: dur, reads: reads });
          }
          if (now - slow > 6 * 60e3) { clearInterval(tick); res({ chain: chain(reads, o.periods || 4, dur), dur: dur, reads: reads }); }
        }
      });
    }).then(function (r) {
      if (r.chain.length < 20) throw new Error("The score bug couldn\u2019t be read in this video. Mark the plays yourself instead.");
      o.on(0.95, r.reads.length); dur = r.dur;
      return Promise.resolve(o.espn || fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=" + encodeURIComponent(o.g)).then(function (x) { return x.json(); })).then(function (j) {
        var L = plays(r.chain, j); return ends(L).then(function (side) {
          L.forEach(function (p) { delete p.at; delete p.hm; delete p.made; }); if (side) L.unshift({ s: 0, e: 0.1, x: "side:" + side });
          o.on(1, r.reads.length); return { vid: o.vid, g: String(o.g), dur: Math.round(r.dur), at: new Date().toISOString(), v: 1, plays: L };
        });
      });
    }).finally(function () { dead = true; P.forEach(function (q) { if (q.pl) q.pl.end(); q.pl = null; }); });
    // which end each team shoots at: three players show the whole picture at a dozen baskets. -> the home team's in the first half, "L" or "R"
    function ends(L) {
      var M = L.filter(function (p) { return p.made && p.hm != null && p.per <= 4; }), pickd = [], n = Math.min(12, M.length), i, vote = 0, seen = 0; for (i = 0; i < n; i++) pickd.push(M[Math.floor(i * M.length / n)]); if (!n) return Promise.resolve(null);
      var Q = P.slice(0, 3); P.slice(3).forEach(function (q) { if (q.pl) { q.pl.end(); q.pl = null; } q.d.remove(); });
      Q.forEach(function (q, k) { q.d.style.cssText = "position:absolute;overflow:hidden;background:#000;width:320px;height:180px;left:" + (k % cols2()) * 324 + "px;top:" + Math.floor(k / cols2()) * 184 + "px"; q.pl.f.style.cssText = "position:absolute;left:0;top:0;border:0;max-width:none;width:640px;height:360px;transform-origin:0 0;transform:scale(.5)"; q.pl.cmd("setPlaybackRate", [1]); });
      return new Promise(function (res) {
        var t1 = performance.now(), iv = setInterval(function () {
          var work = 0; Q.forEach(function (q) {
            if (!q.job) { var p = pickd.shift(); if (!p) return; q.job = p; q.at = performance.now(); q.pl.seek(Math.max(0, p.at - 1)); work++; return; } work++;
            if (performance.now() - q.at > 12000) { q.job = null; return; } var t = q.pl.now(); if (q.pl.state !== 1 || t < q.job.at - 0.3 || !v.videoWidth) return;
            if (t < q.job.at + 3) { var b = q.d.getBoundingClientRect(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight, cv = document.createElement("canvas"); cv.width = 320; cv.height = 180; cv.getContext("2d", { willReadFrequently: true }).drawImage(v, b.left * kx, b.top * ky, b.width * kx, b.height * ky, 0, 0, 320, 180); var f = floorAt(cv); if (f != null) { var left = f > 0.5 ? 1 : -1; vote += left * Math.min(0.15, Math.abs(f - 0.5)) * (q.job.hm === q.job.per <= 2 ? 1 : -1); seen++; } } q.job = null;
          });
          if (!work || performance.now() - t1 > 45000 || (o.stopped && o.stopped())) { clearInterval(iv); res(seen >= 4 && Math.abs(vote) > 0.1 ? (vote > 0 ? "L" : "R") : null); }
        }, 100);
      });
      function cols2() { return innerWidth >= 980 ? 3 : 2; }
    }
  }
  window.BAReelScan = { can: can, share: share, read: read, ready: readers, _strip: readStrip, _readers: readers, _chain: chain, _place: place, _plays: plays, _floor: floorAt };
})();
