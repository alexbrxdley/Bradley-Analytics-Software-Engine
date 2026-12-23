// Betting Props: wagering your Bradley Analytics points on NBA games (the moneyline, the spread or the total).
//
//   POST /props/bet  { token, event, market, pick, stake, odds, line }
//        places a bet for the signed-in account (its Supabase sign-in token). The game, whether it's still open to bet
//        and its current odds are read here from ESPN, never taken from the page: if the odds moved since the page
//        showed them, nothing is placed and the new odds come back ({ moved: {...} }) for the person to accept.
//   every few minutes (cron): settles the open bets whose games have ended (won, lost or a push).
//
// The bets and the points live in Supabase (supabase/schema-13.sql); this server is the only one that can place or
// settle them (with the SUPABASE_SERVICE_KEY secret).

const SB_EVENT = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=";
const SB_DAY = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=";

function base(env) { return String(env.SUPABASE_URL || "").replace(/^(https:\/\/[^/]+).*$/, "$1"); }
function svc(env) { return { apikey: env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json" }; }

async function userOf(env, token) {
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_KEY) return null;
  const r = await fetch(base(env) + "/auth/v1/user", { headers: { apikey: env.SUPABASE_KEY, Authorization: "Bearer " + token } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u.id : null;
}

// "-110", "+340", -250, "EVEN" -> an American price (null if there isn't one)
function price(v) {
  if (v == null) return null;
  if (typeof v === "string" && /even/i.test(v)) return 100;
  const n = parseInt(String(v).replace(/[^0-9+-]/g, ""), 10);
  return Number.isFinite(n) && (n <= -100 || n >= 100) ? n : null;
}
function num(v) { const n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.+-]/g, "")); return Number.isFinite(n) ? n : null; }

// one game's lines from ESPN's odds (both the older and the newer shapes of the feed)
export function linesOf(comp) {
  const o = (comp && comp.odds && comp.odds[0]) || null;
  if (!o) return null;
  const ml = o.moneyline || {}, ps = o.pointSpread || {}, tt = o.total || {};
  const cur = (x) => (x && (x.current || x.close || x.open)) || {};
  let homeSpread = num(cur(ps.home).line);
  if (homeSpread == null && o.spread != null) homeSpread = num(o.spread);
  let total = num(String(cur(tt.over).line || "").replace(/^[ou]/i, ""));
  if (total == null && o.overUnder != null) total = num(o.overUnder);
  const L = {
    provider: (o.provider && o.provider.name) || "ESPN",
    ml: { home: price(cur(ml.home).odds) ?? price(o.homeTeamOdds && o.homeTeamOdds.moneyLine), away: price(cur(ml.away).odds) ?? price(o.awayTeamOdds && o.awayTeamOdds.moneyLine) },
    spread: homeSpread == null ? null : { home: homeSpread, away: -homeSpread,
      homeOdds: price(cur(ps.home).odds) ?? price(o.homeTeamOdds && o.homeTeamOdds.spreadOdds) ?? -110,
      awayOdds: price(cur(ps.away).odds) ?? price(o.awayTeamOdds && o.awayTeamOdds.spreadOdds) ?? -110 },
    total: total == null ? null : { line: total, overOdds: price(cur(tt.over).odds) ?? price(o.overOdds) ?? -110, underOdds: price(cur(tt.under).odds) ?? price(o.underOdds) ?? -110 },
  };
  return L;
}

// a game's state, teams and lines, read from ESPN now
async function gameNow(event) {
  const r = await fetch(SB_EVENT + encodeURIComponent(event), { headers: { "User-Agent": "bradley-analytics-props" } });
  if (!r.ok) return null;
  const d = await r.json();
  const comp = (d.header && d.header.competitions && d.header.competitions[0]) || null;
  if (!comp) return null;
  const st = (comp.status && comp.status.type) || {};
  const side = (k) => (comp.competitors || []).find((c) => c.homeAway === k) || {};
  const h = side("home"), a = side("away");
  // (the summary's own odds when it has them, else the pickcenter's)
  let lines = linesOf(comp);
  if (!lines && d.pickcenter && d.pickcenter[0]) lines = linesOf({ odds: d.pickcenter });
  return { state: st.state, completed: !!st.completed, date: comp.date, home: { tri: h.team && h.team.abbreviation, score: +h.score || 0 },
    away: { tri: a.team && a.team.abbreviation, score: +a.score || 0 }, lines };
}

