/* Reading a game's highlight video: when each basket goes in, found by itself. Used by the Reel Generator.

   On a computer (Chrome or Edge). The video plays in YouTube's own player, in four places at once, muted, with only the
   bottom of the picture (the score bug) showing; the tab is shared with the page itself ("Share this tab"), and the game
   clock on the bug is read from the picture a few times a second. Nothing is downloaded or kept but numbers.

   1. The clock: every network keeps it in one place (SPOTS); a new look is found by its two dots between digits.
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
  var N = 4, TOPY = 248, LOW = 112, RATES = [2, 1.5, 1.25, 1];
  function can() { return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && (window.CropTarget || window.RestrictionTarget) && !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && innerWidth >= 700); }

  // ------------------------------------------------------------ the reader
  var pool = null;
  function readers() {
    if (pool) return pool;
    pool = new Promise(function (res, rej) {
      if (window.Tesseract) return res(); var s = document.createElement("script"); s.src = TESS + "tesseract.min.js"; s.onload = res; s.onerror = function () { rej(new Error("The clock reader couldn't load. Check your connection and try again.")); }; document.head.appendChild(s);
    }).then(function () {
      var n = Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 4) >> 1)), L = [];
      for (var i = 0; i < n; i++) L.push(Tesseract.createWorker("eng", 1, { workerPath: TESS + "worker.min.js", corePath: TESS, langPath: TESS, gzip: true, workerBlobURL: false }).then(function (w) { return w.setParameters({ tessedit_pageseg_mode: "6", tessedit_char_whitelist: "0123456789:." }).then(function () { return w; }); }));
      return Promise.all(L);
    });
    pool.catch(function () { pool = null; });
    return pool;
  }
  function grayOf(cv) { var d = cv.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data, n = cv.width * cv.height, g = new Uint8Array(n); for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8; return g; }
  // the connected shapes lighter (or darker) than a level: [x0, y0, x1, y1, pixels]
  var LAB = null, STK = null;
  function shapes(g, w, h, th, light, all) {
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
      if (all ? c > 30 : c >= 2 && y1 - y0 < h * 0.6 && x1 - x0 < w * 0.25) out.push([x0, y0, x1, y1, c]);
    }
    return out;
  }
  // the strip, three times bigger: the smallest bugs' colons are two points tall
  var UP = 3;
  function big(cv, b) {
    b = b || [0, 0, cv.width, cv.height]; var o = document.createElement("canvas"); o.width = Math.round(b[2] * UP); o.height = Math.round(b[3] * UP); var c = o.getContext("2d", { willReadFrequently: true }); c.imageSmoothingQuality = "high"; c.drawImage(cv, b[0], b[1], b[2], b[3], 0, 0, o.width, o.height); return o;
  }
  // clocks in the (bigger) picture: [x0, y0, x1, y1, digits before the colon] round the digits and the colon
  function clocks(g, w, h) {
    var found = [], lv = [60, 80, 100, 120, 140, 160, 180, 200, 220];
    for (var k = 0; k < lv.length * 2; k++) {
      var light = k < lv.length, S = shapes(g, w, h, lv[k % lv.length], light), dots = S.filter(function (s) { var a = s[2] - s[0] + 1, b = s[3] - s[1] + 1; return b <= 17 && a <= 17 && b >= 2 && a >= 2 && a <= b * 2.4 && b <= a * 2.6; });
      if (dots.length > 900) continue; dots.sort(function (a, b) { return a[0] - b[0]; });
      for (var i = 0; i < dots.length; i++) for (var j = 0; j < dots.length; j++) {
        var a = dots[i], b = dots[j]; if (b[0] - a[0] > 8) break; if (i === j || b[0] - a[0] < -8 || b[1] <= a[3]) continue;
        var ah = a[3] - a[1] + 1, bh = b[3] - b[1] + 1, cx = (a[0] + a[2]) / 2; if (Math.abs(cx - (b[0] + b[2]) / 2) > 3.6 || Math.abs(ah - bh) > 5) continue;
        var Ch = b[3] - a[1] + 1, mid = (a[1] + b[3]) / 2; if (Ch < 10 || Ch > 90 || b[1] - a[3] < 3) continue;
        var D = S.filter(function (s) { var sh = s[3] - s[1] + 1, sw = s[2] - s[0] + 1; return sh >= Ch * 1.02 && sh <= Ch * 3 && sh >= 20 && sw <= sh * 1.25 && sw >= sh * 0.12 && Math.abs((s[1] + s[3]) / 2 - mid) < sh * 0.3; });
        if (D.length < 2) continue;
        var R = D.filter(function (s) { return s[0] > cx; }).sort(function (p, q) { return p[0] - q[0]; }), L = D.filter(function (s) { return s[2] < cx; }).sort(function (p, q) { return q[2] - p[2]; });
        if (!R.length) continue; var H = R[0][3] - R[0][1] + 1, same = function (s) { return Math.abs(s[3] - s[1] + 1 - H) <= Math.max(4, H * 0.2) && Math.abs(s[3] - R[0][3]) < H * 0.25; };
        if (R[0][0] - a[2] > H * 0.6) continue; var x1 = R[0][2], n = 1; if (R[1] && same(R[1]) && R[1][0] - x1 < H * 0.5) { x1 = R[1][2]; n++; } if (n < 2) continue;
        var x0 = a[0], m = 0; for (var q = 0; q < 2 && L[q] && same(L[q]) && x0 - L[q][2] < H * 0.55; q++) { x0 = L[q][0]; m++; }
        if (!m) { if (R[2] && same(R[2]) && R[2][0] - x1 < H * 0.85) x1 = R[2][2]; else continue; x0 = R[0][0]; }        // (":58.6", the last minute)
        found.push([x0, R[0][1], x1, R[0][3], m]);
      }
    }
    return found;
  }
  // runs of digit-sized shapes side by side, colon or not: where a clock could be (used once it's known where to look)
  function runs(g, w, h) {
    var out = [], lv = [80, 120, 160, 200];
    for (var k = 0; k < lv.length * 2; k++) {
      var S = shapes(g, w, h, lv[k % lv.length], k < lv.length).filter(function (s) { var sh = s[3] - s[1] + 1, sw = s[2] - s[0] + 1; return sh >= h * 0.3 && sw <= sh * 1.25; }).sort(function (a, b) { return a[0] - b[0]; });
      if (S.length < 3 || S.length > 7) continue; out.push([S[0][0], Math.min.apply(null, S.map(function (s) { return s[1]; })), S[S.length - 1][2], Math.max.apply(null, S.map(function (s) { return s[3]; })), 0]);
    }
    return out;
  }
  // where the networks put their clock, in a picture 640 wide (x0, y0, x1, y1): tried first. Anything else is looked for
  var SPOTS = [[534, 329, 578, 343], [300, 311, 340, 327], [303, 304, 339, 318], [411, 320, 459, 334], [304, 313, 339, 330], [568, 292, 599, 306], [521, 304, 548, 317], [580, 299, 611, 313], [582, 318, 613, 332], [571, 307, 608, 322], [446, 312, 480, 328], [409, 310, 451, 326], [20, 285, 55, 300], [114, 294, 158, 310], [32, 309, 69, 325], [98, 333, 131, 347], [512, 329, 552, 345], [563, 307, 606, 323]];
  // one clock, made black on white and big. Only what's digit-sized is kept: not the panel's edge, not the shot clock beside it
  function cut(cv, b, x) {
    var h = b[3] - b[1], p = x == null ? h * 0.35 : x, sx = Math.max(0, b[0] - p), sy = Math.max(0, b[1] - p * 0.95), sw = Math.min(cv.width, b[2] + p) - sx, sh = Math.min(cv.height, b[3] + p * 0.95) - sy, K = 46 / h, W = Math.round(sw * K), H = Math.round(sh * K), t = document.createElement("canvas"); if (W < 20 || H < 20) return null; t.width = W; t.height = H;
    var c = t.getContext("2d", { willReadFrequently: true }); c.imageSmoothingQuality = "high"; c.drawImage(cv, sx, sy, sw, sh, 0, 0, W, H); var g = grayOf(t), hist = new Uint32Array(256), i, T = W * H, sum = 0, wb = 0, sb = 0, mx = 0, th = 127; for (i = 0; i < T; i++) hist[g[i]]++; for (i = 0; i < 256; i++) sum += i * hist[i];
    for (i = 0; i < 256; i++) { wb += hist[i]; if (!wb) continue; var wf = T - wb; if (!wf) break; sb += i * hist[i]; var z = wb * wf * Math.pow(sb / wb - (sum - sb) / wf, 2); if (z > mx) { mx = z; th = i; } }
    var lo = 0, hi = 0, nl = 0, nh = 0; for (i = 0; i < T; i++) if (g[i] <= th) { lo += g[i]; nl++; } else { hi += g[i]; nh++; } lo /= nl || 1; hi /= nh || 1; if (hi - lo < 38) return null;          // (nothing written here)
    var ways = []; [[nl > nh, 0.5], [nl <= nh, 0.5], [nl > nh, 0.72], [nl > nh, 0.32], [nl > nh, 0.9], [nl > nh, 1.16]].forEach(function (q) { ways.push(q); }); return ways.map(function (way) {
      var light = way[0];
      // (light: light digits on a dark panel)
      var mid = light ? lo + (hi - lo) * way[1] : hi - (hi - lo) * way[1], D = shapes(g, W, H, light ? mid : Math.floor(mid), light, 1).filter(function (s) { var a = s[3] - s[1] + 1, q = s[2] - s[0] + 1; return a >= 18 && a <= 60 && q <= a * 4.6 && q >= a * 0.1 && s[0] > 0 && s[2] < W - 1 && s[1] > 0 && s[3] < H - 1; });
      // (the row they stand in: the one nearest the middle that holds the most of them)
      var row = null; D.forEach(function (s) { var R = D.filter(function (q) { return Math.abs(q[1] - s[1]) < 6 && Math.abs(q[3] - s[3]) < 6; }), wd = R.reduce(function (z, q) { return z + q[2] - q[0]; }, 0) - Math.abs((s[1] + s[3]) / 2 - H / 2) * 1.5; if (!row || wd > row.wd) { row = R; row.wd = wd; } }); if (!row) return null; D = row;
      D.sort(function (a, b) { return a[0] - b[0]; }); var x0 = D[0][0], x1 = D[D.length - 1][2], y0 = Math.min.apply(null, D.map(function (s) { return s[1]; })), y1 = Math.max.apply(null, D.map(function (s) { return s[3]; })), dh = y1 - y0 + 1; if (x1 - x0 < dh * 1.15) return null;
      var o = document.createElement("canvas"); o.width = x1 - x0 + 41; o.height = dh + 40; var q = o.getContext("2d", { willReadFrequently: true }); q.fillStyle = "#fff"; q.fillRect(0, 0, o.width, o.height); var w2 = x1 - x0 + 9, h2 = dh + 8, d = q.createImageData(w2, h2), k = 255 / (hi - lo);
      for (var y = 0; y < h2; y++) for (var xx = 0; xx < w2; xx++) { var gx = x0 - 4 + xx, gy = y0 - 4 + y, v = 255, j = (y * w2 + xx) * 4; if (gx >= 0 && gy >= y0 - 1 && gx < W && gy <= y1 + 1 && gy < H) { v = (g[gy * W + gx] - lo) * k; v = light ? 255 - v : v; v = Math.max(0, Math.min(255, (v - 128) * 0.8 + 128)); } d.data[j] = d.data[j + 1] = d.data[j + 2] = v; d.data[j + 3] = 255; }
      q.putImageData(d, 16, 16); return o;
    });
  }
  // what was read -> the seconds left it can mean, the likeliest first ("137": 1:37, or 13.7 in the last minute)
  function meanings(t) {
    t = String(t || "").replace(/[^0-9:.]/g, ""); var q, out = [], add = function (v) { if (v != null && v <= 720 && out.indexOf(v) < 0) out.push(v); }, ms = function (a, b) { return +b < 60 ? +a * 60 + +b : null; };
    if ((q = /^(\d{1,2}):(\d\d)$/.exec(t))) { add(ms(q[1], q[2])); return out; }
    if ((q = /^:?(\d{1,2})\.(\d)$/.exec(t))) { if (+q[1] < 60) add(+q[1] + +q[2] / 10); return out; }
    t = t.replace(/[:.]/g, ""); if (t.length === 3) { add(ms(t[0], t.slice(1))); if (+t.slice(0, 2) < 60) add(+t.slice(0, 2) + +t[2] / 10); } else if (t.length === 4) add(ms(t.slice(0, 2), t.slice(2))); return out;
  }
  var WAY = [0, 1, 2, 3, 4, 5], WON = [0, 0, 0, 0, 0, 0];
  function readBox(w, cv, b, x) {
    var L = cut(cv, b, x) || [], out = null;
    return WAY.slice().reduce(function (pr, i) { return pr.then(function () { var o = L[i]; if (!o || (out && out.conf > 82)) return; return w.recognize(o).then(function (r) { var t = r.data.text.trim(), c = r.data.confidence, M = meanings(t), sure = /^\d{1,2}:\d\d$|^:?\d{1,2}\.\d$/.test(t); if (!sure) c -= 12; if (M.length && c > 45 && (!out || c > out.conf)) { if (c > 80) { WON[i]++; WAY.sort(function (a, b) { return WON[b] - WON[a]; }); } out = { clk: M[0], alt: M[1], conf: c, sure: sure, box: b, txt: t }; } }); }); }, Promise.resolve()).then(function () { return out; });
  }
  // a picture's clock. cv: the bottom of the picture, 640 wide scale k, its top at y0. spot: the place it's in, once known -- else every place, and what looks like a clock
  function readStrip(w, cv, k, y0, spot) {
    var at = function (b) { return [b[0] * k, (b[1] - y0) * k, b[2] * k, (b[3] - y0) * k]; };
    if (spot) return readBox(w, cv, at(spot));
    var got = [], B = big(cv), C = clocks(grayOf(B), B.width, B.height), L = SPOTS.slice(); C.sort(function (a, b) { return b[4] - a[4]; }).slice(0, 6).forEach(function (c) { var q = [c[0] / UP / k, c[1] / UP / k + y0, c[2] / UP / k, c[3] / UP / k + y0]; if (!L.some(function (s) { return Math.abs(s[0] + s[2] - q[0] - q[2]) < 22 && Math.abs(s[1] + s[3] - q[1] - q[3]) < 7; })) L.push(q); });
    return L.reduce(function (pr, b) { return pr.then(function () { return readBox(w, cv, at(b)).then(function (r) { if (r) { r.box = b; got.push(r); } }); }); }, Promise.resolve()).then(function () { return got; });
  }

  // ------------------------------------------------------------ from readings to baskets
  function elapsed(per, clk) { return per <= 4 ? per * 720 - clk : 2880 + (per - 4) * 300 - clk; }
  // the quarter of each reading, and the ones that don't fit dropped: the longest run that only goes forward in the game
  function chain(reads, pers, dur) {
    var R = reads.slice().sort(function (a, b) { return a.t - b.t; }), end = elapsed(pers, 0), P = [], i, j;
    R.forEach(function (r) { [r.clk, r.alt].forEach(function (clk, n) { if (clk != null) for (var p = 1; p <= pers; p++) { if (p > 4 && clk > 300) continue; var el = elapsed(p, clk); P.push({ t: r.t, el: el, per: p, clk: clk, w: (n ? 0.5 : r.sure === false ? 0.7 : 1) * (1 - 0.35 * Math.min(1, Math.abs(el / end - r.t / dur) * 2)) }); } }); });
    for (i = 0; i < P.length; i++) { P[i].s = P[i].w; P[i].b = -1; for (j = i - 1; j >= 0 && j > i - 900; j--) { var dt = P[i].t - P[j].t, de = P[i].el - P[j].el; if (dt <= 0.01 || de < -1.2) continue; var run = Math.abs(de - dt) < 1.6 || Math.abs(de) < 1.1 ? 0.25 : 0; if (P[j].s + P[i].w + run > P[i].s) { P[i].s = P[j].s + P[i].w + run; P[i].b = j; } } }
    var top = -1; for (i = 0; i < P.length; i++) if (top < 0 || P[i].s > P[top].s) top = i; var out = []; while (top >= 0) { out.unshift(P[top]); top = P[top].b; } return out;
  }
  // when the game clock says el -> the moment in the video, or null when that bit of the game isn't in it
  function place(C, el) {
    var a = null, b = null, n = -1; for (var i = 0; i < C.length; i++) { if (C[i].el <= el + 0.6) { a = C[i]; n = i; } else { b = C[i]; break; } }
    // (the clock can stand still on that second after the basket -- the end of a quarter, a foul -- while the video goes on: the
    //  basket is when the clock got there, not when it left)
    if (a && Math.abs(a.el - el) < 1.2) { var f = n; while (f > 0 && Math.abs(C[f - 1].el - a.el) < 0.35 && a.t - C[f - 1].t < 40) f--; if (a.t - C[f].t > 1.7) return C[f].t + Math.max(0, el - C[f].el); }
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
    var dead = false, reads = [], jobs = [], P = [], dur = 0, t0 = performance.now(), cap = o.cap, v = cap.video, ended = null, gear = 0, stalls = [], spot = null, seen = [], held = [], pers = o.periods || 4, made = [];
    cap.stream.getVideoTracks()[0].addEventListener("ended", function () { ended = new Error("Sharing was stopped before the video was read."); });
    var espn = Promise.resolve(o.espn || fetch("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=" + encodeURIComponent(o.g)).then(function (x) { return x.json(); })); espn.then(function (j) { (j.plays || []).forEach(function (p) { if (p.period && p.period.number > pers) pers = p.period.number;  if (p.scoringPlay && p.period && p.clock && !/free throw/i.test((p.type && p.type.text) || "")) made.push(elapsed(p.period.number, clockOf(p.clock.displayValue))); }); }, function () {});
    // four players, the whole width of the picture (the score can be in either corner), the bottom third of it
    var cols = innerWidth >= 1140 ? 2 : 1, PW = Math.min(640, Math.floor((innerWidth - 4 * (cols - 1)) / cols), cols === 1 ? Math.floor((innerHeight - 130) / N / LOW * 640) : 640), K = PW / 640, PH = Math.round(360 * K), sw = PW, CROP_H = Math.round(LOW * K), host = o.box; host.innerHTML = ""; host.style.width = cols * (sw + 4) - 4 + "px"; host.style.height = Math.ceil(N / cols) * (CROP_H + 4) - 4 + "px";
    for (var i = 0; i < N; i++) { var d = document.createElement("div"); d.style.cssText = "position:absolute;overflow:hidden;background:#000;left:" + (i % cols) * (sw + 4) + "px;top:" + Math.floor(i / cols) * (CROP_H + 4) + "px;width:" + sw + "px;height:" + CROP_H + "px"; host.appendChild(d); P.push({ d: d, pl: null, seg: null, last: -9 }); }
    var mk = function (q, at) { q.pl = o.player(q.d, o.vid, { play: true, start: at }); q.pl.f.style.cssText = "position:absolute;border:0;max-width:none;left:0;width:" + PW + "px;height:" + PH + "px;top:" + (CROP_H - PH) + "px"; };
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
        // (first: where this broadcast keeps its clock. Pictures are looked at everywhere until one place has given enough clocks;
        //  the pictures seen so far are then read again, just there)
        function found(L, t) {
          L.forEach(function (r) { seen.push({ b: r.box, c: r.conf, clk: r.clk, t: t }); }); var best = null, all = {};
          seen.forEach(function (x) { var k = x.b.map(Math.round).join(), q = all[k] || (all[k] = { b: x.b, n: 0, c: 0, v: {} }); q.n++; q.c += x.c; q.v[Math.round(x.clk)] = 1; }); Object.keys(all).forEach(function (k) { var q = all[k]; q.s = Object.keys(q.v).length * q.c / q.n; if (!best || q.s > best.s) best = q; });
          if (best && Object.keys(best.v).length >= 7) { spot = best.b; jobs = held.concat(jobs); held = []; }
        }
        if (window.BAReelScan) BAReelScan.state = function () { return { spot: spot, reads: reads.length, jobs: jobs.length, held: held.length, seen: seen.length, rate: RATES[gear], dur: dur }; };
        function pump() { W.forEach(function (w, i) { if (busy[i] || !jobs.length) return; busy[i] = true; var j = jobs.shift(), known = spot; readStrip(w, j.cv, K, TOPY, known).then(function (r) { if (known) { if (r) reads.push({ t: j.t, clk: r.clk, alt: r.alt, sure: r.sure }); } else { if (held.length < 400) held.push(j); if (!spot) found(r, j.t); else { jobs.unshift(held.pop()); } } }).catch(function () {}).then(function () { busy[i] = false; pump(); }); }); }
        function step() {
          var now = performance.now(); if (o.stopped && o.stopped()) { stop(); return rej(new Error("stopped")); } if (ended) { stop(); return rej(ended); }
          if (document.hidden) { slow = now; return; }
          if (!dur) { if (P[0].pl.dur > 30) { dur = P[0].pl.dur; start(); slow = now; } else if (P[0].pl.err || now - t0 > 30000) { stop(); rej(new Error("YouTube's player didn't start. Try again.")); } return; }
          var left = 0, rest = 0;
          P.forEach(function (q) {
            if (!q.pl) { left++; rest += q.seg[1] - q.seg[0]; return; } if (!q.seg) return;
            if (q.pl.ok && q.pl.rate !== RATES[gear] && now - (q.rt || 0) > 1500) { q.rt = now; q.pl.cmd("setPlaybackRate", [RATES[gear]]); }
            // (the connection can't keep up: YouTube's buttons come up over the clock each time it waits -- a little slower, then)
            if (q.pl.state === 3 && q.was === 1) { stalls.push(now); stalls = stalls.filter(function (x) { return now - x < 15000; }); if (stalls.length >= 3 && gear < 3) { gear++; stalls = []; } } q.was = q.pl.state;
            var t = q.pl.now(); if (q.pl.state !== 1 && q.pl.state !== 3 && now - (q.kick || 0) > 3000 && t < q.seg[1]) { q.kick = now; q.pl.cmd("playVideo"); }
            if (t >= q.seg[1] || q.pl.state === 0) { q.seg = null; return; } left++; rest += q.seg[1] - Math.max(t, q.seg[0]);
            if (q.pl.state !== 1 || !v.videoWidth || t - q.last < 0.9 && t >= q.last) return;
            // (the picture shared is a moment old: about a tenth of a second)
            var b = q.d.getBoundingClientRect(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight, cv = document.createElement("canvas"); cv.width = sw; cv.height = CROP_H; cv.getContext("2d", { willReadFrequently: true }).drawImage(v, b.left * kx, b.top * ky, b.width * kx, b.height * ky, 0, 0, sw, CROP_H);
            q.last = t; if (jobs.length > 400) jobs.splice(Math.floor(Math.random() * 300), 1); jobs.push({ t: t - 0.15 * q.pl.rate, cv: cv });
          });
          pump();
          // a player that's finished takes a part that's still unread, or half of the longest one left
          P.forEach(function (q) {
            if (q.seg || !q.pl) return; var big = null; P.forEach(function (x) { if (x.seg && x.pl && x.seg[1] - Math.max(x.pl.now(), x.seg[0]) > 40 && (!big || x.seg[1] - x.pl.now() > big.seg[1] - big.pl.now())) big = x; });
            if (big) { var m = (Math.max(big.pl.now(), big.seg[0]) + big.seg[1]) / 2; q.seg = [m - 3, big.seg[1]]; big.seg[1] = m; } else if (todo.length) { var G = todo.shift(); q.seg = [Math.max(0, G[0] - 4), G[1] + 1]; } else return;
            q.last = -9; q.pl.seek(q.seg[0]); left++;
          });
          if (pass === 1) o.on(Math.min(0.88, Math.max(0, 1 - rest / dur) * 0.88), reads.length);
          if (!left && !todo.length && held.length && !spot) { jobs = []; held = []; }
          if (!left && !todo.length && !jobs.length && busy.indexOf(true) < 0) {
            var C = chain(reads, pers, dur); if (pass === 1) { pass = 2; todo = gaps().filter(function (G) { var a = null, b = null; C.forEach(function (c) { if (c.t <= G[0] + 0.1) a = c; if (!b && c.t >= G[1] - 0.1) b = c; }); var lo = a ? a.el + 6 : 0, hi = b ? b.el - 2.5 : elapsed(pers, 0); return made.some(function (e) { return e > lo && e < hi; }); }).sort(function (x, y) { return (y[1] - y[0]) - (x[1] - x[0]); }).slice(0, 10); gear = Math.min(gear, 1); o.on(0.92, reads.length); if (todo.length) return; }
            clearInterval(tick); return res({ chain: C, dur: dur, reads: reads });
          }
          if (now - slow > 12 * 60e3) { clearInterval(tick); res({ chain: chain(reads, pers, dur), dur: dur, reads: reads }); }
        }
      });
    }).then(function (r) {
      if (r.chain.length < 20) throw new Error("The score bug couldn\u2019t be read in this video. Mark the plays yourself instead.");
      o.on(0.95, r.reads.length); dur = r.dur;
      return espn.then(function (j) {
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
  window.BAReelScan = { can: can, share: share, read: read, ready: readers, _strip: readStrip, _box: readBox, SPOTS: SPOTS, _readers: readers, _chain: chain, _place: place, _plays: plays, _floor: floorAt };
})();
