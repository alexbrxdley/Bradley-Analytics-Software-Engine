/* Bradley Radio: a live game's play-by-play, read out loud, on every page of the website.

   Started from the PLAY BY PLAY window (its radio). Once on, the radio sits in the bottom-right corner of every page
   (sound coming out of it while it talks) and keeps reading the game's new plays as they happen while you move around
   the site. Click it and it opens up: the plays scroll in a window across the top (the one being read always in view,
   unless you're looking through them yourself: three seconds after you stop, it follows again), and the big radio sits
   below -- its dial has today's games as stations (click one to tune in), a little screen says what's on and the
   score, the keys go back a play, pause, back to live, to the next station and off, and the volume is a slider. Click
   anywhere else and it shrinks back into its corner. What it's tuned to, the volume and on/off are kept in this
   browser, so the next page picks up where the last one left off.

   The plays come straight from ESPN's public NBA feed (the same one the live windows use). The voice is the station's
   own announcer: recorded clips strung together for each play (assets/radio-voice/, made by scripts/make_radio_voice.py),
   the same on every device; only if they can't be fetched is it the browser's voice (speechSynthesis). The score is called the way a
   broadcaster calls it -- "Celtics 98, Wizards 93" -- with what it means when it means something: a new lead, a tie,
   a run, the biggest lead of the night, the last minutes of a close one. */
