// Shared tracking for the YouTube highlights (Bradley Video Tracking Software).
//
// A YouTube video plays in YouTube's own frame, so a page can't read its picture -- except on a computer that shares
// its tab (Chrome, Edge). So the first time a highlight video is watched with tracking on, on a computer, what the
// tracker finds (each player's box, team and number, against the video's own clock -- never the video itself) is sent
// here and kept. Everyone who opens that video afterwards, on any phone or computer, gets it drawn over the YouTube
// player in step with it, with no work on their device. Each new viewer's tracking fills in the parts not covered yet.
//
//   GET  /track/<videoId>   the tracking kept for that video (404 if none yet)
//   POST /track/<videoId>   { fw: 1000, fh, frames: [[t, [[id, x1, y1, x2, y2], ...], { id: team }, { id: number }, cut, { id: [x, y] feet }, ball, court, rims]] }
//
// Kept in the ALERTS KV namespace as "trk3:<videoId>" (one write per upload: a viewer uploads every ~40 seconds).

const MAX_FRAMES = 30000, MAX_BYTES = 6e6;

function clean(frames) {
  const out = [];
  if (!Array.isArray(frames)) return out;
  for (const f of frames.slice(0, MAX_FRAMES)) {
    if (!Array.isArray(f) || typeof f[0] !== "number" || !(f[0] >= 0 && f[0] < 36000) || !Array.isArray(f[1])) continue;
    const P = [], show = {}, N = {};
    for (const p of f[1].slice(0, 14)) {
      if (!Array.isArray(p) || p.length < 5 || !p.every((v) => typeof v === "number" && isFinite(v) && Math.abs(v) < 1e5)) continue;
      P.push(p.slice(0, 5).map((v) => Math.round(v)));
    }
    const s = f[2] && typeof f[2] === "object" ? f[2] : {}, n = f[3] && typeof f[3] === "object" ? f[3] : {};
    for (const p of P) {
      const id = String(p[0]);
      if (s[id] === "A" || s[id] === "B" || s[id] === "?") show[id] = s[id];
      if (typeof n[id] === "string" || typeof n[id] === "number") { const v = String(n[id]).replace(/[^0-9]/g, "").slice(0, 2); if (v) N[id] = v; }
    }
    // the court: where each stands (feet), the ball, the picture -> court mapping, the rims (all numbers, nothing else)
    const nums = (a, n) => (Array.isArray(a) && a.length === n && a.every((v) => typeof v === "number" && isFinite(v)) ? a : null);
    const F = {}, f5 = f[5] && typeof f[5] === "object" ? f[5] : {};
    for (const p of P) { const id = String(p[0]), q = nums(f5[id], 2); if (show[id] && q) F[id] = q; }
    const rims = Array.isArray(f[8]) ? f[8].slice(0, 2).map((r) => nums(r, 3)) : null;
    out.push([Math.round(f[0] * 100) / 100, P, show, N, f[4] ? 1 : 0, F, nums(f[6], 4), nums(f[7], 9), rims, Array.isArray(f[9]) ? f[9].slice(0, 4).map((u) => nums(u, 3)).filter(Boolean) : null]);
  }
  return out;
}

// second by second, whichever saw the players better is kept: how many of its pictures there have a team's worth of men in
// them (a blank stretch, or a slow computer's few pictures, never stands in the way of a good one)
const seen = (f) => f[1].length >= 4;
function merge(old, add) {
  const bins = new Map(), put = (list, k) => { for (const f of list) { const s = Math.floor(f[0]); let b = bins.get(s); if (!b) bins.set(s, (b = [[], []])); b[k].push(f); } };
  put(old, 0); put(add, 1);
  const out = [];
  for (const [o, n] of bins.values()) { const so = o.filter(seen).length, sn = n.filter(seen).length; out.push(...(sn > so + 1 || !o.length || (!so && n.length > o.length) ? n : o)); }
  return out.sort((a, b) => a[0] - b[0]);
}

export async function handleTrack(req, env, url, ctx) {
  const m = /^\/track\/([A-Za-z0-9_-]{11})$/.exec(url.pathname);
  if (!m) return [404, { error: "not found" }];
  // ("trk3": earlier recordings were often blank -- the players hadn't been saved, or never found -- so they aren't used)
  const key = "trk3:" + m[1];
  if (!env.ALERTS) return [503, { error: "storage not set up" }];
  if (req.method === "GET") {
    const d = await env.ALERTS.get(key, "json");
    return d ? [200, d, { "Cache-Control": "public, max-age=60" }] : [404, { error: "not tracked yet" }];
  }
  if (req.method === "POST") {
    const len = +req.headers.get("content-length") || 0;
    if (len > MAX_BYTES) return [413, { error: "too big" }];
    let body; try { body = await req.json(); } catch (e) { return [400, { error: "bad json" }]; }
    const add = clean(body && body.frames);
    if (add.length < 10 || add.filter(seen).length < 5) return [400, { error: "too little" }];
    const fh = Math.max(200, Math.min(2000, Math.round(+body.fh || 562)));
    const cur = (await env.ALERTS.get(key, "json")) || { fw: 1000, fh, frames: [] };
    const frames = merge(cur.frames || [], add).slice(0, MAX_FRAMES);
    const out = { fw: 1000, fh: cur.fh || fh, frames, updated: new Date().toISOString() };
    const txt = JSON.stringify(out);
    if (txt.length > 20e6) return [413, { error: "full" }];
    await env.ALERTS.put(key, txt);
    return [200, { ok: true, frames: frames.length }];
  }
  return [405, { error: "method" }];
}
