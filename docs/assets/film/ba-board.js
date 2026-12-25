/* The digital court under a tracked video (Bradley Video Tracking Software): the ten where they stand, in feet, moving
   with the video; the offence's set and action and the defence's scheme, named as they run; every player's numbers so
   far; and all of it as spreadsheets. Fed by the live tracker (assets/highlight-track.js) or by a video tracked before.

   BABoard.open(host, { name(num, team), title }) -> { push(frame), at(t), close(), frames }
       frame: { t, P [[id, x1, y1, x2, y2]], T { id: team }, N { id: number }, F { id: [x, y] }, B [x, y, r, seen], H, R, cut, colors } */
(function () {
  "use strict";
  if (window.BABoard) return;
  var BASE = ((document.currentScript && document.currentScript.src) || "/assets/film/ba-board.js").replace(/ba-board\.js(\?.*)?$/, "");
  var CSS = ".bab{margin:12px auto 0;max-width:980px;border:1px solid rgba(212,175,55,.45);border-radius:16px;background:#0c0b0a;padding:12px;color:#e9e4d8;font:600 13px/1.35 Inter,Helvetica Neue,Helvetica,Arial,sans-serif;text-align:left}" +
    ".bab-g{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:12px}.bab canvas{width:100%;display:block;border-radius:10px}.bab-k{font-size:10.5px;font-weight:800;letter-spacing:.14em;color:#D4AF37}.bab-v{font:700 19px/1.2 'Playfair Display',Georgia,serif;margin:1px 0 9px;min-height:23px}.bab-v small{display:block;font:600 12px/1.3 Inter,Arial,sans-serif;color:#9a948a}" +
    ".bab-t{max-height:220px;overflow:auto;margin-top:10px}.bab table{width:100%;border-collapse:collapse;font-size:12px}.bab th{position:sticky;top:0;background:#0c0b0a;color:#8d877d;font-size:10.5px;letter-spacing:.06em;text-align:right;padding:4px 6px}.bab td{text-align:right;padding:4px 6px;border-top:1px solid #1f1d1a}.bab th:first-child,.bab td:first-child{text-align:left}" +
    ".bab-b{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.bab-b button{border:1px solid rgba(212,175,55,.6);background:#14120d;color:#f0dfae;border-radius:999px;padding:9px 14px;font:700 12px/1 Inter,Arial,sans-serif;cursor:pointer}.bab-b button:disabled{opacity:.4;cursor:default}.bab-n{color:#8d877d;font-size:11.5px;margin:8px 0 0}@media(max-width:640px){.bab-g{grid-template-columns:1fr}}";
  function script(f, ok) { if (ok()) return Promise.resolve(); return new Promise(function (r, j) { var s = document.createElement("script"); s.src = BASE + f; s.onload = r; s.onerror = j; document.head.appendChild(s); }); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function q(s) { s = String(s == null ? "" : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  function open(host, o) {
    if (!document.getElementById("bab-css")) { var st = document.createElement("style"); st.id = "bab-css"; st.textContent = CSS; document.head.appendChild(st); }
    var el = document.createElement("div"); el.className = "bab";
    el.innerHTML = '<div class="bab-g"><canvas width="1000" height="560" role="img" aria-label="The players on the court"></canvas><div><div class="bab-k">OFFENSE</div><div class="bab-v bab-o">\u2013</div><div class="bab-k">DEFENSE</div><div class="bab-v bab-d">\u2013</div><div class="bab-k">SPACING</div><div class="bab-v bab-s">\u2013</div><div class="bab-k">ON THE BALL</div><div class="bab-v bab-m">\u2013</div></div></div>' +
      '<div class="bab-t"><table><thead><tr><th>Player</th><th>PTS</th><th>FG</th><th>3PT</th><th>PASSES</th><th>TOUCHES</th><th>FEET</th><th>TOP MPH</th><th>PAINT</th><th>CONTESTS</th><th>GUARDING</th></tr></thead><tbody></tbody></table></div>' +
      '<div class="bab-b"><button type="button" data-x="spots" disabled>Court spots (CSV)</button><button type="button" data-x="stats" disabled>Player stats (CSV)</button><button type="button" data-x="shots" disabled>Shots + events (CSV)</button><button type="button" data-x="plays" disabled>Plays + defenses (CSV)</button><button type="button" data-x="guard" disabled>Matchups (CSV)</button></div>' +
      '<p class="bab-n">Worked out from the picture alone, so check a stat before you quote it. The official box score is in the live windows.</p>';
    host.appendChild(el);
    var cv = el.querySelector("canvas"), cx = cv.getContext("2d"), frames = [], info = {}, R = null, closed = false, last = 0, col = { A: "#F5D370", B: "#DDE3EA" }, floor = null, shown = null;
    var ready = script("film-track.js?v=5", function () { return !!window.BAFilmTrack; }).then(function () { return script("film-analytics.js?v=11", function () { return !!window.BAFilmAnalytics; }); });
    // (the league's own plays in this video, when its index is known: o.official -> [{ s, e, who, team, text, shot }])
    var off = []; if (o.official) Promise.resolve(o.official).then(function (L) { off = L || []; if (off.length && !closed) { el.querySelector(".bab-n").textContent = "Points and shooting are the NBA's own, for the plays tracked in this video. Where everyone stands, passes, sets and schemes are worked out from the picture."; analyse(); } });
    function fold(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/[^a-z]/g, ""); }
    function seenPlays() { var a = frames.length ? frames[0].t : 0, b = frames.length ? frames[frames.length - 1].t : 0; return off.filter(function (p) { return p.e >= a && p.e <= b + 0.5; }); }
    // a tracked man's line from the league's plays: { pts, fgm, fga, fg3m, fg3a } or null
    function line(id) {
      var i = info[id] || {}, nm = i.num && o.name ? fold(o.name(i.num, i.team)) : ""; if (!off.length || nm.length < 3) return null;
      var L = { pts: 0, fgm: 0, fga: 0, fg3m: 0, fg3a: 0 }; seenPlays().forEach(function (p) { if (!p.shot) return; var w = fold(p.who); if (w !== nm && w.slice(-nm.length) !== nm) return; var v = p.shot.val, m = p.shot.made ? 1 : 0; L.fga++; L.fgm += m; if (v === 3) { L.fg3a++; L.fg3m += m; } L.pts += m * v; });
      return L;
    }
    var X = function (x) { return 500 + x * 10.2; }, Y = function (y) { return 280 + y * 10.2; };
    function label(id) { var i = info[id] || {}, n = i.num, nm = n && o.name ? o.name(n, i.team) : null; return n ? "#" + n + (nm ? " " + nm : "") : "Unread number"; }
    function court() {
      if (floor) return floor; floor = document.createElement("canvas"); floor.width = 1000; floor.height = 560; var c = floor.getContext("2d"), g = c.createLinearGradient(0, 0, 0, 560); g.addColorStop(0, "#8f6a42"); g.addColorStop(1, "#76542f"); c.fillStyle = "#15120e"; c.fillRect(0, 0, 1000, 560); c.fillStyle = g; c.fillRect(X(-47), Y(-25), 958.8, 510);
      for (var i = 0; i < 48; i++) { c.fillStyle = i % 2 ? "rgba(0,0,0,.05)" : "rgba(255,255,255,.03)"; c.fillRect(X(-47), Y(-25) + i * 10.63, 958.8, 10.63); }
      c.fillStyle = "rgba(14,12,9,.55)"; c.fillRect(X(-47), Y(-8), 193.8, 163.2); c.fillRect(X(28), Y(-8), 193.8, 163.2); c.strokeStyle = "rgba(255,255,255,.85)"; c.lineWidth = 2.6; c.strokeRect(X(-47), Y(-25), 958.8, 510); c.beginPath(); c.moveTo(X(0), Y(-25)); c.lineTo(X(0), Y(25)); c.stroke(); c.beginPath(); c.arc(X(0), Y(0), 61, 0, 7); c.stroke();
      [-1, 1].forEach(function (s) { var bx = s * 41.75, a = Math.asin(22 / 23.75), ex = bx - s * 23.75 * Math.cos(a); c.strokeRect(s < 0 ? X(-47) : X(28), Y(-8), 193.8, 163.2); c.beginPath(); c.arc(X(s * 28), Y(0), 61, 0, 7); c.stroke(); c.beginPath(); c.moveTo(X(s * 47), Y(-22)); c.lineTo(X(ex), Y(-22)); if (s < 0) c.arc(X(bx), Y(0), 242.25, -a, a); else c.arc(X(bx), Y(0), 242.25, Math.PI + a, Math.PI - a, true); c.lineTo(X(s * 47), Y(22)); c.stroke(); c.strokeStyle = "#ff8a3a"; c.beginPath(); c.arc(X(bx), Y(0), 7.6, 0, 7); c.stroke(); c.strokeStyle = "rgba(255,255,255,.85)"; });
      return floor;
    }
    function hull(p) { p = p.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }); var cr = function (a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }, run = function (L) { var h = []; L.forEach(function (z) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], z) <= 0) h.pop(); h.push(z); }); h.pop(); return h; }; return run(p).concat(run(p.reverse())); }
    // the man each player has guarded longest
    function mark(id) { var g = R && R.defence ? R.defence.pairs.filter(function (p) { return p.d === id; })[0] : null, n = g && (info[g.o] || {}).num; return !g ? "\u2013" : (n ? "#" + n : "Unread") + ", " + g.ft + " ft"; }
    // who has the ball in a picture
    function handler(f) { if (!f || !f.B || !f.H) return null; var bx = f.B[0], by = f.B[1], b = null, bd = 60; (f.P || []).forEach(function (p) { if (!f.F[p[0]]) return; var d = Math.hypot((p[1] + p[3]) / 2 - bx, Math.max(0, p[2] - by, by - p[4])); if (d < bd) { bd = d; b = p[0]; } }); return b; }
    // who guards whom at this moment: every man with the nearest free defender, closest pairs first
    function guards(f, off) { var L = [], a = {}, b = {}, out = []; Object.keys(f.F).forEach(function (o) { if (f.T[o] !== off) return; Object.keys(f.F).forEach(function (d) { if (f.T[d] === off || (f.T[d] !== "A" && f.T[d] !== "B")) return; L.push([Math.hypot(f.F[o][0] - f.F[d][0], f.F[o][1] - f.F[d][1]), o, d]); }); }); L.sort(function (x, y) { return x[0] - y[0]; }).forEach(function (l) { if (a[l[1]] || b[l[2]] || l[0] > 16) return; a[l[1]] = b[l[2]] = 1; out.push(l); }); return out; }
    function look(d) { return d < 2 ? "Smothered" : d < 4 ? "Contested" : d < 6 ? "Open" : "Wide open"; }
    var side = null;      // the team with the ball, held until the other clearly has it
    function ballSide(i) { var n = { A: 0, B: 0 }; for (var j = i; j >= 0 && frames[i].t - frames[j].t < 1.6 && !(j < i && frames[j + 1].cut); j--) { var h = handler(frames[j]); if (h != null && n[frames[j].T[h]] != null) n[frames[j].T[h]]++; } if (n.A !== n.B) side = n.A > n.B ? "A" : "B"; return side; }
    function onBall(f, off) { var M = el.querySelector(".bab-m"), h = handler(f), g = h != null && f.T[h] === off ? guards(f, off).filter(function (l) { return String(l[1]) === String(h); })[0] : null; if (!g) { M.textContent = "\u2013"; return; } M.innerHTML = esc(look(g[0])) + "<small>" + esc(label(h)) + ", " + g[0].toFixed(1) + " ft from " + esc(label(g[2])) + "</small>"; }
    function draw(i) {
      var f = frames[i]; cx.drawImage(court(), 0, 0); if (!f) return; if (!f.H) { cx.fillStyle = "rgba(0,0,0,.5)"; cx.fillRect(0, 0, 1000, 560); cx.fillStyle = "#e9e4d8"; cx.font = "700 24px Inter, Arial, sans-serif"; cx.textAlign = "center"; cx.fillText("Waiting for the game camera", 500, 288); return; }
      // the last three seconds of every man's path, in this shot
      Object.keys(f.F).forEach(function (id) { var p = [], j = i; while (j >= 0 && f.t - frames[j].t < 3 && (j === i || !frames[j + 1].cut)) { if (frames[j].F && frames[j].F[id]) p.push(frames[j].F[id]); j--; } var c = col[f.T[id]] || "#fff"; for (var k = 1; k < p.length; k++) { cx.globalAlpha = 0.65 * (1 - k / p.length); cx.strokeStyle = c; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(X(p[k - 1][0]), Y(p[k - 1][1])); cx.lineTo(X(p[k][0]), Y(p[k][1])); cx.stroke(); } cx.globalAlpha = 1; });
      ["A", "B"].forEach(function (tm) { var p = Object.keys(f.F).filter(function (id) { return f.T[id] === tm; }).map(function (id) { return [X(f.F[id][0]), Y(f.F[id][1])]; }); if (p.length < 3) return; var h = hull(p); cx.beginPath(); h.forEach(function (z, k) { if (k) cx.lineTo(z[0], z[1]); else cx.moveTo(z[0], z[1]); }); cx.closePath(); cx.globalAlpha = 0.13; cx.fillStyle = col[tm]; cx.fill(); cx.globalAlpha = 0.6; cx.setLineDash([8, 7]); cx.strokeStyle = col[tm]; cx.lineWidth = 2; cx.stroke(); cx.setLineDash([]); cx.globalAlpha = 1; });
      // a line from each defender to his man, tighter ones brighter
      var os = ballSide(i); if (os) { guards(f, os).forEach(function (l) { var a = f.F[l[1]], b = f.F[l[2]]; cx.strokeStyle = l[0] < 4 ? "#fff" : "rgba(255,255,255,.55)"; cx.lineWidth = l[0] < 4 ? 3.5 : 2; cx.beginPath(); cx.moveTo(X(a[0]), Y(a[1])); cx.lineTo(X(b[0]), Y(b[1])); cx.stroke(); }); }
      onBall(f, os);
      Object.keys(f.F).forEach(function (id) { var p = f.F[id], x = X(p[0]), y = Y(p[1]), n = (info[id] || {}).num; cx.beginPath(); cx.arc(x, y, 17, 0, 7); cx.fillStyle = "#0d0c0a"; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = col[f.T[id]] || "#fff"; cx.stroke(); if (n) { cx.fillStyle = "#fff"; cx.font = "800 17px Inter, Arial, sans-serif"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(n, x, y + 1); cx.textBaseline = "alphabetic"; } });
      if (f.B && f.H) { var H = f.H, bx = f.B[0], by = f.B[1], w = H[6] * bx + H[7] * by + H[8], z = null, bd = 60; (f.P || []).forEach(function (p) { if (!f.F[p[0]]) return; var d = Math.hypot((p[1] + p[3]) / 2 - bx, Math.max(0, p[2] - by, by - p[4])); if (d < bd) { bd = d; z = f.F[p[0]]; } }); if (!z && w) z = [(H[0] * bx + H[1] * by + H[2]) / w, (H[3] * bx + H[4] * by + H[5]) / w]; if (z && Math.abs(z[0]) < 48 && Math.abs(z[1]) < 26) { cx.fillStyle = "#ff8a2a"; cx.strokeStyle = "#fff"; cx.lineWidth = 2; cx.beginPath(); cx.arc(X(z[0]) + 14, Y(z[1]) - 14, 8, 0, 7); cx.fill(); cx.stroke(); } }
    }
    function analyse() {
      if (!window.BAFilmAnalytics || frames.length < 15) return;
      var tr = Object.keys(info).map(function (id) { var i = info[id], n = {}; if (i.num) n[i.num] = 99; return { id: +id, slot: 1, team: i.team, num: i.num ? n : null }; });
      try { R = window.BAFilmAnalytics.analyze({ frames: frames.map(function (f) { return { t: f.t, P: f.P.filter(function (p) { return f.T[p[0]] === "A" || f.T[p[0]] === "B"; }), B: f.B, M: f.M || null, cut: f.cut, H: f.H, R: f.R, U: f.U || null }; }), tracks: tr, calib: { court: "nba", keyframes: [] }, labels: {}, roster: [], meta: { fps: rate(), oursFixed: true } }); } catch (e) { return; }
      var rows = R.players.filter(function (p) { return !p.minor && p.frames > 12; }).sort(function (a, b) { return a.team < b.team ? -1 : a.team > b.team ? 1 : b.frames - a.frames; });
      el.querySelector("tbody").innerHTML = rows.map(function (p) { var b = Object.assign({}, p.box, line(p.id)); return '<tr><td><b style="color:' + col[p.team] + '">\u25CF</b> ' + esc(label(p.id)) + "</td><td>" + (b.pts || 0) + "</td><td>" + (b.fgm || 0) + "/" + (b.fga || 0) + "</td><td>" + (b.fg3m || 0) + "/" + (b.fg3a || 0) + "</td><td>" + (b.passes || 0) + "</td><td>" + (b.touches || 0) + "</td><td>" + Math.round(b.dist_ft || 0) + "</td><td>" + (b.top_mph != null ? b.top_mph : "\u2013") + "</td><td>" + (b.paint || 0) + "</td><td>" + (b.contests || 0) + "</td><td>" + esc(mark(p.id)) + "</td></tr>"; }).join("");
      [].forEach.call(el.querySelectorAll("button"), function (b) { b.disabled = false; });
    }
    function rate() { var n = frames.length, d = n > 1 ? frames[n - 1].t - frames[0].t : 0, k = 0, s = 0; for (var i = Math.max(1, n - 200); i < n; i++) { var g = frames[i].t - frames[i - 1].t; if (g > 0 && g < 0.6) { s += g; k++; } } void d; return k ? Math.max(3, Math.min(15, Math.round(k / s))) : 10; }
    // what they're running: the set as the possession began and the newest action; the defence once it has shown itself
    function name(i) {
      var f = frames[i], O = el.querySelector(".bab-o"), D = el.querySelector(".bab-d"), S = el.querySelector(".bab-s"); if (!f || !f.H) { O.textContent = D.textContent = S.textContent = "\u2013"; return; }
      var by = { A: [], B: [] }; Object.keys(f.F).forEach(function (id) { if (by[f.T[id]]) by[f.T[id]].push(f.F[id]); }); var all = by.A.concat(by.B), mx = all.reduce(function (s, p) { return s + p[0]; }, 0) / Math.max(1, all.length), dir = mx >= 0 ? 1 : -1, far = function (L) { return L.reduce(function (s, p) { return s + Math.hypot(dir * 41.75 - p[0], p[1]); }, 0) / Math.max(1, L.length); };
      var ps = R && R.plays ? R.plays.possessions.filter(function (p) { return frames[p.s] && f.t >= frames[p.s].t - 0.2 && f.t <= frames[Math.min(frames.length - 1, p.e)].t + 5; }).pop() : null, off = ps ? ps.team : all.length < 6 || Math.abs(mx) < 12 ? null : far(by.A) > far(by.B) ? "A" : "B";
      if (!off) { O.innerHTML = "In transition"; D.textContent = "Getting back"; } else {
        var set = ps ? ps.shape : by[off].length >= 4 && window.BAFilmAnalytics ? window.BAFilmAnalytics.alignment(by[off].map(function (p) { return [p[0] * dir, p[1] * dir]; }), window.BAFilmAnalytics.court("nba")) : "Setting up", act = ps && ps.actions.filter(function (a) { return frames[a.f] && frames[a.f].t <= f.t; }).slice(-1)[0];
        O.innerHTML = '<span style="color:' + col[off] + '">' + esc(set) + "</span><small>" + (act ? esc(act.name) : "&nbsp;") + "</small>"; D.textContent = ps && ps.defense && ps.defense.kind !== "unknown" ? ps.defense.kind : "Reading it\u2026";
      }
      if (off && by[off].length >= 3) { var h = hull(by[off]), ar = 0; h.forEach(function (p, k) { var n = h[(k + 1) % h.length]; ar += p[0] * n[1] - n[0] * p[1]; }); S.textContent = Math.round(Math.abs(ar) / 2) + " sq ft"; } else S.textContent = "\u2013";
    }
    function csv(kind) {
      var L = [], pn = {}; if (!R) analyse(); if (!R) return ""; R.players.forEach(function (p) { p.pieces.forEach(function (id) { pn[id] = p.id; }); }); var P = function (id) { return id == null ? "" : q(label(id)); };
      if (kind === "spots") { L.push("time,player,number,team,x_ft,y_ft,ball_x_px,ball_y_px"); frames.forEach(function (f) { Object.keys(f.F || {}).forEach(function (id) { var i = info[id] || {}; L.push([f.t.toFixed(2), P(id), i.num || "", f.T[id], f.F[id][0], f.F[id][1], f.B ? f.B[0] : "", f.B ? f.B[1] : ""].join(",")); }); }); }
      else if (kind === "stats") { var ks = ["pts", "fgm", "fga", "fg3m", "fg3a", "reb", "ast", "stl", "tov", "passes", "touches", "poss_sec", "dist_ft", "top_mph", "paint", "drives", "contests", "d_fga", "d_fgm", "d_pts", "d_ft", "xpts"]; L.push("player,number,team,seconds_tracked," + ks.join(",")); R.players.forEach(function (p) { if (p.minor) return; var ln = line(p.id); L.push([P(p.id), (info[p.id] || {}).num || "", p.team, (p.frames / rate()).toFixed(1)].concat(ks.map(function (k) { var v = ln && ln[k] != null ? ln[k] : p.box ? p.box[k] : ""; return typeof v === "number" ? Math.round(v * 100) / 100 : ""; })).join(",")); }); }
      else if (kind === "shots") { L.push("time,event,team,player,to,made,three,distance_ft,x_ft,y_ft,sureness,source,defender_ft,look,how,expected_pts"); seenPlays().forEach(function (p) { var h = p.shot; L.push([p.s.toFixed(2), h ? "shot" : p.kind || "play", p.team, q(p.who), "", h ? (h.made ? 1 : 0) : "", h ? (h.val === 3 ? 1 : 0) : "", h ? h.dist.toFixed(1) : "", h ? h.x.toFixed(1) : "", h ? h.y.toFixed(1) : "", 1, "NBA play-by-play (feet from the rim)"].join(",")); }); R.events.concat(R.attempts || []).sort(function (a, b) { return a.t - b.t; }).forEach(function (e) { L.push([e.t != null ? e.t.toFixed(2) : "", e.type, e.team, P(e.player), P(e.to), e.type === "shot" ? (e.made == null ? "not seen" : e.made ? 1 : 0) : "", e.type === "shot" ? (e.three ? 1 : 0) : "", e.dist != null ? e.dist : "", e.x != null ? e.x : "", e.y != null ? e.y : "", e.conf != null ? e.conf : "", "tracking (feet from half court)", e.open != null ? e.open : "", e.look || "", e.how || "", e.value != null ? e.value : ""].join(",")); }); }
      else if (kind === "guard") { L.push("defender,team,man,seconds,average_ft,shots,made,points"); (R.defence ? R.defence.pairs : []).forEach(function (g) { L.push([P(g.d), (info[g.d] || {}).team || "", P(g.o), g.sec, g.ft, g.fga, g.fgm, g.pts].join(",")); }); }
      else { L.push("time,team,set,actions,defense,points"); R.plays.possessions.forEach(function (p) { L.push([frames[p.s] ? frames[p.s].t.toFixed(2) : "", p.team, q(p.shape), q(p.actions.map(function (a) { return a.name; }).join(" > ")), q(p.defense.kind), p.pts || 0].join(",")); }); }
      return L.join("\n");
    }
    el.querySelector(".bab-b").addEventListener("click", function (e) { var k = e.target.getAttribute && e.target.getAttribute("data-x"); if (!k) return; analyse(); var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv(k)], { type: "text/csv" })); a.download = (o.title || "highlights").toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + k + ".csv"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); });
    var self = {
      frames: frames, csv: csv, result: function () { return R; },
      push: function (f) {
        if (closed) return; if (f.colors && f.colors.A && !o.colors) col = { A: f.colors.A, B: f.colors.B || col.B };
        if (frames.length && f.t < frames[frames.length - 1].t - 0.01) { frames.length = 0; info = {}; R = null; }     // (the video went back: counted afresh)
        if (frames.length > 9000) frames.splice(0, 1500);
        Object.keys(f.T).forEach(function (id) { if (f.T[id] !== "A" && f.T[id] !== "B") return; var i = info[id] || (info[id] = {}); i.team = f.T[id]; if (f.N && f.N[id]) i.num = f.N[id]; }); frames.push(f); shown = frames.length - 1;
        draw(shown); name(shown); if (performance.now() - last > 3500) { last = performance.now(); ready.then(function () { if (!closed) (window.requestIdleCallback || setTimeout)(analyse); }); }
      },
      // a video tracked before: all of it at once, then the moment on screen
      load: function (list) { list.forEach(function (f) { Object.keys(f.T).forEach(function (id) { if (f.T[id] !== "A" && f.T[id] !== "B") return; var i = info[id] || (info[id] = {}); i.team = f.T[id]; if (f.N && f.N[id]) i.num = f.N[id]; }); frames.push(f); }); ready.then(analyse); },
      at: function (t) { var a = 0, b = frames.length - 1; if (b < 0) return; while (a < b) { var m = (a + b + 1) >> 1; if (frames[m].t <= t) a = m; else b = m - 1; } if (a === shown) return; shown = a; draw(a); name(a); },
      colors: function (c) { col = c; }, close: function () { closed = true; el.remove(); }
    };
    draw(-1); return self;
  }
  window.BABoard = { open: open };
})();
