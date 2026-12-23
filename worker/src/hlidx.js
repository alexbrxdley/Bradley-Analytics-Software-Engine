// The Highlight Index: each highlight video's plays (start, end, who, what), made on a computer by docs/indexer.html
// (docs/assets/hl-index.js) and kept here for the app's stories, the Reel Generator and the tracking.
//
//   GET  /hlidx/list         { videoId: { g, n, at } } -- every indexed video
//   GET  /hlidx/<videoId>    that video's index (404 if none yet)
//   POST /hlidx/<videoId>    { g, dur, plays: [...] }  (a newer index of the same video replaces the old one)
//
// Kept in the ALERTS KV namespace: "hlx:<videoId>" and "hlx:list".

function cleanPlay(p) {
  if (!p || typeof p.s !== "number" || typeof p.e !== "number" || !(p.e > p.s) || p.s < 0 || p.e > 36000) return null;
  const o = { s: Math.round(p.s * 10) / 10, e: Math.round(p.e * 10) / 10 };
  if (Number.isInteger(p.per) && p.per > 0 && p.per < 10) o.per = p.per;
  if (typeof p.clk === "string") o.clk = p.clk.slice(0, 8);
  if (p.ev != null) o.ev = String(p.ev).slice(0, 24);
  if (typeof p.k === "string") o.k = p.k.slice(0, 6);
  if (typeof p.x === "string") o.x = p.x.slice(0, 200);
  if (typeof p.tm === "string") o.tm = p.tm.slice(0, 5);
  if (Array.isArray(p.p)) o.p = p.p.slice(0, 4).filter((q) => Array.isArray(q)).map((q) => [String(q[0]).slice(0, 16), String(q[1] || "").slice(0, 40)]);
  if (Array.isArray(p.sc) && p.sc.length === 2 && p.sc.every((v) => Number.isInteger(v) && v >= 0 && v < 300)) o.sc = p.sc;
  if (p.guess) o.guess = 1;
  return o;
}

export async function handleHlidx(req, env, url) {
  if (!env.ALERTS) return [503, { error: "storage not set up" }];
  if (url.pathname === "/hlidx/list" && req.method === "GET") {
    return [200, (await env.ALERTS.get("hlx:list", "json")) || {}, { "Cache-Control": "public, max-age=60" }];
  }
  const m = /^\/hlidx\/([A-Za-z0-9_-]{11})$/.exec(url.pathname);
  if (!m) return [404, { error: "not found" }];
  const vid = m[1], key = "hlx:" + vid;
  if (req.method === "GET") {
    const d = await env.ALERTS.get(key, "json");
    return d ? [200, d, { "Cache-Control": "public, max-age=120" }] : [404, { error: "not indexed yet" }];
  }
  if (req.method === "POST") {
    if ((+req.headers.get("content-length") || 0) > 400000) return [413, { error: "too big" }];
    let b; try { b = await req.json(); } catch (e) { return [400, { error: "bad json" }]; }
    const plays = (Array.isArray(b && b.plays) ? b.plays : []).slice(0, 400).map(cleanPlay).filter(Boolean).sort((a, z) => a.s - z.s);
    if (plays.length < 3) return [400, { error: "too few plays" }];
    const g = b.g ? String(b.g).replace(/[^0-9]/g, "").slice(0, 12) : null;
    const out = { vid, g, dur: Math.max(0, Math.round(+b.dur || 0)), at: new Date().toISOString(), v: 1, plays };
    await env.ALERTS.put(key, JSON.stringify(out));
    const list = (await env.ALERTS.get("hlx:list", "json")) || {};
    list[vid] = { g, n: plays.length, m: plays.filter((p) => p.ev).length, at: out.at };
    await env.ALERTS.put("hlx:list", JSON.stringify(list));
    return [200, { ok: true, plays: plays.length }];
  }
  return [405, { error: "method" }];
}
