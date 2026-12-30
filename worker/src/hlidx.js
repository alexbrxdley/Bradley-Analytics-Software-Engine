// The Highlight Index: each highlight video's plays (start, end, who, what), made on a computer by docs/indexer.html
// (docs/assets/hl-index.js) and kept here for the app's stories, the Reel Generator and the tracking.
//
//   GET  /hlidx/list         { videoId: { g, n, m, at } } -- every indexed video
//   GET  /hlidx/<videoId>    that video's index (404 if none yet)
//   POST /hlidx/<videoId>    { g, dur, plays: [...] }  (a newer index of the same video replaces the old one)
//
// Kept in Supabase, table public.hl_index (supabase/schema-15.sql), written with the SUPABASE_SERVICE_KEY secret: no daily
// limit. (They used to be kept in the ALERTS KV namespace, "hlx:<videoId>" and "hlx:list": KV's free plan allows 1,000
// saves a day for the whole site, and once those ran out no index could be saved, so the indexer kept starting over.
// The old ones are still read from there, and copied to Supabase the first time they're asked for.)

import { robot, admin } from "./trust.js";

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

const sbOn = (env) => !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
const sbBase = (env) => String(env.SUPABASE_URL).replace(/^(https:\/\/[^/]+).*$/, "$1") + "/rest/v1/hl_index";
const sbHead = (env, extra) => ({ apikey: env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json", ...(extra || {}) });
async function sbGet(env, q) { const r = await fetch(sbBase(env) + q, { headers: sbHead(env) }); if (!r.ok) throw new Error("database " + r.status); return r.json(); }
async function sbPut(env, row) {
  const r = await fetch(sbBase(env) + "?on_conflict=vid", { method: "POST", headers: sbHead(env, { Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify(row) });
  if (!r.ok) throw new Error("database " + r.status + ": " + (await r.text()).slice(0, 160));
}
const kvGet = async (env, k) => { try { return env.ALERTS ? await env.ALERTS.get(k, "json") : null; } catch (e) { return null; } };

export async function handleHlidx(req, env, url) {
  if (!sbOn(env) && !env.ALERTS) return [503, { error: "storage not set up" }];
  if (url.pathname === "/hlidx/list" && req.method === "GET") {
    const list = (await kvGet(env, "hlx:list")) || {};
    if (sbOn(env)) {
      try { for (const r of await sbGet(env, "?select=vid,g,n,m,at&order=at.desc&limit=5000")) list[r.vid] = { g: r.g, n: r.n, m: r.m, at: r.at }; }
      catch (e) { /* the database is down: what KV has */ }
    }
    return [200, list, { "Cache-Control": "public, max-age=30" }];
  }
  const m = /^\/hlidx\/([A-Za-z0-9_-]{11})$/.exec(url.pathname);
  if (!m) return [404, { error: "not found" }];
  const vid = m[1];
  if (req.method === "GET") {
    if (sbOn(env)) {
      try { const rows = await sbGet(env, "?vid=eq." + vid + "&select=vid,g,dur,plays,at"); if (rows[0]) return [200, Object.assign({ v: 1 }, rows[0]), { "Cache-Control": "public, max-age=120" }]; }
      catch (e) { /* fall through to KV */ }
    }
    const d = await kvGet(env, "hlx:" + vid);
    if (d && sbOn(env)) { try { await sbPut(env, { vid, g: d.g || null, dur: d.dur || 0, n: d.plays.length, m: d.plays.filter((p) => p.ev).length, plays: d.plays, at: d.at }); } catch (e) {} }
    return d ? [200, d, { "Cache-Control": "public, max-age=120" }] : [404, { error: "not indexed yet" }];
  }
  if (req.method === "POST") {
    // (only the site's own indexer, or you signed in as the admin: nobody else can change what a video's plays are)
    if (!(await robot(req, env)) && !(await admin(req, env))) return [401, { error: "Sign in on the website with your admin account first, then save again." }];
    if ((+req.headers.get("content-length") || 0) > 400000) return [413, { error: "too big" }];
    let b; try { b = await req.json(); } catch (e) { return [400, { error: "bad json" }]; }
    const plays = (Array.isArray(b && b.plays) ? b.plays : []).slice(0, 400).map(cleanPlay).filter(Boolean).sort((a, z) => a.s - z.s);
    if (plays.length < 3) return [400, { error: "too few plays" }];
    const g = b.g ? String(b.g).replace(/[^0-9]/g, "").slice(0, 12) : null;
    const out = { vid, g, dur: Math.max(0, Math.round(+b.dur || 0)), at: new Date().toISOString(), v: 1, plays };
    const n = plays.length, mm = plays.filter((p) => p.ev).length;
    if (sbOn(env)) {
      try { await sbPut(env, { vid, g, dur: out.dur, n, m: mm, plays, at: out.at }); return [200, { ok: true, plays: n, kept: "database" }]; }
      catch (e) { if (!env.ALERTS) return [502, { error: "couldn't save: " + e.message }]; }
    }
    try {
      await env.ALERTS.put("hlx:" + vid, JSON.stringify(out));
      const list = (await kvGet(env, "hlx:list")) || {};
      list[vid] = { g, n, m: mm, at: out.at };
      await env.ALERTS.put("hlx:list", JSON.stringify(list));
      return [200, { ok: true, plays: n, kept: "kv" }];
    } catch (e) {
      return [507, { error: "the site's storage is full for today (Cloudflare KV's free daily limit). Run supabase/schema-15.sql so indexes go to the database instead." }];
    }
  }
  return [405, { error: "method" }];
}
