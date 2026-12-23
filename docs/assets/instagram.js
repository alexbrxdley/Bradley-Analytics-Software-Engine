/* The @bradleyanalytics Instagram profile and latest posts, in the site's own dark style.

   The posts come live from Instagram itself, through the site's server (/ig/feed, worker/src/instagram.js): exactly
   the newest posts on the profile, 9 (or the last 6 if there aren't 9), reels as small videos that play by themselves
   while they're on screen (muted; the mouse over one, or a tap on a phone, shows its sound and open buttons).
   If the site's server can't be reached, Behold's copy (behold_feed_id in _config.yml, the latest 6) is used; if that
   fails too, a link card to the profile.

   Markup: <div class="ba-insta" data-feed="BEHOLD_FEED_ID" data-count="9"></div> */
(function () {
  // a post's corner mark (video, several photos): a small shiny-silver icon
  var IGN = 0;
  function igIcon(d) {
    var id = "igsi" + (++IGN);
    return '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" style="display:block;filter:drop-shadow(0 1px 3px rgba(0,0,0,.8))">' + 
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".38" stop-color="#d9dde2"/>' +
      '<stop offset=".55" stop-color="#9aa1aa"/><stop offset=".8" stop-color="#eef1f4"/><stop offset="1" stop-color="#b9bec5"/></linearGradient></defs><path fill="url(#' + id + ')" d="' + d + '"/></svg>';
  }
  "use strict";
  var PROFILE = "https://www.instagram.com/bradleyanalytics/";
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function k(n) { n = +n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(n); }
  var IG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="1.8"/>' +
    '<circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.8"/><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/></svg>';
  var MUTED = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M17 9l4 6M21 9l-4 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  var SOUND = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  (function () {
    var st = document.createElement("style");
    st.textContent = ".ig-post{position:relative}.ig-post video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;background:#0b0b0b}" +
      ".ig-ctl{position:absolute;left:8px;right:8px;bottom:8px;display:flex;justify-content:space-between;gap:6px;opacity:0;transition:opacity .18s;pointer-events:none}" +
      ".ig-post:hover .ig-ctl,.ig-post.show .ig-ctl{opacity:1;pointer-events:auto}" +
      ".ig-ctl button,.ig-ctl span{display:inline-flex;align-items:center;gap:5px;padding:6px 9px;border:0;border-radius:999px;background:rgba(0,0,0,.66);color:#fff;" +
      "font:700 11px/1 Helvetica Neue,Helvetica,Arial,sans-serif;cursor:pointer}";
    (document.head || document.documentElement).appendChild(st);
  })();
  function fallback(box) {
    box.innerHTML = '<a class="ig-card ig-fallback" href="' + PROFILE + '" target="_blank" rel="noopener">' +
      '<span class="ig-avatar"><img src="assets/footer-icon.png?v=2" alt=""></span>' +
      '<span class="ig-who"><b>@bradleyanalytics</b><span>Bradley Analytics on Instagram</span></span>' +
      '<span class="ig-follow">' + IG + "Follow</span></a>";
  }
  // Instagram's own feed (via /ig/feed) and Behold's, in one shape
  function fromServer(d) {
    return { username: d.username, followers: d.followers, follows: d.follows, count: d.posts_count, picture: d.picture,
      posts: (d.posts || []).map(function (p) { return { id: p.id, video: p.type === "VIDEO", many: p.type === "CAROUSEL_ALBUM", src: p.url, img: p.thumb || p.url, link: p.permalink, caption: p.caption }; }) };
  }
  function fromBehold(d) {
    return { username: d.username, followers: d.followersCount, follows: d.followsCount, count: d.postsCount, picture: d.profilePictureUrl,
      posts: (d.posts || []).map(function (p) {
        var sz = p.sizes || {};
        return { id: p.id, video: p.mediaType === "VIDEO" || p.isReel, many: p.mediaType === "CAROUSEL_ALBUM", src: p.mediaUrl,
          img: (sz.medium && sz.medium.mediaUrl) || p.thumbnailUrl || p.mediaUrl, link: p.permalink, caption: p.prunedCaption || p.caption };
      }) };
  }
  function render(box, d, want) {
    var posts = d.posts.slice(0, d.posts.length >= want ? want : Math.min(6, d.posts.length));
    var head = '<a class="ig-card" href="' + PROFILE + '" target="_blank" rel="noopener">' +
      '<span class="ig-avatar"><img src="' + esc(d.picture || "assets/footer-icon.png?v=2") + '" alt=""></span>' +
      '<span class="ig-who"><b>@' + esc(d.username || "bradleyanalytics") + "</b><span>" +
      (d.followers != null ? (d.count != null ? "<i>" + k(d.count) + "</i> posts &nbsp; " : "") + "<i>" + k(d.followers) + "</i> followers &nbsp; <i>" + k(d.follows) + "</i> following"
        : "Bradley Analytics on Instagram") + "</span></span>" +
      '<span class="ig-follow">' + IG + "Follow</span></a>";
    var grid = posts.map(function (p) {
      var cap = esc((p.caption || "Instagram post").slice(0, 140));
      if (p.video && p.src) {
        return '<div class="ig-post ig-reel" title="' + cap + '"><img loading="lazy" src="' + esc(p.img || "") + '" alt="' + cap + '">' +
          '<video muted playsinline loop preload="none" data-src="' + esc(p.src) + '"' + (p.img ? ' poster="' + esc(p.img) + '"' : "") + "></video>" +
          '<div class="ig-ctl"><button type="button" class="ig-snd" aria-label="Sound">' + MUTED + "</button>" +
          '<a class="ig-open" href="' + esc(p.link || PROFILE) + '" target="_blank" rel="noopener"><span>' + IG + "Open</span></a></div></div>";
      }
      return '<a class="ig-post" href="' + esc(p.link || PROFILE) + '" target="_blank" rel="noopener" title="' + cap + '">' +
        '<img loading="lazy" src="' + esc(p.img || "") + '" alt="' + cap + '">' +
        (p.video ? '<span class="ig-kind" aria-label="Video">' + igIcon("M7 5v14l12-7z") + "</span>" : p.many ? '<span class="ig-kind" aria-label="Several photos">' +
          igIcon("M8 3h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v11h11V5zM3 8h1v12h12v1a1 1 0 0 1-1 1H4a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z") + "</span>" : "") + "</a>";
    }).join("");
    box.innerHTML = head + (grid ? '<div class="ig-grid">' + grid + "</div>" : "") +
      '<a class="ig-more" href="' + PROFILE + '" target="_blank" rel="noopener">@bradleyanalytics Instagram</a>';
    reels(box);
  }
  // reels: play (muted) while on screen, pause off screen; sound and open buttons on hover / tap
  function reels(box) {
    var vids = box.querySelectorAll(".ig-reel video");
    if (!vids.length) return;
    var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting && e.intersectionRatio > 0.5) { if (!v.src) v.src = v.getAttribute("data-src"); var p = v.play(); if (p && p.catch) p.catch(function () {}); }
        else if (!v.paused) v.pause();
      });
    }, { threshold: [0, 0.5, 1] }) : null;
    vids.forEach(function (v) {
      var post = v.parentNode, snd = post.querySelector(".ig-snd");
      if (io) io.observe(v); else { v.src = v.getAttribute("data-src"); v.play().catch(function () {}); }
      v.addEventListener("playing", function () { post.classList.add("playing"); });
      snd.addEventListener("click", function (e) {
        e.stopPropagation();
        v.muted = !v.muted; snd.innerHTML = v.muted ? MUTED : SOUND;
        if (!v.muted) box.querySelectorAll(".ig-reel video").forEach(function (o) { if (o !== v && !o.muted) { o.muted = true; o.parentNode.querySelector(".ig-snd").innerHTML = MUTED; } });
        v.play().catch(function () {});
      });
      post.addEventListener("click", function (e) {                    // a phone: a tap shows the buttons for a moment
        if (e.target.closest(".ig-ctl")) return;
        post.classList.add("show"); clearTimeout(post._t); post._t = setTimeout(function () { post.classList.remove("show"); }, 2600);
      });
    });
  }
  function mount(box) {
    var feed = (box.getAttribute("data-feed") || "").trim(), count = parseInt(box.getAttribute("data-count"), 10) || 9;
    var behold = function () {
      if (!feed) throw new Error("no feed");
      return fetch("https://feeds.behold.so/" + encodeURIComponent(feed)).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(fromBehold);
    };
    fetch("/ig/feed").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (d) {
      if (!d.posts || !d.posts.length) throw new Error("empty");
      return fromServer(d);
    }).catch(behold).then(function (d) {
      if (!d || !d.posts.length) { fallback(box); return; }
      render(box, d, count);
    }).catch(function () { fallback(box); });
  }
  function go() { Array.prototype.forEach.call(document.querySelectorAll(".ba-insta"), mount); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