(function () {
  if (window.BARadio) return;
  if (window.BA_GUEST) { window.BARadio = window.parent.BARadio; return; }      // (a page under the menu bar: one radio, the bar's, so it plays on from page to page)
  var KEY = "ba:radio", ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
  var st = {};
  try { st = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { st = {}; }
  if (typeof st.vol !== "number") st.vol = 0.85;
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ on: st.on, game: st.game, vol: st.vol, last: st.last, paused: st.paused, follow: st.follow })); } catch (e) {} }
  // pos: the next play to read. Following live (st.follow), it keeps up with the newest plays; started from a play in
  // the list (or an archive from the start), it reads on from there, play after play.
  var plays = [], cur = -1, pos = null, queue = [], talking = false, timer = null, fab = null, stage = null, needTap = false, final = false, voice = null, live = false;
  var synth = window.speechSynthesis;
  var BASE = ((document.currentScript && document.currentScript.src) || "/assets/radio.js").replace(/radio\.js(\?.*)?$/, "");
  var TOUCH = window.matchMedia && matchMedia("(pointer: coarse)").matches;
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // ---------------------------------------------------------------- the sound, on phones too
  // A phone only lets a page talk once a tap has started it: the first words are said inside the tap itself (a silent
  // word), after which the radio may talk on its own. iPhones also silence a page's voice when the ring switch is on
  // silent -- unless the page plays sound as media: the radio then plays as media (the audio session set to playback,
  // and a silent media track running underneath), so it's heard like any other audio.
  var unlocked = false, carrier = null;
  var SILENT = "data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";   // (a tenth of a second of silence, looped)
  function unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    audio();
    if (synth) {
      try { if (synth.paused) synth.resume(); } catch (e) {}
      if (!unlocked) { try { var u = new SpeechSynthesisUtterance(" "); u.volume = 0; synth.speak(u); } catch (e) {} unlocked = true; }
    }
    if (IOS && !carrier) {
      try {
        carrier = new Audio(SILENT); carrier.loop = true; carrier.setAttribute("playsinline", ""); carrier.preload = "auto";
        var pr = carrier.play(); if (pr && pr.catch) pr.catch(function () { carrier = null; });
      } catch (e) { carrier = null; }
    }
  }
  function stopCarrier() { if (carrier) { try { carrier.pause(); } catch (e) {} carrier = null; } }

  // ---------------------------------------------------------------- the keys' icons: shiny silver (no emoji anywhere)
  var SI_N = 0;
  var SI_PATHS = {
    back: "M11 6v12L3 12zM21 6v12l-8-6z", play: "M7 5v14l12-7z", pause: "M6 5h4v14H6zM14 5h4v14h-4z",
    next: "M3 6v12l8-6zM13 6v12l8-6z", off: "M11 3h2v9h-2zM7.05 5.6l1.42 1.42A6 6 0 1 0 15.53 7l1.42-1.42A8 8 0 1 1 7.05 5.6z"
  };
  function silver(name) {
    var id = "basi" + (++SI_N);
    return '<svg class="ba-si" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0.35" y2="1">' +
      // (polished chrome: on the radio's cream keys the silver needs its dark band to read)
      '<stop offset="0" stop-color="#f7f9fb"/><stop offset=".3" stop-color="#a9b0b8"/><stop offset=".52" stop-color="#3c4148"/><stop offset=".72" stop-color="#8d949c"/>' +
      '<stop offset="1" stop-color="#4b5057"/></linearGradient></defs><path fill="url(#' + id + ')" stroke="#2a2d31" stroke-width=".6" stroke-linejoin="round" d="' + SI_PATHS[name] + '"/></svg>';
  }

  // ---------------------------------------------------------------- the voice
  function pickVoice() {
    if (!synth) return null;
    var vs = (synth.getVoices() || []).filter(function (x) { return /^en([-_]|$)/i.test(x.lang || ""); });   // (English only: never Spanish)
    var want = [/Andrew.*(Natural|Multilingual)/i, /Brian.*(Natural|Multilingual)/i, /(Evan|Nathan|Tom|Aaron)\s*\((Premium|Enhanced)/i, /Andrew.*Natural/i, /Guy.*Natural/i, /Christopher.*Natural/i, /Eric.*Natural/i, /Roger.*Natural/i, /Steffan.*Natural/i, /Brian.*Natural/i,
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
  // the score after a basket, leader first ("Celtics 98, Wizards 93"), and what it means when it means something
  function scoreLine(p, i) {
    var h = p[6], a = p[7], H = teamName(0), A = teamName(1), lead = h > a ? 0 : a > h ? 1 : -1, hi = Math.max(h, a), lo = Math.min(h, a);
    var line = lead < 0 ? "All tied up at " + h + "." : (lead === 0 ? H : A) + " " + hi + ", " + (lead === 0 ? A : H) + " " + lo + ".";
    // the game before this basket: who led, the run going on, the biggest lead so far
    var prevH = 0, prevA = 0, k, runS = -1, run = 0, other = 0, best = [0, 0];
    for (k = 0; k < i; k++) {
      var q = plays[k]; if (!(q[4] > 0)) continue;
      prevH = q[6]; prevA = q[7];
      best[0] = Math.max(best[0], q[6] - q[7]); best[1] = Math.max(best[1], q[7] - q[6]);
    }
    for (k = i; k >= 0; k--) {                       // (the run: points by one team since the other last scored)
      var r = plays[k]; if (!(r[4] > 0) || r[5] < 0) continue;
      if (runS < 0) runS = r[5];
      if (r[5] !== runS) { other = 1; break; }
      run += r[4];
    }
    var was = prevH > prevA ? 0 : prevA > prevH ? 1 : -1, margin = hi - lo, ctx = "";
    var late = p[1] >= 4 && /^([0-1]:\d\d|\d{1,2}\.\d)$/.test(String(p[2])) && margin <= 6;
    if (lead >= 0 && was >= 0 && lead !== was) ctx = pick(["And that's a lead change!", "The " + (lead === 0 ? H : A) + " take the lead!", "And the " + (lead === 0 ? H : A) + " go in front!"], i);
    else if (run >= 8 && other) ctx = "That's a " + run + "-0 run for the " + teamName(runS) + ".";
    else if (lead >= 0 && margin >= 12 && margin > best[lead] && margin % 2 === 0) ctx = "Biggest lead of the night for the " + (lead === 0 ? H : A) + ", " + margin + ".";
    else if (late) ctx = String(p[2]).replace(/^0:/, "") + " to go.";
    if (lead < 0) return was >= 0 ? pick(["We're all square at " + h + ".", "Tie ballgame, " + h + " all.", "Back to even, " + h + " apiece."], i) : line;
    if (/lead change|take the lead|in front/.test(ctx)) return ctx + " " + line;
    return line + (ctx ? " " + ctx : "");
  }
  function pick(list, seed) { return list[Math.abs(seed) % list.length]; }
  function spoken(p, idx) {
    if (idx == null) idx = plays.indexOf(p);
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
    line = line.replace(/\bft\b/g, "feet").replace(/-foot\b/g, " foot").replace(/([A-Za-z])\.\.(?!\.)/g, "$1.");
    var ft = txt.match(/free throw (\d) of (\d)/i);
    if (p[4] > 0 && (!ft || ft[1] === ft[2])) line += " " + scoreLine(p, idx);
    // the clock, now and then (a new quarter, the last two minutes, every so often)
    var prev = idx > 0 ? plays[idx - 1] : null, clock = String(p[2]).replace(/^0:/, "");
    var per = p[1] <= 4 ? ["first", "second", "third", "fourth"][p[1] - 1] + " quarter" : "overtime";
    if (!prev || prev[1] !== p[1]) line = "In the " + per + ", " + clock + " on the clock. " + line;
    else if (p[1] >= 4 && /^[0-1]:|^\d{1,2}\.\d/.test(String(p[2])) && seed % 3 === 0) line = clock + " to go. " + line;
    else if (seed % 9 === 0) line = clock + " left in the " + per + ". " + line;
    return line;
  }
  function say(text, done) {
    if (!synth || !st.on) { if (done) done(); return; }
    // the call is said in parts, the way a play-by-play man says it: the build-up level ("Tatum, pulls up from 26..."),
    // the payoff up and quicker ("BANG! Got it!"), the score settled ("Celtics 98, Wizards 93.")
    var parts = String(text).replace(/\.\.\.\s*/g, "\u0001").replace(/([!?])\s+(?=[A-Z])/g, "$1\u0001").split("\u0001").map(function (x) { return x.trim(); }).filter(Boolean);
    if (!parts.length) parts = [String(text)];
    var us = parts.map(function (part, k) {
      var u = new SpeechSynthesisUtterance(part), loud = /!/.test(part) || /\b[A-Z]{3,}\b/.test(part), score = /\d+, .+ \d+\.|tied|all square|apiece/i.test(part);
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : "en-US";
      u.rate = loud ? 1.17 : score ? 1.04 : k === 0 && parts.length > 1 ? 1.1 : 1.07;
      u.pitch = loud ? 1.08 : score ? 0.88 : 0.94;
      u.volume = Math.max(0, Math.min(1, st.vol));
      return u;
    });
    var first = us[0], lastU = us[us.length - 1];
    // (a phone that won't let it talk yet says nothing at all -- no error: after a moment it asks for a tap instead of
    // sitting silent; the tap starts the sound and it says this again)
    var started = false, dog = setTimeout(function () {
      if (started || !st.on || st.paused) return;
      try { synth.cancel(); } catch (e) {}
      talking = false; needTap = true; queue.unshift(text); paint();
    }, TOUCH ? 2600 : 6000);
    first.onstart = function () { started = true; clearTimeout(dog); talking = true; needTap = false; crowd.duck(true); paint(); };
    lastU.onend = function () { clearTimeout(dog); if (!started && needTap) return; talking = false; crowd.duck(false); paint(); if (done) done(); };
    us.forEach(function (u) { u.onerror = function (e) {
      clearTimeout(dog);
      if (needTap && !started) return;
      talking = false; crowd.duck(false);
      if (e && /not-allowed/.test(e.error || "")) { needTap = true; queue.unshift(text); }
      paint();
      if (done && !needTap && u === lastU) done();
      else if (e && /interrupted|canceled/.test(e.error || "")) {}
    }; });
    us.forEach(function (u) { synth.speak(u); });
  }

  // ---------------------------------------------------------------- the arena: a crowd under the call
  // A live crowd made right here (no recordings): a low murmur all game, a roar for a basket (bigger for a three, a dunk,
  // a block, a lead change), a groan for a miss, a whistle-quiet hush at a timeout. It sits under the voice and dips
  // while the announcer talks, so the call is always clear. The radio's volume sets both.
  var crowd = (function () {
    var bed = null, bedG = null, roarG = null, ducked = false;
    function build() {
      var c = audio(); if (!c || bed) return c;
      var len = c.sampleRate * 4, buf = c.createBuffer(2, len, c.sampleRate);
      for (var ch = 0; ch < 2; ch++) { var d = buf.getChannelData(ch), last = 0; for (var i = 0; i < len; i++) { var w = Math.random() * 2 - 1; last = (last + 0.035 * w) / 1.035; d[i] = last * 3.2; } }
      var mk = function (lo, hi) { var s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2;
        var b = c.createBiquadFilter(); b.type = "bandpass"; b.frequency.value = Math.sqrt(lo * hi); b.Q.value = 0.7; s.connect(b); s.start(); return b; };
      bedG = c.createGain(); bedG.gain.value = 0; roarG = c.createGain(); roarG.gain.value = 0;
      mk(250, 1400).connect(bedG); mk(500, 2600).connect(roarG); mk(180, 900).connect(roarG);
      // (a slow swell, so the murmur breathes like a real building)
      var lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 0.012; lfo.connect(lg); lg.connect(bedG.gain); lfo.start();
      bedG.connect(c.destination); roarG.connect(c.destination); bed = true;
      level(); return c;
    }
    function base() { return st.on && !st.paused ? 0.045 * Math.max(0, Math.min(1, st.vol)) : 0; }
    function level() { if (!bedG) return; var c = audio(); bedG.gain.setTargetAtTime(base() * (ducked ? 0.6 : 1), c.currentTime, 0.4); }
    function react(kind) {
      var c = build(); if (!c || !roarG || !st.on || st.paused) return;
      var v = Math.max(0, Math.min(1, st.vol)), peak = { big: 0.34, make: 0.2, miss: 0.08, ooh: 0.12 }[kind] || 0, dur = { big: 3.2, make: 2.2, miss: 1.1, ooh: 1.4 }[kind] || 1, t = c.currentTime;
      roarG.gain.cancelScheduledValues(t); roarG.gain.setValueAtTime(roarG.gain.value, t);
      roarG.gain.linearRampToValueAtTime(peak * v, t + (kind === "big" ? 0.25 : 0.18)); roarG.gain.setTargetAtTime(0, t + 0.4, dur / 3);
    }
    return { start: function () { build(); level(); }, stop: function () { if (bedG) { var c = audio(); bedG.gain.setTargetAtTime(0, c.currentTime, 0.3); roarG.gain.setTargetAtTime(0, c.currentTime, 0.2); } },
      duck: function (on) { ducked = on; level(); }, level: level, react: react };
  })();
  // what the crowd does for a play
  function crowdFor(p, prevLead) {
    var txt = String(p[3]);
    if (p[4] > 0) crowd.react(/three point|dunk|alley oop/i.test(txt) || p[4] >= 3 ? "big" : /free throw/i.test(txt) ? "miss" : "make");
    else if (/blocks/i.test(txt)) crowd.react("big");
    else if (/misses .*(three point|dunk|layup)/i.test(txt)) crowd.react("ooh");
    else if (/steals/i.test(txt)) crowd.react("make");
  }
  // ---------------------------------------------------------------- the announcer: a recorded voice, strung together
  // The call is made the way a basketball video game's is: recorded phrases, each said in one breath ("Tatum, for
  // three..." then "Got it!" then "Celtics by seven."), picked for the play and played one after another
  // (assets/radio-voice/, made by scripts/make_radio_voice.py: a small file for each kind of call and each player, fetched as they're needed). It
  // sounds the same on every phone and computer, starts at once, and needs no voice on the device. Every call has a turn
  // number: going to another play, pausing or changing the game ends the turn, and nothing left over from it can start a
  // play, so the plays always go one after another, never skipping.
  var turn = 0, playing = [], bank = { ix: null, packs: {}, dec: {}, order: [], p: null, bad: false };
  function loadBank() {
    if (bank.p) return bank.p;
    var V = BASE + "radio-voice/";
    bank.p = fetch(V + "index.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("no voice"); return r.json(); }).then(function (ix) {
      bank.ix = ix;
      return ix;
    });
    bank.p.catch(function () { bank.p = null; });
    return bank.p;
  }
  // one of the voice's small files: the shared calls, a team's, ten points of a score, a player's
  function shelf(f) {
    if (!bank.packs[f]) {
      bank.packs[f] = fetch(BASE + "radio-voice/" + f + ".bin?v=" + bank.ix.v + bank.ix.voice).then(function (r) { if (!r.ok) throw new Error("no voice"); return r.arrayBuffer(); });
      bank.packs[f].catch(function () { delete bank.packs[f]; });
    }
    return bank.packs[f];
  }
  function pack(k) { return shelf("p/" + k); }
  function nkey(n) { return String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+(jr|sr|ii|iii|iv|v)\.?$/, "").replace(/[^a-z]/g, ""); }
  function decode(id, get) {
    if (bank.dec[id]) return bank.dec[id];
    var p = bank.dec[id] = Promise.resolve(get()).then(function (ab) { return new Promise(function (res, rej) { var c = audio(); if (!c) { rej(new Error("no audio")); return; } c.decodeAudioData(ab, res, rej); }); });
    p.catch(function () { delete bank.dec[id]; });
    bank.order.push(id);
    if (bank.order.length > 220) delete bank.dec[bank.order.shift()];
    return p;
  }
  // one piece of a call -> its sound: "make3_1" (a shared call), ["n", "Jayson Tatum", "f3"] (his phrase), a number (a pause, ms)
  function piece(x) {
    if (typeof x === "number") return Promise.resolve(x);
    if (typeof x === "string") { var e = bank.ix.p[x]; return e ? shelf("c/" + e[0]).then(function (ab) { return decode(x, function () { return ab.slice(e[1], e[1] + e[2]); }); }).catch(function () { return 0; }) : Promise.resolve(0); }
    var k = nkey(x[1]), r = bank.ix.n[k], w = bank.ix.k.indexOf(x[2]);
    if (!r || w < 0) return Promise.resolve(0);
    return pack(k).then(function (ab) { var at = 0, j; for (j = 0; j < w; j++) at += r[j]; return decode(k + x[2], function () { return ab.slice(at, at + r[w]); }); }).catch(function () { return 0; });
  }
  function hush() {                                            // (whatever is being said stops, and its turn is over)
    turn++; talking = false;
    playing.forEach(function (s) { try { s.onended = null; s.stop(); } catch (e) {} });
    playing = [];
    if (synth) try { synth.cancel(); } catch (e) {}
  }
  var voiceG = null;
  function voiceOut(c) {
    if (!voiceG) { voiceG = c.createGain(); voiceG.connect(c.destination); }
    voiceG.gain.value = 1.15 * Math.max(0, Math.min(1, st.vol));
    return voiceG;
  }
  // says a call, then done()
  function call(items, text, done) {
    var me = ++turn; talking = true;
    var over = function (wait) { if (me !== turn) return; playing = []; setTimeout(function () { if (me !== turn) return; talking = false; crowd.duck(false); paint(); done(); }, wait || 0); };
    if (!st.on) { talking = false; return; }
    loadBank().then(function () { return Promise.all(items.map(piece)); }).then(function (bufs) {
      if (me !== turn) return;
      var c = audio();
      if (!c) { over(300); return; }
      var begin = function () {
        if (me !== turn) return;
        var t = c.currentTime + 0.05, any = false, out = voiceOut(c);
        bufs.forEach(function (b) {
          if (typeof b === "number") { t += b / 1000; return; }
          var s = c.createBufferSource(); s.buffer = b; s.connect(out); s.start(t); t += b.duration; playing.push(s); any = true;
        });
        needTap = false; crowd.duck(any); paint();
        // (its end is timed by the sound's own clock: a phone that stops the sound for a moment -- a call, another app --
        // carries on where it was, instead of running ahead)
        (function wait() {
          if (me !== turn) return;
          if (c.currentTime >= t) { over(any ? 140 : 450); return; }
          setTimeout(wait, Math.max(40, Math.min(500, (t - c.currentTime) * 1000)));
        })();
      };
      if (c.state === "running") begin();
      else {
        // (a phone that wants a tap first: it says so, and this same play is called after the tap)
        var r = c.resume(), gone = false, stuck = setTimeout(function () { if (gone || me !== turn) return; gone = true; turn++; talking = false; needTap = true; again = { items: items, text: text, done: done }; paint(); }, 900);
        Promise.resolve(r).then(function () { if (gone || c.state !== "running") return; gone = true; clearTimeout(stuck); begin(); }, function () {});
      }
    }).catch(function () {                                     // (the recordings can't be had: the device's own voice)
      if (me !== turn) return;
      say(text, function () { if (me === turn) over(120); });
    });
  }
  var again = null;
  function tapped() { needTap = false; paint(); if (again) { var a = again; again = null; call(a.items, a.text, a.done); } else pump(); }

  // ---- the words for each play, as pieces
  var lastUse = {}, sayN = 0;
  function any(group) {                                        // (one of a group's lines, never the one used last time)
    var n = 0; while (bank.ix && bank.ix.p[group + n]) n++;
    if (!n) return 0;
    var k = Math.floor(Math.random() * n); if (n > 1 && k === lastUse[group]) k = (k + 1) % n;
    lastUse[group] = k; return group + k;
  }
  // a player's phrase of one kind ("f3": "Tatum, for three..."), or nothing when he isn't recorded (the shared calls do)
  // (several kinds: one of them, never the one he had last time)
  function nm(name, kinds) {
    if (!bank.ix || !bank.ix.n[nkey(name)]) return 0;
    var k = kinds.split(" "), g = nkey(name) + kinds, n = Math.floor(Math.random() * k.length); if (k.length > 1 && n === lastUse[g]) n = (n + 1) % k.length;
    lastUse[g] = n; return ["n", name, k[n]];
  }
  function T(side, k) { return "t" + k + teamName(side).replace(/^Trail /, ""); }
  function compose(p, i) {
    sayN++;
    var txt = String(p[3]), m, o = [], ast = (txt.match(/\(([^)]+?) assists\)/i) || [])[1], prev = i > 0 ? plays[i - 1] : null, big = false, who;
    if (/^(end|start) of/i.test(txt) || /end of (game|regulation)/i.test(txt)) {
      if (/^end/i.test(txt) && !/game/i.test(txt)) return ["end_" + Math.min(4, p[1] - 1), 500];
      return [700];
    }
    if (!prev || prev[1] !== p[1]) { if (i > 0 || p[1] === 1) o.push("start_" + Math.min(5, p[1] - 1), 250); }
    else o = o.concat(clockCall(prev, p));
    if (/jump ?ball|vs\./i.test(txt)) o.push(i < 3 ? any("jump_") : 300);
    else if ((m = txt.match(/^(.+?) (makes|misses) .*free throw/i))) o.push(/make/i.test(m[2]) ? nm(m[1], "fy") || any("ftmake_") : nm(m[1], "fn") || any("ftmiss_"));
    else if ((m = txt.match(/^(.+?) makes (.+)/i))) {
      var how = m[2].toLowerCase(), three = /three point/.test(how) || p[4] === 3, far = +((how.match(/(\d+)-foot/) || [])[1] || 0);
      if (/alley oop/.test(how)) { o.push(nm(m[1], "al") || any("oop_")); big = true; }
      else if (/dunk/.test(how)) { o.push(nm(m[1], "dk") || any("dunk_")); big = true; }
      else if (three) { o.push(nm(m[1], "3a 3b 3c") || any("make3_")); if (far >= 30) o.push(160, any("big3_")); big = true; }
      else if (/layup|finger roll|tip|hook/.test(how)) o.push(nm(m[1], "la lb") || any("makelay_"));
      else o.push(nm(m[1], "ja jb") || any("makejump_"));
      if (ast && (big || Math.random() < 0.5)) o.push(220, nm(ast, "as"));
    } else if ((m = txt.match(/^(.+?) blocks (.+?)['\u2019]s?\b/i))) { o.push(nm(m[1], "bk") || any("blk_")); big = true; }
    else if ((m = txt.match(/^(.+?) misses (.+)/i))) {
      var h2 = m[2].toLowerCase();
      o.push(/three point/.test(h2) ? nm(m[1], "3x") || any("miss3_") : /layup|dunk|finger|tip/.test(h2) ? nm(m[1], "lx") || any("misslay_") : nm(m[1], "jx") || any("missj_"));
    } else if ((m = txt.match(/^(.+?) (offensive|defensive) (team )?rebound/i))) {
      if (/off/i.test(m[2])) o.push(nm(m[1], "ob") || any("oreb_"));
      else o.push(nm(m[1], "rb") || (p[5] >= 0 ? T(p[5], "R") : any("dreb_")));
    }
    else if ((m = txt.match(/\((.+?) steals\)/i))) { o.push(nm(m[1], "st") || any("tov_")); big = true; }
    else if (/technical/i.test(txt)) o.push("tech_0");
    else if ((m = txt.match(/^(.+?) .*(turnover|traveling|bad pass|lost ball|double dribble|palming)/i))) o.push(nm(m[1], "to") || (p[5] >= 0 ? T(p[5], "O") : any("tov_")));
    else if ((m = txt.match(/^(.+?) (shooting|personal|loose ball|offensive|flagrant|take|transition take).*foul/i))) { o.push(nm(m[1], "fl") || any("foul_")); if (/shooting/i.test(m[2])) o.push(180, any("ftgo_")); }
    else if (/enters the game/i.test(txt)) o.push(prev && /enters the game/i.test(prev[3]) ? 120 : any("sub_"));
    else if (/timeout/i.test(txt)) o.push(any("to_"));
    else if (/replay|review|challenge/i.test(txt)) o.push("rev_0");
    else o.push(500);
    var ft = txt.match(/free throw (\d) of (\d)/i);
    if (p[4] > 0 && (!ft || ft[1] === ft[2])) o = o.concat(scoreCall(p, i, big));
    else if (sayN % 13 === 0 && !o.some(function (x) { return typeof x === "string" && /^(start|left|time)/.test(x); })) o.push(300, any("fill_"));
    return o;
  }
  // the clock, when it means something: halfway through a quarter, then the last minutes of the game
  function clk(p) { var c = /^(\d+):(\d+)/.exec(p[2]); return c ? +c[1] * 60 + +c[2] : parseFloat(p[2]) || 0; }
  function clockCall(a, b) {
    var x = clk(a), y = clk(b), cross = function (s) { return x > s && y <= s; }, close = Math.abs(b[6] - b[7]) <= 12;
    if (b[1] >= 4) {
      if (cross(300) && b[1] === 4) return ["left_0", 150]; if (cross(180) && close) return ["left_1", 150]; if (cross(120) && close) return ["left_2", 150];
      if (cross(60)) return ["left_3", 150]; if (cross(30) && close) return ["left_4", 100]; if (cross(10) && close) return ["left_5", 80];
    }
    return b[1] <= 4 && cross(375) ? ["time_" + (b[1] - 1), 150] : [];
  }
  // the score after a basket, the leader first, and what it means when it means something
  var fullAt = -99;
  function scoreCall(p, i, big) {
    var h = p[6], a = p[7], lead = h > a ? 0 : a > h ? 1 : -1, hi = Math.max(h, a), lo = Math.min(h, a), k, run = 0, runS = p[5], o = [], ph = 0, pa = 0, best = [0, 0];
    for (k = 0; k < i; k++) { var q = plays[k]; if (q[4] > 0) { ph = q[6]; pa = q[7]; best[0] = Math.max(best[0], ph - pa); best[1] = Math.max(best[1], pa - ph); } }
    for (k = i; k >= 0; k--) { var r = plays[k]; if (!(r[4] > 0) || r[5] < 0) continue; if (r[5] !== runS) break; run += r[4]; }
    var was = ph > pa ? 0 : pa > ph ? 1 : -1, said = false;
    var by = hi - lo;
    if (lead < 0) { o.push(200, "ti" + h); return o; }
    if (was >= 0 && lead !== was) { o.push(180, T(lead, "K")); return o; }
    if (run >= 8 && run <= 25 && run - p[4] < 8 + 4 * Math.floor((run - 8) / 4)) { o.push(200, "rn" + run); if (Math.random() < 0.5) o.push(120, any("run_")); said = true; }
    else if (by >= 12 && by > best[lead] && by % 3 === 0) { o.push(200, any("biglead_")); said = true; }
    // (the score every few baskets, the way it's said on the air; between, who's ahead and by how many)
    if (said || i - fullAt > 16) { fullAt = i; o.push(200, T(lead, "L"), 60, "hi" + hi, "lo" + lo); }
    else if ((big || i % 2 === 0) && by <= 30) o.push(180, "by" + teamName(lead).replace(/^Trail /, "") + by);
    if (p[1] >= 4 && hi - lo <= 4 && clk(p) < 90 && Math.random() < 0.4) o.push(150, any("close_"));
    return o;
  }
  function sayItems(x) { var t = x.t || ""; call(x.i || [400], t, pump); }
  function pump() {
    if (talking || needTap || st.paused || !st.on) return;
    if (queue.length) { var q = queue.shift(); if (typeof q === "string") call([400], q, pump); else sayItems(q); return; }   // (words of the station's own: the intro, "catching up"...)
    if (pos == null || pos >= plays.length) return;
    // (far behind a live game -- the page was away: the newest few plays, not the ten minutes in between)
    if (st.follow && live && plays.length - pos > 14) { pos = plays.length - 3; sayItems({ i: ["catch_0", 200], t: "Let's catch you up." }); return; }
    var i = pos++;
    cur = i; st.last = plays[i][0]; markNow(); later();
    var p = plays[i];
    // (a little behind: the small things -- substitutions, defensive rebounds -- go by without a word)
    if (st.follow && live && plays.length - i > 4 && /enters the game|defensive rebound|personal foul/i.test(p[3])) { call([60], "", pump); return; }
    crowd.start();
    var go = function () { var items; try { items = compose(p, i); } catch (e) { items = [400]; } crowdFor(p); call(items, spoken(p, i), pump); warm(i); };
    var me = turn; talking = true;
    loadBank().then(function () { if (me === turn) { talking = false; go(); } }, function () { if (me === turn) { talking = false; go(); } });
  }
  // (the names in the next plays are fetched while this one is being called)
  function warm(i) { if (!bank.ix) return;
    [teamName(0), teamName(1)].forEach(function (t) { t = t.replace(/^Trail /, "").toLowerCase(); if (t) shelf("c/" + t).catch(function () {}); });
    var p0 = plays[Math.min(plays.length - 1, i + 3)]; if (p0) [p0[6], p0[7]].forEach(function (n) { if (n < 161) shelf("c/n" + Math.floor(n / 10)).catch(function () {}); });
    for (var k = i + 1; k < Math.min(plays.length, i + 5); k++) String(plays[k][3]).split(/ (?:makes|misses|blocks|assists|defensive|offensive|steals|enters|bad|lost|shooting|personal)|[()]/).forEach(function (w) { var k2 = nkey(w); if (k2 && bank.ix.n[k2]) pack(k2).catch(function () {}); }); }
  var saveT = 0;
  function later() { clearTimeout(saveT); saveT = setTimeout(save, 400); }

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
    var when = (((s.header || {}).competitions || [])[0] || {}).date, start = "";
    try { if (when) start = new Date(when).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch (e) {}
    return { plays: out, final: state.state === "post", live: state.state === "in", pre: state.state === "pre", start: start };
  }
  // the game's summary: one request shared with the live windows (the same page asking twice at once gets one answer)
  function summary(id) {
    var url = ESPN + "summary?event=" + encodeURIComponent(id), c = window.__baJSON || (window.__baJSON = {}), h = c[url];
    if (h && performance.now() - h.at < 4000) return h.p;
    var plain = function () { return fetch(url, { cache: "no-cache" }).then(function (r) { if (r.ok === false) throw new Error("HTTP " + r.status); return r.json(); }); };
    var p = window.__baSummary ? window.__baSummary(url).catch(plain) : plain();
    c[url] = { at: performance.now(), p: p };
    p.catch(function () { delete c[url]; });
    return p;
  }
  var said = {};
  function poll() {
    clearTimeout(timer);
    if (!st.on || !st.game) return;
    var gid = st.game.id;
    summary(gid).then(function (s) {
      if (!st.game || st.game.id !== gid) return;       // (tuned to another station meanwhile: that answer's not for now)
      var got = parse(s), was = plays.length;
      if (got.pre && !plays.length && !said[gid]) {
        said[gid] = 1; var g0 = st.game;
queue.push({ i: ["pre_0"], t: (g0.away.name || g0.away.tri) + " and " + (g0.home.name || g0.home.tri) + " haven't tipped off yet" + (got.start ? ": tip-off is at " + got.start : "") + "." });
      }
      plays = got.plays; live = got.live;
      if (pos == null && plays.length) {
        var at = st.last ? plays.map(function (p) { return p[0]; }).indexOf(st.last) : -1;
        // just tuned in: live, the newest play; an archive, from the opening tip; a page opened mid-listen, on from there
        pos = at >= 0 ? at + 1 : st.follow ? plays.length - 1 : 0;
      }
      if (got.final && !final && st.follow) {
        final = true;
        var last = plays[plays.length - 1], g = st.game;
        var hw = last && last[6] > last[7];
        if (last && g.home && pos >= plays.length - 1) queue.push({ i: [any("final_"), 250, T(hw ? 0 : 1, "W"), 60, "hi" + Math.max(last[6], last[7]), "lo" + Math.min(last[6], last[7]), 400, "bye_0"],
          t: "That's the final. " + (g.away.name || g.away.tri) + " " + last[7] + ", " + (g.home.name || g.home.tri) + " " + last[6] + "." });
      }
      if (plays.length !== was) paintList();
      pump();
    }).catch(function () {}).then(function () { if (st.on && st.game && st.game.id === gid && !final) timer = setTimeout(poll, document.hidden ? 15000 : 5000); });
  }

  // ---------------------------------------------------------------- the radio in the corner, and opened up
  // the radio: a rectangular set -- brown leather and chrome, a brass speaker grille, an amber dial lit from behind with
  // its red needle, two knurled chrome knobs, a carry handle and a telescoping antenna; drawn a little in 3D (its side
  // and top show). Each copy has its own gradient names (a hidden copy's would break the others).
  var BRI_N = 0;
  function radioIcon(cls) {
    var p = "bri" + (++BRI_N) + "_", u = function (n) { return "url(#" + p + n + ")"; };
    var ticks = "", i;
    for (i = 0; i <= 16; i++) ticks += '<rect x="' + (95.5 + i * 2.95).toFixed(2) + '" y="' + (i % 4 ? 45.5 : 44) + '" width=".5" height="' + (i % 4 ? 2.6 : 4.2) + '" fill="#5a3208"/>';
    return '<svg class="' + (cls || "") + '" viewBox="0 0 168 112" aria-hidden="true">' +
      "<defs>" +
      '<linearGradient id="' + p + 'body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b3a1e"/><stop offset=".08" stop-color="#57301a"/><stop offset=".55" stop-color="#3d1f0f"/><stop offset="1" stop-color="#26120a"/></linearGradient>' +
      '<linearGradient id="' + p + 'side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a140a"/><stop offset="1" stop-color="#140904"/></linearGradient>' +
      '<linearGradient id="' + p + 'chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".42" stop-color="#a7a7a7"/><stop offset=".55" stop-color="#ececec"/><stop offset="1" stop-color="#5f5f5f"/></linearGradient>' +
      '<linearGradient id="' + p + 'chromeH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9d9d9"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#8a8a8a"/></linearGradient>' +
      '<linearGradient id="' + p + 'brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d68a"/><stop offset=".45" stop-color="#c79a3c"/><stop offset="1" stop-color="#7d5a1c"/></linearGradient>' +
      '<radialGradient id="' + p + 'dial" cx=".5" cy=".55" r=".75"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#f6c45c"/><stop offset="1" stop-color="#b8741c"/></radialGradient>' +
      '<radialGradient id="' + p + 'knob" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#c4c4c4"/><stop offset="1" stop-color="#5c5c5c"/></radialGradient>' +
      '<radialGradient id="' + p + 'cone" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity=".0"/><stop offset=".7" stop-color="#000" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient>' +
      '<pattern id="' + p + 'holes" width="3.6" height="3.6" patternUnits="userSpaceOnUse"><circle cx="1.8" cy="1.8" r=".95" fill="#1d0f06"/></pattern>' +
      "</defs>" +
      '<ellipse cx="82" cy="106.5" rx="72" ry="4.2" fill="#000" opacity=".45"/>' +
      // the antenna (telescoping: three chrome sections) and its swivel
      '<g class="ant"><path d="M131 31 L146 15" stroke="' + u("chromeH") + '" stroke-width="3.4" stroke-linecap="round"/><path d="M146 15 L156 5" stroke="' + u("chromeH") + '" stroke-width="2.4" stroke-linecap="round"/>' +
      '<path d="M156 5 L161 0.6" stroke="#f2f2f2" stroke-width="1.6" stroke-linecap="round"/><circle cx="161.2" cy="1.4" r="2.3" fill="' + u("knob") + '"/></g>' +
      '<rect x="126" y="27" width="9" height="6" rx="2" fill="' + u("chrome") + '"/>' +
      // the carry handle
      '<path d="M40 31 V20 Q40 12 48 12 H108 Q116 12 116 20 V31" fill="none" stroke="#1a0c05" stroke-width="7" stroke-linecap="round"/>' +
      '<path d="M40 31 V20 Q40 12 48 12 H108 Q116 12 116 20 V31" fill="none" stroke="' + u("chrome") + '" stroke-width="4.4" stroke-linecap="round"/>' +
      // its depth: the top and the right side
      '<path d="M14 32 L21 25 H160 Q164 25 164 29 V91 L157 98 V36 Q157 32 153 32 Z" fill="' + u("side") + '"/>' +
      '<path d="M21 25 H160 Q164 25 164 29 L157 36 Q157 32 153 32 H14 Z" fill="#7a4526" opacity=".55"/>' +
      // the front: leather, a chrome rim, a soft light along the top
      '<rect x="6" y="32" width="151" height="66" rx="9" fill="' + u("body") + '"/>' +
      '<rect x="6" y="32" width="151" height="66" rx="9" fill="none" stroke="' + u("chrome") + '" stroke-width="2.2"/>' +
      '<rect x="11" y="35" width="141" height="2.2" rx="1.1" fill="#fff" opacity=".16"/>' +
      // the speaker: brass grille, its holes, the cone's shadow behind it, the maker's plate
      '<rect x="14" y="41" width="74" height="50" rx="5" fill="#120904"/>' +
      '<rect x="15.5" y="42.5" width="71" height="47" rx="4" fill="' + u("brass") + '"/>' +
      '<rect x="15.5" y="42.5" width="71" height="47" rx="4" fill="' + u("holes") + '"/>' +
      '<circle class="cone" cx="51" cy="64" r="19" fill="' + u("cone") + '"/>' +
      '<rect x="15.5" y="42.5" width="71" height="47" rx="4" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.2"/>' +
      '<rect x="33" y="82.5" width="36" height="7" rx="2" fill="#1a0d06" stroke="' + u("brass") + '" stroke-width=".6"/>' +
      '<text x="51" y="87.6" text-anchor="middle" font-family="Georgia, serif" font-size="4.6" font-weight="700" letter-spacing=".5" fill="#F5D370">BRADLEY</text>' +
      // the dial: lit amber glass, its scale, the red needle
      '<rect x="93" y="41" width="57" height="23" rx="4" fill="#120904"/>' +
      '<rect x="94.5" y="42.5" width="54" height="20" rx="3" fill="' + u("dial") + '"/>' + ticks +
      '<text x="121.5" y="58.6" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="3.6" font-weight="700" letter-spacing=".3" fill="#5a3208">54  70  90  120  160</text>' +
      '<rect class="ndl" x="117" y="42.5" width="1.5" height="20" fill="#c3141b"/>' +
      '<rect x="94.5" y="42.5" width="54" height="7" rx="3" fill="#fff" opacity=".22"/>' +
      // the knobs (knurled chrome) and the on-air light
      '<g transform="translate(106 79)"><circle r="9.2" fill="#120904"/><circle r="7.6" fill="' + u("knob") + '"/><circle r="7.6" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.2" stroke-dasharray=".8 1"/><circle r="4.2" fill="' + u("knob") + '"/><rect x="-.55" y="-7" width="1.1" height="3.6" fill="#2a2a2a"/></g>' +
      '<g transform="translate(137 79)"><circle r="9.2" fill="#120904"/><circle r="7.6" fill="' + u("knob") + '"/><circle r="7.6" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.2" stroke-dasharray=".8 1"/><circle r="4.2" fill="' + u("knob") + '"/><rect x="-.55" y="-7" width="1.1" height="3.6" fill="#2a2a2a" transform="rotate(40)"/></g>' +
      '<circle class="led" cx="121.5" cy="92" r="1.7" fill="#ff0033"/>' +
      '<rect x="18" y="98" width="16" height="4" rx="2" fill="#0c0603"/><rect x="128" y="98" width="16" height="4" rx="2" fill="#0c0603"/>' +
      "</svg>";
  }

  // ---------------------------------------------------------------- the radio opened up: the big set
  // Drawn as a picture (the set itself) with its working parts on it: the dial's stations (today's games: click one to
  // tune in), the little screen (what's on), the keys (back a play, pause, live, the next station, off), the volume
  // slider and the signal meter. Every part is a plain button or slider underneath (keyboard, screen readers).
  function bigSet() {
    var p = "brb_", u = function (n) { return "url(#" + p + n + ")"; }, holes = "", ticks = "", i;
    for (i = 0; i <= 40; i++) ticks += '<rect x="' + (452 + i * 9.4).toFixed(1) + '" y="' + (i % 5 ? 128 : 124) + '" width="1.4" height="' + (i % 5 ? 9 : 15) + '" fill="#6a3c0c"/>';
    var nums = [54, 60, 70, 80, 100, 120, 140, 160].map(function (n, k) { return '<text x="' + (458 + k * 49.6).toFixed(1) + '" y="156" text-anchor="middle">' + n + "</text>"; }).join("");
    return '<svg class="brx-art" viewBox="0 0 900 420" aria-hidden="true">' +
      "<defs>" +
      '<linearGradient id="' + p + 'body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#70401f"/><stop offset=".06" stop-color="#5a321b"/><stop offset=".6" stop-color="#3d1f0f"/><stop offset="1" stop-color="#22100a"/></linearGradient>' +
      '<linearGradient id="' + p + 'side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a140a"/><stop offset="1" stop-color="#110703"/></linearGradient>' +
      '<linearGradient id="' + p + 'chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".42" stop-color="#a5a5a5"/><stop offset=".56" stop-color="#efefef"/><stop offset="1" stop-color="#5a5a5a"/></linearGradient>' +
      '<linearGradient id="' + p + 'chromeH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#cfcfcf"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#8a8a8a"/></linearGradient>' +
      '<linearGradient id="' + p + 'brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6dc95"/><stop offset=".45" stop-color="#c99c3e"/><stop offset="1" stop-color="#7a571b"/></linearGradient>' +
      '<radialGradient id="' + p + 'dial" cx=".5" cy=".6" r=".8"><stop offset="0" stop-color="#fff5cf"/><stop offset=".55" stop-color="#f5c35a"/><stop offset="1" stop-color="#ad6a18"/></radialGradient>' +
      '<radialGradient id="' + p + 'cone" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset=".55" stop-color="#000" stop-opacity=".12"/><stop offset=".8" stop-color="#000" stop-opacity=".3"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></radialGradient>' +
      '<radialGradient id="' + p + 'knob" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#c4c4c4"/><stop offset="1" stop-color="#555"/></radialGradient>' +
      '<pattern id="' + p + 'holes" width="11" height="11" patternUnits="userSpaceOnUse"><circle cx="5.5" cy="5.5" r="2.9" fill="#1b0e06"/><circle cx="4.8" cy="4.8" r="2.9" fill="none" stroke="#fff3c4" stroke-opacity=".18" stroke-width=".8"/></pattern>' +
      '<linearGradient id="' + p + 'panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c0f07"/><stop offset="1" stop-color="#2c170b"/></linearGradient>' +
      "</defs>" +
      '<ellipse cx="440" cy="408" rx="400" ry="12" fill="#000" opacity=".5"/>' +
      '<g class="brx-ant" data-act="antenna"><path d="M720 74 L800 14" stroke="' + u("chromeH") + '" stroke-width="12" stroke-linecap="round"/><path d="M800 14 L850 -24" stroke="' + u("chromeH") + '" stroke-width="8" stroke-linecap="round"/>' +
      '<path d="M850 -24 L880 -46" stroke="#f4f4f4" stroke-width="5" stroke-linecap="round"/><circle cx="881" cy="-46" r="8" fill="' + u("knob") + '"/></g>' +
      '<rect x="700" y="64" width="40" height="24" rx="7" fill="' + u("chrome") + '"/>' +
      '<path d="M230 84 V48 Q230 22 256 22 H560 Q586 22 586 48 V84" fill="none" stroke="#150a04" stroke-width="26" stroke-linecap="round"/>' +
      '<path d="M230 84 V48 Q230 22 256 22 H560 Q586 22 586 48 V84" fill="none" stroke="' + u("chrome") + '" stroke-width="16" stroke-linecap="round"/>' +
      '<path d="M30 86 L56 60 H872 Q884 60 884 72 V362 L858 388 V98 Q858 86 846 86 Z" fill="' + u("side") + '"/>' +
      '<path d="M56 60 H872 Q884 60 884 72 L858 98 Q858 86 846 86 H30 Z" fill="#83502c" opacity=".55"/>' +
      '<rect x="16" y="86" width="842" height="302" rx="34" fill="' + u("body") + '"/>' +
      '<rect x="16" y="86" width="842" height="302" rx="34" fill="none" stroke="' + u("chrome") + '" stroke-width="7"/>' +
      '<rect x="40" y="94" width="794" height="6" rx="3" fill="#fff" opacity=".13"/>' +
      // the speaker
      '<g class="brx-spk" data-act="speaker"><rect x="44" y="112" width="356" height="250" rx="20" fill="#120904"/>' +
      '<rect x="52" y="120" width="340" height="234" rx="15" fill="' + u("brass") + '"/>' +
      '<circle class="brx-cone" cx="222" cy="226" r="98" fill="' + u("cone") + '"/>' +
      '<rect x="52" y="120" width="340" height="234" rx="15" fill="' + u("holes") + '"/>' +
      '<rect x="52" y="120" width="340" height="234" rx="15" fill="none" stroke="#000" stroke-opacity=".4" stroke-width="4"/>' +
      '<rect x="102" y="312" width="240" height="32" rx="8" fill="#170b05" stroke="' + u("brass") + '" stroke-width="2.2"/>' +
      '<text x="222" y="335.5" text-anchor="middle" font-family="Playfair Display, Georgia, serif" font-size="18" font-weight="700" letter-spacing="2.5" fill="#F5D370">BRADLEY RADIO</text></g>' +
      // the right side: the dial, then the panel the controls sit on
      '<rect x="428" y="112" width="406" height="100" rx="14" fill="#120904"/>' +
      '<rect x="436" y="120" width="390" height="84" rx="10" fill="' + u("dial") + '" class="brx-glass"/>' + ticks +
      '<g font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="700" fill="#6a3c0c">' + nums + "</g>" +
      '<rect x="436" y="120" width="390" height="26" rx="10" fill="#fff" opacity=".2"/>' +
      '<rect x="428" y="222" width="406" height="140" rx="14" fill="' + u("panel") + '"/>' +
      '<rect x="428" y="222" width="406" height="140" rx="14" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2"/>' +
      '<rect x="36" y="384" width="90" height="16" rx="7" fill="#0b0503"/><rect x="748" y="384" width="90" height="16" rx="7" fill="#0b0503"/>' +
      "</svg>";
  }

  function ensureFab() {
    if (fab) return fab;
    fab = document.createElement("button");
    fab.type = "button"; fab.className = "br-fab"; fab.setAttribute("aria-label", "Bradley Radio");
    fab.innerHTML = '<i class="br-w w1"></i><i class="br-w w2"></i><i class="br-w w3"></i>' + radioIcon("br-ico") + '<b class="br-tap">Tap to listen</b>';
    fab.addEventListener("click", function () {
      unlock();
      if (needTap) tapped();
      open();
    });
    document.body.appendChild(fab);
    (window.requestIdleCallback || function (f) { return setTimeout(f, 1500); })(function () { try { build(); } catch (e) {} }, { timeout: 4000 });
    return fab;
  }
  function open() { build(); show(); }
  // (made ahead, when the phone is idle, with its picture already decoded: the tap only shows it)
  function build() {
    if (!stage) {
      stage = document.createElement("div");
      stage.className = "br-stage";
      stage.innerHTML = '<div class="br-top"><div class="br-list-h"><span class="br-live-dot"></span><b class="br-title"></b><small class="br-sub"></small></div>' +
        '<div class="br-list" tabindex="-1"></div><button type="button" class="br-follow" data-act="follow">Follow the call</button></div>' +
        // (the set itself is one still picture -- drawn once, never repainted; only the parts that move are separate)
        // (a ready-made picture: drawing the set's vector art on a phone as it opened was what made it stutter)
        '<div class="br-bottom"><div class="brx"><img class="brx-art" alt="" draggable="false" decoding="async" src="' + BASE + (innerWidth < 760 ? "radio-set-900.webp" : "radio-set.webp") + '?v=1">' +
        '<i class="brx-cone-o" aria-hidden="true"></i><i class="brx-glow-o" aria-hidden="true"></i>' +
        '<div class="brx-dial"><div class="brx-needle"></div><div class="brx-stations"></div></div>' +
        '<div class="brx-lcd"><b class="brx-onair"><i class="brx-dot"></i>ON AIR</b><span class="brx-now"></span><span class="brx-sc"></span></div>' +
        '<div class="brx-keys">' +
        '<button type="button" data-act="back" title="The play before"><i>' + silver("back") + '</i><small>Back</small></button>' +
        '<button type="button" data-act="pause" title="Pause / play"><i class="brx-pp">' + silver("pause") + '</i><small class="brx-ppl">Pause</small></button>' +
        '<button type="button" data-act="live" title="The newest play"><i class="brx-lv"><b class="brx-dot"></b></i><small>Live</small></button>' +
        '<button type="button" data-act="tune" title="The next game on the dial"><i>' + silver("next") + '</i><small>Station</small></button>' +
        '<button type="button" data-act="off" class="brx-off" title="Turn the radio off"><i>' + silver("off") + '</i><small>Off</small></button></div>' +
        '<label class="brx-vol"><small>Volume</small><input type="range" min="0" max="100" step="1" aria-label="Volume"><b class="brx-volv"></b></label>' +
        '<div class="brx-vu" aria-hidden="true"><span>Signal</span><i></i></div>' +
        '</div><div class="br-hint">Click a game on the dial to tune in · click any play to hear it from there · click outside to close</div></div>';
      stage.addEventListener("click", function (e) {
        unlock();
        if (needTap) tapped();
        var row = e.target.closest ? e.target.closest(".br-row[data-i]") : null;
        if (row) { audio(); playFrom(+row.getAttribute("data-i")); return; }
        var stn = e.target.closest ? e.target.closest(".brx-stn[data-g]") : null;
        if (stn) { var gid = stn.getAttribute("data-g"), gg = stations.filter(function (x) { return x.id === gid; })[0] || tunedTo[gid]; if (gg) { staticBurst(350); tune(gg); } return; }
        var t = e.target.closest ? e.target.closest("[data-act]") : null;
        if (t) { act(t.getAttribute("data-act"), t, e); return; }
        if (!e.target.closest(".brx") && !e.target.closest(".br-top")) close();
      });
      // the volume slider
      var vr = stage.querySelector(".brx-vol input");
      vr.value = Math.round(st.vol * 100);
      vr.addEventListener("input", function () { st.vol = +vr.value / 100; paintVol(); crowd.level(); if (voiceG) voiceG.gain.value = 1.15 * st.vol; });
      vr.addEventListener("change", function () { save(); staticBurst(80); });
      // the list follows the play being read -- unless you're looking through it (pointing at it, scrolling it):
      // three seconds after you stop, it follows again
      var list = stage.querySelector(".br-list");
      list.addEventListener("pointerenter", function () { hold.over = true; holdNow(); });
      list.addEventListener("pointerleave", function () { hold.over = false; holdNow(); });
      ["wheel", "touchmove", "keydown"].forEach(function (ev) { list.addEventListener(ev, holdNow, { passive: true }); });
      list.addEventListener("scroll", function () { if (performance.now() - hold.auto > 700) holdNow(); }, { passive: true });
      // the page behind stays put: a wheel anywhere but the list (or the dial) does nothing
      stage.addEventListener("wheel", function (e) {
        var l = e.target.closest && e.target.closest(".br-list");
        if (l && l.scrollHeight > l.clientHeight) return;
        if (e.target.closest && e.target.closest(".brx-dial")) return;
        e.preventDefault();
      }, { passive: false });
      var art = stage.querySelector("img.brx-art");
      art.addEventListener("error", function () {                  // (the picture missing: drawn here, as before)
        art.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(bigSet().replace('<svg class="brx-art" viewBox="0 0 900 420"', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -50 900 470"'));
      }, { once: true });
      if (art.decode) art.decode().catch(function () {});
      document.body.appendChild(stage);
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && stage.classList.contains("open")) close(); });
    }
  }
  function show() {
    clearTimeout(closeT);
    var r = fab ? fab.getBoundingClientRect() : { left: innerWidth - 60, top: innerHeight - 60, width: 0, height: 0 };
    stage.style.setProperty("--fx", (r.left + r.width / 2) + "px");
    stage.style.setProperty("--fy", (r.top + r.height / 2) + "px");
    stage.classList.remove("closing");
    stage.classList.add("open");
    document.documentElement.classList.add("br-open");
    listSig = "";
    // (everything else waits until the radio has finished opening, one piece per frame, so the tap itself is instant)
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (stage.classList.contains("open")) paint(); }); });
    setTimeout(function () { loadStations(); startDial(); }, TOUCH ? 420 : 60);
    setTimeout(function () { if (stage.classList.contains("open")) { paintList(); follow(true); } }, TOUCH ? 460 : 90);
  }
  // following the call in the list
  var hold = { over: false, at: 0, auto: 0, t: null };
  function holdNow() {
    hold.at = performance.now();
    clearTimeout(hold.t);
    hold.t = setTimeout(function () { follow(false); }, 3050);
    if (stage) stage.classList.add("br-held");
  }
  function follow(jump) {
    if (!stage || !stage.classList.contains("open")) return;
    if (hold.over || performance.now() - hold.at < 3000) { if (!hold.over) { clearTimeout(hold.t); hold.t = setTimeout(function () { follow(false); }, 3050 - (performance.now() - hold.at)); } return; }
    stage.classList.remove("br-held");
    var list = stage.querySelector(".br-list"), row = list.querySelector(".br-row.now");
    if (!row) return;
    var top = row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2;
    hold.auto = performance.now();
    list.scrollTo({ top: Math.max(0, top), behavior: jump ? "auto" : "smooth" });
  }
  // today's games, as the dial's stations
  var stations = [], stAt = 0;
  function loadStations() {
    if (performance.now() - stAt < 60000 && stations.length) { paintStations(); return; }
    stAt = performance.now();
    gamesToday().then(function (gs) { stations = gs; paintStations(); }).catch(function () { paintStations(); });
  }
  function gamesToday() {
    return fetch(ESPN + "scoreboard").then(function (r) { return r.json(); }).then(function (sb) {
      return (sb.events || []).map(function (ev) {
        var c = (ev.competitions || [])[0] || {}, h = {}, a = {};
        (c.competitors || []).forEach(function (t) {
          var x = { tri: (t.team || {}).abbreviation, name: (t.team || {}).shortDisplayName || (t.team || {}).name, logo: (t.team || {}).logo, color: "#" + ((t.team || {}).color || "999") };
          if (t.homeAway === "home") h = x; else a = x;
        });
        var stt = ((c.status || {}).type || {}).state;
        return { id: String(ev.id), home: h, away: a, live: stt === "in", final: stt === "post", pre: stt === "pre" };
      });
    });
  }
  function paintStations() {
    if (!stage) return;
    // every game of the day, going by on the dial without stopping (it waits while you point at it); the one on air lit
    // (a game tuned in from a window stays on the dial too, even if it isn't on today's list: you can always go back)
    var g = st.game || {}, list = stations.slice();
    Object.keys(tunedTo).forEach(function (id) { if (!list.some(function (x) { return x.id === id; })) list.unshift(tunedTo[id]); });
    var box = stage.querySelector(".brx-stations"), sig = list.map(function (x) { return x.id + (x.live ? "L" : ""); }).join(",") + "|" + g.id;
    if (box.getAttribute("data-sig") === sig) return;
    box.setAttribute("data-sig", sig);
    var item = function (x) {
      return '<button type="button" class="brx-stn' + (x.id === g.id ? " on" : "") + (x.live ? " live" : "") + '" data-g="' + esc(x.id) + '" title="' +
        esc((x.away.name || x.away.tri) + " at " + (x.home.name || x.home.tri) + (x.live ? " (live)" : x.final ? " (final: from the tip)" : x.pre ? " (not started)" : "")) + '">' +
        esc((x.away.tri || "") + "·" + (x.home.tri || "")) + "</button>";
    };
    var one = list.map(item).join("");
    // (twice over, so the strip loops without a seam)
    box.innerHTML = '<div class="brx-track">' + one + one + "</div>";
    bindDial(box);
  }
  // the dial drifts by itself, but it's a real strip: scroll it with a finger, a mouse wheel or a drag to the game you
  // want; it waits while you're on it and drifts on two seconds after you let go
  var dialRaf = 0, dialWait = 0, dialPos = -1;
  function bindDial(box) {
    if (box._bound) return;
    box._bound = true;
    var hold = function (ms) { dialWait = performance.now() + (ms || 2200); dialPos = -1; };
    ["pointerdown", "touchstart", "wheel"].forEach(function (ev) { box.addEventListener(ev, function () { hold(); }, { passive: true }); });
    box.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") box._over = true; });
    box.addEventListener("pointerleave", function () { box._over = false; hold(1200); });
    // (a mouse wheel turns the dial sideways, anywhere on the dial)
    box.addEventListener("wheel", function (e) { hold(); if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { box.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    // (a drag with the mouse moves it too)
    var drag = null;
    box.addEventListener("pointerdown", function (e) { if (e.pointerType === "mouse") drag = { x: e.clientX, l: box.scrollLeft, moved: false }; });
    window.addEventListener("pointermove", function (e) { if (!drag) return; var dx = e.clientX - drag.x; if (Math.abs(dx) > 4) drag.moved = true; box.scrollLeft = drag.l - dx; });
    window.addEventListener("pointerup", function () { if (drag && drag.moved) box._dragged = performance.now(); drag = null; hold(); });
    box.addEventListener("click", function (e) { if (box._dragged && performance.now() - box._dragged < 250) { e.stopPropagation(); e.preventDefault(); } }, true);
    box.addEventListener("scroll", function () {
      var half = box.scrollWidth / 2;
      if (half > box.clientWidth && box.scrollLeft >= half) box.scrollLeft -= half;        // (round and round)
    }, { passive: true });
  }
  function startDial() {
    if (dialRaf || !stage || TOUCH) return;                // (a phone: the strip waits for your finger -- no work every frame)
    var step = function (now) {
      dialRaf = 0;
      if (!stage || !stage.classList.contains("open")) return;
      var box = stage.querySelector(".brx-stations");
      if (box && !box._over && now >= dialWait && box.scrollWidth > box.clientWidth + 4) {
        if (dialPos < 0 || Math.abs(box.scrollLeft - dialPos) > 3) dialPos = box.scrollLeft;
        dialPos += 0.45;
        box.scrollLeft = dialPos;
      }
      dialRaf = requestAnimationFrame(step);
    };
    dialRaf = requestAnimationFrame(step);
  }
  function stopDial() { if (dialRaf) cancelAnimationFrame(dialRaf); dialRaf = 0; }

  var closeT = 0;
  function close() {
    if (!stage || !stage.classList.contains("open") || stage.classList.contains("closing")) return;
    stage.classList.add("closing");
    clearTimeout(closeT);
    closeT = setTimeout(function () {
      if (!stage.classList.contains("closing")) return;            // (opened again meanwhile: it stays open)
      stage.classList.remove("open", "closing"); document.documentElement.classList.remove("br-open"); stopDial();
    }, 260);
  }
  function act(what, node, e) {
    if (what === "more") { st.all = true; listSig = ""; paintList(); return; }
    audio();
    if (node && node.classList && node.closest(".brx-keys")) { node.classList.remove("hit"); void node.offsetWidth; node.classList.add("hit"); }
    if (what === "tune") { nextStation(); }
    else if (what === "back") {
      var b = Math.max(0, (cur < 0 ? plays.length - 1 : cur) - 1);
      if (plays[b]) playFrom(b);
    } else if (what === "pause") {
      st.paused = !st.paused; save(); crowd.level();
      if (st.paused) { var mid = talking; hush(); if (mid && cur >= 0 && pos != null) pos = cur; crowd.duck(false); } else pump();
      paint();
    } else if (what === "live") {
      goLive();
    } else if (what === "follow") { hold.over = false; hold.at = 0; follow(false); }
    else if (what === "off") { off(); }
    else if (what === "antenna") { node.classList.remove("wig"); void node.getBBox(); node.classList.add("wig"); staticBurst(350); }
    else if (what === "speaker") { staticBurst(90); }
    void e;
  }
  // read on from a play (clicked in the list, or back): everything after it, in order
  function playFrom(i) {
    hush(); again = null; needTap = false;
    queue = []; st.paused = false; st.follow = false; pos = i; save();
    hold.at = 0; hold.over = false;
    staticBurst(90); pump(); paint(); paintList();
  }
  function goLive() {
    hush(); again = null; needTap = false;
    queue = []; st.paused = false; st.follow = true; pos = Math.max(0, plays.length - 1); save();
    hold.at = 0; hold.over = false;
    pump(); paint(); paintList();
  }
  function nextStation() {
    staticBurst(400);
    (stations.length ? Promise.resolve(stations) : gamesToday()).then(function (games) {
      stations = games;
      Object.keys(tunedTo).forEach(function (id) { if (!games.some(function (x) { return x.id === id; })) games = games.concat([tunedTo[id]]); });
      if (!games.length) return;
      var i = games.map(function (g) { return g.id; }).indexOf(st.game && st.game.id);
      tune(games[(i + 1) % games.length]);
    }).catch(function () {});
  }
  function off() {
    st.on = false; save(); crowd.stop();
    hush(); again = null;
    stopCarrier();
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
    stage.classList.toggle("paused", !!st.paused);
    var g = st.game || {}, last = plays[plays.length - 1];
    var pp = stage.querySelector(".brx-pp"), want = st.paused ? "play" : "pause";
    if (pp.getAttribute("data-i") !== want) { pp.setAttribute("data-i", want); pp.innerHTML = silver(want); }
    stage.querySelector(".brx-ppl").textContent = st.paused ? "Play" : "Pause";
    stage.querySelector(".brx-onair").textContent = st.paused ? "❚❚ PAUSED" : needTap ? "TAP TO LISTEN" : live && st.follow ? "● LIVE" : "● ON AIR";
    stage.querySelector(".brx-now").textContent = (g.away && g.home) ? (g.away.tri + " @ " + g.home.tri) + (cur >= 0 && plays[cur] ? " · " + perOf(plays[cur][1]) + " " + plays[cur][2] : "") : "BRADLEY 98.4";
    var pc = cur >= 0 && plays[cur] ? plays[cur] : last;
    stage.querySelector(".brx-sc").textContent = pc && g.home ? g.away.tri + " " + pc[7] + " · " + g.home.tri + " " + pc[6] : "";
    stage.querySelector(".br-title").textContent = (g.away && g.home) ? (g.away.name + " at " + g.home.name) : "Bradley Radio";
    stage.querySelector(".br-sub").textContent = live ? (st.follow ? "Live" : "Replaying · LIVE is at the top") : "From the archive";
    stage.querySelector(".brx-keys [data-act=live]").classList.toggle("on", !!(live && st.follow));
    paintVol();
  }
  function paintVol() {
    if (!stage) return;
    var v = Math.round(st.vol * 100), vr = stage.querySelector(".brx-vol input");
    if (+vr.value !== v) vr.value = v;
    vr.style.setProperty("--v", v + "%");
    stage.querySelector(".brx-volv").textContent = v;
  }
  function perOf(n) { return n <= 4 ? "Q" + n : n === 5 ? "OT" : (n - 4) + "OT"; }
  // the plays: built once for each new play (newest at the top, back to the opening tip; a live game's top row is the
  // LIVE button); reading the next one only moves the highlight -- and the list, unless you're looking through it
  var listSig = "";
  function logoCss() {
    var g = st.game || {}, css = "";
    [["h", g.home], ["a", g.away]].forEach(function (x) { if (x[1] && x[1].logo) css += ".br-stage .br-lg." + x[0] + "{background-image:url(" + JSON.stringify(String(x[1].logo)) + ")}"; });
    return css;
  }
  function paintList() {
    if (!stage) return;
    var g = st.game || {}, box = stage.querySelector(".br-list"), sig = (g.id || "") + "|" + plays.length + "|" + (live || g.live ? 1 : 0) + "|" + (st.follow ? 1 : 0);
    if (sig === listSig) { markNow(); return; }
    listSig = sig;
    var keep = box.scrollTop;
    var top = live || g.live ? '<button type="button" class="br-livepill' + (st.follow ? " on" : "") + '" data-act="live"><i></i>LIVE</button>' : "";
    var html = [], upto = Math.max(0, plays.length - (st.all ? plays.length : TOUCH ? 120 : 250));
    if (cur >= 0 && cur < upto) upto = Math.max(0, cur - 20);
    for (var k = plays.length - 1; k >= upto; k--) {
      var p = plays[k], side = p[5] === 0 ? "h" : p[5] === 1 ? "a" : "";
      html.push('<div class="br-row' + (k === cur ? " now" : "") + (p[4] > 0 ? " sc" : "") + '" data-i="' + k + '" role="button" tabindex="0" title="Listen from here">' +
        '<i class="br-lg ' + side + '"></i><span class="t">' + perOf(p[1]) + " " + esc(p[2]) + '</span><span class="x">' + esc(p[3]) + "</span>" +
        '<span class="p">' + (p[4] > 0 ? "+" + p[4] : "") + '</span><span class="s"><i class="br-lg a"></i>' + p[7] + "–" + p[6] + '<i class="br-lg h"></i></span></div>');
    }
    if (upto > 0) html.push('<button type="button" class="br-more" data-act="more">Earlier plays (' + upto + ")</button>");
    box.innerHTML = "<style>" + logoCss() + "</style>" + top + (html.join("") || '<div class="br-row"><span class="x">Waiting for the first play…</span></div>');
    box.scrollTop = keep;
    nowRow = box.querySelector(".br-row.now");
    follow(false);
  }
  var nowRow = null;
  function markNow() {
    if (!stage) return;
    var box = stage.querySelector(".br-list"), row = box.querySelector('.br-row[data-i="' + cur + '"]');
    if (row === nowRow) return;
    if (nowRow) nowRow.classList.remove("now");
    if (row) row.classList.add("now");
    nowRow = row;
    paint();
    follow(false);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  var tunedTo = {};
  function tune(game, fromEl) {
    if (!game || !game.id) return;
    game.id = String(game.id);
    if (!stations.some(function (x) { return x.id === game.id; })) tunedTo[game.id] = game;
    var changed = !st.game || st.game.id !== game.id;
    clearTimeout(timer);
    st.on = true; st.paused = false; st.game = game;
    if (changed) { st.last = null; plays = []; cur = -1; final = false; listSig = ""; st.all = false; }
    st.follow = !!game.live; live = !!game.live;
    pos = changed ? null : st.follow ? Math.max(0, plays.length - 1) : 0;
    save();
    hush(); again = null; fullAt = -99; loadBank().catch(function () {});
    queue = []; needTap = false;
    unlock();                                          // (inside the tap that turned it on: the sound may start)
    ensureFab().classList.remove("bye");
    if (fromEl && fab && fab.animate) {                // (the radio flies from the window's button into its corner)
      var a = fromEl.getBoundingClientRect(), b = fab.getBoundingClientRect();
      fab.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (a.top - b.top) + "px) scale(1.6)", opacity: 0.4 }, { transform: "none", opacity: 1 }],
        { duration: 650, easing: "cubic-bezier(.22,1,.36,1)" });
    }
    setTimeout(jingle, 0);
    var aw = "t", tm = function (t, k) { return "t" + k + String(t.name || "").replace(/^Trail /, ""); }; void aw;
    queue.push({ i: ["intro_" + (Math.random() < 0.5 ? 0 : 1), 120, tm(game.away, "G"), tm(game.home, "H"), 300].concat(game.live ? [] : ["arch_0", 300]),
      t: "Welcome to Bradley Radio: " + (game.away.name || game.away.tri) + " at " + (game.home.name || game.home.tri) + "." });
    setTimeout(pump, 350);
    paint();
    // (the plays and the list come a moment later: the click itself answers at once)
    setTimeout(function () { poll(); paintList(); if (stage && stage.classList.contains("open")) paintStations(); }, 30);
  }

  function ready(teams) { loadBank().then(function () { ["intro", "jump"].concat((teams || []).map(function (t) { return String(t || "").replace(/^Trail /, "").toLowerCase(); }).filter(Boolean)).forEach(function (f) { shelf("c/" + f).catch(function () {}); }); }).catch(function () {}); }
  window.BARadio = { ready: ready, tune: tune, open: function () { if (st.on) { ensureFab(); open(); } }, off: off };

  // a page opened while the radio is on: it's back in its corner and keeps going (a browser may want one tap first)
  function resume() {
    if (!st.on || !st.game) return;
    // (on a phone it only shows up when it's turned on from a Play by play window -- not on its own on every page)
    if (window.matchMedia && matchMedia("(max-width: 700px), (pointer: coarse)").matches) { st.on = false; save(); return; }
    ensureFab();
    if (st.paused) { paint(); poll(); return; }
    poll(); paint();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { (window.BAShown || function (f) { f(); })(resume); }); else (window.BAShown || function (f) { f(); })(resume);
})();
