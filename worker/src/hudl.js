// Hudl game film for the Film Room: a Hudl link in, the game's video out -- no screen sharing.
//
//   GET /hudl/resolve?u=<a Hudl link>   -> { id, title, status, hls, variants: [{ w, h, bw, hls }] }
//   GET /hudl/hls?u=<a Hudl video URL>  -> the stream's playlists and pieces, readable by the site
//
// A Hudl broadcast (fan.hudl.com, vcloud.hudl.com) is an HLS stream on va.hudl.com: playlists (.m3u8) and
// 4-second pieces (.ts). Hudl doesn't let other sites read them, so they come through here: the playlists are
// rewritten so each piece is fetched through /hudl/hls too, and everything is answered with CORS for the site.
// Pieces are cached at Cloudflare (a game is watched and tracked more than once). Only Hudl's own addresses are
// fetched: this is not an open proxy.
//
// How a link becomes a broadcast:
//   vcloud.hudl.com/broadcast/embed/5129985, .../broadcast/5129985, ?b=5129985   -> 5129985
//   fan.hudl.com/...?s=<schedule entry> (the schedule's "Watch")                   -> Hudl's public GraphQL lookup
//   any other Hudl page with a broadcast on it                                      -> read from the page
// then vcloud.hudl.com/api/broadcast/vmap/<id> names the stream's address (its .m3u8).

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const GQL = "https://www.hudl.com/api/public/graphql/query";
const OK_HOST = /(^|\.)hudl\.com$/i;

function out(body, status, extra) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", ...(extra || {}) } });
}
async function get(u, opts) {
  const r = await fetch(u, { ...(opts || {}), headers: { "User-Agent": UA, Accept: "*/*", Referer: "https://vcloud.hudl.com/", ...((opts && opts.headers) || {}) } });
  if (!r.ok) throw new Error("Hudl answered " + r.status);
  return r;
}

// a broadcast id from the link itself, if it's there
export function idFromLink(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  if (!OK_HOST.test(u.hostname)) return null;
  const m = u.pathname.match(/\/broadcast(?:s)?\/(?:embed\/)?(\d{4,})/i) || u.pathname.match(/\/(?:watch|video)\/broadcast\/(\d{4,})/i);
  if (m) return m[1];
  const b = u.searchParams.get("b") || u.searchParams.get("broadcastId");
  if (b && /^\d{4,}$/.test(b)) return b;
  if (b) { try { const d = atob(b); const n = d.match(/^Broadcast(\d+)$/); if (n) return n[1]; } catch { /* not base64 */ } }
  return null;
}
// the schedule entry ("s" on fan.hudl.com's schedule links), as Hudl's GraphQL id
export function scheduleEntryOf(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  const s = u.searchParams.get("s") || u.searchParams.get("scheduleEntryId");
  if (!s) return null;
  if (/^\d+$/.test(s)) return btoa("ScheduleEntry" + s);
  try { if (/^ScheduleEntry\d+$/.test(atob(s))) return s; } catch { /* not base64 */ }
  return null;
}

