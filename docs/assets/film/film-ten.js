/* Bradley Analytics Film Room: following the ten players on the floor (runs in the film worker, film-worker.js).

   A general tracker works in the picture: boxes that overlap from one frame to the next. On a basketball floor that
   breaks every few seconds -- players cross, screen each other, the camera swings -- and it has no idea who's playing.
   Here the court is known (film-find.js, or the coach's calibration), so everyone is followed on the floor, in feet:

     - only people standing on the court, and about as tall as a person is at that spot, are looked at: the crowd, the
       bench and the scorer's table never get in
     - nobody runs faster than about 25 feet a second. A box is only ever given to a player who could have got there
     - three kinds of people, by their clothes: two teams and the referees. The referees are followed too -- as
       referees -- so their boxes are never handed to a player beside them. The groups are found from basketball's own
       rule: never more than five of a team, never more than three referees
     - a player hidden behind another isn't gone: he keeps his place, moving on as he was, until he's seen again.
       Five a team, so a new box on a full team is one of the five coming back, not a sixth man
     - all of it is decided together each frame (the cheapest way to match everyone at once), not one box at a time
     - each player's number is settled for the whole team at once too: every read counts, and no two teammates share one

   The boxes are the picture's pixels; places are court feet, centre (0, 0), x along the length, y toward the camera. */
