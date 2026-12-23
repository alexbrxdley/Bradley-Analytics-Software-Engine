/* The Reel Generator: an Instagram reel (9:16, 720 x 1280, about 58 seconds) of one player from a game, built the way
   the Kyrie reel is (assets/kyrie-mavs-reel.mp4): black with the faint gold grid, gold-edged glass panels, the titles
   spaced out in gold, highlights between the panels, and the Bradley Analytics end card.

   In order:
     1. his best play of the game (the clutch one, or the biggest)
     2. LIVE SHOT CHARTS -- his player card (the photo, the name, the team, the season line) over his season's shot
        chart, the highlight's shot pointed out
     3. the app: the phone scrolls down through the game's live windows, a highlight playing at the top
     4. LIVE TRACKING PASSING WEBS -- a passing play, then his passing web for the season
     5. a scoring play, then his season heat map and hex shot chart, the area of that score pointed out on both
     6. a play, then his season trend line and his calendar heat map, this game's date pointed out on both
     7. INCLUDING CLUTCH GAMES -- a clutch play, then his clutch clock and his archetype radar
     8. SEARCH BY CRITERIA -- a circle drawn on the court round one of his spots, then a play from inside it
     9. his team's two-man lineups (its top eight players), a play, then its three-, four- and five-man lineups
    10. AND SO MUCH MORE, then the end card: the logo, bradley-analytics.com, @bradleyanalytics, and the app, now on
        the App Store and Google Play.

   The plays: every play in the reel is one of his from this game (the game's own play-by-play: where the shot was
   taken, the clock, the score). Each is shown as a clip you add yourself (the picker takes your own video files, in
   order: one for each play), or else drawn as a replay of the play on the court -- the reel never takes anyone's
   broadcast footage. The season's charts come from the NBA's stats (through the site's own server, the same calls
   as the dashboard); if they can't be reached, the game's own numbers stand in.

   Who can be picked: only players with the material for every play in the reel -- at least four baskets, an assist, and
   a basket in the fourth quarter or overtime.

   Made fast: on a browser that can encode video itself (WebCodecs: Chrome, Edge, Safari 16.4+), the reel is drawn
   frame by frame and encoded straight to MP4 -- much faster than real time, and nothing waits for the screen. With
   your own clips (which have to play), or on other browsers, it's recorded in real time. Save video hands the finished
   file to the phone's share sheet at once (Save Video puts it in Photos).

   BAReel.button(getGame, { pill, app }) */
