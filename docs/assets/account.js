/* Bradley Analytics accounts (Supabase), on every page.

   - The account button in the menu bar: a person outline when signed out, your initial when signed in (Account page).
   - window.BAAccount, for the other scripts: ready (a promise), user(), profile(), username(), saveScore(), signOut(),
     onChange(fn), client (the Supabase client).
   - Visitor numbers for the admin page: each page opened is recorded once (the page, the part of the home page you're
     on, phone/tablet/computer, the site you came from -- no IP address, no name), and everyone on the site right now
     shows on the admin page live (Supabase Realtime presence).
   - Your live game alert settings and your leaderboard name follow your account to any device.

   The Supabase address and public key come from _config.yml (filled in from the repo's secrets when the site is
   published). Without them, nothing here runs and the account button stays hidden. */
(function () {
  "use strict";
  if (window.BAAccount) return;

  // ---- the gold verified check: next to a verified @username wherever it shows (every link to a profile, the
  //      profile and account headers). The list is kept here; BAVerified.html(name) gives the badge for scripts.
  var VERIFIED = { alexbradley: 1 };
  var VSVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="baVg" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#B8860B"/><stop offset=".45" stop-color="#F5D370"/><stop offset=".55" stop-color="#FFF0B8"/><stop offset="1" stop-color="#B8860B"/></linearGradient></defs>' +
    '<path fill="url(#baVg)" d="M12.00 0.60 L12.49 0.72 L12.96 1.07 L13.38 1.54 L13.76 2.03 L14.12 2.42 L14.51 2.63 L14.95 2.64 L15.46 2.49 L16.04 2.25 L16.64 2.05 L17.21 1.99 L17.70 2.13 L18.06 2.48 L18.30 3.01 L18.42 3.63 L18.51 4.24 L18.63 4.76 L18.86 5.14 L19.24 5.37 L19.76 5.49 L20.37 5.58 L20.99 5.70 L21.52 5.94 L21.87 6.30 L22.01 6.79 L21.95 7.36 L21.75 7.96 L21.51 8.54 L21.36 9.05 L21.37 9.49 L21.58 9.88 L21.97 10.24 L22.46 10.62 L22.93 11.04 L23.28 11.51 L23.40 12.00 L23.28 12.49 L22.93 12.96 L22.46 13.38 L21.97 13.76 L21.58 14.12 L21.37 14.51 L21.36 14.95 L21.51 15.46 L21.75 16.04 L21.95 16.64 L22.01 17.21 L21.87 17.70 L21.52 18.06 L20.99 18.30 L20.37 18.42 L19.76 18.51 L19.24 18.63 L18.86 18.86 L18.63 19.24 L18.51 19.76 L18.42 20.37 L18.30 20.99 L18.06 21.52 L17.70 21.87 L17.21 22.01 L16.64 21.95 L16.04 21.75 L15.46 21.51 L14.95 21.36 L14.51 21.37 L14.12 21.58 L13.76 21.97 L13.38 22.46 L12.96 22.93 L12.49 23.28 L12.00 23.40 L11.51 23.28 L11.04 22.93 L10.62 22.46 L10.24 21.97 L9.88 21.58 L9.49 21.37 L9.05 21.36 L8.54 21.51 L7.96 21.75 L7.36 21.95 L6.79 22.01 L6.30 21.87 L5.94 21.52 L5.70 20.99 L5.58 20.37 L5.49 19.76 L5.37 19.24 L5.14 18.86 L4.76 18.63 L4.24 18.51 L3.63 18.42 L3.01 18.30 L2.48 18.06 L2.13 17.70 L1.99 17.21 L2.05 16.64 L2.25 16.04 L2.49 15.46 L2.64 14.95 L2.63 14.51 L2.42 14.12 L2.03 13.76 L1.54 13.38 L1.07 12.96 L0.72 12.49 L0.60 12.00 L0.72 11.51 L1.07 11.04 L1.54 10.62 L2.03 10.24 L2.42 9.88 L2.63 9.49 L2.64 9.05 L2.49 8.54 L2.25 7.96 L2.05 7.36 L1.99 6.79 L2.13 6.30 L2.48 5.94 L3.01 5.70 L3.63 5.58 L4.24 5.49 L4.76 5.37 L5.14 5.14 L5.37 4.76 L5.49 4.24 L5.58 3.63 L5.70 3.01 L5.94 2.48 L6.30 2.13 L6.79 1.99 L7.36 2.05 L7.96 2.25 L8.54 2.49 L9.05 2.64 L9.49 2.63 L9.88 2.42 L10.24 2.03 L10.62 1.54 L11.04 1.07 L11.51 0.72Z"/>' +
    '<path d="M7.4 12.2l3.2 3.2 6-6.3" fill="none" stroke="#0d0d0d" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  window.BAVerified = {
    is: function (u) { return !!VERIFIED[String(u || "").replace(/^@/, "").toLowerCase()]; },
    html: function (u) { return window.BAVerified.is(u) ? '<span class="ba-vf" title="Verified" aria-label="Verified">' + VSVG + '<i></i><i></i></span>' : ""; }
  };
  (function () {
    var st = document.createElement("style");
    st.textContent = ".ba-vf{position:relative;display:inline-block;width:.95em;height:.95em;margin-left:.28em;vertical-align:-.1em;flex:none}" +
      ".ba-vf svg{width:100%;height:100%;display:block;filter:drop-shadow(0 0 2px rgba(245,211,112,.55));animation:baVfGlow 3s ease-in-out infinite}" +
      ".ba-vf i{position:absolute;width:.28em;height:.28em;pointer-events:none;background:radial-gradient(circle,#fff 0 18%,rgba(255,240,184,.9) 30%,transparent 70%);" +
      "clip-path:polygon(50% 0,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0 50%,40% 40%);opacity:0;animation:baVfTw 2.6s ease-in-out infinite}" +
      ".ba-vf i:nth-of-type(1){top:-.12em;right:-.1em}.ba-vf i:nth-of-type(2){bottom:-.08em;left:-.12em;animation-delay:1.3s}" +
      "@keyframes baVfTw{0%,70%,100%{opacity:0;transform:scale(.3) rotate(0)}80%{opacity:1;transform:scale(1) rotate(45deg)}90%{opacity:0;transform:scale(.4) rotate(90deg)}}" +
      "@keyframes baVfGlow{0%,100%{filter:drop-shadow(0 0 1.5px rgba(245,211,112,.45))}50%{filter:drop-shadow(0 0 4px rgba(245,211,112,.85))}}" +
      "@media (prefers-reduced-motion:reduce){.ba-vf svg,.ba-vf i{animation:none}}";
    (document.head || document.documentElement).appendChild(st);
    function mark(root) {
      if (!root || !root.querySelectorAll) return;
      var links = root.matches && root.matches('a[href*="profile.html?u="]') ? [root] : [];
      links = links.concat([].slice.call(root.querySelectorAll('a[href*="profile.html?u="], [data-ba-user]')));
      links.forEach(function (a) {
        if (a.querySelector(".ba-vf") || (a.nextElementSibling && a.nextElementSibling.classList.contains("ba-vf"))) return;
        var u = a.getAttribute("data-ba-user") || ((a.getAttribute("href") || "").match(/[?&]u=([^&#]+)/) || [])[1];
        try { u = decodeURIComponent(u || ""); } catch (e) {}
        if (!window.BAVerified.is(u) || !/\S/.test(a.textContent) || a.querySelector("img") && !/@/.test(a.textContent)) return;
        // (only where the name itself is written -- not on a "View my profile" link, which put the check on its own line)
        if (String(a.textContent).toLowerCase().indexOf(String(u).toLowerCase()) < 0) return;
        a.insertAdjacentHTML("beforeend", window.BAVerified.html(u));
      });
    }
    function start() {
      mark(document.body);
      new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) for (var j = 0; j < ms[i].addedNodes.length; j++) {
          var n = ms[i].addedNodes[j];
          if (n.nodeType === 1 && (n.matches('a[href*="profile.html?u="], [data-ba-user]') || n.querySelector('a[href*="profile.html?u="], [data-ba-user]'))) mark(n);
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  })();

  // ---- points: a 3D gold basketball coin (the ball in the Bradley Analytics logo). It floats and wobbles a little all
  //      the time; hovered, it jumps up and spins all the way around, like a coin in a Mario game. BACoin.html(size).
  (function () {
    // the ball from the logo, in the logo's gold (assets/coin-face.webp, drawn from assets/ba-logo-1440-ball.webp)
    var src = (document.currentScript && document.currentScript.src || "/assets/account.js").replace(/account\.js(\?.*)?$/, "coin-face.webp?v=1");
    var face = function () { return '<img alt="" src="' + src + '" draggable="false">'; };
    window.BACoin = {
      html: function (size) {
        var edges = "";
        for (var k = 1; k <= 6; k++) edges += '<i class="e" style="transform:translateZ(-' + (k * 0.5).toFixed(1) + 'px)"></i>';
        return '<span class="ba-coin" style="--s:' + (size || 26) + 'px" aria-hidden="true"><span class="c">' + edges +
          '<span class="f">' + face() + '</span><span class="f b">' + face() + "</span></span></span>";
      }
    };
    var st = document.createElement("style");
    st.textContent = ".ba-coin{display:inline-block;width:var(--s);height:var(--s);perspective:calc(var(--s) * 8);vertical-align:middle;flex:none;cursor:default}" +
      ".ba-coin .c{position:relative;display:block;width:100%;height:100%;transform-style:preserve-3d;animation:baCoinIdle 3.4s ease-in-out infinite}" +
      ".ba-coin .f,.ba-coin .e{position:absolute;inset:0;border-radius:50%;display:block}" +
      ".ba-coin .f{backface-visibility:hidden;-webkit-backface-visibility:hidden}.ba-coin .f img{width:100%;height:100%;display:block;user-select:none}" +
      ".ba-coin .f.b{transform:rotateY(180deg) translateZ(3px)}" +
      ".ba-coin .e{background:linear-gradient(135deg,#8A6508,#F5D370 50%,#8A6508)}" +
      ".ba-coin:hover .c{animation:baCoinJump .95s cubic-bezier(.25,.75,.35,1) 1 both}" +
      ".ba-coin .c{filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}" +
      "@keyframes baCoinIdle{0%,100%{transform:translateY(0) rotateY(-16deg) rotateX(4deg)}50%{transform:translateY(-6%) rotateY(16deg) rotateX(-4deg)}}" +
      "@keyframes baCoinJump{0%{transform:translateY(0) rotateY(0)}35%{transform:translateY(-75%) rotateY(180deg)}65%{transform:translateY(-75%) rotateY(300deg)}" +
      "100%{transform:translateY(0) rotateY(360deg)}}" +
      ".ba-pts{display:inline-flex;align-items:center;gap:.4em;font-weight:700;color:#F5D370}" +
      ".ba-toast{position:fixed;right:18px;bottom:18px;z-index:9999;display:flex;gap:12px;align-items:center;padding:12px 16px;border-radius:14px;" +
      "background:#0d0d0d;border:1px solid rgba(212,175,55,.6);color:#ECECEA;font:400 14px/1.35 'Helvetica Neue',Helvetica,Arial,sans-serif;" +
      "box-shadow:0 14px 34px rgba(0,0,0,.6);transform:translateY(30px);opacity:0;transition:transform .4s,opacity .4s}" +
      ".ba-toast.on{transform:none;opacity:1}.ba-toast b{color:#F5D370}" +
      "@media (prefers-reduced-motion:reduce){.ba-coin .c{animation:none}.ba-coin:hover .c{animation:none}}";
    (document.head || document.documentElement).appendChild(st);
  })();

  // ------------------------------------------------------------ hover menus in the menu bar (the picture, the bell)
  //   BADropdown(anchor, build): on a computer, resting the mouse on the anchor opens a small menu under it; build(menu)
  //   fills it each time it opens. (Phones keep the tap: it goes straight to the page / panel.)
  (function () {
    var st = document.createElement("style");
    st.textContent = ".ba-dd{position:fixed;z-index:4000;min-width:230px;max-width:300px;padding:8px;border-radius:14px;background:rgba(14,13,12,.97);" +
      "border:1px solid rgba(212,175,55,.35);box-shadow:0 18px 44px rgba(0,0,0,.6);opacity:0;transform:translateY(-6px);pointer-events:none;" +
      "transition:opacity .16s ease,transform .16s ease;font:300 14px/1.35 Helvetica Neue,Helvetica,Arial,sans-serif;color:#ECECEA;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}" +
      ".ba-dd.open{opacity:1;transform:none;pointer-events:auto}" +
      ".ba-dd a.ba-dd-h,.ba-dd-h{display:flex!important;align-items:center;justify-content:flex-start;gap:10px;padding:8px 10px 10px;border-bottom:1px solid #2C2923;margin-bottom:6px;" +
      "text-align:left!important;text-decoration:none;color:inherit;border-radius:10px 10px 0 0}.ba-dd a.ba-dd-h:hover{background:rgba(212,175,55,.08)}" +
      ".ba-dd-h > div{display:flex;flex-direction:column;align-items:flex-start;text-align:left;min-width:0}" +
      ".ba-dd-h img,.ba-dd-h .av{width:34px;height:34px;border-radius:50%;object-fit:cover;background:#1A1A1A;display:grid;place-items:center;color:#D4AF37;font-weight:700}" +
      ".ba-dd-h b{display:block;font-weight:700}.ba-dd-h small{color:#8D877D}" +
      ".ba-dd-pts{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:4px 10px 10px;border-bottom:1px solid #2C2923;margin-bottom:6px}" +
      ".ba-dd-pts small{color:#8D877D;font-size:11px;letter-spacing:.08em;text-transform:uppercase}" +
      ".ba-dd a,.ba-dd button.it{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:9px;background:none;color:#ECECEA;" +
      "text-decoration:none;font:inherit;cursor:pointer;text-align:left}.ba-dd a:hover,.ba-dd button.it:hover{background:rgba(212,175,55,.09);color:#F5D370}" +
      ".ba-dd a::after{display:none!important}.ba-dd .sep{height:1px;background:#2C2923;margin:6px 4px}" +
      ".ba-dd-k{font:700 10.5px/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#D4AF37;padding:8px 10px 6px}" +
      ".ba-dd-sw{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 10px;border-radius:9px;cursor:pointer}" +
      ".ba-dd-sw:hover{background:rgba(255,255,255,.03)}.ba-dd-sw input{position:absolute;opacity:0;pointer-events:none}" +
      ".ba-dd-sw i{position:relative;flex:none;width:34px;height:20px;border-radius:999px;background:#3A362E;transition:background .18s}" +
      ".ba-dd-sw i::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#ECECEA;transition:transform .18s}" +
      ".ba-dd-sw input:checked+i{background:linear-gradient(135deg,#B8860B,#F5D370 50%,#B8860B)}.ba-dd-sw input:checked+i::after{transform:translateX(14px);background:#0d0d0d}" +
      ".ba-dd-sw.dim{opacity:.45;pointer-events:none}.ba-dd-note{color:#8D877D;font-size:12px;padding:4px 10px 8px}";
    (document.head || document.documentElement).appendChild(st);
  })();
  window.BADropdown = function (anchor, build) {
    if (!anchor || anchor._baDD) return anchor && anchor._baDD;
    var dd = document.createElement("div"); dd.className = "ba-dd"; dd.setAttribute("role", "menu");
    document.body.appendChild(dd); anchor._baDD = dd;
    var t = 0;
    function place() {
      var r = anchor.getBoundingClientRect(), w = dd.offsetWidth || 240;
      dd.style.top = (r.bottom + 8) + "px"; dd.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
    }
    function open() { clearTimeout(t); if (dd.classList.contains("open")) return; build(dd); place(); dd.classList.add("open"); }
    function shut() { clearTimeout(t); t = setTimeout(function () { dd.classList.remove("open"); }, 220); }
    // a mouse (any computer, touchscreen laptops too): resting it on the anchor opens the menu; a finger keeps the tap
    [anchor, dd].forEach(function (el) {
      el.addEventListener("pointerenter", function (e) { if (e.pointerType !== "mouse") return; clearTimeout(t); t = setTimeout(open, el === anchor ? 90 : 0); });
      el.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") shut(); });
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") dd.classList.remove("open"); });
    window.addEventListener("scroll", function () { if (dd.classList.contains("open")) place(); }, { passive: true });
    anchor.addEventListener("click", function () { dd.classList.remove("open"); });
    return dd;
  };


  var CFG = window.BA_SB || {};
  // (only the address itself: anything after .supabase.co, like /rest/v1, is dropped)
  var URL_ = String(CFG.url || "").trim().replace(/^(https:\/\/[^/]+).*$/, "$1"), KEY = String(CFG.key || "").trim();
  var GOOGLE_ID = String(CFG.google || "").trim();
  var TEAMS = { ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", CHA: "Charlotte Hornets", CHI: "Chicago Bulls", CLE: "Cleveland Cavaliers",
    DAL: "Dallas Mavericks", DEN: "Denver Nuggets", DET: "Detroit Pistons", GS: "Golden State Warriors", HOU: "Houston Rockets", IND: "Indiana Pacers",
    LAC: "LA Clippers", LAL: "Los Angeles Lakers", MEM: "Memphis Grizzlies", MIA: "Miami Heat", MIL: "Milwaukee Bucks", MIN: "Minnesota Timberwolves",
    NO: "New Orleans Pelicans", NY: "New York Knicks", OKC: "Oklahoma City Thunder", ORL: "Orlando Magic", PHI: "Philadelphia 76ers", PHX: "Phoenix Suns",
    POR: "Portland Trail Blazers", SAC: "Sacramento Kings", SA: "San Antonio Spurs", TOR: "Toronto Raptors", UTAH: "Utah Jazz", WSH: "Washington Wizards" };
  // team logos: ESPN's, except the Celtics' (2kratings' current logo, the rule everywhere on the site)
  function teamLogo(tri) { return (window.BALogos && BALogos.tri(tri)) || (tri === "BOS" ? "https://www.2kratings.com/wp-content/uploads/Boston-Celtics-Current-Logo.svg" : "https://a.espncdn.com/i/teamlogos/nba/500/" + String(tri).toLowerCase() + ".png"); }
  var LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
  var on = !!(URL_ && KEY && /^https:\/\//.test(URL_));
  var listeners = [], state = { user: null, profile: null, token: null };
  var readyRes, readyRej;
  var api = window.BAAccount = {
    configured: on,
    ready: new Promise(function (res, rej) { readyRes = res; readyRej = rej; }),
    client: null,
    user: function () { return state.user; },
    profile: function () { return state.profile; },
    username: function () { return state.profile && state.profile.username || null; },
    handle: function () { return state.profile && state.profile.username ? "@" + state.profile.username : null; },
    token: function () { return state.token; },
    avatar: avatarOf,
    teams: TEAMS, teamLogo: teamLogo,
    googleButton: googleButton,
    isAdmin: function () { return !!(state.profile && state.profile.is_admin); },
    onChange: function (fn) { listeners.push(fn); try { fn(state); } catch (e) {} },
    saveScore: saveScore,
    saveDraft: saveDraft,
    signOut: function () { return api.ready.then(function (c) { return c.auth.signOut(); }); },
    refresh: function () { return loadProfile(); },
    visitor: visitor
  };
  api.ready.catch(function () {});
  if (!on) { readyRej(new Error("accounts aren't set up yet")); return; }

  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function visitor() {
    var v = store("ba:visitor");
    if (!v) { v = "v" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); store("ba:visitor", v); }
    return v;
  }
  function emit() { listeners.forEach(function (fn) { try { fn(state); } catch (e) {} }); paintButton(); }

  // ------------------------------------------------------------ the account button in the menu bar
  function paintButton() {
    document.querySelectorAll(".ba-acct").forEach(function (b) {
      b.hidden = false;
      var name = api.username() || (state.user && (state.user.user_metadata || {}).full_name) || "";
      if (state.user) {
        b.classList.add("in");
        var pic = avatarOf(state.profile, state.user);
        b.classList.toggle("nopic", !pic);
        b.innerHTML = pic ? '<img class="ba-acct-img" alt="" src="' + pic.replace(/"/g, "&quot;") + '" referrerpolicy="no-referrer">' : PERSON;
        b.title = "Your profile" + (api.handle() ? " (" + api.handle() + ")" : "");
        // the picture opens your profile (Account is in its menu)
        var un = api.username && api.username();
        b.setAttribute("href", un ? "profile.html?u=" + encodeURIComponent(un) : "account.html");
        b.setAttribute("aria-label", "Your profile");
      } else {
        b.classList.remove("in", "nopic");
        b.innerHTML = PERSON;
        b.title = "Sign in";
        b.setAttribute("href", "account.html");
      }
    });
  }
  var PERSON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintButton); else paintButton();

  function acctMenu(dd) {
    var u = api.username(), pic = state.user ? avatarOf(state.profile, state.user) : "";
    function e(x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    if (!state.user) {
      dd.innerHTML = '<div class="ba-dd-k">Your account</div><a href="account.html">Sign in</a><a href="account.html">Create an account</a>' +
        '<div class="ba-dd-note">Your own @username on every leaderboard, a profile, points and your teams.</div>';
      return;
    }
    dd.innerHTML = '<a class="ba-dd-h" href="' + (u ? "profile.html?u=" + encodeURIComponent(u) : "account.html") + '">' + (pic ? '<img alt="" src="' + e(pic) + '" referrerpolicy="no-referrer">' : '<span class="av">' + e((u || "?").charAt(0).toUpperCase()) + "</span>") +
      "<div><b" + (u ? ' data-ba-user="' + e(u) + '"' : "") + ">" + (u ? "@" + e(u) : "Your account") + "</b><small>" + e((state.profile || {}).display_name || "") + "</small></div></a>" +
      '<div class="ba-dd-pts"><span class="ba-pts">' + window.BACoin.html(22) + '<span class="n">' + (state.points != null ? Number(state.points).toLocaleString() : "&hellip;") + "</span></span><small>points</small></div>" +
      (u ? '<a href="profile.html?u=' + encodeURIComponent(u) + '" data-nv="1">Profile</a>' : "") +
      '<a href="account.html">Account</a><a href="database.html?page=My%20Team">My Team</a><a href="account.html#settings">Settings</a>' +
      '<div class="sep"></div><button type="button" class="it ba-dd-out">Log out</button>';
    var b = dd.querySelector("b[data-ba-user]"); if (b && window.BAVerified && window.BAVerified.is(u)) b.insertAdjacentHTML("beforeend", window.BAVerified.html(u));
    dd.querySelector(".ba-dd-out").addEventListener("click", function () { api.signOut().then(function () { location.reload(); }); });
    api.points().then(function (p) { var el = dd.querySelector(".ba-dd-pts .n"); if (el && p) el.textContent = Number(p.total).toLocaleString(); });
  }
  function hookAcctMenu() { document.querySelectorAll(".ba-acct").forEach(function (b) { window.BADropdown(b, acctMenu); }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hookAcctMenu); else hookAcctMenu();

  // your picture: only the one you uploaded (never your Google picture), else the default. While your profile is
  // still loading, the picture from your last visit is shown, so it doesn't flicker.
  function avatarOf(profile, user) {
    var key = "ba:acctpic:" + ((user || {}).id || "");
    if (profile) {
      var pic = profile.avatar_url || "";
      try { if (pic) localStorage.setItem(key, pic); else localStorage.removeItem(key); } catch (e) {}
      return pic;
    }
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }

  // "Continue with Google". With the site's own Google client ID (GOOGLE_CLIENT_ID), Google's sign-in window opens on
  // bradley-analytics.com itself, so it says Bradley Analytics instead of the Supabase address; otherwise it goes
  // through Supabase's Google page.
  function googleButton(el, onError) {
    if (!el) return;
    var fallback = function () {
      el.innerHTML = '<button type="button" class="acct-google">' + GLOGO + "<span>Continue with Google</span></button>";
      el.querySelector("button").addEventListener("click", function () {
        api.ready.then(function (c) {
          return c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/account.html" } });
        }).then(function (r) { if (r && r.error && onError) onError(r.error.message); });
      });
    };
    if (!GOOGLE_ID) return fallback();
    var raw = Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(24)), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    Promise.all([
      crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)),
      new Promise(function (res, rej) {
        if (window.google && google.accounts && google.accounts.id) return res();
        var s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
        s.onload = res; s.onerror = rej; document.head.appendChild(s);
      })
    ]).then(function (got) {
      var hashed = Array.prototype.map.call(new Uint8Array(got[0]), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
      google.accounts.id.initialize({
        client_id: GOOGLE_ID, nonce: hashed, ux_mode: "popup", use_fedcm_for_button: true, itp_support: true,
        callback: function (resp) {
          api.ready.then(function (c) { return c.auth.signInWithIdToken({ provider: "google", token: resp.credential, nonce: raw }); })
            .then(function (r) { if (r && r.error && onError) onError(r.error.message); });
        }
      });
      el.innerHTML = "";
      google.accounts.id.renderButton(el, { type: "standard", theme: "filled_black", size: "large", text: "continue_with", shape: "pill",
        logo_alignment: "center", width: Math.min(400, Math.max(240, el.clientWidth || 320)) });
    }).catch(fallback);
  }
  var GLOGO = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

  // ------------------------------------------------------------ Supabase
  function loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve(window.supabase);
    return new Promise(function (res, rej) {
      var s = document.createElement("script"); s.src = LIB; s.async = true;
      s.onload = function () { window.supabase ? res(window.supabase) : rej(new Error("no supabase")); };
      s.onerror = function () { rej(new Error("couldn't load accounts")); };
      document.head.appendChild(s);
    });
  }
  // the Account page needs the client at once; every other page loads it once the page is idle
  var urgent = /account|admin|profile|dashboard/.test(location.pathname) || /access_token=|code=|type=recovery/.test(location.hash + location.search);
  (urgent ? function (f) { f(); } : (window.requestIdleCallback ? function (f) { requestIdleCallback(f, { timeout: 4000 }); } : function (f) { setTimeout(f, 1500); }))(start);

  function start() {
    loadLib().then(function (sb) {
      var c = sb.createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
      api.client = c;
      c.auth.onAuthStateChange(function (ev, session) {
        var was = state.user && state.user.id;
        state.user = session ? session.user : null;
        state.token = session ? session.access_token : null;
        if (ev === "PASSWORD_RECOVERY") api.recovering = true;
        if ((state.user && state.user.id) !== was) { state.profile = null; loadProfile(); }
        else emit();
      });
      return c.auth.getSession().then(function (r) {
        state.user = r.data && r.data.session ? r.data.session.user : null;
        state.token = r.data && r.data.session ? r.data.session.access_token : null;
        return loadProfile();
      }).then(function () { readyRes(c); track(); });
    }).catch(function (e) { readyRej(e); });
  }

  function loadProfile() {
    var c = api.client;
    if (!c || !state.user) { state.profile = null; emit(); return Promise.resolve(null); }
    return c.from("profiles").select("*").eq("id", state.user.id).maybeSingle().then(function (r) {
      state.profile = r.data || { id: state.user.id };
      syncAlerts(); syncName(); dailyLogin();
      c.from("profiles").update({ last_seen: new Date().toISOString() }).eq("id", state.user.id).then(function () {});
      emit();
      return state.profile;
    }, function () { emit(); return null; });
  }

  // your live game alert settings (assets/notify.js keeps them on this device as "ba-notify"): a device without its own
  // takes your account's; otherwise this device's are saved to your account
  function syncAlerts() {
    var local = null; try { local = localStorage.getItem("ba-notify"); } catch (e) {}
    var acct = state.profile && state.profile.alert_prefs;
    if (!local && acct) { try { localStorage.setItem("ba-notify", JSON.stringify(acct)); } catch (e) {} return; }
    if (local && JSON.stringify(acct || null) !== local) {
      var val; try { val = JSON.parse(local); } catch (e) { return; }
      api.client.from("profiles").update({ alert_prefs: val }).eq("id", state.user.id).then(function () { state.profile.alert_prefs = val; });
    }
  }
  // a day's first visit, signed in: the day's login points (and your login streak's), once a day
  function dailyLogin() {
    var c = api.client, uid = state.user && state.user.id; if (!c || !uid) return;
    var day = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), key = "ba:login:" + uid;
    if (store(key) === day) return;
    c.rpc("claim_login").then(function (r) {
      if (r.error || !r.data) return;
      store(key, day);
      state.points = r.data.total;
      // (no message: the login points are added quietly; only finishing a game says so)
    });
  }
  function toast(html) {
    var t = document.createElement("div");
    t.className = "ba-toast"; t.innerHTML = window.BACoin.html(30) + "<div>" + html + "</div>";
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add("on"); });
    setTimeout(function () { t.classList.remove("on"); setTimeout(function () { t.remove(); }, 500); }, 4200);
  }
  api.toast = toast;
  // your points (for the menu and your profile)
  api.points = function () {
    if (!api.client || !state.user) return Promise.resolve(null);
    return api.client.rpc("my_points").then(function (r) { if (r.data) state.points = r.data.total; return r.data || null; });
  };
  // your friends: people you follow who follow you back (@usernames, for the friends leaderboards)
  var friendsP = null;
  api.friends = function () {
    if (!api.client || !state.user) return Promise.resolve([]);
    return friendsP || (friendsP = api.client.rpc("my_friends").then(function (r) { return (r.data || []).map(function (x) { return String(x).toLowerCase(); }); }, function () { return []; }));
  };
  // the games use your account's name on the leaderboards
  function syncName() { if (state.profile && state.profile.username) store("bag:name", "@" + state.profile.username); }

  // a game's result, kept on your account (your best of the day for each game)
  function saveScore(game, day, score, extra) {
    if (!state.user || !api.client || typeof score !== "number" || !isFinite(score)) return Promise.resolve(null);
    var c = api.client;
    return c.from("game_scores").select("score").eq("user_id", state.user.id).eq("game", game).eq("day", day).maybeSingle().then(function (r) {
      if (r.data && Number(r.data.score) >= score) return null;
      var first = !r.data;
      return c.from("game_scores").upsert({ user_id: state.user.id, game: game, day: day, score: score, extra: extra || {} }, { onConflict: "user_id,game,day" })
        .then(function (res) { if (first && !res.error && String(game).indexOf("~") < 0) toast("<b>+25 points</b> for finishing today's game"); return res; });
    }).catch(function () { return null; });
  }

  // every 82-0 team you post is kept on your account, and shows on your profile (supabase/schema-9.sql)
  function saveDraft(day, wins, rec, rows) {
    if (!state.user || !api.client) return Promise.resolve(null);
    return api.client.from("fantasy_teams").insert({ user_id: state.user.id, day: day, wins: wins, record: rec, team: rows || [] })
      .then(function (r) { return r; }).catch(function () { return null; });
  }

  // ------------------------------------------------------------ visitor numbers (the admin page)
  function device() {
    var ua = navigator.userAgent;
    if (/iPad|Tablet/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "tablet";
    if (/iPhone|iPod|Android.*Mobile|Mobile/i.test(ua)) return "phone";
    return "computer";
  }
  function pagePath() { var p = location.pathname.replace(/\/index\.html$/, "/"); return p || "/"; }
  function referrer() {
    try { var r = new URL(document.referrer); return /bradley-analytics\.com$/.test(r.hostname) ? "" : r.hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }
  // which part of the home page you're looking at
  var HOME_PARTS = [["live-strip", "Live game windows"], ["live-boards", "Live Leaderboards"], ["dashboard", "Dashboard"],
    ["ba-home-book", "The Book"], ["ba-insta-home", "Instagram"]];
  var section = null, channel = null;
  function track() {
    if (/admin\.html/.test(location.pathname)) return;           // (your own admin page isn't counted)
    var c = api.client, path = pagePath();
    c.from("page_views").insert({ path: path, visitor: visitor(), device: device(), referrer: referrer() || null,
      user_id: state.user ? state.user.id : null }).then(function () {});
    channel = c.channel("site-presence", { config: { presence: { key: visitor() } } });
    var say = function () {
      if (!channel) return;
      channel.track({ path: path, section: section, title: document.title.replace(/ - Bradley Analytics Software Engine$/, ""),
        user: api.username(), device: device(), at: Date.now() });
    };
    channel.subscribe(function (st) { if (st === "SUBSCRIBED") say(); });
    api.onChange(function () { say(); });
    if (path === "/" && "IntersectionObserver" in window) {
      var seen = {};
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { seen[e.target._baPart] = e.isIntersecting ? e.intersectionRatio : 0; });
        var best = null, r = 0;
        Object.keys(seen).forEach(function (k) { if (seen[k] > r) { r = seen[k]; best = k; } });
        if (best !== section) { section = best; say(); }
      }, { threshold: [0, .25, .5, .75] });
      HOME_PARTS.forEach(function (p) {
        var el = document.getElementById(p[0]) || document.querySelector("." + p[0]);
        if (el) { el._baPart = p[1]; io.observe(el); }
      });
    }
  }
})();
