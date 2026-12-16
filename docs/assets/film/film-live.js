/* Live film tracking on the home page (beta): when a team tracks a live YouTube game in the Film Room with "show it live"
   on, every player's spot on the floor is sent each second (Supabase Realtime, the "film-live" channel; nothing is
   stored) and shown here on a mini court, above the live game windows. Nothing shows when no game is being tracked. */
(function () {
  "use strict";
  var host = document.getElementById("live-strip");
  if (!host || !window.BAAccount) return;
  var box = null, games = {}, timer = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function court(L, W) {
    var X = L / 2, Y = W / 2;
    return '<rect x="' + (-X) + '" y="' + (-Y) + '" width="' + L + '" height="' + W + '" fill="#16130e" stroke="rgba(255,255,255,.5)" stroke-width=".3"/>' +
      '<line x1="0" y1="' + (-Y) + '" x2="0" y2="' + Y + '" stroke="rgba(255,255,255,.5)" stroke-width=".3"/><circle r="6" fill="none" stroke="rgba(255,255,255,.5)" stroke-width=".3"/>' +
      [-1, 1].map(function (s) { var f = s * (X - 19); return '<rect x="' + Math.min(s * X, f) + '" y="-6" width="' + Math.abs(s * X - f) + '" height="12" fill="none" stroke="rgba(255,255,255,.5)" stroke-width=".3"/>'; }).join("");
  }
  function draw() {
    var now = Date.now(), list = Object.keys(games).map(function (k) { return games[k]; }).filter(function (g) { return now - g.at < 15000; });
    if (!list.length) { if (box) { box.remove(); box = null; } return; }
    if (!box) {
      box = document.createElement("section");
      box.className = "fl-live";
      box.setAttribute("aria-label", "Live film tracking");
      host.parentNode.insertBefore(box, host);
    }
    box.innerHTML = '<div class="fl-head"><i></i>LIVE FILM TRACKING <span>beta</span></div><div class="fl-row">' + list.slice(0, 3).map(function (g) {
      var L = g.L || 84, W = g.W || 50;
      return '<div class="fl-card"><b>' + esc(g.team) + (g.opp ? " vs " + esc(g.opp) : "") + '</b><small>' + esc(g.clock || "") + " · " + (g.dots || []).length + ' players tracked</small>' +
        '<svg viewBox="' + (-L / 2 - 1) + " " + (-W / 2 - 1) + " " + (L + 2) + " " + (W + 2) + '">' + court(L, W) +
        (g.dots || []).map(function (d) { return '<circle cx="' + d[0] + '" cy="' + d[1] + '" r="1.1" fill="' + (d[2] === "B" ? "#8fb3ff" : "#F5D370") + '"/>'; }).join("") +
        (g.ball ? '<circle cx="' + g.ball[0] + '" cy="' + g.ball[1] + '" r=".8" fill="#ff4b3a"/>' : "") + "</svg></div>";
    }).join("") + "</div>";
  }
  var css = document.createElement("style");
  css.textContent = ".fl-live{max-width:1100px;margin:10px auto 6px;padding:0 24px}.fl-head{font:700 12px/1 'Helvetica Neue',Arial,sans-serif;letter-spacing:.16em;color:#D4AF37;margin:0 0 10px;display:flex;align-items:center;gap:8px}" +
    ".fl-head i{width:8px;height:8px;border-radius:50%;background:#ff4b3a;box-shadow:0 0 8px #ff4b3a}.fl-head span{color:#8D877D;font-weight:500;letter-spacing:.05em;text-transform:none}" +
    ".fl-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}.fl-card{border:1px solid #2a2823;border-radius:14px;padding:10px 12px;background:#0d0c0a}" +
    ".fl-card b{display:block;color:#fff;font-size:.95rem}.fl-card small{color:#8D877D;font-size:.78rem}.fl-card svg{width:100%;height:auto;margin-top:8px;display:block}";
  document.head.appendChild(css);
  window.BAAccount.ready.then(function () {
    var c = window.BAAccount.client; if (!c || !c.channel) return;
    c.channel("film-live").on("broadcast", { event: "frame" }, function (m) {
      var p = m.payload || {}; if (!p.sid) return;
      p.at = Date.now(); games[p.sid] = p; draw();
    }).subscribe();
    timer = setInterval(draw, 5000);
  }).catch(function () {});
})();