(function () {
  "use strict";
  if (window.BAReel) return;
  var W = 720, H = 1280, FPS = 30;
  var GOLD = "#F5D370", GOLD2 = "#D4AF37", INK = "#0b0a0c";
  var API = ((window.BA_PUSH || {}).worker || "").replace(/\/+$/, "");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function img(u) {
    return new Promise(function (res) {
      if (!u) return res(null);
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { res(im); }; im.onerror = function () { res(null); };
      im.src = /^https:\/\/(a\.espncdn\.com|cdn\.nba\.com|www\.2kratings\.com)\//.test(u) && API ? API + "/img?u=" + encodeURIComponent(u) : u;
    });
  }
  function script(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  function within(p, ms, dflt) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(dflt); }, ms); })]).catch(function () { return dflt; }); }

  // ------------------------------------------------------------ who can have a reel, and his plays
  function playsOf(g, pid) {
    var shots = (g.shots || []).filter(function (s) { return String(s[1]) === pid; });
    var makes = shots.filter(function (s) { return s[5]; });
    var dimes = (g.assists || []).filter(function (a) { return String(a[0]) === pid; });
    var late = makes.filter(function (s) { return (s[7] || 0) >= 4; });
    return { shots: shots, makes: makes, dimes: dimes, late: late };
  }
  function eligible(g) {
    var out = [];
    (g.players || []).forEach(function (p) {
      var id = String(p.id), k = playsOf(g, id);
      if (k.makes.length >= 4 && k.dimes.length >= 1 && k.late.length >= 1)
        out.push({ kind: "player", side: p.team, id: id, name: p.name, short: p.short || p.name, p: p, sub: (p.pts || 0) + " PTS · " + (p.reb || 0) + " REB · " + (p.ast || 0) + " AST" });
    });
    return out;
  }

  // ------------------------------------------------------------ the game's highlight video, cut into its plays
  // (the Highlight Index: assets/hl-index.js -- every play of the NBA's highlight video, who and what, its start and end)
  var hlJson = null;
  function indexFor(g) {
    if (!hlJson) hlJson = fetch("/data/highlights.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).catch(function () { return {}; });
    return hlJson.then(function (d) {
      var v = d && d.games && d.games[g.id]; if (!v || !v.id) return null;
      return script("/assets/hl-index.js?v=1", function () { return !!window.BAHLIndex; }).then(function () { return window.BAHLIndex.get(v.id); })
        .then(function (ix) { return ix && ix.plays && ix.plays.length ? { vid: v.id, plays: ix.plays } : null; });
    }).catch(function () { return null; });
  }
  // his plays in the video: the ones he made (the first name on the play), then the ones he set up (the second)
  function realOf(ix, who) {
    if (!ix) return { mine: [], dimes: [] };
    var id = String(who.id), nm = fold(who.name);
    var me = function (q) { return q && (String(q[0]) === id || fold(q[1]) === nm); };
    return { mine: ix.plays.filter(function (p) { return p.p && me(p.p[0]) && p.k !== "ft"; }), dimes: ix.plays.filter(function (p) { return p.p && me(p.p[1]); }) };
  }
  var REAL_MIN = 6;                                          // (enough of his own highlights for the reel's plays)
  // which of his plays goes in each of the reel's eight play spots (the best play, a play, the pass, a scoring play, a
  // play, the clutch play, a play from the circle, a play) -- each a different one while there are enough
  function realSlots(R) {
    var W8 = window.BAHLIndex ? window.BAHLIndex.weight : function () { return 1; };
    var mine = R.mine.slice().sort(function (a, b) { return (W8(b.k) + (b.per >= 4 ? 3 : 0)) - (W8(a.k) + (a.per >= 4 ? 3 : 0)); }), used = [];
    var take = function (f, from) { var L = from || mine, x = L.filter(function (p) { return used.indexOf(p) < 0 && (!f || f(p)); })[0] || L.filter(function (p) { return used.indexOf(p) < 0; })[0] || null; if (x) used.push(x); return x; };
    var best = take(), more1 = take(), pass = take(null, R.dimes) || take(), scoring = take(function (p) { return p.k === "3" || p.k === "dunk" || p.k === "oop"; }),
      more2 = take(), clutch = take(function (p) { return p.per >= 4; }), circle = take(), more3 = take();
    return [best, more1, pass, scoring, more2, clutch, circle, more3];
  }

  // ------------------------------------------------------------ the season (the NBA's numbers through the site's server)
  function fold(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, ""); }
  var TRI_NBA = { GS: "GSW", NY: "NYK", SA: "SAS", NO: "NOP", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BKN: "BKN" };
  function season(g, who) {
    var team = g[who.side];
    return script("/assets/dash/nba.js?v=1", function () { return window.BADash && window.BADash.nba; }).then(function () {
      var N = window.BADash.nba, S = N.currentSeason ? N.currentSeason() : null;
      return N.staticData().then(function (st) {
        var me = st.players.filter(function (p) { return fold(p.full_name) === fold(who.name); })[0];
        var tri = TRI_NBA[team.tri] || team.tri, tm = (st.teams || []).filter(function (t) { return t.abbreviation === tri; })[0];
        if (!me) throw new Error("no id");
        var pid = me.id, tid = tm ? tm.id : 0, out = { pid: pid, tid: tid };
        var c = function (ep, kw) { return within(N.call(ep, kw), 9000, null); };
        return Promise.all([
          c("shotchartdetail", { team_id: 0, player_id: pid, season_nullable: S, context_measure_simple: "FGA" }),
          c("playerdashptpass", { team_id: 0, player_id: pid, season: S, per_mode_simple: "Totals" }),
          c("playergamelog", { player_id: pid, season: S }),
          tid ? c("teamdashlineups", { team_id: tid, group_quantity: 2, season: S }) : null,
          tid ? c("teamdashlineups", { team_id: tid, group_quantity: 3, season: S }) : null,
          tid ? c("teamdashlineups", { team_id: tid, group_quantity: 5, season: S }) : null
        ]).then(function (r) {
          var sh = r[0] && r[0].frames[0] || [];
          out.shots = sh.map(function (s) { return { x: +s.LOC_X, y: +s.LOC_Y + 52.5, made: +s.SHOT_MADE_FLAG, date: s.GAME_DATE, per: +s.PERIOD, min: +s.MINUTES_REMAINING, sec: +s.SECONDS_REMAINING, v: /3PT/.test(s.SHOT_TYPE) ? 3 : 2 }; });
          var ps = r[1] && r[1].sets || {};
          out.passTo = (ps.PassesMade || []).map(function (x) { return { name: x.PASS_TO, n: +x.PASS, ast: +x.AST }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
          out.passFrom = (ps.PassesReceived || []).map(function (x) { return { name: x.PASS_FROM, n: +x.PASS, ast: +x.AST }; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
          out.log = (r[2] && r[2].frames[0] || []).map(function (x) { return { date: new Date(x.GAME_DATE), pts: +x.PTS, vs: x.MATCHUP }; }).filter(function (x) { return !isNaN(x.date); }).sort(function (a, b) { return a.date - b.date; });
          var lu = function (rr) { var f = rr && (rr.sets.Lineups || rr.frames[1]) || []; return f.map(function (x) { return { names: String(x.GROUP_NAME || "").split(" - "), min: +x.MIN, pm: +x.PLUS_MINUS }; }).filter(function (x) { return x.min > 0; }); };
          out.l2 = lu(r[3]); out.l3 = lu(r[4]); out.l5 = lu(r[5]);
          return out;
        });
      });
    });
  }
  // the radar: where his season numbers rank among the league's (ESPN's season numbers, assets/award-races.js)
  function radar(who) {
    return script("/assets/award-races.js?v=2", function () { return window.BARaces && window.BARaces.players; }).then(function () { return window.BARaces.players(); }).then(function (rows) {
      var mx = rows.reduce(function (m, r) { return Math.max(m, r.gp || 0); }, 0), pool = rows.filter(function (r) { return r.gp >= mx * 0.4 && r.min >= 12; });
      var me = rows.filter(function (r) { return fold(r.name) === fold(who.name); })[0]; if (!me) return null;
      var pr = function (k) { var v = me[k] || 0, below = pool.filter(function (r) { return (r[k] || 0) < v; }).length; return below / Math.max(1, pool.length); };
      return [["SCORING", pr("pts")], ["PLAYMAKING", pr("ast")], ["REBOUNDING", pr("reb")], ["DEFENSE", (pr("stl") + pr("blk")) / 2], ["EFFICIENCY", pr("fgp")], ["MINUTES", pr("min")]];
    }).catch(function () { return null; });
  }

  // ------------------------------------------------------------ drawing
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function cl(t) { return Math.max(0, Math.min(1, t)); }
  function ease(t) { t = cl(t); return 1 - Math.pow(1 - t, 3); }
  function io(u, d) { return ease(u / 0.45) * (u > d - 0.35 ? 1 - ease((u - (d - 0.35)) / 0.35) : 1); }
  function goldGrad(c, x0, y0, x1, y1) { var g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, "#FFF0B8"); g.addColorStop(0.45, "#F5D370"); g.addColorStop(1, "#B8860B"); return g; }
  function font(c, size, weight, fam) { c.font = (weight || 800) + " " + size + "px " + (fam || "Inter, Helvetica Neue, Helvetica, Arial, sans-serif"); }
  function text(c, s, x, y, size, color, weight, align, fam) { font(c, size, weight, fam); c.fillStyle = color; c.textAlign = align || "center"; c.textBaseline = "alphabetic"; c.fillText(s, x, y); }
  function spaced(c, s, x, y, size, color, sp, align) {          // letters spaced out (the reel's titles)
    font(c, size, 800); c.textBaseline = "alphabetic"; c.fillStyle = color;
    var chars = String(s).split(""), w = 0; chars.forEach(function (ch) { w += c.measureText(ch).width + sp; }); w -= sp;
    var x0 = align === "left" ? x : x - w / 2; c.textAlign = "left";
    chars.forEach(function (ch) { c.fillText(ch, x0, y); x0 += c.measureText(ch).width + sp; });
    return w;
  }
  var grid = null;
  function background(c) {
    if (!grid) {
      grid = document.createElement("canvas"); grid.width = W; grid.height = H;
      var g = grid.getContext("2d"), bg = g.createRadialGradient(W / 2, H * 0.45, 50, W / 2, H * 0.45, H * 0.8);
      bg.addColorStop(0, "#141215"); bg.addColorStop(1, "#040404"); g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(212,175,55,.07)"; g.lineWidth = 1;
      for (var x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
      for (var y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
    }
    c.drawImage(grid, 0, 0);
  }
  // a glass panel with a glowing gold edge (the Kyrie reel's windows)
  function panel(c, x, y, w, h, a, label) {
    c.save(); c.globalAlpha = a;
    c.shadowColor = "rgba(245,211,112,.45)"; c.shadowBlur = 18;
    rr(c, x, y, w, h, 16); c.fillStyle = "rgba(14,13,16,.94)"; c.fill();
    c.shadowBlur = 0; c.lineWidth = 2; c.strokeStyle = goldGrad(c, x, y, x + w, y + h); c.stroke();
    if (label) { spaced(c, label, x + 18, y + 30, 13, GOLD, 2.2, "left"); }
    c.restore();
  }
  function titlePill(c, s, y, a) {                          // "LIVE GAME ANALYTICS"-style small title in a gold pill
    c.save(); c.globalAlpha = a; font(c, 15, 800);
    var w = spaced(c, s, -9999, -9999, 15, GOLD, 3) + 44;
    rr(c, (W - w) / 2, y - 24, w, 36, 18); c.lineWidth = 2; c.strokeStyle = goldGrad(c, 0, 0, W, 0); c.stroke();
    spaced(c, s, W / 2, y, 15, GOLD, 3); c.restore();
  }
  function bigTitle(c, lines, y, a) {                       // "LIVE TRACKING / PASSING WEBS": big, spaced, over the play
    c.save(); c.globalAlpha = a; c.shadowColor = "rgba(0,0,0,.8)"; c.shadowBlur = 14;
    lines.forEach(function (l, i) { spaced(c, l, W / 2, y + i * 50, 40, goldGrad(c, 0, y - 40, 0, y + 60), 9); });
    c.restore();
  }
  // a half court (shots: x -250..250 tenths of feet, y from the baseline in tenths; the basket at y 52.5)
  function court(c, x, y, w, a, fill) {
    var s = w / 500, h = 470 * s, bx = x + w / 2, by = y + h - 52.5 * s;
    c.save(); c.globalAlpha = a;
    if (fill) { rr(c, x, y, w, h, 10); c.fillStyle = fill; c.fill(); }
    c.strokeStyle = "rgba(245,211,112,.6)"; c.lineWidth = 2;
    c.strokeRect(x, y, w, h);
    c.strokeRect(bx - 80 * s, y + h - 190 * s, 160 * s, 190 * s);
    c.beginPath(); c.arc(bx, y + h - 190 * s, 60 * s, Math.PI, 0); c.stroke();
    c.beginPath(); c.moveTo(bx - 220 * s, y + h); c.lineTo(bx - 220 * s, y + h - 140 * s); c.arc(bx, by, 237.5 * s, Math.PI + 0.385, -0.385); c.lineTo(bx + 220 * s, y + h); c.stroke();
    c.beginPath(); c.arc(bx, by, 7.5 * s, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.arc(bx, y, 60 * s, 0, Math.PI); c.stroke();
    c.restore();
    return { P: function (X, Y) { return [bx + X * s, y + h - Y * s]; }, s: s, bx: bx, by: by };
  }
  function dist(X, Y) { return Math.sqrt(X * X + (Y - 52.5) * (Y - 52.5)) / 10; }
  function clockOf(g, s) {                                   // a shot's quarter and clock, from its time in the game
    var t = s[0] || 0, per = s[7] || Math.min(4, Math.floor(t / 720) + 1), base = per <= 4 ? (per - 1) * 720 : 2880 + (per - 5) * 300, len = per <= 4 ? 720 : 300;
    var left = Math.max(0, len - (t - base)), m = Math.floor(left / 60), sec = Math.floor(left % 60);
    return (per <= 4 ? "Q" + per : "OT") + " " + m + ":" + (sec < 10 ? "0" : "") + sec;
  }
  function scoreAt(g, t) {                                   // the score just after a moment
    var f = g.flow || [], h = 0, a = 0;
    for (var i = 0; i < f.length; i++) { if (f[i][0] > t + 1) break; h = f[i][1]; a = f[i][2]; }
    return { h: h, a: a };
  }

  // ------------------------------------------------------------ a play: your clip, or a replay drawn on the court
  function playScene(c, u, d, k, X) {
    var s = k.shot, team = X.team, col = X.col, clip = X.clips[k.n];
    background(c);
    if (clip && clip.readyState >= 2) {                     // your clip, filling the frame
      var vw = clip.videoWidth, vh = clip.videoHeight, sc = Math.max(W / vw, H / vh);
      c.drawImage(clip, (W - vw * sc) / 2, (H - vh * sc) / 2, vw * sc, vh * sc);
      c.fillStyle = "rgba(0,0,0,.18)"; c.fillRect(0, 0, W, H);
    } else {
      // the replay: the floor in perspective, the shooter at his spot, the pass (if there was one), the ball to the rim
      c.save();
      var cx = W / 2, top = 330, bottom = 1060, k2 = function (X0, Y0) {            // (court feet -> the picture: behind the shooter, the basket far away)
        var depth = cl(1 - (Y0 + 60) / 530), yy = bottom - (bottom - top) * Math.pow(depth, 0.85), wid = 1 - 0.45 * depth;
        return [cx + X0 * 1.25 * wid, yy];
      };
      // the floor
      var fl = c.createLinearGradient(0, top, 0, bottom); fl.addColorStop(0, "#2a1d12"); fl.addColorStop(1, "#5a3c22");
      c.beginPath(); var q1 = k2(-250, -60), q2 = k2(250, -60), q3 = k2(250, 470), q4 = k2(-250, 470);
      c.moveTo(q1[0], q1[1]); c.lineTo(q2[0], q2[1]); c.lineTo(q3[0], q3[1]); c.lineTo(q4[0], q4[1]); c.closePath(); c.fillStyle = fl; c.fill();
      c.strokeStyle = "rgba(255,255,255,.55)"; c.lineWidth = 3;
      var line = function (pts) { c.beginPath(); pts.forEach(function (p, i) { var q = k2(p[0], p[1]); if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); c.stroke(); };
      line([[-80, 0], [-80, 190], [80, 190], [80, 0]]);
      var arc = []; for (var a = -0.385; a <= Math.PI + 0.385; a += 0.08) arc.push([Math.cos(a) * 237.5, 52.5 + Math.sin(a) * 237.5]);
      line([[-220, 0], [-220, 52.5]].concat(arc.reverse()).concat([[220, 52.5], [220, 0]]));
      // the basket
      var rim = k2(0, 52.5), board = k2(0, 40);
      c.fillStyle = "rgba(255,255,255,.85)"; c.fillRect(board[0] - 46, board[1] - 120, 92, 62);
      c.strokeStyle = "#e8573a"; c.lineWidth = 4; c.beginPath(); c.ellipse(rim[0], rim[1] - 62, 20, 6, 0, 0, Math.PI * 2); c.stroke();
      // the shooter
      var sp = k2(s[3], s[4]), pr = ease(u / (d * 0.55)), ball, passer = k.pass;
      if (passer && pr < 0.35) {
        var pp = k2(passer[0], passer[1]), f0 = pr / 0.35;
        ball = [pp[0] + (sp[0] - pp[0]) * f0, pp[1] + (sp[1] - pp[1]) * f0 - 30];
        c.fillStyle = "rgba(220,224,230,.9)"; c.beginPath(); c.arc(pp[0], pp[1] - 26, 16, 0, Math.PI * 2); c.fill();
        c.setLineDash([10, 10]); c.strokeStyle = "rgba(220,224,230,.8)"; c.lineWidth = 3; c.beginPath(); c.moveTo(pp[0], pp[1] - 30); c.lineTo(sp[0], sp[1] - 30); c.stroke(); c.setLineDash([]);
      } else {
        var f1 = passer ? (pr - 0.35) / 0.65 : pr, hx = sp[0] + (rim[0] - sp[0]) * f1, hy = sp[1] - 60 + (rim[1] - 62 - sp[1] + 60) * f1 - Math.sin(f1 * Math.PI) * 260;
        ball = [hx, hy];
        c.strokeStyle = "rgba(245,211,112,.6)"; c.lineWidth = 3; c.beginPath();
        for (var j = 0; j <= 20; j++) { var ff = f1 * j / 20; var xx = sp[0] + (rim[0] - sp[0]) * ff, yy2 = sp[1] - 60 + (rim[1] - 62 - sp[1] + 60) * ff - Math.sin(ff * Math.PI) * 260; if (j) c.lineTo(xx, yy2); else c.moveTo(xx, yy2); }
        c.stroke();
      }
      c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 22; c.beginPath(); c.ellipse(sp[0], sp[1], 46, 14, 0, 0, Math.PI * 2); c.fill(); c.shadowBlur = 0;
      if (X.pics.head) { c.save(); c.beginPath(); c.arc(sp[0], sp[1] - 64, 46, 0, Math.PI * 2); c.clip(); var hw = 120, hh = hw * X.pics.head.height / X.pics.head.width; c.drawImage(X.pics.head, sp[0] - hw / 2, sp[1] - 110, hw, hh); c.restore(); c.lineWidth = 4; c.strokeStyle = goldGrad(c, sp[0] - 46, 0, sp[0] + 46, 0); c.beginPath(); c.arc(sp[0], sp[1] - 64, 46, 0, Math.PI * 2); c.stroke(); }
      c.fillStyle = "#e7792f"; c.beginPath(); c.arc(ball[0], ball[1], 13, 0, Math.PI * 2); c.fill(); c.strokeStyle = "#2a1305"; c.lineWidth = 2; c.stroke();
      if (pr >= 0.98 && s[5]) {                              // in: the net flashes
        var fl2 = cl((u - d * 0.55) / 0.4); c.globalAlpha = 1 - fl2; c.strokeStyle = GOLD; c.lineWidth = 6; c.beginPath(); c.arc(rim[0], rim[1] - 62, 24 + 60 * fl2, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1;
      }
      c.restore();
      spaced(c, "PLAY REPLAY", W / 2, 300, 13, "rgba(245,211,112,.7)", 4);
    }
    // what it was: the play, the clock -- and the score bug at the foot, as on TV
    var ft = Math.round(dist(s[3], s[4])), kind = s[6] === 3 ? "3PT" : ft <= 4 ? "AT THE RIM" : "2PT";
    var a2 = ease(u / 0.4);
    c.save(); c.globalAlpha = a2;
    rr(c, 40, 1090, W - 80, 64, 12); c.fillStyle = "rgba(10,10,12,.85)"; c.fill(); c.lineWidth = 2; c.strokeStyle = col; c.stroke();
    text(c, X.last.toUpperCase() + "  ·  " + kind + (s[6] === 3 || ft > 4 ? "  " + ft + " FT" : "") + (k.pass ? "  ·  " + k.passName : "") + (k.label ? "  ·  " + k.label : ""), W / 2, 1132, 24, "#fff", 800);
    var sc2 = scoreAt(X.g, s[0]), g = X.g;
    rr(c, 70, 1172, W - 140, 52, 8); c.fillStyle = "#101013"; c.fill();
    text(c, g.away.tri + " " + sc2.a, 200, 1207, 26, "#fff", 900); text(c, g.home.tri + " " + sc2.h, W - 200, 1207, 26, "#fff", 900);
    text(c, clockOf(g, s), W / 2, 1207, 22, GOLD, 800);
    c.restore();
  }

  // ------------------------------------------------------------ the scenes
  function plan(g, who, pics, sea, rad, clips) {
    var side = who.side, team = g[side], opp = g[side === "home" ? "away" : "home"], col = team.color && /^#/.test(team.color) ? team.color : GOLD2;
    var pid = String(who.id), k = playsOf(g, pid), byId = {}; (g.players || []).forEach(function (p) { byId[String(p.id)] = p; });
    var last = String(who.short || who.name).split(" ").slice(-1)[0];
    var lastOf = function (id) { var p = byId[String(id)]; return p ? String(p.short || p.name || "").split(" ").slice(-1)[0] : ""; };
    // his plays, picked: the best (late and big), a pass, a scoring play, more plays, the clutch one, one in the circle
    var score = function (s) { return (s[6] === 3 ? 3 : 2) + ((s[7] || 0) >= 4 ? 3 : 0) + ((s[0] || 0) > 2580 ? 3 : 0) + (dist(s[3], s[4]) > 26 ? 1 : 0); };
    var makes = k.makes.slice().sort(function (a, b) { return score(b) - score(a); }), used = [];
    var take = function (f) { var x = makes.filter(function (s) { return used.indexOf(s) < 0 && (!f || f(s)); })[0] || makes.filter(function (s) { return !f || f(s); })[0] || makes[used.length % makes.length]; used.push(x); return x; };
    var best = take(), clutchShot = take(function (s) { return (s[7] || 0) >= 4; }), rimShot = take(function (s) { return dist(s[3], s[4]) < 8; }), circleShot = take(), more1 = take(), more2 = take(), more3 = take();
    var d0 = k.dimes[0], passPlay = { shot: [d0 ? (g.shots || []).filter(function (s) { return s[3] === d0[3] && s[4] === d0[4] && s[5]; })[0] || [0, d0[1], 0, d0[3], d0[4], 1, d0[5], 4] : best][0], pass: [ -60, 260 ], passName: d0 ? "DISHED TO " + lastOf(d0[1]).toUpperCase() : "" };
    if (d0) { passPlay.shot = passPlay.shot.slice(); }
    var P = function (shot, n, extra) { var o = { shot: shot, n: n }; for (var key in extra || {}) o[key] = extra[key]; return o; };
    var X = { g: g, team: team, col: col, clips: clips || [], pics: pics, last: last };
    // the season's shots (or the game's, if the season couldn't be reached)
    var seasonShots = sea && sea.shots && sea.shots.length ? sea.shots : k.shots.map(function (s) { return { x: s[3], y: s[4], made: s[5], v: s[6], per: s[7] }; });
    var seasonLabel = sea && sea.shots && sea.shots.length ? "SEASON" : "THIS GAME";
    var fgm = seasonShots.filter(function (s) { return s.made; }).length;
    var gameDate = new Date(g.when || g.date || Date.now());
    var S = [];
    var add = function (d, f) { S.push([d, f]); };
    // 1. the best play
    add(3.0, function (c, u, d) { playScene(c, u, d, P(best, 0, { label: (best[7] || 0) >= 4 ? "CLUTCH" : "BEST PLAY" }), X); });
    // 2. LIVE SHOT CHARTS: the player card over the season's shot chart, the play pointed out
    add(4.8, function (c, u, d) {
      background(c); var a = io(u, d);
      bigTitle(c, ["LIVE SHOT", "CHARTS"], 130, a);
      panel(c, 60, 210, W - 120, 210, a, "PLAYER CARD");
      c.save(); c.globalAlpha = a;
      if (pics.head) { var hw = 150, hh = hw * pics.head.height / pics.head.width; c.save(); rr(c, 84, 250, 150, 150, 12); c.clip(); c.drawImage(pics.head, 84, 250, hw, hh); c.restore(); }
      text(c, who.name, 256, 290, 32, "#fff", 800, "left", "'Playfair Display', Georgia, serif");
      if (pics.mine) c.drawImage(pics.mine, 256, 304, 26, 26);
      text(c, team.name || team.tri, 290, 326, 20, "#cfc9bf", 600, "left");
      var line = [[who.p.pts || 0, "PTS"], [who.p.reb || 0, "REB"], [who.p.ast || 0, "AST"]];
      line.forEach(function (x, i) { text(c, String(x[0]), 270 + i * 120, 384, 40, goldGrad(c, 0, 350, 0, 390), 900, "left"); text(c, x[1], 270 + i * 120, 404, 14, "#8D877D", 800, "left"); });
      c.restore();
      panel(c, 60, 450, W - 120, 560, a, seasonLabel + " SHOT CHART");
      var C = court(c, 90, 490, W - 180, a);
      c.save(); c.globalAlpha = a;
      var n = Math.floor(seasonShots.length * ease((u - 0.3) / 2.2));
      for (var i = 0; i < n; i++) { var s = seasonShots[i], q = C.P(s.x, s.y); c.beginPath(); c.arc(q[0], q[1], 4.5, 0, Math.PI * 2); if (s.made) { c.fillStyle = "rgba(245,211,112,.85)"; c.fill(); } else { c.strokeStyle = "rgba(220,90,90,.6)"; c.lineWidth = 1.5; c.stroke(); } }
      // the play, pointed out
      var hv = ease((u - 2.6) / 0.6);
      if (hv > 0) {
        var q2 = C.P(best[3], best[4]);
        c.lineWidth = 3; c.strokeStyle = "rgba(255,255,255," + hv + ")"; c.beginPath(); c.arc(q2[0], q2[1], 12 + 6 * Math.sin(u * 6), 0, Math.PI * 2); c.stroke();
        var bx = Math.min(W - 330, Math.max(80, q2[0] - 120)), by = q2[1] - 120;
        c.globalAlpha = a * hv; rr(c, bx, by, 250, 92, 10); c.fillStyle = "rgba(10,10,12,.95)"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 2; c.stroke();
        text(c, "Make · " + (best[6] === 3 ? "3PT" : "2PT") + ", " + Math.round(dist(best[3], best[4])) + " ft", bx + 14, by + 30, 18, GOLD, 800, "left");
        text(c, (team.score > opp.score ? "W " : "L ") + team.score + "-" + opp.score + " vs " + opp.tri, bx + 14, by + 56, 16, "#fff", 700, "left");
        text(c, clockOf(g, best), bx + 14, by + 78, 15, "#8D877D", 700, "left");
      }
      text(c, fgm + " / " + seasonShots.length + " FG", W / 2, 1060, 30, "#fff", 800);
      c.restore();
    });
    // 3. the app: the phone scrolling through the live windows, a play at the top
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      titlePill(c, "LIVE GAME ANALYTICS", 92, a);
      c.save(); c.globalAlpha = a;
      var pw = 420, ph = 1000, px = (W - pw) / 2, py = 140;
      rr(c, px - 10, py - 10, pw + 20, ph + 20, 64); c.fillStyle = "#1b1b1f"; c.fill(); c.lineWidth = 3; c.strokeStyle = goldGrad(c, px, py, px + pw, py + ph); c.stroke();
      rr(c, px, py, pw, ph, 56); c.save(); c.clip(); c.fillStyle = "#070707"; c.fillRect(px, py, pw, ph);
      // the play, at the top of the phone (a small replay)
      c.save(); c.beginPath(); c.rect(px, py + 50, pw, 300); c.clip(); c.translate(px, py + 50 - 330 * pw / W); c.scale(pw / W, pw / W);
      playScene(c, (u * 1.1) % 3, 3, P(more1, 1), X); c.restore();
      // the windows, scrolling up under it
      var off = ease((u - 0.6) / (d - 1.2)) * 900, wy = py + 380 - off;
      var wins = ["LIVE GAME", "SHOT CHART", "PLAYER CARD", "HOT HAND", "WIN PROBABILITY", "ASSIST WEB", "PLAY BY PLAY"];
      wins.forEach(function (nm, i) {
        var y = wy + i * 250; if (y > py + ph || y + 230 < py + 360) return;
        rr(c, px + 16, y, pw - 32, 230, 14); c.fillStyle = "#101012"; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "rgba(245,211,112,.55)"; c.stroke();
        spaced(c, nm, px + 30, y + 26, 11, GOLD, 2, "left");
        if (i === 0) { text(c, g.away.tri + " " + g.away.score, px + 40, y + 100, 34, "#fff", 900, "left"); text(c, g.home.tri + " " + g.home.score, px + pw - 40, y + 100, 34, "#fff", 900, "right"); text(c, g.final ? "FINAL" : "LIVE", px + pw / 2, y + 100, 16, GOLD, 800); }
        else if (i === 1 || i === 3) { var C2 = court(c, px + 90, y + 40, pw - 180, 1); k.shots.forEach(function (s) { var q = C2.P(s[3], s[4]); c.beginPath(); c.arc(q[0], q[1], 4, 0, Math.PI * 2); if (s[5]) { c.fillStyle = GOLD; c.fill(); } else { c.strokeStyle = "rgba(220,90,90,.7)"; c.lineWidth = 1.5; c.stroke(); } }); }
        else if (i === 2) { text(c, who.name, px + 40, y + 80, 22, "#fff", 800, "left"); [[who.p.pts, "PTS"], [who.p.reb, "REB"], [who.p.ast, "AST"]].forEach(function (x, j) { text(c, String(x[0] || 0), px + 50 + j * 110, y + 150, 34, GOLD, 900, "left"); text(c, x[1], px + 50 + j * 110, y + 172, 12, "#8D877D", 800, "left"); }); }
        else if (i === 4) { var fl = g.flow || []; c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); fl.forEach(function (f, j) { var x = px + 30 + (pw - 60) * j / Math.max(1, fl.length - 1), yy = y + 130 - (side === "home" ? f[1] - f[2] : f[2] - f[1]) * 3; if (j) c.lineTo(x, yy); else c.moveTo(x, yy); }); c.stroke(); }
        else if (i === 5) { k.dimes.slice(0, 5).forEach(function (dm, j) { var ang = j / 5 * Math.PI * 2, x = px + pw / 2 + Math.cos(ang) * 80, yy = y + 130 + Math.sin(ang) * 70; c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(px + pw / 2, y + 130); c.lineTo(x, yy); c.stroke(); c.beginPath(); c.arc(x, yy, 14, 0, Math.PI * 2); c.fillStyle = "#222"; c.fill(); text(c, lastOf(dm[1]).slice(0, 8), x, yy + 32, 12, "#cfc9bf", 700); }); }
        else { (g.pbp || []).slice(-5).forEach(function (pl, j) { text(c, String(pl[3]).slice(0, 34), px + 34, y + 70 + j * 32, 14, "#cfc9bf", 600, "left"); }); }
      });
      c.restore(); c.restore();
    });
    // 4. LIVE TRACKING PASSING WEBS: a passing play
    add(2.9, function (c, u, d) { playScene(c, u, d, P(passPlay.shot, 2, { pass: passPlay.pass, passName: passPlay.passName }), X); bigTitle(c, ["LIVE TRACKING", "PASSING WEBS"], 150, io(u, d)); });
    // 5. his passing web for the season
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      bigTitle(c, ["LIVE TRACKING", "PASSING WEBS"], 150, a);
      panel(c, 60, 260, W - 120, 800, a, (sea && sea.passTo && sea.passTo.length ? "SEASON" : "THIS GAME") + " PASSING WEB");
      c.save(); c.globalAlpha = a;
      var cx = W / 2, cy = 660, list = sea && sea.passTo && sea.passTo.length ? sea.passTo.map(function (x) { return { name: String(x.name || "").split(",")[0], n: x.n, ast: x.ast }; })
        : (function () { var m = {}; k.dimes.forEach(function (dm) { var nm = lastOf(dm[1]); m[nm] = (m[nm] || 0) + 1; }); return Object.keys(m).map(function (nm) { return { name: nm, n: m[nm], ast: m[nm] }; }); })();
      var mx = list.reduce(function (m, x) { return Math.max(m, x.n); }, 1);
      list.forEach(function (x, i) {
        var ang = -Math.PI / 2 + i / Math.max(1, list.length) * Math.PI * 2, R = 250, nx = cx + Math.cos(ang) * R, ny = cy + Math.sin(ang) * R, gr = ease((u - 0.3 - i * 0.15) / 0.7);
        c.strokeStyle = "rgba(90,170,255,.85)"; c.lineWidth = 2 + 10 * x.n / mx;
        c.beginPath(); c.moveTo(cx, cy); c.quadraticCurveTo((cx + nx) / 2 + 40, (cy + ny) / 2 - 40, cx + (nx - cx) * gr, cy + (ny - cy) * gr); c.stroke();
        c.beginPath(); c.arc(nx, ny, 30, 0, Math.PI * 2); c.fillStyle = "#16151a"; c.fill(); c.lineWidth = 2; c.strokeStyle = goldGrad(c, nx - 30, ny - 30, nx + 30, ny + 30); c.stroke();
        text(c, String(x.n), nx, ny + 7, 20, GOLD, 900);
        text(c, String(x.name).split(" ").slice(-1)[0], nx, ny + 54, 18, "#fff", 700);
      });
      c.beginPath(); c.arc(cx, cy, 70, 0, Math.PI * 2); c.fillStyle = "#1a181e"; c.fill(); c.lineWidth = 4; c.strokeStyle = goldGrad(c, cx - 70, cy - 70, cx + 70, cy + 70); c.stroke();
      if (pics.head) { c.save(); c.beginPath(); c.arc(cx, cy, 66, 0, Math.PI * 2); c.clip(); var hw = 180, hh = hw * pics.head.height / pics.head.width; c.drawImage(pics.head, cx - hw / 2, cy - hh * 0.4, hw, hh); c.restore(); }
      text(c, "Thicker line = more passes · the number: passes to him", W / 2, 1030, 17, "#8D877D", 600);
      c.restore();
    });
    // 6. a scoring play, then the heat map and the hex chart, the area pointed out on both
    add(3.0, function (c, u, d) { playScene(c, u, d, P(rimShot, 3, { label: "SCORES" }), X); bigTitle(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 150, io(u, d)); });
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      bigTitle(c, ["SHOT CHARTS FOR", "EVERY PLAYER"], 130, a);
      // heat map
      panel(c, 60, 200, W - 120, 470, a, "HEAT MAP");
      var C = court(c, 110, 240, W - 220, a);
      c.save(); c.globalAlpha = a * 0.9; c.globalCompositeOperation = "lighter";
      seasonShots.forEach(function (s) { var q = C.P(s.x, s.y), gr = c.createRadialGradient(q[0], q[1], 0, q[0], q[1], 26); gr.addColorStop(0, s.made ? "rgba(255,120,40,.22)" : "rgba(255,60,40,.1)"); gr.addColorStop(1, "rgba(255,60,40,0)"); c.fillStyle = gr; c.fillRect(q[0] - 26, q[1] - 26, 52, 52); });
      c.restore();
      // hex chart
      panel(c, 60, 700, W - 120, 470, a, "HEX SHOT CHART");
      var C2 = court(c, 110, 740, W - 220, a), hexR = 15, bins = {};
      seasonShots.forEach(function (s) { var q = C2.P(s.x, s.y), col2 = Math.round((q[0]) / (hexR * 1.5)), row = Math.round((q[1] - (col2 % 2) * hexR * 0.866) / (hexR * 1.732)), key = col2 + "," + row; (bins[key] = bins[key] || { c: col2, r: row, n: 0, m: 0 }).n++; if (s.made) bins[key].m++; });
      c.save(); c.globalAlpha = a;
      Object.keys(bins).forEach(function (key) {
        var b = bins[key], hx = b.c * hexR * 1.5, hy = b.r * hexR * 1.732 + (b.c % 2) * hexR * 0.866, pct = b.m / b.n, sz = hexR * Math.min(1, 0.45 + b.n / 8);
        c.beginPath(); for (var i = 0; i < 6; i++) { var an = Math.PI / 3 * i; c.lineTo(hx + sz * Math.cos(an), hy + sz * Math.sin(an)); } c.closePath();
        c.fillStyle = pct > 0.55 ? "#F5D370" : pct > 0.4 ? "#c9a24a" : pct > 0.25 ? "#7a6a8a" : "#3a4a8a"; c.fill();
      });
      // the score's area, pointed out on both
      var hv = ease((u - 2.4) / 0.6);
      if (hv > 0) [C, C2].forEach(function (CC, j) {
        var q = CC.P(rimShot[3], rimShot[4]); c.strokeStyle = "rgba(255,255,255," + hv + ")"; c.lineWidth = 3; c.beginPath(); c.arc(q[0], q[1], 30, 0, Math.PI * 2); c.stroke();
        var zone = seasonShots.filter(function (s) { return Math.hypot(s.x - rimShot[3], s.y - rimShot[4]) < 50; }), zm = zone.filter(function (s) { return s.made; }).length;
        rr(c, q[0] + 36, q[1] - 70, 200, 56, 8); c.fillStyle = "rgba(10,10,12,.95)"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 1.5; c.stroke();
        text(c, zm + "/" + zone.length + " here", q[0] + 50, q[1] - 46, 18, GOLD, 800, "left");
        text(c, Math.round(100 * zm / Math.max(1, zone.length)) + "% FG", q[0] + 50, q[1] - 24, 15, "#fff", 700, "left");
      });
      c.restore();
    });
    // 7. a play, then the trend line and the calendar heat map, this game's date pointed out on both
    add(3.0, function (c, u, d) { playScene(c, u, d, P(more2, 4), X); bigTitle(c, ["TRACK ALL OF THE", "BEST GAMES"], 150, io(u, d)); });
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      bigTitle(c, ["TRACK ALL OF THE", "BEST GAMES"], 130, a);
      var log = sea && sea.log && sea.log.length ? sea.log : [{ date: gameDate, pts: who.p.pts || 0 }];
      panel(c, 60, 200, W - 120, 430, a, "SEASON TREND · POINTS");
      c.save(); c.globalAlpha = a;
      var mx = log.reduce(function (m, x) { return Math.max(m, x.pts); }, 10), x0 = 100, x1 = W - 100, y0 = 580, y1 = 270, upto = ease((u - 0.3) / 2) * log.length;
      c.strokeStyle = "rgba(255,255,255,.12)"; c.lineWidth = 1; [0.25, 0.5, 0.75, 1].forEach(function (f) { var y = y0 - (y0 - y1) * f; c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); text(c, String(Math.round(mx * f)), x0 - 12, y + 5, 13, "#8D877D", 700, "right"); });
      c.strokeStyle = GOLD; c.lineWidth = 3; c.beginPath();
      var px2 = function (i) { return x0 + (x1 - x0) * i / Math.max(1, log.length - 1); }, py2 = function (v) { return y0 - (y0 - y1) * v / mx; };
      log.forEach(function (x, i) { if (i > upto) return; if (i) c.lineTo(px2(i), py2(x.pts)); else c.moveTo(px2(i), py2(x.pts)); }); c.stroke();
      var gi = log.length - 1; log.forEach(function (x, i) { if (Math.abs(x.date - gameDate) < 36 * 3600e3) gi = i; });
      var hv = ease((u - 2.4) / 0.5);
      if (hv > 0) { var qx = px2(gi), qy = py2(log[gi].pts); c.globalAlpha = a * hv; c.fillStyle = "#fff"; c.beginPath(); c.arc(qx, qy, 8, 0, Math.PI * 2); c.fill(); rr(c, Math.min(x1 - 180, qx - 90), qy - 70, 180, 50, 8); c.fillStyle = "rgba(10,10,12,.95)"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 1.5; c.stroke(); text(c, log[gi].pts + " PTS · " + (gameDate.getMonth() + 1) + "/" + gameDate.getDate(), Math.min(x1 - 90, qx), qy - 38, 17, GOLD, 800); }
      c.restore();
      // the calendar: every day of the season so far, his points that night
      panel(c, 60, 660, W - 120, 500, a, "CALENDAR HEAT MAP");
      c.save(); c.globalAlpha = a;
      var start = log.length ? new Date(log[0].date) : new Date(gameDate.getTime() - 60 * 864e5); start.setDate(start.getDate() - start.getDay());
      var byDay = {}; log.forEach(function (x) { byDay[x.date.toDateString()] = x.pts; });
      var cs = 34, gx = 110, gy = 720;
      ["S", "M", "T", "W", "T", "F", "S"].forEach(function (dn, i) { text(c, dn, gx - 22, gy + i * (cs + 4) + 22, 13, "#8D877D", 700); });
      for (var w = 0; w < 13; w++) for (var dd = 0; dd < 7; dd++) {
        var day = new Date(start.getTime() + (w * 7 + dd) * 864e5); if (day > gameDate && day.toDateString() !== gameDate.toDateString()) continue;
        var v = byDay[day.toDateString()], xx = gx + w * (cs + 4), yy = gy + dd * (cs + 4);
        rr(c, xx, yy, cs, cs, 6); c.fillStyle = v == null ? "rgba(255,255,255,.04)" : "rgba(245,211,112," + (0.15 + 0.85 * v / mx) + ")"; c.fill();
        if (day.toDateString() === gameDate.toDateString() && hv > 0) { c.lineWidth = 3; c.strokeStyle = "rgba(255,255,255," + hv + ")"; c.stroke(); }
      }
      c.restore();
    });
    // 8. INCLUDING CLUTCH GAMES: a clutch play, then the clutch clock and the archetype radar
    add(2.9, function (c, u, d) { playScene(c, u, d, P(clutchShot, 5, { label: "CLUTCH" }), X); bigTitle(c, ["INCLUDING CLUTCH", "GAMES"], 150, io(u, d)); });
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      bigTitle(c, ["INCLUDING CLUTCH", "GAMES"], 130, a);
      panel(c, 60, 200, W - 120, 470, a, "CLUTCH IMPACT CLOCK · LAST 5 MINUTES");
      c.save(); c.globalAlpha = a;
      var cx = W / 2, cy = 450, R = 170, late = seasonShots.filter(function (s) { return (s.per || 0) >= 4 && (s.min == null || s.min < 5); });
      c.lineWidth = 3; c.strokeStyle = goldGrad(c, cx - R, cy - R, cx + R, cy + R); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
      for (var m = 0; m < 5; m++) { var an = -Math.PI / 2 + m / 5 * Math.PI * 2; text(c, (5 - m) + ":00", cx + Math.cos(an) * (R + 26), cy + Math.sin(an) * (R + 26) + 5, 13, "#8D877D", 700); }
      var shown = Math.floor(late.length * ease((u - 0.3) / 1.8));
      late.slice(0, shown).forEach(function (s, i) {
        var left = s.min != null ? s.min * 60 + (s.sec || 0) : (i * 37) % 300, an = -Math.PI / 2 + (1 - left / 300) * Math.PI * 2, rr2 = R * (0.35 + 0.6 * ((i * 0.618) % 1));
        c.beginPath(); c.arc(cx + Math.cos(an) * rr2, cy + Math.sin(an) * rr2, 7, 0, Math.PI * 2);
        if (s.made) { c.fillStyle = GOLD; c.fill(); } else { c.strokeStyle = "rgba(220,90,90,.8)"; c.lineWidth = 2; c.stroke(); }
      });
      var lm = late.filter(function (s) { return s.made; }).length;
      text(c, lm + "/" + late.length, cx, cy + 10, 40, "#fff", 900); text(c, "FG IN CRUNCH TIME", cx, cy + 36, 13, "#8D877D", 800);
      c.restore();
      panel(c, 60, 700, W - 120, 470, a, "ARCHETYPE RADAR");
      c.save(); c.globalAlpha = a;
      var ax = rad || [["SCORING", 0.5], ["PLAYMAKING", 0.5], ["REBOUNDING", 0.5], ["DEFENSE", 0.5], ["EFFICIENCY", 0.5], ["MINUTES", 0.5]];
      var rcx = W / 2, rcy = 950, RR = 150, gr2 = ease((u - 0.6) / 1.4);
      [0.33, 0.66, 1].forEach(function (f) { c.beginPath(); ax.forEach(function (x, i) { var an = -Math.PI / 2 + i / ax.length * Math.PI * 2; c.lineTo(rcx + Math.cos(an) * RR * f, rcy + Math.sin(an) * RR * f); }); c.closePath(); c.strokeStyle = "rgba(255,255,255,.14)"; c.lineWidth = 1; c.stroke(); });
      c.beginPath(); ax.forEach(function (x, i) { var an = -Math.PI / 2 + i / ax.length * Math.PI * 2, v = Math.max(0.08, x[1]) * gr2; c.lineTo(rcx + Math.cos(an) * RR * v, rcy + Math.sin(an) * RR * v); }); c.closePath();
      c.fillStyle = "rgba(76,214,120,.35)"; c.fill(); c.strokeStyle = "#4cd678"; c.lineWidth = 3; c.stroke();
      ax.forEach(function (x, i) { var an = -Math.PI / 2 + i / ax.length * Math.PI * 2; text(c, x[0], rcx + Math.cos(an) * (RR + 34), rcy + Math.sin(an) * (RR + 30) + 5, 13, "#cfc9bf", 800); });
      c.restore();
    });
    // 9. SEARCH BY CRITERIA: a circle drawn round one of his spots, then a play from inside it
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      c.save(); c.globalAlpha = a;
      text(c, "Search by Criteria", 80, 170, 44, "#fff", 700, "left", "'Playfair Display', Georgia, serif");
      text(c, "Circle an area of the court: every player's shots in it", 80, 210, 18, "#8D877D", 600, "left");
      c.restore();
      panel(c, 60, 250, W - 120, 800, a, "SHOTS BY AREA");
      var C = court(c, 100, 330, W - 200, a), q = C.P(circleShot[3], circleShot[4]), R = 60, dr = ease((u - 0.6) / 1.4);
      c.save(); c.globalAlpha = a;
      seasonShots.forEach(function (s) { var p2 = C.P(s.x, s.y); c.beginPath(); c.arc(p2[0], p2[1], 4, 0, Math.PI * 2); c.fillStyle = s.made ? "rgba(245,211,112,.5)" : "rgba(220,90,90,.35)"; c.fill(); });
      c.setLineDash([12, 8]); c.lineWidth = 4; c.strokeStyle = GOLD; c.beginPath(); c.arc(q[0], q[1], R, -Math.PI / 2, -Math.PI / 2 + dr * Math.PI * 2); c.stroke(); c.setLineDash([]);
      if (dr > 0.95) {
        var ins = seasonShots.filter(function (s) { var p2 = C.P(s.x, s.y); return Math.hypot(p2[0] - q[0], p2[1] - q[1]) < R; }), im = ins.filter(function (s) { return s.made; }).length;
        ins.forEach(function (s) { var p2 = C.P(s.x, s.y); c.beginPath(); c.arc(p2[0], p2[1], 6, 0, Math.PI * 2); c.fillStyle = s.made ? GOLD : "#e05a5a"; c.fill(); });
        rr(c, 120, 920, W - 240, 90, 12); c.fillStyle = "rgba(10,10,12,.95)"; c.fill(); c.strokeStyle = GOLD; c.lineWidth = 2; c.stroke();
        text(c, who.name, 140, 955, 22, "#fff", 800, "left"); text(c, im + "/" + ins.length + " · " + Math.round(100 * im / Math.max(1, ins.length)) + "% FG in this circle", 140, 988, 18, GOLD, 700, "left");
      }
      c.restore();
    });
    add(3.0, function (c, u, d) { playScene(c, u, d, P(circleShot, 6, { label: "FROM THE CIRCLE" }), X); });
    // 10. the two-man lineups (the team's top eight), a play, then the three- to five-man lineups
    var l2 = sea && sea.l2 && sea.l2.length ? sea.l2 : null;
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      titlePill(c, "TWO-MAN LINEUPS", 110, a);
      panel(c, 60, 150, W - 120, 940, a, (team.name || team.tri).toUpperCase() + " · TOP 8");
      c.save(); c.globalAlpha = a;
      var mins = {}, nameList;
      if (l2) { l2.forEach(function (x) { x.names.forEach(function (n) { mins[n] = (mins[n] || 0) + x.min; }); }); nameList = Object.keys(mins).sort(function (p, q) { return mins[q] - mins[p]; }).slice(0, 8); }
      else nameList = (g.players || []).filter(function (p) { return p.team === side; }).sort(function (p, q) { return (q.min || 0) - (p.min || 0); }).slice(0, 8).map(function (p) { return p.short || p.name; });
      var cx = W / 2, cy = 620, R = 300, pos = {};
      nameList.forEach(function (n, i) { var an = -Math.PI / 2 + i / nameList.length * Math.PI * 2; pos[n] = [cx + Math.cos(an) * R, cy + Math.sin(an) * R]; });
      var gr = ease((u - 0.3) / 1.6);
      (l2 || []).forEach(function (x) {
        var p1 = pos[x.names[0]], p2 = pos[x.names[1]]; if (!p1 || !p2) return;
        var net = x.pm / Math.max(1, x.min) * 48; c.strokeStyle = net >= 0 ? "rgba(76,214,120," + Math.min(0.9, 0.2 + Math.abs(net) / 20) + ")" : "rgba(224,90,90," + Math.min(0.9, 0.2 + Math.abs(net) / 20) + ")";
        c.lineWidth = 1 + Math.min(8, x.min / 80); c.beginPath(); c.moveTo(p1[0], p1[1]); c.lineTo(p1[0] + (p2[0] - p1[0]) * gr, p1[1] + (p2[1] - p1[1]) * gr); c.stroke();
      });
      nameList.forEach(function (n) { var p = pos[n]; c.beginPath(); c.arc(p[0], p[1], 34, 0, Math.PI * 2); c.fillStyle = "#16151a"; c.fill(); c.lineWidth = 2; c.strokeStyle = goldGrad(c, p[0] - 34, 0, p[0] + 34, 0); c.stroke(); text(c, String(n).split(" ").slice(-1)[0], p[0], p[1] + 58, 16, "#fff", 700); text(c, String(n).split(" ")[0].slice(0, 2), p[0], p[1] + 7, 18, GOLD, 800); });
      text(c, "Green: the pair outscores teams together · red: outscored", W / 2, 1060, 16, "#8D877D", 600);
      c.restore();
    });
    add(2.9, function (c, u, d) { playScene(c, u, d, P(more3, 7), X); });
    add(4.0, function (c, u, d) {
      background(c); var a = io(u, d);
      titlePill(c, "THREE, FOUR & FIVE-MAN LINEUPS", 110, a);
      var groups = [["3-MAN", sea && sea.l3], ["5-MAN", sea && sea.l5]];
      groups.forEach(function (gg, gi) {
        var y0 = 160 + gi * 500; panel(c, 60, y0, W - 120, 470, a, gg[0] + " LINEUPS · BEST BY +/-");
        c.save(); c.globalAlpha = a;
        var list = (gg[1] || []).filter(function (x) { return x.min >= 20; }).sort(function (p, q) { return q.pm - p.pm; }).slice(0, 5);
        if (!list.length) text(c, "Season lineups load from the NBA's stats", W / 2, y0 + 240, 18, "#8D877D", 600);
        list.forEach(function (x, i) {
          var y = y0 + 70 + i * 80, sh = ease((u - 0.3 - i * 0.15 - gi * 0.4) / 0.5);
          c.globalAlpha = a * sh; rr(c, 84, y, W - 168, 66, 10); c.fillStyle = "rgba(255,255,255,.04)"; c.fill();
          text(c, x.names.map(function (n) { return n.split(" ").slice(-1)[0]; }).join(" · "), 104, y + 30, 17, "#fff", 700, "left");
          text(c, Math.round(x.min) + " MIN", 104, y + 54, 13, "#8D877D", 700, "left");
          text(c, (x.pm > 0 ? "+" : "") + x.pm, W - 104, y + 42, 28, x.pm >= 0 ? "#4cd678" : "#e05a5a", 900, "right");
        });
        c.restore();
      });
    });
    // 11. AND SO MUCH MORE
    add(2.6, function (c, u, d) {
      background(c); var a = io(u, d);
      c.save(); c.globalAlpha = a * 0.35;
      ["FRONT OFFICE", "CBA GUIDE", "PLAYER RATINGS", "DRAFT", "CONTRACTS", "STANDINGS"].forEach(function (s, i) { var x = 70 + (i % 2) * 300, y = 220 + Math.floor(i / 2) * 330 - u * 40; rr(c, x, y, 280, 300, 14); c.fillStyle = "#101012"; c.fill(); c.strokeStyle = "rgba(245,211,112,.5)"; c.stroke(); spaced(c, s, x + 140, y + 160, 15, GOLD, 2); });
      c.restore();
      bigTitle(c, ["AND SO MUCH", "MORE"], 640, a);
    });
    // 12. the end card: the logo, the site, the Instagram, and the app (App Store and Google Play)
    add(4.0, function (c, u, d) {
      background(c); var a = ease(u / 0.6);
      c.save(); c.globalAlpha = a;
      if (pics.logo) { var lw = 360 * (0.94 + 0.06 * a); c.shadowColor = "rgba(245,211,112,.55)"; c.shadowBlur = 40; c.drawImage(pics.logo, (W - lw) / 2, 230, lw, lw); c.shadowBlur = 0; }
      text(c, "bradley-analytics.com", W / 2, 700, 30, "#fff", 700);
      text(c, "@bradleyanalytics", W / 2, 746, 26, GOLD, 700);
      var b = ease((u - 0.9) / 0.6); c.globalAlpha = a * b;
      spaced(c, "NOW AVAILABLE ON", W / 2, 860, 18, "#cfc9bf", 4);
      [["App Store", "Download on the"], ["Google Play", "GET IT ON"]].forEach(function (st, i) {
        var x = W / 2 - 290 + i * 300, y = 890; rr(c, x, y, 280, 84, 16); c.fillStyle = "#000"; c.fill(); c.lineWidth = 2; c.strokeStyle = "rgba(255,255,255,.75)"; c.stroke();
        text(c, st[1], x + 150, y + 32, 14, "#fff", 600); text(c, st[0], x + 150, y + 66, 30, "#fff", 800);
        c.fillStyle = "#fff"; if (i === 0) { c.beginPath(); c.arc(x + 40, y + 46, 16, 0, Math.PI * 2); c.fill(); } else { c.beginPath(); c.moveTo(x + 26, y + 24); c.lineTo(x + 58, y + 44); c.lineTo(x + 26, y + 64); c.closePath(); c.fill(); }
      });
      c.restore();
    });
    var total = S.reduce(function (s2, x) { return s2 + x[0]; }, 0), starts = [], acc = 0; S.forEach(function (x) { starts.push(acc); acc += x[0]; });
    // which clip plays when (your clips, scene by scene)
    var clipAt = {}; S.forEach(function (x, i) { clipAt[i] = starts[i]; });
    function frame(c, t) {
      t = Math.max(0, Math.min(total - 0.001, t));
      for (var i = S.length - 1; i >= 0; i--) if (t >= starts[i]) { S[i][1](c, t - starts[i], S[i][0]); break; }
    }
    frame.total = total; frame.starts = starts;
    return frame;
  }

  // ------------------------------------------------------------ making the video
  // fast: drawn frame by frame and encoded to MP4 (WebCodecs), far faster than real time
  function encodeFast(draw, onProgress) {
    if (!window.VideoEncoder || !window.VideoFrame) return Promise.reject(new Error("no encoder"));
    return script("/assets/vendor/mp4-muxer.js?v=1", function () { return !!window.Mp4Muxer; }).then(function () {
      var cfg = { codec: "avc1.4d0028", width: W, height: H, bitrate: 4e6, framerate: FPS, avc: { format: "avc" } };
      return VideoEncoder.isConfigSupported(cfg).then(function (sup) {
        if (!sup || !sup.supported) throw new Error("no h264");
        var target = new Mp4Muxer.ArrayBufferTarget(), mux = new Mp4Muxer.Muxer({ target: target, video: { codec: "avc", width: W, height: H }, fastStart: "in-memory" });
        var err = null, enc = new VideoEncoder({ output: function (ch, meta) { mux.addVideoChunk(ch, meta); }, error: function (e) { err = e; } });
        enc.configure(cfg);
        var cv = document.createElement("canvas"); cv.width = W; cv.height = H; var c = cv.getContext("2d");
        var n = Math.round(draw.total * FPS), i = 0;
        return new Promise(function (res, rej) {
          (function step() {
            if (err) return rej(err);
            var until = performance.now() + 24;                 // (a few frames at a time: the page stays responsive)
            while (i < n && performance.now() < until && enc.encodeQueueSize < 6) {
              draw(c, i / FPS);
              var vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
              enc.encode(vf, { keyFrame: i % 60 === 0 }); vf.close(); i++;
            }
            onProgress(i / n);
            if (i < n) return setTimeout(step, 0);
            enc.flush().then(function () { mux.finalize(); res(new Blob([target.buffer], { type: "video/mp4" })); }, rej);
          })();
        });
      });
    });
  }
  // real time: recorded as it plays (your own clips have to play; or a browser that can't encode itself)
  function record(draw, onProgress, clips) {
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d"), DUR = draw.total;
    var types = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
    var type = types.filter(function (t) { return window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0];
    if (!type) return Promise.reject(new Error("This browser can't make videos. Try Chrome, Edge or Safari."));
    var stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4e6 }), chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    return new Promise(function (res, rej) {
      rec.onstop = function () { res(new Blob(chunks, { type: type.split(";")[0] })); };
      rec.onerror = function (e) { rej(e.error || new Error("Recording failed.")); };
      draw(c, 0); rec.start(500);
      var t0 = performance.now(), playing = {};
      (function tick() {
        var t = (performance.now() - t0) / 1000;
        // (your clips start as their play does)
        (clips || []).forEach(function (v, k) { if (!v) return; var at = draw.clipStart(k); if (at != null && t >= at && !playing[k]) { playing[k] = 1; v.currentTime = 0; v.play().catch(function () {}); } });
        draw(c, Math.min(DUR, t));
        onProgress(Math.min(1, t / DUR));
        if (t < DUR) requestAnimationFrame(tick); else setTimeout(function () { rec.stop(); stream.getTracks().forEach(function (x) { x.stop(); }); }, 150);
      })();
    });
  }
  function fileOf(blob, name) { var ext = /mp4/.test(blob.type) ? "mp4" : "webm"; try { return new File([blob], name + "." + ext, { type: blob.type }); } catch (e) { return null; } }
  // Save: the file was made ready beforehand, so the phone's share sheet opens straight from the tap
  function deliver(file, blob, name) {
    var touch = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    try { if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file], title: "Bradley Analytics reel" }).catch(function () {}); } catch (e) {}
    download(blob, name + (/mp4/.test(blob.type) ? ".mp4" : ".webm"));
    return Promise.resolve();
  }
  function download(blob, file) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }

  // ------------------------------------------------------------ the button and the picker
  var CLAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="rgSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#c9ced4"/><stop offset=".7" stop-color="#8f969f"/><stop offset="1" stop-color="#eef1f4"/></linearGradient></defs>' +
    '<path fill="url(#rgSilver)" d="M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm1.2-6.1 14.6-1.7a1 1 0 0 1 1.1.9L20.2 6 4.6 7.9 4.3 5a1 1 0 0 1 .9-1.1zM7.1 4.6l1.6 2.9 2.3-.3-1.6-2.9zm4.6-.5 1.6 2.9 2.3-.3-1.6-2.9z"/></svg>';
  var busy = false;
  function button(getGame, opts) {
    opts = opts || {};
    var b = document.createElement("button");
    b.type = "button"; b.className = "ba-reel-gen" + (opts.pill ? " pill" : ""); b.title = "Reel Generator"; b.setAttribute("aria-label", "Make an Instagram reel of this game");
    b.innerHTML = '<i class="rg-ring"></i><span class="rg-core">' + CLAP + (opts.pill ? '<span class="rg-l">REEL GENERATOR</span>' : "") + "</span>";
    b._app = !!opts.app;
    b.addEventListener("click", function (e) { e.stopPropagation(); if (busy) return; Promise.resolve(getGame()).then(function (g) { pick(b, g); }).catch(function () {}); });
    return b;
  }
  var X_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg>';
  function pick(btn, g) {
    if (!g) return;
    within(indexFor(g), 5000, null).then(function (ix) { pick2(btn, g, ix); });
  }
  function pick2(btn, g, ix) {
    var list = eligible(g);
    // (with the game's highlights indexed: everyone with enough of his own highlights can be picked too, the most first)
    if (ix) {
      list.forEach(function (x) { x.real = realOf(ix, x); });
      (g.players || []).forEach(function (p) {
        if (list.some(function (x) { return String(x.id) === String(p.id); })) return;
        var x = { kind: "player", side: p.team, id: String(p.id), name: p.name, short: p.short || p.name, p: p, sub: (p.pts || 0) + " PTS · " + (p.reb || 0) + " REB · " + (p.ast || 0) + " AST" };
        x.real = realOf(ix, x);
        if (x.real.mine.length >= REAL_MIN) list.push(x);
      });
      list.forEach(function (x) { if (x.real.mine.length) x.sub += " · " + x.real.mine.length + " highlights"; });
      list.sort(function (a, b) { return b.real.mine.length - a.real.mine.length; });
    }
    var shade = document.createElement("div");
    shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box" role="dialog" aria-label="Reel Generator"><div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<p class="rg-sub">' + esc(g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score) + " \u00b7 a reel of:</p>" +
      (list.length ? '<div class="rg-list">' + list.map(function (x, i) { return '<button type="button" data-i="' + i + '"><b>' + esc(x.name) + "</b><small>" + esc(x.sub) + "</small></button>"; }).join("") + "</div>"
        : '<p class="rg-note">No one in this game has the plays for a full reel yet.</p>') +
      '<label class="rg-clips"><input type="file" accept="video/*" multiple><span>Add your own clips (optional): one for each play, in order &mdash; the best play, a play, a pass, a scoring play, a play, the clutch play, a play from the circle, a play. Without them, each play is drawn as a replay.</span></label>' +
      '<p class="rg-note">Players listed have the plays for the whole reel: four or more baskets, an assist, and a basket in the fourth quarter or overtime' + (ix ? ", or " + REAL_MIN + " or more highlights of their own in the game's highlight video" : "") + '.</p></div>';
    document.body.appendChild(shade);
    var files = [];
    shade.querySelector(".rg-clips input").addEventListener("change", function () { files = Array.prototype.slice.call(this.files || []).slice(0, 8); this.nextElementSibling.textContent = files.length + " clip" + (files.length === 1 ? "" : "s") + " added, in this order: " + files.map(function (f) { return f.name; }).join(", "); });
    var close = function () { shade.remove(); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelectorAll(".rg-list button").forEach(function (x) { x.addEventListener("click", function () { close(); make(btn, g, list[+x.getAttribute("data-i")], files, ix); }); });
  }
  function clipEls(files) {
    return Promise.all(files.map(function (f) {
      return new Promise(function (res) {
        var v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(f);
        v.onloadeddata = function () { res(v); }; v.onerror = function () { res(null); }; setTimeout(function () { res(v.readyState >= 2 ? v : null); }, 6000);
      });
    }));
  }
  function make(btn, g, who, files, ix) {
    var real = ix && who.real && who.real.mine.length ? { vid: ix.vid, slots: realSlots(who.real) } : null;
    busy = true; btn.classList.add("busy"); btn.style.setProperty("--p", "0");
    var set = function (p) { btn.style.setProperty("--p", String(Math.round(p * 100))); };
    var team = g[who.side], opp = g[who.side === "home" ? "away" : "home"];
    var draw = null, clips = [];
    set(0.02);
    Promise.all([img(who.p && who.p.img), img(g.away.logo), img(g.home.logo), img("/assets/footer-icon.png"), img(team.logo),
      within(season(g, who), 15000, null), within(radar(who), 8000, null), clipEls(files || [])]).then(function (r) {
      clips = r[7] || [];
      set(0.08);
      draw = plan(g, who, { head: r[0], away: r[1], home: r[2], logo: r[3], mine: r[4], app: btn._app }, r[5], r[6], clips);
      // (where each clip's play starts: scenes 0, 2, 3, 5, 7, 9, 12, 14 are plays)
      var PLAY = [0, 2, 3, 5, 7, 9, 12, 14], playN = [0, 1, 2, 3, 4, 5, 6, 7];
      draw.clipStart = function (k) { var i = playN.indexOf(k); return i < 0 ? null : draw.starts[PLAY[i]]; };
      var prog = function (p) { set(0.08 + 0.92 * p); };
      if (clips.some(Boolean)) return record(draw, prog, clips);
      return encodeFast(draw, prog).catch(function () { return record(draw, prog, []); });
    }).then(function (blob) {
      var nm = (who.name + "-vs-" + opp.tri + "-bradley-analytics").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return poster(draw).then(function (pic) { done(blob, nm, pic, g, who, team, opp, draw, real); });
    }).catch(function (e) { alert((e && e.message) || "Couldn't make the reel."); })
      .then(function () { busy = false; btn.classList.remove("busy"); btn.classList.add("done"); setTimeout(function () { btn.classList.remove("done"); }, 2500); });
  }
  function poster(draw) {
    return new Promise(function (res) {
      try { var cv = document.createElement("canvas"); cv.width = W; cv.height = H; draw(cv.getContext("2d"), draw.starts[1] + 4); cv.toBlob(function (b) { res(b); }, "image/jpeg", 0.82); }
      catch (e) { res(null); }
    });
  }
  function done(blob, nm, pic, g, who, team, opp, draw, real) {
    var url = URL.createObjectURL(blob), file = fileOf(blob, nm);
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box rg-done" role="dialog" aria-label="Your reel"><div class="rg-h"><b>Your reel is ready</b><button type="button" class="rg-x" aria-label="Close">' + X_SVG + "</button></div>" +
      '<video class="rg-vid" src="' + url + '" playsinline autoplay muted loop controls></video>' +
      (real ? '<button type="button" class="rg-real">\u25B6 Watch it with the real highlights</button>' : "") +
      '<div class="rg-acts"><button type="button" class="rg-save">Save video</button><button type="button" class="rg-post">Post to Community</button></div></div>';
    document.body.appendChild(shade);
    var close = function () { shade.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelector(".rg-save").addEventListener("click", function () { deliver(file, blob, nm); });
    if (real) shade.querySelector(".rg-real").addEventListener("click", function () { watch(draw, real); });
    shade.querySelector(".rg-post").addEventListener("click", function () {
      var title = who.name + " vs " + opp.tri + (g.final ? "" : " (live)");
      community().then(function (C) { close(); C.share({ kind: "reel", title: title, video: blob, poster: pic, game_id: g.id }); }).catch(function () { alert("Couldn't open Community."); });
    });
  }
  // ------------------------------------------------------------ watching the reel with the real highlights
  // The reel plays here, drawn as it goes, and at each of its plays the NBA's own highlight video (YouTube's player)
  // shows that very play -- his, from the Highlight Index -- in the middle of the frame. Nothing is copied: the video is
  // YouTube's, played where it is.
  var PLAY_SCENES = [0, 2, 3, 5, 7, 9, 12, 14];
  function watch(draw, real) {
    var box = document.createElement("div"); box.className = "rg-watch";
    box.innerHTML = '<div class="rg-wf"><canvas width="' + W + '" height="' + H + '"></canvas><div class="rg-yt"><iframe allow="autoplay; encrypted-media" title="Highlights"></iframe></div>' +
      '<button type="button" class="rg-x" aria-label="Close">' + X_SVG + '</button><button type="button" class="rg-snd" hidden>Tap for sound</button></div>';
    document.body.appendChild(box);
    var c = box.querySelector("canvas").getContext("2d"), yt = box.querySelector(".rg-yt"), f = yt.querySelector("iframe"), state = -1, raf = 0, on = -1;
    var TOUCH = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    var first = real.slots.filter(Boolean)[0];
    f.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(real.vid) + "?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&enablejsapi=1" + (first ? "&start=" + Math.floor(first.s) : "") + "&origin=" + encodeURIComponent(location.origin);
    var cmd = function (fn, a) { try { f.contentWindow.postMessage(JSON.stringify({ event: "command", func: fn, args: a || [] }), "*"); } catch (e) {} };
    f.addEventListener("load", function () { try { f.contentWindow.postMessage(JSON.stringify({ event: "listening", id: "rg", channel: "widget" }), "*"); } catch (e) {} });
    var onMsg = function (e) {
      if (e.source !== f.contentWindow) return;
      var d; try { d = JSON.parse(e.data); } catch (er) { return; }
      if (d && d.event === "onReady") { cmd("pauseVideo"); if (!TOUCH) cmd("unMute"); else box.querySelector(".rg-snd").hidden = false; }
      if (d && d.info && typeof d.info.playerState === "number") { state = d.info.playerState; if (state === 1 && on >= 0) yt.classList.add("on"); }
    };
    addEventListener("message", onMsg);
    var t0 = 0, started = false;
    // (a play's moment: its last stretch of live action -- the basket -- before the replays)
    var startOf = function (p, dur) { return Math.max(p.s, p.s + (p.e - p.s) * 0.55 - dur * 0.6); };
    function tick() {
      raf = requestAnimationFrame(tick);
      if (!started) { if (state === -1 && performance.now() - t0 < 4000) { draw(c, 0); return; } started = true; t0 = performance.now(); }
      var t = (performance.now() - t0) / 1000;
      if (t >= draw.total) { close(); return; }
      draw(c, t);
      var sc = 0; for (var i = draw.starts.length - 1; i >= 0; i--) if (t >= draw.starts[i]) { sc = i; break; }
      var k = PLAY_SCENES.indexOf(sc), p = k >= 0 ? real.slots[k] : null;
      if (p && on !== sc) { on = sc; yt.classList.remove("on"); var dur = (draw.starts[sc + 1] || draw.total) - draw.starts[sc]; cmd("seekTo", [startOf(p, dur), true]); cmd("playVideo"); }
      if (!p && on !== -1) { on = -1; yt.classList.remove("on"); cmd("pauseVideo"); }
    }
    t0 = performance.now(); tick();
    function close() { cancelAnimationFrame(raf); removeEventListener("message", onMsg); box.remove(); }
    box.querySelector(".rg-x").addEventListener("click", close);
    box.querySelector(".rg-snd").addEventListener("click", function () { cmd("unMute"); cmd("playVideo"); this.hidden = true; });
  }

  function community() {
    try { if (window.top !== window && window.top.BACommunity) return Promise.resolve(window.top.BACommunity); } catch (e) {}
    if (window.BACommunity) return Promise.resolve(window.BACommunity);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = "/assets/community.js?v=1"; sc.onload = function () { res(window.BACommunity); }; sc.onerror = rej; document.head.appendChild(sc); });
  }

  window.BAReel = { button: button, eligible: eligible, _realOf: realOf, _realSlots: realSlots, _plan: plan, _record: record, _encode: encodeFast };
})();
