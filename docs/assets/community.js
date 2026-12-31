/* Community: the feed of posts on the website (community.html) and in the app (its Community tab), and the "post to
   Community" sheet that opens from anywhere (a live game window, a reel just made, the + in the app).

   A post is a take (words), a live game window (its picture), a reel (the video, with a picture of it), a chart from the
   Database (Community Uploads) or a picture from your phone. Anyone can read; posting, liking and commenting need an
   account (assets/account.js). Stored in Supabase: community_posts, community_likes, community_comments, pictures and
   videos in the "community" bucket (supabase/schema-14.sql).

   BACommunity.mount(el)   the feed, with the box to post at the top
   BACommunity.share(o)    the sheet to post something: { kind, title, text, image (Blob or data URL), video (Blob),
                           poster (Blob), game_id, meta } -- inside the app, it opens over the whole app
   BACommunity.refresh()   the feed again (newest first) */
(function () {
  "use strict";
  if (window.BACommunity) return;
  var CSS = "assets/community.css?v=4";
  // (words that open with a quotation mark: the mark hangs outside them)
  function hang(h) { return h.replace(/^\s*(\u201c|&quot;|\u2018)/, '<i class="hq">$1</i>'); }
  function css() { if (!document.querySelector('link[href^="assets/community.css"],link[href^="/assets/community.css"]')) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/" + CSS; document.head.appendChild(l); } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function A() { return window.BAAccount; }
  function client() { var a = A(); return a && a.configured ? a.ready : Promise.reject(new Error("Accounts aren't switched on yet.")); }
  function me() { var a = A(); return a && a.user && a.user(); }
  function ago(t) {
    var s = (Date.now() - new Date(t).getTime()) / 1000;
    if (s < 60) return "now"; if (s < 3600) return Math.floor(s / 60) + "m"; if (s < 86400) return Math.floor(s / 3600) + "h";
    if (s < 604800) return Math.floor(s / 86400) + "d";
    try { return new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }); } catch (e) { return ""; }
  }
  function haptic() { try { var H = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.Haptics; if (H) H.impact({ style: "LIGHT" }); else if (navigator.vibrate) navigator.vibrate(6); } catch (e) {} }
  var KIND = { text: "Take", window: "Live window", reel: "Reel", chart: "Chart", stat: "Stat", image: "Picture" };
  var ICON = {
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.3s-7.6-4.6-9.2-9.4C1.6 7.3 4 4.2 7.3 4.2c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.3 0 5.7 3.1 4.5 6.7-1.6 4.8-9.2 9.4-9.2 9.4z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6a8.3 8.3 0 0 1-12.2 7.3L3.5 20.4l1.6-4.5A8.3 8.3 0 1 1 20.5 11.6z"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.2l7.2 2.6L13 20z"/><path d="m10.2 12.8 4.3-4.3"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
    pic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5.2-5.2L6 19.5"/></svg>',
    person: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6"/></svg>'
  };
  function av(u, size) {
    var pic = u && u.avatar_url;
    return '<span class="cm-av" style="width:' + size + "px;height:" + size + 'px">' + (pic ? '<img alt="" src="' + esc(pic) + '" referrerpolicy="no-referrer">' : ICON.person) + "</span>";
  }
  function userLink(u) {
    var n = u && u.username;
    if (!n) return "<b>Someone</b>";
    return '<a class="cm-user" href="/profile.html?u=' + encodeURIComponent(n) + '">@' + esc(n) + (window.BAVerified ? window.BAVerified.html(n) : "") + "</a>";
  }
  function toast(t) {
    var e = document.createElement("div"); e.className = "cm-toast"; e.innerHTML = t; document.body.appendChild(e);
    setTimeout(function () { e.classList.add("out"); setTimeout(function () { e.remove(); }, 400); }, 2600);
  }
  function friendly(e) {
    var m = String((e && (e.message || e.error_description || e.msg)) || e || "");
    if (/JWT|jwt|auth/i.test(m) && !/lot in the last/.test(m)) return "Please sign in again.";
    return m || "Something went wrong.";
  }

  // ------------------------------------------------------------ uploading a picture or a video
  function toBlob(x) {
    if (!x) return Promise.resolve(null);
    if (x instanceof Blob) return Promise.resolve(x);
    if (typeof x === "string" && /^data:/.test(x)) return fetch(x).then(function (r) { return r.blob(); });
    return Promise.resolve(null);
  }
  function upload(c, uid, blob) {
    if (!blob) return Promise.resolve(null);
    var type = blob.type || "image/png", ext = /mp4/.test(type) ? "mp4" : /webm/.test(type) ? "webm" : /jpe?g/.test(type) ? "jpg" : /webp/.test(type) ? "webp" : /gif/.test(type) ? "gif" : "png";
    var path = uid + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + "." + ext;
    return c.storage.from("community").upload(path, blob, { contentType: type, upsert: false }).then(function (r) {
      if (r.error) throw r.error;
      return c.storage.from("community").getPublicUrl(path).data.publicUrl;
    });
  }
  // a picture from the phone, made smaller first (at most 1600 px wide, JPEG) so it uploads quickly
  function shrink(file) {
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type) || file.size < 700e3) return Promise.resolve(file);
    return new Promise(function (res) {
      var im = new Image(), u = URL.createObjectURL(file);
      im.onload = function () {
        var k = Math.min(1, 1600 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
        cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
        cv.toBlob(function (b) { res(b || file); }, "image/jpeg", 0.86);
      };
      im.onerror = function () { res(file); }; im.src = u;
    });
  }
  function post(o, onStep) {
    return client().then(function (c) {
      var u = me(); if (!u) throw new Error("Sign in to post.");
      onStep && onStep("Uploading…");
      return Promise.all([toBlob(o.image), toBlob(o.video), toBlob(o.poster)]).then(function (b) {
        return Promise.all([upload(c, u.id, b[0] || b[2]), upload(c, u.id, b[1])]);
      }).then(function (urls) {
        onStep && onStep("Posting…");
        var text = String(o.text || "").trim(), name = String(o.title || "").trim() || text.split("\n")[0] || KIND[o.kind] || "Post";
        return c.from("community_posts").insert({ kind: o.kind || "text", name: name.slice(0, 120), description: text ? text.slice(0, 1000) : null,
          image_url: urls[0], video_url: urls[1], game_id: o.game_id ? String(o.game_id).slice(0, 20) : null, meta: o.meta || null,
          source: o.source || (document.documentElement.classList.contains("ba-inapp") || /^\/ba-app/.test(location.pathname) ? "App" : "Website") }).select("id").single();
      }).then(function (r) {
        if (r.error) throw r.error;
        try { if (window.top !== window && window.top.BAApp && window.top.BAApp.posted) window.top.BAApp.posted(); else if (window.BAApp && window.BAApp.posted) window.BAApp.posted(); } catch (e) {}
        feeds.forEach(function (f) { f.reload(); });
        return r.data;
      });
    });
  }

  // ------------------------------------------------------------ the sheet to post something
  function share(o) {
    // inside the app: the sheet opens over the whole app, not inside a frame
    try { if (window.top !== window && window.top.BACommunity && window.top.BACommunity !== window.BACommunity) return window.top.BACommunity.share(o); } catch (e) {}
    css(); o = o || {};
    var sh = document.createElement("div"); sh.className = "cm-shade";
    var blank = !o.video && !o.image;                         // (a new post from scratch: words, and a picture or a video if you like)
    var media = o.video ? '<video class="cm-prev" playsinline muted autoplay loop></video>' : o.image ? '<img class="cm-prev" alt="">' : '<div class="cm-pv"></div>';
    sh.innerHTML = '<div class="cm-sheet" role="dialog" aria-label="Post to Community"><i class="cm-grab"></i>' +
      '<div class="cm-sh-h"><button type="button" class="cm-x">Cancel</button><b>Post to Community</b><button type="button" class="cm-go">Post</button></div>' +
      '<div class="cm-sh-b">' + media + (blank ? "" : '<input class="cm-title" maxlength="120" placeholder="Title" value="' + esc(o.title || "") + '">') +
      '<textarea class="cm-text" rows="' + (blank ? 5 : 3) + '" maxlength="1000" placeholder="' + (blank ? "Share a take, a prediction, a stat…" : "Add a caption…") + '">' + esc(o.text || "") + "</textarea>" +
      (blank ? '<label class="cm-attach" title="Add a picture or a video">' + ICON.pic + '<input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden></label>' : "") +
      '<p class="cm-msg"></p></div></div>';
    document.body.appendChild(sh);
    var urls = [];
    if (o.video) { var v = sh.querySelector("video"); var vu = URL.createObjectURL(o.video); urls.push(vu); v.src = vu; }
    else if (o.image) { var im = sh.querySelector("img.cm-prev"); if (o.image instanceof Blob) { var iu = URL.createObjectURL(o.image); urls.push(iu); im.src = iu; } else im.src = o.image; }
    requestAnimationFrame(function () { sh.classList.add("on"); });
    var close = function () { sh.classList.remove("on"); setTimeout(function () { sh.remove(); urls.forEach(URL.revokeObjectURL); }, 300); };
    sh.addEventListener("click", function (e) { if (e.target === sh || e.target.closest(".cm-x")) close(); });
    var msg = sh.querySelector(".cm-msg"), go = sh.querySelector(".cm-go");
    if (!me()) {
      msg.innerHTML = 'Sign in to post. <a href="/account.html">Sign in or create an account</a>';
      go.disabled = true;
    }
    var picked = null;
    var fin = sh.querySelector(".cm-attach input");
    if (fin) fin.addEventListener("change", function () {
      var f = fin.files && fin.files[0]; if (!f) return;
      if (f.size > 50e6) { msg.textContent = "That file is over 50 MB."; return; }
      picked = f; urls.forEach(URL.revokeObjectURL);
      var u = URL.createObjectURL(f); urls.push(u);
      sh.querySelector(".cm-pv").innerHTML = /^video\//.test(f.type) ? '<video class="cm-prev" src="' + u + '" playsinline muted autoplay loop></video>' : '<img class="cm-prev" alt="" src="' + u + '">';
    });
    if (blank) setTimeout(function () { var t = sh.querySelector(".cm-text"); if (t) t.focus(); }, 350);
    go.addEventListener("click", function () {
      if (go.disabled) return;
      var ti = sh.querySelector(".cm-title"), tx = sh.querySelector(".cm-text").value;
      if (blank && !picked && !tx.trim()) { sh.querySelector(".cm-text").focus(); return; }
      go.disabled = true; haptic();
      var vid = picked && /^video\//.test(picked.type);
      (picked && !vid ? shrink(picked) : Promise.resolve(picked)).then(function (pf) {
        return post({ kind: blank ? (picked ? (vid ? "reel" : "image") : "text") : o.kind, title: ti ? ti.value : "", text: tx,
             image: blank ? (vid ? null : pf) : o.image, video: blank ? (vid ? pf : null) : o.video, poster: o.poster,
             game_id: o.game_id, meta: o.meta }, function (s) { msg.textContent = s; });
      })
        .then(function () { close(); toast("Posted to <b>Community</b>"); })
        .catch(function (e) { msg.textContent = friendly(e); go.disabled = false; });
    });
    return sh;
  }

  // ------------------------------------------------------------ the feed
  var feeds = [];
  function mount(el, opts) {
    css(); opts = opts || {};
    el.classList.add("cm");
    el.innerHTML = '<div class="cm-compose"></div><div class="cm-tabs" role="tablist">' +
      [["", "All"], ["text", "Takes"], ["window", "Live windows"], ["reel", "Reels"], ["chart", "Charts"]].map(function (t, i) {
        return '<button type="button" role="tab" data-k="' + t[0] + '" class="' + (i ? "" : "on") + '">' + t[1] + "</button>"; }).join("") + "</div>" +
      '<div class="cm-list"><p class="cm-note">Loading&hellip;</p></div><button type="button" class="cm-more" hidden>Load more</button>';
    var list = el.querySelector(".cm-list"), more = el.querySelector(".cm-more"), filt = "", items = [], last = null, busy = false;
    var focusId = new URLSearchParams(location.search).get("post");
    function compose() {
      var box = el.querySelector(".cm-compose"), a = A(), u = me();
      if (!a || !a.configured) { box.innerHTML = '<div class="cm-card cm-signin"><b>Community is almost here</b><p>Posting opens once accounts are switched on.</p></div>'; return; }
      if (!u) { box.innerHTML = '<div class="cm-card cm-signin"><b>Join the conversation</b><p>Sign in to post takes, live game windows, reels and charts, and to like and comment.</p><a class="cm-btn" href="/account.html">Sign in</a></div>'; return; }
      var prof = a.profile ? a.profile() : null;
      box.innerHTML = '<div class="cm-card cm-new">' + av({ avatar_url: a.avatar ? a.avatar(prof, u) : "" }, 40) +
        '<div class="cm-new-r"><textarea rows="2" maxlength="1000" placeholder="Share a take, a prediction, a stat…"></textarea><div class="cm-new-b">' +
        '<label class="cm-attach" title="Add a picture or a video">' + ICON.pic + '<input type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden></label>' +
        '<span class="cm-file"></span><button type="button" class="cm-btn cm-post">Post</button></div><p class="cm-msg"></p></div></div>';
      var ta = box.querySelector("textarea"), inp = box.querySelector("input[type=file]"), fileEl = box.querySelector(".cm-file"), file = null, m = box.querySelector(".cm-msg");
      ta.addEventListener("input", function () { ta.style.height = "auto"; ta.style.height = Math.min(220, ta.scrollHeight) + "px"; });
      inp.addEventListener("change", function () {
        file = inp.files && inp.files[0] || null;
        if (file && file.size > 50e6) { m.textContent = "That file is over 50 MB."; file = null; }
        fileEl.textContent = file ? file.name : "";
      });
      box.querySelector(".cm-post").addEventListener("click", function () {
        var b = this, text = ta.value.trim();
        if (!text && !file) { ta.focus(); return; }
        b.disabled = true; haptic();
        var isVid = file && /^video\//.test(file.type);
        (file && !isVid ? shrink(file) : Promise.resolve(file)).then(function (f) {
          return post({ kind: file ? (isVid ? "reel" : "image") : "text", text: text, image: isVid ? null : f, video: isVid ? f : null }, function (s) { m.textContent = s; });
        }).then(function () { ta.value = ""; file = null; inp.value = ""; fileEl.textContent = ""; m.textContent = ""; })
          .catch(function (e) { m.textContent = friendly(e); }).then(function () { b.disabled = false; });
      });
    }
    function card(p) {
      var media = "";
      if (p.video_url) media = '<div class="cm-media"><video src="' + esc(p.video_url) + '"' + (p.image_url ? ' poster="' + esc(p.image_url) + '"' : "") + ' playsinline controls autopictureinpicture preload="metadata"></video></div>';
      else if (p.image_url) media = '<div class="cm-media"><img alt="" loading="lazy" src="' + esc(p.image_url) + '"></div>';
      var showName = p.kind !== "text" || (p.description && p.name && p.description.indexOf(p.name) !== 0);
      return '<article class="cm-card cm-post-c" data-id="' + esc(p.id) + '"><header>' + av(p.user, 36) + '<div class="cm-who">' + userLink(p.user) +
        '<small>' + esc(KIND[p.kind] || "") + " &middot; " + esc(ago(p.created)) + (p.source ? " &middot; " + esc(p.source) : "") + "</small></div>" +
        '<button type="button" class="cm-ic cm-menu" aria-label="More">' + ICON.more + "</button>" + "</header>" +
        (showName ? '<h3 class="cm-name">' + esc(p.name) + "</h3>" : "") + media +
        (p.description ? '<p class="cm-text-b">' + hang(esc(p.description)) + "</p>" : "") +
        '<footer><button type="button" class="cm-ic cm-like' + (p.liked ? " on" : "") + '" aria-label="Like">' + ICON.heart + "<span>" + (p.likes || "") + "</span></button>" +
        '<button type="button" class="cm-ic cm-com" aria-label="Comments">' + ICON.chat + "<span>" + (p.comments || "") + "</span></button>" +
        '<button type="button" class="cm-ic cm-shr" aria-label="Share">' + ICON.send + "</button></footer>" +
        '<div class="cm-thread" hidden></div></article>';
    }
    function draw() {
      var shown = items.filter(function (p) { return !filt || p.kind === filt || (filt === "chart" && p.kind === "stat"); });
      list.innerHTML = shown.length ? shown.map(card).join("") : '<p class="cm-note">' + (items.length ? "Nothing here yet." : "No posts yet. Be the first.") + "</p>";
      if (focusId) { var f = list.querySelector('[data-id="' + focusId + '"]'); if (f) { f.classList.add("focus"); f.scrollIntoView({ block: "center" }); focusId = null; } }
    }
    function load(reset) {
      if (busy) return; busy = true;
      if (reset) { last = null; }
      var a = A();
      if (!a || !a.configured) { list.innerHTML = '<p class="cm-note">The feed opens once accounts are switched on.</p>'; busy = false; return; }
      client().then(function (c) { return c.rpc("community_feed", { before: last, lim: 20, only_user: opts.user || null, one: null }); }).then(function (r) {
        if (r.error) throw r.error;
        var got = r.data || [];
        items = reset ? got : items.concat(got);
        if (got.length) last = got[got.length - 1].created;
        more.hidden = got.length < 20;
        draw();
      }).catch(function (e) { list.innerHTML = '<p class="cm-note">Couldn&rsquo;t load the feed. ' + esc(friendly(e)) + "</p>"; })
        .then(function () { busy = false; });
    }
    more.addEventListener("click", function () { load(false); });
    el.querySelector(".cm-tabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]"); if (!b) return;
      filt = b.getAttribute("data-k"); el.querySelectorAll(".cm-tabs button").forEach(function (x) { x.classList.toggle("on", x === b); }); draw(); haptic();
    });
    function byId(id) { return items.filter(function (p) { return p.id === id; })[0]; }
    // (two quick taps on a post's picture or words: a like, with the heart where you tapped)
    var tapAt = 0, tapOn = null;
    list.addEventListener("click", function (e) {
      var art = e.target.closest(".cm-post-c"); if (!art || e.target.closest("button, a, input, textarea, video, .cm-thread")) return;
      var n = performance.now(); if (tapOn !== art || n - tapAt > 320) { tapOn = art; tapAt = n; return; } tapOn = null;
      var b = art.querySelector(".cm-like"); if (b && !b.classList.contains("on")) b.click(); if (!me()) return;
      var r = art.getBoundingClientRect(), h = document.createElement("i"); h.className = "cm-bigheart"; h.innerHTML = ICON.heart; h.style.left = e.clientX - r.left + "px"; h.style.top = e.clientY - r.top + "px"; art.appendChild(h); setTimeout(function () { h.remove(); }, 750);
    });
    list.addEventListener("click", function (e) {
      var art = e.target.closest(".cm-post-c"); if (!art) return;
      var p = byId(art.getAttribute("data-id")); if (!p) return;
      if (e.target.closest(".cm-like")) {
        if (!me()) { toast('<a href="/account.html">Sign in</a> to like posts'); return; }
        var b = e.target.closest(".cm-like"), was = p.liked;
        p.liked = !was; p.likes = Math.max(0, (p.likes || 0) + (was ? -1 : 1));
        b.classList.toggle("on", p.liked); b.querySelector("span").textContent = p.likes || ""; haptic();
        if (p.liked) { b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); }
        client().then(function (c) {
          return was ? c.from("community_likes").delete().eq("post_id", p.id).eq("user_id", me().id) : c.from("community_likes").insert({ post_id: p.id });
        }).then(function (r) { if (r && r.error) throw r.error; }).catch(function () {
          p.liked = was; p.likes = Math.max(0, (p.likes || 0) + (was ? 1 : -1)); b.classList.toggle("on", was); b.querySelector("span").textContent = p.likes || "";
        });
        return;
      }
      if (e.target.closest(".cm-com")) { thread(art, p); return; }
      if (e.target.closest(".cm-shr")) {
        var url = location.origin + "/community.html?post=" + p.id;
        if (navigator.share) navigator.share({ title: p.name, url: url }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast("Link copied"); });
        return;
      }
      if (e.target.closest(".cm-menu")) {
        if (p.mine) confirmDelete(art); else flagMenu(art, p);
        return;
      }
    });
    // a tap on someone else's post's ... : report it, or block them
    var WHY = ["Spam", "Harassment or hate", "Nudity or violence", "Something else"];
    function report(row) { return client().then(function (c) { return c.from("community_reports").insert(row); }).then(function (r) { if (r.error && r.error.code !== "23505") throw r.error; }); }
    function flagMenu(art, p) {
      var ex = art.querySelector(".cm-del"); if (ex) { ex.remove(); return; }
      if (!me()) { toast('<a href="/account.html">Sign in</a> to report or block'); return; }
      var d = document.createElement("div"), who = p.user && p.user.username; d.className = "cm-del cm-flag";
      d.innerHTML = '<button type="button" class="cm-btn ghost" data-r>Report post</button>' + (who ? '<button type="button" class="cm-btn ghost" data-b>Block @' + esc(who) + "</button>" : "") + '<button type="button" class="cm-btn ghost" data-c>Cancel</button>';
      art.querySelector("header").after(d);
      function away(keep, note) { items = items.filter(keep); draw(); toast(note); }
      d.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-c")) { d.remove(); return; }
        if (b.hasAttribute("data-r")) { d.innerHTML = WHY.map(function (w) { return '<button type="button" class="cm-btn ghost" data-w="' + w + '">' + w + "</button>"; }).join("") + '<button type="button" class="cm-btn ghost" data-c>Cancel</button>'; return; }
        b.disabled = true;
        (b.hasAttribute("data-w") ? report({ post_id: p.id, reason: b.getAttribute("data-w") }).then(function () { away(function (x) { return x.id !== p.id; }, "Reported. You won&rsquo;t see it again"); })
          : client().then(function (c) { return c.rpc("block_user", { u: who }); }).then(function (r) { if (r.error) throw r.error; away(function (x) { return !x.user || x.user.username !== who; }, "Blocked @" + esc(who)); }))
          .catch(function (er) { b.disabled = false; toast(esc(friendly(er))); });
      });
    }
    // a tap on your post's ... : "Delete post", then a second tap to be sure
    function confirmDelete(art) {
      var ex = art.querySelector(".cm-del");
      if (ex) { ex.remove(); return false; }
      var d = document.createElement("div"); d.className = "cm-del";
      d.innerHTML = '<button type="button" class="cm-btn danger">Delete post</button><button type="button" class="cm-btn ghost">Keep</button>';
      art.querySelector("header").after(d);
      d.querySelector(".ghost").addEventListener("click", function () { d.remove(); });
      d.querySelector(".danger").addEventListener("click", function () {
        // (five seconds to change your mind: a ring empties round the count, then it's deleted)
        var id = art.getAttribute("data-id"), left = 5;
        d.innerHTML = '<span class="cm-ring" role="timer"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle class="r" cx="18" cy="18" r="15.5" pathLength="100"/></svg><b>5</b></span><span class="cm-dl">Deleting this post</span><button type="button" class="cm-btn ghost">Undo</button>'; art.classList.add("going");
        var tick = setInterval(function () { if (--left > 0) { d.querySelector("b").textContent = left; return; } clearInterval(tick); wipe(); }, 1000);
        d.querySelector(".ghost").addEventListener("click", function () { clearInterval(tick); art.classList.remove("going"); d.remove(); });
        function wipe() { client().then(function (c) { return c.from("community_posts").delete().eq("id", id); }).then(function (r) {
          if (r.error) throw r.error;
          items = items.filter(function (p) { return p.id !== id; }); art.style.height = art.offsetHeight + "px"; void art.offsetHeight; art.classList.add("gone"); setTimeout(draw, 340); toast("Post deleted");
        }).catch(function (e) { art.classList.remove("going"); d.remove(); toast(esc(friendly(e))); }); }
      });
      return false;
    }
    function thread(art, p) {
      var box = art.querySelector(".cm-thread");
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; box.innerHTML = '<p class="cm-note">Loading&hellip;</p>';
      var paint = function (rows) {
        box.innerHTML = (rows.length ? rows.map(function (m) {
          return '<div class="cm-c" data-cid="' + esc(m.id) + '">' + av(m.user, 26) + '<div><span>' + userLink(m.user) + " " + esc(m.body) + "</span><small>" + esc(ago(m.created)) +
            (m.mine || m.on_mine ? ' &middot; <button type="button" class="cm-cdel">Delete</button>' : "") + (m.mine || !me() ? "" : ' &middot; <button type="button" class="cm-cdel cm-crep">Report</button>' + (m.user && m.user.username ? ' &middot; <button type="button" class="cm-cdel cm-cblk" data-u="' + esc(m.user.username) + '">Block</button>' : "")) + "</small></div></div>";
        }).join("") : '<p class="cm-note">No comments yet.</p>') +
          (me() ? '<form class="cm-reply"><input maxlength="500" placeholder="Add a comment…" enterkeyhint="send"><button type="submit" class="cm-btn">Send</button></form>'
                : '<p class="cm-note"><a href="/account.html">Sign in</a> to comment.</p>');
        var f = box.querySelector(".cm-reply");
        if (f) f.addEventListener("submit", function (e) {
          e.preventDefault(); var inp = f.querySelector("input"), body = inp.value.trim(); if (!body) return;
          inp.disabled = true;
          client().then(function (c) { return c.from("community_comments").insert({ post_id: p.id, body: body }); }).then(function (r) {
            if (r.error) throw r.error;
            p.comments = (p.comments || 0) + 1; art.querySelector(".cm-com span").textContent = p.comments; haptic();
            return get();
          }).catch(function (er) { toast(esc(friendly(er))); inp.disabled = false; });
        });
        box.querySelectorAll(".cm-cdel").forEach(function (b) {
          b.addEventListener("click", function () {
            var cid = b.closest(".cm-c").getAttribute("data-cid");
            if (b.classList.contains("cm-cblk")) { var who = b.getAttribute("data-u"); b.disabled = true; client().then(function (c) { return c.rpc("block_user", { u: who }); }).then(function (r) { if (r.error) throw r.error; items = items.filter(function (x) { return !x.user || x.user.username !== who; }); toast("Blocked @" + esc(who)); if (p.user && p.user.username === who) draw(); else return get(); }).catch(function (er) { b.disabled = false; toast(esc(friendly(er))); }); return; }
            if (b.classList.contains("cm-crep")) { b.disabled = true; report({ comment_id: cid, reason: "Comment" }).then(function () { toast("Reported. You won&rsquo;t see it again"); return get(); }).catch(function (er) { b.disabled = false; toast(esc(friendly(er))); }); return; }
            client().then(function (c) { return c.from("community_comments").delete().eq("id", cid); }).then(function () {
              p.comments = Math.max(0, (p.comments || 1) - 1); art.querySelector(".cm-com span").textContent = p.comments || ""; return get();
            });
          });
        });
      };
      var get = function () { return client().then(function (c) { return c.rpc("community_thread", { post: p.id }); }).then(function (r) { paint((r && r.data) || []); }).catch(function () { box.innerHTML = '<p class="cm-note">Couldn&rsquo;t load the comments.</p>'; }); };
      get();
    }
    var f = { reload: function () { load(true); } };
    feeds.push(f);
    function start() {
      var a = A();
      if (a && a.onChange) { var lastU; a.onChange(function (st) { var id = st && st.user && st.user.id || ""; if (id !== lastU) { lastU = id; compose(); load(true); } }); }
      else { compose(); load(true); }
    }
    // (the accounts script loads after this one on the page)
    if (!A() && document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
    return f;
  }

  window.BACommunity = { mount: mount, share: share, post: post, refresh: function () { feeds.forEach(function (f) { f.reload(); }); } };
})();
