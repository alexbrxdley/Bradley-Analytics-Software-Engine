// Scores (and drawn plays, moves and teams) for the website's games: Today's Play, GM Daily Challenge, Fantasy Draft and
// Guess the Analytics.
//
//   POST /games/score   { game, day, name, score, extra, detail }   save a result (one per name per game per day: the best;
//                                                                   for 82-0 every posted team is kept, each its own row)
//   GET  /games/board?game=&day=[&period=day|week|month|all]        a leaderboard (no details): that day's (top 100), or
//                                                                   the week's, the last 30 days' or all time's (top 300)
//   GET  /games/entry?game=&day=&id=                                one result with its details (a drawn play, a move...)
//
// Stored in the ALERTS KV namespace, kept forever: "gs:<game>:<day>:<id>" per result, "gb:<game>:<day>" the day's board
// (kept sorted, so a leaderboard view is one read), and "gb:<game>:w:<YYYY-Www>", "gb:<game>:m:<YYYY-MM>" and
// "gb:<game>:all" the weekly, monthly and all-time boards, updated with every result. For the daily games (Today's
// Play, GM Daily Challenge, Guess the Analytics) a longer board adds up each player's best score of every day in it
// (so playing every day counts); for 82-0 Fantasy Draft it keeps each player's best record. Like the dashboard's Community Uploads, every result can also be saved to
// the GitHub repo (branch GITHUB_BRANCH, default "community-data") when GITHUB_TOKEN and GITHUB_REPO are set as
// secrets: games/<game>/<day>/<id>.json.
const GAMES = { "todays-play": 100, "gm-challenge": 100, "fantasy-draft": 82, "guess-the-analytics": 100, "guess-the-player": 80, "nba-krillion": 500 };
const SUMS = { "todays-play": true, "gm-challenge": true, "guess-the-analytics": true, "nba-krillion": true };   // the rest keep the best
// 82-0: every team you post stays on the boards (as many as you like), each its own row
const MULTI = { "fantasy-draft": true };
// Today's Play also has a board for each matchup: "todays-play~<ESPN game id>" (that day only)
function maxOf(g) { return GAMES[g] || (/^todays-play~\d{1,12}$/.test(g) ? 100 : 0); }

