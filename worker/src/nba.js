// The dashboard's NBA data: the browser asks this Worker, the Worker asks the NBA.
//
//   GET /nba/stats/<endpoint>?<params>   stats.nba.com/stats/<endpoint> (the same calls nba_api made for the old
//                                        Streamlit dashboard). stats.nba.com turns away cloud servers, so the call goes
//                                        straight from Cloudflare first; if that fails, through one of the proxies in the NBA_PROXY_URL secret (comma separated
//                                        http://user:pass@host:port, the same value the Streamlit app used): a TCP
//                                        tunnel (HTTP CONNECT) to stats.nba.com, then TLS inside it.
//   GET /nba/pbp/<path>?<params>         api.pbpstats.com (passing and assist data), direct.
//   GET /nba/cdn/<path>                  cdn.nba.com (live play-by-play), direct.
//
// Answers are kept in Cloudflare's cache: past seasons for a week, the current season for 20 minutes, so a chart
// everyone looks at costs the proxy one call, not one per visitor.
import { connect } from "cloudflare:sockets";

const STATS_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.5",
  "Referer": "https://www.nba.com/",
  "Origin": "https://www.nba.com",
  "Pragma": "no-cache",
  "Cache-Control": "no-cache",
  "Sec-Ch-Ua": '"Not:A-Brand";v="99", "Google Chrome";v="145", "Chromium";v="145"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Fetch-Dest": "empty",
};
const enc = new TextEncoder(), dec = new TextDecoder();
const CONNECT_MS = 8000, TOTAL_MS = 45000;

// ------------------------------------------------------------------ the season a request is about, for how long to keep it
function currentSeason(d = new Date()) {
  const y = d.getUTCFullYear(), start = d.getUTCMonth() >= 8 ? y : y - 1;       // a new season's data from September on
  return start + "-" + String(start + 1).slice(2);
}
function ttlFor(params) {
  const s = params.get("Season") || params.get("SeasonYear") || params.get("season") || "";
  if (/^\d{4}-\d{2}$/.test(s) && s < currentSeason()) return 7 * 86400;
  if (/commonallplayers|playerindex|commonplayerinfo|playercareerstats/i.test(params.get("__ep") || "")) return 6 * 3600;
  return 1200;
}

