// Shared tracking for the YouTube highlights (Bradley Video Tracking Software).
//
// A YouTube video plays in YouTube's own frame, so a page can't read its picture -- except on a computer that shares
// its tab (Chrome, Edge). So the first time a highlight video is watched with tracking on, or indexed (indexer.html), what the
// tracker finds (each player's box, team and number, against the video's own clock -- never the video itself) is sent
// here and kept. Everyone who opens that video afterwards, on any phone or computer, gets it drawn over the YouTube
// player in step with it, with no work on their device.
//
// It's kept a minute of video at a time, each minute already packed (gzip) by the browser that sends it. This server never opens
// one: a Worker is only allowed a few thousandths of a second of computing, and unpacking, joining and repacking a whole video's
// tracking on every upload went past that, so nothing was ever saved. The page that reads it checks it (assets/highlight-track.js).
//
//   GET  /track/<videoId>             { v: 4, dur, parts: { "<minute>": [pictures with the players in them, when kept] } } (404 if none yet)
//   GET  /track/<videoId>/<minute>    that minute, gzipped JSON: { fw, fh, home, sess, frames }
//   POST /track/<videoId>/<minute>    the same; headers X-Seen: pictures with the players in them, X-Dur: the video's length (s)
//
// In the ALERTS KV namespace: "trk4:<videoId>" (the list) and "trk4:<videoId>:<minute>".

const MAX_PART = 900000, MAX_MINUTE = 120;

export async function handleTrack(req, env, url) {
  const m = /^\/track\/([A-Za-z0-9_-]{11})(?:\/(\d{1,3}))?$/.exec(url.pathname);
  if (!m || (m[2] && +m[2] > MAX_MINUTE)) return [404, { error: "not found" }];
  if (!env.ALERTS) return [503, { error: "storage not set up" }];
  const key = "trk4:" + m[1], k = m[2] == null ? null : String(+m[2]);
  if (req.method === "GET") {
    if (k == null) { const d = await env.ALERTS.get(key, "json"); return d ? [200, d, { "Cache-Control": "public, max-age=60" }] : [404, { error: "not tracked yet" }]; }
    const b = await env.ALERTS.get(key + ":" + k, "stream");
    // (sent as the packed bytes they are: the page unpacks them itself)
    return b ? [200, new Response(b, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "public, max-age=600" } })] : [404, { error: "not tracked yet" }];
  }
  if (req.method === "POST" && k != null) {
    if ((+req.headers.get("content-length") || 0) > MAX_PART) return [413, { error: "too big" }];
    const seen = Math.round(+req.headers.get("X-Seen") || 0), dur = Math.round(+req.headers.get("X-Dur") || 0);
    if (!(seen >= 5 && seen < 20000)) return [400, { error: "too little" }];
    const b = await req.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(2, b.byteLength));
    if (b.byteLength > MAX_PART || b.byteLength < 60 || h[0] !== 0x1f || h[1] !== 0x8b) return [400, { error: "not gzip" }];
    const list = (await env.ALERTS.get(key, "json")) || { v: 4, dur: 0, parts: {} }, old = list.parts[k];
    // (whichever saw the players better is kept: a slow computer's few pictures never replace a good minute)
    if (old && old[0] > seen * 1.05) return [200, { ok: true, kept: "earlier" }];
    await env.ALERTS.put(key + ":" + k, b);
    list.parts[k] = [seen, new Date().toISOString().slice(0, 16)]; if (dur > 0 && dur < 36000) list.dur = dur;
    await env.ALERTS.put(key, JSON.stringify(list));
    return [200, { ok: true, kept: "new", minutes: Object.keys(list.parts).length }];
  }
  return [405, { error: "method" }];
}
