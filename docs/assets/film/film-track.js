/* Bradley Analytics Film Room: multi-object tracking (runs in the film worker, film-worker.js).

   The same family of trackers SportsLabKit and Ultralytics ship (SORT -> ByteTrack -> BoT-SORT), written for basketball
   film in the browser, plus what sports film needs that they leave out:
     * ByteTrack's two-stage association: confident detections first, then the low-confidence ones (a player half hidden
       behind another) keep their tracks alive instead of starting new ones
     * BoT-SORT's camera-motion compensation (GMC): a panning broadcast camera moves every box; the camera's own motion,
       measured from the floor and the crowd (film-worker.js), is taken out before matching
     * appearance (jersey colours, as a small colour histogram of each player's torso) fused with box overlap, so two
       players crossing don't swap identities
     * re-identification across long gaps: a player who leaves the picture (or the court) and comes back gets his old
       identity back when his jersey and position agree, instead of a new one -- the thing broadcast film needs most
     * a Kalman filter per box edge, as ByteTrack's (constant velocity, noise scaled to the box's size)
   All boxes are [x1, y1, x2, y2] in the frame's pixels. */
(function (root) {
  "use strict";

  // ------------------------------------------------------------------ Kalman filter (centre x, centre y, aspect, height)
  // ByteTrack's filter, with its noise model (position noise 1/20 of the height, velocity 1/160), kept as four
  // independent position/velocity pairs: the same answers for its diagonal noise, a fraction of the arithmetic.
  var WP = 1 / 20, WV = 1 / 160;
  function xyah(b) { var w = b[2] - b[0], h = b[3] - b[1]; return [b[0] + w / 2, b[1] + h / 2, w / Math.max(1, h), h]; }
  function box(m) { var h = m[3], w = m[2] * h; return [m[0] - w / 2, m[1] - h / 2, m[0] + w / 2, m[1] + h / 2]; }
  function KF(meas) {
    var h = meas[3];
    this.x = [meas[0], meas[1], meas[2], meas[3]];
    this.v = [0, 0, 0, 0];
    var sp = [2 * WP * h, 2 * WP * h, 1e-2, 2 * WP * h], sv = [10 * WV * h, 10 * WV * h, 1e-5, 10 * WV * h];
    // covariance per dimension: [pp, pv, vv]
    this.P = [0, 1, 2, 3].map(function (i) { return [sp[i] * sp[i], 0, sv[i] * sv[i]]; });
  }
  KF.prototype.predict = function (steps) {
    // `steps` is elapsed tracker-frame time, not always one: the browser may
    // sample at a lower rate to keep inference responsive, or skip frames while
    // decoding. Advancing the state by one regardless of elapsed time causes
    // systematic lag and ID switches after gaps.
    steps = isFinite(steps) && steps > 0 ? Math.min(steps, 30) : 1;
    var h = this.x[3];
    var qp = [WP * h, WP * h, 1e-2, WP * h], qv = [WV * h, WV * h, 1e-5, WV * h];
    for (var i = 0; i < 4; i++) {
      this.x[i] += this.v[i] * steps;
      var P = this.P[i];
      // F P F^T + Q, F = [[1,steps],[0,1]]. Scale process noise
      // with elapsed time so uncertainty grows during dropped/slow frames.
      var pp = P[0] + 2 * steps * P[1] + steps * steps * P[2] + qp[i] * qp[i] * steps,
          pv = P[1] + steps * P[2], vv = P[2] + qv[i] * qv[i] * steps;
      this.P[i] = [pp, pv, vv];
    }
    if (this.x[3] < 2) this.x[3] = 2;
  };
  KF.prototype.update = function (meas) {
    var h = this.x[3], r = [WP * h, WP * h, 1e-1, WP * h];
    for (var i = 0; i < 4; i++) {
      var P = this.P[i], S = P[0] + r[i] * r[i], k0 = P[0] / S, k1 = P[1] / S, y = meas[i] - this.x[i];
      this.x[i] += k0 * y; this.v[i] += k1 * y;
      this.P[i] = [(1 - k0) * P[0], (1 - k0) * P[1], P[2] - k1 * P[1]];
    }
  };
  // the camera moved (an affine map of the picture, [a, b, c, d, e, f]: x' = a x + b y + c, y' = d x + e y + f): move the
  // track with it (BoT-SORT's GMC)
  KF.prototype.warp = function (A) {
    var x = this.x[0], y = this.x[1];
    this.x[0] = A[0] * x + A[1] * y + A[2];
    this.x[1] = A[3] * x + A[4] * y + A[5];
    var vx = this.v[0], vy = this.v[1];
    this.v[0] = A[0] * vx + A[1] * vy; this.v[1] = A[3] * vx + A[4] * vy;
    var s = Math.sqrt(Math.abs(A[0] * A[4] - A[1] * A[3])) || 1;
    this.x[3] *= s; this.v[3] *= s;
  };

  // ------------------------------------------------------------------ matching
  function iou(a, b) {
    var ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    var I = ix * iy, U = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - I;
    return U > 0 ? I / U : 0;
  }
  function cosd(a, b) {
    if (!a || !b) return 0.5;
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return Math.max(0, Math.min(1, 1 - s));
  }
  // Hungarian algorithm (minimum cost assignment) for an n x m cost matrix; returns [[row, col], ...] under `thresh`
  function hungarian(C, thresh) {
    var n = C.length, m = n ? C[0].length : 0;
    if (!n || !m) return [];
    var N = Math.max(n, m), INF = 1e9, big = thresh + 1;
    var a = [], i, j;
    for (i = 0; i < N; i++) { a.push(new Float64Array(N)); for (j = 0; j < N; j++) a[i][j] = i < n && j < m ? Math.min(C[i][j], big) : big; }
    var u = new Float64Array(N + 1), v = new Float64Array(N + 1), p = new Int32Array(N + 1), way = new Int32Array(N + 1);
    for (i = 1; i <= N; i++) {
      p[0] = i; var j0 = 0, minv = new Float64Array(N + 1).fill(INF), used = new Uint8Array(N + 1);
      do {
        used[j0] = 1; var i0 = p[j0], delta = INF, j1 = 0;
        for (j = 1; j <= N; j++) if (!used[j]) {
          var cur = a[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (j = 0; j <= N; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
        j0 = j1;
      } while (p[j0] !== 0);
      do { var jj = way[j0]; p[j0] = p[jj]; j0 = jj; } while (j0);
    }
    var out = [];
    for (j = 1; j <= N; j++) { var r = p[j] - 1, c = j - 1; if (r < n && c < m && C[r][c] <= thresh) out.push([r, c]); }
    return out;
  }

  // ------------------------------------------------------------------ the tracker
  var NEW = 0, TRACKED = 1, LOST = 2, REMOVED = 3;
  function Tracker(opt) {
    opt = opt || {};
    this.fps = opt.fps || 10;                          // frames a second given to the tracker
    this.high = opt.high || 0.35;                      // ByteTrack's track_thresh (lower than its 0.5: players far
    this.low = opt.low || 0.1;                         // from a broadcast camera are small and score lower)
    this.newThresh = opt.newThresh || 0.42;
    this.match = opt.match || 0.8;
    this.buffer = Math.round((opt.bufferSec || 2.5) * this.fps);       // a lost track is kept this many frames
    this.reidSec = opt.reidSec || 12;                                  // ...and can be re-identified for this long after
    this.appW = opt.appearanceWeight == null ? 0.35 : opt.appearanceWeight;
    this.tracks = []; this.archive = []; this.nextId = 1; this.frame = 0;
  }
  function Track(det, id, frame) {
    this.kf = new KF(xyah(det.box));
    this.id = id; this.state = NEW; this.start = frame; this.last = frame; this.hits = 1; this.score = det.score;
    this.emb = det.emb ? det.emb.slice() : null; this.nEmb = det.emb ? 1 : 0;
    this.context = det.context ? det.context.slice() : null; this.nContext = det.context ? 1 : 0;
    this.box = det.box.slice(); this.kps = det.kps || null;
  }
  Track.prototype.feed = function (det, frame) {
    this.kf.update(xyah(det.box)); this.last = frame; this.hits++; this.score = det.score; this.det = det;
    this.box = box(this.kf.x); this.kps = det.kps || null;
    // the jersey: a running average of the torso colours (seen clearly: confident, not overlapping anyone)
    if (det.emb && det.clean) {
      if (!this.emb) { this.emb = det.emb.slice(); this.nEmb = 1; }
      else {
        var a = Math.min(0.9, 1 - 1 / (this.nEmb + 1)), s = 0, i;
        for (i = 0; i < this.emb.length; i++) { this.emb[i] = a * this.emb[i] + (1 - a) * det.emb[i]; s += this.emb[i] * this.emb[i]; }
        s = Math.sqrt(s) || 1; for (i = 0; i < this.emb.length; i++) this.emb[i] /= s;
        this.nEmb++;
      }
    }
    if (det.context && det.clean) {
      if (!this.context) { this.context = det.context.slice(); this.nContext = 1; }
      else {
        var ca = Math.min(0.88, 1 - 1 / (this.nContext + 1)), cs = 0;
        for (var ci = 0; ci < this.context.length; ci++) { this.context[ci] = ca * this.context[ci] + (1 - ca) * det.context[ci]; cs += this.context[ci] * this.context[ci]; }
        cs = Math.sqrt(cs) || 1; for (ci = 0; ci < this.context.length; ci++) this.context[ci] /= cs;
        this.nContext++;
      }
    }
  };

  // how far apart (in body heights, feet to feet) a track's prediction and a detection may be and still be the same
  // player: what a player can cover in the time since the last frame (film tracked a few frames a second -- or
  // slowed down to keep up -- moves players well past their old boxes, where overlap alone loses them)
  function feetDist(a, b) {
    var dx = (a[0] + a[2]) / 2 - (b[0] + b[2]) / 2, dy = a[3] - b[3], h = Math.max(20, a[3] - a[1]);
    return Math.sqrt(dx * dx + dy * dy) / h;
  }
  function sameSize(a, b) { var r = (b[3] - b[1]) / Math.max(1, a[3] - a[1]); return r > 0.62 && r < 1.6; }
  Tracker.prototype.update = function (dets, motion, dt) {
    var self = this, f = ++this.frame;
    dt = dt > 0 ? Math.min(dt, 2) : 1 / this.fps;
    var gate = Math.min(2.6, Math.max(0.55, dt * 3.4));              // (a sprint: about 3 body heights a second)
    var confirmAt = dt > 0.15 ? 2 : 3;
    // every detection is marked "clean" when it's confident and overlaps nobody (its colours are the player's own)
    dets.forEach(function (d, i) {
      var maxo = 0;
      dets.forEach(function (e, j) { if (i !== j) maxo = Math.max(maxo, iou(d.box, e.box)); });
      d.clean = d.score > 0.45 && maxo < 0.1;
    });
    var high = dets.filter(function (d) { return d.score >= self.high; }), low = dets.filter(function (d) { return d.score < self.high && d.score >= self.low; });
    var live = this.tracks.filter(function (t) { return t.state !== REMOVED; });
    var elapsedFrames = dt > 0 ? Math.max(1, dt * this.fps) : 1;
    live.forEach(function (t) { if (motion) t.kf.warp(motion); t.kf.predict(elapsedFrames); t.box = box(t.kf.x); });
    var confirmed = live.filter(function (t) { return t.state === TRACKED || t.state === LOST; }), unconf = live.filter(function (t) { return t.state === NEW; });

    // 1) confirmed and lost tracks <-> confident detections: overlap and jersey together
    var cost = confirmed.map(function (t) {
      var g = t.state === LOST ? gate * (1 + Math.min(3, f - t.last - 1) * 0.5) : gate;
      return high.map(function (d) {
        var ov = iou(t.box, d.box), dist = feetDist(t.box, d.box);
        if (ov <= 0.02 && (dist > g || !sameSize(t.box, d.box))) return 9;
        // overlap, or (no overlap) near enough for the time that's passed: the nearer, the cheaper
        var c = Math.min(1 - ov, 0.32 + 0.48 * dist / g);
        var ap = cosd(t.emb, d.emb);
        if (ap > 0.55 && t.nEmb > 3 && d.clean) return 9;              // clearly a different jersey
        var ctx = t.context && d.context && t.nContext > 2 ? cosd(t.context, d.context) : 0.35;
        return (1 - self.appW) * c + self.appW * ap * (ov > 0.02 ? 1 : 0.6) + (t.context && d.context ? 0.10 * ctx : 0);
      });
    });
    var m1 = hungarian(cost, this.match), usedT = {}, usedD = {};
    m1.forEach(function (rc) { var t = confirmed[rc[0]]; t.feed(high[rc[1]], f); t.state = TRACKED; usedT[t.id] = 1; usedD[rc[1]] = 1; });
    var restHigh = high.filter(function (d, i) { return !usedD[i]; });

    // 2) the tracks still unmatched <-> the low-confidence detections (ByteTrack's second pass: overlap only)
    var rest = confirmed.filter(function (t) { return !usedT[t.id] && t.state === TRACKED; });
    var cost2 = rest.map(function (t) { return low.map(function (d) { return 1 - iou(t.box, d.box); }); });
    hungarian(cost2, 0.5).forEach(function (rc) { var t = rest[rc[0]]; t.feed(low[rc[1]], f); t.state = TRACKED; usedT[t.id] = 1; });

    // 3) tracks only just started <-> the confident detections left
    var cost3 = unconf.map(function (t) { return restHigh.map(function (d) {
      var dist = feetDist(t.box, d.box);
      if (dist > gate || !sameSize(t.box, d.box)) return 9;
      var ap = t.emb && d.emb && t.nEmb ? cosd(t.emb, d.emb) : 0.3;
      return Math.min(1 - iou(t.box, d.box), 0.3 + 0.45 * dist / gate) * 0.8 + 0.2 * ap;
    }); });
    var usedR = {};
    hungarian(cost3, 0.72).forEach(function (rc) { var t = unconf[rc[0]]; t.feed(restHigh[rc[1]], f); usedT[t.id] = 1; usedR[rc[1]] = 1; if (t.hits >= confirmAt) t.state = TRACKED; });
    unconf.forEach(function (t) { if (!usedT[t.id] && f - t.last > 1) t.state = REMOVED; });   // a start not seen again: noise

    // lost and removed
    confirmed.forEach(function (t) {
      if (usedT[t.id]) return;
      if (t.state === TRACKED) t.state = LOST;
      if (f - t.last > self.buffer) { t.state = REMOVED; self.archive.push(t); }
    });

    // 4) new tracks -- or, when one matches a player seen before (same jersey, plausibly where he could be by now),
    // his old identity back
    restHigh.forEach(function (d, i) {
      if (usedR[i] || d.score < self.newThresh) return;
      var t = self.reid(d, f) || new Track(d, self.nextId++, f);
      if (t.state === REMOVED) { t.kf = new KF(xyah(d.box)); t.feed(d, f); t.state = TRACKED; t.hits = Math.max(t.hits, 3); t.reborn = (t.reborn || 0) + 1; self.archive = self.archive.filter(function (a) { return a !== t; }); }
      if (self.tracks.indexOf(t) < 0) self.tracks.push(t);
    });
    this.archive = this.archive.filter(function (a) { return f - a.last <= self.reidSec * self.fps; });
    this.tracks = this.tracks.filter(function (t) { return t.state !== REMOVED; });
    return this.tracks.filter(function (t) { return t.state === TRACKED && t.last === f; });
  };
  // an archived player whose jersey matches a new detection's, close enough to where he was given how long ago
  Tracker.prototype.reid = function (d, f) {
    if (!d.emb || !d.clean) return null;
    var best = null, bc = 0.22;
    this.archive.forEach(function (t) {
      if (!t.emb || t.nEmb < 4) return;
      var gap = (f - t.last), h = Math.max(20, t.box[3] - t.box[1]);
      if (!sameSize(t.box, d.box)) return;                       // height/scale is a useful identity cue
      var cx = (t.box[0] + t.box[2]) / 2 - (d.box[0] + d.box[2]) / 2, cy = (t.box[3]) - (d.box[3]);
      var dist = Math.sqrt(cx * cx + cy * cy) / h, reach = 1.5 + gap * 0.25;     // (in body heights)
      if (dist > reach) return;
      var heightRatio = Math.abs(Math.log((d.box[3] - d.box[1]) / Math.max(1, h)));
      var c = cosd(t.emb, d.emb) + 0.02 * dist + 0.06 * heightRatio;
      if (c < bc) { bc = c; best = t; }
    });
    return best;
  };
  Tracker.prototype.all = function () { return this.tracks.concat(this.archive); };

  // ------------------------------------------------------------------ the ball: time-aware, gated single-object tracker
  // Unlike players, the ball can travel several body lengths between sampled frames. Velocity is
  // stored in pixels/second; prediction and the search gate use real elapsed time, not one step.
  // A low-confidence detection cannot teleport the track across the court.
  function BallTracker(fps) {
    this.fps = fps || 10; this.p = null; this.v = [0, 0]; this.miss = 99;
    this.size = 12; this.lastScore = 0; this.lastT = null; this.accel = [0, 0];
  }
  BallTracker.prototype.update = function (balls, motion, dt) {
    dt = isFinite(dt) && dt > 0 ? Math.min(dt, 1.5) : 1 / this.fps;
    if (this.p && motion) {
      var x = this.p[0], y = this.p[1];
      this.p = [motion[0] * x + motion[1] * y + motion[2], motion[3] * x + motion[4] * y + motion[5]];
      var vx = this.v[0], vy = this.v[1];
      this.v = [motion[0] * vx + motion[1] * vy, motion[3] * vx + motion[4] * vy];
    }
    var pred = this.p ? [this.p[0] + this.v[0] * dt + 0.5 * this.accel[0] * dt * dt,
                         this.p[1] + this.v[1] * dt + 0.5 * this.accel[1] * dt * dt] : null;
    var speed = Math.hypot(this.v[0], this.v[1]);
    var gate = Math.max(this.size * 2.5, (speed + 900) * dt + this.size * (2 + Math.min(this.miss, 5)));
    var best = null, bestCost = Infinity;
    balls.forEach(function (b) {
      var cx = (b.box[0] + b.box[2]) / 2, cy = (b.box[1] + b.box[3]) / 2;
      var d = pred ? Math.hypot(cx - pred[0], cy - pred[1]) : 0;
      // Confidence helps rank plausible candidates, but never overrides the physical gate.
      if (pred && d > gate) return;
      var cost = pred ? d / gate - 0.12 * b.score : -b.score;
      if (cost < bestCost) { bestCost = cost; best = b; }
    });
    if (best) {
      var c = [(best.box[0] + best.box[2]) / 2, (best.box[1] + best.box[3]) / 2];
      if (this.p && this.miss < 5) {
        var measured = [(c[0] - this.p[0]) / (dt * (this.miss + 1)), (c[1] - this.p[1]) / (dt * (this.miss + 1))];
        var nv = [0.65 * measured[0] + 0.35 * this.v[0], 0.65 * measured[1] + 0.35 * this.v[1]];
        this.accel = [0.35 * (nv[0] - this.v[0]) / dt, 0.35 * (nv[1] - this.v[1]) / dt];
        this.v = nv;
      } else { this.v = [0, 0]; this.accel = [0, 0]; }
      this.p = c; this.miss = 0; this.lastScore = best.score;
      this.size = Math.max(4, ((best.box[2] - best.box[0]) + (best.box[3] - best.box[1])) / 2);
      return { x: c[0], y: c[1], r: this.size / 2, score: best.score, seen: true };
    }
    this.miss++;
    if (pred && this.miss <= 2) {
      this.p = pred; this.v[0] += this.accel[0] * dt; this.v[1] += this.accel[1] * dt;
      return { x: pred[0], y: pred[1], r: this.size / 2, score: 0, seen: false };
    }
    if (this.miss > 8) { this.p = null; this.v = [0, 0]; this.accel = [0, 0]; }
    return null;
  };

  root.BAFilmTrack = { Tracker: Tracker, BallTracker: BallTracker, iou: iou, hungarian: hungarian, cosd: cosd, KF: KF, box: box, xyah: xyah };
})(typeof self !== "undefined" ? self : this);