// ------------------------------------------------------------------ the proxies
function proxies(env) {
  return String(env.NBA_PROXY_URL || "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    try { const u = new URL(s); return { host: u.hostname, port: Number(u.port || 80), user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password) }; }
    catch { return null; }
  }).filter(Boolean);
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function timeout(ms, what) { return new Promise((_, rej) => setTimeout(() => rej(new Error(what + " timed out")), ms)); }
function concat(parts, total) {
  const out = new Uint8Array(total); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function indexOfCRLF2(buf, from = 0) {
  for (let i = Math.max(0, from); i + 3 < buf.length; i++) if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
  return -1;
}

// one GET to https://<host><path> through an HTTP proxy: CONNECT, TLS, HTTP/1.1, read to the end
export async function viaProxy(p, host, path, headers, trace) {
  trace = trace || {};
  const sock = connect({ hostname: p.host, port: p.port }, { secureTransport: "starttls", allowHalfOpen: false });
  try {
    let w = sock.writable.getWriter(), r = sock.readable.getReader();
    const auth = p.user ? "Proxy-Authorization: Basic " + btoa(p.user + ":" + p.pass) + "\r\n" : "";
    await w.write(enc.encode(`CONNECT ${host}:443 HTTP/1.1\r\nHost: ${host}:443\r\n${auth}\r\n`));
    // the proxy's answer: "HTTP/1.1 200 Connection established" and a blank line
    let got = new Uint8Array(0);
    const t0 = Date.now();
    while (indexOfCRLF2(got) < 0) {
      if (Date.now() - t0 > CONNECT_MS) throw new Error("proxy didn't answer");
      const { value, done } = await Promise.race([r.read(), timeout(CONNECT_MS, "proxy")]);
      if (done) throw new Error("proxy closed the connection");
      got = concat([got, value], got.length + value.length);
      if (got.length > 8192) throw new Error("proxy sent a strange answer");
    }
    const status = dec.decode(got.subarray(0, got.indexOf(13)));
    trace.connect = status.slice(0, 60);
    if (!/^HTTP\/1\.[01] 200/.test(status)) throw new Error("proxy refused: " + status);
    if (got.length > indexOfCRLF2(got) + 4) trace.extra = got.length - indexOfCRLF2(got) - 4;
    w.releaseLock(); r.releaseLock();
    const tls = sock.startTls({ expectedServerHostname: host });
    w = tls.writable.getWriter(); r = tls.readable.getReader();
    const lines = [`GET ${path} HTTP/1.1`, `Host: ${host}`, "Connection: close", "Accept-Encoding: gzip"];
    for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
    await w.write(enc.encode(lines.join("\r\n") + "\r\n\r\n"));
    trace.sent = true;
    // the whole answer (Connection: close: the server closes when it's done)
    const parts = []; let total = 0;
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      parts.push(value); total += value.length;
      if (total > 120 * 1024 * 1024) throw new Error("answer too big");
    }
    trace.received = total;
    if (total && indexOfCRLF2(concat(parts, total)) < 0) trace.head = dec.decode(concat(parts, total).subarray(0, 60));
    return parseHttp(concat(parts, total));
  } finally {
    try { sock.close(); } catch (e) { /* already closed */ }
  }
}
async function parseHttp(buf) {
  const end = indexOfCRLF2(buf);
  if (end < 0) throw new Error("no answer from stats.nba.com");
  const head = dec.decode(buf.subarray(0, end)).split("\r\n");
  const status = Number((head[0].match(/^HTTP\/1\.[01] (\d{3})/) || [])[1] || 0);
  const h = {};
  for (const line of head.slice(1)) { const i = line.indexOf(":"); if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  let body = buf.subarray(end + 4);
  if (/chunked/i.test(h["transfer-encoding"] || "")) body = dechunk(body);
  else if (h["content-length"]) body = body.subarray(0, Number(h["content-length"]));
  let stream = new Response(body).body;
  if (/gzip/i.test(h["content-encoding"] || "")) stream = stream.pipeThrough(new DecompressionStream("gzip"));
  else if (/deflate/i.test(h["content-encoding"] || "")) stream = stream.pipeThrough(new DecompressionStream("deflate"));
  return { status, type: h["content-type"] || "application/json", body: new Uint8Array(await new Response(stream).arrayBuffer()) };
}
function dechunk(b) {
  const parts = []; let i = 0, total = 0;
  while (i < b.length) {
    let j = i; while (j + 1 < b.length && !(b[j] === 13 && b[j + 1] === 10)) j++;
    const size = parseInt(dec.decode(b.subarray(i, j)).split(";")[0], 16);
    if (!size) break;
    parts.push(b.subarray(j + 2, j + 2 + size)); total += size;
    i = j + 2 + size + 2;
  }
  return concat(parts, total);
}

// stats.nba.com: each proxy in turn (in random order, so the load spreads), giving up after TOTAL_MS
async function statsFetch(env, path) {
  const list = shuffle(proxies(env));
  const started = Date.now();
  let last = new Error("no NBA proxy set (NBA_PROXY_URL)");
  // first straight from Cloudflare (stats.nba.com answers it: /nba/debug showed 200 in ~130 ms), then the proxies
  try {
    const r = await Promise.race([fetch("https://stats.nba.com" + path, { headers: STATS_HEADERS }), timeout(15000, "stats.nba.com")]);
    const res = { status: r.status, type: r.headers.get("content-type") || "application/json", body: new Uint8Array(await r.arrayBuffer()) };
    if (res.status === 200 || res.status === 400 || res.status === 404 || !list.length) return res;
    last = new Error("stats.nba.com answered " + res.status);
  } catch (e) { last = e; if (!list.length) throw e; }
  for (const p of list.slice(0, 4)) {
    if (Date.now() - started > TOTAL_MS - 5000) break;
    try {
      const res = await Promise.race([viaProxy(p, "stats.nba.com", path, STATS_HEADERS), timeout(Math.max(5000, TOTAL_MS - (Date.now() - started)), "stats.nba.com")]);
      if (res.status === 200) return res;
      last = new Error("stats.nba.com answered " + res.status);
      if (res.status === 400 || res.status === 404) return res;           // a bad request: no point trying again
    } catch (e) { last = e; }
  }
  throw last;
}

// /nba/debug: what happens on the way to stats.nba.com, step by step (no secrets shown) -- for fixing problems
async function debugNba(env) {
  const path = "/stats/commonteamyears?LeagueID=00";
  const out = { proxies: proxies(env).length, attempts: [] };
  for (const p of shuffle(proxies(env)).slice(0, 3)) {
    const a = { proxy: p.host.replace(/\.\d+$/, ".x") + ":" + p.port };
    const t0 = Date.now();
    try {
      const res = await Promise.race([viaProxy(p, "stats.nba.com", path, STATS_HEADERS, a), timeout(25000, "attempt")]);
      a.status = res.status; a.bytes = res.body.length; a.start = new TextDecoder().decode(res.body.subarray(0, 80));
    } catch (e) { a.error = String(e && e.message || e); }
    a.ms = Date.now() - t0;
    out.attempts.push(a);
  }
  try {
    const t0 = Date.now();
    const r = await Promise.race([fetch("https://stats.nba.com" + path, { headers: STATS_HEADERS }), timeout(10000, "direct")]);
    out.direct = { status: r.status, ms: Date.now() - t0 };
  } catch (e) { out.direct = { error: String(e && e.message || e) }; }
  return out;
}

export async function handleNba(req, env, url, ctx, cors) {
  if (url.pathname === "/nba/debug") {
    return new Response(JSON.stringify(await debugNba(env), null, 1), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors } });
  }
  const m = url.pathname.match(/^\/nba\/(stats|pbp|cdn)\/([A-Za-z0-9_\-\/.]+)$/);
  if (!m || req.method !== "GET") return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: { "Content-Type": "application/json", ...cors } });
  const [, kind, rest] = m;
  const cache = caches.default;
  const key = new Request("https://nba-cache.bradley-analytics.com/" + kind + "/" + rest + url.search, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) { const h = new Headers(hit.headers); Object.entries(cors).forEach(([k, v]) => h.set(k, v)); h.set("X-Cache", "HIT"); return new Response(hit.body, { status: hit.status, headers: h }); }
  const params = new URLSearchParams(url.search); params.set("__ep", rest);
  let res;
  try {
    if (kind === "stats") res = await statsFetch(env, "/stats/" + rest + url.search);
    else {
      const target = kind === "pbp" ? "https://api.pbpstats.com/" + rest + url.search : "https://cdn.nba.com/" + rest;
      const r = await fetch(target, { headers: { "User-Agent": STATS_HEADERS["User-Agent"], "Accept": "application/json" } });
      res = { status: r.status, type: r.headers.get("content-type") || "application/json", body: new Uint8Array(await r.arrayBuffer()) };
    }
  } catch (e) {
    return new Response(JSON.stringify({ error: "nba_unavailable", message: String(e && e.message || e) }), { status: 503, headers: { "Content-Type": "application/json", ...cors } });
  }
  const ttl = res.status === 200 ? ttlFor(params) : 60;
  const out = new Response(res.body, { status: res.status, headers: { "Content-Type": res.type, "Cache-Control": "public, max-age=" + ttl } });
  if (res.status === 200) ctx.waitUntil(cache.put(key, out.clone()));
  const h = new Headers(out.headers); Object.entries(cors).forEach(([k, v]) => h.set(k, v)); h.set("X-Cache", "MISS");
  return new Response(out.body, { status: out.status, headers: h });
}

// GET /img?u=<url>: a picture from 2kratings.com / cdn.nba.com / ESPN, fetched here (with the site's own Referer that
// 2kratings expects) and served from the site's address, so the dashboard's charts can draw and save it. Cached a day.
export async function handleImg(req, env, url, ctx) {
  const u = url.searchParams.get("u") || "";
  if (!/^https:\/\/(www\.2kratings\.com|cdn\.nba\.com|a\.espncdn\.com)\//.test(u)) return new Response("bad image address", { status: 400 });
  const cache = caches.default, key = new Request("https://img-cache.bradley-analytics.com/" + encodeURIComponent(u));
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(u, { headers: { "User-Agent": STATS_HEADERS["User-Agent"], "Referer": /2kratings/.test(u) ? "https://www.2kratings.com/" : "https://www.nba.com/", "Accept": "image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8" } });
  if (!r.ok) return new Response("not found", { status: 404, headers: { "Cache-Control": "public, max-age=600" } });
  const out = new Response(r.body, { status: 200, headers: { "Content-Type": r.headers.get("content-type") || "image/png", "Cache-Control": "public, max-age=86400", "Access-Control-Allow-Origin": "*" } });
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}
