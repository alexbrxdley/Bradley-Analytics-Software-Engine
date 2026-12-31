// Highlights the moment they're up.
//
//   GET|POST /yt-hook   YouTube tells this server itself, seconds after the NBA or a team uploads a video (YouTube's own
//                       push service, WebSub). The server then reads that channel at once: single plays go to the stories
//                       and the reel generator (shorts.js), a full game's highlights to the game's windows (below).
//   GET /highlights     { at, games: { <game id>: { id, title, day, teams, published, blocked, allowed } } }: the full-game
//                       videos of the last few days, found here. The site lays them over data/highlights.json.
//
// The clock still looks by itself every minute or so (index.js, scheduled), so nothing is missed if a message is late.
import { CHANNELS, NICK, games, findShorts } from "./shorts.js";

const HUB = "https://pubsubhubbub.appspot.com/subscribe", TOPIC = "https://www.youtube.com/xml/feeds/videos.xml?channel_id=";
const te = new TextEncoder(), hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const secret = async (env) => hex(await crypto.subtle.digest("SHA-256", te.encode("yt-hook:" + (env.VAPID_PRIVATE_JWK || "")))).slice(0, 40);

// one channel's turn each minute, all of them every two hours (a sign-up lasts five days)
export async function signUp(env, now, f = fetch) {
  const all = Object.keys(CHANNELS), i = Math.floor(now / 60e3) % 120; if (i >= all.length || !env.VAPID_PRIVATE_JWK) return null;
  const site = (env.SITE_URL || "https://www.bradley-analytics.com").replace(/\/+$/, "");
  await f(HUB, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ "hub.callback": site + "/yt-hook", "hub.topic": TOPIC + CHANNELS[all[i]],
    "hub.verify": "async", "hub.mode": "subscribe", "hub.secret": await secret(env), "hub.lease_seconds": "432000" }).toString() });
  return all[i];
}
export async function handleHook(req, env, url, ctx) {
  if (req.method === "GET") {
    const t = url.searchParams.get("hub.topic") || "", ours = Object.values(CHANNELS).some((c) => t === TOPIC + c);
    return ours ? new Response(url.searchParams.get("hub.challenge") || "", { status: 200, headers: { "Content-Type": "text/plain" } }) : new Response("", { status: 404 });
  }
  const text = (await req.text()).slice(0, 60000), sig = /^sha1=([0-9a-f]{40})$/i.exec(req.headers.get("X-Hub-Signature") || "");
  const key = await crypto.subtle.importKey("raw", te.encode(await secret(env)), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  if (!sig || hex(await crypto.subtle.sign("HMAC", key, te.encode(text))) !== sig[1].toLowerCase()) return new Response("", { status: 202 });     // (not from YouTube: nothing happens)
  const ch = (/<yt:channelId>([^<]+)/.exec(text) || [])[1], tm = Object.keys(CHANNELS).find((k) => CHANNELS[k] === ch), at = Date.parse((/<published>([^<]+)/.exec(text) || [])[1] || "");
  // (it also tells of old videos whose words were changed: only new ones matter)
  if (tm && Date.now() - at < 6 * 36e5) ctx.waitUntil(Promise.all([findShorts(env, Date.now(), [tm]).catch(() => 0), tm === "NBA" ? findFull(env, Date.now(), true).catch(() => 0) : 0]));
  return new Response(null, { status: 204 });
}

const kept = async (env) => (await env.ALERTS.get("hl-live", "json").catch(() => null)) || { at: "", games: {} };
const named = (title, tri) => new RegExp("\\b(" + NICK[tri] + ")\\b", "i").test(title);
// a finished game without its video yet: look at the NBA's newest uploads (one of YouTube's free units a look)
export async function findFull(env, now = Date.now(), force = false, f = fetch) {
  const key = String(env.YOUTUBE_API_KEY || "").trim(); if (!key || !env.ALERTS) return 0;
  const gs = await games(now, f), d = await kept(env), need = gs.filter((g) => !d.games[g.g] && now - g.tip > 95 * 60e3 && now - g.tip < 20 * 36e5);
  // (every minute for the first five hours after tip-off, when they go up; every ten after that)
  if (!need.length || (!force && !need.some((g) => now - g.tip < 5 * 36e5) && new Date(now).getUTCMinutes() % 10)) return 0;
  const r = await f("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=UU" + CHANNELS.NBA.slice(2) + "&key=" + key); if (!r.ok) return 0;
  const vids = ((await r.json()).items || []).map((i) => ({ id: (i.snippet.resourceId || {}).videoId, title: i.snippet.title || "", at: Date.parse(i.snippet.publishedAt) })).filter((v) => /full game highlights/i.test(v.title));
  const got = []; for (const g of need) { const v = vids.find((x) => x.at > g.tip && g.t.every((t) => NICK[t] && named(x.title, t))); if (v) got.push([g, v]); } if (!got.length) return 0;
  const det = {}, q = await f("https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status&id=" + got.map((x) => x[1].id).join(",") + "&key=" + key);
  if (q.ok) for (const v of (await q.json()).items || []) det[v.id] = { ok: (v.status || {}).embeddable !== false, r: (v.contentDetails || {}).regionRestriction || {} };
  let n = 0;
  for (const [g, v] of got) {
    const x = det[v.id]; if (x && !x.ok) continue;
    const o = { id: v.id, title: v.title, day: g.day, teams: g.t, published: new Date(v.at).toISOString(), blocked: (x && x.r.blocked) || [], alts: [] }; if (x && x.r.allowed) o.allowed = x.r.allowed; d.games[g.g] = o; n++;
  }
  if (!n) return 0;
  for (const k in d.games) if (now - Date.parse(d.games[k].published) > 4 * 864e5) delete d.games[k];
  d.at = new Date(now).toISOString(); await env.ALERTS.put("hl-live", JSON.stringify(d)); return n;
}
export async function handleHighlights(env) { return [200, await kept(env), { "Cache-Control": "public, max-age=20" }]; }
export const liveHighlights = kept;
