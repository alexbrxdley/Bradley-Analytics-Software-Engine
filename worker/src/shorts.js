// The stories' highlights, live: every single play the NBA and its thirty teams post by themselves on YouTube (their
// Shorts: one highlight, upright, a few seconds long), found by this server within a few minutes and filed under its game.
// The same rules as scripts/fetch_shorts.py (which fills docs/data/shorts.json now and then, the copy this starts from).
//
//   findShorts(env, now, only)  the moment YouTube says a channel posted something (highlights.js), and by the clock too: the
//                          NBA's channel every 2 minutes, a team every 3 from its tip-off till five hours after, every 10
//                          for the next day and a half (teams post more the day after), everyone else once an hour. At most
//                          about 6,000 of YouTube's 10,000 free units a day.
//   GET /shorts            { at, items: [...] } newest first
//
// Kept in the ALERTS KV namespace ("shorts"), written only when something new is found. Needs the YOUTUBE_API_KEY secret
// (the repository's, handed over by publish-site.yml); without it the channels' public feeds are read instead.
export const CHANNELS = {"NBA": "UCWJ2lWNubArHWmf3FIHbfcQ", "BOS": "UCMfT9dr6xC_RIWoA9hI0meQ", "BKN": "UCTenKHt0h3VjdMvRWP6Lbvw", "NYK": "UC0hb8f0OXHEzDrJDUq-YVVw", "PHI": "UC5qJUyng_ezl0TVjVJFqtfQ", "TOR": "UCYBFE432C2AmNRDGEXE4uVg", "CHI": "UCvZi1jVVZ2yq0k5kkjzmuGw", "CLE": "UCOdS-I1sYkKWhtTjMUWP_TA", "DET": "UCtcSBo9EzOtXHxiPhU6RN8A", "IND": "UCUQDCnAwU-35cOo8WCzg6zA", "MIL": "UCRZDEVva3Z8h_Q0VetTgDUA", "ATL": "UCpfcwELvR1wtcRJ0UxNXHYw", "CHA": "UCPhFI5lIFnSggz7HgY9UuuQ", "MIA": "UC8bZbiKoPNRi3taABIaFeBw", "ORL": "UCxHFH-yfbhUrsWY4prPx3oQ", "WAS": "UChvzoBPvORuNGtHTMzjUsIQ", "DEN": "UCl8hzdP5wVlhuzNG3WCJa1w", "MIN": "UCXWDN5NKVFgnPt25CMh98Cg", "OKC": "UCpXdQhy6kb5CTD8hKlmOL3w", "POR": "UCXk66yyzXo7-2M1BMqLhltQ", "UTA": "UCv9iSdeI9IzWfV8yTDsMYWA", "GSW": "UCeYc_OjHs3QNxIjti2whKzg", "LAC": "UCoK6pw3iIVF9WAWnQd3hj-g", "LAL": "UC8CSt-oVqy8pUAoKSApTxQw", "PHX": "UCLxlWVVHz2a8SdCfxzVXzQw", "SAC": "UCSgFigczGdNMilV1K23JgUQ", "DAL": "UCZywaCS_y9YOSSAC9z3dIeg", "HOU": "UCVD7l69MVGFq_wzQvbk9HbQ", "MEM": "UCCK5EpWKYrAmILfaZThCV-Q", "NOP": "UCHvG7tf62PwI04ZRfoptRSw", "SAS": "UCEZHE-0CoHqeL1LGFa2EmQw"};
export const NICK = {"ATL": "Hawks", "BOS": "Celtics", "BKN": "Nets", "CHA": "Hornets", "CHI": "Bulls", "CLE": "Cavaliers|Cavs", "DAL": "Mavericks|Mavs", "DEN": "Nuggets", "DET": "Pistons", "GSW": "Warriors", "HOU": "Rockets", "IND": "Pacers", "LAC": "Clippers", "LAL": "Lakers", "MEM": "Grizzlies", "MIA": "Heat", "MIL": "Bucks", "MIN": "Timberwolves|Wolves", "NOP": "Pelicans", "NYK": "Knicks", "OKC": "Thunder", "ORL": "Magic", "PHI": "76ers|Sixers", "PHX": "Suns", "POR": "Blazers", "SAC": "Kings", "SAS": "Spurs", "TOR": "Raptors", "UTA": "Jazz", "WAS": "Wizards"};
const ESPN_TRI = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA", "WSH": "WAS", "PHO": "PHX", "BRK": "BKN", "CHO": "CHA"};
const NO = /\bvote|all-?star|christ|holiday|merry|x-?mas|vlog|santa|gift|pre-?game|post-?game|interview|\bmic\b|draft|behind the (bucks|scenes)|listen|podcast|jersey|giveaway|throwback|vintage|history|legac|legend|birthday|react|\bfans?\b|fan ?shot|arriv|walk ?in|warmin|practice|minute with|monthly|conversation|movie|pizza|family|quarter highlights|look back|iconic|best of|recap|\bwin!|final buzzer|nutcracker|secret|surpris|break(s)? down|on (how|what)|teach|worst|favorite|bobblehead|dance-?off|phone call|scouting|minicamp|headband|news|reunite|welcome (back|to)|meet |told|jokes?|making fun|fun of|celly|homage|debuted|plans|wishes|love (in|for)|swap|brothers|bench|locker|tunnel|mascot|\bcost\b|belief|weekend|goodwill|community|story|tribute|\bdub|w for you|in stores|tickets?|presented|contest|all-time list|leads? the|leading the|[\u{1F399}\u{1F3A7}\u{1F384}\u{1F385}\u{1F381}\u{1F383}\u{1F382}\u{1F4F9}\u275D\u201C]|\?$/iu;
const KINDS = [["ALLEY-OOP", /alley|\boop\b|\blob\b/iu], ["GAME-WINNER", /game-?win|for the win|walk.?off|dagger/iu], ["BUZZER BEATER", /buzzer|half-?court/iu], ["POSTER", /poster/iu], ["BLOCK", /block|swat|reject|denie|denial|\u{1F6AB}|protecting the (paint|rim)/iu], ["DUNK", /dunk|slam|\bjam\b|throws? (it|this|one) down|throwdown|takeoff|takes flight|rises up|\u{1F4A5}|\u{1F6EB}/iu], ["STEAL", /steal|swipe/iu], ["AND-ONE", /and-?1|and-?one/iu], ["THREE", /\bthree|\b3s?\b|triple(?! vote| double|-double)|\bdeep\b|logo|splash|\u{1F3AF}|4-point|range/iu], ["ASSIST", /dime|assist|no.look|behind-the-back|\bpass\b/iu], ["HANDLES", /crossover|handles?|shifty|\bspin/iu], ["BUCKET", /bucket|finish|layup|reverse|floater|fadeaway|put ?back|jumper|middy|step-?back|full extension|euro|fast break|hang time|pulls? up|drains|knocks down|crafty|circus|tough|tuff|clutch|off to the races|coast to coast|scores?|fire|cookin|insane|unreal|nasty|ice cold|wild|crazy|speeds? past|too quick|swish/iu]];
const KEEP = 12 * 864e5, MOST = 700, LONGEST = 45, SB = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=";