function offer(lines, market, pick) {
  if (!lines) return null;
  if (market === "ml" && (pick === "home" || pick === "away")) return lines.ml[pick] ? { odds: lines.ml[pick], line: null } : null;
  if (market === "spread" && lines.spread && (pick === "home" || pick === "away")) return { odds: lines.spread[pick + "Odds"], line: lines.spread[pick] };
  if (market === "total" && lines.total && (pick === "over" || pick === "under")) return { odds: lines.total[pick + "Odds"], line: lines.total.line };
  return null;
}

export async function handleProps(req, env, url) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SUPABASE_URL) return [503, { error: "Betting Props isn't switched on yet (the server's Supabase service key)." }];
  if (url.pathname === "/props/bet" && req.method === "POST") {
    let b;
    try { b = await req.json(); } catch { return [400, { error: "bad request" }]; }
    const user = await userOf(env, String(b.token || ""));
    if (!user) return [401, { error: "Sign in to place a bet." }];
    const event = String(b.event || "").replace(/[^0-9]/g, "").slice(0, 20), market = String(b.market || ""), pick = String(b.pick || "");
    const stake = Math.floor(+b.stake || 0);
    if (!event || !/^(ml|spread|total)$/.test(market) || !/^(home|away|over|under)$/.test(pick) || !(stake >= 10)) return [400, { error: "bad bet" }];
    const g = await gameNow(event).catch(() => null);
    if (!g) return [404, { error: "Couldn't find that game." }];
    if (g.completed || g.state === "post") return [409, { error: "That game is over." }];
    const now = offer(g.lines, market, pick);
    if (!now || now.odds == null) return [409, { error: "No odds on that right now." }];
    // the price the page showed must still be the price (and the line): otherwise, the new one comes back to accept
    if (+b.odds !== now.odds || (now.line != null && +b.line !== now.line)) return [409, { moved: { odds: now.odds, line: now.line }, error: "The odds moved." }];
    const day = new Date(Date.parse(g.date) - 6 * 3600e3).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const r = await fetch(base(env) + "/rest/v1/rpc/place_bet_service", { method: "POST", headers: svc(env), body: JSON.stringify({
      p_user: user, p_event: event, p_day: day, p_home: g.home.tri, p_away: g.away.tri, p_market: market, p_pick: pick,
      p_line: now.line, p_odds: now.odds, p_stake: stake, p_live: g.state === "in" }) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) return [400, { error: (out && (out.message || out.error)) || "Couldn't place that bet." }];
    return [200, out];
  }
  return [404, { error: "not found" }];
}

// a bet's result from the final score
export function grade(bet, home, away) {
  const line = bet.line == null ? null : +bet.line;
  if (bet.market === "ml") {
    if (home === away) return ["push", "Tied"];
    const won = (bet.pick === "home") === (home > away);
    return [won ? "won" : "lost", `${bet.away} ${away}, ${bet.home} ${home}`];
  }
  if (bet.market === "spread") {
    const m = (bet.pick === "home" ? home - away : away - home) + line;
    return [m > 0 ? "won" : m < 0 ? "lost" : "push", `${bet.away} ${away}, ${bet.home} ${home}`];
  }
  const t = home + away;
  const d = bet.pick === "over" ? t - line : line - t;
  return [d > 0 ? "won" : d < 0 ? "lost" : "push", `Total ${t}`];
}

// every few minutes: the open bets whose games have ended
export async function settleProps(env) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SUPABASE_URL) return;
  const r = await fetch(base(env) + "/rest/v1/bets?status=eq.open&select=id,event_id,game_day,home,away,market,pick,line,odds,stake,created_at&limit=500", { headers: svc(env) });
  if (!r.ok) return;
  const open = await r.json();
  if (!open.length) return;
  const byEvent = {};
  for (const b of open) (byEvent[b.event_id] = byEvent[b.event_id] || []).push(b);
  for (const ev of Object.keys(byEvent).slice(0, 40)) {
    const g = await gameNow(ev).catch(() => null);
    if (!g) continue;
    const old = Date.now() - Date.parse(byEvent[ev][0].created_at) > 4 * 864e5;
    if (!(g.completed || g.state === "post") && !old) continue;
    for (const b of byEvent[ev]) {
      // (a game that never finished -- postponed -- four days on: the stake goes back)
      const [status, result] = g.completed || g.state === "post" ? grade(b, g.home.score, g.away.score) : ["void", "Postponed"];
      await fetch(base(env) + "/rest/v1/rpc/settle_bet_service", { method: "POST", headers: svc(env),
        body: JSON.stringify({ p_id: b.id, p_status: status, p_result: result }) }).catch(() => {});
    }
  }
}