async function idFromSchedule(entry) {
  const r = await get(GQL, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: "query Q($scheduleEntryId: ID!) { getBroadcastByScheduleEntryId(scheduleEntryId: $scheduleEntryId) { internalId title } }",
      variables: { scheduleEntryId: entry } }) });
  const j = await r.json();
  const b = j && j.data && j.data.getBroadcastByScheduleEntryId;
  return b && b.internalId ? String(b.internalId) : null;
}
async function idFromPage(link) {
  const t = await (await get(link, { headers: { Accept: "text/html" } })).text();
  const m = t.match(/vcloud\.hudl\.com\/broadcast\/embed\/(\d{4,})/) || t.match(/"internalBroadcastId"\s*:\s*"?(\d{4,})/) || t.match(/broadcast\/(\d{6,})/);
  if (m) return m[1];
  const g = t.match(/QnJvYWRjYXN0[A-Za-z0-9+/=]{4,}/);
  if (g) { try { const n = atob(g[0]).match(/^Broadcast(\d+)$/); if (n) return n[1]; } catch { /* no */ } }
  return null;
}

// the broadcast's facts from its VMAP (XML): title, status and the stream's address
export function parseVmap(xml) {
  const dec = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const tag = xml.match(/<Broadcast\b[^>]*>/);
  const attr = (k) => { const m = tag && tag[0].match(new RegExp("\\b" + k + '="([^"]*)"')); return m ? dec(m[1]) : null; };
  const all = (xml.match(/https?:\/\/[^"'\s<>\]]+?\.m3u8[^"'\s<>\]]*/g) || []).map(dec);
  const hls = all.find((u) => /video\.(live|ondemand)?\.?m3u8|\/video\.[a-z.]*m3u8/i.test(u)) || all[0] || null;
  return { title: attr("title"), status: attr("status"), date: attr("date"), hls };
}

// a playlist, rewritten: every piece and every other playlist it names goes through /hudl/hls (as an absolute URL)
export function rewritePlaylist(text, base, self) {
  const wrap = (ref) => self + "?u=" + encodeURIComponent(new URL(ref, base).href);
  return text.split(/\r?\n/).map((line) => {
    if (!line) return line;
    if (line[0] === "#") return line.replace(/URI="([^"]+)"/g, (_, ref) => 'URI="' + wrap(ref) + '"');
    return wrap(line.trim());
  }).join("\n");
}
// the master playlist's versions (resolution, bitrate), each with its own address
export function variantsOf(text, base) {
  const lines = text.split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^#EXT-X-STREAM-INF:(.*)$/);
    if (!m) continue;
    const res = (m[1].match(/RESOLUTION=(\d+)x(\d+)/) || []), bw = +((m[1].match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
    let j = i + 1; while (j < lines.length && (!lines[j] || lines[j][0] === "#")) j++;
    if (lines[j]) out.push({ w: +res[1] || 0, h: +res[2] || 0, bw, url: new URL(lines[j].trim(), base).href });
  }
  return out;
}

export async function handleHudl(req, env, url, ctx) {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "86400" } });
  if (req.method !== "GET") return out({ error: "GET only" }, 405);
  const self = url.origin + "/hudl/hls";

  if (url.pathname === "/hudl/resolve") {
    const link = (url.searchParams.get("u") || "").trim();
    let host = "";
    try { host = new URL(link).hostname; } catch { /* checked below */ }
    if (!OK_HOST.test(host)) return out({ error: "That isn't a Hudl link." }, 400);
    try {
      let id = idFromLink(link);
      const entry = !id && scheduleEntryOf(link);
      if (entry) id = await idFromSchedule(entry);
      if (!id) id = await idFromPage(link);
      if (!id) return out({ error: "No game video was found on that Hudl page. Open the game on Hudl and copy the link of the page where its video plays." }, 404);
      const vm = parseVmap(await (await get(`https://vcloud.hudl.com/api/broadcast/vmap/${id}?minify_js=1&v=2`)).text());
      if (!vm.hls) return out({ error: "That Hudl game has no video yet (it may not have been streamed, or it's still processing)." }, 404);
      const master = await (await get(vm.hls)).text();
      const variants = variantsOf(master, vm.hls).map((v) => ({ w: v.w, h: v.h, bw: v.bw, hls: self + "?u=" + encodeURIComponent(v.url) }));
      return out({ id, title: vm.title, status: vm.status, date: vm.date, hls: self + "?u=" + encodeURIComponent(vm.hls), variants }, 200, { "Cache-Control": "public, max-age=300" });
    } catch (e) {
      return out({ error: "Couldn't read that Hudl game: " + (e.message || e) }, 502);
    }
  }

  if (url.pathname === "/hudl/hls") {
    let target;
    try { target = new URL(url.searchParams.get("u") || ""); } catch { return out({ error: "bad address" }, 400); }
    if (target.protocol !== "https:" || !OK_HOST.test(target.hostname)) return out({ error: "Hudl addresses only" }, 400);
    const isList = /\.m3u8$/i.test(target.pathname);
    const cache = caches.default, key = new Request(target.href, { method: "GET" });
    if (!isList) { const hit = await cache.match(key); if (hit) return hit; }
    let r;
    try { r = await fetch(target.href, { headers: { "User-Agent": UA, Accept: "*/*", Referer: "https://vcloud.hudl.com/", Origin: "https://vcloud.hudl.com", ...(req.headers.get("Range") ? { Range: req.headers.get("Range") } : {}) }, cf: isList ? { cacheTtl: 30 } : { cacheTtl: 86400, cacheEverything: true } }); }
    catch (e) { return out({ error: String(e.message || e) }, 502); }
    if (!r.ok && r.status !== 206) return out({ error: "Hudl answered " + r.status }, r.status === 404 ? 404 : 502);
    if (isList) {
      const text = rewritePlaylist(await r.text(), target.href, self);
      return new Response(text, { status: 200, headers: { "Content-Type": "application/vnd.apple.mpegurl", "Access-Control-Allow-Origin": "*",
        "Cache-Control": /ENDLIST/.test(text) ? "public, max-age=3600" : "no-store" } });
    }
    const resp = new Response(r.body, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") || "video/mp2t", "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=604800, immutable", ...(r.headers.get("Content-Length") ? { "Content-Length": r.headers.get("Content-Length") } : {}) } });
    if (r.status === 200 && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(key, resp.clone()).catch(() => {}));
    return resp;
  }
  return out({ error: "not found" }, 404);
}
