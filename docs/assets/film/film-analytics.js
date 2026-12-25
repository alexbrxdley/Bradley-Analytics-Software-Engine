/* Bradley Analytics Film Room: from tracked film to basketball.

   The tracker (film-worker.js) gives, frame by frame, every person's box and identity, the ball and the camera's
   motion. This turns that into the game:
     court      every player's spot on the floor, in feet (a homography from the court lines clicked on one frame,
                carried through the camera's pans and zooms -- SportsLabKit's "camera calibration")
     players    the tracker's pieces of each player stitched into one identity (same jersey, a plausible run between the
                end of one piece and the start of the next); the crowd, the benches and the referees left out
     teams      the two teams by jersey colour (k-means on the players' colour histograms; the referees found as the
                striped, colourless group -- Roboflow's and SportsLabKit's team classification)
     the ball   who has it (possession), passes, assists, shots (the ball rising from a shooter to the rim) and whether
                they went in, rebounds, turnovers
     stats      a box score, minutes, distance run, speed, sprints, heat maps, shot charts, lineups, plus-minus
     plays      each team's half-court sets (Horns, 1-4 High, 5-Out...), the actions inside them (pick and roll, pick
                and pop, handoffs, off-ball screens, cuts, post-ups, isolations), grouped into the team's playbook with
                how often each set is run and how many points it scores; the defence (man-to-man or zone) on each
   Court coordinates: feet, the centre of the court at (0, 0), x along its length (the baskets at x = +-(L/2 - 5.25)),
   y across it. Works in a page or in a worker (no page needed). */
