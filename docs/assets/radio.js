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
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ on: st.on, game: st.game, vol: st.vol, last: st.last, paused: st.paused, follow: st.follow })); } catch (e) {} }
  // pos: the next play to read. Following live (st.follow), it keeps up with the newest plays; started from a play in
  // the list (or an archive from the start), it reads on from there, play after play.
  var plays = [], cur = -1, pos = null, queue = [], talking = false, timer = null, fab = null, stage = null, needTap = false, final = false, voice = null, live = false;
  var synth = window.speechSynthesis;

  // ---------------------------------------------------------------- the voice
  function pickVoice() {
    if (!synth) return null;
    var vs = (synth.getVoices() || []).filter(function (x) { return /^en([-_]|$)/i.test(x.lang || ""); });   // (English only: never Spanish)
    var want = [/Andrew.*Natural/i, /Guy.*Natural/i, /Christopher.*Natural/i, /Eric.*Natural/i, /Roger.*Natural/i, /Steffan.*Natural/i, /Brian.*Natural/i,
      /Google UK English Male/i, /^Daniel/i, /^Alex$/i, /^Aaron/i, /^Evan/i, /^Tom$/i, /Microsoft (Guy|Andrew|Christopher|Davis|David|Mark)/i, /Google US English/i];
    for (var i = 0; i < want.length; i++) {
      var v = vs.filter(function (x) { return want[i].test(x.name); })[0];
      if (v) return v;
    }
    return vs.filter(function (x) { return /en-US/i.test(x.lang); })[0] || vs[0] || null;
  }
  if (synth) { voice = pickVoice(); synth.onvoiceschanged = function () { voice = pickVoice(); }; }

  // ---------------------------------------------------------------- the call: a play said the way it's said on the radio
  function teamName(side) { var g = st.game || {}, t = side === 0 ? g.home : g.away; return t ? (t.name || t.tri) : ""; }
  function scoreLine(p) {
    var h = p[6], a = p[7];
    if (h === a) return "We're tied at " + h + ".";
    return teamName(h > a ? 0 : 1) + " lead it, " + Math.max(h, a) + " to " + Math.min(h, a) + ".";
  }
  function pick(list, seed) { return list[Math.abs(seed) % list.length]; }
  function spoken(p) {
    var txt = String(p[3]), seed = parseInt(String(p[0]).slice(-4), 10) || 0, m, line = "";
    var feet = (txt.match(/(\d+)-foot/) || [])[1];
    var ast = (txt.match(/\(([^)]+?) assists\)/i) || [])[1];
    if ((m = txt.match(/^(.+?) makes free throw (\d) of (\d)/i))) line = m[1] + " at the line... " + (m[2] === m[3] ? "knocks down the last one." : pick(["hits the first.", "good on number " + m[2] + "."], seed));
    else if ((m = txt.match(/^(.+?) misses free throw (\d) of (\d)/i))) line = m[1] + " at the line... misses number " + m[2] + ".";
    else if ((m = txt.match(/^(.+?) makes .*three point/i))) line = m[1] + (feet ? " from " + feet + " feet" : " from deep") + "... " + pick(["BANG! Got it!", "for three... GOOD!", "it's IN! Three!", "SPLASH! Three ball!"], seed) + (ast ? " Dished by " + ast + "." : "");
    else if ((m = txt.match(/^(.+?) makes .*(dunk|alley oop)/i))) line = m[1] + "... " + pick(["THROWS IT DOWN!", "slams it home!", "with the hammer!"], seed) + (ast ? " " + ast + " with the feed." : "");
    else if ((m = txt.match(/^(.+?) makes .*(layup|finger roll)/i))) line = m[1] + " gets to the rim... " + pick(["lays it in.", "scoops it home.", "and it's good."], seed) + (ast ? " " + ast + " with the assist." : "");
    else if ((m = txt.match(/^(.+?) makes (.+)/i))) line = m[1] + (feet ? ", " + feet + " footer" : "") + "... " + pick(["good!", "knocks it down.", "money."], seed) + (ast ? " Assist, " + ast + "." : "");
    else if ((m = txt.match(/^(.+?) misses .*three point/i))) line = m[1] + " for three... " + pick(["no good.", "off the iron.", "rims out."], seed);
    else if ((m = txt.match(/^(.+?) misses (.+)/i))) line = m[1] + (feet ? " from " + feet : "") + "... " + pick(["no good.", "won't go.", "off the mark."], seed);
    else if ((m = txt.match(/^(.+?) blocks (.+?)'s/i))) line = "REJECTED by " + m[1] + "!";
    else if ((m = txt.match(/^(.+?) offensive rebound/i))) line = "Offensive board, " + m[1] + ".";
    else if ((m = txt.match(/^(.+?) defensive rebound/i))) line = "Rebound, " + m[1] + ".";
    else if ((m = txt.match(/\((.+?) steals\)/i))) line = pick(["Picked off! ", "Stolen! "], seed) + m[1] + " with the steal.";
    else if ((m = txt.match(/^(.+?) (bad pass|lost ball|traveling|offensive foul turnover|turnover)/i))) line = "Turnover, " + m[1] + ".";
    else if ((m = txt.match(/^(.+?) shooting foul/i))) line = "Foul, " + m[1] + ". Free throws coming.";
    else if ((m = txt.match(/^(.+?) (personal|loose ball|offensive) foul/i))) line = "Whistle. Foul on " + m[1] + ".";
    else if ((m = txt.match(/^(.+?) enters the game for (.+)/i))) line = m[1] + " checks in for " + m[2] + ".";
    else if (/timeout/i.test(txt)) line = txt.replace(/full timeout/i, "timeout") + ". We'll be right back on Bradley Radio.";
    else if (/jump ?ball/i.test(txt)) line = "And we're under way. " + txt.replace(/vs\./, "against") + ".";
    else line = txt.replace(/\(([^)]+)\)/g, ", $1,") + ".";
    line = line.replace(/\bft\b/g, "feet").replace(/-foot\b/g, " foot");
    if (p[4] > 0) line += " " + scoreLine(p);
    // the clock, now and then (a new quarter, the last two minutes, every so often)
    var prev = cur > 0 ? plays[cur - 1] : null, clock = String(p[2]).replace(/^0:/, "");
    var per = p[1] <= 4 ? ["first", "second", "third", "fourth"][p[1] - 1] + " quarter" : "overtime";
    if (!prev || prev[1] !== p[1]) line = "In the " + per + ", " + clock + " on the clock. " + line;
    else if (p[1] >= 4 && /^[0-1]:|^\d{1,2}\.\d/.test(String(p[2])) && seed % 3 === 0) line = clock + " to go. " + line;
    else if (seed % 9 === 0) line = clock + " left in the " + per + ". " + line;
    return line;
  }
  function say(text, done) {
    if (!synth || !st.on) { if (done) done(); return; }
    var u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : "en-US";
    u.rate = /!/.test(text) ? 1.14 : 1.07; u.pitch = 0.9; u.volume = Math.max(0, Math.min(1, st.vol));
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
    if (talking || needTap || st.paused) return;
    if (queue.length) { say(queue.shift(), pump); return; }          // (words of the station's own: the intro, "catching up"...)
    if (pos == null || pos >= plays.length) return;
    if (st.follow && plays.length - pos > 5) { pos = plays.length - 3; say("Catching up to the action.", pump); return; }
    var i = pos++;
    cur = i; st.last = plays[i][0]; save(); paintList();
    say(spoken(plays[i]), pump);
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
    return { plays: out, final: state.state === "post", live: state.state === "in" };
  }
  function poll() {
    clearTimeout(timer);
    if (!st.on || !st.game) return;
    fetch(ESPN + "summary?event=" + encodeURIComponent(st.game.id)).then(function (r) { return r.json(); }).then(function (s) {
      var got = parse(s), was = plays.length;
      plays = got.plays; live = got.live;
      if (pos == null && plays.length) {
        var at = st.last ? plays.map(function (p) { return p[0]; }).indexOf(st.last) : -1;
        // just tuned in: live, the newest play; an archive, from the opening tip; a page opened mid-listen, on from there
        pos = at >= 0 ? at + 1 : st.follow ? plays.length - 1 : 0;
      }
      if (got.final && !final && st.follow) {
        final = true;
        var last = plays[plays.length - 1], g = st.game;
        if (last && g.home && pos >= plays.length - 1) queue.push("That's the final. " + (g.away.name || g.away.tri) + " " + last[7] + ", " + (g.home.name || g.home.tri) + " " + last[6] + ". You've been listening to Bradley Radio.");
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
  // the radio in the corner: the same little set as the PLAY BY PLAY window's button, no box around it
  var MINI = '<svg viewBox="0 0 120 100" aria-hidden="true"><path class="ant" d="M60 30 L96 4" stroke="#BFBFBF" stroke-width="4" stroke-linecap="round"/><circle cx="97" cy="4" r="4" fill="#E6E6E6"/>' +
    '<rect x="6" y="28" width="108" height="66" rx="16" fill="#C2600A"/><rect x="6" y="28" width="108" height="10" rx="5" fill="#E07A1A" opacity=".55"/>' +
    '<rect x="14" y="38" width="58" height="46" rx="9" fill="#F7C98F"/><g fill="#C9A17A">' + [0, 1, 2, 3, 4, 5].map(function (i) { return '<rect x="14" y="' + (42 + i * 7) + '" width="58" height="3"/>'; }).join("") + "</g>" +
    '<circle class="cone" cx="43" cy="61" r="13" fill="#8a6a4a" opacity=".6"/><rect x="78" y="38" width="28" height="18" rx="3" fill="#2a2420"/><rect class="ndl" x="90" y="40" width="2" height="14" fill="#E0211B"/>' +
    '<circle cx="85" cy="72" r="8" fill="#2a2420"/><circle cx="85" cy="72" r="5.5" fill="#E7A86A"/><circle cx="102" cy="72" r="6" fill="#2a2420"/><circle cx="102" cy="72" r="4" fill="#E7A86A"/></svg>';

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
        var row = e.target.closest ? e.target.closest(".br-row[data-i]") : null;
        if (row) { audio(); playFrom(+row.getAttribute("data-i")); return; }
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
      if (plays[b]) playFrom(b);
    } else if (what === "pause") {
      st.paused = !st.paused; save();
      if (st.paused && synth) { synth.cancel(); talking = false; } else pump();
      paint();
    } else if (what === "live") {
      goLive();
    } else if (what === "off") { off(); }
    else if (what === "antenna") { node.classList.remove("wig"); void node.getBBox(); node.classList.add("wig"); staticBurst(350); }
    else if (what === "speaker") { stage.classList.remove("beat"); void stage.offsetWidth; stage.classList.add("beat"); staticBurst(90); }
  }
  // read on from a play (clicked in the list, or back): everything after it, in order
  function playFrom(i) {
    if (synth) synth.cancel();
    talking = false; queue = []; st.paused = false; st.follow = false; pos = i; save();
    staticBurst(90); pump(); paint(); paintList();
  }
  function goLive() {
    if (synth) synth.cancel();
    talking = false; queue = []; st.paused = false; st.follow = true; pos = Math.max(0, plays.length - 1); save();
    pump(); paint(); paintList();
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
        return { id: String(ev.id), home: h, away: a, live: ((c.status || {}).type || {}).state === "in" };
      });
      if (!games.length) return;
      var i = games.map(function (g) { return g.id; }).indexOf(st.game && st.game.id);
      tune(games[(i + 1) % games.length]);
    }).catch(function () {});
  }
  function off() {
    st.on = false; save();
    if (synth) synth.cancel();
    clearTimeout(timer); queue = []; talking = false; pos = null;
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
    stage.querySelector(".br-sub").textContent = "Bradley Radio · " + (live ? (st.follow ? "live" : "replaying (LIVE is at the top)") : "archive") + " · click any play to listen from there · volume " + Math.round(st.vol * 100) + "%";
    if (tick) tick.setAttribute("fill", "#4a2a10");
  }
  function logo(t) { return t && t.logo ? '<img src="' + esc(t.logo) + '" alt="" width="16" height="16" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<i class="br-nologo"></i>'; }
  function paintList() {
    if (!stage) return;
    var g = st.game || {}, box = stage.querySelector(".br-list"), keep = box.scrollTop;
    // newest at the top, back to the opening tip; a live game's top row is the LIVE button
    var top = live || g.live ? '<button type="button" class="br-livepill' + (st.follow ? " on" : "") + '" data-act="live"><i></i>LIVE</button>' : "";
    var rows = plays.slice().reverse().map(function (p, k) {
      var i = plays.length - 1 - k, team = p[5] === 0 ? g.home : p[5] === 1 ? g.away : null;
      var per = p[1] <= 4 ? "Q" + p[1] : "OT";
      return '<div class="br-row' + (i === cur ? " now" : "") + (p[4] > 0 ? " sc" : "") + '" data-i="' + i + '" role="button" tabindex="0" title="Listen from here">' +
        '<span class="lg">' + (team ? logo(team) : '<i class="br-nologo"></i>') + '</span><span class="t">' + per + " " + esc(p[2]) + '</span><span class="x">' + esc(p[3]) + "</span>" +
        '<span class="p">' + (p[4] > 0 ? "+" + p[4] : "") + '</span><span class="s">' + logo(g.away) + p[7] + "–" + p[6] + logo(g.home) + "</span></div>";
    }).join("");
    box.innerHTML = top + (rows || '<div class="br-row"><span class="x">Waiting for the first play…</span></div>');
    box.scrollTop = keep;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function tune(game, fromEl) {
    if (!game || !game.id) return;
    var changed = !st.game || st.game.id !== game.id;
    st.on = true; st.paused = false; st.game = game;
    if (changed) { st.last = null; plays = []; cur = -1; final = false; }
    st.follow = !!game.live; live = !!game.live;
    pos = changed ? null : st.follow ? Math.max(0, plays.length - 1) : 0;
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
    queue.push(game.live ? "Good evening, and welcome to Bradley Radio. Live play by play: " + (game.away.name || game.away.tri) + " at " + (game.home.name || game.home.tri) + "."
      : "From the Bradley Radio archive: " + (game.away.name || game.away.tri) + " at " + (game.home.name || game.home.tri) + ". Here's how it went, from the opening tip.");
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
