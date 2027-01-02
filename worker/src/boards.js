// The leaderboards' own storage: one small Durable Object ("GameBoards") that every game result goes through.
//
// They used to be kept in the ALERTS KV namespace, whose free plan allows 1,000 writes a day for everything together
// (alerts, stories, trackers...). Once those were used up, a posted result was dropped without a word until 7 p.m. New
// York time. Here the games have their own allowance (100,000 a day), and a result shows on the board the moment it's
// posted (KV could take a minute). Everything posted before is carried over from KV the first time it's asked for.
import { handleGames } from "./games.js";

export class GameBoards {
  constructor(state, env) { this.state = state; this.env = env; this.line = Promise.resolve(); }
  async fetch(req) {
    const db = this.state.storage, kv = this.env.ALERTS;
    const store = {
      async get(key) {
        const v = await db.get(key); if (v !== undefined) return v;
        const old = await kv.get(key, "json"); if (old != null) await db.put(key, old);
        return old;
      },
      put: (key, text) => db.put(key, JSON.parse(text))
    };
    const go = async () => {
      const [status, body] = await handleGames(req, { ...this.env, ALERTS: store }, new URL(req.url), this.state);
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    };
    if (req.method !== "POST") return go();
    const mine = this.line.then(go, go); this.line = mine.catch(() => {});      // (two results at once: one after the other)
    return mine;
  }
}

// every /games/ request: to the boards; straight to KV only if they can't be reached
export async function games(req, env, url, ctx) {
  if (env.BOARDS) {
    const again = req.method === "POST" ? req.clone() : req;
    try {
      const r = await env.BOARDS.get(env.BOARDS.idFromName("boards")).fetch(req);
      return [r.status, await r.json()];
    } catch (e) { console.log("boards", e && e.message); req = again; }
  }
  try { return await handleGames(req, env, url, ctx); }
  catch (e) { return [503, { error: "The leaderboard couldn't save that just now." }]; }
}