(function (root) {
  "use strict";
  var MISS = 7.5;

  function dl(a, b, wl) { return Math.sqrt(wl * (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])); }

  // ------------------------------------------------------------------ the clothes: two teams and the referees
  function Clothes() { this.mem = []; this.c = null; this.at = -99; this.n = 0; }
  // long dark trousers (a referee, a coach): the lower leg is the same dark cloth as the seat. A player's is skin and socks. 0..1
  function trousers(d) {
    if (!d.legs || !d.pants) return 0.4; var a = d.pants.lab, b = d.legs.lab; if (a[0] > 46) return 0;
    var e = dl(a, b, 1); return Math.max(0, Math.min(1, 1.35 - e / 15)) * Math.max(0, Math.min(1, (44 - b[0]) / 12));
  }
  // one person's clothes: the shirt and the shorts (Lab) and the trousers, as a vector the groups are made from
  function vec(d) { var t = d.torso.lab, p = (d.pants || d.torso).lab; return [t[0] * 0.62, t[1] * 1.25, t[2] * 1.05, p[0] * 0.42, p[1] * 0.75, p[2] * 0.6, 13 * trousers(d)]; }
  function vd(a, b) { var s = 0; for (var i = 0; i < 7; i++) { var e = a[i] - b[i]; s += e * e; } return Math.sqrt(s); }
  Clothes.prototype.add = function (frame, list) { var m = this.mem; list.forEach(function (d) { m.push([frame, vec(d)]); }); if (m.length > 700) m.splice(0, m.length - 700); };
  Clothes.prototype.frames = function () { var s = {}; this.mem.forEach(function (x) { s[x[0]] = 1; }); return Object.keys(s).length; };
  Clothes.prototype.learn = function () {
    var M = this.mem, n = M.length, best = null, seed = 7, self = this;
    if (n < 30) return false;
    var rnd = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    [3, 2, 4].forEach(function (k) {
      for (var tr = 0; tr < 7; tr++) {
        var C = [M[Math.floor(rnd() * n)][1].slice()], lab = new Array(n), i, j, it;
        // (when the groups are known already, start there: they only drift)
        if (tr === 0 && self.c && self.c.length === k) C = self.c.map(function (g) { return g.v.slice(); });
        while (C.length < k) { var far = -1, fd = -1; for (var q = 0; q < 24; q++) { i = Math.floor(rnd() * n); var dm = 1e9; for (j = 0; j < C.length; j++) dm = Math.min(dm, vd(M[i][1], C[j])); if (dm * (0.5 + rnd()) > fd) { fd = dm; far = i; } } C.push(M[far][1].slice()); }
        for (it = 0; it < 9; it++) {
          var S = C.map(function () { return [0, 0, 0, 0, 0, 0, 0, 0]; });
          for (i = 0; i < n; i++) { var bj = 0, bd = 1e9; for (j = 0; j < k; j++) { var dd = vd(M[i][1], C[j]); if (dd < bd) { bd = dd; bj = j; } } lab[i] = bj; if (bd < 42) { for (q = 0; q < 7; q++) S[bj][q] += M[i][1][q]; S[bj][7]++; } }
          C = C.map(function (c, z) { return S[z][7] ? S[z].slice(0, 7).map(function (v) { return v / S[z][7]; }) : c; });
        }
        // how many of each group are on the floor at once
        var by = {}, fr = 0; for (i = 0; i < n; i++) { var f = by[M[i][0]]; if (!f) { f = by[M[i][0]] = new Array(k).fill(0); fr++; } f[lab[i]]++; }
        var mean = new Array(k).fill(0); for (var ff in by) for (j = 0; j < k; j++) mean[j] += by[ff][j] / fr;
        var ord = mean.map(function (v, z) { return z; }).sort(function (a, b) { return mean[b] - mean[a]; }), over = 0;
        for (ff in by) { over += Math.max(0, by[ff][ord[0]] - 5) + Math.max(0, by[ff][ord[1]] - 5); for (j = 2; j < k; j++) over += 0.7 * Math.max(0, by[ff][ord[j]] - 3); }
        var err = 0; for (i = 0; i < n; i++) err += Math.min(45, vd(M[i][1], C[lab[i]]));
        var gap = vd(C[ord[0]], C[ord[1]]), uneven = Math.max(0, mean[ord[0]] - mean[ord[1]] - 1.6);
        // (referees wear black trousers, everywhere: a group in light shorts isn't them)
        var lite = 0; for (j = 2; j < k; j++) if (mean[ord[j]] > 0.4) lite += Math.max(0, C[ord[j]][3] / 0.42 - 34) * 0.5 + Math.max(0, 5 - C[ord[j]][6]) * 0.7;
        // (and the two teams don't)
        for (j = 0; j < 2; j++) lite += Math.max(0, C[ord[j]][6] - 7.5) * 1.2;
        var cost = lite + err / n + 9 * over / fr + 5 * uneven + (gap < 26 ? (26 - gap) * 1.2 : 0) + (k - 2) * 2.2;
        if (!best || cost < best.cost) best = { cost: cost, C: C, ord: ord, lab: lab.slice(), mean: mean };
      }
    });
    var groups = best.ord.map(function (g, z) {
      var ds = []; for (var i = 0; i < n; i++) if (best.lab[i] === g) ds.push(vd(M[i][1], best.C[g])); ds.sort(function (a, b) { return a - b; });
      return { v: best.C[g], sp: Math.max(6.5, Math.min(14, (ds[ds.length >> 1] || 8) * 0.95)), team: z === 0 ? "A" : z === 1 ? "B" : "ref", n: best.mean[g] };
    });
    // (A stays A: whichever way round is nearer what they were)
    if (this.c) { var a0 = this.c[0].v, b0 = this.c[1].v; if (vd(groups[0].v, a0) + vd(groups[1].v, b0) > vd(groups[0].v, b0) + vd(groups[1].v, a0)) { groups[0].team = "B"; groups[1].team = "A"; groups.splice(0, 2, groups[1], groups[0]); } }
    this.c = groups; return true;
  };
  // how likely each kind is, for one person's clothes: { A, B, ref, x } (log, 0 the best fit)
  Clothes.prototype.read = function (d) {
    if (!this.c || !d.torso) return null;
    var v = vec(d), o = { A: -12, B: -12, ref: -12 };
    this.c.forEach(function (g) { var z = vd(v, g.v) / g.sp; o[g.team] = Math.max(o[g.team], -Math.min(12, 0.5 * z * z)); });
    if (d.pants && d.pants.lab[0] > 44) o.ref -= Math.min(6, (d.pants.lab[0] - 44) * 0.25);
    if (d.legs && d.pants) { var tr = trousers(d); if (tr < 0.25) o.ref -= 5 * (0.25 - tr) * 4 * 0.6; else if (tr > 0.7) { o.A -= 1.6; o.B -= 1.6; } }
    o.x = -5.5; return o;
  };

  // ------------------------------------------------------------------ one person on the floor
  function Man(id, d, t, frame) {
    this.id = id; this.p = [d.f[0], d.f[1]]; this.v = [0, 0]; this.P = [[1.5, 0, 90], [2.5, 0, 90]];
    this.t = t; this.seenT = t; this.first = t; this.last = frame; this.start = frame; this.hits = 1; this.run = 1; this.miss = 0;
    this.lp = { A: 0, B: 0, ref: 0, x: -1 }; this.team = null; this.look = null; this.nLook = 0; this.num = {}; this.box = d.box.slice(); this.det = d; this.score = d.score;
    this.state = 1; this.emb = d.emb || null; this.nEmb = d.emb ? 1 : 0; this.kf = { v: [0, 0, 0, 0] }; this.size = [d.box[2] - d.box[0], d.box[3] - d.box[1]];
  }
  Man.prototype.predict = function (dt) {
    // (unseen: he slows, on average, and could be further and further from the guess)
    var damp = this.miss ? Math.exp(-dt / 0.7) : 1;
    for (var k = 0; k < 2; k++) {
      this.p[k] += this.v[k] * dt; this.v[k] *= damp;
      var P = this.P[k], q = this.miss ? 150 : 110; this.P[k] = [P[0] + 2 * dt * P[1] + dt * dt * P[2] + q * Math.pow(dt, 3) / 3, P[1] + dt * P[2] + q * dt * dt / 2, Math.min(260, P[2] + q * dt)];
    }
  };
  Man.prototype.see = function (d, t, frame, clothes) {
    if (t - this.seenT > 0.6) this.seg = {};           // (back from being hidden: the numbers read since then, kept on their own as well)
    for (var k = 0; k < 2; k++) {
      var P = this.P[k], R = d.r[k] * d.r[k], S = P[0] + R, a = P[0] / S, b = P[1] / S, y = d.f[k] - this.p[k];
      this.p[k] += a * y; this.v[k] += b * y; this.P[k] = [(1 - a) * P[0], (1 - a) * P[1], P[2] - b * P[1]];
      this.v[k] = Math.max(-26, Math.min(26, this.v[k]));
    }
    if (d.out > 0.5) this.outT = (this.outT || 0) + (t - this.seenT); else { this.outT = Math.max(0, (this.outT || 0) - (t - this.seenT) * 2); this.inN = (this.inN || 0) + 1; }
    this.t = t; this.seenT = t; this.last = frame; this.hits++; this.run++; this.miss = 0; this.det = d; this.box = d.box.slice(); this.score = d.score;
    var s = d.clean ? 0.3 : 0.12; if (!d.short) { this.size[0] += s * (d.box[2] - d.box[0] - this.size[0]); this.size[1] += s * (d.box[3] - d.box[1] - this.size[1]); }
    this.learn(d, clothes);
  };
  Man.prototype.learn = function (d, clothes) {
    // planted on the line itself -- the far sideline's front row, the bench, a cameraman under the basket (ln: 0 .. 1)
    var onl = clothes.loose ? 0 : d.f[1] < -24.1 || Math.abs(d.f[0]) > 46.4 ? (Math.hypot(this.v[0], this.v[1]) < 5 ? 1 : 0.4) : 0; this.ln = (this.ln == null ? onl : this.ln) + (onl - (this.ln || 0)) * Math.max(0.05, 1 / this.hits);
    // an official? long dark trousers under a plain grey, black or striped shirt, along the edges of the floor (rs: -1.3 .. 1.3)
    if (d.clean && d.dk != null && d.torso) {
      var t = d.torso.lab, col = Math.hypot(t[1], t[2]), e = !clothes.loose && Math.min(47 - Math.abs(d.f[0]), 25 - Math.abs(d.f[1])) < 4 ? 0.3 : -0.25, q = (col > 17 ? -1 : Math.max(-1, Math.min(1, (d.dk - 0.62) / 0.25))) + e;
      this.nr = (this.nr || 0) + 1; this.rs = (this.rs || 0) + (q - (this.rs || 0)) / Math.min(22, this.nr);
    }
    var o = clothes.read(d), w = d.clean ? 1 : 0.1, self = this;
    if (o) ["A", "B", "ref", "x"].forEach(function (k) { self.lp[k] = 0.9 * self.lp[k] + w * Math.max(-6, o[k]); });
    if (d.clean && d.torso) {
      var a = this.nLook < 12 ? 1 / (this.nLook + 1) : 0.06; this.nLook++;
      if (!this.look) this.look = {};
      ["torso", "head", "legs", "pants"].forEach(function (k) { if (!d[k]) return; var q = self.look[k]; if (!q) self.look[k] = { lab: d[k].lab.slice(), sd: d[k].sd }; else for (var i = 0; i < 3; i++) q.lab[i] += a * (d[k].lab[i] - q.lab[i]); });
      if (d.tall) this.look.h = this.look.h == null ? d.tall : this.look.h + a * (d.tall - this.look.h);
      if (d.emb) { if (!this.emb) this.emb = d.emb.slice(); else for (var i = 0; i < d.emb.length; i++) this.emb[i] += a * (d.emb[i] - this.emb[i]); this.nEmb++; }
    }
  };
  Man.prototype.kind = function () {
    var l = this.lp, b = "A"; if (l.B > l[b]) b = "B"; if (l.ref > l[b]) b = "ref"; if (l.x > l[b]) b = "x";
    if (this.team && this.team !== b && l[b] - l[this.team] < (this.numIs && this.num[this.numIs] > 2 ? 16 : 6)) return this.team;       // (he doesn't change shirts)
    return b;
  };
  // how unlike him this one looks, beyond the jersey: hair and skin, legs and shoes, height (0 the same .. 3 a different man)
  Man.prototype.unlike = function (d) {
    var m = this.look; if (!m || this.nLook < 3 || !d.clean) return 0.8;
    var s = 0, w = 0;
    if (m.head && d.head) { s += dl(m.head.lab, d.head.lab, 0.6) / 13; w++; }
    if (m.legs && d.legs) { s += 0.8 * dl(m.legs.lab, d.legs.lab, 0.6) / 14; w += 0.8; }
    if (m.torso && d.torso) { s += 0.6 * dl(m.torso.lab, d.torso.lab, 0.5) / 12; w += 0.6; }
    if (m.h && d.tall) { s += 0.7 * Math.abs(m.h - d.tall) / 0.55; w += 0.7; }
    return w ? Math.min(3, 1.4 * s / w) : 0.8;
  };

  // ------------------------------------------------------------------ the ten
  function Ten(o) { o = o || {}; this.fps = o.fps || 10; this.men = []; this.gone = []; this.next = 1; this.frame = 0; this.t = 0; this.clothes = new Clothes(); this.tracks = this.men; this.C = o.court || { L: 94, W: 50 }; this.allow = null; this.five = { A: {}, B: {} }; }
  // a different shot: the clothes stay known, everyone on the floor is found again
  Ten.prototype.cut = function () { this.cuts = (this.cuts || 0) + 1; var g = this.gone; this.men.forEach(function (m) { if (m.hits >= 8) g.push(m); }); if (g.length > 2000) g.splice(0, g.length - 2000); this.men = this.tracks = []; };
  // no real court under them (a floor worked out from their sizes): its edges aren't known, so nobody's put off it
  Ten.prototype.loosen = function (on) { if (!!this.clothes.loose === !!on) return; this.clothes.loose = !!on; if (on) { this.C0 = this.C; this.C = { L: 170, W: 110 }; } else this.C = this.C0 || this.C; };
  Ten.prototype.all = function () { return this.men.concat(this.gone); };

  // each box on the floor: his feet in court feet, how sure of that, how tall he is there. Off the court, or no person's size: out
  Ten.prototype.place = function (dets, H, W, Ht) {
    var ap = function (x, y) { return root.BAFilmFind.toFloor(H, x, y); }, C = this.C, out = [], TALL = 6.05;
    var pxft = function (x, y) { var a = ap(x - 6, y), b = ap(x + 6, y); return 12 / Math.max(1e-3, Math.hypot(a[0] - b[0], a[1] - b[1])); };
    dets.forEach(function (d) {
      var b = d.box, x = (b[0] + b[2]) / 2, y = b[3], h = b[3] - b[1], f = ap(x, y), s = pxft(x, y), tall = h / s;
      if (!isFinite(f[0]) || !isFinite(f[1])) return;
      d.short = false;
      // his feet aren't in the picture, or are behind someone: a box that's too short. His head says where he stands.
      // (a man bending over is short as well, so only when something is there to hide them)
      var hid = y > Ht - 4 || dets.some(function (e) { if (e === d) return false; var c = e.box; return c[3] > b[3] + 2 && c[1] < b[3] && Math.min(b[2], c[2]) - Math.max(b[0], c[0]) > 0.45 * (b[2] - b[0]); }) || (d.under === true);
      if (tall < 4.9 && hid) {
        var lo = y, yy = y; for (var i = 0; i < 6; i++) yy = b[1] + TALL * pxft(x, Math.min(yy, Ht * 1.35)); if (yy > lo) { y = yy; f = ap(x, y); s = pxft(x, y); tall = TALL; d.short = true; }
      }
      // (off the court, where his box really ends: the front row's boxes end right behind the far sideline)
      var g0 = d.short ? ap((b[0] + b[2]) / 2, b[3]) : f;
      if (Math.abs(f[0]) > C.L / 2 + 2.5 || f[1] > C.W / 2 + 2.8 || g0[1] < -C.W / 2 - 1.4) return;
      if (tall < 3.1 || tall > 10.5 || (b[2] - b[0]) / s > 9.5) return;
      var up = ap(x, y - 3), ft = Math.hypot(up[0] - f[0], up[1] - f[1]) / 3;          // feet per pixel up the picture
      d.f = f; d.r = [0.45 + 2.2 / s, 0.6 + 2.6 * ft]; if (d.short) { d.r[0] += 0.6; d.r[1] += 2.6; } d.tall = d.short ? null : tall; d.pxft = s;
      // (how far off the floor, past what the measuring can be out by: more along the near sideline, where shooters stand on the line)
      d.out = Math.max(0, Math.abs(f[0]) - C.L / 2 - 0.4, f[1] - C.W / 2 - 2.6, -f[1] - C.W / 2 - 0.6);
      out.push(d);
    });
    // clean: nobody in front of or behind him (his colours are his own)
    out.forEach(function (d) { var m = 0; out.forEach(function (e) { if (e !== d) m = Math.max(m, over(d.box, e.box)); }); d.clean = d.score > 0.45 && m < 0.12 && !d.short; });
    // two boxes on one man: the surer one
    out.sort(function (a, b) { return b.score - a.score; });
    var keep = []; out.forEach(function (d) { if (!keep.some(function (e) { return over(d.box, e.box) > 0.82 && Math.hypot(d.f[0] - e.f[0], d.f[1] - e.f[1]) < 2.2; })) keep.push(d); });
    return keep;
  };
  function over(a, b) { var ix = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), iy = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return ix > 0 && iy > 0 ? ix * iy / Math.max(1, (a[2] - a[0]) * (a[3] - a[1])) : 0; }

  // one frame. dets: people with their looks; H: picture -> court feet. Returns the men seen in it.
  Ten.prototype.update = function (dets, H, dt, W, Ht) {
    var self = this, f = ++this.frame; dt = dt > 0 ? Math.min(dt, 1.5) : 1 / this.fps; this.t += dt;
    var D = this.place(dets, H, W, Ht), cl = this.clothes, t = this.t;
    cl.add(f, D.filter(function (d) { return d.clean && d.out < 0.3 && d.torso; }));
    if ((!cl.c && f >= 3 && cl.mem.length >= 30 && f % 2) || (cl.c && f - cl.at >= this.fps * (cl.n < 8 ? 0.4 : 3))) { if (cl.learn()) { cl.at = f; cl.n++; } }
    this.men.forEach(function (m) { m.predict(dt); });

    var kindOf = {}; this.men.forEach(function (m) { kindOf[m.id] = cl.c ? m.kind() : null; });
    var rd = D.map(function (d) { return cl.read(d); });
    var cost = this.men.map(function (m) {
      var gap = Math.max(dt, t - m.seenT), reach = gap > 0.5 ? 6 + 11 * Math.min(gap, 2) : 3.2 + 25 * gap * (gap > 0.35 ? 0.8 : 1), k = kindOf[m.id];
      return D.map(function (d, j) {
        var ex = d.f[0] - m.p[0], ey = d.f[1] - m.p[1], dist = Math.hypot(ex, ey);
        if (dist > reach + (d.short ? 3 : 0)) return 99;
        if (m.hits < 3 && d.score < 0.3) return 99;
        var sx = m.P[0][0] + d.r[0] * d.r[0], sy = m.P[1][0] + d.r[1] * d.r[1];
        var c = 0.5 * (ex * ex / sx + ey * ey / sy) + 0.35 * Math.log(sx * sy + 1);
        if (rd[j] && k && k !== "x") { var o = rd[j], top = Math.max(o.A, o.B, o.ref); c += (d.clean ? 1 : 0.25) * Math.min(7, top - o[k]); }
        // (the box he had, moved to where he should be: the same size)
        var hr = Math.log(Math.max(8, d.box[3] - d.box[1]) / Math.max(8, m.size[1])); if (!d.short) c += Math.min(1.5, 6 * hr * hr);
        c += 0.9 * m.unlike(d) * Math.min(1, 0.45 + gap) + Math.max(0, 0.45 - d.score) * 4;
        if (m.hits < 3) c += 1.2;
        // (back after a while out of sight: only on a good look at him, the nearer the likelier)
        if (gap > 0.6) c += 1.6 * dist / reach + (d.clean ? 0 : 1);
        // (off the floor: a referee under the basket, a man on the bench. Only someone already on his way out goes there)
        if (d.out > 0) c += Math.min(3, 0.8 + 1.5 * d.out) * (Math.abs(m.p[0]) > self.C.L / 2 - 1 || Math.abs(m.p[1]) > self.C.W / 2 - 1 ? 0.3 : 1);
        return c;
      });
    });
    var pairs = this.men.length && D.length ? root.BAFilmTrack.hungarian(cost, MISS) : [], usedD = {}, usedM = {};
    pairs.forEach(function (rc) { var m = self.men[rc[0]]; m.see(D[rc[1]], t, f, cl); usedM[m.id] = 1; usedD[rc[1]] = 1; });
    this.men.forEach(function (m) { if (!usedM[m.id]) { m.miss++; m.run = 0; } });
    this.sort(cl);

    // the boxes nobody claimed
    D.forEach(function (d, j) {
      if (usedD[j] || d.score < 0.3 || d.short || d.out > 0) return;
      // (a second box on someone already followed: a leg, a shadow, two men seen as one)
      if (self.men.some(function (m) { return usedM[m.id] && over(d.box, m.box) > 0.6 && Math.hypot(d.f[0] - m.p[0], d.f[1] - m.p[1]) < 3; })) return;
      var o = rd[j], k = null; if (o) { k = o.A >= o.B ? "A" : "B"; if (o.ref > o[k]) k = "ref"; if (o.x > o[k]) k = "x"; }
      if (k === "x") return;
      // one of his team's five, unseen for a while, who could be here by now: him
      if (k && self.count(k, t) >= (k === "ref" ? 3 : 5)) {
        var best = null, bc = 1e9;
        self.men.forEach(function (m) {
          if (usedM[m.id] || m.team !== k || m.hits < 3) return;
          var gap = t - m.seenT, dist = Math.hypot(d.f[0] - m.p[0], d.f[1] - m.p[1]); if (dist > 5 + 17 * gap) return;
          var c = dist / (6 + 10 * Math.min(gap, 2)) + m.unlike(d) + 0.12 * gap; if (c < bc) { bc = c; best = m; }
        });
        if (!best || !(d.score > 0.4)) return;
        best.p = d.f.slice(); best.v = [0, 0]; best.P = [[2, 0, 90], [3, 0, 90]]; best.see(d, t, f, cl); usedM[best.id] = 1; return;
      }
      if (d.score < 0.4) return;
      var m2 = new Man(self.next++, d, t, f); m2.learn(d, cl); self.men.push(m2);
    });
    // forgotten: a start that came to nothing; a man gone from the picture a long time
    this.men = this.tracks = this.men.filter(function (m) {
      var g = t - m.seenT; if (m.outT > 2.6 || (m.hits > 6 && (m.inN || 0) < 0.45 * m.hits)) return false;       // (standing off the court: not one of the ten)
      var keep = m.hits < 3 ? g < 0.45 : m.team === "ref" ? g < 2.5 : g < (m.numIs || m.pinned ? 30 : 9);        // (known by his number: waited for longer)
      if (Math.abs(m.p[0]) > self.C.L / 2 + 9 || Math.abs(m.p[1]) > self.C.W / 2 + 9) keep = keep && g < 1.5;
      if (!keep && m.hits >= 3) { m.state = 3; self.gone.push(m); }
      return keep;
    });
    this.men.forEach(function (m) { m.state = m.last === f ? 1 : 2; });
    return this.men.filter(function (m) { return m.last === f && (m.hits >= 3); });
  };
  Ten.prototype.count = function (k, t) { return this.men.filter(function (m) { return m.team === k && m.hits >= 3 && t - m.seenT < 6; }).length; };
  // everyone's kind -- and never more than five a team: the longest followed are the five
  Ten.prototype.sort = function (cl) {
    if (!cl.c) return;
    var t = this.t;
    this.men.forEach(function (m) { if (m.hits < 3) { m.team = null; return; } m.team = m.never ? "ref" : m.kind(); m.off = !m.pinned && !m.numIs && !(m.reads > 3) && ((m.nr >= 5 && m.rs > (m.off ? 0.2 : 0.45)) || (m.hits > 7 && m.ln > (m.off ? 0.4 : 0.62))); if (m.off) m.team = "ref"; });
    ["A", "B"].forEach(function (k) {
      var L = this.men.filter(function (m) { return m.team === k; }); if (L.length <= 5) return;
      var v = function (m) { return Math.min(40, m.hits) * (t - m.seenT < 0.4 ? 1 : 0.55 * Math.exp(-(t - m.seenT) / 3)) + (m.shown ? 8 : 0) + m.lp[k] - (m.nr >= 4 ? 26 * Math.max(0, m.rs + 0.15) : 0) + (m.numIs ? 14 : 0); };
      L.sort(function (a, b) { return v(b) - v(a); }).slice(5).forEach(function (m) { if (t - m.seenT > 0.4) { m.seenT = -99; } else { m.team = "x"; } });
    }, this);
    this.men.forEach(function (m) { m.shown = m.team === "A" || m.team === "B"; if (m.shown) m.wasTeam = m.team; });
  };

  // ------------------------------------------------------------------ the numbers: each team's five, settled together
  // read: { number: sureness } from the jersey reader for one man in one frame
  Ten.prototype.read = function (m, nums, none) {
    // (only the numbers on the two rosters are possible answers, and only a clear look counts: a sponsor's patch seen from
    // the front, half a digit past an elbow, are "maybe"s that would add up to a wrong number)
    var N = m.num, top = null, two = 0, k, ok = this.rosters ? (this.rosters[1] ? this.rosters[0].concat(this.rosters[1]) : null) : this.allow, sd = this.sideNow && this.sideNow[m.team]; if (sd) ok = sd;
    for (k in nums) { if (ok && ok.indexOf(k) < 0) continue; if (!top || nums[k] > nums[top]) { two = top ? nums[top] : 0; top = k; } else if (nums[k] > two) two = nums[k]; }
    if (!top || nums[top] < 0.3 || nums[top] < 2.5 * two) return;
    N[top] = (N[top] || 0) + nums[top] * nums[top] * (nums[top] > 0.8 ? 1.4 : 0.8);
    m.reads = (m.reads || 0) + 1;
    // came back as the wrong man: his jersey, read clearly since, is that of a team mate nobody sees now. They change places
    if (!m.seg || m.pinned) return;
    m.seg[top] = (m.seg[top] || 0) + nums[top] * nums[top];
    if (m.seg[top] < 1.1 || (m.numIs && (m.seg[m.numIs] || 0) > 0.4 * m.seg[top]) || m.numIs === top || m.numIs == null) return;
    var self = this, o = this.men.filter(function (q) { return q !== m && !q.pinned && q.team === m.team && q.numIs === top && q.last !== self.frame; })[0]; if (!o) return;
    m.num[top] = Math.max(0, m.num[top] - m.seg[top] * 1.4);
    ["id", "num", "numIs", "reads", "readAt", "numWas", "look", "nLook", "rosterId", "playerName"].forEach(function (z) { var v = m[z]; m[z] = o[z]; o[z] = v; });
    m.num[top] = (m.num[top] || 0) + m.seg[top]; m.seg = null;
  };
  Ten.prototype.sides = function () {                        // which roster is which colour (rosters: [[numbers], [numbers]], or [[ours], null])
    var R = this.rosters; if (!R) return null;
    var s = [0, 0]; this.gone.slice(-60).concat(this.men).forEach(function (m) { if (m.team !== "A" && m.team !== "B") return; for (var n in m.num) { var v = Math.min(3, m.num[n]), a = R[0].indexOf(n) >= 0, b = R[1] ? R[1].indexOf(n) >= 0 : !a; if (a !== b) { if ((m.team === "A") === a) s[0] += v; else s[1] += v; } } });
    this.sideV = this.sideV ? [Math.max(this.sideV[0], s[0]), Math.max(this.sideV[1], s[1])] : s;
    var d = this.sideV[0] - this.sideV[1]; return Math.abs(d) < 1.2 ? null : d > 0 ? { A: R[0], B: R[1] } : { A: R[1], B: R[0] };
  };
  Ten.prototype.numbers = function () {
    var out = {}, side = this.sides(), self = this;
    ["A", "B"].forEach(function (k) {
      var L = self.men.filter(function (m) { return m.team === k && m.hits >= 3; }), all = {}, names;
      var ok = side ? side[k] : self.rosters ? (self.rosters[1] ? self.rosters[0].concat(self.rosters[1]) : null) : self.allow;
      L.forEach(function (m) { for (var n in m.num) if (m.num[n] > 0.25 && (!ok || ok.indexOf(n) >= 0)) all[n] = 1; });
      names = Object.keys(all); if (!L.length) return; if (!names.length) names = ["-"];
      var share = L.map(function (m) { var tot = 0.35; names.forEach(function (n) { tot += m.num[n] || 0; }); return names.map(function (n) { return (m.num[n] || 0) / tot; }); });
      // (a number that was somebody's on this team lately -- before a cut, before he left the picture -- is one of the five's: less
      // is needed to know it again. And a number once his stays his until another is clearly the one)
      var five = self.five[k];
      var cost = L.map(function (m, i) { return names.map(function (n, j) {
        var v = m.num[n] || 0, known = five[n] != null && self.t - five[n] < 60, his = m.numIs === n && v >= 0.55, top = true; if (his) for (var o in m.num) if (o !== n && m.num[o] > v * 1.15) top = false;
        if (his && top) return 1.4 - Math.max(0.4, share[i][j]) - Math.min(1, v / 6) * 0.4 - 0.2;
        return v < (known ? 0.45 : 0.8) || share[i][j] < (known ? 0.42 : 0.5) ? 9 : 1.5 - share[i][j] - Math.min(1, v / 6) * 0.4 - (known ? 0.06 : 0); }); });
      L.forEach(function (m) { m.numIs = null; });
      root.BAFilmTrack.hungarian(cost, 2).forEach(function (rc) { L[rc[0]].numIs = names[rc[1]]; out[L[rc[0]].id] = names[rc[1]]; });
      L.forEach(function (m) { if (m.numIs && m.num[m.numIs] > 1.6 && self.t - m.seenT < 1) five[m.numIs] = self.t; });
      self.again(k, L, five, out);
      // (named by the coach: his, whatever the jersey seems to say)
      L.forEach(function (m) { if (!m.pinned) return; L.forEach(function (o) { if (o !== m && out[o.id] === m.pinned) { delete out[o.id]; o.numIs = null; } }); out[m.id] = m.numIs = m.pinned; });
    });
    return out;
  };
  // A number, once read, is his for as long as he's on the floor. Everything that tells him from his team mates is kept with the
  // number -- hair, skin, sleeves, legs, shoes, height, and where he was -- so when the picture cuts away and comes back, or he comes
  // out of a crowd as somebody new, he's known again before his jersey can be read. Only on a clear match: well ahead of the next
  // best one, or the only man of a known five still without his number. A jersey read since always has the last word.
  function apart(a, b) {
    if (!a || !b) return null; var s = 0, w = 0;
    if (a.head && b.head) { s += dl(a.head.lab, b.head.lab, 0.6) / 13; w++; }
    if (a.legs && b.legs) { s += 0.8 * dl(a.legs.lab, b.legs.lab, 0.6) / 14; w += 0.8; }
    if (a.torso && b.torso) { s += 0.3 * dl(a.torso.lab, b.torso.lab, 0.5) / 12; w += 0.3; }
    if (a.h && b.h) { s += 0.9 * Math.abs(a.h - b.h) / 0.45; w += 0.9; }
    return w > 1.5 ? s / w : null;
  }
  var AG = { near: 0.62, lead: 0.3, last: 1.1, on: true }; Ten.AG = AG;
  Ten.prototype.again = function (k, L, five, out) {
    var self = this, t = this.t, mem = this.known || (this.known = { A: {}, B: {} }), M = mem[k];
    L.forEach(function (m) {
      if (!m.numIs || !(m.num[m.numIs] > 1.6) || t - m.seenT > 0.4) return; m.guess = null;
      var q = M[m.numIs] || (M[m.numIs] = { look: null, n: 0 }); q.t = t; q.p = m.p.slice(); q.at = self.cuts || 0;
      if (m.nLook < 5 || !m.look) return; var a = q.n ? 0.05 : 1; q.n++;
      if (!q.look) q.look = JSON.parse(JSON.stringify(m.look)); else { ["torso", "head", "legs", "pants"].forEach(function (z) { var o = m.look[z], w = q.look[z]; if (!o) return; if (!w) q.look[z] = { lab: o.lab.slice(), sd: o.sd }; else for (var i = 0; i < 3; i++) w.lab[i] += a * (o.lab[i] - w.lab[i]); }); if (m.look.h) q.look.h = q.look.h ? q.look.h + a * (m.look.h - q.look.h) : m.look.h; }
    });
    if (!AG.on) return;
    var taken = {}; L.forEach(function (m) { if (m.numIs) taken[m.numIs] = 1; });
    var all = Object.keys(M).filter(function (n) { return t - M[n].t < 150; }), free = all.filter(function (n) { return !taken[n]; }), U = L.filter(function (m) { return !m.numIs && m.nLook >= 4 && t - m.seenT < 1; });
    U.forEach(function (m) { if (m.guess && (taken[m.guess] || free.indexOf(m.guess) < 0)) m.guess = null; });
    if (!free.length || !U.length) return;
    // (a jersey half read already speaks for or against)
    var C = U.map(function (m) { return free.map(function (n) {
      var q = M[n], d = apart(m.look, q.look); if (d == null) return 9;
      if (q.at === (self.cuts || 0)) { var g = t - q.t, far = Math.hypot(m.p[0] - q.p[0], m.p[1] - q.p[1]) - 5 - 17 * g; if (far > 0) d += Math.min(4, far / 6); else if (g < 3) d -= 0.15; }
      var v = m.num[n] || 0, o = 0; for (var z in m.num) if (z !== n) o = Math.max(o, m.num[z]); return d - Math.min(0.5, v * 0.6) + (o > v + 0.3 ? Math.min(3, 2 * (o - v)) : 0) - (m.guess === n ? 0.12 : 0); }); });
    var five5 = all.length >= 5 && all.length - free.length === 4 && free.length === 1 && U.length === 1;
    root.BAFilmTrack.hungarian(C, 3).forEach(function (rc) {
      var i = rc[0], j = rc[1], c = C[i][j], nx = 9; free.forEach(function (n, z) { if (z !== j) nx = Math.min(nx, C[i][z]); }); U.forEach(function (m, z) { if (z !== i) nx = Math.min(nx, C[z][j]); });
      var ok = five5 ? c < AG.last : c < AG.near && nx - c > AG.lead; var m = U[i]; if (ok) { m.gs = m.gn === free[j] ? (m.gs || 0) + 1 : 1; m.gn = free[j]; if (m.gs >= 2) m.guess = free[j]; } else { m.gs = 0; if (m.guess === free[j] && c > AG.near + 0.5) m.guess = null; }
    });
    var seen = {}; U.forEach(function (m) { if (m.guess && !seen[m.guess]) { seen[m.guess] = 1; out[m.id] = m.guess; } else m.guess = null; });
  };
  root.BAFilmTen = { Ten: Ten, Clothes: Clothes };
})(typeof self !== "undefined" ? self : globalThis);