(function (root) {
  "use strict";

  // ------------------------------------------------------------------ courts
  var COURTS = {
    hs:    { name: "High school (84 x 50)", L: 84, W: 50, three: 19.75, corner: 19.75, lane: 12, ft: 15, rimIn: 5.25 },
    ncaa:  { name: "College (94 x 50)", L: 94, W: 50, three: 22.146, corner: 21.65, lane: 12, ft: 15, rimIn: 5.25 },
    nba:   { name: "NBA (94 x 50)", L: 94, W: 50, three: 23.75, corner: 22, lane: 16, ft: 15, rimIn: 5.25 },
    fiba:  { name: "FIBA (28 x 15 m)", L: 91.86, W: 49.21, three: 22.146, corner: 21.65, lane: 16.08, ft: 15.09, rimIn: 5.18 },
    hs94:  { name: "High school (94 x 50)", L: 94, W: 50, three: 19.75, corner: 19.75, lane: 12, ft: 15, rimIn: 5.25 }
  };
  function court(kind) { return COURTS[kind] || COURTS.hs; }
  function rimX(c, side) { return side * (c.L / 2 - c.rimIn); }
  // the court's landmarks, for calibration (a click on the film for each one picked)
  // The spots to calibrate with: the court's four corners, both ends of the half-court line, each free-throw line's two
  // ends, and each three-point line (where it meets the baseline on both sides, and the top of the arc).
  function landmarks(c) {
    var X = c.L / 2, Y = c.W / 2, lw = c.lane / 2;      // (the free-throw line: 15 ft from the backboard, which is 4 ft in: 19 ft from the baseline)
    var out = [];
    [-1, 1].forEach(function (s) {
      var n = s < 0 ? "Left" : "Right";
      out.push({ k: "corner-top-" + s, name: n + " baseline, far corner of the court", p: [s * X, -Y] });
      out.push({ k: "corner-bot-" + s, name: n + " baseline, near corner of the court", p: [s * X, Y] });
      out.push({ k: "ft-top-" + s, name: n + " free-throw line, far end", p: [s * (X - 19), -lw] });
      out.push({ k: "ft-bot-" + s, name: n + " free-throw line, near end", p: [s * (X - 19), lw] });
      out.push({ k: "three-top-" + s, name: n + " three-point line at the baseline (far)", p: [s * X, -c.corner] });
      out.push({ k: "three-bot-" + s, name: n + " three-point line at the baseline (near)", p: [s * X, c.corner] });
      out.push({ k: "three-top-arc-" + s, name: n + " three-point line, top of the arc", p: [s * (X - c.rimIn - c.three), 0] });
      out.push({ k: "lane-top-" + s, name: n + " lane, where it meets the baseline (far)", p: [s * X, -lw] });
      out.push({ k: "lane-bot-" + s, name: n + " lane, where it meets the baseline (near)", p: [s * X, lw] });
    });
    // the center circle (always in view at tip-off): where it crosses the half-court line, and its two sides
    out.push({ k: "circle-top", name: "Center circle, where it crosses the half-court line (far)", p: [0, -6] });
    out.push({ k: "circle-bot", name: "Center circle, where it crosses the half-court line (near)", p: [0, 6] });
    out.push({ k: "circle-l", name: "Center circle, its left side", p: [-6, 0] });
    out.push({ k: "circle-r", name: "Center circle, its right side", p: [6, 0] });
    out.push({ k: "mid-top", name: "Half-court line, far sideline", p: [0, -Y] });
    out.push({ k: "mid-bot", name: "Half-court line, near sideline", p: [0, Y] });
    return out;
  }

  // ------------------------------------------------------------------ geometry
  // homography from >= 4 point pairs (normalised DLT, least squares through the normal equations)
  function homography(src, dst) {
    if (src.length < 4) return null;
    function norm(pts) {
      var mx = 0, my = 0; pts.forEach(function (p) { mx += p[0]; my += p[1]; }); mx /= pts.length; my /= pts.length;
      var d = 0; pts.forEach(function (p) { d += Math.hypot(p[0] - mx, p[1] - my); }); d = d / pts.length || 1;
      var s = Math.SQRT2 / d;
      return { T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1], p: pts.map(function (p) { return [s * (p[0] - mx), s * (p[1] - my)]; }) };
    }
    var A = norm(src), B = norm(dst), M = [];
    for (var i = 0; i < src.length; i++) {
      var x = A.p[i][0], y = A.p[i][1], u = B.p[i][0], v = B.p[i][1];
      M.push([-x, -y, -1, 0, 0, 0, u * x, u * y, u]);
      M.push([0, 0, 0, -x, -y, -1, v * x, v * y, v]);
    }
    // h = the eigenvector of M^T M with the smallest eigenvalue: solve with h8 = 1 (8x8 least squares)
    var N = [], r = [];
    for (var a = 0; a < 8; a++) { N.push(new Array(8).fill(0)); r.push(0); }
    M.forEach(function (row) { for (var a = 0; a < 8; a++) { for (var b = 0; b < 8; b++) N[a][b] += row[a] * row[b]; r[a] -= row[a] * row[8]; } });
    var h = solve(N, r);
    if (!h) return null;
    h.push(1);
    var Hn = h, Tinv = inv3(B.T);
    return normalize(mul3(mul3(Tinv, Hn), A.T));
  }
  function solve(A, b) {                       // Gaussian elimination with partial pivoting
    var n = b.length, M = A.map(function (r, i) { return r.slice().concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var p = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      var t = M[c]; M[c] = M[p]; M[p] = t;
      for (r = 0; r < n; r++) if (r !== c) { var f = M[r][c] / M[c][c]; for (var k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
    }
    return M.map(function (row, i) { return row[n] / row[i]; });
  }
  function mul3(a, b) {
    var o = new Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return o;
  }
  // (each column scaled to about 1 first: a picture -> feet homography has entries a thousand times apart, and its
  // determinant is tiny though it's perfectly good -- only a truly flat one, three spots in a line, has none)
  function inv3(m) {
    var cs = [0, 1, 2].map(function (j) { return Math.max(Math.abs(m[j]), Math.abs(m[3 + j]), Math.abs(m[6 + j])) || 1; });
    var a = m[0] / cs[0], b = m[1] / cs[1], c = m[2] / cs[2], d = m[3] / cs[0], e = m[4] / cs[1], f = m[5] / cs[2], g = m[6] / cs[0], h = m[7] / cs[1], i = m[8] / cs[2];
    var A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, D = a * A + b * B + c * C;
    if (!isFinite(D) || Math.abs(D) < 1e-9) return null;
    var r = [A / D, -(b * i - c * h) / D, (b * f - c * e) / D, B / D, (a * i - c * g) / D, -(a * f - c * d) / D, C / D, -(a * h - b * g) / D, (a * e - b * d) / D];
    for (var k = 0; k < 9; k++) r[k] /= cs[(k / 3) | 0];
    if (m.length > 9) r.push(m[9], m[10], m[11], m[12], -m[13]);
    return r;
  }
  function normalize(H) { var s = H[8] || 1; return H.map(function (v) { return v / s; }); }
  // (a wide lens rides along after the nine numbers -- film-find.js: [l, cx, cy, R, 1] picture -> floor, -1 floor -> picture)
  function apply(H, p) {
    if (H.length > 9 && H[9]) {
      var F = root.BAFilmFind; if (H[13] > 0) return flat(H, F.unbend(H[9], H[10], H[11], H[12], p[0], p[1]));
      var q = flat(H, p); return F.bend(H[9], H[10], H[11], H[12], q[0], q[1]);
    }
    return flat(H, p);
  }
  function flat(H, p) { var w = H[6] * p[0] + H[7] * p[1] + H[8]; return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w]; }
  function aff3(A) { return [A[0], A[1], A[2], A[3], A[4], A[5], 0, 0, 1]; }
  function reproj(H, src, dst) {               // the calibration's error, in feet
    var e = 0; src.forEach(function (p, i) { var q = apply(H, p); e += Math.hypot(q[0] - dst[i][0], q[1] - dst[i][1]); });
    return src.length ? e / src.length : 0;
  }

  // every frame's picture -> court mapping, from the calibrated frames carried through the camera's motion
  function frameHomographies(frames, calib) {
    var n = frames.length, out = new Array(n);
    // (the court found by itself -- film-find.js: every frame has its own, held to the painted lines, nothing to carry)
    if (frames.some(function (f) { return f && f.H; })) { frames.forEach(function (f, i) { if (f && f.H) out[i] = f.H; }); return out; }
    var keys = (calib && calib.keyframes || []).filter(function (k) { return k.H; }).sort(function (a, b) { return a.i - b.i; });
    if (!keys.length) return out;
    if (calib.fixed) {                          // a camera that doesn't move: the nearest calibration, as it is
      for (var f = 0; f < n; f++) { var kk = nearest(keys, f); out[f] = kk.H; }
      return out;
    }
    // T: this frame's picture -> the calibrated frame's picture (the camera's motions chained)
    var fromKey = [];
    keys.forEach(function (k, ki) {
      var lo = ki ? Math.floor((keys[ki - 1].i + k.i) / 2) + 1 : 0, hi = ki < keys.length - 1 ? Math.floor((k.i + keys[ki + 1].i) / 2) : n - 1;
      var T = [1, 0, 0, 0, 1, 0, 0, 0, 1], i;
      out[k.i] = k.H;
      for (i = k.i + 1; i <= hi && i < n; i++) {
        var M = frames[i] && frames[i].M;
        if (frames[i] && frames[i].cut) { T = null; }
        if (T && M) { var Mi = inv3(aff3(M)); if (Mi) T = mul3(T, Mi); }
        out[i] = T ? normalize(mul3(k.H, T)) : null;
      }
      T = [1, 0, 0, 0, 1, 0, 0, 0, 1];
      for (i = k.i - 1; i >= lo && i >= 0; i--) {
        var M2 = frames[i + 1] && frames[i + 1].M;
        if (frames[i + 1] && frames[i + 1].cut) T = null;
        if (T && M2) T = mul3(T, aff3(M2));
        out[i] = T ? normalize(mul3(k.H, T)) : null;
      }
      fromKey.push([lo, hi]);
    });
    return out;
  }
  function nearest(keys, f) { var b = keys[0]; keys.forEach(function (k) { if (Math.abs(k.i - f) < Math.abs(b.i - f)) b = k; }); return b; }

  // ------------------------------------------------------------------ small statistics helpers
  function kmeans(X, w, k, iters) {
    if (X.length < k) return null;
    var d = X[0].length, C = [], i, j;
    // k-means++ start (deterministic: the heaviest point, then the farthest)
    var first = 0; for (i = 1; i < X.length; i++) if (w[i] > w[first]) first = i;
    C.push(X[first].slice());
    while (C.length < k) {
      var far = 0, fd = -1;
      for (i = 0; i < X.length; i++) { var md = 1e9; C.forEach(function (c) { md = Math.min(md, dist2(X[i], c)); }); if (md * w[i] > fd) { fd = md * w[i]; far = i; } }
      C.push(X[far].slice());
    }
    var lab = new Array(X.length).fill(0);
    for (var it = 0; it < (iters || 30); it++) {
      for (i = 0; i < X.length; i++) { var bj = 0, bd = 1e9; for (j = 0; j < k; j++) { var dd = dist2(X[i], C[j]); if (dd < bd) { bd = dd; bj = j; } } lab[i] = bj; }
      var S = []; for (j = 0; j < k; j++) S.push({ s: new Array(d).fill(0), w: 0 });
      for (i = 0; i < X.length; i++) { var s = S[lab[i]]; s.w += w[i]; for (var q = 0; q < d; q++) s.s[q] += X[i][q] * w[i]; }
      for (j = 0; j < k; j++) if (S[j].w) C[j] = S[j].s.map(function (v) { return v / S[j].w; });
    }
    return { labels: lab, centers: C };
  }
  function dist2(a, b) { var s = 0; for (var i = 0; i < a.length; i++) { var t = a[i] - b[i]; s += t * t; } return s; }
  function cos(a, b) { if (!a || !b) return 0; var s = 0, na = 0, nb = 0; for (var i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / (Math.sqrt(na * nb) || 1); }
  function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[s.length >> 1]; }
  function pct(a, p) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
  function round(v, n) { var k = Math.pow(10, n || 0); return Math.round(v * k) / k; }

  // ------------------------------------------------------------------ the whole analysis
  function analyze(input) {
    var frames = input.frames || [], tracks = input.tracks || [], calib = input.calib || {}, labels = input.labels || {}, meta = input.meta || {};
    var fps = meta.fps || 10, dt = 1 / fps, C = court(calib.court), n = frames.length;
    var Hs = frameHomographies(frames, calib), anyCourt = Hs.some(Boolean);
    var hasCourt = Hs.some(function (h) { return !!h; });

    // ---- every track's points: picture box, court spot (feet), on the court or not
    var T = {};
    tracks.forEach(function (t) { T[t.id] = { id: t.id, emb: t.emb, hits: t.hits, nEmb: t.nEmb, pts: [] }; });
    frames.forEach(function (f, fi) {
      (f.P || []).forEach(function (q) {
        var t = T[q[0]] || (T[q[0]] = { id: q[0], emb: null, hits: 0, pts: [] });
        var foot = [(q[1] + q[3]) / 2, q[4]];
        var k = q[6];
        if (k && k.length >= 51) {             // ankles seen: the feet, exactly
          var la = [k[45], k[46], k[47]], ra = [k[48], k[49], k[50]];
          if (la[2] > 50 && ra[2] > 50) foot = [(la[0] + ra[0]) / 2, Math.max(la[1], ra[1])];
        }
        var c = Hs[fi] ? apply(Hs[fi], foot) : null;
        // (a calibrated film, this frame's court unknown -- after a cut: not counted as on it; a film never calibrated: everyone)
        var on = c ? (Math.abs(c[0]) <= C.L / 2 + 0.5 && Math.abs(c[1]) <= C.W / 2 + 0.5) : !anyCourt;
        t.pts.push({ f: fi, b: [q[1], q[2], q[3], q[4]], c: c, on: on, s: q[5], k: k || null });
      });
    });
    // court spots smoothed (a running median of 3, then a light exponential pass), and jumps too fast to run dropped
    Object.keys(T).forEach(function (id) {
      var p = T[id].pts;
      if (!hasCourt) return;
      for (var i = 0; i < p.length; i++) {
        if (!p[i].c) continue;
        var a = p[i - 1] && p[i - 1].c && p[i - 1].f === p[i].f - 1 ? p[i - 1].c : null, b = p[i + 1] && p[i + 1].c && p[i + 1].f === p[i].f + 1 ? p[i + 1].c : null;
        if (a && b) p[i].m = [median([a[0], p[i].c[0], b[0]]), median([a[1], p[i].c[1], b[1]])];
        else p[i].m = p[i].c.slice();
      }
      var prev = null;
      for (i = 0; i < p.length; i++) {
        if (!p[i].m) { prev = null; continue; }
        if (prev && p[i].f - prev.f <= 3) {
          var gap = (p[i].f - prev.f) * dt, d = Math.hypot(p[i].m[0] - prev.s[0], p[i].m[1] - prev.s[1]);
          if (d / gap > 34) { p[i].bad = true; continue; }            // faster than anyone runs: a bad box
          p[i].s = [0.55 * p[i].m[0] + 0.45 * prev.s[0], 0.55 * p[i].m[1] + 0.45 * prev.s[1]];
        } else p[i].s = p[i].m.slice();
        prev = p[i];
      }
    });

    // ---- who's who: drop the crowd and the benches, find the teams and the referees
    // (tracked with the ten places -- film-worker.js: each player one track already, his team known, nobody else)
    var slotT = {}; tracks.forEach(function (t) { if (t.slot != null) slotT[t.id] = t; });
    var slotMode = Object.keys(slotT).length > 0;
    var cand = Object.keys(T).map(function (id) { return T[id]; }).filter(function (t) {
      var on = t.pts.filter(function (p) { return p.on; }).length;
      t.onFrac = t.pts.length ? on / t.pts.length : 0;
      if (slotMode) return slotT[t.id] ? t.pts.length >= 3 : false;
      return t.pts.length >= Math.max(3, fps * 0.6) && t.onFrac >= 0.6;
    });
    var forced = labels.teamOf || {};
    var withEmb = slotMode ? [] : cand.filter(function (t) { return t.emb && (t.nEmb || 0) >= 2 && !forced[t.id]; });
    var teamOf = {};
    if (slotMode) {
      // the worker's two teams: A is ours when our jersey colour was given (else the one it saw more of)
      var swap = false;
      if (meta.ourColor && !meta.oursFixed) {
        var oc0 = colorHist(meta.ourColor), mean = { A: null, B: null };
        cand.forEach(function (t) { var st = slotT[t.id], e = st.emb; if (!e) return; var m0 = mean[st.team] || (mean[st.team] = e.map(function () { return 0; })); e.forEach(function (v, i) { m0[i] += v * t.pts.length; }); });
        if (mean.A && mean.B) swap = cos(oc0, mean.B) > cos(oc0, mean.A) + 0.02;
      }
      cand.forEach(function (t) { var tm = slotT[t.id].team; teamOf[t.id] = swap ? (tm === "A" ? "B" : "A") : tm; });
      tracks.forEach(function (t) { if (t.slot == null && t.team0 === "ref" && T[t.id]) teamOf[t.id] = "ref"; });
    }
    if (withEmb.length >= 3) {
      var X = withEmb.map(function (t) { return t.emb; }), w = withEmb.map(function (t) { return Math.sqrt(t.pts.length); });
      var km3 = kmeans(X, w, 3), grey = function (c) { return c[72] * c[72] + c[73] * c[73] + c[74] * c[74]; };
      var sizes = [0, 0, 0]; km3.labels.forEach(function (l, i) { sizes[l] += w[i]; });
      var g = [0, 1, 2].map(function (j) { return grey(km3.centers[j]); });
      var refJ = -1;
      // the referees: the smallest of three groups, mostly black / grey / white (stripes), clearly unlike the others
      var order = [0, 1, 2].sort(function (a, b) { return sizes[a] - sizes[b]; });
      if (sizes[order[0]] <= 0.85 * sizes[order[1]] && g[order[0]] >= Math.max(g[order[1]], g[order[2]]) + 0.05 && g[order[0]] > 0.3) refJ = order[0];
      var km = refJ >= 0 ? km3 : kmeans(X, w, 2);
      var teamJs = refJ >= 0 ? [0, 1, 2].filter(function (j) { return j !== refJ; }) : [0, 1];
      var tsz = teamJs.map(function (j) { var s = 0; km.labels.forEach(function (l, i) { if (l === j) s += w[i]; }); return s; });
      // team A: the one whose jersey matches "our colours" when given, else the one seen more
      var aj = tsz[0] >= tsz[1] ? teamJs[0] : teamJs[1];
      if (meta.ourColor) {
        var oc = colorHist(meta.ourColor), c0 = cos(oc, km.centers[teamJs[0]]), c1 = cos(oc, km.centers[teamJs[1]]);
        aj = c0 >= c1 ? teamJs[0] : teamJs[1];
      }
      withEmb.forEach(function (t, i) { var l = km.labels[i]; teamOf[t.id] = l === refJ ? "ref" : l === aj ? "A" : "B"; });
      var centers = {}; centers.A = km.centers[aj]; centers.B = km.centers[teamJs[0] === aj ? teamJs[1] : teamJs[0]]; if (refJ >= 0) centers.ref = km.centers[refJ];
      // tracks without a clear jersey: the nearest team colours if any
      cand.forEach(function (t) { if (!teamOf[t.id] && !forced[t.id] && t.emb) { var best = "x", bs = -1; Object.keys(centers).forEach(function (k) { var s = cos(t.emb, centers[k]); if (s > bs) { bs = s; best = k; } }); teamOf[t.id] = bs > 0.6 ? best : "x"; } });
    }
    Object.keys(forced).forEach(function (id) { teamOf[id] = forced[id]; });
    cand.forEach(function (t) { if (!teamOf[t.id]) teamOf[t.id] = "A"; });
    if (slotMode) {                               // a player back in a new place (his number read again): his old one
      var slotMerges = {}; tracks.forEach(function (t) { if (t.mergeInto && slotT[t.mergeInto]) slotMerges[t.id] = t.mergeInto; });
    }

    // ---- stitching: one identity per player (pieces of the same jersey, a run the player could make in the gap)
    var merges = Object.assign({}, slotMode ? slotMerges : {}, labels.merges || {}), noMerge = labels.noMerge || {};
    var pieces = cand.filter(function (t) { return teamOf[t.id] === "A" || teamOf[t.id] === "B"; }).sort(function (a, b) { return a.pts[0].f - b.pts[0].f; });
    function rootOf(id) { var s = 0; while (merges[id] && s++ < 50) id = merges[id]; return id; }
    if (slotMode && labels.autoMerge !== false) {
      // the same number on two places of a team, never on the floor at once: one player (off and back on)
      var byNum = {};
      pieces.forEach(function (t) {
        var v = slotT[t.id] && slotT[t.id].num; if (!v || merges[t.id]) return;
        var n0 = Object.keys(v).filter(function (k) { return v[k] >= 99; })[0]; if (!n0) return;
        var key = teamOf[t.id] + ":" + n0, first = byNum[key];
        if (first && !overlapsIdentity(rootOf(first.id), t)) merges[t.id] = rootOf(first.id); else if (!first) byNum[key] = t;
      });
    }
    if (!slotMode && labels.autoMerge !== false) {
      var tail = {};                              // each identity's latest piece
      pieces.forEach(function (t) {
        if (merges[t.id]) return;
        var first = t.pts[0], best = null, bc = 1e9;
        Object.keys(tail).forEach(function (rid) {
          var u = tail[rid];
          if (teamOf[u.id] !== teamOf[t.id] || noMerge[t.id + ":" + rid]) return;
          var last = u.pts[u.pts.length - 1];
          if (last.f >= first.f || first.f - last.f > fps * 6) return;
          var gap = (first.f - last.f) * dt, run = (last.s && first.s) ? Math.hypot(last.s[0] - first.s[0], last.s[1] - first.s[1]) : null;
          if (run != null && run > 4 + 24 * gap) return;
          // is someone else of this team already standing there? then it's not him coming back
          var app = 1 - cos(u.emb, t.emb), c = app * 2 + (run == null ? 0.5 : run / 30) + gap / 10;
          if (u.emb && t.emb && app > 0.25) return;
          if (c < bc) { bc = c; best = rid; }
        });
        // (no two pieces of one identity on screen at once)
        if (best && !overlapsIdentity(best, t)) { merges[t.id] = best; tail[best] = t; }
        else tail[t.id] = t;
      });
    }
    function overlapsIdentity(rid, t) {
      var fs = {}; pieces.forEach(function (u) { if (u !== t && rootOf(u.id) === rid) u.pts.forEach(function (p) { fs[p.f] = 1; }); });
      return t.pts.some(function (p) { return fs[p.f]; });
    }
    // the players: identities, each with all of its points in time order
    var P = {};
    pieces.forEach(function (t) {
      var rid = rootOf(t.id), pl = P[rid] || (P[rid] = { id: rid, pieces: [], team: teamOf[rid] || teamOf[t.id], pts: [], emb: T[rid] && T[rid].emb || t.emb });
      pl.pieces.push(t.id);
      pl.pts = pl.pts.concat(t.pts);
    });
    var names = labels.playerOf || {}, numsSet = labels.numberOf || {}, roster = input.roster || [];
    var trackNum = {}; tracks.forEach(function (t) { if (t.num) trackNum[t.id] = t.num; });
    Object.keys(P).forEach(function (rid) {
      var pl = P[rid];
      pl.pts.sort(function (a, b) { return a.f - b.f; });
      pl.name = names[rid] || null;
      pl.at = {}; pl.pts.forEach(function (p) { pl.at[p.f] = p; });
      // his jersey number: the reads of all his pieces, voted (a read of "1" also counts a little for "11"); one the
      // coach typed wins; with a roster, only its numbers count
      var votes = {};
      pl.pieces.forEach(function (id) { var v = trackNum[id]; if (v) Object.keys(v).forEach(function (k) { votes[k] = (votes[k] || 0) + v[k]; }); });
      Object.keys(votes).forEach(function (k) { Object.keys(votes).forEach(function (k2) { if (k2 !== k && k2.length > k.length && k2.indexOf(k) >= 0) votes[k2] += 0.4 * votes[k]; }); });
      var ok = roster.length && pl.team === "A" ? roster.map(function (r) { return String(r.number || ""); }).filter(Boolean) : null;   // (our roster: our team's numbers only)
      var tot = 0, best = null;
      Object.keys(votes).forEach(function (k) { if (ok && ok.indexOf(k) < 0) return; tot += votes[k]; if (!best || votes[k] > votes[best]) best = k; });
      pl.num = numsSet[rid] || (best && votes[best] >= 1.5 && votes[best] >= 0.55 * tot ? best : null);
      pl.numSure = !!numsSet[rid] || (best && votes[best] >= 3);
      // (named by the coach on the calibration frame -- the starting five: that roster player, whatever was read)
      var manual = (pl.pieces || [pl.id]).map(function (pid) { return slotT[pid]; }).filter(function (t) { return t && t.rosterId; })[0];
      if (manual && roster.length && !names[rid] && !numsSet[rid]) {           // (a later "Who is he?" wins)
        var rm = roster.filter(function (r) { return String(r.id) === String(manual.rosterId); })[0];
        if (rm) { if (!names[rid]) pl.name = rm.name; if (!numsSet[rid] && rm.number) pl.num = String(rm.number); pl.numSure = true; pl.rosterId = rm.id; }
      }
      if (roster.length && pl.team === "A") {
        var r0 = pl.num ? roster.filter(function (r) { return String(r.number) === String(pl.num); })[0] : null;
        // A coach-selected roster name is also a stable profile link, even when jersey OCR has not
        // confidently read the number yet. Conversely, a confident roster-number match fills the name.
        if (!r0 && pl.name) {
          var wanted = String(pl.name).trim().toLowerCase();
          r0 = roster.filter(function (r) { return String(r.name || "").trim().toLowerCase() === wanted; })[0];
        }
        if (r0) {
          if (!pl.name) pl.name = r0.name;
          if (!pl.num && r0.number != null && String(r0.number).trim()) pl.num = String(r0.number);
          pl.rosterId = r0.id;
        }
      }
    });
    var players = Object.keys(P).map(function (k) { return P[k]; });
    // A jersey number may belong to only one identity on a team. When OCR or track
    // stitching duplicates it, retain it on the best-supported identity only.
    ["A", "B"].forEach(function (tm) {
      var groups = {};
      players.forEach(function (pl) {
        if (pl.team !== tm || !pl.num) return;
        (groups[String(pl.num)] || (groups[String(pl.num)] = [])).push(pl);
      });
      Object.keys(groups).forEach(function (num) {
        var g = groups[num]; if (g.length < 2) return;
        g.sort(function (a, b) {
          return ((b.numSure ? 1000000 : 0) + b.pts.length) - ((a.numSure ? 1000000 : 0) + a.pts.length);
        });
        g.slice(1).forEach(function (pl) { pl.num = null; pl.numSure = false; });
      });
    });
    // players with very little time (a few seconds) are kept but marked: usually a partial box or a fan by the line
    players.forEach(function (pl) { pl.minor = pl.pts.length < Math.min(fps * 4, n * 0.25); });
    // five a team on the floor: in any frame with more, the ones seen least over the whole film (the bench, a coach
    // standing up, someone by the line) are left out of that frame
    for (var fi2 = 0; fi2 < n; fi2++) {
      ["A", "B"].forEach(function (tm) {
        var here = players.filter(function (pl) { return pl.team === tm && !pl.minor && pl.at[fi2] && pl.at[fi2].on !== false; });
        if (here.length <= 5) return;
        here.sort(function (a, b) { return b.pts.length - a.pts.length; }).slice(5).forEach(function (pl) { pl.at[fi2].bench = true; delete pl.at[fi2]; });
      });
    }
    players.forEach(function (pl) { pl.pts = pl.pts.filter(function (p) { return !p.bench; }); });
    // each team's colour: its jerseys' colour, bright enough to see
    var colors = {};
    ["A", "B"].forEach(function (tm) {
      var s = [0, 0, 0], k = 0;
      players.forEach(function (pl) { if (pl.team !== tm || pl.minor) return; pl.pieces.forEach(function (id) { var t = tracks.filter(function (x) { return x.id === id; })[0]; if (t && t.rgb) { s[0] += t.rgb[0]; s[1] += t.rgb[1]; s[2] += t.rgb[2]; k++; } }); });
      if (k) colors[tm] = vividHex([s[0] / k, s[1] / k, s[2] / k]);
    });
    if (input.colors) Object.keys(input.colors).forEach(function (k2) { if (!colors[k2]) colors[k2] = input.colors[k2]; });
    if (meta.ourHex) colors.A = meta.ourHex;

    // ---- the rims: where each basket is in the picture, every frame (clicked, or worked out from the court and the
    // players' heights: a rim is 10 ft up)
    var rimsAt = rimPositions(frames, Hs, calib, C, players, fps);

    // ---- the ball: who has it
    var ball = frames.map(function (f) { return f.B ? { x: f.B[0], y: f.B[1], r: f.B[2], seen: !!f.B[3] } : null; });
    var bp = ballPath(frames, fps); if (bp) ball = bp;
    // short gaps filled in (straight line): a ball hidden behind a player for a moment
    for (var i = 0; i < n; i++) if (!ball[i]) {
      var a0 = i - 1; while (a0 >= 0 && !ball[a0]) a0--;
      var b0 = i + 1; while (b0 < n && !ball[b0]) b0++;
      var cutIn = false; for (var ck = a0 + 1; ck <= b0 && ck < n; ck++) if (frames[ck].cut) cutIn = true;
      if (!cutIn && a0 >= 0 && b0 < n && b0 - a0 <= Math.max(3, fps * 0.7)) {
        var u = (i - a0) / (b0 - a0);
        ball[i] = { x: ball[a0].x + u * (ball[b0].x - ball[a0].x), y: ball[a0].y + u * (ball[b0].y - ball[a0].y), r: ball[a0].r, seen: false, filled: true };
      }
    }
    var owner = new Array(n).fill(null);
    for (i = 0; i < n; i++) {
      var B = ball[i]; if (!B) continue;
      // a ball flying fast (a pass, a shot) belongs to nobody, even passing right by someone: its speed against the
      // nearest player's, in his heights a second (a dribble stays under ~2; a pass is 4 and up)
      var Bp = ball[i - 1], Bn = ball[i + 1];
      var best = null, bd = 1e9, second = 1e9;
      players.forEach(function (pl) {
        var p = pl.at[i]; if (!p || pl.minor) return;
        var b = p.b, w = b[2] - b[0], h = b[3] - b[1];
        var cx = Math.max(b[0] - 0.2 * w, Math.min(b[2] + 0.2 * w, B.x)), cy = Math.max(b[1] + 0.05 * h, Math.min(b[3], B.y));
        var d = Math.hypot(B.x - cx, B.y - cy) / h;
        if (Bp && Bn && d < 0.32) {
          var pa = pl.at[i - 1], pb = pl.at[i + 1];
          var mvx = pa && pb ? ((pb.b[0] + pb.b[2]) - (pa.b[0] + pa.b[2])) / 2 : 0, mvy = pa && pb ? ((pb.b[1] + pb.b[3]) - (pa.b[1] + pa.b[3])) / 2 : 0;
          var rel = Math.hypot(Bn.x - Bp.x - mvx, Bn.y - Bp.y - mvy) / 2 * fps / h;
          if (rel > 3.2) d += 1;                      // flying past him
        }
        if (d < bd) { second = bd; bd = d; best = pl; } else if (d < second) second = d;
      });
      if (best && bd < 0.32 && (second - bd > 0.08 || bd < 0.05)) owner[i] = best.id;
    }
    // hysteresis: a new holder only after two frames in a row (a ball passing someone's hands on the way isn't his)
    var hold = new Array(n).fill(null), curO = null, cand2 = null, cnt = 0;
    for (i = 0; i < n; i++) {
      var o = owner[i];
      if (o === curO) { cand2 = null; cnt = 0; hold[i] = curO; continue; }
      if (o === null) { hold[i] = null; if (++cnt > Math.max(2, fps * 0.5)) curO = null; continue; }
      if (o === cand2) cnt++; else { cand2 = o; cnt = 1; }
      if (cnt >= 2) { curO = o; cand2 = null; cnt = 0; hold[i - 1] = curO; }
      hold[i] = curO;
    }
    // possessions by a player: runs of frames he holds it
    var segs = [], s0 = null;
    for (i = 0; i <= n; i++) {
      var h2 = i < n ? hold[i] : null;
      if (s0 && i < n && frames[i].cut) { s0.e = i - 1; s0.cut = true; segs.push(s0); s0 = null; }      // (another shot of the game: nobody carries the ball across a cut)
      if (s0 && (h2 !== s0.p || i === n)) { s0.e = i - 1; segs.push(s0); s0 = null; }
      if (h2 && !s0) s0 = { p: h2, s: i };
    }
    var teamOfPlayer = {}; players.forEach(function (pl) { teamOfPlayer[pl.id] = pl.team; });

    // ---- events: shots, passes, rebounds, turnovers
    var events = [], shotsByT = [];
    var dirOf = attackDirections(players, segs, teamOfPlayer, frames, fps, C);    // which basket each team attacks, frame by frame
    for (var si = 0; si < segs.length; si++) {
      var sg = segs[si], nx = segs[si + 1], team = teamOfPlayer[sg.p], end = sg.e;
      var shot = rimsAt.length ? detectShot(ball, rimsAt, end, nx ? nx.s : Math.min(n - 1, end + fps * 3), fps, dirOf, team, players, sg.p) : null;
      var shooter = P[sg.p];
      if (shot) {
        var sp = spotAt(shooter, shot.release, fps);
        var side = shot.side, dist = sp ? Math.hypot(sp[0] - rimX(C, side), sp[1]) : null;
        var three = sp ? isThree(sp, side, C) : false;
        var e = { type: "shot", t: frames[shot.release] ? frames[shot.release].t : null, f: shot.release, player: sg.p, team: team, made: shot.made, side: side,
          x: sp ? round(sp[0], 1) : null, y: sp ? round(sp[1], 1) : null, dist: dist != null ? round(dist, 1) : null, three: three, conf: round(shot.conf, 2) };
        e.pts = e.made ? (three ? 3 : 2) : 0;
        if (sp && !three && dist != null && dist > 13 && dist < 16.5 && Math.abs(sp[1]) < 3 && quietAround(players, shot.release, sg.p, fps)) { e.ft = true; e.pts = e.made ? 1 : 0; }
        // how it came: straight off a pass, off the dribble, or at the end of a drive
        var last = events[events.length - 1], held = (shot.release - sg.s) * dt, st0 = spotAt(shooter, sg.s, fps), far0 = st0 ? Math.hypot(st0[0] - rimX(C, side), st0[1]) : null;
        if (!e.ft && sp) e.how = far0 != null && dist != null && far0 - dist > 9 && dist < 9 ? "drive" : held < 1.4 && last && (last.type === "pass" || last.type === "handoff") && last.to === sg.p ? "catch and shoot" : held < 1.4 && last && last.type === "rebound" && last.player === sg.p ? "putback" : dist != null && dist < 5 ? "at the rim" : "off the dribble";
        events.push(e); shotsByT.push(e);
        if (nx && !e.made) {                       // the rebound: whoever gets it next
          var gapR = (nx.s - shot.rimFrame) * dt;
          if (gapR < 4) events.push({ type: "rebound", t: frames[nx.s].t, f: nx.s, player: nx.p, team: teamOfPlayer[nx.p], off: teamOfPlayer[nx.p] === team, shot: events.length - 1 });
        }
        continue;
      }
      if (!nx || sg.cut) continue;
      var across = false; for (var cx2 = sg.e + 1; cx2 <= nx.s; cx2++) if (frames[cx2].cut) across = true;
      if (across) continue;
      var gap2 = (nx.s - sg.e) * dt;
      if (nx.p === sg.p) continue;
      if (teamOfPlayer[nx.p] === team && gap2 <= 2.5) {
        var a1 = spotAt(shooter, sg.e, fps), b1 = spotAt(P[nx.p], nx.s, fps);
        var handoff = a1 && b1 && Math.hypot(a1[0] - b1[0], a1[1] - b1[1]) < 4.5 && gap2 < 0.6;
        events.push({ type: handoff ? "handoff" : "pass", t: frames[sg.e].t, f: sg.e, player: sg.p, to: nx.p, team: team,
          x: a1 ? round(a1[0], 1) : null, y: a1 ? round(a1[1], 1) : null, x2: b1 ? round(b1[0], 1) : null, y2: b1 ? round(b1[1], 1) : null });
      // (a change of teams only when both really had it: two men wrestling for a ball, or passing close by it, isn't a turnover each time)
      } else if (teamOfPlayer[nx.p] !== team && gap2 <= 3 && (sg.e - sg.s + 1) * dt >= 0.45 && (nx.e - nx.s + 1) * dt >= 0.45) {
        var lastShot = shotsByT[shotsByT.length - 1];
        var afterMake = lastShot && lastShot.made && sg.s - lastShot.f < fps * 6;
        if (!afterMake) {
          var stl = gap2 < 1.2;
          events.push({ type: "turnover", t: frames[sg.e].t, f: sg.e, player: sg.p, team: team, by: stl ? nx.p : null });
          if (stl) events.push({ type: "steal", t: frames[nx.s].t, f: nx.s, player: nx.p, team: teamOfPlayer[nx.p] });
        }
      }
    }
    // assists: a pass, then the receiver scores within 4 seconds without anyone else touching it
    events.forEach(function (e, k) {
      if (e.type !== "shot" || !e.made || e.ft) return;
      for (var j = k - 1; j >= 0; j--) {
        var q = events[j];
        if (q.type === "shot" || q.type === "turnover" || q.type === "steal" || q.type === "rebound") break;
        if ((q.type === "pass" || q.type === "handoff") && q.to === e.player && (e.f - q.f) * dt <= 4) { q.assist = true; e.assistedBy = q.player; break; }
        if ((q.type === "pass" || q.type === "handoff") && q.to !== e.player) break;
      }
    });
    // shots let go in plain sight whose flight was lost against the crowd: who, where and when are known, the result isn't
    // (kept apart from the box score until a coach says made or missed)
    var attempts = hasCourt ? releases(frames, players, C, dirOf, fps, shotsByT) : [];
    // user corrections (make/miss, who shot it, deleted, added)
    applyEdits(events, labels.events || {}, attempts);

    // ---- team possessions (a team holding the ball, until a shot that ends it, a turnover or the other team has it)
    var poss = teamPossessions(segs, events, teamOfPlayer, frames, fps);

    // ---- per player
    var box = {}, score = { A: 0, B: 0 };
    players.forEach(function (pl) { box[pl.id] = playerLine(pl, fps, C, hasCourt); });
    events.forEach(function (e) {
      var b = box[e.player]; if (!b) return;
      if (e.type === "shot") {
        if (e.ft) { b.fta++; if (e.made) b.ftm++; }
        else { b.fga++; if (e.made) b.fgm++; if (e.three) { b.fg3a++; if (e.made) b.fg3m++; } }
        b.pts += e.pts; score[e.team] = (score[e.team] || 0) + e.pts;
        if (e.x != null) b.shots.push([e.x, e.y, e.made ? 1 : 0, e.three ? 1 : 0, e.side]);
        if (e.assistedBy && box[e.assistedBy]) box[e.assistedBy].ast++;
      }
      if (e.type === "rebound") { b.reb++; if (e.off) b.oreb++; else b.dreb++; }
      if (e.type === "turnover") b.tov++;
      if (e.type === "steal") b.stl++;
      if (e.type === "pass" || e.type === "handoff") { b.passes++; if (box[e.to]) box[e.to].received++; }
    });
    segs.forEach(function (sg) { var b = box[sg.p]; if (b) { b.touches++; b.poss_sec += (sg.e - sg.s + 1) * dt; } });
    var guard = hasCourt ? defence(poss, players, P, events.concat(attempts), segs, dirOf, box, fps, C, attempts) : null;
    // plus-minus and lineups: who was on the floor when each basket was scored
    var lineups = lineupStats(players, events, frames, fps);
    events.forEach(function (e) {
      if (e.type !== "shot" || !e.made) return;
      players.forEach(function (pl) { if (pl.at[e.f] && box[pl.id]) box[pl.id].pm += pl.team === e.team ? e.pts : -e.pts; });
    });

    // ---- plays and defence
    var plays = hasCourt ? playbook(poss, players, P, events, dirOf, fps, C) : { sets: [], possessions: [] };

    // ---- the summary
    var teamTot = { A: emptyTeam(), B: emptyTeam() };
    players.forEach(function (pl) { var t = teamTot[pl.team], b = box[pl.id]; if (!t) return; ["pts", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "reb", "oreb", "dreb", "ast", "tov", "stl", "passes"].forEach(function (k) { t[k] += b[k]; }); t.dist_ft += b.dist_ft; });
    poss.forEach(function (p) { if (teamTot[p.team]) { teamTot[p.team].poss++; teamTot[p.team].poss_sec += p.dur; } });
    var totalPoss = (teamTot.A.poss_sec + teamTot.B.poss_sec) || 1;
    teamTot.A.poss_pct = round(100 * teamTot.A.poss_sec / totalPoss); teamTot.B.poss_pct = round(100 * teamTot.B.poss_sec / totalPoss);
    ["A", "B"].forEach(function (k) { var t = teamTot[k]; t.ppp = t.poss ? round(t.pts / t.poss, 2) : null; t.dist_mi = round(t.dist_ft / 5280, 2); });

    return {
      version: 1, court: calib.court || "hs", hasCourt: hasCourt, fps: fps, duration: n ? frames[n - 1].t - frames[0].t : 0,
      players: players.map(function (pl) {
        return { id: pl.id, team: pl.team, name: pl.name, num: pl.num || null, numSure: !!pl.numSure, pieces: pl.pieces, frames: pl.pts.length, minor: pl.minor, box: box[pl.id],
          on: pl.pts.map(function (q) { return q.f; }) };
      }),
      teamOf: teamOf, merges: merges, events: events, attempts: attempts, possessions: poss, score: score, team: teamTot, lineups: lineups, plays: plays, defence: guard, colors: colors,
      hold: hold, rims: rimsAt.length ? true : false, Hs: Hs.map(function (h) { return h ? h.map(function (v) { return round(v, 7); }) : null; })
    };
  }

  // ---- the ball over the whole film. Every picture has a few spots that look like it (U: a head and a knee can too); the ball is
  // the one that keeps going: of all the ways through a shot of the game, the one whose spots look most like a ball and move most
  // like one, the camera's own motion taken out. Null when the film has no such spots (an older one): the live tracker's ball stands.
  function ballPath(frames, fps) {
    var n = frames.length, seen = 0; frames.forEach(function (f) { if (f.U && f.U.length) seen++; }); if (seen < 8) return null;
    var hs = []; frames.forEach(function (f, i) { if (i % 5 === 0) (f.P || []).forEach(function (p) { hs.push(p[4] - p[2]); }); }); var tall = median(hs) || 100, ft = tall / 6.4, r = 0.42 * ft;
    var worth = function (s) { s = Math.max(0.03, Math.min(0.97, s / 100)); return Math.log(s / (1 - s)) + 0.75; }, G = Math.max(3, Math.round(fps * 0.9)), C = [], D = [], B = [], shot = 0, sh = [], inv = [];
    // (the camera stands still and turns: two pictures' courts, laid on each other, carry any point of one into the other)
    var over = function (i, q, u) { var a = frames[i].H, b = inv[q]; if (!a || !b) return [u[0], u[1]]; var w = a[6] * u[0] + a[7] * u[1] + a[8], X = (a[0] * u[0] + a[1] * u[1] + a[2]) / w, Y = (a[3] * u[0] + a[4] * u[1] + a[5]) / w, z = b[6] * X + b[7] * Y + b[8]; return [(b[0] * X + b[1] * Y + b[2]) / z, (b[3] * X + b[4] * Y + b[5]) / z]; };
    frames.forEach(function (f, i) { if (i && f.cut) shot++; sh.push(shot); C.push(f.U || []); inv.push(f.H ? inv3(f.H) : null); });
    for (var i = 0; i < n; i++) { D.push([]); B.push([]); C[i].forEach(function (u, j) {
      var w = worth(u[2]), best = w, from = null;
      for (var g = 1; g <= G; g++) { var q = i - g; if (q < 0 || sh[q] !== sh[i]) break; if (!C[q].length) continue; var hr = over(i, q, u); for (var z = 0; z < C[q].length; z++) {
        var dtq = Math.max(1 / fps, frames[i].t - frames[q].t), v = Math.hypot(hr[0] - C[q][z][0], hr[1] - C[q][z][1]) / ft / dtq; if (v > 62) continue;      // (feet a second: a hard pass is ~50)
        var s = D[q][z] + w - (v / 34) * (v / 34) * 0.8 - 0.9 * dtq; if (s > best) { best = s; from = [q, z]; } } }
      D[i].push(best); B[i].push(from); }); }
    var all = [], used = {}, out = new Array(n).fill(null), taken = new Array(n).fill(false); for (i = 0; i < n; i++) D[i].forEach(function (s, j) { all.push([s, i, j]); }); all.sort(function (a, b) { return b[0] - a[0]; });
    for (var a = 0; a < all.length && all[a][0] > 1.6; a++) {
      var path = [], c = [all[a][1], all[a][2]]; while (c && !used[c[0] + "," + c[1]]) { path.push(c); c = B[c[0]][c[1]]; }
      var top = 0; path.forEach(function (p) { top = Math.max(top, C[p[0]][p[1]][2]); }); if (top < 46) continue;      // (somewhere along the way it has to look like nothing else)
      var gain = all[a][0] - (c ? D[c[0]][c[1]] : 0); if (gain < 1.6 || path.length < 2) continue; var lo = path[path.length - 1][0], hi = path[0][0], clash = false; for (i = lo; i <= hi; i++) if (taken[i]) clash = true; if (clash) continue;
      path.forEach(function (p) { used[p[0] + "," + p[1]] = 1; var u = C[p[0]][p[1]]; if (u[2] < 36) return; out[p[0]] = { x: u[0], y: u[1], r: r, seen: true }; }); for (i = lo; i <= hi; i++) taken[i] = true;
    }
    return out;
  }

  // ---- the defence: who guards whom, how open every shot is, and what a shot like it is worth
  // Expected points of a shot: how often one from there goes in (typical rates by distance), moved by how close the nearest
  // defender was. A yardstick to compare looks with, not this player's own percentage.
  function shotValue(e) {
    if (e.ft) return 0.75; if (e.dist == null) return null;
    var p = e.three ? 0.36 : e.dist < 4 ? 0.62 : e.dist < 10 ? 0.44 : 0.41;
    if (e.open != null) p += e.open < 2 ? -0.10 : e.open < 4 ? -0.05 : e.open < 6 ? 0 : 0.04;
    return round(p * (e.three ? 3 : 2), 2);
  }
  function openLabel(ft) { return ft == null ? "" : ft < 2 ? "smothered" : ft < 4 ? "contested" : ft < 6 ? "open" : "wide open"; }
  function defence(poss, players, P, events, segs, dirOf, box, fps, C, attempts) {
    var men = players.filter(function (p) { return !p.minor && (p.team === "A" || p.team === "B"); }), pairs = {}, step = Math.max(1, Math.round(fps / 5)), team = { A: Z(), B: Z() };
    function Z() { return { shots: 0, open: 0, value: 0, spacing: 0, sn: 0, contests: 0 }; }
    men.forEach(function (p) { var b = box[p.id]; b.guarded = 0; b.d_fga = 0; b.d_fgm = 0; b.d_pts = 0; b.contests = 0; b.d_ft = null; b.paint = 0; b.drives = 0; b.xpts = 0; b._d = [0, 0]; });
    // each possession: every defender's man is the one he stays nearest to through it, one man each
    poss.forEach(function (q) {
      var D = men.filter(function (p) { return p.team !== q.team; }), O = men.filter(function (p) { return p.team === q.team; }), L = [];
      if (q.s == null || q.e == null || (q.e - q.s) / fps < 1.5) return;
      D.forEach(function (d) { O.forEach(function (o) {
        var s = 0, n = 0; for (var f = q.s; f <= q.e; f += step) { var a = d.at[f], b = o.at[f]; if (a && b && a.s && b.s && isFinite(a.s[0] + a.s[1] + b.s[0] + b.s[1])) { s += Math.min(25, Math.hypot(a.s[0] - b.s[0], a.s[1] - b.s[1])); n++; } }
        if (n >= 4) L.push([s / n, n, d.id, o.id]);
      }); });
      L.sort(function (x, y) { return x[0] - y[0]; }); var uD = {}, uO = {}; q.guard = {};
      L.forEach(function (l) { if (uD[l[2]] || uO[l[3]] || l[0] > 14) return; uD[l[2]] = uO[l[3]] = 1; q.guard[l[3]] = l[2]; var k = l[2] + ">" + l[3], g = pairs[k] || (pairs[k] = { d: l[2], o: l[3], sec: 0, ft: 0, fga: 0, fgm: 0, pts: 0 }), sec = l[1] * step / fps; g.ft += l[0] * sec; g.sec += sec; var bx = box[l[2]]; bx._d[0] += l[0] * sec; bx._d[1] += sec; });
      // the offence's spacing: how far apart its men stand, on average
      for (var f2 = q.s; f2 <= q.e; f2 += step * 3) { var S = O.map(function (o) { return o.at[f2] && o.at[f2].s; }).filter(Boolean); if (S.length < 4) continue; var sm = 0, c = 0; S.forEach(function (a, i) { S.slice(i + 1).forEach(function (b) { sm += Math.hypot(a[0] - b[0], a[1] - b[1]); c++; }); }); team[q.team].spacing += sm / c; team[q.team].sn++; }
    });
    events.forEach(function (e) {
      var tried = attempts.indexOf(e) >= 0;                          // (a shot whose result wasn't seen: how open he was, still)
      if ((e.type !== "shot" && !tried) || e.ft || e.deleted) return; var sh = P[e.player]; if (!sh) return; var sp = spotAt(sh, e.f, fps); if (!sp) return;
      var best = null, bd = 1e9, seen = 0; men.forEach(function (d) { if (d.team === e.team) return; var s = d.at[e.f] ? d.at[e.f].s : spotAt(d, e.f, Math.min(3, fps)); if (!s) return; seen++; var r = Math.hypot(s[0] - sp[0], s[1] - sp[1]); if (r < bd) { bd = r; best = d; } });
      // (with most of the defence out of the picture, nobody near him means nothing)
      if (best && (seen >= 3 || bd < 4)) { e.open = round(bd, 1); e.look = openLabel(bd); e.near = best.id; }
      e.value = shotValue(e); var b = box[e.player], T = team[e.team]; if (b && !tried && e.value != null) b.xpts = round(b.xpts + e.value, 2); T.shots++; if (e.value != null) T.value += e.value; if (e.open >= 4) T.open++;
      var q = poss.filter(function (x) { return x.team === e.team && e.f >= x.s - 2 && e.f <= x.e + fps * 1.5; })[0], g = (q && q.guard && q.guard[e.player]) || (bd < 6 && best ? best.id : null);
      if (e.open < 4 && best) { box[best.id].contests++; team[best.team].contests++; }
      if (g != null && box[g]) { e.guardedBy = g; if (tried) return; box[g].d_fga++; if (e.made) { box[g].d_fgm++; box[g].d_pts += e.pts; } var pr = pairs[g + ">" + e.player]; if (pr) { pr.fga++; if (e.made) { pr.fgm++; pr.pts += e.pts; } } }
    });
    // with the ball: into the paint, and driven there
    segs.forEach(function (sg) {
      var pl = P[sg.p], b = box[sg.p]; if (!pl || !b || b.paint == null) return; var inn = false, far = 0, near = 1e9;
      for (var f = sg.s; f <= sg.e; f++) { var p = pl.at[f]; if (!p || !p.s) continue; var side = p.s[0] < 0 ? -1 : 1, d = Math.hypot(p.s[0] - rimX(C, side), p.s[1]); if (Math.abs(p.s[0]) > C.L / 2 - 19 && Math.abs(p.s[1]) < C.lane / 2) inn = true; if (d > far && near > 1e8) far = d; if (far > 18 && d < 10) near = d; }
      if (inn) b.paint++; if (near < 1e8) b.drives++;
    });
    men.forEach(function (p) { var b = box[p.id]; b.guarded = round(b._d[1], 1); b.d_ft = b._d[1] > 3 ? round(b._d[0] / b._d[1], 1) : null; delete b._d; });
    ["A", "B"].forEach(function (k) { var t = team[k]; t.value = t.shots ? round(t.value / t.shots, 2) : null; t.openPct = t.shots ? round(100 * t.open / t.shots) : null; t.spacing = t.sn ? round(t.spacing / t.sn, 1) : null; delete t.sn; });
    return { team: team, pairs: Object.keys(pairs).map(function (k) { var g = pairs[k]; return { d: g.d, o: g.o, sec: round(g.sec, 1), ft: round(g.ft / g.sec, 1), fga: g.fga, fgm: g.fgm, pts: g.pts }; }).filter(function (g) { return g.sec >= 3; }).sort(function (a, b) { return b.sec - a.sec; }) };
  }

  function vividHex(c) {
    var mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
    if ((mx - mn) / Math.max(1, mx) < 0.3) return mx > 105 ? "#F4F4F4" : "#9AA3AD";
  // a coloured jersey: its hue, made rich and bright (a TV picture or a gym's light washes it out)
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, M = mx / 255, d = (mx - mn) / 255, h;
    h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    var S = 0.78, V = 0.95, C = V * S, X = C * (1 - Math.abs((h / 60) % 2 - 1)), m0 = V - C, rgb;
    rgb = h < 60 ? [C, X, 0] : h < 120 ? [X, C, 0] : h < 180 ? [0, C, X] : h < 240 ? [0, X, C] : h < 300 ? [X, 0, C] : [C, 0, X];
    return "#" + rgb.map(function (v) { return ("0" + Math.round((v + m0) * 255).toString(16)).slice(-2); }).join("");
  }
  function emptyTeam() { return { pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, dreb: 0, ast: 0, tov: 0, stl: 0, passes: 0, poss: 0, poss_sec: 0, dist_ft: 0 }; }

  // a jersey colour picked on the page -> the same 75-bin histogram the worker makes (for "our team wears ...")
  function colorHist(hex) {
    var r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, s = mx ? (mx - mn) / mx : 0, h = new Array(75).fill(0), bin;
    if (s < 0.22 || v < 0.16) bin = 72 + (v < 0.3 ? 0 : v < 0.7 ? 1 : 2);
    else { var hh = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; hh = (hh * 60 + 360) % 360; bin = Math.floor(hh / 45) * 9 + (s < 0.5 ? 0 : s < 0.75 ? 1 : 2) * 3 + (v < 0.45 ? 0 : v < 0.75 ? 1 : 2); }
    h[bin] = 1; return h;
  }

  function spotAt(pl, f, fps) {
    if (!pl) return null;
    for (var d = 0; d <= Math.max(2, fps); d++) {
      var p = pl.at[f - d] || pl.at[f + d];
      if (p && p.s) return p.s;
    }
    return null;
  }
  function isThree(sp, side, C) {
    var bx = rimX(C, side), dx = Math.abs(sp[0] - bx), d = Math.hypot(sp[0] - bx, sp[1]);
    if (Math.abs(sp[1]) >= C.corner - 0.3 && dx <= 14) return true;                // the corners
    return d >= C.three - 0.3;
  }
  function quietAround(players, f, shooterId, fps) {
    // a free throw: nobody moving much in the second before it
    var moving = 0;
    players.forEach(function (pl) {
      if (pl.id === shooterId) return;
      var a = pl.at[f - fps], b = pl.at[f];
      if (a && b && a.s && b.s && Math.hypot(a.s[0] - b.s[0], a.s[1] - b.s[1]) > 4) moving++;
    });
    return moving <= 1;
  }

  // the rims in the picture, every frame: [{f: [[x, y, r] for side -1, [x, y, r] for side +1]}] (null when not seen)
  function rimPositions(frames, Hs, calib, C, players, fps) {
    var n = frames.length, out = new Array(n), clicked = (calib.keyframes || []).filter(function (k) { return k.rims && (k.rims[0] || k.rims[1]); });
    var anyH = Hs.some(function (h) { return h; });
    if (!clicked.length && !anyH) return [];
    // pixels per foot, up from the floor, near a spot: from the players' boxes there (a player is ~6.4 ft tall)
    function pxPerFt(f, x, y) {
      var hs = [];
      players.forEach(function (pl) { var p = pl.at[f]; if (p && Math.abs((p.b[0] + p.b[2]) / 2 - x) < 400) hs.push((p.b[3] - p.b[1]) / 6.4); });
      return hs.length ? median(hs) : null;
    }
    for (var f = 0; f < n; f++) {
      // (the camera worked out -- film-find.js: the rims are exactly where it would see them)
      if (frames[f].R) { out[f] = frames[f].R; continue; }
      var H = Hs[f], Hi = H ? inv3(H) : null, r = [null, null];
      [-1, 1].forEach(function (side, k) {
        // clicked rims, carried by the camera's motion like everything else
        var kf = null; clicked.forEach(function (c) { if (c.rims[k] && (!kf || Math.abs(c.i - f) < Math.abs(kf.i - f))) kf = c; });
        if (kf && (calib.fixed || !Hs[kf.i] || !H)) { r[k] = [kf.rims[k][0], kf.rims[k][1], kf.rims[k][2] || 12]; return; }
        if (kf && H && Hs[kf.i]) {
          // the clicked rim's spot moves the way the floor right under it moves
          var Hk = Hs[kf.i], floorK = apply(Hk, [kf.rims[k][0], kf.rims[k][1] + (kf.rims[k][3] || 0)]);
          var footNow = apply(inv3(H), floorK), footThen = [kf.rims[k][0], kf.rims[k][1] + (kf.rims[k][3] || 0)];
          r[k] = [kf.rims[k][0] + (footNow[0] - footThen[0]), kf.rims[k][1] + (footNow[1] - footThen[1]), kf.rims[k][2] || 12];
          return;
        }
        if (!Hi) return;
        // not clicked: the point on the floor under the rim, lifted 10 ft
        var under = apply(Hi, [rimX(C, side), 0]), ppf = pxPerFt(f, under[0], under[1]);
        if (!ppf) return;
        r[k] = [under[0], under[1] - 10 * ppf, 0.75 * ppf];
      });
      out[f] = r;
    }
    return out;
  }

  // a shot being let go: our ball finder sees the ball above a player's head and rising off him, for two looks or more,
  // then it leaves him -- and no teammate has it right after (a pass over the top)
  function releases(frames, players, C, dirOf, fps, known) {
    var out = [];
    players.forEach(function (pl) {
      if (pl.minor) return; var run = null;
      function done() {
        var r = run; run = null; if (!r || r.h.length < 2) return;
        var a = r.h[0], z = r.h[r.h.length - 1], top = Math.max.apply(null, r.h.map(function (q) { return q.s; }));
        if (top < 60 || z.up - a.up < 0.12 || z.up < 0.1) return;
        var sp = spotAt(pl, z.f, fps); if (!sp) return;
        var side = (dirOf && dirOf(pl.team, z.f)) || (sp[0] < 0 ? -1 : 1), dist = Math.hypot(sp[0] - rimX(C, side), sp[1]); if (dist > 34) return;
        for (var f = z.f + 1; f <= Math.min(frames.length - 1, z.f + Math.round(fps * 0.7)); f++) {
          if (frames[f].cut) break;
          var bad = (frames[f].U || []).some(function (u) { return u[2] >= 50 && players.some(function (q) {
            if (q.team !== pl.team || !q.at[f]) return false; var b = q.at[f].b, h = b[3] - b[1];
            return u[0] > b[0] - 0.1 * h && u[0] < b[2] + 0.1 * h && u[1] > b[1] + (q === pl ? 0 : -0.1) * h && u[1] < b[3]; }); });
          if (bad) return;
        }
        if (known.some(function (e) { return Math.abs(e.f - z.f) < fps * 1.2; })) return;
        out.push({ type: "shot", t: frames[z.f].t, f: z.f, player: pl.id, team: pl.team, made: null, seen: false, side: side, x: round(sp[0], 1), y: round(sp[1], 1), dist: round(dist, 1), three: isThree(sp, side, C), pts: 0, conf: round(top / 100, 2) });
      }
      for (var f = 0; f < frames.length; f++) {
        if (frames[f].cut) run = null;
        var p = pl.at[f], hit = null;
        if (p) { var b = p.b, h = b[3] - b[1], w = b[2] - b[0];
          (frames[f].U || []).forEach(function (u) { var up = (b[1] - u[1]) / h; if (up > -0.12 && up < 0.6 && Math.abs(u[0] - (b[0] + b[2]) / 2) < Math.max(0.6 * w, 0.24 * h) && (!hit || u[2] > hit.s)) hit = { f: f, up: up, s: u[2] }; }); }
        if (hit) { if (!run) run = { h: [] }; var L = run.h[run.h.length - 1]; if (L && hit.up < L.up - 0.06) { done(); run = { h: [] }; } run.h.push(hit); }
        else if (run && f - run.h[run.h.length - 1].f > Math.max(1, fps * 0.2)) done();
      }
      done();
    });
    // (two men near the same ball: the one it was surest of)
    out.sort(function (a, b) { return a.f - b.f; });
    return out.filter(function (e, i) { return !out.some(function (q, j) { return j !== i && Math.abs(q.f - e.f) < fps * 1.2 && (q.conf > e.conf || (q.conf === e.conf && j < i)); }); });
  }

  // a shot: after the holder lets go, the ball rises and comes down at a rim. Made: it then shows up below the rim,
  // right under it, coming down through it.
  function detectShot(ball, rims, from, to, fps, dirOf, team, players, shooterId) {
    var n = ball.length, best = null;
    to = Math.min(n - 1, Math.max(to, from + 1), from + Math.round(fps * 3));
    var b0 = ball[from]; if (!b0 || !rims[from]) return null;
    var minY = b0.y, rose = false;
    for (var f = from + 1; f <= to; f++) {
      var b = ball[f], R = rims[f]; if (!b || !R) continue;
      if (b.y < minY) minY = b.y;
      [0, 1].forEach(function (k) {
        var r = R[k]; if (!r) return;
        var ppf = r[2] / 0.75, d = Math.hypot(b.x - r[0], b.y - r[1]) / ppf;      // feet
        if (b0.y - minY > 1.2 * ppf) rose = true;
        if (d < 3.2 && (!best || d < best.d)) best = { d: d, f: f, k: k, ppf: ppf };
      });
    }
    if (!best) return null;
    // a ball that never rose, or a layup by the holder carrying it there, needs to have come close
    if (!rose && best.d > 1.6) return null;
    var side = best.k === 0 ? -1 : 1;
    if (dirOf && dirOf(team, from) && dirOf(team, from) !== side && best.d > 1.2) return null;     // (his own team's basket only)
    // made: within the next second, the ball is under the rim (0.8 - 4 ft below, within 1.4 ft to the side)
    var made = false, R0 = rims[best.f][best.k];
    for (f = best.f + 1; f <= Math.min(n - 1, best.f + fps * 1.1); f++) {
      var bb = ball[f], Rf = rims[f] && rims[f][best.k]; if (!bb || !Rf) continue;
      var dx = (bb.x - Rf[0]) / best.ppf, dy = (bb.y - Rf[1]) / best.ppf;
      if (dy > 0.8 && dy < 4 && Math.abs(dx) < 1.4) { made = true; break; }
      if (Math.abs(dx) > 3) break;
    }
    void R0; void players; void shooterId;
    var conf = Math.max(0.2, Math.min(1, 1.3 - best.d / 3 + (rose ? 0.2 : 0)));
    return { release: from, rimFrame: best.f, side: side, made: made, conf: conf };
  }

  // which basket each team attacks (+1 or -1), at any frame: from where its shots go, else where its players stand
  // when it has the ball. A side switch (halftime) is found where the evidence flips.
  function attackDirections(players, segs, teamOf, frames, fps, C) {
    var votes = [];
    segs.forEach(function (sg) {
      var team = teamOf[sg.p], xs = [];
      players.forEach(function (pl) {
        if (pl.team !== team) return;
        for (var f = sg.s; f <= sg.e; f++) { var p = pl.at[f]; if (p && p.s) xs.push(p.s[0]); }
      });
      if (xs.length) votes.push({ f: (sg.s + sg.e) >> 1, team: team, x: median(xs) });
    });
    // one switch at most (halftime): the split that best explains the votes
    function dirFor(team) {
      var v = votes.filter(function (q) { return q.team === team && Math.abs(q.x) > 6; });
      if (!v.length) return function () { return 0; };
      var best = { cut: -1, a: 0, b: 0, score: -1 };
      for (var k = 0; k <= v.length; k++) {
        var left = v.slice(0, k), right = v.slice(k);
        var a = Math.sign(left.reduce(function (s, q) { return s + Math.sign(q.x); }, 0)) || 0, b = Math.sign(right.reduce(function (s, q) { return s + Math.sign(q.x); }, 0)) || 0;
        var sc = left.filter(function (q) { return Math.sign(q.x) === a; }).length + right.filter(function (q) { return Math.sign(q.x) === b; }).length - (k > 0 && k < v.length && a !== b ? 2 : 0);
        if (sc > best.score) best = { cut: k ? v[k - 1].f : -1, a: a, b: b, score: sc };
      }
      return function (f) { return f <= best.cut ? best.a : best.b; };
    }
    var dA = dirFor("A"), dB = dirFor("B");
    void frames; void fps; void C;
    return function (team, f) { return team === "A" ? dA(f) : team === "B" ? dB(f) : 0; };
  }

  function teamPossessions(segs, events, teamOf, frames, fps) {
    var out = [], cur = null;
    function close(f, how) { if (cur) { cur.e = f; cur.end = how; cur.dur = Math.max(0, (cur.e - cur.s) / fps); if (cur.dur >= 1) out.push(cur); cur = null; } }
    var ev = {}; events.forEach(function (e) { (ev[e.f] = ev[e.f] || []).push(e); });
    segs.forEach(function (sg) {
      var team = teamOf[sg.p];
      if (!cur || cur.team !== team) { close(sg.s - 1, cur ? "change" : null); cur = { team: team, s: sg.s, holders: [], events: [] }; }
      cur.holders.push([sg.p, sg.s, sg.e]);
      for (var f = sg.s; f <= sg.e + 2; f++) (ev[f] || []).forEach(function (e) {
        if (e.team === team && cur) cur.events.push(e);
        if (cur && e.type === "shot" && e.team === team && (e.made || e.ft)) { cur.pts = (cur.pts || 0) + e.pts; close(f, "score"); }
        else if (cur && e.type === "turnover" && e.team === team) close(f, "turnover");
      });
    });
    close(frames.length - 1, "end");
    out.forEach(function (p) { p.pts = p.pts || 0; p.t = frames[p.s] ? frames[p.s].t : 0; p.shot = p.events.some(function (e) { return e.type === "shot"; }); });
    return out;
  }

  function playerLine(pl, fps, C, hasCourt) {
    var dt = 1 / fps, b = { min: 0, pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, tov: 0, pm: 0,
      touches: 0, passes: 0, received: 0, poss_sec: 0, dist_ft: 0, avg_mph: 0, top_mph: 0, sprints: 0, shots: [], heat: null };
    b.min = round(pl.pts.length * dt / 60, 2);
    if (!hasCourt) return b;
    var speeds = [], heat = new Array(Math.ceil(C.L / 2) * Math.ceil(C.W / 2)).fill(0), cols = Math.ceil(C.L / 2), sprintOn = false, prev = null;
    pl.pts.forEach(function (p) {
      if (!p.s || p.bad) { prev = null; return; }
      var gx = Math.floor((p.s[0] + C.L / 2) / 2), gy = Math.floor((p.s[1] + C.W / 2) / 2);
      if (gx >= 0 && gy >= 0 && gx < cols && gy < Math.ceil(C.W / 2)) heat[gy * cols + gx]++;
      if (prev && p.f - prev.f <= 2) {
        var d = Math.hypot(p.s[0] - prev.s[0], p.s[1] - prev.s[1]), v = d / ((p.f - prev.f) * dt);
        if (v < 32) { b.dist_ft += d; speeds.push(v); }
        if (v > 16 && !sprintOn) { b.sprints++; sprintOn = true; } else if (v < 11) sprintOn = false;
      }
      prev = p;
    });
    var MPH = 0.681818;
    b.dist_ft = round(b.dist_ft); b.avg_mph = round((speeds.reduce(function (s, v) { return s + v; }, 0) / (speeds.length || 1)) * MPH, 1);
    b.top_mph = round(pct(speeds, 0.97) * MPH, 1);
    b.heat = heat; b.heatCols = cols;
    return b;
  }

  function lineupStats(players, events, frames, fps) {
    var out = {};
    ["A", "B"].forEach(function (team) {
      var ls = {}, n = frames.length, prevKey = null;
      for (var f = 0; f < n; f++) {
        var on = players.filter(function (pl) { return pl.team === team && pl.at[f] && !pl.minor; }).map(function (pl) { return pl.id; }).sort(function (a, b) { return a - b; });
        if (on.length !== 5) { prevKey = null; continue; }
        var k = on.join("-"), L = ls[k] || (ls[k] = { ids: on, sec: 0, pf: 0, pa: 0 });
        L.sec += 1 / fps; prevKey = k;
      }
      void prevKey;
      events.forEach(function (e) {
        if (e.type !== "shot" || !e.made) return;
        var on = players.filter(function (pl) { return pl.team === team && pl.at[e.f] && !pl.minor; }).map(function (pl) { return pl.id; }).sort(function (a, b) { return a - b; });
        var L = ls[on.join("-")]; if (!L) return;
        if (e.team === team) L.pf += e.pts; else L.pa += e.pts;
      });
      out[team] = Object.keys(ls).map(function (k) { var L = ls[k]; L.min = round(L.sec / 60, 2); L.pm = L.pf - L.pa; delete L.sec; return L; })
        .filter(function (L) { return L.min >= 0.25; }).sort(function (a, b) { return b.min - a.min; });
    });
    return out;
  }

  function applyEdits(events, edits, attempts) {
    Object.keys(edits).forEach(function (k) {
      var e = events.filter(function (q) { return q.type + ":" + q.f === k; })[0], ed = edits[k];
      // (one whose result wasn't seen: the coach's word makes it a shot in the box score)
      if (!e && attempts) for (var a = 0; a < attempts.length; a++) if ("shot:" + attempts[a].f === k && (ed.del || ed.made != null)) { e = attempts.splice(a, 1)[0]; if (!ed.del) events.push(e); break; }
      if (!e) return;
      if (ed.del) e.deleted = true;
      if (ed.made != null) { e.made = !!ed.made; e.pts = e.made ? (e.ft ? 1 : e.three ? 3 : 2) : 0; }
      if (ed.three != null) { e.three = !!ed.three; e.pts = e.made ? (e.three ? 3 : 2) : 0; }
      if (ed.player != null) e.player = ed.player;
    });
    (edits.__added || []).forEach(function (e) { events.push(e); });
    for (var i = events.length - 1; i >= 0; i--) if (events[i].deleted) events.splice(i, 1);
    events.sort(function (a, b) { return a.f - b.f; });
  }

  // ------------------------------------------------------------------ the playbook
  // Each half-court possession: the five on offence, flipped so they always attack the right-hand basket, from when
  // the set starts (everyone across half court) for up to 10 seconds. Similar possessions are grouped (players matched
  // to each other by position, then the average distance apart over time) -- the team's sets -- and each set is named
  // by its starting shape and the actions found in it.
  function playbook(poss, players, P, events, dirOf, fps, C) {
    var out = [], HORIZ = Math.round(fps * 10);
    poss.forEach(function (ps, pi) {
      var team = ps.team, dir = dirOf(team, ps.s) || 1;
      var five = players.filter(function (pl) { return pl.team === team && !pl.minor; });
      var dfive = players.filter(function (pl) { return pl.team !== team && (pl.team === "A" || pl.team === "B") && !pl.minor; });
      // the set starts once every attacker on the floor is in the front court
      var start = null;
      for (var f = ps.s; f <= ps.e; f++) {
        var xs = five.map(function (pl) { var p = pl.at[f]; return p && p.s ? p.s[0] * dir : null; }).filter(function (v) { return v != null; });
        if (xs.length >= 4 && xs.every(function (x) { return x > 1; })) { start = f; break; }
      }
      if (start == null || ps.e - start < fps * 2.5) return;
      var endF = Math.min(ps.e, start + HORIZ);
      var on = five.filter(function (pl) { return pl.at[start] && pl.at[start].s; }).slice(0, 5);
      if (on.length < 4) return;
      // each attacker's path (every half second), flipped to attack +x
      var step = Math.max(1, Math.round(fps / 2)), paths = on.map(function (pl) {
        var path = [];
        for (var f2 = start; f2 <= endF; f2 += step) { var sp = spotAt(pl, f2, fps); path.push(sp ? [sp[0] * dir, sp[1] * dir] : null); }
        return fillPath(path);
      });
      var holderAt = function (f3) { var h = null; ps.holders.forEach(function (hd) { if (f3 >= hd[1] && f3 <= hd[2]) h = hd[0]; }); return h; };
      var actions = findActions(on, dfive, start, endF, fps, dir, holderAt, events, C);
      var shape = alignment(paths.map(function (p) { return p[0]; }), C);
      var defense = defenseScheme(on, dfive, start, endF, fps, dir, C);
      out.push({ i: pi, team: team, t: ps.t, s: start, e: endF, pts: ps.pts, end: ps.end, shape: shape, actions: actions, defense: defense,
        ids: on.map(function (pl) { return pl.id; }), paths: paths.map(function (p) { return p.map(function (q) { return [round(q[0], 1), round(q[1], 1)]; }); }) });
    });
    // group the possessions into sets: agglomerative, on the role-matched path distance
    var sets = [];
    ["A", "B"].forEach(function (team) {
      var list = out.filter(function (o) { return o.team === team; });
      var groups = list.map(function (o) { return [o]; });
      var D = function (a, b) { return pathDist(a.paths, b.paths); };
      var merged = true;
      while (merged && groups.length > 1) {
        merged = false; var bi = -1, bj = -1, bd = 1e9;
        for (var i = 0; i < groups.length; i++) for (var j = i + 1; j < groups.length; j++) {
          var d = 0, c = 0;
          groups[i].forEach(function (a) { groups[j].forEach(function (b) { d += D(a, b); c++; }); });
          d /= c;
          var same = groups[i][0].shape === groups[j][0].shape ? 0 : 2.5;          // a different starting shape: a different set
          if (d + same < bd) { bd = d + same; bi = i; bj = j; }
        }
        if (bd < 7.5) { groups[bi] = groups[bi].concat(groups[bj]); groups.splice(bj, 1); merged = true; }
      }
      groups.forEach(function (g) {
        // the most typical possession of the group (smallest total distance to the rest)
        var med = g[0], md = 1e9;
        g.forEach(function (a) { var s = 0; g.forEach(function (b) { if (a !== b) s += D(a, b); }); if (s < md) { md = s; med = a; } });
        var acts = {}; g.forEach(function (o) { o.actions.forEach(function (a) { acts[a.name] = (acts[a.name] || 0) + 1; }); });
        var main = Object.keys(acts).sort(function (x, y) { return acts[y] - acts[x]; });
        var pts = g.reduce(function (s, o) { return s + (o.pts || 0); }, 0);
        var defs = {}; g.forEach(function (o) { defs[o.defense.kind] = (defs[o.defense.kind] || 0) + 1; });
        sets.push({ team: team, name: med.shape + (main.length ? " · " + main[0] : ""), shape: med.shape, actions: main.slice(0, 3), count: g.length,
          pts: pts, ppp: round(pts / g.length, 2), scored: g.filter(function (o) { return o.pts > 0; }).length, examples: g.map(function (o) { return o.i; }),
          paths: med.paths, typical: med.i, vs: defs });
      });
    });
    sets.sort(function (a, b) { return b.count - a.count; });
    return { sets: sets, possessions: out };
  }
  function fillPath(p) {
    var last = null, i;
    for (i = 0; i < p.length; i++) { if (p[i]) last = p[i]; else if (last) p[i] = last.slice(); }
    last = null;
    for (i = p.length - 1; i >= 0; i--) { if (p[i]) last = p[i]; else p[i] = last ? last.slice() : [0, 0]; }
    return p;
  }
  // two possessions' paths, players paired up the closest way (Hungarian on the whole paths), averaged in feet
  function pathDist(A, B) {
    var n = Math.min(A[0].length, B[0].length);
    if (!n) return 99;
    var cost = A.map(function (pa) { return B.map(function (pb) { var s = 0; for (var t = 0; t < n; t++) s += Math.hypot(pa[t][0] - pb[t][0], pa[t][1] - pb[t][1]); return s / n; }); });
    var H = root.BAFilmTrack ? root.BAFilmTrack.hungarian : null, m = H ? H(cost, 1e6) : cost.map(function (r, i) { return [i, i]; });
    var s = 0; m.forEach(function (rc) { s += cost[rc[0]][rc[1]]; });
    return s / (m.length || 1) + Math.abs(A.length - B.length) * 6;
  }
  // the starting shape, as coaches name it (the attack goes to +x; the basket at x = L/2 - 5.25)
  function alignment(pts, C) {
    var bx = rimX(C, 1), rel = pts.filter(Boolean).map(function (p) { return { dx: bx - p[0], y: p[1], d: Math.hypot(bx - p[0], p[1]) }; });
    var inside = rel.filter(function (p) { return p.d < C.three - 3; }), out3 = rel.filter(function (p) { return p.d >= C.three - 3; });
    var elbows = rel.filter(function (p) { return p.dx > 15 && p.dx < 23 && Math.abs(p.y) > 4 && Math.abs(p.y) < 11; });
    var blocks = rel.filter(function (p) { return p.dx < 9 && Math.abs(p.y) < 9; });
    var corners = rel.filter(function (p) { return p.dx < 9 && Math.abs(p.y) > 17; });
    var high = rel.filter(function (p) { return p.dx > 15; });
    if (elbows.length >= 2 && elbows.some(function (p) { return p.y < 0; }) && elbows.some(function (p) { return p.y > 0; })) return corners.length >= 2 ? "Horns" : "Horns (flat)";
    if (inside.length === 0) return "5-Out";
    if (high.length >= 5) return "1-4 High";
    if (blocks.length >= 2 && elbows.length >= 2) return "Box";
    if (blocks.length >= 2 && Math.abs(blocks[0].y - blocks[1].y) < 6) return "Stack";
    if (inside.length === 1) return "4-Out 1-In";
    if (inside.length >= 2 && out3.length === 3) return "3-Out 2-In";
    if (rel.filter(function (p) { return Math.abs(p.y) < 5; }).length >= 3) return "1-3-1";
    return "Motion";
  }
  // the actions: on-ball screens (and what the screener did next), handoffs, off-ball screens, cuts, post-ups, isolations
  function findActions(on, def, s, e, fps, dir, holderAt, events, C) {
    var acts = [], bx = rimX(C, 1), step = Math.max(1, Math.round(fps / 5));
    function sp(pl, f) { var p = spotAt(pl, f, fps); return p ? [p[0] * dir, p[1] * dir] : null; }
    function speed(pl, f) { var a = sp(pl, f - fps / 2), b = sp(pl, f + fps / 2); return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 99; }
    var seen = {};
    for (var f = s; f <= e; f += step) {
      var h = holderAt(f), hp = h != null ? on.filter(function (pl) { return pl.id === h; })[0] : null, hpos = hp ? sp(hp, f) : null;
      on.forEach(function (pl) {
        if (pl === hp) return;
        var p = sp(pl, f); if (!p) return;
        // on-ball screen: a teammate planted (barely moving) right next to the man with the ball, who goes by him
        if (hpos && Math.hypot(p[0] - hpos[0], p[1] - hpos[1]) < 4.5 && speed(pl, f) < 2.2 && speed(hp, f) > 4) {
          var key = "pnr" + pl.id;
          if (seen[key] && f - seen[key] < fps * 3) return;
          seen[key] = f;
          // then: rolls to the rim, or pops out for a three
          var later = sp(pl, Math.min(e, f + Math.round(fps * 1.8))), dNow = Math.hypot(bx - p[0], p[1]), dLater = later ? Math.hypot(bx - later[0], later[1]) : dNow;
          var kind = dLater < dNow - 5 ? "Pick & Roll" : dLater > dNow + 3 && dLater > C.three - 2 ? "Pick & Pop" : "Ball Screen";
          var sideName = p[1] < -8 ? " (left)" : p[1] > 8 ? " (right)" : " (middle)";
          acts.push({ f: f, name: kind, where: sideName.trim(), screener: pl.id, handler: hp.id, x: round(p[0], 1), y: round(p[1], 1) });
          return;
        }
        // off-ball screen: two attackers without the ball meet, one planted; the other comes off it
        on.forEach(function (q) {
          if (q === pl || q === hp || q.id < pl.id) return;
          var qp = sp(q, f); if (!qp || Math.hypot(qp[0] - p[0], qp[1] - p[1]) > 4) return;
          var vp = speed(pl, f), vq = speed(q, f), scr = vp < vq ? pl : q, cut = scr === pl ? q : pl;
          if (Math.min(vp, vq) > 2.2 || Math.max(vp, vq) < 4) return;
          var key2 = "obs" + scr.id + "-" + cut.id;
          if (seen[key2] && f - seen[key2] < fps * 3) return;
          seen[key2] = f;
          var c0 = sp(cut, f), c1 = sp(cut, Math.min(e, f + fps));
          var type = "Off-Ball Screen";
          if (c0 && c1) {
            var toRim = Math.hypot(bx - c1[0], c1[1]) < Math.hypot(bx - c0[0], c0[1]) - 4;
            var away = c1[0] < c0[0] - 3;
            type = toRim ? "Back Screen" : away ? "Down Screen" : Math.abs(c1[1]) > Math.abs(c0[1]) + 3 ? "Flare Screen" : "Off-Ball Screen";
          }
          acts.push({ f: f, name: type, screener: scr.id, cutter: cut.id, x: round(p[0], 1), y: round(p[1], 1) });
        });
        // a cut: a quick run into the paint without the ball
        var a = sp(pl, f), b = sp(pl, f + fps);
        if (a && b && Math.hypot(bx - b[0], b[1]) < 8 && Math.hypot(bx - a[0], a[1]) > 14 && Math.hypot(a[0] - b[0], a[1] - b[1]) > 9) {
          var key3 = "cut" + pl.id;
          if (!(seen[key3] && f - seen[key3] < fps * 3)) { seen[key3] = f; acts.push({ f: f, name: "Cut", player: pl.id, x: round(b[0], 1), y: round(b[1], 1) }); }
        }
      });
    }
    // post-up: the ball held 2+ seconds on the block; isolation: held 4+ seconds with the others spaced out and no screen
    var runs = {}, prevH = null, startF = s;
    for (f = s; f <= e + 1; f++) {
      var hh = f <= e ? holderAt(f) : null;
      if (hh !== prevH) {
        if (prevH != null && (f - startF) / fps >= 2) runs[prevH + ":" + startF] = [prevH, startF, f - 1];
        prevH = hh; startF = f;
      }
    }
    Object.keys(runs).forEach(function (k) {
      var r = runs[k], pl = on.filter(function (q) { return q.id === r[0]; })[0], mid = (r[1] + r[2]) >> 1, p = pl ? sp(pl, mid) : null;
      if (!p) return;
      var dRim = Math.hypot(bx - p[0], p[1]), dur = (r[2] - r[1]) / fps;
      if (dRim < 12 && Math.abs(p[1]) > 3) acts.push({ f: r[1], name: "Post-Up", player: r[0], x: round(p[0], 1), y: round(p[1], 1) });
      else if (dur >= 4 && !acts.some(function (a) { return a.f >= r[1] && a.f <= r[2] && /Screen|Pick/.test(a.name); })) acts.push({ f: r[1], name: "Isolation", player: r[0], x: round(p[0], 1), y: round(p[1], 1) });
    });
    // handoffs from the events
    events.forEach(function (ev) { if (ev.type === "handoff" && ev.f >= s && ev.f <= e) acts.push({ f: ev.f, name: "Handoff", player: ev.player, to: ev.to, x: ev.x * dir, y: ev.y * dir }); });
    acts.sort(function (a, b) { return a.f - b.f; });
    void def;
    return acts;
  }
  // the defence: man-to-man (each defender stays with one attacker, wherever he goes) or zone (defenders hold areas)
  function defenseScheme(on, def, s, e, fps, dir, C) {
    var step = Math.max(1, Math.round(fps / 2)), pairs = {}, nT = 0, follow = 0, areaVar = 0;
    var d5 = def.filter(function (pl) { return spotAt(pl, s, fps); }).slice(0, 5);
    if (d5.length < 4) return { kind: "unknown" };
    d5.forEach(function (dp) {
      var near = [], xs = [], ys = [];
      for (var f = s; f <= e; f += step) {
        var p = spotAt(dp, f, fps); if (!p) continue;
        xs.push(p[0]); ys.push(p[1]);
        var best = null, bd = 1e9;
        on.forEach(function (op) { var q = spotAt(op, f, fps); if (q) { var d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < bd) { bd = d; best = op.id; } } });
        near.push(best);
      }
      if (!near.length) return;
      var cnt = {}; near.forEach(function (x) { cnt[x] = (cnt[x] || 0) + 1; });
      var top = Math.max.apply(null, Object.keys(cnt).map(function (k) { return cnt[k]; }));
      follow += top / near.length; nT++;
      // how much a defender moves around (a zone's defenders cover small areas)
      var mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, my = ys.reduce(function (a, b) { return a + b; }, 0) / ys.length;
      areaVar += Math.sqrt(xs.reduce(function (a, x, i) { return a + (x - mx) * (x - mx) + (ys[i] - my) * (ys[i] - my); }, 0) / xs.length);
      pairs[dp.id] = near;
    });
    follow /= nT || 1; areaVar /= nT || 1;
    var opMove = 0, nO = 0;
    on.forEach(function (op) { var a = spotAt(op, s, fps), b = spotAt(op, e, fps); if (a && b) { opMove += Math.hypot(a[0] - b[0], a[1] - b[1]); nO++; } });
    opMove /= nO || 1;
    var kind = follow > 0.72 || areaVar > 9 ? "Man-to-man" : "Zone";
    if (kind === "Zone") {
      // the zone's shape from where its defenders start: how many are up top (away from the basket)
      var bx = rimX(C, 1), up = d5.filter(function (pl) { var p = spotAt(pl, s, fps); return Math.abs(bx - p[0] * dir) > 15; }).length;
      kind = up >= 3 ? "3-2 Zone" : up === 2 ? "2-3 Zone" : up === 1 ? "1-3-1 Zone" : "Zone";
    }
    return { kind: kind, follow: round(follow, 2), spread: round(areaVar, 1), offMove: round(opMove, 1) };
  }

  // ------------------------------------------------------------------ exports (SportsLabKit-style tables)
  // the boxes, a row per person per frame (like SportsLabKit's BBoxDataFrame), and the court spots (its
  // CoordinatesDataFrame), as CSV text
  function bboxCSV(frames, res) {
    var lines = ["frame,time,id,player,team,x1,y1,x2,y2,score"];
    var root2 = function (id) { var s = 0; while (res.merges[id] && s++ < 50) id = res.merges[id]; return id; };
    var name = {}; res.players.forEach(function (p) { name[p.id] = p.name || ("#" + p.id); });
    frames.forEach(function (f, i) { (f.P || []).forEach(function (q) { var r = root2(q[0]); lines.push([i, f.t.toFixed(2), q[0], csvq(name[r] || ""), res.teamOf[q[0]] || "", q[1], q[2], q[3], q[4], q[5] / 100].join(",")); }); });
    return lines.join("\n");
  }
  function coordsCSV(frames, res, input) {
    var lines = ["frame,time,player,team,x_ft,y_ft,ball_holder"];
    var a = analyzeLite(input);
    a.forEach(function (row) { lines.push(row.join(",")); });
    void frames; void res;
    return lines.join("\n");
  }
  function analyzeLite(input) {          // court spots for every player in every frame (used by the CSV export)
    var frames = input.frames, Hs = frameHomographies(frames, input.calib || {}), out = [], res = input.result, nm = {};
    (res.players || []).forEach(function (p) { nm[p.id] = p.name || ("#" + p.id); });
    var root2 = function (id) { var s = 0; while (res.merges[id] && s++ < 50) id = res.merges[id]; return id; };
    frames.forEach(function (f, i) {
      if (!Hs[i]) return;
      (f.P || []).forEach(function (q) {
        var r = root2(q[0]); if (!nm[r]) return;
        var c = apply(Hs[i], [(q[1] + q[3]) / 2, q[4]]);
        out.push([i, f.t.toFixed(2), csvq(nm[r]), res.teamOf[q[0]] || "", c[0].toFixed(2), c[1].toFixed(2), res.hold && res.hold[i] === r ? 1 : 0]);
      });
    });
    return out;
  }
  function csvq(s) { s = String(s == null ? "" : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  root.BAFilmAnalytics = { alignment: alignment, spotAt: spotAt, COURTS: COURTS, court: court, landmarks: landmarks, homography: homography, apply: apply, inv3: inv3, reproj: reproj,
    frameHomographies: frameHomographies, analyze: analyze, ballPath: ballPath, rimX: rimX, isThree: isThree, bboxCSV: bboxCSV, coordsCSV: coordsCSV, kmeans: kmeans,
    colorHist: colorHist, alignment: alignment, pathDist: pathDist };
})(typeof self !== "undefined" ? self : this);