const clean = (t) => t.replace(/[#@]\S+/g, "").replace(/\s+/g, " ").replace(/^[ |\-/#]+|[ |\-/#]+$/g, "");
const kind = (title) => { const t = clean(title); if (!t || NO.test(title)) return null; const k = KINDS.find((x) => x[1].test(t)); return k ? k[0] : null; };
const day = (ms) => new Date(ms - 5 * 36e5).toISOString().slice(0, 10).replace(/-/g, "");

export async function games(now, f = fetch) {
  const out = [];
  for (let n = 0; n < 2; n++) {
    try {
      const r = await f(SB + day(now - n * 864e5)); if (!r.ok) continue;
      for (const ev of (await r.json()).events || []) {
        const t = {}; for (const c of ev.competitions[0].competitors) t[c.homeAway] = ESPN_TRI[c.team.abbreviation] || c.team.abbreviation;
        out.push({ g: String(ev.id), t: [t.away, t.home], tip: Date.parse(ev.date), day: day(now - n * 864e5) });
      }
    } catch (e) {}
  }
  return out;
}
// the game a highlight is from: that team's last one to have tipped off when it was posted
function gameOf(tm, title, at, gs) {
  const named = Object.keys(NICK).filter((k) => new RegExp("\\b(" + NICK[k] + ")\\b", "i").test(title)), teams = tm !== "NBA" ? [tm] : named; let best = null;
  for (const g of gs) { const h = (at - g.tip) / 36e5;
    if (h >= -0.1 && h <= 24 && teams.some((t) => g.t.includes(t)) && (tm !== "NBA" || named.length < 2 || named.slice(0, 2).every((t) => g.t.includes(t))) && (!best || g.tip > best.tip)) best = g; }
  return best;
}
async function posted(key, ch) {
  if (key) {
    const r = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=20&playlistId=UUSH" + ch.slice(2) + "&key=" + key); if (!r.ok) throw new Error("YouTube " + r.status);
    return ((await r.json()).items || []).map((i) => ({ id: (i.snippet.resourceId || {}).videoId, title: i.snippet.title || "", at: Date.parse(i.snippet.publishedAt) }));
  }
  const r = await fetch("https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH" + ch.slice(2)); if (!r.ok) throw new Error("feed " + r.status);
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return [...(await r.text()).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({ id: (/<yt:videoId>([^<]+)/.exec(m[1]) || [])[1], title: un((/<title>([^<]*)/.exec(m[1]) || [])[1] || ""), at: Date.parse((/<published>([^<]+)/.exec(m[1]) || [])[1]) }));
}
async function lengths(key, ids) {
  const out = {};
  for (let k = 0; k < ids.length; k += 50) {
    const r = await fetch("https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status&id=" + ids.slice(k, k + 50).join(",") + "&key=" + key); if (!r.ok) throw new Error("YouTube " + r.status);
    for (const v of (await r.json()).items || []) { const m = /^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec((v.contentDetails || {}).duration || ""); if (m && (v.status || {}).embeddable !== false) out[v.id] = (+m[1] || 0) * 60 + (+m[2] || 0); }
  }
  return out;
}
async function kept(env) {
  const a = await env.ALERTS.get("shorts", "json").catch(() => null); let b = null;
  try { const r = env.ASSETS && await env.ASSETS.fetch(new Request("https://site/data/shorts.json")); if (r && r.ok) b = await r.json(); } catch (e) {}
  const by = {}; for (const i of ((b && b.items) || []).concat((a && a.items) || [])) by[i.id] = i;      // (the server's own word last: it may know the game by now)
  return { at: (a && a.at) || (b && b.at) || "", items: Object.values(by).sort((x, y) => (x.at < y.at ? 1 : -1)) };
}
export async function findShorts(env, now = Date.now(), only = null) {
  if (!env.ALERTS) return 0;
  const min = new Date(now).getUTCMinutes(), key = String(env.YOUTUBE_API_KEY || "").trim(); if (!only && min % 2 && min % 3) return 0;
  const gs = await games(now), within = (h) => new Set(gs.filter((g) => now - g.tip > -18e5 && now - g.tip < h * 36e5).flatMap((g) => g.t)), hot = within(5), warm = within(36);
  const ask = only || Object.keys(CHANNELS).filter((t) => t === "NBA" ? min % 2 === 0 : hot.has(t) ? min % 3 === 0 : warm.has(t) ? min % 10 === 0 : min === 0); if (!ask.length) return 0;
  const d = await kept(env), had = new Set(d.items.map((i) => i.id)), raw = [];
  await Promise.all(ask.map(async (tm) => { try { for (const v of await posted(key, CHANNELS[tm])) { const k = v.id && !had.has(v.id) && now - v.at < KEEP && kind(v.title); if (k) { had.add(v.id); raw.push({ tm, k, ...v }); } } } catch (e) {} }));
  const secs = key && raw.length ? await lengths(key, raw.map((v) => v.id)) : null; let news = 0;
  for (const v of raw) {
    const s = secs ? secs[v.id] : 0; if (s == null || s > LONGEST) continue; const g = gameOf(v.tm, v.title, v.at, gs);
    const it = { id: v.id, k: v.k, x: clean(v.title).slice(0, 110), tm: v.tm, at: new Date(v.at).toISOString().slice(0, 16) + "Z", d: s }; if (g) { it.g = g.g; it.t = g.t; } d.items.push(it); news++;
  }
  if (!news) return 0;
  const old = new Date(now - KEEP).toISOString(); d.items = d.items.filter((i) => i.at >= old).sort((x, y) => (x.at < y.at ? 1 : -1)).slice(0, MOST); d.at = new Date(now).toISOString().slice(0, 16) + "Z";
  await env.ALERTS.put("shorts", JSON.stringify(d)); return news;
}
export async function handleShorts(env) { return [200, await kept(env), { "Cache-Control": "public, max-age=30" }]; }
