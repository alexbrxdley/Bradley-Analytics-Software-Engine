/* The Reel Generator: an Instagram reel (9:16, 1080 x 1920) of one player or one team from a finished game, made in
   the browser from the game's live game windows -- the Kyrie reel's template: the matchup card with the "KYRIE x MAVS"
   tag in the team's colour, the stat line counting up, the shot chart drawn shot by shot, the passing web, the game's
   flow, and the Bradley Analytics end card (the logo and the website only at the end).

   Who can be picked: the teams, and the players with the material the template needs -- two or more made baskets, at
   least one assist, and at least one basket off a teammate's assist.

   BAReel.button(game)  the round holographic-silver button (a clapperboard) that sits right of the highlights button.
   Clicking it asks which player or team; while the reel is made (it records in real time, about 26 seconds) a ring
   fills around the button; then the reel plays in a box with Save video (a download on a computer, the phone's share
   sheet on a phone -- Save Video puts it in the camera roll) and Post to Community. The file is MP4 where the browser can record it (Chrome, Edge, Safari), else WebM. */
(function () {
  "use strict";
  if (window.BAReel) return;
  var W = 1080, H = 1920, FPS = 30, DUR = 26;
  var GOLD = "#F5D370", GOLD2 = "#D4AF37", INK = "#0b0a0c";
  var API = ((window.BA_PUSH || {}).worker || "").replace(/\/+$/, "");
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // pictures through the site's server (so the canvas can be recorded: a picture from another site would lock it)
  function img(u) {
    return new Promise(function (res) {
      if (!u) return res(null);
      var im = new Image(); im.crossOrigin = "anonymous";
      im.onload = function () { res(im); }; im.onerror = function () { res(null); };
      im.src = /^https:\/\/(a\.espncdn\.com|cdn\.nba\.com|www\.2kratings\.com)\//.test(u) && API ? API + "/img?u=" + encodeURIComponent(u) : u;
    });
  }

  // ------------------------------------------------------------ who can have a reel
  function eligible(g) {
    var out = [];
    ["away", "home"].forEach(function (side) { out.push({ kind: "team", side: side, id: "team:" + side, name: g[side].name || g[side].tri, sub: "Team reel" }); });
    (g.players || []).forEach(function (p) {
      var id = String(p.id), made = (g.shots || []).filter(function (s) { return String(s[1]) === id && s[5]; }).length;
      var gave = (g.assists || []).filter(function (a) { return String(a[0]) === id; }).length;
      var got = (g.assists || []).filter(function (a) { return String(a[1]) === id; }).length;
      if (made >= 2 && gave >= 1 && got >= 1) out.push({ kind: "player", side: p.team, id: id, name: p.name, short: p.short || p.name, p: p, sub: (p.pts || 0) + " PTS · " + (p.reb || 0) + " REB · " + (p.ast || 0) + " AST" });
    });
    return out;
  }

  // ------------------------------------------------------------ drawing helpers
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function ease(t) { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); }
  function goldGrad(c, x0, y0, x1, y1) { var g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, "#FFF0B8"); g.addColorStop(0.45, "#F5D370"); g.addColorStop(1, "#B8860B"); return g; }
  var grain = null;
  function background(c, t) {
    var g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#141217"); g.addColorStop(1, "#050506");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // the gold grid, drifting
    c.strokeStyle = "rgba(212,175,55,.08)"; c.lineWidth = 2;
    var off = (t * 18) % 90;
    for (var x = -90 + off; x < W; x += 90) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (var y = -90 + off; y < H; y += 90) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    if (!grain) {
      grain = document.createElement("canvas"); grain.width = 256; grain.height = 256;
      var gc = grain.getContext("2d"), d = gc.createImageData(256, 256);
      for (var i = 0; i < d.data.length; i += 4) { var v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 18; }
      gc.putImageData(d, 0, 0);
    }
    c.save(); c.globalAlpha = 0.5; c.fillStyle = c.createPattern(grain, "repeat"); c.translate((t * 97) % 256, (t * 53) % 256); c.fillRect(-256, -256, W + 512, H + 512); c.restore();
  }
  function text(c, s, x, y, size, color, weight, align, font) {
    c.font = (weight || 800) + " " + size + "px " + (font || "Inter, Helvetica Neue, Helvetica, Arial, sans-serif");
    c.fillStyle = color; c.textAlign = align || "center"; c.textBaseline = "alphabetic"; c.fillText(s, x, y);
  }
  function caption(c, s, y, a) {                     // the white caption box with the key words in the team colour
    c.save(); c.globalAlpha = a;
    c.font = "800 54px Inter, Helvetica Neue, Helvetica, Arial, sans-serif";
    var w = Math.min(W - 120, c.measureText(s).width + 80);
    rr(c, (W - w) / 2, y - 62, w, 92, 18); c.fillStyle = "#fff"; c.fill();
    text(c, s, W / 2, y, 54, "#0b0a0c", 800);
    c.restore();
  }
  function tag(c, s, y, col, a) {
    c.save(); c.globalAlpha = a;
    c.font = "800 46px Inter, Helvetica Neue, Helvetica, Arial, sans-serif";
    var w = c.measureText(s).width + 70;
    rr(c, (W - w) / 2, y - 52, w, 76, 12); c.fillStyle = col; c.fill();
    text(c, s, W / 2, y, 46, lum(col) > 150 ? "#0b0a0c" : "#fff", 800);
    c.restore();
  }
  function lum(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return 0; var n = parseInt(m[1], 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); }
  function goldFrame(c, x, y, w, h, r) { c.lineWidth = 6; c.strokeStyle = goldGrad(c, x, y, x + w, y + h); rr(c, x, y, w, h, r); c.stroke(); }

  // a half court, 50 ft wide, the basket near the bottom of the box (shots: x -250..250, y from the basket in tenths of feet)
  function court(c, x, y, w, k) {
    var s = w / 500, cx = x + w / 2, by = y + 470 * s;       // (the basket)
    c.save(); c.strokeStyle = "rgba(245,211,112," + (0.65 * k) + ")"; c.lineWidth = 4;
    rr(c, x, y, w, 520 * s, 18); c.stroke();
    c.beginPath(); c.rect(cx - 80 * s, by - 190 * s + 52 * s, 160 * s, 190 * s); c.stroke();
    c.beginPath(); c.arc(cx, by - 138 * s + 52 * s, 60 * s, Math.PI, 0); c.stroke();
    c.beginPath(); c.arc(cx, by, 237.5 * s, Math.PI + 0.38, -0.38); c.stroke();
    c.beginPath(); c.moveTo(cx - 220 * s, by + 52 * s); c.lineTo(cx - 220 * s, by - 90 * s); c.moveTo(cx + 220 * s, by + 52 * s); c.lineTo(cx + 220 * s, by - 90 * s); c.stroke();
    c.beginPath(); c.arc(cx, by, 7.5 * s * 2, 0, Math.PI * 2); c.stroke();
    c.restore();
    return function (X, Y) { return [cx + X * s, by - Y * s]; };
  }

  // ------------------------------------------------------------ the reel's scenes
  function plan(g, who, pics) {
    var side = who.side, team = g[side], opp = g[side === "home" ? "away" : "home"], col = team.color && /^#/.test(team.color) ? team.color : "#D4AF37";
    var isP = who.kind === "player", pid = isP ? String(who.id) : null;
    var shots = (g.shots || []).filter(function (s) { return isP ? String(s[1]) === pid : (s[2] === (side === "home" ? 0 : 1)); });
    var made = shots.filter(function (s) { return s[5]; }).length, threes = shots.filter(function (s) { return s[6] === 3; }), tm = threes.filter(function (s) { return s[5]; }).length;
    var asg = (g.assists || []).filter(function (a) { return isP ? String(a[0]) === pid : a[2] === (side === "home" ? 0 : 1); });
    var asr = isP ? (g.assists || []).filter(function (a) { return String(a[1]) === pid; }) : [];
    var byId = {}; (g.players || []).forEach(function (p) { byId[String(p.id)] = p; });
    var last = function (id) { var p = byId[String(id)]; return p ? (p.short || p.name || "").split(" ").slice(-1)[0] : ""; };
    var first = isP ? String(who.p.short || who.name).split(" ")[0].toUpperCase() : team.tri;
    var tagText = isP ? (String(who.name).split(" ").slice(-1)[0].toUpperCase() + " x " + String(team.name || team.tri).split(" ").slice(-1)[0].toUpperCase()) : (team.tri + " x " + opp.tri);
    var won = team.score > opp.score;
    var line = isP ? [[who.p.pts || 0, "PTS"], [who.p.reb || 0, "REB"], [who.p.ast || 0, "AST"]] :
      [[team.score || 0, "PTS"], [Math.round(100 * made / Math.max(1, shots.length)), "FG%"], [asg.length, "AST"]];
    return function frame(c, t) {
      background(c, t);
      // 0-3.4 s: the matchup
      if (t < 3.6) {
        var a = ease(t / 0.6) * (t > 3.2 ? 1 - ease((t - 3.2) / 0.4) : 1);
        c.save(); c.globalAlpha = a;
        if (isP && pics.head) { var hw = 900, hh = hw * pics.head.height / pics.head.width; c.drawImage(pics.head, (W - hw) / 2, 330 + (1 - a) * 60, hw, hh); }
        else { if (pics.away) c.drawImage(pics.away, 140, 520, 320, 320); if (pics.home) c.drawImage(pics.home, 620, 520, 320, 320); text(c, "@", W / 2, 720, 90, GOLD, 800); }
        c.restore();
        tag(c, tagText, 1180, a);
        caption(c, (g.final ? (won ? "W " : "L ") : "LIVE ") + g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score, 1340, a);
      }
      // 3.4-8.4 s: the stat line, counting up
      else if (t < 8.6) {
        var u = t - 3.4, a2 = ease(u / 0.5) * (u > 4.8 ? 1 - ease((u - 4.8) / 0.4) : 1);
        c.save(); c.globalAlpha = a2;
        text(c, isP ? who.name.toUpperCase() : (team.name || team.tri).toUpperCase(), W / 2, 420, 64, "#fff", 800);
        text(c, "VS " + opp.tri + " \u00b7 " + (g.final ? "FINAL" : "LIVE"), W / 2, 490, 34, "#8D877D", 700);
        line.forEach(function (x, i) {
          var y = 760 + i * 330, v = Math.round(x[0] * ease((u - 0.3 - i * 0.35) / 1.4));
          goldFrame(c, 150, y - 230, W - 300, 280, 36);
          text(c, String(Math.max(0, v)), W / 2 - 40, y, 210, goldGrad(c, 0, y - 200, 0, y), 900, "right");
          text(c, x[1], W / 2 + 10, y - 20, 90, "#fff", 800, "left");
        });
        text(c, "FG " + made + "/" + shots.length + "   \u00b7   3PT " + tm + "/" + threes.length, W / 2, 1720, 44, "#cfc9bf", 700);
        c.restore();
      }
      // 8.4-14.4 s: the shot chart, shot by shot
      else if (t < 14.6) {
        var u3 = t - 8.4, a3 = ease(u3 / 0.5) * (u3 > 5.8 ? 1 - ease((u3 - 5.8) / 0.4) : 1);
        c.save(); c.globalAlpha = a3;
        text(c, "EVERY SHOT", W / 2, 330, 56, GOLD, 800);
        var P = court(c, 90, 450, W - 180, 1);
        var n = Math.min(shots.length, Math.floor(shots.length * ease((u3 - 0.4) / 4.2)) + 1), mk = 0;
        for (var i = 0; i < n && i < shots.length; i++) {
          var s = shots[i], q = P(s[3], s[4]), fresh = i >= n - 2;
          c.beginPath(); c.arc(q[0], q[1], fresh ? 22 : 15, 0, Math.PI * 2);
          if (s[5]) { mk++; c.fillStyle = goldGrad(c, q[0] - 15, q[1] - 15, q[0] + 15, q[1] + 15); c.fill(); }
          else { c.lineWidth = 5; c.strokeStyle = "rgba(200,200,205,.75)"; c.stroke(); }
        }
        text(c, mk + " / " + Math.min(n, shots.length), W / 2, 1640, 110, "#fff", 900);
        text(c, "FIELD GOALS", W / 2, 1715, 38, "#8D877D", 700);
        c.restore();
      }
      // 14.4-19.4 s: the passing web
      else if (t < 19.6) {
        var u4 = t - 14.4, a4 = ease(u4 / 0.5) * (u4 > 4.8 ? 1 - ease((u4 - 4.8) / 0.4) : 1);
        c.save(); c.globalAlpha = a4;
        text(c, isP ? "THE PASSING" : "WHO SET UP WHOM", W / 2, 330, 56, GOLD, 800);
        var links = {};
        (isP ? asg.map(function (x) { return [x[1], 1]; }).concat(asr.map(function (x) { return [x[0], -1]; })) : asg.map(function (x) { return [x[0] + ">" + x[1], 1]; }))
          .forEach(function (x) { var k = x[0] + "|" + x[1]; links[k] = (links[k] || 0) + 1; });
        var keys = Object.keys(links).sort(function (a, b) { return links[b] - links[a]; }).slice(0, 8), cx0 = W / 2, cy0 = 1000;
        keys.forEach(function (k, i) {
          var ang = -Math.PI / 2 + (i / Math.max(1, keys.length)) * Math.PI * 2, R = 360, x = cx0 + Math.cos(ang) * R, y = cy0 + Math.sin(ang) * R;
          var g2 = ease((u4 - 0.3 - i * 0.18) / 0.8), parts = k.split("|"), dir = +parts[1], ids = parts[0].split(">");
          c.strokeStyle = dir < 0 ? "rgba(220,224,230,.8)" : col; c.lineWidth = 6 + links[k] * 4;
          c.beginPath(); c.moveTo(cx0, cy0); c.lineTo(cx0 + (x - cx0) * g2, cy0 + (y - cy0) * g2); c.stroke();
          c.beginPath(); c.arc(x, y, 62, 0, Math.PI * 2); c.fillStyle = "#16151a"; c.fill(); c.lineWidth = 4; c.strokeStyle = goldGrad(c, x - 60, y - 60, x + 60, y + 60); c.stroke();
          text(c, isP ? last(ids[0]).toUpperCase() : (last(ids[0]) + " \u203a " + last(ids[1])).toUpperCase(), x, y + 108, isP ? 34 : 28, "#fff", 800);
          text(c, String(links[k]), x, y + 16, 50, GOLD, 900);
        });
        c.beginPath(); c.arc(cx0, cy0, 120, 0, Math.PI * 2); c.fillStyle = "#1a181e"; c.fill(); c.lineWidth = 8; c.strokeStyle = goldGrad(c, cx0 - 120, cy0 - 120, cx0 + 120, cy0 + 120); c.stroke();
        if (isP && pics.head) { c.save(); c.beginPath(); c.arc(cx0, cy0, 112, 0, Math.PI * 2); c.clip(); var hw2 = 300, hh2 = hw2 * pics.head.height / pics.head.width; c.drawImage(pics.head, cx0 - hw2 / 2, cy0 - hh2 * 0.42, hw2, hh2); c.restore(); }
        else text(c, team.tri, cx0, cy0 + 22, 64, GOLD, 900);
        text(c, isP ? asg.length + " ASSISTS  \u00b7  " + asr.length + " BASKETS OFF ASSISTS" : asg.length + " ASSISTS", W / 2, 1600, 40, "#cfc9bf", 700);
        if (isP) {                                   // (which line is which)
          c.fillStyle = col; c.fillRect(W / 2 - 330, 1660, 44, 10); text(c, "HIS ASSISTS", W / 2 - 274, 1672, 28, "#cfc9bf", 700, "left");
          c.fillStyle = "rgba(220,224,230,.85)"; c.fillRect(W / 2 + 40, 1660, 44, 10); text(c, "ASSISTED HIM", W / 2 + 96, 1672, 28, "#cfc9bf", 700, "left");
        }
        c.restore();
      }
      // 19.4-23.4 s: the game's flow
      else if (t < 23.6) {
        var u5 = t - 19.4, a5 = ease(u5 / 0.5) * (u5 > 3.8 ? 1 - ease((u5 - 3.8) / 0.4) : 1);
        c.save(); c.globalAlpha = a5;
        text(c, "HOW IT WENT", W / 2, 420, 56, GOLD, 800);
        var fl = g.flow || [], end = Math.max(2880, fl.length ? fl[fl.length - 1][0] : 2880), mx = 5;
        fl.forEach(function (f) { mx = Math.max(mx, Math.abs(f[1] - f[2])); });
        var X0 = 100, X1 = W - 100, Y0 = 960, hh3 = 360, sgn = side === "home" ? 1 : -1, upto = ease((u5 - 0.2) / 2.6) * end;
        c.strokeStyle = "rgba(255,255,255,.18)"; c.lineWidth = 2; c.beginPath(); c.moveTo(X0, Y0); c.lineTo(X1, Y0); c.stroke();
        c.beginPath();
        fl.forEach(function (f, i) { if (f[0] > upto) return; var x = X0 + (X1 - X0) * f[0] / end, y = Y0 - sgn * (f[1] - f[2]) / mx * hh3; if (i) c.lineTo(x, y); else c.moveTo(x, y); });
        c.lineWidth = 8; c.strokeStyle = col; c.stroke();
        text(c, team.tri + " LEAD", X0, Y0 - hh3 - 30, 34, col, 800, "left");
        text(c, opp.tri + " LEAD", X0, Y0 + hh3 + 60, 34, "#8D877D", 800, "left");
        caption(c, (g.final ? "FINAL  " : "SO FAR  ") + team.tri + " " + team.score + " - " + opp.tri + " " + opp.score, 1600, a5);
        c.restore();
      }
      // 23.4-26 s: the end card (the only place the logo and the website show); from the app, the app's own end card
      else if (pics.app) appCard(c, t - 23.4, g, pics);
      else {
        var u6 = t - 23.4, a6 = ease(u6 / 0.6);
        c.save(); c.globalAlpha = a6;
        if (pics.logo) { var lw = 520 * (0.9 + 0.1 * a6); c.drawImage(pics.logo, (W - lw) / 2, 620, lw, lw); }
        text(c, "BRADLEY ANALYTICS", W / 2, 1300, 70, goldGrad(c, 0, 1240, W, 1300), 800, "center", "'Playfair Display', Georgia, serif");
        rr(c, W / 2 - 290, 1370, 580, 90, 45); c.fillStyle = "#0b0a0c"; c.fill(); c.lineWidth = 3; c.strokeStyle = GOLD2; c.stroke();
        text(c, "bradley-analytics.com", W / 2, 1430, 44, "#fff", 800);
        c.restore();
      }
    };
  }

  // The app's end card: a phone showing the app's home (its name, the stories, the date bar, this game's card and its
  // live windows), rising in, with "GET THE APP" under it.
  function appCard(c, u, g, pics) {
    var a = ease(u / 0.6), rise = (1 - ease(u / 0.9)) * 140;
    c.save(); c.globalAlpha = a;
    var pw = 560, ph = 1140, px = (W - pw) / 2, py = 300 + rise;
    // the phone
    rr(c, px - 16, py - 16, pw + 32, ph + 32, 92); c.fillStyle = "#1b1b1f"; c.fill();
    c.lineWidth = 5; c.strokeStyle = goldGrad(c, px, py, px + pw, py + ph); c.stroke();
    rr(c, px, py, pw, ph, 78); c.save(); c.clip();
    var bg = c.createLinearGradient(0, py, 0, py + ph); bg.addColorStop(0, "#121214"); bg.addColorStop(1, "#050506"); c.fillStyle = bg; c.fillRect(px, py, pw, ph);
    if (pics.logo) { c.globalAlpha = a * 0.16; c.drawImage(pics.logo, px + 60, py + 300, pw - 120, pw - 120); c.globalAlpha = a; }
    rr(c, px + pw / 2 - 80, py + 18, 160, 40, 20); c.fillStyle = "#000"; c.fill();              // (the island)
    text(c, "Bradley Analytics", px + pw / 2, py + 128, 40, goldGrad(c, px, 0, px + pw, 0), 700, "center", "'Playfair Display', Georgia, serif");
    // stories
    for (var i = 0; i < 4; i++) {
      var sx = px + 70 + i * 140, sy = py + 220;
      c.beginPath(); c.arc(sx, sy, 50, 0, Math.PI * 2); c.lineWidth = 6; c.strokeStyle = goldGrad(c, sx - 50, sy - 50, sx + 50, sy + 50); c.stroke();
      c.beginPath(); c.arc(sx, sy, 42, 0, Math.PI * 2); c.fillStyle = "#0c0c0c"; c.fill();
      c.save(); c.beginPath(); c.moveTo(sx + 30, sy - 30); c.lineTo(sx - 30, sy + 30); c.strokeStyle = "rgba(255,255,255,.25)"; c.lineWidth = 2; c.stroke(); c.restore();
    }
    // the date bar
    var days = ["THU", "FRI", "SAT", "SUN"];
    days.forEach(function (d, k) {
      var dx = px + 30 + k * 128, dy = py + 310;
      rr(c, dx, dy, 112, 74, 16); c.fillStyle = k === 1 ? "rgba(245,211,112,.18)" : "rgba(255,255,255,.05)"; c.fill();
      if (k === 1) { c.lineWidth = 2; c.strokeStyle = GOLD; c.stroke(); }
      text(c, d, dx + 56, dy + 56, 28, k === 1 ? GOLD : "#cfc9bf", 800);
    });
    // this game's card
    var gy = py + 410;
    rr(c, px + 26, gy, pw - 52, 130, 24); c.fillStyle = "rgba(255,255,255,.06)"; c.fill();
    if (pics.away) c.drawImage(pics.away, px + 50, gy + 25, 80, 80);
    if (pics.home) c.drawImage(pics.home, px + pw - 130, gy + 25, 80, 80);
    text(c, String(g.away.score) + " - " + String(g.home.score), px + pw / 2, gy + 82, 54, "#fff", 900);
    text(c, g.away.tri + "   " + (g.final ? "FINAL" : "LIVE") + "   " + g.home.tri, px + pw / 2, gy + 116, 22, "#8D877D", 800);
    // the pills and a window
    rr(c, px + 26, gy + 152, (pw - 64) / 2, 50, 25); c.lineWidth = 3; c.strokeStyle = "#ff0033"; c.stroke();
    text(c, "HIGHLIGHTS", px + 26 + (pw - 64) / 4, gy + 186, 20, "#fff", 800);
    rr(c, px + 38 + (pw - 64) / 2, gy + 152, (pw - 64) / 2, 50, 25); c.strokeStyle = "#dfe4ea"; c.stroke();
    text(c, "REEL GENERATOR", px + 38 + 3 * (pw - 64) / 4, gy + 186, 20, "#fff", 800);
    rr(c, px + 26, gy + 222, pw - 52, 380, 28); c.fillStyle = "rgba(255,255,255,.05)"; c.fill(); c.lineWidth = 2; c.strokeStyle = "rgba(245,211,112,.35)"; c.stroke();
    var P = court(c, px + (pw - 340) / 2, gy + 236, 340, 1);
    (g.shots || []).slice(0, 40).forEach(function (s) { var q = P(s[3], s[4]); c.beginPath(); c.arc(q[0], q[1], 7, 0, Math.PI * 2); if (s[5]) { c.fillStyle = GOLD; c.fill(); } else { c.lineWidth = 2; c.strokeStyle = "rgba(200,200,205,.7)"; c.stroke(); } });
    // the tab bar
    rr(c, px + 40, py + ph - 120, pw - 80, 84, 42); c.fillStyle = "rgba(40,40,44,.85)"; c.fill();
    for (var k2 = 0; k2 < 5; k2++) { c.beginPath(); c.arc(px + 92 + k2 * ((pw - 184) / 4), py + ph - 78, 14, 0, Math.PI * 2); c.fillStyle = k2 === 0 ? "#fff" : "rgba(255,255,255,.4)"; c.fill(); }
    c.restore();
    text(c, "GET THE APP", W / 2, 1600, 64, goldGrad(c, 0, 1550, W, 1600), 900);
    text(c, "Bradley Analytics · App Store · Google Play", W / 2, 1680, 34, "#cfc9bf", 700);
    c.restore();
  }

  // ------------------------------------------------------------ recording
  function record(draw, onProgress) {
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d");
    var types = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
    var type = types.filter(function (t) { return window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0];
    if (!type) return Promise.reject(new Error("This browser can't make videos. Try Chrome, Edge or Safari."));
    var stream = cv.captureStream(FPS), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }), chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    return new Promise(function (res, rej) {
      rec.onstop = function () { res(new Blob(chunks, { type: type.split(";")[0] })); };
      rec.onerror = function (e) { rej(e.error || new Error("Recording failed.")); };
      draw(c, 0); rec.start(500);
      var t0 = performance.now();
      (function tick() {
        var t = (performance.now() - t0) / 1000;
        draw(c, Math.min(DUR, t));
        onProgress(Math.min(1, t / DUR));
        if (t < DUR) requestAnimationFrame(tick); else setTimeout(function () { rec.stop(); stream.getTracks().forEach(function (x) { x.stop(); }); }, 150);
      })();
    });
  }
  function deliver(blob, name) {
    var ext = /mp4/.test(blob.type) ? "mp4" : "webm", file = name + "." + ext;
    var touch = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    try {
      var f = new File([blob], file, { type: blob.type });
      if (touch && navigator.canShare && navigator.canShare({ files: [f] })) return navigator.share({ files: [f], title: "Bradley Analytics reel" }).catch(function () { download(blob, file); });
    } catch (e) {}
    download(blob, file);
    return Promise.resolve();
  }
  function download(blob, file) { var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }

  // ------------------------------------------------------------ the button and the picker
  var CLAP = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="rgSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#c9ced4"/><stop offset=".7" stop-color="#8f969f"/><stop offset="1" stop-color="#eef1f4"/></linearGradient></defs>' +
    '<path fill="url(#rgSilver)" d="M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm1.2-6.1 14.6-1.7a1 1 0 0 1 1.1.9L20.2 6 4.6 7.9 4.3 5a1 1 0 0 1 .9-1.1zM7.1 4.6l1.6 2.9 2.3-.3-1.6-2.9zm4.6-.5 1.6 2.9 2.3-.3-1.6-2.9z"/></svg>';
  var busy = false;
  // opts.pill: the app's pill (REEL GENERATOR written on it); opts.app: the reel markets the app, not the website
  function button(getGame, opts) {
    opts = opts || {};
    var b = document.createElement("button");
    b.type = "button"; b.className = "ba-reel-gen" + (opts.pill ? " pill" : ""); b.title = "Reel Generator"; b.setAttribute("aria-label", "Make an Instagram reel of this game");
    b.innerHTML = '<i class="rg-ring"></i><span class="rg-core">' + CLAP + (opts.pill ? '<span class="rg-l">REEL GENERATOR</span>' : "") + "</span>";
    b._app = !!opts.app;
    // (getGame may hand over the game itself or a promise of it -- the full game, with its plays, is read when needed)
    b.addEventListener("click", function (e) { e.stopPropagation(); if (busy) return; Promise.resolve(getGame()).then(function (g) { pick(b, g); }).catch(function () {}); });
    return b;
  }
  function pick(btn, g) {
    if (!g) return;
    var list = eligible(g);
    var shade = document.createElement("div");
    shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box" role="dialog" aria-label="Reel Generator"><div class="rg-h"><b>Reel Generator</b><button type="button" class="rg-x" aria-label="Close">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg></button></div>' +
      '<p class="rg-sub">' + esc(g.away.tri + " " + g.away.score + " - " + g.home.tri + " " + g.home.score) + " \u00b7 a reel of:</p><div class=\"rg-list\">" +
      list.map(function (x, i) { return '<button type="button" data-i="' + i + '"><b>' + esc(x.name) + "</b><small>" + esc(x.sub) + "</small></button>"; }).join("") +
      '</div><p class="rg-note">Players listed have the material for the reel: more than one basket, an assist, and a basket off a teammate&rsquo;s assist.</p></div>';
    document.body.appendChild(shade);
    var close = function () { shade.remove(); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelectorAll(".rg-list button").forEach(function (x) { x.addEventListener("click", function () { close(); make(btn, g, list[+x.getAttribute("data-i")]); }); });
  }
  function make(btn, g, who) {
    busy = true; btn.classList.add("busy"); btn.style.setProperty("--p", "0");
    var lab = btn.querySelector(".rg-l");
    var team = g[who.side], opp = g[who.side === "home" ? "away" : "home"];
    var draw = null;
    Promise.all([img(who.p && who.p.img), img(g.away.logo), img(g.home.logo), img("/assets/footer-icon.png")]).then(function (pics) {
      draw = plan(g, who, { head: pics[0], away: pics[1], home: pics[2], logo: pics[3], app: btn._app });
      return record(draw, function (p) { var n = String(Math.round(p * 100)); btn.style.setProperty("--p", n); if (lab) lab.setAttribute("data-p", n); });
    }).then(function (blob) {
      var nm = ((who.kind === "player" ? who.name : team.tri) + "-vs-" + opp.tri + "-bradley-analytics").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return poster(draw).then(function (pic) { done(blob, nm, pic, g, who, team, opp); });
    }).catch(function (e) { alert((e && e.message) || "Couldn't make the reel."); })
      .then(function () { busy = false; btn.classList.remove("busy"); btn.classList.add("done"); setTimeout(function () { btn.classList.remove("done"); }, 2500); });
  }

  // a picture of the reel (its matchup card), for Community and profiles
  function poster(draw) {
    return new Promise(function (res) {
      try {
        var cv = document.createElement("canvas"); cv.width = W; cv.height = H; draw(cv.getContext("2d"), 2.0);
        cv.toBlob(function (b) { res(b); }, "image/jpeg", 0.82);
      } catch (e) { res(null); }
    });
  }
  // the reel is ready: watch it, save it (the phone's share sheet: Save Video puts it in Photos), or post it to Community
  function done(blob, nm, pic, g, who, team, opp) {
    var url = URL.createObjectURL(blob);
    var shade = document.createElement("div"); shade.className = "rg-shade";
    shade.innerHTML = '<div class="rg-box rg-done" role="dialog" aria-label="Your reel"><div class="rg-h"><b>Your reel is ready</b><button type="button" class="rg-x" aria-label="Close">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg></button></div>' +
      '<video class="rg-vid" src="' + url + '" playsinline autoplay muted loop controls></video>' +
      '<div class="rg-acts"><button type="button" class="rg-save">Save video</button><button type="button" class="rg-post">Post to Community</button></div></div>';
    document.body.appendChild(shade);
    var close = function () { shade.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000); };
    shade.addEventListener("click", function (e) { if (e.target === shade || e.target.closest(".rg-x")) close(); });
    shade.querySelector(".rg-save").addEventListener("click", function () { deliver(blob, nm); });
    shade.querySelector(".rg-post").addEventListener("click", function () {
      var title = (who.kind === "player" ? who.name : team.name || team.tri) + " vs " + opp.tri + (g.final ? "" : " (live)");
      community().then(function (C) { close(); C.share({ kind: "reel", title: title, video: blob, poster: pic, game_id: g.id }); }).catch(function () { alert("Couldn't open Community."); });
    });
  }
  function community() {
    try { if (window.top !== window && window.top.BACommunity) return Promise.resolve(window.top.BACommunity); } catch (e) {}
    if (window.BACommunity) return Promise.resolve(window.BACommunity);
    return new Promise(function (res, rej) { var sc = document.createElement("script"); sc.src = "/assets/community.js?v=1"; sc.onload = function () { res(window.BACommunity); }; sc.onerror = rej; document.head.appendChild(sc); });
  }

  window.BAReel = { button: button, eligible: eligible, _plan: plan, _record: record };
})();
