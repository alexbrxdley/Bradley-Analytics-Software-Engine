/* Betting Props: bet your Bradley Analytics points on NBA games, laid out like a sportsbook app.

   GAMES: today's (and the next few days') games, each with its spread, total and moneyline from ESPN's feed (live
   while a game is on). Tap a price to add it to the bet slip; the slip slides up from the bottom: a stake for each pick
   (quick 25 / 100 / 250 / Max), what it pays, then Place bets. MY BETS: open ones, then settled (won, lost, push).
   LEADERBOARD: the week's best bettors (points won minus points staked).

   Points only, never money: they're the ones you earn by playing the daily games and visiting (supabase/schema-8.sql).
   A bet is placed by the site's server (worker/src/props.js), which reads the game and its odds from ESPN itself and
   settles every bet when its game ends (supabase/schema-13.sql). */
(function () {
  "use strict";
  var B = window.BAG, root = document.getElementById("bp-app");
  if (!B || !root) return;
  var esc = B.esc, API = ((window.BA_PUSH || {}).worker || "").replace(/\/+$/, "");
  var A = window.BAAccount;
  var tab = "games", dayOff = 0, games = [], slip = [], balance = null, myBets = null, poll = 0;

  // ------------------------------------------------------------ prices
  function price(v) {
    if (v == null) return null;
    if (typeof v === "string" && /even/i.test(v)) return 100;
    var n = parseInt(String(v).replace(/[^0-9+-]/g, ""), 10);
    return isFinite(n) && (n <= -100 || n >= 100) ? n : null;
  }
  function num(v) { var n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.+-]/g, "")); return isFinite(n) ? n : null; }
  function cur(x) { return (x && (x.current || x.close || x.open)) || {}; }
  function linesOf(comp) {                     // (the same reading of ESPN's odds as the server's: worker/src/props.js)
    var o = comp && comp.odds && comp.odds[0];
    if (!o) return null;
    var ml = o.moneyline || {}, ps = o.pointSpread || {}, tt = o.total || {}, ho = o.homeTeamOdds || {}, ao = o.awayTeamOdds || {};
    var hs = num(cur(ps.home).line); if (hs == null && o.spread != null) hs = num(o.spread);
    var tot = num(String(cur(tt.over).line || "").replace(/^[ou]/i, "")); if (tot == null && o.overUnder != null) tot = num(o.overUnder);
    var or = function (a, b, c) { return a != null ? a : b != null ? b : c; };
    return {
      provider: (o.provider && o.provider.name) || "ESPN",
      ml: { home: or(price(cur(ml.home).odds), price(ho.moneyLine)), away: or(price(cur(ml.away).odds), price(ao.moneyLine)) },
      spread: hs == null ? null : { home: hs, away: -hs, homeOdds: or(price(cur(ps.home).odds), price(ho.spreadOdds), -110), awayOdds: or(price(cur(ps.away).odds), price(ao.spreadOdds), -110) },
      total: tot == null ? null : { line: tot, overOdds: or(price(cur(tt.over).odds), price(o.overOdds), -110), underOdds: or(price(cur(tt.under).odds), price(o.underOdds), -110) }
    };
  }
  function fmtOdds(o) { return o == null ? "–" : (o > 0 ? "+" : "") + o; }
  function fmtLine(l) { return l == null ? "" : (l > 0 ? "+" : "") + (Math.round(l * 10) / 10); }
  function toWin(stake, odds) { return Math.floor(odds > 0 ? stake * odds / 100 : stake * 100 / Math.abs(odds)); }

  // ------------------------------------------------------------ the games
  function dayStr(off) { return B.day(off).replace(/-/g, ""); }
  function load() {
    return B.getJSON("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=" + dayStr(dayOff), { cache: "no-cache" }).then(function (sb) {
      games = (sb.events || []).map(function (ev) {
        var c = (ev.competitions || [])[0] || {}, side = function (k) { return (c.competitors || []).filter(function (x) { return x.homeAway === k; })[0] || {}; };
        var h = side("home"), a = side("away"), st = (c.status || ev.status || {}).type || {};
        var team = function (x) { var t = x.team || {}; return { tri: t.abbreviation, name: t.shortDisplayName || t.name, logo: t.logo || B.logo(t.abbreviation), score: x.score, rec: ((x.records || [])[0] || {}).summary || "", color: "#" + (t.color || "444") }; };
        return { id: ev.id, when: ev.date, state: st.state, detail: st.shortDetail || st.detail || "", final: !!st.completed, home: team(h), away: team(a), lines: linesOf(c) };
      });
    });
  }

  // ------------------------------------------------------------ drawing
  function draw() {
    var signed = A && A.user && A.user();
    var head = '<div class="bp-bar"><div class="bp-tabs">' + [["games", "Games"], ["mine", "My bets"], ["board", "Leaderboard"]].map(function (t) {
      return '<button type="button" data-t="' + t[0] + '" class="' + (tab === t[0] ? "on" : "") + '">' + t[1] + "</button>"; }).join("") + "</div>" +
      '<div class="bp-bal">' + (window.BACoin ? window.BACoin.html(22) : "") + "<b>" + (signed ? (balance == null ? "…" : Number(balance).toLocaleString()) : "–") + "</b><small>points</small></div></div>";
    var body = tab === "games" ? drawGames() : tab === "mine" ? drawMine(signed) : '<div class="bp-board" id="bp-board"><p class="bp-note">Loading…</p></div>';
    root.innerHTML = head + body + drawSlip(signed);
    bind();
    if (tab === "board") loadBoard();
  }
  function drawGames() {
    var days = [0, 1, 2, 3].map(function (o) {
      var d = new Date(B.day(o) + "T12:00:00Z"), lab = o === 0 ? "Today" : o === 1 ? "Tomorrow" : d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      return '<button type="button" data-d="' + o + '" class="' + (o === dayOff ? "on" : "") + '"><small>' + d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).toUpperCase() + "</small>" + lab + "</button>";
    }).join("");
    if (!games.length) return '<div class="bp-days">' + days + '</div><p class="bp-note">No games on this day.</p>';
    return '<div class="bp-days">' + days + '</div><div class="bp-games">' + games.map(gameCard).join("") + "</div>";
  }
  function picked(gid, market, pick) { return slip.some(function (s) { return s.gid === gid && s.market === market && s.pick === pick; }); }
  function btn(g, market, pick, line, odds, label) {
    var off = g.final || odds == null;
    return '<button type="button" class="bp-odd' + (picked(g.id, market, pick) ? " on" : "") + (off ? " off" : "") + '" data-g="' + esc(g.id) + '" data-m="' + market + '" data-p="' + pick + '"' + (off ? " disabled" : "") + ">" +
      (label ? "<small>" + esc(label) + "</small>" : "") + "<b>" + esc(fmtOdds(odds)) + "</b></button>";
  }
  function gameCard(g) {
    var L = g.lines || {}, sp = L.spread, to = L.total, ml = L.ml || {};
    var status = g.state === "in" ? '<span class="bp-live"><i></i>LIVE</span> ' + esc(g.detail) : g.final ? "Final" :
      new Date(g.when).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    var row = function (side) {
      var t = g[side], spread = sp ? btn(g, "spread", side, sp[side], sp[side + "Odds"], fmtLine(sp[side])) : btn(g, "spread", side, null, null, "");
      var tot = to ? btn(g, "total", side === "away" ? "over" : "under", to.line, side === "away" ? to.overOdds : to.underOdds, (side === "away" ? "O " : "U ") + to.line) : btn(g, "total", side === "away" ? "over" : "under", null, null, "");
      return '<div class="bp-team"><div class="bp-tn"><img alt="" src="' + esc(t.logo) + '" onerror="this.style.visibility=\'hidden\'"><span><b><i class="bp-full">' + esc(t.name) + '</i><i class="bp-tri">' + esc(t.tri) + "</i></b><small>" + esc(t.rec) + "</small></span>" +
        (g.state !== "pre" ? '<em class="bp-sc">' + esc(t.score) + "</em>" : "") + "</div>" + spread + tot + btn(g, "ml", side, null, ml[side], "") + "</div>";
    };
    return '<article class="bp-game' + (g.state === "in" ? " live" : "") + '"><header><span>' + status + '</span><span class="bp-cols"><i>Spread</i><i>Total</i><i>Money</i></span></header>' +
      row("away") + row("home") + (g.lines ? "" : '<p class="bp-note small">No odds for this game yet.</p>') + "</article>";
  }
  function drawMine(signed) {
    if (!signed) return '<p class="bp-note"><a href="account.html">Sign in</a> to bet your points and see your bets here.</p>';
    if (!myBets) return '<p class="bp-note">Loading your bets…</p>';
    if (!myBets.length) return '<p class="bp-note">No bets yet: pick a price on the Games tab.</p>';
    return '<div class="bp-mine">' + myBets.map(function (b) {
      var what = b.market === "ml" ? (b.pick === "home" ? b.home : b.away) + " to win" : b.market === "spread" ? (b.pick === "home" ? b.home : b.away) + " " + fmtLine(+b.line) : (b.pick === "over" ? "Over " : "Under ") + b.line;
      var pays = b.stake + toWin(b.stake, b.odds);
      return '<div class="bp-bet ' + esc(b.status) + '"><div><b>' + esc(what) + "</b> <span>" + esc(fmtOdds(b.odds)) + "</span><small>" + esc(b.away) + " @ " + esc(b.home) + " · " + esc(b.game_day) + (b.live ? " · live" : "") + "</small></div>" +
        '<div class="bp-bet-r"><span class="bp-chip ' + esc(b.status) + '">' + esc({ open: "Open", won: "Won", lost: "Lost", push: "Push", void: "Void" }[b.status] || b.status) + "</span>" +
        "<small>" + b.stake + " to win " + (pays - b.stake) + (b.status === "won" ? " · paid " + b.payout : "") + (b.result ? " · " + esc(b.result) : "") + "</small></div></div>";
    }).join("") + "</div>";
  }
  function drawSlip(signed) {
    if (!slip.length) return "";
    var total = 0, win = 0;
    var items = slip.map(function (s, i) {
      total += s.stake || 0; win += s.stake ? toWin(s.stake, s.odds) : 0;
      return '<div class="bp-sel" data-i="' + i + '"><div class="bp-sel-h"><b>' + esc(s.label) + "</b><span>" + esc(fmtOdds(s.odds)) + '</span><button type="button" class="bp-x" aria-label="Remove">' +
        '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="#cfd3d8" d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/></svg></button></div>' +
        "<small>" + esc(s.game) + "</small>" +
        '<div class="bp-stake"><input type="number" inputmode="numeric" min="10" step="5" placeholder="Stake" value="' + (s.stake || "") + '"><span class="bp-quick">' +
        [25, 100, 250].map(function (q) { return '<button type="button" data-q="' + q + '">' + q + "</button>"; }).join("") + '<button type="button" data-q="max">Max</button></span></div>' +
        (s.err ? '<p class="bp-err">' + esc(s.err) + (s.moved ? ' <button type="button" class="bp-accept">Accept ' + esc(fmtOdds(s.moved.odds)) + "</button>" : "") + "</p>" : "") +
        (s.ok ? '<p class="bp-ok">Placed.</p>' : "") + "</div>";
    }).join("");
    return '<div class="bp-slip"><div class="bp-slip-h"><b>Bet slip</b><span>' + slip.length + " pick" + (slip.length > 1 ? "s" : "") + '</span><button type="button" class="bp-clear">Clear</button></div>' +
      '<div class="bp-sels">' + items + '</div><div class="bp-slip-f"><span>Stake <b>' + total + "</b> · To win <b>" + win + "</b></span>" +
      (signed ? '<button type="button" class="gm-btn bp-place"' + (total >= 10 ? "" : " disabled") + ">Place bet" + (slip.length > 1 ? "s" : "") + "</button>" : '<a class="gm-btn" href="account.html">Sign in to bet</a>') + "</div></div>";
  }

  // ------------------------------------------------------------ doing
  function bind() {
    root.querySelectorAll(".bp-tabs button").forEach(function (b) { b.addEventListener("click", function () { tab = b.getAttribute("data-t"); if (tab === "mine") loadMine(); draw(); }); });
    root.querySelectorAll(".bp-days button").forEach(function (b) { b.addEventListener("click", function () { dayOff = +b.getAttribute("data-d"); load().then(draw).catch(draw); }); });
    root.querySelectorAll(".bp-odd:not(.off)").forEach(function (b) {
      b.addEventListener("click", function () {
        var g = games.filter(function (x) { return x.id === b.getAttribute("data-g"); })[0]; if (!g) return;
        var m = b.getAttribute("data-m"), p = b.getAttribute("data-p");
        var at = -1; slip.forEach(function (s, i) { if (s.gid === g.id && s.market === m && s.pick === p) at = i; });
        if (at >= 0) { slip.splice(at, 1); draw(); return; }
        var o = offerOf(g, m, p); if (!o) return;
        slip.push({ gid: g.id, market: m, pick: p, odds: o.odds, line: o.line, label: o.label, game: g.away.tri + " @ " + g.home.tri, stake: 0 });
        draw();
      });
    });
    root.querySelectorAll(".bp-sel").forEach(function (el) {
      var i = +el.getAttribute("data-i"), s = slip[i], inp = el.querySelector("input");
      inp.addEventListener("input", function () { s.stake = Math.max(0, Math.floor(+inp.value || 0)); s.err = ""; updateFoot(); });
      el.querySelector(".bp-x").addEventListener("click", function () { slip.splice(i, 1); draw(); });
      el.querySelectorAll(".bp-quick button").forEach(function (q) { q.addEventListener("click", function () { var v = q.getAttribute("data-q"); s.stake = v === "max" ? Math.max(0, balance || 0) : +v; draw(); }); });
      var acc = el.querySelector(".bp-accept"); if (acc) acc.addEventListener("click", function () { s.odds = s.moved.odds; s.line = s.moved.line; s.label = labelOf(s); s.moved = null; s.err = ""; draw(); });
    });
    var clr = root.querySelector(".bp-clear"); if (clr) clr.addEventListener("click", function () { slip = []; draw(); });
    var pl = root.querySelector(".bp-place"); if (pl) pl.addEventListener("click", place);
  }
  function updateFoot() {
    var total = 0, win = 0; slip.forEach(function (s) { total += s.stake || 0; win += s.stake ? toWin(s.stake, s.odds) : 0; });
    var f = root.querySelector(".bp-slip-f span"); if (f) f.innerHTML = "Stake <b>" + total + "</b> · To win <b>" + win + "</b>";
    var pl = root.querySelector(".bp-place"); if (pl) pl.disabled = total < 10;
  }
  function labelOf(s) {
    var g = games.filter(function (x) { return x.id === s.gid; })[0] || { home: { tri: "" }, away: { tri: "" } };
    if (s.market === "ml") return g[s.pick].tri + " moneyline";
    if (s.market === "spread") return g[s.pick].tri + " " + fmtLine(s.line);
    return (s.pick === "over" ? "Over " : "Under ") + s.line;
  }
  function offerOf(g, m, p) {
    var L = g.lines; if (!L) return null;
    var o = null;
    if (m === "ml") o = { odds: L.ml[p], line: null };
    else if (m === "spread" && L.spread) o = { odds: L.spread[p + "Odds"], line: L.spread[p] };
    else if (m === "total" && L.total) o = { odds: L.total[p + "Odds"], line: L.total.line };
    if (!o || o.odds == null) return null;
    o.label = labelOf({ gid: g.id, market: m, pick: p, line: o.line });
    return o;
  }
  function place() {
    if (!API) return alertSlip("Betting isn't switched on here yet.");
    var token = A && A.token && A.token();
    if (!token) return alertSlip("Sign in first.");
    var todo = slip.filter(function (s) { return s.stake >= 10 && !s.ok; });
    if (!todo.length) return alertSlip("A bet is at least 10 points.");
    var pl = root.querySelector(".bp-place"); if (pl) { pl.disabled = true; pl.textContent = "Placing…"; }
    var chain = Promise.resolve();
    todo.forEach(function (s) {
      chain = chain.then(function () {
        return fetch(API + "/props/bet", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: token, event: s.gid, market: s.market, pick: s.pick, stake: s.stake, odds: s.odds, line: s.line }) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return [r.ok, j]; }); })
          .then(function (x) {
            if (x[0]) { s.ok = true; s.err = ""; if (x[1] && x[1].balance != null) balance = x[1].balance; }
            else { s.err = (x[1] && x[1].error) || "Couldn't place it."; s.moved = x[1] && x[1].moved || null; }
          }).catch(function () { s.err = "Couldn't reach the server."; });
      });
    });
    chain.then(function () {
      draw();
      if (slip.every(function (s) { return s.ok; })) setTimeout(function () { slip = []; myBets = null; tab = "mine"; loadMine(); draw(); }, 900);
      refreshBalance();
    });
  }
  function alertSlip(t) { var f = root.querySelector(".bp-slip-f span"); if (f) f.innerHTML = '<span class="bp-err">' + esc(t) + "</span>"; }
  function refreshBalance() {
    if (!A || !A.points || !A.user || !A.user()) { balance = null; return Promise.resolve(); }
    return A.points().then(function (p) { balance = p ? p.total : 0; var el = root.querySelector(".bp-bal b"); if (el) el.textContent = Number(balance).toLocaleString(); }).catch(function () {});
  }
  function loadMine() {
    if (!A || !A.user || !A.user()) return;
    A.ready.then(function (c) { return c.from("bets").select("*").order("created_at", { ascending: false }).limit(80); })
      .then(function (r) { myBets = (r && r.data) || []; if (tab === "mine") draw(); }).catch(function () { myBets = []; if (tab === "mine") draw(); });
  }
  function loadBoard() {
    var el = document.getElementById("bp-board");
    if (!A || !A.configured) { el.innerHTML = '<p class="bp-note">The leaderboard needs accounts switched on.</p>'; return; }
    A.ready.then(function (c) { return c.rpc("betting_board", { days: 7 }); }).then(function (r) {
      var rows = (r && r.data) || [];
      el.innerHTML = rows.length ? '<table class="bp-lb"><thead><tr><th>#</th><th>Bettor</th><th>Bets</th><th>Won</th><th>Profit</th></tr></thead><tbody>' + rows.map(function (x, i) {
        return "<tr><td>" + (i + 1) + '</td><td><a href="profile.html?u=' + encodeURIComponent(x.username) + '">@' + esc(x.username) + "</a></td><td>" + x.bets + "</td><td>" + x.won + '</td><td class="' + (x.profit >= 0 ? "up" : "dn") + '">' + (x.profit > 0 ? "+" : "") + x.profit + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="bp-note">No settled bets this week yet.</p>';
    }).catch(function () { el.innerHTML = '<p class="bp-note">The leaderboard opens once Betting Props is switched on.</p>'; });
  }

  // ------------------------------------------------------------ start
  root.innerHTML = '<p class="bp-note">Loading tonight&rsquo;s games and odds…</p>';
  if (A && A.onChange) A.onChange(function () { refreshBalance(); });
  load().then(function () { draw(); refreshBalance(); }).catch(function () { root.innerHTML = '<p class="bp-note">Couldn&rsquo;t load the games. Try again in a moment.</p>'; });
  // live prices and scores: every 30 seconds while the page is open (the slip and its stakes stay as they are)
  poll = setInterval(function () {
    if (document.hidden || tab !== "games") return;
    var active = document.activeElement && root.contains(document.activeElement) && document.activeElement.tagName === "INPUT";
    load().then(function () { if (!active) draw(); }).catch(function () {});
  }, 30000);
})();
