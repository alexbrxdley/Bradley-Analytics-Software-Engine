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
// Kept in Supabase (supabase/schema-16.sql: the table hl_track says which minutes there are, the private bucket hl-tracks holds them),
// written with the SUPABASE_SERVICE_KEY secret: no daily limit. Until that file has been run, or without the secret, in the ALERTS KV
// namespace as before ("trk4:<videoId>", "trk4:<videoId>:<minute>"), whose free plan allows 1,000 saves a day for the whole site.

import { robot } from "./trust.js";

const MAX_PART = 900000, MAX_MINUTE = 120;

const sbOn = (env) => !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
const sbUrl = (env) => String(env.SUPABASE_URL).replace(/^(https:\/\/[^/]+).*$/, "$1");
const sbHead = (env, extra) => ({ apikey: env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY, ...(extra || {}) });
const file = (env, vid, k) => sbUrl(env) + "/storage/v1/object/hl-tracks/" + vid + "/" + k + ".gz";

// the two places it can be: { list(vid), part(vid, k), put(vid, k, bytes, list) }
const base = (env) => ({
  async list(vid) {
    const r = await fetch(sbUrl(env) + "/rest/v1/hl_track?vid=eq." + vid + "&select=dur,parts", { headers: sbHead(env) });
    if (!r.ok) throw new Error("database " + r.status); const d = (await r.json())[0]; return d ? { v: 4, dur: d.dur, parts: d.parts || {} } : null;
  },
  async part(vid, k) { const r = await fetch(file(env, vid, k), { headers: sbHead(env) }); return r.ok ? r.body : null; },
  async put(vid, k, b, list) {
    const r = await fetch(file(env, vid, k), { method: "POST", headers: sbHead(env, { "Content-Type": "application/octet-stream", "x-upsert": "true" }), body: b });
    if (!r.ok) throw new Error("storage " + r.status + ": " + (await r.text()).slice(0, 120));
    const q = await fetch(sbUrl(env) + "/rest/v1/hl_track?on_conflict=vid", { method: "POST", headers: sbHead(env, { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify({ vid, dur: list.dur, parts: list.parts, at: new Date().toISOString() }) });
    if (!q.ok) throw new Error("database " + q.status);
  }
});
const kv = (env) => ({
  list: (vid) => env.ALERTS.get("trk4:" + vid, "json"),
  part: (vid, k) => env.ALERTS.get("trk4:" + vid + ":" + k, "stream"),
  async put(vid, k, b, list) { await env.ALERTS.put("trk4:" + vid + ":" + k, b); await env.ALERTS.put("trk4:" + vid, JSON.stringify(list)); }
});

export async function handleTrack(req, env, url) {
  const m = /^\/track\/([A-Za-z0-9_-]{11})(?:\/(\d{1,3}))?$/.exec(url.pathname);
  if (!m || (m[2] && +m[2] > MAX_MINUTE)) return [404, { error: "not found" }];
  const at = [sbOn(env) ? base(env) : null, env.ALERTS ? kv(env) : null].filter(Boolean);
  if (!at.length) return [503, { error: "storage not set up" }];
  const vid = m[1], k = m[2] == null ? null : String(+m[2]);
  // (the first place that has it; one that's down, or not set up yet, is passed over)
  const first = async (f) => { for (const s of at) { try { const v = await f(s); if (v) return v; } catch (e) {} } return null; };
  if (req.method === "GET") {
    if (k == null) { const d = await first((s) => s.list(vid)); return d ? [200, d, { "Cache-Control": "public, max-age=60" }] : [404, { error: "not tracked yet" }]; }
    const b = await first((s) => s.part(vid, k));
    // (sent as the packed bytes they are: the page unpacks them itself)
    return b ? [200, new Response(b, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "public, max-age=600" } })] : [404, { error: "not tracked yet" }];
  }
  if (req.method === "POST" && k != null) {
    if ((+req.headers.get("content-length") || 0) > MAX_PART) return [413, { error: "too big" }];
    const seen = Math.round(+req.headers.get("X-Seen") || 0), dur = Math.round(+req.headers.get("X-Dur") || 0);
    if (!(seen >= 5 && seen < 20000)) return [400, { error: "too little" }];
    const b = await req.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(2, b.byteLength));
    if (b.byteLength > MAX_PART || b.byteLength < 60 || h[0] !== 0x1f || h[1] !== 0x8b) return [400, { error: "not gzip" }];
    const trusted = await robot(req, env);
    let why = "";
    for (const s of at) {
      try {
        const list = (await s.list(vid)) || { v: 4, dur: 0, parts: {} }, old = list.parts[k];
        // (whichever saw the players better is kept: a slow computer's few pictures never replace a good minute)
        // (a minute the site's own tracker made is never replaced by a visitor's)
        if (old && old[2] && !trusted) return [200, { ok: true, kept: "earlier" }];
        if (old && !(trusted && !old[2]) && old[0] > seen * 1.05) return [200, { ok: true, kept: "earlier" }];
        list.parts[k] = [seen, new Date().toISOString().slice(0, 16)].concat(trusted ? [1] : []); if (dur > 0 && dur < 36000) list.dur = dur;
        await s.put(vid, k, b, list);
        return [200, { ok: true, kept: "new", minutes: Object.keys(list.parts).length }];
      } catch (e) { why = why || String((e && e.message) || e); }
    }
    return [507, { error: "couldn't be kept: " + why + ". Has supabase/schema-16.sql been run?" }];
  }
  return [405, { error: "method" }];
}
