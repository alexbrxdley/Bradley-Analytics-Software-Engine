// Who may write to the Highlight Index and the shared tracking.
//
//   robot(req, env)  the site's own GitHub Actions. GitHub signs a short-lived pass for each run saying which repository it
//                    belongs to (no password to keep or leak); this checks GitHub's signature and that it's this repository.
//   admin(req, env)  you, signed in on the website with the account marked admin (Supabase's own is_admin()).
const REPO = "alexbrxdley/Bradley-Analytics-Software-Engine", ISS = "https://token.actions.githubusercontent.com", AUD = "bradley-analytics";
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
let keys = null, keysAt = 0;
async function key(kid) {
  if (!keys || Date.now() - keysAt > 36e5 || !keys.some((k) => k.kid === kid)) {
    const r = await fetch(ISS + "/.well-known/jwks"); if (!r.ok) throw new Error("GitHub's keys: " + r.status); keys = (await r.json()).keys || []; keysAt = Date.now();
  }
  const k = keys.find((x) => x.kid === kid); return k ? crypto.subtle.importKey("jwk", { kty: k.kty, n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]) : null;
}
export async function robot(req, env) {
  const t = req.headers.get("X-Robot") || "", p = t.split("."); if (p.length !== 3 || t.length > 6000) return false;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64(p[0]))), c = JSON.parse(new TextDecoder().decode(b64(p[1]))), now = Date.now() / 1000;
    if (head.alg !== "RS256" || c.iss !== ISS || c.aud !== AUD || String(c.repository).toLowerCase() !== String(env.SITE_REPO || REPO).toLowerCase() || c.ref !== "refs/heads/main" || !(c.exp > now - 30) || !(c.nbf < now + 60)) return false;
    const k = await key(head.kid); return !!k && await crypto.subtle.verify("RSASSA-PKCS1-v1_5", k, b64(p[2]), new TextEncoder().encode(p[0] + "." + p[1]));
  } catch (e) { return false; }
}
export async function admin(req, env) {
  const t = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""); if (!t || !env.SUPABASE_URL || !env.SUPABASE_KEY) return false;
  try { const r = await fetch(String(env.SUPABASE_URL).replace(/^(https:\/\/[^/]+).*$/, "$1") + "/rest/v1/rpc/is_admin", { method: "POST", headers: { apikey: env.SUPABASE_KEY, Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: "{}" }); return r.ok && (await r.json()) === true; }
  catch (e) { return false; }
}
