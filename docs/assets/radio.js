/* Bradley Radio: a live game's play-by-play, read out loud, on every page of the website.

   Started from the PLAY BY PLAY window (its radio button). Once on, a little radio sits in the bottom-right corner of
   every page (sound coming out of it while it talks); it keeps reading the game's new plays as they happen while you
   move around the site. Click it and it opens up: the plays scroll in a glass window across the top half of the
   screen, and a big cartoon radio fills the bottom half -- volume knob, tuning knob (the other games), back (the
   play before), pause, live (the newest play) and the off button; the antenna and the speaker do things too. Click
   anywhere else and it shrinks back into its corner. What it's tuned to, the volume and on/off are kept in this
   browser, so the next page picks up where the last one left off.

   The plays come straight from ESPN's public NBA feed (the same one the live windows use). The voice is the
   browser's own (speechSynthesis). */
(function () {
  if (window.BARadio) return;
  var KEY = "ba:radio", ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
  var st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { st = {}; }
  if (typeof st.vol !== "number") st.vol = 0.85;
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ on: st.on, game: st.game, vol: st.vol, last: st.last, paused: st.paused })); } catch (e) {} }
  var plays = [], cur = -1, queue = [], talking = false, timer = null, fab = null, stage = null, needTap = false, final = false, voice = null;
  var synth = window.speechSynthesis;

  // ---------------------------------------------------------------- the voice
  function pickVoice() {
    if (!synth) return null;
    var vs = synth.getVoices() || [];
    var want = [/Google US English/i, /Daniel/i, /Alex/i, /Aaron/i, /Microsoft (Guy|Andrew|Christopher|Davis)/i, /en-US/i, /^en/i];
    for (var i = 0; i < want.length; i++) {
      var v = vs.filter(function (x) { return want[i].test(x.name) || want[i].test(x.lang); })[0];
      if (v) return v;
    }
    return vs[0] || null;
  }
  if (synth) { voice = pickVoice(); synth.onvoiceschanged = function () { voice = pickVoice(); }; }

  function spoken(p) {
    // "1st quarter, 8:42. Jayson Tatum makes 26-foot three point jumper. Celtics 23, Knicks 19."
    var g = st.game || {}, per = p[1] <= 4 ? ["1st", "2nd", "3rd", "4th"][p[1] - 1] + " quarter" : "overtime";
    var txt = String(p[3]).replace(/\bft\b/g, "feet").replace(/-foot\b/g, " foot").replace(/\(([^)]+)\)/g, ", $1,");
    var line = per + ", " + String(p[2]).replace(/^0:/, "") + ". " + txt + ".";
    if (p[4] > 0 && g.home && g.away) line += " " + (g.away.name || g.away.tri) + " " + p[7] + ", " + (g.home.name || g.home.tri) + " " + p[6] + ".";
    return line;
  }
  function say(text, done) {
    if (!synth || !st.on) { if (done) done(); return; }
    var u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.rate = 1.04; u.pitch = 0.95; u.volume = Math.max(0, Math.min(1, st.vol));
    u.onstart = function () { talking = true; needTap = false; paint(); };
    u.onboundary = function () { if (stage) { stage.classList.remove("beat"); void stage.offsetWidth; stage.classList.add("beat"); } };
    u.onend = function () { talking = false; paint(); if (done) done(); };
    u.onerror = function (e) {
      talking = false;
      if (e && /not-allowed/.test(e.error || "")) { needTap = true; queue.unshift(text); }
      paint();
      if (done && !needTap) done();
    };
    synth.speak(u);
  }
  function pump() {
    if (talking || needTap || st.paused || !queue.length) return;
    var item = queue.shift();
    if (typeof item === "string") { say(item, pump); return; }
    cur = item; st.last = plays[item] ? plays[item][0] : st.last; save(); paintList();
    say(spoken(plays[item]), pump);
  }

  // ---------------------------------------------------------------- the jingle (station ident) and a little static
  var ac = null;
  function audio() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); } catch (e) { ac = null; } return ac; }
  function jingle() {
    var a = audio(); if (!a) return;
    var t = a.currentTime + 0.02;
    [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
      var o = a.createOscillator(), g = a.createGain();
      o.type = "triangle"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.12); g.gain.linearRampToValueAtTime(0.18 * st.vol, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.12 + 0.6);
      o.connect(g); g.connect(a.destination); o.start(t + i * 0.12); o.stop(t + i * 0.12 + 0.65);
    });
  }
  function staticBurst(ms) {
    var a = audio(); if (!a) return;
    var n = Math.floor(a.sampleRate * (ms || 300) / 1000), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var s = a.createBufferSource(), g = a.createGain(), f = a.createBiquadFilter();
    f.type = "bandpass"; f.frequency.value = 1800; g.gain.value = 0.08 * st.vol;
    s.buffer = b; s.connect(f); f.connect(g); g.connect(a.destination); s.start();
  }

  // ---------------------------------------------------------------- the game's plays (polled while it's on)
  function parse(s) {
    var sides = {};
    ((((s.header || {}).competitions || [])[0] || {}).competitors || []).forEach(function (c) { sides[String(c.team && c.team.id)] = c.homeAway; });
    var out = [];
    (s.plays || []).forEach(function (pl) {
      var txt = String(pl.text || ""); if (!txt) return;
      var sd = pl.team && sides[String(pl.team.id)];
      out.push([String(pl.id), (pl.period && pl.period.number) || 0, (pl.clock && pl.clock.displayValue) || "", txt,
        pl.scoringPlay ? Number(pl.scoreValue) || 0 : 0, sd === "home" ? 0 : sd === "away" ? 1 : -1, Number(pl.homeScore) || 0, Number(pl.awayScore) || 0]);
    });
    var state = ((((s.header || {}).competitions || [])[0] || {}).status || {}).type || {};
    return { plays: out, final: state.state === "post" };
  }
  function poll() {
    clearTimeout(timer);
    if (!st.on || !st.game) return;
    fetch(ESPN + "summary?event=" + encodeURIComponent(st.game.id)).then(function (r) { return r.json(); }).then(function (s) {
      var got = parse(s), was = plays.length;
      plays = got.plays;
      var at = st.last ? plays.map(function (p) { return p[0]; }).indexOf(st.last) : -1;
      if (st.last == null || at < 0) {
        // just tuned in: the newest play first
        if (plays.length) queue.push(plays.length - 1);
      } else {
        for (var i = at + 1; i < plays.length; i++) if (queue.indexOf(i) < 0 && i !== cur) queue.push(i);
        var waiting = queue.filter(function (q) { return typeof q === "number"; });
        if (waiting.length > 5) {                    // (fell behind: the last three, after a word about it)
          queue = ["Catching up."].concat(waiting.slice(-3));
        }
      }
      if (got.final && !final) {
        final = true;
        var last = plays[plays.length - 1], g = st.game;
        if (last && g.home) queue.push("That's the final. " + (g.away.name || g.away.tri) + " " + last[7] + ", " + (g.home.name || g.home.tri) + " " + last[6] + ". You've been listening to Bradley Radio.");
      }
      if (plays.length !== was) paintList();
      pump();
    }).catch(function () {}).then(function () { if (st.on && !final) timer = setTimeout(poll, document.hidden ? 15000 : 5000); });
  }

  // ---------------------------------------------------------------- the radio in the corner, and opened up
  var BIG = '<svg class="br-radio" viewBox="0 0 420 320" role="img" aria-label="Bradley Radio">' +
    '<defs><linearGradient id="brBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#D06A0A"/><stop offset="1" stop-color="#A44F05"/></linearGradient>' +
    '<linearGradient id="brPanel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a4a"/><stop offset=".45" stop-color="#2b2b2b"/><stop offset="1" stop-color="#1a1714"/></linearGradient>' +
    '<linearGradient id="brChrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#666"/><stop offset=".35" stop-color="#eee"/><stop offset=".7" stop-color="#555"/><stop offset="1" stop-color="#333"/></linearGradient>' +
    '<radialGradient id="brKnob" cx=".45" cy=".4" r=".6"><stop offset="0" stop-color="#E7A86A"/><stop offset="1" stop-color="#B9773C"/></radialGradient></defs>' +
    '<g class="br-ant" data-act="antenna"><path d="M330 76 L70 22" stroke="#8a8a8a" stroke-width="9" stroke-linecap="round"/><circle cx="68" cy="22" r="7" fill="#9a9a9a"/><circle cx="332" cy="74" r="13" fill="#7a7a7a"/></g>' +
    '<rect x="6" y="124" width="22" height="64" rx="6" fill="url(#brChrome)"/><rect x="392" y="124" width="22" height="64" rx="6" fill="url(#brChrome)"/>' +
    '<rect x="22" y="72" width="376" height="240" rx="38" fill="url(#brBody)"/>' +
    '<rect x="42" y="90" width="336" height="128" rx="14" fill="#F7C98F"/>' +
    '<g class="br-grille">' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (i) { return '<rect x="42" y="' + (96 + i * 12.4) + '" width="336" height="6" fill="#C9A17A"/>'; }).join("") + "</g>" +
    '<g class="br-spk" data-act="speaker"><circle cx="138" cy="154" r="56" fill="#7a5a3a" opacity=".55"/><circle class="br-cone" cx="138" cy="154" r="30" fill="#5b432c" opacity=".55"/></g>' +
    '<text class="br-call" x="300" y="138" text-anchor="middle">BRADLEY</text><text class="br-call2" x="300" y="162" text-anchor="middle">RADIO 98.4</text>' +
    '<text class="br-onair" x="300" y="188" text-anchor="middle">● ON AIR</text>' +
    '<rect x="42" y="228" width="336" height="70" rx="12" fill="url(#brPanel)"/>' +
    '<g class="br-knob br-vol" data-act="vol" transform="translate(88 263)"><circle r="27" fill="#0b0b0b"/><circle r="20" fill="url(#brKnob)"/><rect class="br-tick" x="-2" y="-19" width="4" height="10" rx="2" fill="#4a2a10"/></g>' +
    '<g class="br-knob br-tune" data-act="tune" transform="translate(332 263)"><circle r="27" fill="#0b0b0b"/><circle r="20" fill="url(#brKnob)"/><rect class="br-tick" x="-2" y="-19" width="4" height="10" rx="2" fill="#4a2a10"/></g>' +
    '<rect x="132" y="238" width="156" height="50" rx="8" fill="#1d1d1d"/>' +
    '<text class="br-dial" x="210" y="259" text-anchor="middle"></text>' +
    '<rect x="140" y="246" width="140" height="1" fill="#555"/><rect class="br-needle" x="208" y="240" width="3" height="12" rx="1" fill="#D8141C"/>' +
    '<g class="br-btns">' +
    '<g data-act="back" class="br-b" transform="translate(150 267)"><rect width="26" height="16" rx="8" fill="#7d7d7d"/><path d="M17 4 L9 8 L17 12 Z M9 4 h-2 v8 h2 Z" fill="#1d1d1d"/></g>' +
    '<g data-act="pause" class="br-b" transform="translate(182 267)"><rect width="26" height="16" rx="8" fill="#7d7d7d"/><path class="br-pp" d="M10 4 h2.6 v8 H10 Z M14.4 4 H17 v8 h-2.6 Z" fill="#1d1d1d"/></g>' +
    '<g data-act="live" class="br-b" transform="translate(214 267)"><rect width="26" height="16" rx="8" fill="#7d7d7d"/><path d="M9 4 L17 8 L9 12 Z M17 4 h2 v8 h-2 Z" fill="#1d1d1d"/></g>' +
    '<g data-act="off" class="br-b br-off" transform="translate(246 267)"><rect width="26" height="16" rx="8" fill="#8a2a22"/><path d="M13 3.6 v4.2 M10 5.6 a4.2 4.2 0 1 0 6 0" stroke="#f3d6d0" stroke-width="1.7" fill="none" stroke-linecap="round"/></g>' +
    "</g></svg>";
  var MINI = '<svg viewBox="0 0 120 96" aria-hidden="true"><path d="M14 22 L92 6" stroke="#9a9a9a" stroke-width="5" stroke-linecap="round"/><circle cx="93" cy="7" r="6" fill="#8a8a8a"/>' +
    '<rect x="4" y="30" width="112" height="62" rx="14" fill="#C2600A"/><rect x="12" y="36" width="96" height="32" rx="5" fill="#F7C98F"/>' +
    '<g fill="#C9A17A"><rect x="12" y="39" width="96" height="3"/><rect x="12" y="45" width="96" height="3"/><rect x="12" y="51" width="96" height="3"/><rect x="12" y="57" width="96" height="3"/><rect x="12" y="63" width="96" height="3"/></g>' +
    '<circle cx="40" cy="52" r="13" fill="#8a6a4a" opacity=".55"/><rect x="12" y="72" width="96" height="15" rx="3" fill="#2a2a2a"/>' +
    '<circle cx="24" cy="79.5" r="5" fill="#C88A4A"/><circle cx="96" cy="79.5" r="5" fill="#C88A4A"/><rect x="62" y="73" width="2.6" height="13" fill="#d11"/></svg>';

  function ensureFab() {
    if (fab) return fab;
    fab = document.createElement("button");
    fab.type = "button"; fab.className = "br-fab"; fab.setAttribute("aria-label", "Bradley Radio");
    fab.innerHTML = '<i class="br-w w1"></i><i class="br-w w2"></i><i class="br-w w3"></i>' + MINI + '<b class="br-tap">Tap to listen</b>';
    fab.addEventListener("click", function () {
      if (needTap) { needTap = false; audio(); pump(); paint(); }
      open();
    });
    document.body.appendChild(fab);
    return fab;
  }
  function open() {
    if (!stage) {
      stage = document.createElement("div");
      stage.className = "br-stage";
      stage.innerHTML = '<div class="br-top"><div class="br-list-h"><span class="br-live-dot"></span><b class="br-title"></b><small class="br-sub"></small></div><div class="br-list"></div></div>' +
        '<div class="br-bottom">' + BIG + '<div class="br-hint">Knobs: volume (left) and station (right) · buttons: back, pause, live, off · click outside to close</div></div>';
      stage.addEventListener("click", function (e) {
        var t = e.target.closest ? e.target.closest("[data-act]") : null;
        if (t) { act(t.getAttribute("data-act"), t, e); return; }
        if (!e.target.closest(".br-radio") && !e.target.closest(".br-list") && !e.target.closest(".br-list-h")) close();
      });
      // the volume knob turns by dragging around it too
      var vol = stage.querySelector(".br-vol"), dragging = false;
      vol.addEventListener("pointerdown", function (e) { dragging = true; vol.setPointerCapture(e.pointerId); e.preventDefault(); });
      vol.addEventListener("pointermove", function (e) {
        if (!dragging) return;
        var r = vol.getBoundingClientRect(), a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI + 90;
        if (a > 180) a -= 360;
        st.vol = Math.max(0, Math.min(1, (a + 135) / 270)); save(); paint();
      });
      vol.addEventListener("pointerup", function () { if (dragging) { dragging = false; vol._dragged = true; } });
      document.body.appendChild(stage);
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && stage.classList.contains("open")) close(); });
    }
    var r = fab ? fab.getBoundingClientRect() : { left: innerWidth - 60, top: innerHeight - 60, width: 0, height: 0 };
    stage.style.setProperty("--fx", (r.left + r.width / 2) + "px");
    stage.style.setProperty("--fy", (r.top + r.height / 2) + "px");
    stage.classList.remove("closing");
    stage.classList.add("open");
    document.documentElement.classList.add("br-open");
    paint(); paintList();
  }
  function close() {
    if (!stage || !stage.classList.contains("open")) return;
    stage.classList.add("closing");
    setTimeout(function () { stage.classList.remove("open", "closing"); document.documentElement.classList.remove("br-open"); }, 260);
  }
  function act(what, node, e) {
    audio();
    if (what === "vol") {
      if (node._dragged) { node._dragged = false; return; }
      var r = node.getBoundingClientRect();
      st.vol = Math.max(0, Math.min(1, st.vol + (e.clientX < r.left + r.width / 2 ? -0.15 : 0.15)));
      save(); paint(); staticBurst(120);
    } else if (what === "tune") { nextStation(); }
    else if (what === "back") {
      var b = Math.max(0, (cur < 0 ? plays.length - 1 : cur) - 1);
      if (plays[b]) { if (synth) synth.cancel(); talking = false; queue = [b].concat(queue.filter(function (q) { return typeof q !== "number" || q > b; })); pump(); }
    } else if (what === "pause") {
      st.paused = !st.paused; save();
      if (st.paused && synth) { synth.cancel(); talking = false; } else pump();
      paint();
    } else if (what === "live") {
      if (synth) synth.cancel(); talking = false; st.paused = false;
      queue = plays.length ? [plays.length - 1] : []; pump(); paint();
    } else if (what === "off") { off(); }
    else if (what === "antenna") { node.classList.remove("wig"); void node.getBBox(); node.classList.add("wig"); staticBurst(350); }
    else if (what === "speaker") { stage.classList.remove("beat"); void stage.offsetWidth; stage.classList.add("beat"); staticBurst(90); }
  }
  function nextStation() {
    staticBurst(400);
    fetch(ESPN + "scoreboard").then(function (r) { return r.json(); }).then(function (sb) {
      var games = (sb.events || []).map(function (ev) {
        var c = (ev.competitions || [])[0] || {}, h = {}, a = {};
        (c.competitors || []).forEach(function (t) {
          var x = { tri: (t.team || {}).abbreviation, name: (t.team || {}).shortDisplayName || (t.team || {}).name, logo: (t.team || {}).logo, color: "#" + ((t.team || {}).color || "999") };
          if (t.homeAway === "home") h = x; else a = x;
        });
        return { id: String(ev.id), home: h, away: a };
      });
      if (!games.length) return;
      var i = games.map(function (g) { return g.id; }).indexOf(st.game && st.game.id);
      tune(games[(i + 1) % games.length]);
    }).catch(function () {});
  }
  function off() {
    st.on = false; save();
    if (synth) synth.cancel();
    clearTimeout(timer); queue = []; talking = false;
    close();
    if (fab) { fab.classList.add("bye"); setTimeout(function () { if (fab) { fab.remove(); fab = null; } }, 400); }
  }

  function paint() {
    if (fab) {
      fab.classList.toggle("talk", talking && !st.paused);
      fab.classList.toggle("need", needTap);
      fab.classList.toggle("paused", !!st.paused);
    }
    if (!stage) return;
    stage.classList.toggle("talk", talking && !st.paused);
    var g = st.game || {}, tick = stage.querySelector(".br-vol .br-tick");
    stage.querySelector(".br-vol").setAttribute("transform", "translate(88 263) rotate(" + (-135 + 270 * st.vol) + ")");
    var dial = stage.querySelector(".br-dial");
    dial.textContent = (g.away && g.home) ? (g.away.tri + " @ " + g.home.tri) : "BRADLEY 98.4";
    stage.querySelector(".br-needle").setAttribute("x", String(140 + ((parseInt(String(g.id || "0").slice(-3), 10) || 0) % 140)));
    stage.querySelector(".br-pp").setAttribute("d", st.paused ? "M10 4 L18 8 L10 12 Z" : "M10 4 h2.6 v8 H10 Z M14.4 4 H17 v8 h-2.6 Z");
    stage.querySelector(".br-onair").textContent = st.paused ? "❚❚ PAUSED" : needTap ? "TAP TO LISTEN" : "● ON AIR";
    stage.querySelector(".br-title").textContent = (g.away && g.home) ? (g.away.name + " at " + g.home.name) : "Bradley Radio";
    stage.querySelector(".br-sub").textContent = "Bradley Radio · live play-by-play · volume " + Math.round(st.vol * 100) + "%";
    if (tick) tick.setAttribute("fill", "#4a2a10");
  }
  function paintList() {
    if (!stage) return;
    var g = st.game || {}, box = stage.querySelector(".br-list");
    var rows = plays.slice(-60).reverse().map(function (p, k) {
      var i = plays.length - 1 - k, team = p[5] === 0 ? g.home : p[5] === 1 ? g.away : null;
      var per = p[1] <= 4 ? "Q" + p[1] : "OT";
      return '<div class="br-row' + (i === cur ? " now" : "") + (p[4] > 0 ? " sc" : "") + '" style="--tc:' + ((team && team.color) || "#777") + '">' +
        '<span class="t">' + per + " " + esc(p[2]) + '</span><span class="x">' + esc(p[3]) + '</span><span class="p">' + (p[4] > 0 ? "+" + p[4] : "") + "</span>" +
        '<span class="s">' + p[7] + "–" + p[6] + "</span></div>";
    }).join("");
    box.innerHTML = rows || '<div class="br-row"><span class="x">Waiting for the first play…</span></div>';
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function tune(game, fromEl) {
    if (!game || !game.id) return;
    var changed = !st.game || st.game.id !== game.id;
    st.on = true; st.paused = false; st.game = game;
    if (changed) { st.last = null; plays = []; cur = -1; final = false; }
    save();
    if (synth) synth.cancel();
    talking = false; queue = [];
    ensureFab().classList.remove("bye");
    if (fromEl && fab && fab.animate) {                // (the radio flies from the window's button into its corner)
      var a = fromEl.getBoundingClientRect(), b = fab.getBoundingClientRect();
      fab.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (a.top - b.top) + "px) scale(1.6)", opacity: 0.4 }, { transform: "none", opacity: 1 }],
        { duration: 650, easing: "cubic-bezier(.22,1,.36,1)" });
    }
    jingle();
    queue.push("This is Bradley Radio, live play by play. " + (game.away.name || game.away.tri) + " at " + (game.home.name || game.home.tri) + ".");
    setTimeout(pump, 700);
    poll(); paint(); paintList();
  }

  window.BARadio = { tune: tune, open: function () { if (st.on) { ensureFab(); open(); } }, off: off };

  // a page opened while the radio is on: it's back in its corner and keeps going (a browser may want one tap first)
  function resume() {
    if (!st.on || !st.game) return;
    ensureFab();
    if (st.paused) { paint(); poll(); return; }
    poll(); paint();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", resume); else resume();
})();
