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
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = BASE + "ba-track.js?v=3"; sc.onload = function () { res(window.BATrack); }; sc.onerror = function () { rej(new Error("The tracker couldn't load.")); }; document.head.appendChild(sc); });
  }
  function worker() { return engineJs().then(function (T) { return T.engine({ wide: true, fps: 10 }); }); }

  // ------------------------------------------------------------ the picture: the shared tab, cut to the video
  function capture(el) {
    var opts = { video: { frameRate: { ideal: 12, max: 15 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", monitorTypeSurfaces: "exclude" };
    return navigator.mediaDevices.getDisplayMedia(opts).then(function (stream) {
      var track = stream.getVideoTracks()[0];
      var set = track.getSettings ? track.getSettings() : {};
      if (set.displaySurface && set.displaySurface !== "browser") { stream.getTracks().forEach(function (t) { t.stop(); }); throw new Error("Pick this tab (not a window or the screen) to track the video."); }
      // the browser keeps only the video's own rectangle: Element Capture (only the video, nothing drawn over it) or Region Capture
      var target = el.querySelector("iframe") || el;
      var cut = Promise.resolve("none");
      if (window.RestrictionTarget && track.restrictTo) cut = RestrictionTarget.fromElement(target).then(function (t) { return track.restrictTo(t); }).then(function () { return "element"; }).catch(function () { return "none"; });
      return cut.then(function (how) {
        if (how !== "none" || !(window.CropTarget && track.cropTo)) return how;
        return CropTarget.fromElement(target).then(function (t) { return track.cropTo(t); }).then(function () { return "region"; }).catch(function () { return "none"; });
      }).then(function (how) { return { stream: stream, track: track, how: how, target: target }; });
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
    var r = el.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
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

  function start(el, onStop, info) {
    stop("restart");
    if (!supported()) return Promise.reject(new Error("Tracking a highlight works in Chrome or Edge on a computer."));
    var s = { el: el, objs: [], onStop: onStop, busy: false, colors: null };
    S = s;
    s.names = rosters(info).then(function (R) { s.name = R ? namer(R) : null; });
    return Promise.all([capture(el), worker()]).then(function (r) {
      if (S !== s) { r[0].stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = r[0].stream; s.how = r[0].how; s.w = r[1]; s.target = r[0].target;
      s.video = document.createElement("video"); s.video.muted = true; s.video.playsInline = true; s.video.srcObject = s.stream; s.video.play().catch(function () {});
      // (Element Capture gives no picture at all when the video's box can't be captured on its own: then Region Capture)
      return frames(s.video, 1600).then(function (ok) {
        if (ok || s.how !== "element") return;
        var tr = r[0].track;
        return tr.restrictTo(null).then(function () {
          return window.CropTarget && tr.cropTo ? CropTarget.fromElement(s.target).then(function (t) { return tr.cropTo(t); }).then(function () { s.how = "region"; }) : (s.how = "none");
        }).catch(function () { s.how = "none"; }).then(function () { return frames(s.video, 1600); });
      }).then(function () { go(s, r); });
    }).catch(function (e) {
      if (S === s) stop("error");
      throw e;
    });
  }
  function frames(v, ms) {
    return new Promise(function (res) {
      var t0 = performance.now();
      (function chk() { if (v.videoWidth > 0) return res(true); if (performance.now() - t0 > ms) return res(false); setTimeout(chk, 100); })();
    });
  }
  function go(s, r) {
    if (S !== s) return;
    var el = s.el, target = s.target || el;
    s.cv = overlay(el);
    r[0].track.addEventListener("ended", function () { stop("ended"); });
    var T = window.BATrack;
    // the picture: the video's own rectangle (captured on its own, or cut out of the whole tab here)
    var crop = function () {
      if (el.classList.contains("float")) return null;                  // (the small one in the corner: not tracked)
      if (s.how !== "none") return null;
      var v = s.video, b = target.getBoundingClientRect(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight;
      var sx = Math.max(0, b.left * kx), sy = Math.max(0, b.top * ky);
      return [sx, sy, Math.min(v.videoWidth - sx, b.width * kx), Math.min(v.videoHeight - sy, b.height * ky)];
    };
    var place = function () { var g = placeOver(s.cv, target); return { x: 0, y: 0, w: g.w, h: g.h }; };
    // (the two teams in gold and silver: a broadcast's light and its floor make a jersey's own colour unreliable to read)
    return T.live({ video: s.video, canvas: s.cv, crop: s.how === "none" ? crop : null, place: place, wide: true, fps: 10, badge: true, colors: { A: "#F5D370", B: "#DDE3EA" }, name: function (n, t) { return s.name ? s.name(n, t) : null; } })
      .then(function (L) { if (S !== s) { if (L) L.stop(); return; } s.live = L; (function keep() { if (S !== s) return; placeOver(s.cv, target); s.raf = requestAnimationFrame(keep); })(); });
  }
  function stop(reason) {
    var s = S; if (!s) return;
    S = null;
    cancelAnimationFrame(s.raf);
    if (s.live) s.live.stop();
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.cv) s.cv.remove();
    if (s.onStop && reason !== "restart") try { s.onStop(reason); } catch (e) {}
  }
  window.BAHLTrack = { look: function () { return window.BATrack ? window.BATrack.look : null; }, engine: engineJs, supported: supported, start: start, stop: stop, on: function () { return !!S; },
    state: function () { return S ? Object.assign({ how: S.how }, S.live ? S.live.stats() : {}) : null; } };
})();
