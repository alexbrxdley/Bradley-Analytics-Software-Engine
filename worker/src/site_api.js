// The dashboard's two private services, for the website dashboard (which runs in the visitor's browser and so can't
// hold any keys). The keys live here, as the Worker's secrets:
//
//   POST /ai/chat     the AI Search's model calls, passed on to Groq with GROQ_API_KEY
//                     (the same request body the groq Python package sends: model, messages, tools, ...)
//   /gh/<path>        Community Uploads' GitHub storage, passed on to api.github.com with GITHUB_TOKEN. "site" in
//                     /repos/site/... stands for GITHUB_REPO. Only what Community Uploads does is allowed: reading
//                     the repo, its branches and files, creating the data branch, and writing files under
//                     streamlit/community_data/ on that branch.
//
// Both answer only the website's own pages (a page on another site can't use them).

const MAX_AI_BODY = 4500 * 1024;     // (photos of paper scoresheets go to the AI too)
const MAX_GH_BODY = 12 * 1024 * 1024;

function sameSite(req, env) {
  const site = req.headers.get("Sec-Fetch-Site");
  if (site === "same-origin") return true;
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) return true;
  try { return origin && new URL(origin).host === new URL(req.url).host; } catch (e) { return false; }
}

function jsonError(status, message) {
  return new Response(JSON.stringify({ error: { message } }), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

export async function handleAi(req, env) {
  if (!sameSite(req, env)) return jsonError(403, "This service only answers the Bradley Analytics website.");
  if (req.method !== "POST") return jsonError(405, "POST only.");
  if (!env.GROQ_API_KEY) return jsonError(503, "The AI isn't set up on the website yet: add the GROQ_API_KEY secret (see the setup notes).");
  const text = await req.text();
  if (text.length > MAX_AI_BODY) return jsonError(413, "Request too large.");
  let body;
  try { body = JSON.parse(text); } catch (e) { return jsonError(400, "Bad request."); }
  if (body.max_tokens && body.max_tokens > 4000) body.max_tokens = 4000;
  delete body.stream;
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.GROQ_API_KEY },
    body: JSON.stringify(body),
  });
  return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") || "application/json", "cache-control": "no-store" } });
}

export async function handleGh(req, env, url) {
  if (!sameSite(req, env)) return jsonError(403, "This service only answers the Bradley Analytics website.");
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return jsonError(404, "Community storage isn't set up on the website yet (GITHUB_TOKEN / GITHUB_REPO secrets).");
  const repo = String(env.GITHUB_REPO).trim().replace(/^\/+|\/+$/g, "");
  const branch = String(env.GITHUB_BRANCH || "community-data").trim();
  const m = url.pathname.match(/^\/gh\/repos\/site(\/.*)?$/);
  if (!m) return jsonError(403, "Not allowed.");
  const rest = m[1] || "";
  const method = req.method;
  let ok = false, body = null;
  if (method === "GET") {
    ok = rest === "" || /^\/branches\/[^/]+$/.test(rest) || /^\/contents\/.+/.test(rest) || /^\/git\/ref\/heads\/[^/]+$/.test(rest);
  } else if (method === "PUT" && /^\/contents\/streamlit\/community_data\/[A-Za-z0-9_.\/-]+$/.test(rest) && !rest.includes("..")) {
    body = await req.text();
    if (body.length > MAX_GH_BODY) return jsonError(413, "File too large.");
    try { const j = JSON.parse(body); ok = !j.branch || j.branch === branch; } catch (e) { ok = false; }
  } else if (method === "POST" && rest === "/git/refs") {
    body = await req.text();
    try { ok = JSON.parse(body).ref === "refs/heads/" + branch; } catch (e) { ok = false; }
  }
  if (!ok) return jsonError(403, "Not allowed.");
  const target = "https://api.github.com/repos/" + repo + rest + url.search;
  const r = await fetch(target, {
    method,
    headers: {
      authorization: "Bearer " + env.GITHUB_TOKEN,
      accept: req.headers.get("accept") || "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "bradley-analytics-website",
      ...(body !== null ? { "content-type": "application/json" } : {}),
    },
    body: body !== null ? body : undefined,
  });
  return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") || "application/json", "cache-control": "no-store" } });
}