// the ISO week ("2026-W44") and month ("2026-10") of a day
function weekOf(day) {
  const d = new Date(day + "T12:00:00Z"), wd = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - wd + 3);
  const y = d.getUTCFullYear(), first = new Date(Date.UTC(y, 0, 4));
  const w = 1 + Math.round(((d - first) / 864e5 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return y + "-W" + String(w).padStart(2, "0");
}
function periodKey(game, day, period) {
  if (period === "week") return "gb:" + game + ":w:" + weekOf(day);
  if (period === "month") return "gb:" + game + ":m:" + day.slice(0, 7);
  if (period === "all") return "gb:" + game + ":all";
  return "gb:" + game + ":" + day;
}
// a result into a longer board: the day's score replaces that day's earlier one, the total (or the best) is the score
function addTo(board, game, day, r) {
  const old = board.find((x) => x.id === r.id) || { id: r.id, name: r.name, days: {}, score: 0, at: r.at };
  const days = Object.assign({}, old.days || {});
  if (days[day] != null && days[day] >= r.score) return null;
  days[day] = r.score;
  const vals = Object.values(days);
  const score = SUMS[game] ? Math.round(vals.reduce((a, b) => a + b, 0) * 10) / 10 : Math.max.apply(null, vals);
  const extra = Object.assign({}, SUMS[game] ? {} : r.extra, { days: vals.length });
  const row = { id: r.id, name: r.name, score, extra, days, at: r.at };
  return board.filter((x) => x.id !== r.id).concat([row]).sort((a, c) => c.score - a.score || a.at - c.at).slice(0, 300);
}

// "This month" is the last 30 days (that day and the 29 before it), not the calendar month: made from the 30 daily
// boards, each player's days added up (or, for 82-0, his best), with the day of his best score ("bd")
async function last30(env, game, day) {
  const end = new Date(day + "T12:00:00Z"), days = [];
  for (let i = 0; i < 30; i++) days.push(new Date(end - i * 864e5).toISOString().slice(0, 10));
  const boards = await Promise.all(days.map((d) => env.ALERTS.get("gb:" + game + ":" + d, "json").then((b) => [d, b || []])));
  if (MULTI[game]) {
    const all = [];
    boards.forEach(([d, b]) => b.forEach((r) => all.push(Object.assign({}, r, { bd: d, eid: r.id, extra: Object.assign({}, r.extra, { days: 1 }) }))));
    return all.sort((a, c) => c.score - a.score || a.at - c.at).slice(0, 300);
  }
  const rows = {};
  boards.forEach(([d, b]) => b.forEach((r) => {
    const k = String(r.name || "").toLowerCase();
    const row = rows[k] || (rows[k] = { id: "", name: r.name, score: 0, extra: { days: 0 }, at: r.at, top: -1, bd: d });
    row.extra.days++;
    row.score = SUMS[game] ? Math.round((row.score + r.score) * 10) / 10 : Math.max(row.score, r.score);
    if (r.score > row.top) { row.top = r.score; row.bd = d; if (!SUMS[game]) row.extra = Object.assign({}, r.extra, { days: row.extra.days }); }
    if (r.at < row.at) row.at = r.at;
  }));
  const list = Object.values(rows);
  for (const r of list) { r.id = await idOf(game + "*" + r.name.toLowerCase()); delete r.top; }
  return list.sort((a, c) => c.score - a.score || a.at - c.at).slice(0, 300);
}

// the username of the signed-in account a Supabase sign-in token belongs to (null if none, or accounts aren't set up)
async function whoIs(env, token) {
  if (!token || !env.SUPABASE_URL || !env.SUPABASE_KEY) return null;
  try {
    const base = String(env.SUPABASE_URL).replace(/^(https:\/\/[^/]+).*$/, "$1");
    const h = { apikey: env.SUPABASE_KEY, Authorization: "Bearer " + token };
    const u = await fetch(base + "/auth/v1/user", { headers: h });
    if (!u.ok) return null;
    const id = (await u.json()).id;
    const p = await fetch(base + "/rest/v1/profiles?select=username&id=eq." + encodeURIComponent(id), { headers: h });
    const rows = p.ok ? await p.json() : [];
    return rows[0] && rows[0].username || null;
  } catch { return null; }
}

function clean(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, n); }
async function idOf(s) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(h.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleGames(req, env, url, ctx) {
  const game = clean(url.searchParams.get("game"), 40), day = clean(url.searchParams.get("day"), 10);
  if (req.method === "GET" && url.pathname === "/games/board") {
    const period = clean(url.searchParams.get("period"), 6) || (day === "all" ? "all" : "day");
    if (!maxOf(game) || !/^(\d{4}-\d{2}-\d{2}|all)$/.test(day) || !/^(day|week|month|all)$/.test(period) || (day === "all" && period !== "all")) return [400, { error: "bad game, day or period" }];
    // a longer board's row also says the day of that player's best score ("bd"), so the site can open that day's details
    const best = (days) => { let bd = null, top = -1; Object.keys(days || {}).forEach((k) => { if (days[k] > top) { top = days[k]; bd = k; } }); return bd; };
    if (period === "month" && day !== "all") return [200, { game, day, period, board: await last30(env, game, day) }];
    const board = ((await env.ALERTS.get(periodKey(game, day, period), "json")) || []).map((r) => ({ id: r.id, name: r.name, score: r.score, extra: r.extra, at: r.at, bd: r.bd || (r.days ? best(r.days) : undefined), eid: r.eid }));
    return [200, { game, day, period, board }];
  }
  if (req.method === "GET" && url.pathname === "/games/entry") {
    const id = clean(url.searchParams.get("id"), 20);
    const e = await env.ALERTS.get("gs:" + game + ":" + day + ":" + id, "json");
    return e ? [200, e] : [404, { error: "not found" }];
  }
  if (req.method === "POST" && url.pathname === "/games/score") {
    let b;
    try { b = await req.json(); } catch { return [400, { error: "bad json" }]; }
    const g = clean(b.game, 40), d = clean(b.day, 10);
    let name = clean(b.name, 24).replace(/^@+/, "") || "Anonymous";
    // an @username is only shown for its own signed-in account (checked with Supabase); anyone else's typed name is
    // plain text without the @, so nobody can post as someone else's username
    if (String(b.name || "").trim().charAt(0) === "@") {
      const u = await whoIs(env, b.token);
      if (u && u.toLowerCase() === name.toLowerCase()) name = "@" + u;
    }
    const max = maxOf(g), score = Number(b.score);
    if (!max || !/^(\d{4}-\d{2}-\d{2}|all)$/.test(d) || !isFinite(score) || score < 0 || score > max) return [400, { error: "bad result" }];
    const detail = JSON.stringify(b.detail || {});
    if (detail.length > 40000) return [413, { error: "too big" }];
    const extra = {};
    Object.keys(b.extra || {}).slice(0, 8).forEach((k) => { const v = b.extra[k]; extra[clean(k, 16)] = typeof v === "number" ? v : clean(v, 40); });
    const multi = !!MULTI[g];
    const id = await idOf(g + d + name.toLowerCase() + (multi ? ":" + Date.now() + ":" + Math.random() : ""));
    const entry = { id, name, score: Math.round(score * 10) / 10, extra, at: Date.now(), detail: JSON.parse(detail) };
    const bkey = "gb:" + g + ":" + d;
    const board = (await env.ALERTS.get(bkey, "json")) || [];
    const old = board.find((r) => r.id === id);
    if (old && old.score >= entry.score && !multi) return [200, { ok: true, kept: true, rank: board.indexOf(old) + 1, board }];
    const next = board.filter((r) => r.id !== id).concat([{ id, name, score: entry.score, extra, at: entry.at }])
      .sort((a, c) => c.score - a.score || a.at - c.at).slice(0, 100);
    await env.ALERTS.put("gs:" + g + ":" + d + ":" + id, JSON.stringify(entry));          // (kept forever)
    await env.ALERTS.put(bkey, JSON.stringify(next));
    if (d !== "all" && GAMES[g]) {                         // the week's, the month's and all time's boards
      const pid = await idOf(g + "*" + name.toLowerCase());
      for (const period of ["week", "month", "all"]) {
        const key = periodKey(g, d, period), b2 = (await env.ALERTS.get(key, "json")) || [];
        const n2 = multi
          ? b2.concat([{ id, eid: id, bd: d, name, score: entry.score, extra: Object.assign({}, extra, { days: 1 }), at: entry.at }])
              .sort((a, c) => c.score - a.score || a.at - c.at).slice(0, 300)
          : addTo(b2, g, d, { id: pid, name, score: entry.score, extra, at: entry.at });
        if (n2) await env.ALERTS.put(key, JSON.stringify(n2));
      }
    }
    if (env.GITHUB_TOKEN && env.GITHUB_REPO && ctx) ctx.waitUntil(toGitHub(env, "games/" + g + "/" + d + "/" + id + ".json", entry).catch(() => {}));
    return [200, { ok: true, rank: next.findIndex((r) => r.id === id) + 1, board: next }];
  }
  return [404, { error: "not found" }];
}

// the same backup the dashboard's Community Uploads use: a file committed to the repo's data branch
async function toGitHub(env, path, data) {
  const api = "https://api.github.com/repos/" + env.GITHUB_REPO + "/contents/" + path, branch = env.GITHUB_BRANCH || "community-data";
  const head = { Authorization: "Bearer " + env.GITHUB_TOKEN, "User-Agent": "bradley-analytics-games", Accept: "application/vnd.github+json" };
  let sha;
  const cur = await fetch(api + "?ref=" + encodeURIComponent(branch), { headers: head });
  if (cur.ok) sha = (await cur.json()).sha;
  const content = btoa(unescape(encodeURIComponent(JSON.stringify(data, null, 1))));
  await fetch(api, { method: "PUT", headers: head, body: JSON.stringify({ message: "Game result: " + path, content, branch, sha }) });
}
