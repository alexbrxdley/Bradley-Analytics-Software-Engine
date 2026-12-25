/* A made-up possession with known answers: a pass, then an open three that goes in, guarded man to man. Run: node film-analytics.test.js */
"use strict";
const fs = require("fs"), vm = require("vm"); vm.runInThisContext(fs.readFileSync(__dirname + "/film-analytics.js", "utf8"));
const FA = globalThis.BAFilmAnalytics; let bad = 0; const ok = (c, m) => { console.log(c ? "PASS" : "FAIL", m); if (!c) { bad++; process.exitCode = 1; } };
const fps = 10, px = (X, Y) => [600 + X * 11, 330 + Y * 8], H = [1 / 11, 0, -600 / 11, 0, 1 / 8, -330 / 8, 0, 0, 1], rim = [...px(41.75, 0)]; rim[1] -= 100; const R = [[600 - 41.75 * 11, 230, 7.5], [rim[0], rim[1], 7.5]];
const O = [[14, 0], [18, -20], [18, 20], [38, -22.5], [36, 8]], F = [];
for (let i = 0; i < 90; i++) {
  const P = [], box = (id, X, Y) => { const q = px(X, Y); P.push([id, Math.round(q[0] - 14), Math.round(q[1] - 70), Math.round(q[0] + 14), Math.round(q[1]), 90]); };
  O.forEach((o, k) => { box(k + 1, o[0], o[1]); const d = Math.hypot(41.75 - o[0], -o[1]), g = k === 1 ? 7.5 : 3; box(k + 11, o[0] + (41.75 - o[0]) / d * g, o[1] + -o[1] / d * g); });
  let b; const a = px(...O[0]), c = px(...O[1]);
  if (i < 25) b = [a[0] + 10, a[1] - 35]; else if (i < 30) { const u = (i - 25) / 5; b = [a[0] + (c[0] - a[0]) * u, a[1] - 45 + (c[1] - a[1]) * u]; } else if (i < 40) b = [c[0] + 8, c[1] - 40]; else if (i < 52) { const u = (i - 40) / 12; b = [c[0] + (rim[0] - c[0]) * u, c[1] - 75 + (rim[1] - c[1] + 75) * u - 200 * u * (1 - u)]; } else if (i < 58) b = [rim[0], rim[1] + (i - 52) * 12]; else b = null;
  F.push({ t: i / fps, P, B: null, M: null, cut: false, H, R, U: b ? [[Math.round(b[0]), Math.round(b[1]), 80], [100, 100, 30]] : null });
}
const tr = []; for (let k = 0; k < 5; k++) tr.push({ id: k + 1, slot: 1, team: "A", num: { [k + 1]: 99 } }, { id: k + 11, slot: 1, team: "B", num: { [k + 11]: 99 } });
const X = FA.analyze({ frames: F, tracks: tr, calib: { court: "nba", keyframes: [] }, labels: {}, roster: [], meta: { fps, oursFixed: true } });
const s = X.events.find(e => e.type === "shot"), p = X.events.find(e => e.type === "pass"), D = X.defence, box = id => X.players.find(q => q.id === id).box;
ok(p && p.player === 1 && p.to === 2, "the pass, 1 to 2"); ok(s && s.player === 2 && s.made && s.three, "his three goes in"); ok(s && s.how === "catch and shoot", "off the catch: " + (s && s.how));
ok(s && Math.abs(s.open - 7.5) < 0.6 && s.look === "wide open", "7.5 feet of room: " + (s && s.open)); ok(s && s.guardedBy === 12 && box(12).d_pts === 3, "charged to the man guarding him"); ok(s && s.value === 1.2, "worth 1.2 points: " + (s && s.value));
ok(D.pairs.filter(g => g.d === g.o + 10).length === 5, "all five matchups"); ok(box(1).ast === 1, "the assist"); console.log(bad ? bad + " failed" : "all passed");
