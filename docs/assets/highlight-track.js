/* Track the highlights: the Film Room's player tracking drawn live over a YouTube highlight video as it plays (the big
   one above the live game windows, not the small one in the corner).

   A YouTube video plays in YouTube's own frame, whose picture a page isn't allowed to read. So the switch asks the
   browser to share this tab with the page itself (Chrome and Edge on a computer: one click, "Share this tab"). Only the
   video's own rectangle is kept from the shared tab (Element Capture / Region Capture where the browser has them;
   otherwise it's cut out of the frame here), and a few times a second it goes to the Film Room's tracker
   (assets/film/film-worker.js: the player detector, the teams by their jersey colours, and our own jersey-number reader).
   Each player gets a ring at his feet in his team's colour and his number over his head, gliding between looks;
   referees and the crowd are left out. Nothing leaves the computer.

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

  function worker() {
    return new Promise(function (res, rej) {
      var w = new Worker(BASE + "film-worker.js?v=9");
      var to = setTimeout(function () { rej(new Error("The tracker took too long to load.")); }, 60000);
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "ready") { clearTimeout(to); res(w); }
        else if (m.type === "error") { clearTimeout(to); rej(new Error(m.text || "The tracker couldn't load.")); }
      };
      // (a broadcast is wide: the detector made for 16:9 pictures sees the small, far-away players too)
      w.postMessage({ type: "init", ortBase: BASE + "ort/", models: { det: BASE + "models/yolo11n.onnx", detWide: BASE + "models/yolo11n-wide.onnx", num: BASE + "models/jersey-num.onnx" }, wide: true, usePose: false, fps: 6 });
    });
  }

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
  function iou(a, b) {
    var ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), i = ix * iy;
    return i / Math.max(1, (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
  }
  // each look's players matched to the ones already drawn (by overlap), so the rings glide instead of jumping
  function merge(objs, people, fw, fh) {
    var seen = {};
    // (one person, one box: a second, smaller box inside a bigger one -- his legs, his torso -- is dropped)
    people = people.filter(function (p) { return p.team !== "ref"; }).sort(function (a, b) { return (b.box[3] - b.box[1]) - (a.box[3] - a.box[1]); });
    var kept = [];
    people.forEach(function (p) {
      var b = p.box, cxp = (b[0] + b[2]) / 2;
      if (kept.some(function (q) { var k = q.box; return cxp > k[0] && cxp < k[2] && b[1] >= k[1] - 0.1 * (k[3] - k[1]) && b[3] <= k[3] + 0.1 * (k[3] - k[1]); })) return;
      kept.push(p);
    });
    kept.forEach(function (p) {
      var nb = [p.box[0] / fw, p.box[1] / fh, p.box[2] / fw, p.box[3] / fh];
      if (nb[3] - nb[1] < 0.08 || (nb[3] < 0.42 && nb[3] - nb[1] < 0.16)) return;      // (the crowd, far away and up in the stands)
      // (the same player as before: his feet near where they were, and about as tall)
      var best = null, bv = 1e9, w = nb[2] - nb[0], h = nb[3] - nb[1], fx = (nb[0] + nb[2]) / 2;
      objs.forEach(function (o) {
        if (seen[o.id]) return;
        var t = o.target, ox = (t[0] + t[2]) / 2, dx = Math.abs(ox - fx) / Math.max(w, t[2] - t[0]), dy = Math.abs(t[3] - nb[3]) / Math.max(h, t[3] - t[1]);
        var dh = Math.abs((t[3] - t[1]) - h) / Math.max(h, t[3] - t[1]), d = dx + dy + 0.5 * dh;
        if (dx < 0.7 && dy < 0.35 && d < bv) { bv = d; best = o; }
      });
      if (!best) { best = { id: Math.random().toString(36).slice(2), cur: nb.slice(), target: nb, votes: {}, miss: 0 }; objs.push(best); }
      best.target = nb; best.team = p.team; best.miss = 0; seen[best.id] = 1;
      if (p.num) { best.votes[p.num] = (best.votes[p.num] || 0) + (p.conf || 0.6); }
    });
    for (var i = objs.length - 1; i >= 0; i--) if (!seen[objs[i].id] && ++objs[i].miss > 3) objs.splice(i, 1);
    // (two of them on one player -- a box of his legs, kept from another look -- the bigger one stays, with both's votes)
    objs.sort(function (a, b) { return (b.target[3] - b.target[1]) - (a.target[3] - a.target[1]); });
    for (var j = objs.length - 1; j >= 0; j--) {
      var o = objs[j], ox = (o.target[0] + o.target[2]) / 2;
      for (var k = 0; k < j; k++) {
        var q = objs[k].target, qh = q[3] - q[1];
        if (ox > q[0] && ox < q[2] && o.target[1] >= q[1] - 0.12 * qh && o.target[3] <= q[3] + 0.12 * qh) {
          Object.keys(o.votes).forEach(function (n) { objs[k].votes[n] = (objs[k].votes[n] || 0) + o.votes[n]; });
          objs.splice(j, 1); break;
        }
      }
    }
  }
  function numOf(o) {
    var best = null, bv = 0, tot = 0;
    Object.keys(o.votes).forEach(function (k) { tot += o.votes[k]; if (o.votes[k] > bv) { bv = o.votes[k]; best = k; } });
    return bv >= 1.2 && bv >= 0.6 * tot ? best : null;
  }
  function draw(s) {
    var g = placeOver(s.cv, s.target || s.el), cx = s.cv.getContext("2d");
    cx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    cx.clearRect(0, 0, g.w, g.h);
    s.objs.forEach(function (o) {
      for (var i = 0; i < 4; i++) o.cur[i] += (o.target[i] - o.cur[i]) * 0.28;
      var b = o.cur, x0 = b[0] * g.w, y0 = b[1] * g.h, x1 = b[2] * g.w, y1 = b[3] * g.h, w = x1 - x0, cxm = (x0 + x1) / 2;
      var col = (s.colors && s.colors[o.team]) || (o.team === "A" ? "#F5D370" : o.team === "B" ? "#8fb3ff" : "#d9dde2");
      // the ring at his feet
      cx.lineWidth = Math.max(1.5, w * 0.06);
      cx.strokeStyle = col; cx.globalAlpha = 0.95;
      cx.beginPath(); cx.ellipse(cxm, y1 - w * 0.04, w * 0.62, w * 0.2, 0, 0, Math.PI * 2); cx.stroke();
      cx.globalAlpha = 0.18; cx.fillStyle = col; cx.fill(); cx.globalAlpha = 1;
      // his number over his head
      var n = numOf(o);
      if (n) {
        var fs = Math.max(10, Math.min(18, w * 0.32)), t = "#" + n;
        cx.font = "800 " + fs + "px Inter, Helvetica Neue, Helvetica, Arial, sans-serif";
        var tw = cx.measureText(t).width + fs * 0.8, ty = y0 - fs * 0.9;
        cx.fillStyle = "rgba(10,10,12,.82)"; roundRect(cx, cxm - tw / 2, ty - fs * 0.85, tw, fs * 1.35, fs * 0.6); cx.fill();
        cx.strokeStyle = col; cx.lineWidth = 1.2; cx.stroke();
        cx.fillStyle = "#fff"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(t, cxm, ty - fs * 0.17);
      }
    });
    // (a small tag in the corner: what's on)
    cx.font = "700 10px Helvetica Neue, Helvetica, Arial, sans-serif"; cx.textAlign = "left"; cx.textBaseline = "top";
    cx.fillStyle = "rgba(10,10,12,.7)"; roundRect(cx, 8, 8, 132, 18, 9); cx.fill();
    cx.fillStyle = "#F5D370"; cx.fillText("BRADLEY ANALYTICS · TRACKING", 15, 12.5);
  }
  function roundRect(cx, x, y, w, h, r) { cx.beginPath(); cx.moveTo(x + r, y); cx.arcTo(x + w, y, x + w, y + h, r); cx.arcTo(x + w, y + h, x, y + h, r); cx.arcTo(x, y + h, x, y, r); cx.arcTo(x, y, x + w, y, r); cx.closePath(); }

  // ------------------------------------------------------------ a look at the video, a few times a second
  function look(s) {
    if (!S || S !== s || s.busy) return;
    var v = s.video, el = s.el;
    if (!v.videoWidth || el.classList.contains("float") || document.hidden) return;      // (the small one in the corner: not tracked)
    var src;
    if (s.how === "none") {                                   // (the whole tab came: the video's rectangle cut out of it here)
      var r = (s.target || el).getBoundingClientRect(), kx = v.videoWidth / innerWidth, ky = v.videoHeight / innerHeight;
      var sx = Math.max(0, r.left * kx), sy = Math.max(0, r.top * ky), sw = Math.min(v.videoWidth - sx, r.width * kx), sh = Math.min(v.videoHeight - sy, r.height * ky);
      if (sw < 40 || sh < 40) return;
      src = createImageBitmap(v, sx, sy, sw, sh);
    } else src = createImageBitmap(v);
    s.busy = true; s.looks = (s.looks || 0) + 1;
    src.then(function (bm) {
      s.fw = bm.width; s.fh = bm.height;
      s.w.postMessage({ type: "probe", bitmap: bm }, [bm]);
    }).catch(function () { s.busy = false; });
  }

  function start(el, onStop) {
    stop("restart");
    if (!supported()) return Promise.reject(new Error("Tracking a highlight works in Chrome or Edge on a computer."));
    var s = { el: el, objs: [], onStop: onStop, busy: false, colors: null };
    S = s;
    return Promise.all([capture(el), worker()]).then(function (r) {
      if (S !== s) { r[0].stream.getTracks().forEach(function (t) { t.stop(); }); r[1].terminate(); return; }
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
      var el = s.el;
      s.cv = overlay(el);
      r[0].track.addEventListener("ended", function () { stop("ended"); });
      s.w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type !== "probe" || S !== s) return;
        s.busy = false; s.msgs = (s.msgs || 0) + 1; if (m.error) s.err = m.error;
        // each team's ring in its own jersey colour (white stays white)
        var rgb = function (v) { return v ? "rgb(" + v.map(function (x) { return Math.max(0, Math.min(255, Math.round(x * 1.08))); }).join(",") + ")" : null; };
        if (m.colors && (m.colors.Argb || m.colors.Brgb)) s.colors = { A: rgb(m.colors.Argb) || (s.colors && s.colors.A), B: rgb(m.colors.Brgb) || (s.colors && s.colors.B) };
        merge(s.objs, m.people || [], s.fw || 1, s.fh || 1);
      };
      s.timer = setInterval(function () { look(s); }, 160);
      (function frame() { if (S !== s) return; draw(s); s.raf = requestAnimationFrame(frame); })();
  }
  function stop(reason) {
    var s = S; if (!s) return;
    S = null;
    clearInterval(s.timer); cancelAnimationFrame(s.raf);
    if (s.stream) s.stream.getTracks().forEach(function (t) { t.stop(); });
    if (s.w) s.w.terminate();
    if (s.cv) s.cv.remove();
    if (s.onStop && reason !== "restart") try { s.onStop(reason); } catch (e) {}
  }
  window.BAHLTrack = { supported: supported, start: start, stop: stop, on: function () { return !!S; },
    state: function () { return S ? { how: S.how, looks: S.looks || 0, answers: S.msgs || 0, players: S.objs.length, error: S.err || null, frame: [S.fw, S.fh] } : null; } };
})();
