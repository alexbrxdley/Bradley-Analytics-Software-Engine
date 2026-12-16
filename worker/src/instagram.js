// The @bradleyanalytics Instagram feed, live from Instagram's own API (Instagram API with Instagram Login):
//   GET /ig/feed -> { username, followers, follows, posts_count, picture, posts: [{ id, type, url, thumb, permalink, caption, ts }] }
// the 9 newest posts (reels as their video files), kept for 10 minutes in the ALERTS key-value store.
//
// The access token: the IG_TOKEN secret (a long-lived token, 60 days), refreshed by this server about once a week and
// the fresh one kept in the store ("ig:token"), so it never runs out as long as the site keeps running.
const API = "https://graph.instagram.com";
const FRESH_MS = 10 * 60 * 1000, REFRESH_MS = 6 * 24 * 3600 * 1000;

async function token(env) {
  const kept = env.ALERTS ? await env.ALERTS.get("ig:token") : null;
  return kept || env.IG_TOKEN || "";
}

export async function handleInstagram(req, env, ctx, h) {
  const head = { ...h, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" };
  const store = env.ALERTS;
  const cached = store ? await store.get("ig:feed", "json") : null;
  if (cached && Date.now() - cached.at < FRESH_MS) return new Response(JSON.stringify(cached.feed), { headers: head });
  const tok = await token(env);
  if (!tok) return new Response(JSON.stringify({ error: "not set up", posts: [] }), { status: 503, headers: head });
  try {
    const [me, media] = await Promise.all([
      fetch(`${API}/me?fields=username,followers_count,follows_count,media_count,profile_picture_url&access_token=${encodeURIComponent(tok)}`).then((r) => r.json()),
      fetch(`${API}/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=12&access_token=${encodeURIComponent(tok)}`).then((r) => r.json()),
    ]);
    if (!media || !Array.isArray(media.data)) throw new Error((media && media.error && media.error.message) || "no posts");
    const feed = {
      username: me.username || "bradleyanalytics", followers: me.followers_count ?? null, follows: me.follows_count ?? null,
      posts_count: me.media_count ?? null, picture: me.profile_picture_url || null,
      posts: media.data.slice(0, 9).map((p) => ({
        id: p.id, type: p.media_type, url: p.media_url || null, thumb: p.thumbnail_url || (p.media_type !== "VIDEO" ? p.media_url : null),
        permalink: p.permalink, caption: (p.caption || "").slice(0, 300), ts: p.timestamp,
      })),
    };
    if (store) ctx.waitUntil(store.put("ig:feed", JSON.stringify({ at: Date.now(), feed })));
    return new Response(JSON.stringify(feed), { headers: head });
  } catch (e) {
    if (cached) return new Response(JSON.stringify(cached.feed), { headers: head });     // (Instagram down: the last copy)
    return new Response(JSON.stringify({ error: String(e && e.message || e), posts: [] }), { status: 502, headers: head });
  }
}

// once in a while (from the server's every-minute schedule): a fresh 60-day token
export async function refreshInstagram(env) {
  const store = env.ALERTS;
  if (!store) return;
  const last = +(await store.get("ig:refreshed")) || 0;
  if (Date.now() - last < REFRESH_MS) return;
  const tok = await token(env);
  if (!tok) return;
  await store.put("ig:refreshed", String(Date.now()));         // (one try a week, even if this one fails)
  try {
    const r = await fetch(`${API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(tok)}`).then((x) => x.json());
    if (r && r.access_token) await store.put("ig:token", r.access_token);
  } catch (e) { /* the old token keeps working until it runs out */ }
}
