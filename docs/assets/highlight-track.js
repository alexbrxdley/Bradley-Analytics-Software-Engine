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
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = BASE + "ba-track.js?v=9"; sc.onload = function () { res(window.BATrack); }; sc.onerror = function () { rej(new Error("The tracker couldn't load.")); }; document.head.appendChild(sc); });
  }
  function worker() { return engineJs().then(function (T) { return T.liveEngine({ fps: 10 }); }); }

  // ------------------------------------------------------------ the picture: the shared tab, cut to the video
  function capture(el) {
    var fr0 = el.querySelector("iframe"), tg = (fr0 && fr0.parentElement) || el; tg.style.isolation = "isolate"; tg.style.transformStyle = "flat";
    var opts = { video: { frameRate: { ideal: 30, max: 30 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude" };
    return navigator.mediaDevices.getDisplayMedia(opts).then(function (stream) {
      var track = stream.getVideoTracks()[0];
      var set = track.getSettings ? track.getSettings() : {};
      if (set.displaySurface && set.displaySurface !== "browser") { stream.getTracks().forEach(function (t) { t.stop(); }); throw new Error("Pick this tab (not a window or the screen) to track the video."); }
      // Element Capture: only the player's own box, whole, whatever is drawn over it (the rings aren't in the picture the
      // tracker sees). The browser gives it only for a box that stands on its own (isolated, flat) -- an iframe never does,
      // so it's asked of the box around it. Where it isn't there, or stays black, the whole tab is taken and the video is
      // cut out of it here, which always works.
      var fr = el.querySelector("iframe"), target = (fr && fr.parentElement) || el;
      if (!(window.RestrictionTarget && track.restrictTo)) return { stream: stream, track: track, how: "none", target: target };
      return RestrictionTarget.fromElement(target).then(function (t) { return track.restrictTo(t); }).then(function () { return "element"; }).catch(function () { return "none"; })
        // (no bigger than the tracker looks at: a whole 4K screen handed over thirty times a second is what makes a page crawl)
        .then(function (how) { var W = how === "element" ? [1280, 720] : [1920, 1200]; return (track.applyConstraints ? track.applyConstraints({ width: { max: W[0] }, height: { max: W[1] }, frameRate: { ideal: 30, max: 30 } }).catch(function () {}) : Promise.resolve()).then(function () { return how; }); })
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
    return new Promise(function (res, rej) { if (window.BAHLIndex) return res(); var sc = document.createElement("script"); sc.src = "/assets/hl-index.js?v=3"; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); })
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
    return new Promise(function (res) { if (window.BABoard) return res(); var sc = document.createElement("script"); sc.src = BASE + "ba-board.js?v=2"; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); }).then(function () {
      var slot = document.querySelector(".ls-yt-slot"), host = slot && slot.parentNode; if (!host || !window.BABoard) return null;
      return window.BABoard.open(host, { name: name, title: info ? info.away + " at " + info.home : "highlights", official: official(info) });
    });
  }
  function start(el, onStop, info) {
    stop("restart");
    if (!supported()) return Promise.reject(new Error("Tracking a highlight works in Chrome or Edge on a computer."));
    var s = { el: el, objs: [], onStop: onStop, busy: false, colors: null };
    S = s;
    s.info = info; s.names = rosters(info).then(function (R) { s.name = R ? namer(R) : null; return R && Object.keys(R[0]).length && Object.keys(R[1]).length ? [Object.keys(R[0]), Object.keys(R[1])] : null; });
    return Promise.all([capture(el), worker()]).then(function (r) {
      if (S !== s) { r[0].stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = r[0].stream; s.how = r[0].how; s.w = r[1]; s.target = r[0].target;
      s.video = document.createElement("video"); s.video.muted = true; s.video.playsInline = true; s.video.srcObject = s.stream; s.video.play().catch(function () {});
      return pictures(s.video, 1800).then(function (ok) {
        if (ok || s.how !== "element") return ok;
        return r[0].track.restrictTo(null).catch(function () {}).then(function () { s.how = "none"; return pictures(s.video, 2500); });
      }).then(function (ok) {
        if (!ok) throw new Error("The browser didn't hand over the picture. Turn the switch off and on, and pick \u201cThis tab\u201d.");
      }).then(function () { go(s, r); });
    }).catch(function (e) {
      if (S === s) stop("error");
      throw e;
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
      s.rec.push([Math.round(tv * 100) / 100, P, keep, N, m.cut ? 1 : 0, F, B, H, Rm, U]);
      if (s.board) s.board.push({ t: tv, P: P, T: keep, N: N, F: F, B: B, H: H, R: Rm, U: U, cut: !!m.cut });
      if (performance.now() - s.lastUp > 40000) upload(s);
    };
  }
  // tracked while it's indexed (indexer.html, on your own computer): the same tracker over that page's player, kept for everyone
  // o: { video, crop, target, canvas, clock, playing, vid, info } -> Promise of { stop(), stats() }
  function along(o) {
    var s = { vid: o.vid, rec: [], lastUp: performance.now(), info: o.info };
    s.names = rosters(o.info).then(function (R) { s.name = R ? namer(R) : null; return R && Object.keys(R[0]).length && Object.keys(R[1]).length ? [Object.keys(R[0]), Object.keys(R[1])] : null; });
    return engineJs().then(function (T) {
      return T.live({ video: o.video, canvas: o.canvas, crop: o.crop ? function () { return o.playing() ? o.crop() : null; } : null, place: null, fps: 10, badge: false, later: s.names, clock: o.clock, colors: { A: "#F5D370", B: "#DDE3EA" }, name: function (n, t) { return s.name ? s.name(n, t) : null; }, onResult: keeper(s, o.clock, o.playing) });
    }).then(function (L) { return { stop: function () { upload(s, true); L.stop(); }, stats: function () { return Object.assign({ kept: s.kept || 0 }, L.stats()); } }; });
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
      if (el.classList.contains("float") || s.how !== "none") return null;            // (the small one in the corner: not tracked)
      var v = s.video, q = inView(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight;
      if (q.x2 - q.x1 < 60 || q.y2 - q.y1 < 0.45 * q.b.height) return null;
      return [q.x1 * kx, q.y1 * ky, (q.x2 - q.x1) * kx, (q.y2 - q.y1) * ky];
    };
    // the part of the whole picture that is: [x, y, w, h] of it (0..1), and the whole one's height for its width
    var part = function () {
      var q = inView(), b = q.b; if (!b.width || !b.height) return null;
      if (s.how === "none") { if (q.x1 - b.left < 2 && q.y1 - b.top < 2 && b.right - q.x2 < 2 && b.bottom - q.y2 < 2) return null; return [(q.x1 - b.left) / b.width, (q.y1 - b.top) / b.height, (q.x2 - q.x1) / b.width, (q.y2 - q.y1) / b.height, b.height / b.width]; }
      // (captured on its own, but the browser only gave what's on screen)
      var v = s.video, want = b.width / b.height, got = v.videoWidth / Math.max(1, v.videoHeight); if (Math.abs(got / want - 1) < 0.03) return null;
      return [(q.x1 - b.left) / b.width, (q.y1 - b.top) / b.height, (q.x2 - q.x1) / b.width, (q.y2 - q.y1) / b.height, b.height / b.width];
    };
    var place = function () { var g = placeOver(s.cv, target); return { x: 0, y: 0, w: g.w, h: g.h }; };
    // (the two teams in gold and silver: a broadcast's light and its floor make a jersey's own colour unreliable to read)
    // (what it finds is kept with the video's own time, and shared: anyone who opens this video later -- a phone too --
    // sees the players tracked straight away, drawn from it, with no work on their device)
    var M = window.BAMini; s.vid = M && M.vid && M.vid(); s.rec = []; s.lastUp = performance.now();
    var record = keeper(s, function () { return M.time(); }, function () { return M.playing() && !el.classList.contains("float"); });
    return T.live({ video: s.video, canvas: s.cv, crop: s.how === "none" ? crop : null, part: part, place: place, wide: true, fps: 10, badge: true, later: s.names, colors: { A: "#F5D370", B: "#DDE3EA" }, name: function (n, t) { return s.name ? s.name(n, t) : null; }, onResult: record })
      .then(function (L) { if (S !== s) { if (L) L.stop(); return; } s.live = L; board(s.info, function (n, t) { return s.name ? s.name(n, t) : null; }).then(function (b) { if (S !== s) { if (b) b.close(); return; } s.board = b; }); (function keep() { if (S !== s) return; placeOver(s.cv, target); s.raf = requestAnimationFrame(keep); })(); });
  }
  // ------------------------------------------------------------ shared tracking (the worker keeps it: worker/src/track.js)
  var got = {};
  function dataFor(vid) {
    if (!vid) return Promise.resolve(null);
    if (!got[vid]) got[vid] = fetch("/track/" + encodeURIComponent(vid)).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { return d && d.frames && d.frames.filter(function (q) { return q[1] && q[1].length >= 4; }).length > 40 ? d : null; }).catch(function () { return null; });
    return got[vid];
  }
  function upload(s, last) {
    s.lastUp = performance.now();
    if (!s.vid || s.rec.length < 20) return;
    var frames = s.rec; s.rec = []; s.kept = (s.kept || 0) + frames.filter(function (f) { return f[1].length >= 4; }).length;
    // (the home team is always "A" in what's kept, whoever tracked it)
    if (s.home === "B") frames = frames.map(function (f) { var T = {}; Object.keys(f[2]).forEach(function (id) { T[id] = f[2][id] === "A" ? "B" : f[2][id] === "B" ? "A" : f[2][id]; }); f = f.slice(); f[2] = T; return f; });
    var body = JSON.stringify({ fw: 1000, fh: s.fh || 562, frames: frames });
    if (body.length > 5e6) return;
    delete got[s.vid];
    try { fetch("/track/" + encodeURIComponent(s.vid), { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: last && body.length < 60000 }).catch(function () {}); } catch (e) {}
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
    cancelAnimationFrame(s.raf);
    if (s.live) s.live.stop(); if (s.board) s.board.close();
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.cv) s.cv.remove();
    if (s.onStop && reason !== "restart") try { s.onStop(reason); } catch (e) {}
  }
  // the switch: the shared tracking when this video has it (any device), else tracking it live on this computer
  function begin(el, onStop, info) {
    var M = window.BAMini, vid = M && M.vid && M.vid();
    return Promise.all([dataFor(vid), engineJs()]).then(function (r) {
      var d = r[0], full = d && coverage(d, d.dur || (d.frames[d.frames.length - 1][0] + 2)) > 0.75;
      if (d && (full || !supported())) { stop("restart"); replayOn(el, d, onStop, info); return "shared"; }
      if (!supported()) throw new Error("not-tracked");
      return start(el, onStop, info).then(function () { return "live"; });
    });
  }
  window.BAHLTrack = { begin: begin, along: along, shared: function (vid) { return dataFor(vid).then(function (d) { return !!d; }); },
    look: function () { return window.BATrack ? window.BATrack.look : null; }, engine: engineJs, supported: supported, start: start, stop: stop,
    state: function () { return R ? { how: "shared", players: R.rp ? R.rp.players() : 0 } : S ? Object.assign({ how: S.how }, S.live ? S.live.stats() : {}) : null; },
    on: function () { return !!S || !!R; } };
})();
