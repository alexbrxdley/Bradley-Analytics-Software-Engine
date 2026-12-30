// The App Store and Google Play app's notifications, and the numbers behind its Home Screen widgets.
//
//   POST /native/register    { platform: "ios" | "android", token, prefs }   the app turns notifications on (or changes them)
//   POST /native/unregister  { token }
//   GET  /widget?team=NY     your team: the live or next game, the chance of winning through the game, the lead, the shots,
//                            the race for the playoffs, and the newest highlight
//
// iPhone goes through Apple (APNs), Android through Google (FCM). Repository secrets (publish-site.yml hands them over):
//   APNS_KEY_P8, APNS_KEY_ID, APPLE_TEAM_ID        iPhone        FCM_SERVICE_ACCOUNT        Android
// Without them everything else works, and that phone simply gets no notifications while the app is closed.
import { b64uEncode, b64uDecode } from "./webpush.js";

const te = new TextEncoder(), BUNDLE = "com.bradleyanalytics.app";
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/";
export const NATIVE_KINDS = ["live", "swing"];
const pem = (p) => b64uDecode(String(p).replace(/-----[^-]+-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
const part = (o) => b64uEncode(te.encode(JSON.stringify(o)));
let apns = { at: 0, jwt: "" }, fcm = { until: 0, token: "" };

async function apnsJwt(env) {
  if (apns.jwt && Date.now() - apns.at < 40 * 60e3) return apns.jwt;
  const key = await crypto.subtle.importKey("pkcs8", pem(env.APNS_KEY_P8), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const body = part({ alg: "ES256", kid: String(env.APNS_KEY_ID).trim() }) + "." + part({ iss: String(env.APPLE_TEAM_ID).trim(), iat: Math.floor(Date.now() / 1000) });
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(body));
  return (apns = { at: Date.now(), jwt: body + "." + b64uEncode(sig) }).jwt;
}
async function fcmToken(env, sa, f) {
  if (fcm.token && Date.now() < fcm.until) return fcm.token;
  const now = Math.floor(Date.now() / 1000);
  const key = await crypto.subtle.importKey("pkcs8", pem(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const body = part({ alg: "RS256", typ: "JWT" }) + "." + part({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const jwt = body + "." + b64uEncode(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, te.encode(body)));
  const r = await f("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + jwt });
  const j = await r.json(); if (!j.access_token) throw new Error("fcm sign-in");
  fcm = { token: j.access_token, until: Date.now() + 50 * 60e3 }; return fcm.token;
}

// one alert to one phone: 200 sent, 410 the app is gone from that phone, 0 not switched on
export async function sendNative(n, m, env, f = fetch) {
  const live = m.kind === "live", url = m.url || "index.html#live-strip";
  if (n.p === "ios") {
    if (!env.APNS_KEY_P8 || !env.APNS_KEY_ID || !env.APPLE_TEAM_ID) return 0;
    const alert = { title: m.title, body: m.body || "" }; if (m.sub) alert.subtitle = m.sub;
    const aps = { alert, "thread-id": String(m.tag || m.kind).split("-")[0], "interruption-level": live ? "passive" : "active", "relevance-score": live ? 1 : 0.7 };
    if (!live) aps.sound = "default";
    const r = await f("https://api.push.apple.com/3/device/" + n.token, { method: "POST", body: JSON.stringify({ aps, url, kind: m.kind }),
      headers: { authorization: "bearer " + await apnsJwt(env), "apns-topic": BUNDLE, "apns-push-type": "alert", "apns-priority": live ? "5" : "10",
        "apns-expiration": String(Math.floor(Date.now() / 1000) + (live ? 300 : 7200)), "apns-collapse-id": String(m.tag || m.kind).slice(0, 60) } });
    if (r.status === 400 && /BadDeviceToken|DeviceTokenNotForTopic/.test(await r.text().catch(() => ""))) return 410;
    return r.status;
  }
  if (!env.FCM_SERVICE_ACCOUNT) return 0;
  const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT);
  const r = await f("https://fcm.googleapis.com/v1/projects/" + sa.project_id + "/messages:send", { method: "POST",
    headers: { Authorization: "Bearer " + await fcmToken(env, sa, f), "Content-Type": "application/json" },
    body: JSON.stringify({ message: { token: n.token, notification: { title: m.title, body: (m.sub ? m.sub + "\n" : "") + (m.body || "") }, data: { url, kind: String(m.kind) },
      android: { priority: "HIGH", ttl: live ? "300s" : "7200s", collapse_key: String(m.tag || m.kind).slice(0, 60), notification: { tag: String(m.tag || m.kind), channel_id: live ? "live" : "alerts" } } } }) });
  return r.status === 404 ? 410 : r.status;
}

// the alerts only the app gets: your team's live score in one notification that keeps itself up to date, and the moment a
// game's chances turn round
export function nativeEvents(sb, seen) {
  const out = [];
  for (const ev of sb.events || []) {
    const comp = (ev.competitions || [])[0], g = seen[ev.id]; if (!comp || !g) continue;
    const st = comp.status || ev.status || {}, state = (st.type || {}).state, cs = comp.competitors || [];
    const h = cs.find((c) => c.homeAway === "home"), a = cs.find((c) => c.homeAway === "away"); if (!h || !a || state === "pre") continue;
    const T = (c) => c.team.abbreviation, nick = (c) => c.team.shortDisplayName || c.team.name || T(c), P = +st.period || 0;
    const when = state === "post" ? "Final" + (P > 4 ? "/OT" : "") : /HALFTIME/.test((st.type || {}).name || "") ? "Halftime" : (P > 4 ? (P > 5 ? P - 4 : "") + "OT" : "Q" + P) + " " + (st.displayClock || "");
    const last = (comp.situation || {}).lastPlay || {}, p = (last.probability || {}).homeWinPercentage, url = "index.html?game=" + ev.id + "#live-strip";
    const top = (c) => { const L = (c.leaders || []).find((x) => x.name === "points"), l = L && L.leaders && L.leaders[0]; return l && l.athlete ? (l.athlete.shortName || l.athlete.displayName) + " " + Math.round(+l.value || parseFloat(l.displayValue) || 0) : ""; };
    const key = a.score + "-" + h.score + "-" + (state === "post" ? "F" : P);
    if (g.lv !== key && !(state === "post" && !g.lv)) {
      g.lv = key;
      const lines = [[top(a), top(h)].filter(Boolean).join(" \u00b7 ")];
      if (p != null && state === "in") lines.push("Chance to win: " + (p >= 0.5 ? nick(h) + " " + Math.round(p * 100) : nick(a) + " " + Math.round((1 - p) * 100)) + "%");
      if (last.text && state === "in") lines.push(String(last.text).slice(0, 110));
      out.push({ kind: "live", teams: [T(a), T(h)], title: T(a) + " " + a.score + "  \u2013  " + h.score + " " + T(h), sub: when, body: lines.filter(Boolean).join("\n"), tag: ev.id + "-live", url });
    }
    if (p != null && state === "in") {                      // (the last five looks, about a minute apart)
      const w = (g.wh = (g.wh || []).concat(Math.round(p * 100)).slice(-6)), d = w[w.length - 1] - w[0];
      if (P >= 2 && w.length > 2 && Math.abs(d) >= 25 && !(g.sw && Date.now() - g.sw < 15 * 60e3)) {
        g.sw = Date.now(); const c = d > 0 ? h : a, now = d > 0 ? w[w.length - 1] : 100 - w[w.length - 1], was = d > 0 ? w[0] : 100 - w[0];
        out.push({ kind: "swing", teams: [T(a), T(h)], title: "The game just turned: " + nick(c), body: "Their chance to win went from " + was + "% to " + now + "% in minutes. " + T(a) + " " + a.score + ", " + T(h) + " " + h.score + " \u00b7 " + when, tag: ev.id + "-swing", url });
      }
    }
  }
  return out;
}

export async function register(body, env, clean, idOf) {
  const p = body.platform, token = String(body.token || "");
  if (!(p === "ios" && /^[0-9a-fA-F]{40,200}$/.test(token)) && !(p === "android" && /^[\w:.-]{60,400}$/.test(token))) return [400, { error: "bad token" }];
  const prefs = clean(body.prefs); for (const k of NATIVE_KINDS) prefs.types[k] = !(body.prefs && body.prefs.types && body.prefs.types[k] === false);
  await env.ALERTS.put("sub:n" + await idOf(token), JSON.stringify({ native: { p, token }, prefs, t: Date.now() }));
  return [200, { ok: true, on: p === "ios" ? !!env.APNS_KEY_P8 : !!env.FCM_SERVICE_ACCOUNT }];
}
export async function unregister(body, env, idOf) { await env.ALERTS.delete("sub:n" + await idOf(String(body.token || ""))); return [200, { ok: true }]; }

// ---------------------------------------------------------------- the widgets
const A3 = { GS: "GSW", NY: "NYK", SA: "SAS", NO: "NOP", UTAH: "UTA", WSH: "WAS" };
const COLOR = { ATL: "C8102E", BOS: "007A33", BKN: "777777", CHA: "00788C", CHI: "CE1141", CLE: "860038", DAL: "00538C", DEN: "0E4D92", DET: "C8102E", GS: "1D428A", HOU: "CE1141", IND: "FDBB30", LAC: "1D428A", LAL: "7A3FA8", MEM: "5D76A9", MIA: "98002E", MIL: "00471B", MIN: "236192", NO: "85714D", NY: "F58426", OKC: "007AC1", ORL: "0077C0", PHI: "006BB6", PHX: "E56020", POR: "E03A3E", SAC: "5A2D81", SA: "8A9399", TOR: "CE1141", UTAH: "4B2E83", WSH: "E31837" };
export async function widget(url, env, f = fetch, now = Date.now()) {
  const t = String(url.searchParams.get("team") || "").toUpperCase(); if (!COLOR[t]) return [400, { error: "team" }];
  const get = async (u, ttl) => { const r = await f(u, { cf: { cacheTtl: ttl, cacheEverything: true } }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const day = new Date(now - 11 * 36e5).toISOString().slice(0, 10).replace(/-/g, "");
  const side = (c) => ({ t: A3[c.team.abbreviation] || c.team.abbreviation, c: COLOR[c.team.abbreviation] || "444444", s: +(c.score && typeof c.score === "object" ? c.score.value : c.score) || 0, r: ((c.records || c.record || []).find((x) => x.type === "total" || x.name === "overall") || {}).summary || "" });
  const of = (ev) => {
    const comp = ev.competitions[0], st = comp.status || ev.status || {}, ty = st.type || {}, cs = comp.competitors, P = +st.period || 0;
    return { id: String(ev.id), state: ty.state || "pre", start: ev.date, status: ty.state === "in" ? (/HALFTIME/.test(ty.name || "") ? "Halftime" : (P > 4 ? "OT" : "Q" + P) + " " + (st.displayClock || "")) : ty.state === "post" ? "Final" : "",
      away: side(cs.find((c) => c.homeAway === "away")), home: side(cs.find((c) => c.homeAway === "home")), url: "index.html?game=" + ev.id };
  };
  const mine = (ev) => ev.competitions && ev.competitions[0].competitors.some((c) => c.team.abbreviation === t);
  const out = { team: t, tri: A3[t] || t, color: COLOR[t], game: null, next: null, wp: [], margin: [], shots: [], race: [], highlight: null, at: new Date(now).toISOString() };
  const jobs = [
    get(ESPN + "scoreboard?dates=" + day, 25).then((d) => { const ev = (d.events || []).find(mine); if (ev) out.game = of(ev); }),
    get(ESPN + "teams/" + t.toLowerCase() + "/schedule", 1800).then((d) => { const ev = (d.events || []).filter((e) => Date.parse(e.date) > now - 6e5).sort((x, y) => Date.parse(x.date) - Date.parse(y.date))[0]; if (ev) out.next = of(ev); }),
    get("https://site.api.espn.com/apis/v2/sports/basketball/nba/standings", 1800).then((d) => {
      for (const c of d.children || []) {
        const rows = ((c.standings || {}).entries || []).map((e) => { const v = {}; for (const s of e.stats || []) v[s.name] = s.value; return { t: A3[e.team.abbreviation] || e.team.abbreviation, w: +v.wins || 0, l: +v.losses || 0, seed: +v.playoffSeed || 99, me: e.team.abbreviation === t }; }).sort((x, y) => x.seed - y.seed);
        const i = rows.findIndex((r) => r.me); if (i >= 0) out.race = rows.slice(Math.max(0, Math.min(i - 2, rows.length - 5)), Math.max(0, Math.min(i - 2, rows.length - 5)) + 5);
      }
    }),
    env.ALERTS ? env.ALERTS.get("shorts", "json").then((d) => { const x = ((d && d.items) || []).find((q) => (q.t || []).includes(A3[t] || t) || q.tm === (A3[t] || t)); if (x) out.highlight = { title: x.x, kind: x.k, at: x.at, url: x.g ? "index.html?game=" + x.g + "&hl=1" : "" }; }) : 0
  ];
  await Promise.all(jobs.map((j) => Promise.resolve(j).catch(() => {})));
  if (out.game && out.game.state !== "pre") try {
    const s = await get(ESPN + "summary?event=" + out.game.id, 25), home = out.game.home.t === out.tri, thin = (l, n) => l.length <= n ? l : l.filter((_, i) => i % Math.ceil(l.length / n) === 0 || i === l.length - 1);
    out.wp = thin((s.winprobability || []).map((x) => Math.round((home ? x.homeWinPercentage : 1 - x.homeWinPercentage) * 100)), 60);
    const plays = s.plays || [], id = (((s.header || {}).competitions || [])[0] || { competitors: [] }).competitors.find((c) => c.team && c.team.abbreviation === t);
    out.margin = thin(plays.filter((p) => p.scoringPlay).map((p) => (home ? 1 : -1) * ((+p.homeScore || 0) - (+p.awayScore || 0))), 60);
    out.shots = plays.filter((p) => p.shootingPlay && p.coordinate && p.coordinate.x >= 0 && p.coordinate.x <= 50 && p.coordinate.y > -6 && p.coordinate.y <= 47 && id && p.team && String(p.team.id) === String(id.id || id.team.id)).slice(-70).map((p) => [p.coordinate.x, p.coordinate.y, p.scoringPlay ? 1 : 0]);
  } catch (e) {}
  return [200, out, { "Cache-Control": "public, max-age=" + (out.game && out.game.state === "in" ? 20 : 300) }];
}
