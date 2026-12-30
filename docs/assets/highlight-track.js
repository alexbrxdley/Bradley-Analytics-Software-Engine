/* Track the highlights: Bradley Video Tracking Software (assets/film/ba-track.js -- the same engine as the Film Room and
   the Celtics video on the home page) drawn live over a YouTube highlight video as it plays (the big one above the live
   game windows, not the small one in the corner).

   A YouTube video plays in YouTube's own frame, whose picture a page isn't allowed to read. So the switch asks the
   browser to share this tab with the page itself (Chrome and Edge on a computer: one click, "Share this tab"). Only the
   video's own rectangle is kept from the shared tab (Element Capture / Region Capture where the browser has them;
   otherwise it's cut out of the frame here) and goes to the engine: the full tracker (every player followed with his own
   identity, the camera's motion taken out, jersey numbers read), with each player's ring gliding under him at the
   screen's own rate, nothing at all during close-ups and replays, and the video never slowed. Nothing leaves the computer.

   BAHLTrack.supported()          whether this browser can do it
   BAHLTrack.start(el, onStop)    start tracking the video inside el (the player's box); onStop(reason) when it ends
   BAHLTrack.stop()               stop */
(function () {
  "use strict";
  if (window.BAHLTrack) return;
  var TOUCH = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var S = null;           // the running session
  var BASE = new URL("assets/film/", document.baseURI).href;

  function supported() { return !TOUCH && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !!window.Worker && !!window.OffscreenCanvas; }

  function engineJs() {
    if (window.BATrack) return Promise.resolve(window.BATrack);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = BASE + "ba-track.js?v=13"; sc.onload = function () { res(window.BATrack); }; sc.onerror = function () { rej(new Error("The tracker couldn't load.")); }; document.head.appendChild(sc); });
  }
  var ready0 = null;
  function worker() { if (ready0) { var w = ready0; ready0 = null; return w.catch(function () { return worker(); }); } return engineJs().then(function (T) { return T.liveEngine({ fps: 10 }); }); }
  // (the tracker loaded ahead: the pointer is on its way to the switch, or the switch was on last time)
  function warm() { if (ready0 || S || R || !supported()) return; ready0 = worker(); ready0.catch(function () {}); }

  // (the tracker's files fetched quietly while the video starts, so switching it on doesn't wait for a download)
  var had = false;
  function fetchAhead() {
    if (had || !supported() || (navigator.connection && (navigator.connection.saveData || /2g/.test(navigator.connection.effectiveType || "")))) return; had = true;
    ["ort/ort.webgpu.min.js", "ort/ort-wasm-simd-threaded.jsep.mjs", "engine.html?v=1", "models/ba-players-d.onnx", "ort/ort-wasm-simd-threaded.jsep.wasm", "models/jersey-48.onnx"].reduce(function (p, f) { return p.then(function () { return fetch(BASE + f, { priority: "low" }).then(function (r) { return r.arrayBuffer(); }).catch(function () {}); }); }, Promise.resolve());
  }

  // ------------------------------------------------------------ the picture: the shared tab, cut to the video
  function capture(el) {
    var fr0 = el.querySelector("iframe"), tg = (fr0 && fr0.parentElement) || el; tg.style.isolation = "isolate"; tg.style.transformStyle = "flat";
    var opts = { video: { frameRate: { ideal: 24, max: 30 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude" };
    return navigator.mediaDevices.getDisplayMedia(opts).then(function (stream) {
      var track = stream.getVideoTracks()[0];
      var set = track.getSettings ? track.getSettings() : {};
      // (a window or the whole screen -- all that Safari and Firefox offer: the video is found in it, see locate())
      if (set.displaySurface !== "browser") return (track.applyConstraints ? track.applyConstraints({ frameRate: { ideal: 30, max: 30 } }).catch(function () {}) : Promise.resolve()).then(function () { return { stream: stream, track: track, how: "found", target: tg }; });
      // Element Capture: only the player's own box, whole, whatever is drawn over it (the rings aren't in the picture the
      // tracker sees). The browser gives it only for a box that stands on its own (isolated, flat) -- an iframe never does,
      // so it's asked of the box around it. Where it isn't there, or stays black, the whole tab is taken and the video is
      // cut out of it here, which always works.
      var fr = el.querySelector("iframe"), target = (fr && fr.parentElement) || el;
      if (!(window.RestrictionTarget && track.restrictTo)) return { stream: stream, track: track, how: "none", target: target };
      return RestrictionTarget.fromElement(target).then(function (t) { return track.restrictTo(t); }).then(function () { return "element"; }).catch(function () { return "none"; })
        // (no bigger than the tracker looks at: a whole 4K screen handed over thirty times a second is what makes a page crawl)
        .then(function (how) { var W = how === "element" ? [1120, 630] : [1680, 1050]; return (track.applyConstraints ? track.applyConstraints({ width: { max: W[0] }, height: { max: W[1] }, frameRate: { ideal: 24, max: 24 } }).catch(function () {}) : Promise.resolve()).then(function () { return how; }); })
        .then(function (how) { return { stream: stream, track: track, how: how, target: target }; });
    });
  }

  // ------------------------------------------------------------ the drawing over the video
  function overlay(el) {
    var cv = document.createElement("canvas");
    cv.className = "bahl-cv";
    cv.setAttribute("aria-hidden", "true");
    // (outside the player, laid over it: so the tab's picture -- where only the video itself is kept -- never sees it)
    document.body.appendChild(cv);
    return cv;
  }
  function placeOver(cv, el) {
    var r = el.getBoundingClientRect(), dpr = Math.min(1.5, window.devicePixelRatio || 1);
    var bx = el.closest ? el.closest(".bam") : null, z = bx && bx.classList.contains("float") ? "2147483001" : "91";   // (just over the player: under the menus and cards)
    if (cv.style.zIndex !== z) cv.style.zIndex = z;
    cv.style.left = r.left + "px"; cv.style.top = r.top + "px"; cv.style.width = r.width + "px"; cv.style.height = r.height + "px";
    var w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    cv.style.display = r.width > 40 && r.bottom > 0 && r.top < innerHeight ? "block" : "none";
    return { w: r.width, h: r.height, dpr: dpr };
  }
  // ------------------------------------------------------------ the names: both teams' rosters (number -> last name)
  // A jersey number on only one of the two rosters names him straight away, and tells which colour that team wears; a
  // number on both rosters is named once the colours are known.
  function rosters(info) {
    if (!info || !info.home || !info.away) return Promise.resolve(null);
    var season = (function () { var d = new Date(), y = d.getFullYear() - (d.getMonth() < 8 ? 1 : 0); return y + "-" + String((y + 1) % 100).padStart(2, "0"); })();
    return fetch(new URL("data/dash/static.json", document.baseURI).href).then(function (r) { return r.json(); }).then(function (st) {
      var idOf = {}; (st.teams || []).forEach(function (t) { idOf[t.abbreviation] = t.id; });
      return Promise.all([info.home, info.away].map(function (tri) {
        if (!idOf[tri]) return {};
        return fetch("/nba/stats/commonteamroster?LeagueID=00&Season=" + season + "&TeamID=" + idOf[tri]).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
          var set = j && j.resultSets && j.resultSets[0], out = {};
          if (!set) return out;
          var h = set.headers, iN = h.indexOf("NUM"), iP = h.indexOf("PLAYER");
          set.rowSet.forEach(function (row) { var n = String(row[iN] || "").trim(), nm = String(row[iP] || "").trim().split(" "); if (n) out[n] = nm.slice(1).join(" ").toUpperCase() || nm[0].toUpperCase(); });
          return out;
        }).catch(function () { return {}; });
      }));
    }).then(function (r) { return r; }).catch(function () { return null; });
  }
  function namer(R) {
    var vote = { A: [0, 0], B: [0, 0] };                   // votes: tracker colour A/B -> roster 0 (home) / 1 (away)
    return function (num, team) {
      if (!R) return null;
      var n = String(num), a = R[0][n], b = R[1][n];
      if (a && !b) { if (vote[team]) vote[team][0]++; return a; }
      if (b && !a) { if (vote[team]) vote[team][1]++; return b; }
      if (a && b && vote[team]) { var v = vote[team]; if (v[0] > v[1] + 2) return a; if (v[1] > v[0] + 2) return b; }
      return null;
    };
  }

  // the digital court under the video (assets/film/ba-board.js)
  // the league's own record of each play in this video (the Highlight Index says which play is where): who, from where, how
  // far, and whether it went in -- so the result of a shot never rests on seeing the ball drop
  function official(info) {
    var M = window.BAMini, vid = M && M.vid && M.vid(); if (!vid || !info || !info.game) return Promise.resolve([]);
    return new Promise(function (res, rej) { if (window.BAHLIndex) return res(); var sc = document.createElement("script"); sc.src = "/assets/hl-index.js?v=4"; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); })
      .then(function () { return Promise.all([window.BAHLIndex.get(vid), info.game()]); }).then(function (r) {
        var ix = r[0], g = r[1] || {}; if (!ix || !ix.plays) return [];
        return ix.plays.filter(function (p) { return p.p && p.p[0]; }).map(function (p) {
          var per = p.per || 1, t = per <= 4 ? per * 720 - (p.clk || 0) : 2880 + (per - 4) * 300 - (p.clk || 0), s = null, bd = 14;
          if (p.k !== "ft") (g.shots || []).forEach(function (q) { if (String(q[1]) !== String(p.p[0][0])) return; var d = Math.abs(q[0] - t); if (d < bd) { bd = d; s = q; } });
          return { s: p.s, e: p.e, per: per, clk: p.clk, kind: p.k, text: p.x || "", team: p.tm || "", id: String(p.p[0][0]), who: p.p[0][1], shot: s ? { made: !!s[5], val: s[6] || 2, x: s[3] / 10, y: s[4] / 10 - 5.25, dist: Math.hypot(s[3], s[4] - 52.5) / 10 } : null };
        });
      }).catch(function () { return []; });
  }
  function board(info, name) {
    return new Promise(function (res) { if (window.BABoard) return res(); var sc = document.createElement("script"); sc.src = BASE + "ba-board.js?v=3"; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); }).then(function () {
      var slot = document.querySelector(".ls-yt-slot"), host = slot && slot.parentNode; if (!host || !window.BABoard) return null;
      return window.BABoard.open(host, { name: name, title: info ? info.away + " at " + info.home : "highlights", official: official(info) });
    });
  }
  // what it's doing, on the video itself: never a switch that's on with nothing to see
  function pill(s) {
    var p = s.pill = document.createElement("div"); p.className = "bahl-pill"; p.setAttribute("role", "status");
    p.style.cssText = "position:fixed;z-index:2147483002;pointer-events:none;padding:7px 13px;border-radius:999px;background:rgba(10,10,12,.82);border:1px solid rgba(212,175,55,.75);color:#F5D370;font:600 12.5px/1.25 Inter,system-ui,sans-serif;letter-spacing:.02em;max-width:86%;transition:opacity .35s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    document.body.appendChild(p); var had = 0;
    (function tell() {
      if (S !== s || !p.isConnected) { p.remove(); return; }
      var r = (s.target || s.el).getBoundingClientRect(), st = s.live && s.live.stats(), n = st ? st.players || 0 : 0, M = window.BAMini; if (n >= 4) had = performance.now();
      var t = !s.stream ? "Your browser is asking to share: pick \u201cThis tab\u201d, then Share" : !s.live ? (s.how === "found" && !s.map ? "Finding the video on your screen\u2026" : "Starting the tracker\u2026") : M && !M.playing() ? "Press play" : !st.answered ? "Loading the player finder\u2026" : n >= 4 ? "" : had && performance.now() - had < 2500 ? "" : had ? "Close-up or replay: back with the game camera" : "Looking for the players\u2026";
      if (t) p.textContent = t; p.style.opacity = t && r.width > 200 && r.bottom > 60 ? 1 : 0; p.style.left = Math.max(8, r.left + 12) + "px"; p.style.top = Math.max(8, Math.min(innerHeight - 44, r.bottom - 78)) + "px"; setTimeout(tell, 250);
    })();
  }
  function start(el, onStop, info) {
    stop("restart");
    if (!supported()) return Promise.reject(new Error("Tracking a highlight works in Chrome or Edge on a computer."));
    var s = { el: el, objs: [], onStop: onStop, busy: false, colors: null };
    S = s; pill(s);
    s.info = info; s.names = rosters(info).then(function (R) { s.name = R ? namer(R) : null; return R && Object.keys(R[0]).length && Object.keys(R[1]).length ? [Object.keys(R[0]), Object.keys(R[1])] : null; });
    return Promise.all([capture(el).then(function (c) { if (S === s) { s.stream = c.stream; s.how = c.how; s.target = c.target; } return c; }), worker()]).then(function (r) {
      if (S !== s) { r[0].stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = r[0].stream; s.how = r[0].how; s.w = r[1]; s.target = r[0].target;
      s.video = document.createElement("video"); s.video.muted = true; s.video.playsInline = true; s.video.srcObject = s.stream; s.video.play().catch(function () {});
      return pictures(s.video, 1800).then(function (ok) {
        if (ok || s.how !== "element") return ok;
        return r[0].track.restrictTo(null).catch(function () {}).then(function () { s.how = "none"; return pictures(s.video, 2500); });
      }).then(function (ok) {
        if (!ok) throw new Error("The browser didn't hand over the picture. Turn the switch off and on, and pick \u201cThis tab\u201d.");
      }).then(function () {
        if (s.how !== "found") return;
        return locate(s).then(function (m) {
          if (!m) throw new Error("The video isn't in what was shared. Turn the switch on again and share this window (or this tab), with the video in view.");
          s.map = m; var key = function () { return [screenX, screenY, outerWidth, outerHeight, innerWidth, innerHeight, devicePixelRatio, s.video.videoWidth].join(); }, was = key(), busy = false;
          // (the window moved or resized: found again)
          s.watch = setInterval(function () { var k = key(); if (k === was || busy) return; busy = true; was = k; locate(s).then(function (q) { if (q) s.map = q; busy = false; }); }, 700);
        });
      }).then(function () { go(s, r); });
    }).catch(function (e) {
      if (S === s) stop("error");
      throw e;
    });
  }
  // where this page is in a shared window or screen: four small coloured squares are shown just inside the video's corners for a
  // moment and looked for in the picture. -> { kx, ky, ox, oy }: a spot (x, y) of the page is at (ox + x kx, oy + y ky) there
  function locate(s) {
    var v = s.video, el = s.target || s.el, MK = [[255, 0, 255], [0, 255, 255], [0, 255, 255], [255, 0, 255]], N = 14, divs = [], cv = document.createElement("canvas"), g = cv.getContext("2d", { willReadFrequently: true });
    var show = function () { var r = el.getBoundingClientRect(), x1 = Math.max(0, r.left) + 4, y1 = Math.max(0, r.top) + 4, x2 = Math.min(innerWidth, r.right) - 4 - N, y2 = Math.min(innerHeight, r.bottom) - 4 - N, at = [[x1, y1], [x2, y1], [x1, y2], [x2, y2]];
      at.forEach(function (p, i) { var d = divs[i] || (divs[i] = document.body.appendChild(document.createElement("div"))); d.style.cssText = "position:fixed;z-index:2147483600;pointer-events:none;width:" + N + "px;height:" + N + "px;left:" + p[0] + "px;top:" + p[1] + "px;background:rgb(" + MK[i].join(",") + ")"; }); return at; };
    var hide = function () { divs.forEach(function (d) { d.remove(); }); divs = []; };
    var look = function (at) {
      var W = v.videoWidth, H = v.videoHeight; if (!W || !H) return null; cv.width = W; cv.height = H; g.drawImage(v, 0, 0); var d = g.getImageData(0, 0, W, H).data, B = [[], []], q = 3;
      for (var y = 0; y < H; y += q) for (var x = 0; x < W; x += q) { var o = (y * W + x) * 4, r = d[o], gg = d[o + 1], b = d[o + 2], k = r > 190 && gg < 90 && b > 190 ? 0 : r < 90 && gg > 190 && b > 190 ? 1 : -1; if (k >= 0) { var L = B[k], hit = null; for (var z = 0; z < L.length; z++) if (Math.abs(x - L[z].x2) < 12 && Math.abs(y - L[z].y2) < 14 || (x >= L[z].x1 - 12 && x <= L[z].x2 + 12 && y - L[z].y2 < 12)) { hit = L[z]; break; } if (hit) { hit.x1 = Math.min(hit.x1, x); hit.x2 = Math.max(hit.x2, x); hit.y2 = Math.max(hit.y2, y); hit.n++; } else if (L.length < 60) L.push({ x1: x, x2: x, y1: y, y2: y, n: 1 }); } }
      var best = null, wx = at[3][0] - at[0][0], wy = at[3][1] - at[0][1], c = function (p) { return [(p.x1 + p.x2 + q) / 2, (p.y1 + p.y2 + q) / 2]; }, near = function (L, x, y, t) { return L.some(function (p) { var e = c(p); return Math.hypot(e[0] - x, e[1] - y) < t; }); };
      var M = B[0].filter(function (p) { return p.n >= 3; }), C = B[1].filter(function (p) { return p.n >= 3; });
      M.forEach(function (a) { M.forEach(function (b) { var A = c(a), E = c(b), kx = (E[0] - A[0]) / wx, ky = (E[1] - A[1]) / wy; if (!(kx > 0.25 && kx < 5) || Math.abs(kx / ky - 1) > 0.06) return; if (near(C, E[0], A[1], 8 * kx) && near(C, A[0], E[1], 8 * kx)) best = { kx: kx, ky: ky, ox: A[0] - (at[0][0] + N / 2) * kx, oy: A[1] - (at[0][1] + N / 2) * ky }; }); });
      return best;
    };
    return new Promise(function (res) {
      var n = 0; (function next() { var at = show(); setTimeout(function () { var m = null; try { m = look(at); } catch (e) {} if (m || ++n > 9) { hide(); return res(m); } next(); }, 260); })();
    });
  }
  // two pictures really arrived within so long
  function pictures(v, ms) {
    return new Promise(function (res) {
      var n = 0, over = false, end = function (ok) { if (!over) { over = true; res(ok); } };
      setTimeout(function () { end(n > 0); }, ms);
      (function next() { v.requestVideoFrameCallback(function () { if (++n >= 2) end(true); else next(); }); })();
    });
  }
  // what the tracker finds, kept against the video's own clock, for the digital court and to share
  function keeper(s, time, playing) {
    return function (m) {
      if (!s.vid || !playing() || !m.fw) return;
      var tv = time() - (performance.now() - (m.at || m.sent0 || performance.now())) / 1000, k = 1000 / m.fw, show = Object.assign({}, m.T || {}, m.show || {}), P = [];
      if (!s.fh) s.fh = Math.round(m.fh * k);
      // (ids of this viewing's own: another viewer's stretch of the same video never mixes with it; small enough to be kept)
      if (!s.idBase) s.idBase = 1 + Math.floor(Math.random() * 98);
      var sid = function (id) { return s.idBase * 1000 + (+id - 900000 + 1000) % 1000; }, ren = function (o) { var q = {}; Object.keys(o || {}).forEach(function (id) { q[sid(id)] = o[id]; }); return q; };
      if (m.home) s.home = m.home; show = ren(show); m = Object.assign({}, m, { N: ren(m.N), F: ren(m.F) });
      (m.P || []).forEach(function (p) { var id = String(sid(p[0])); if (show[id] && show[id] !== "ref") P.push([+id, Math.round(p[1] * k), Math.round(p[2] * k), Math.round(p[3] * k), Math.round(p[4] * k)]); });
      var keep = {}; P.forEach(function (p) { keep[p[0]] = show[p[0]]; });
      var N = {}; Object.keys(m.N || {}).forEach(function (id) { if (keep[id]) N[id] = m.N[id]; });
      var F = {}, sc2 = function (v) { return Math.round(v * k * 10) / 10; }; Object.keys(keep).forEach(function (id) { if (m.F && m.F[id]) F[id] = m.F[id]; });
      var B = m.B ? [sc2(m.B[0]), sc2(m.B[1]), sc2(m.B[2]), m.B[3]] : null, H = m.H ? m.H.map(function (v, z) { return z % 3 < 2 ? +(v / k).toPrecision(7) : v; }) : null, Rm = m.R ? m.R.map(function (r) { return r ? r.map(sc2) : null; }) : null;
      var U = m.U ? m.U.map(function (q) { return [Math.round(q[0] * k), Math.round(q[1] * k), q[2]]; }) : null;
      var row = [Math.round(tv * 100) / 100, P, keep, N, m.cut ? 1 : 0, F, B, H, Rm, U], fr = { t: tv, P: P, T: keep, N: N, F: F, B: B, H: H, R: Rm, U: U, cut: !!m.cut };
      s.rec.push(row); if (s.board) s.board.push(fr);
      // (the ball's spots come a moment after their picture: put with it)
      var at = s.byI || (s.byI = {}); at[m.i] = [row, fr]; delete at[m.i - 90];
      if (m.late && at[m.late.i]) at[m.late.i][0][9] = at[m.late.i][1].U = m.late.L.map(function (q) { return [Math.round(q[0] * k), Math.round(q[1] * k), q[2]]; });
      if (performance.now() - s.lastUp > 20000) upload(s);
    };
  }
  // tracked while it's indexed (indexer.html, on your own computer): the same tracker over that page's player, kept for everyone
  // o: { video, crop, target, canvas, clock, playing, vid, info } -> Promise of { stop(), stats() }
  function along(o) {
    var s = { vid: o.vid, rec: [], lastUp: performance.now(), info: o.info, dur: o.dur };
    s.names = rosters(o.info).then(function (R) { s.name = R ? namer(R) : null; return R && Object.keys(R[0]).length && Object.keys(R[1]).length ? [Object.keys(R[0]), Object.keys(R[1])] : null; });
    return engineJs().then(function (T) {
      return T.live({ video: o.video, canvas: o.canvas, crop: o.crop ? function () { return o.playing() ? o.crop() : null; } : null, place: null, fps: 10, badge: false, later: s.names, clock: o.clock, colors: { A: "#F5D370", B: "#DDE3EA" }, name: function (n, t) { return s.name ? s.name(n, t) : null; }, onResult: keeper(s, o.clock, o.playing) });
    }).then(function (L) { return { stop: function () { L.stop(); return upload(s, true); }, stats: function () { return Object.assign({ kept: s.kept || 0, minutes: s.minutes || 0, err: s.err || null }, L.stats()); } }; });
  }
  function go(s, r) {
    if (S !== s) return;
    var el = s.el, target = s.target || el;
    s.cv = overlay(el);
    r[0].track.addEventListener("ended", function () { stop("ended"); });
    var T = window.BATrack;
    // the picture: the video's own rectangle (captured on its own, or cut out of the whole tab here)
    // what's in view of the player's box, in the page's pixels
    var inView = function () { var b = target.getBoundingClientRect(), x1 = Math.max(0, b.left), y1 = Math.max(0, b.top), x2 = Math.min(innerWidth, b.right), y2 = Math.min(innerHeight, b.bottom); return { b: b, x1: x1, y1: y1, x2: x2, y2: y2 }; };
    var crop = function () {
      if (el.classList.contains("float") || s.how === "element") return null;            // (the small one in the corner: not tracked)
      var v = s.video, q = inView(), M = s.map, kx = M ? M.kx : v.videoWidth / innerWidth, ky = M ? M.ky : v.videoHeight / innerHeight, ox = M ? M.ox : 0, oy = M ? M.oy : 0;
      if (q.x2 - q.x1 < 60 || q.y2 - q.y1 < 0.45 * q.b.height) return null;
      var X1 = Math.max(0, ox + q.x1 * kx), Y1 = Math.max(0, oy + q.y1 * ky), X2 = Math.min(v.videoWidth, ox + q.x2 * kx), Y2 = Math.min(v.videoHeight, oy + q.y2 * ky);
      return X2 - X1 > 60 && Y2 - Y1 > 40 ? [X1, Y1, X2 - X1, Y2 - Y1] : null;
    };
    // the part of the whole picture that is: [x, y, w, h] of it (0..1), and the whole one's height for its width
    var part = function () {
      var q = inView(), b = q.b; if (!b.width || !b.height) return null;
      if (s.how !== "element") { if (q.x1 - b.left < 2 && q.y1 - b.top < 2 && b.right - q.x2 < 2 && b.bottom - q.y2 < 2) return null; return [(q.x1 - b.left) / b.width, (q.y1 - b.top) / b.height, (q.x2 - q.x1) / b.width, (q.y2 - q.y1) / b.height, b.height / b.width]; }
      // (captured on its own, but the browser only gave what's on screen)
      var v = s.video, want = b.width / b.height, got = v.videoWidth / Math.max(1, v.videoHeight); if (Math.abs(got / want - 1) < 0.03) return null;
      return [(q.x1 - b.left) / b.width, (q.y1 - b.top) / b.height, (q.x2 - q.x1) / b.width, (q.y2 - q.y1) / b.height, b.height / b.width];
    };
    var place = function () { var g = placeOver(s.cv, target); return { x: 0, y: 0, w: g.w, h: g.h }; };
    // (the two teams in gold and silver: a broadcast's light and its floor make a jersey's own colour unreliable to read)
    // (what it finds is kept with the video's own time, and shared: anyone who opens this video later -- a phone too --
    // sees the players tracked straight away, drawn from it, with no work on their device)
    var M = window.BAMini; s.vid = M && M.vid && M.vid(); s.dur = function () { return M.dur ? M.dur() : 0; }; s.rec = []; s.lastUp = performance.now();
    var record = keeper(s, function () { return M.time(); }, function () { return M.playing() && !el.classList.contains("float"); });
    return T.live({ video: s.video, canvas: s.cv, crop: s.how !== "element" ? crop : null, part: part, place: place, wide: true, fps: 10, badge: true, later: s.names, colors: { A: "#F5D370", B: "#DDE3EA" }, name: function (n, t) { return s.name ? s.name(n, t) : null; }, onResult: record })
      .then(function (L) { if (S !== s) { if (L) L.stop(); return; } s.live = L; board(s.info, function (n, t) { return s.name ? s.name(n, t) : null; }).then(function (b) { if (S !== s) { if (b) b.close(); return; } s.board = b; }); (function keep() { if (S !== s) return; placeOver(s.cv, target); s.raf = requestAnimationFrame(keep); })(); });
  }
  // ------------------------------------------------------------ shared tracking (the worker keeps it: worker/src/track.js)
  var got = {}, known = {};
  function dataFor(vid) {
    if (!vid) return Promise.resolve(null);
    if (!got[vid]) got[vid] = fetch("/track/" + encodeURIComponent(vid)).then(function (r) { return r.ok ? r.json() : null; }).then(function (ix) {
      var ks = ix && ix.parts ? Object.keys(ix.parts) : []; if (!ks.length || !window.DecompressionStream) return null;
      return Promise.all(ks.map(function (k) { return fetch("/track/" + encodeURIComponent(vid) + "/" + k).then(function (r) { return r.ok ? r.blob() : null; }).then(function (bl) { return bl && new Response(bl.stream().pipeThrough(new DecompressionStream("gzip"))).json(); }).catch(function () { return null; }); })).then(function (P) {
        P = P.filter(function (q) { return q && Array.isArray(q.frames); }); var home = {}, fr = [];
        // (the home team is "A" for everyone. Which team that is may only have been worked out part of the way through a viewing)
        P.forEach(function (q) { if (q.home === "A" || q.home === "B") home[q.sess] = q.home; });
        P.forEach(function (q) { var f = clean(q.frames); fr = fr.concat(home[q.sess] === "B" ? f.map(swap) : f); });
        fr.sort(function (x, y) { return x[0] - y[0]; }); numbersThrough(fr); return { fw: 1000, fh: Math.max(200, Math.min(2000, P.length ? +P[0].fh || 562 : 562)), frames: fr, dur: ix.dur || 0 };
      });
    }).then(function (d) { return d && d.frames.filter(function (q) { return q[1].length >= 4; }).length > 40 ? d : null; }).catch(function () { return null; }).then(function (d) { known[vid] = d; return d; });
    return got[vid];
  }
  // (what comes from the store is only ever numbers in their places: anything else is left out)
  function clean(frames) {
    var ok = function (a, n) { return Array.isArray(a) && a.length === n && a.every(function (v) { return typeof v === "number" && isFinite(v); }) ? a : null; };
    return frames.slice(0, 4000).filter(function (f) { return Array.isArray(f) && f[0] >= 0 && f[0] < 36000 && Array.isArray(f[1]); }).map(function (f) {
      var P = f[1].slice(0, 14).filter(function (p) { return ok(p, 5); }), T = {}, N = {}, F = {}, s = f[2] || {}, n = f[3] || {}, w = f[5] || {};
      P.forEach(function (p) { var id = p[0]; if (/^[AB?]$/.test(s[id])) T[id] = s[id]; if (/^\d{1,2}$/.test(n[id])) N[id] = String(n[id]); if (ok(w[id], 2)) F[id] = w[id]; });
      return [f[0], P, T, N, f[4] ? 1 : 0, F, ok(f[6], 4), ok(f[7], 9), Array.isArray(f[8]) ? f[8].slice(0, 2).map(function (r) { return ok(r, 3); }) : null, Array.isArray(f[9]) ? f[9].slice(0, 4).filter(function (u) { return ok(u, 3); }) : null];
    });
  }
  // a player's number, read at any moment he was followed, is his from the first picture to the last of that stretch
  function numbersThrough(fr) {
    var run = {}, all = [];
    fr.forEach(function (f) { f[1].forEach(function (p) { var id = p[0], r = run[id]; if (!r || f[0] - r.t > 3) { r = run[id] = { v: {}, L: [] }; all.push(r); } r.t = f[0]; r.L.push(f); r.id = id; var n = f[3][id]; if (n) r.v[n] = (r.v[n] || 0) + 1; }); });
    all.forEach(function (r) { var k = Object.keys(r.v).sort(function (a, b) { return r.v[b] - r.v[a]; }); if (k.length && r.v[k[0]] >= 3 && r.v[k[0]] > 1.5 * (r.v[k[1]] || 0)) r.n = k[0]; });
    // (never two of a team with one number: the one it was really read on in that picture keeps it)
    all.forEach(function (r) { if (!r.n) return; r.L.forEach(function (f) { var tm = f[2][r.id], id; for (id in f[3]) if (+id !== r.id && f[3][id] === r.n && f[2][id] === tm) return; f[3][r.id] = r.n; }); });
  }
  function swap(f) { var T = {}; Object.keys(f[2]).forEach(function (id) { T[id] = f[2][id] === "A" ? "B" : f[2][id] === "B" ? "A" : f[2][id]; }); f = f.slice(); f[2] = T; return f; }
  // sent a minute of the video at a time, packed here (the server only puts it away: worker/src/track.js), as each minute is over
  function upload(s, last) {
    s.lastUp = performance.now(); if (!s.vid || !s.rec.length || !window.CompressionStream) return s.up || Promise.resolve();
    var by = {}, now = Math.floor(s.rec[s.rec.length - 1][0] / 60), rest = [];
    s.rec.forEach(function (f) { var k = Math.floor(f[0] / 60); if (k === now && !last) rest.push(f); else (by[k] || (by[k] = [])).push(f); }); s.rec = rest;
    Object.keys(by).forEach(function (k) {
      var fr = by[k], seen = fr.filter(function (f) { return f[1].length >= 4; }).length; if (fr.length < 10 || seen < 5) return;
      var send = function (tries) {
        return new Response(new Blob([JSON.stringify({ fw: 1000, fh: s.fh || 562, home: s.home || null, sess: s.idBase || 0, frames: fr })]).stream().pipeThrough(new CompressionStream("gzip"))).blob().then(function (z) {
          return fetch("/track/" + encodeURIComponent(s.vid) + "/" + k, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Seen": String(seen), "X-Dur": String(Math.round((s.dur && s.dur()) || 0)) }, body: z, keepalive: !!last && z.size < 60000 });
        }).then(function (r) { if (r.ok) { s.kept = (s.kept || 0) + seen; s.minutes = (s.minutes || 0) + 1; s.err = null; delete got[s.vid]; delete known[s.vid]; } else return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || "the server said " + r.status); }); })
          .catch(function (e) { s.err = String(e && e.message || e); if (tries > 0) return new Promise(function (r) { setTimeout(r, 2500); }).then(function () { return send(tries - 1); }); });
      };
      s.up = (s.up || Promise.resolve()).then(function () { return send(2); });
    });
    return s.up || Promise.resolve();
  }
  // how much of the video it covers (0..1): from 2 s gaps
  function coverage(d, dur) {
    if (!d || !dur) return 0;
    var f = d.frames, have = 0;
    for (var i = 1; i < f.length; i++) { var g = f[i][0] - f[i - 1][0]; if (g > 0 && g < 2) have += g; }
    // (kept with nobody in it: an old recording that never saw the players isn't one)
    if (f.filter(function (q) { return q[1] && q[1].length >= 4; }).length < 0.25 * f.length) return 0;
    return Math.min(1, have / dur);
  }
  // drawn from the shared tracking, in step with the YouTube player's clock: any device, nothing shared, no lag
  var R = null;
  function replayOn(el, d, onStop, info) {
    replayOff();
    var M = window.BAMini, T = window.BATrack, r = { el: el, onStop: onStop };
    R = r;
    r.cv = overlay(el);
    var target = function () { var b = M.box(); return (b && b.querySelector("iframe")) || el; };
    var clock = { get currentTime() { return M.time(); } };
    r.rp = T.replay({ video: clock, canvas: r.cv, data: { fw: d.fw, fh: d.fh, colors: { A: "#F5D370", B: "#DDE3EA" }, frames: d.frames }, badge: true,
      place: function () { var g = placeOver(r.cv, target()); return { x: 0, y: 0, w: g.w, h: g.h }; } });
    // (tracked with the court known: the digital court too, in step with the video)
    if (d.frames.some(function (f) { return f[7]; })) Promise.all([rosters(info)]).then(function (x) { var nm = x[0] ? namer(x[0]) : null; return board(info, function (n, t) { return nm ? nm(n, t) : null; }); }).then(function (b) {
      if (!b) return; if (R !== r) return b.close(); r.board = b; b.load(d.frames.map(function (f) { return { t: f[0], P: f[1], T: f[2], N: f[3], cut: !!f[4], F: f[5] || {}, B: f[6] || null, H: f[7] || null, R: f[8] || null, U: f[9] || null }; }));
      r.tick = setInterval(function () { if (!document.hidden) b.at(M.time()); }, 80);
    });
    return r;
  }
  function replayOff(reason) {
    var r = R; if (!r) return; R = null;
    if (r.rp) r.rp.stop(); if (r.cv) r.cv.remove(); clearInterval(r.tick); if (r.board) r.board.close();
    if (r.onStop && reason) try { r.onStop(reason); } catch (e) {}
  }

  function stop(reason) {
    replayOff(reason === "restart" ? null : reason);
    var s = S; if (!s) return;
    S = null;
    upload(s, true);
    cancelAnimationFrame(s.raf); clearInterval(s.watch); if (s.pill) s.pill.remove();
    if (s.live) s.live.stop(); if (s.board) s.board.close();
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.cv) s.cv.remove();
    if (s.onStop && reason !== "restart") try { s.onStop(reason); } catch (e) {}
  }
  // the switch: the shared tracking when this video has it (any device), else tracking it live on this computer
  var full = function (d) { return !!d && coverage(d, d.dur || (d.frames[d.frames.length - 1][0] + 2)) > 0.75; };
  function begin(el, onStop, info) {
    var M = window.BAMini, vid = M && M.vid && M.vid();
    // (sharing can only be asked for in the very moment of the click: nothing is waited for first. What's already kept for this
    // video was read when it opened, so it's known by now)
    if (supported() && !full(known[vid])) return start(el, onStop, info).then(function () { return "live"; });
    return Promise.all([dataFor(vid), engineJs()]).then(function (r) {
      var d = r[0];
      if (d && (full(d) || !supported())) { stop("restart"); replayOn(el, d, onStop, info); return "shared"; }
      if (!supported()) throw new Error("not-tracked");
      return start(el, onStop, info).then(function () { return "live"; });
    });
  }
  // a video tracked ahead of time, picture by picture, by the site's own computer in the cloud (scripts/auto_index.py --track):
  // the same tracker and the same store as a viewing, so everyone who opens the video has it at once, on any device, with
  // nothing for their own to work out
  function ahead(vid, dur) {
    var s = { vid: vid, rec: [], dur: function () { return dur; }, idBase: 1 + Math.floor(Math.random() * 98), lastUp: 0 }, tm = 0, i = 0, wait = null, seen = 0;
    var record = keeper(s, function () { return tm; }, function () { return true; });
    return engineJs().then(function (T) { return T.liveEngine({ fps: 5, backend: "wasm" }); }).then(function (E) {
      E.w.postMessage({ type: "reset", fps: 5, auto: true, live: true, rosters: null });
      E.w.onmessage = function (e) {
        var m = e.data || {}; if (m.type !== "result" && m.type !== "error") return;
        if (m.type === "result") { tm = m.t; m.at = performance.now(); try { record(m); } catch (er) {} if ((m.P || []).length >= 4) seen++; }
        var w = wait; wait = null; if (w) w(m.type);
      };
      return {
        frame: function (b64, t) {
          var u = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
          return createImageBitmap(new Blob([u], { type: "image/jpeg" })).then(function (bm) {
            return new Promise(function (res) { wait = res; setTimeout(function () { if (wait === res) { wait = null; res("late"); } }, 20000); E.w.postMessage({ type: "frame", bitmap: bm, i: i++, t: t, fw: bm.width, fh: bm.height, sent0: performance.now() }, [bm]); });
          });
        },
        send: function (last) { return upload(s, last).then(function () { return { minutes: s.minutes || 0, seen: seen, err: s.err || null }; }); },
        about: { model: E.model, threads: E.threads, ms: E.ms }
      };
    });
  }
  window.BAHLTrack = { ahead: ahead, begin: begin, kept: function (vid) { return fetch("/track/" + encodeURIComponent(vid), { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }, warm: warm, fetchAhead: fetchAhead, whole: function (vid) { return dataFor(vid).then(full); }, along: along, shared: function (vid) { return dataFor(vid).then(function (d) { return !!d; }); },
    look: function () { return window.BATrack ? window.BATrack.look : null; }, engine: engineJs, supported: supported, start: start, stop: stop,
    state: function () { return R ? { how: "shared", players: R.rp ? R.rp.players() : 0 } : S ? Object.assign({ how: S.how }, S.live ? S.live.stats() : {}) : null; },
    on: function () { return !!S || !!R; } };
})();
