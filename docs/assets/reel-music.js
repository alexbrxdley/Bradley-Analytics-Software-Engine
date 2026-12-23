/* The reel's own beat: composed and played here, note by note (Web Audio) -- nobody's recording, so nothing to license and
   nothing Instagram can mute. Half-time trap at 88: an 808 that follows the chords, kick, clap on three, hats with rolls, a
   dark bell line, a pad. It's cut to the reel: the drums come in with the first title, each scene lands on a rise, the
   titles on a hit, the last scene on a long ringing chord. Under the player's own highlights it drops back for the crowd.

   BAReelMusic.make({ total, starts, plays }, ac, out, film)   puts it all into an OfflineAudioContext; film: true when the
                                                                highlights bring their own sound (the beat ducks for it) */
(function () {
  "use strict";
  if (window.BAReelMusic) return;
  var BPM = 88, B = 60 / BPM, S16 = B / 4;
  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function make(P, ac, out, film) {
    var seed = 11, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var bus = ac.createGain(), comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.16; bus.connect(comp); var lvl = ac.createGain(); comp.connect(lvl); lvl.connect(out); lvl.gain.value = film ? 0.62 : 0.8;
    // room
    var len = Math.floor(ac.sampleRate * 1.9), ir = ac.createBuffer(2, len, ac.sampleRate); for (var ch = 0; ch < 2; ch++) { var d = ir.getChannelData(ch); for (var i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / len, 2.8); }
    var rev = ac.createConvolver(); rev.buffer = ir; var rg = ac.createGain(); rg.gain.value = 0.22; rev.connect(rg); rg.connect(bus);
    var nl = ac.sampleRate * 2, nb = ac.createBuffer(1, nl, ac.sampleRate), nd = nb.getChannelData(0); for (i = 0; i < nl; i++) nd[i] = rnd() * 2 - 1;
    function noise(t, dur, type, f0, f1, q, g0, wet) { var s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = nb; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); s.connect(f); f.connect(g); g.connect(bus); if (wet) g.connect(rev); s.start(t, rnd()); s.stop(t + dur + 0.05); g.gain.setValueAtTime(g0, t); return g.gain; }
    function tone(type, t, f, dur, vol, wet, dest) { var o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(g); g.connect(dest || bus); if (wet) g.connect(rev); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.start(t); o.stop(t + dur + 0.05); return o; }
    function kick(t, v) { var o = tone("sine", t, 150, 0.34, 0.6 * v); o.frequency.exponentialRampToValueAtTime(44, t + 0.09); noise(t, 0.02, "highpass", 2500, 2000, 0.5, 0.34 * v).exponentialRampToValueAtTime(0.001, t + 0.02); }
    function sub(t, m, dur, v, to) { var o = ac.createOscillator(), g = ac.createGain(), w = ac.createWaveShaper(), c = new Float32Array(257); for (var i = 0; i < 257; i++) { var x = i / 128 - 1; c[i] = Math.tanh(2.4 * x); } w.curve = c; o.frequency.setValueAtTime(hz(m) * 1.6, t); o.frequency.exponentialRampToValueAtTime(hz(m), t + 0.05); if (to) o.frequency.exponentialRampToValueAtTime(hz(to), t + dur * 0.9); o.connect(w); w.connect(g); g.connect(bus); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.21 * v, t + 0.01); g.gain.setValueAtTime(0.21 * v, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.start(t); o.stop(t + dur + 0.02); }
    function clap(t, v) { [0, 0.011, 0.023].forEach(function (q, i) { noise(t + q, i === 2 ? 0.17 : 0.02, "bandpass", 1500, 1300, 1.1, 1.15 * v, i === 2).exponentialRampToValueAtTime(0.001, t + q + (i === 2 ? 0.17 : 0.02)); }); }
    function hat(t, v, open) { noise(t, open ? 0.2 : 0.035, "highpass", 8200, 7800, 0.7, 0.42 * v).exponentialRampToValueAtTime(0.0008, t + (open ? 0.2 : 0.035)); }
    function bell(t, m, v) { tone("sine", t, hz(m), 1.1, 0.21 * v, true); tone("triangle", t, hz(m) * 2.005, 0.5, 0.10 * v, true); tone("sine", t, hz(m) * 5.4, 0.09, 0.06 * v); }
    function pad(t, notes, dur) { var f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(320, t); f.frequency.linearRampToValueAtTime(900, t + dur * 0.6); f.frequency.linearRampToValueAtTime(380, t + dur); f.connect(bus); f.connect(rev); notes.forEach(function (m) { [-6, 6].forEach(function (dt) { var o = ac.createOscillator(), g = ac.createGain(); o.type = "sawtooth"; o.frequency.value = hz(m); o.detune.value = dt; o.connect(g); g.connect(f); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045, t + 0.35); g.gain.setValueAtTime(0.045, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur); o.start(t); o.stop(t + dur + 0.02); }); }); }
    function rise(t, dur, v) { var st = Math.max(0, t - dur), g = noise(st, t - st, "bandpass", 300, 6500, 1.2, 0.0005, true); g.exponentialRampToValueAtTime(0.34 * v, t - 0.02); g.linearRampToValueAtTime(0.0001, t + 0.03); }
    function hit(t, v) { var o = tone("sine", t, 95, 1.5, 0.5 * v, true); o.frequency.exponentialRampToValueAtTime(32, t + 0.5); noise(t, 0.7, "lowpass", 2600, 120, 0.7, 0.30 * v, true).exponentialRampToValueAtTime(0.001, t + 0.7); }
    var drop = P.starts[1] || 0, end = P.starts[P.starts.length - 1] || P.total, bar = 4 * B, CH = [[41, [53, 56, 60]], [41, [53, 56, 60]], [37, [49, 53, 56]], [39, [51, 55, 58]]], MEL = [72, null, 77, null, 80, null, 79, 77, null, 75, null, 72, null, null, 68, null];
    // the bars are counted from the drop, so the drums start exactly with the first title
    for (var b0 = -Math.ceil(drop / bar), n = Math.ceil((P.total - drop) / bar), b = b0; b < n; b++) {
      var T = drop + b * bar, c = CH[((b % 4) + 4) % 4], on = b >= 0 && T < end - 0.2, brk = on && b % 8 === 7;
      if (T + bar <= 0) continue; if (T >= 0 && T < P.total) pad(T, c[1], Math.min(bar, P.total - T));
      for (var s = 0; s < 16; s++) {
        var t = T + s * S16; if (t < 0 || t > P.total - 0.1) continue;
        if (T < end - 0.2 && MEL[s] != null && (b < 0 || b % 4 !== 3 || s < 8)) bell(t, MEL[s] + (c[0] === 37 ? -4 : c[0] === 39 ? -2 : 0), b < 0 ? 0.8 : 1);
        if (!on || t > end - 0.05) continue;
        if (!brk || s < 8) { if (s === 0 || s === 7 || (s === 10 && b % 2)) kick(t, s ? 0.8 : 1); if (s === 0) sub(t, c[0] - 12 + 12, 6 * S16, 1); if (s === 7) sub(t, c[0], 3 * S16, 0.9); if (s === 10) sub(t, c[0], 5 * S16, 0.85, b % 4 === 3 ? c[0] + 12 : 0); }
        if (s === 8) clap(t, 1);
        if (s % 2 === 0) hat(t, s % 4 ? 0.7 : 1); if (s === 14) hat(t, 0.8, true);
        if ((s === 6 && b % 2) || (s === 12 && b % 4 === 2)) for (var r = 0; r < 6; r++) hat(t + r * S16 / 3, 0.4 + r * 0.1);
        if (brk && s >= 12) clap(t, 0.4 + 0.15 * (s - 12));
      }
    }
    // the cuts: a rise into each scene, a hit on the ones that open something new
    P.starts.forEach(function (t, i) { if (!i || t > P.total - 0.4) return; var d = t - P.starts[i - 1]; rise(t, Math.min(0.55, d * 0.7), d > 1.4 ? 1 : 0.45); if (d > 1.4 && (i === 1 || i === P.starts.length - 1 || (P.starts[i + 1] || P.total) - t > 1.8)) hit(t, i === 1 ? 1 : 0.55); });
    hit(0.01, 0.8); sub(end, 29, Math.max(0.5, P.total - end), 0.9); [53, 60, 65, 68, 72].forEach(function (m, i) { bell(end + i * 0.05, m + 12, 1.1); });
    // back for the highlights' own sound, up again after
    if (film) (P.plays || []).forEach(function (p) { if (!p.heard) return; lvl.gain.setValueAtTime(0.62, Math.max(0, p.at - 0.12)); lvl.gain.linearRampToValueAtTime(0.3, p.at + 0.05); lvl.gain.setValueAtTime(0.3, p.at + p.dur - 0.05); lvl.gain.linearRampToValueAtTime(0.62, p.at + p.dur + 0.25); });
    comp.ratio.value = 5; bus.gain.setValueAtTime(1, Math.max(0, P.total - 0.9)); bus.gain.linearRampToValueAtTime(0, P.total - 0.02);
  }
  window.BAReelMusic = { make: make };
})();
