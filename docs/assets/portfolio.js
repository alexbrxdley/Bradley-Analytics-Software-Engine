/* The Portfolio's folders (docs/_data/portfolio.yml): a carousel with depth of paper folders with handwritten titles.
   Opening one lifts its flap and slides the paper out, then shows the piece its own way: a Google Slides deck as a book
   you page through (the same one as the Bradley Analytics Book), a PDF, a video, pictures, or a link. */
(function () {
  "use strict";
  var box = document.getElementById("folders"); if (!box) return;
  var L = []; try { L = JSON.parse(document.getElementById("folders-data").textContent) || []; } catch (e) {}
  var calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function file(u) { u = String(u || ""); return !u || /^(https?:)?\/\//.test(u) || u[0] === "/" ? u : "assets/portfolio/" + encodeURIComponent(u); }
  function safe(c, d) { return /^#[0-9a-f]{3,8}$/i.test(c || "") ? c : d; }
  box.innerHTML = L.map(function (x) {
    return '<button type="button" class="fo" style="--fc:' + safe(x.color, "#C9973B") + ";--ink:" + safe(x.ink, "#1f2a44") + '" aria-label="' + esc(x.title) + '"><span class="fo-b"></span><span class="fo-p p2"></span><span class="fo-p p1"' + (x.image ? ' style="background-image:url(&quot;' + esc(file(x.image)) + '&quot;)"' : "") + '></span>' +
      '<span class="fo-f"><span class="fo-l">' + esc(x.title) + (x.note ? "<small>" + esc(x.note) + "</small>" : "") + "</span>" + ((x.type || "soon") === "soon" ? '<span class="fo-s">Coming soon</span>' : "") + "</span></button>";
  }).join("");
  window.BADepth(box, { onOpen: function (c, i) { c.classList.add("open"); setTimeout(function () { show(L[i], c); }, calm ? 0 : 430); } });
  function deckOf(u) { var m = /presentation\/d\/([\w-]+)/.exec(u || ""); return m ? m[1] : ""; }
  function yt(u) { var m = /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/.exec(u || ""); return m ? m[1] : ""; }
  function show(x, card) {
    var v = document.createElement("div"), t = x.type || "soon", u = file(x.link); v.className = "fo-v"; v.setAttribute("role", "dialog"); v.setAttribute("aria-label", x.title);
    if (t === "link" && u) { window.open(u, "_blank", "noopener"); setTimeout(function () { card.classList.remove("open"); }, 500); return; }
    v.innerHTML = '<div class="fo-vh"><b>' + esc(x.title) + "</b>" + (u && t !== "images" ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">Open in a new tab</a>' : "") + '<button type="button" class="fo-vx" aria-label="Close">&times;</button></div><div class="fo-vb"></div>';
    var b = v.querySelector(".fo-vb"), id = deckOf(x.link), y = yt(x.link);
    if (t === "slides" && id) {
      var plain = function () { b.innerHTML = '<iframe class="wide" allowfullscreen title="' + esc(x.title) + '" src="https://docs.google.com/presentation/d/' + id + '/embed?start=false&loop=false&rm=minimal"></iframe>'; };
      fetch("data/decks/" + id + ".json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
        b.style.setProperty("--pr", d.ratio || 1.777);
        b.innerHTML = '<div class="pf-book" data-deck="' + id + '" data-json="data/decks/' + id + '.json" data-still="1"><div class="pf-book-stage"><img class="pf-shot a" alt="" decoding="async"><img class="pf-shot b" alt="" decoding="async"><iframe title="' + esc(x.title) + '" loading="lazy" data-src="https://docs.google.com/presentation/d/' + id + '/embed?start=false&amp;loop=false&amp;rm=minimal"></iframe></div>' +
          '<div class="pf-book-bar"><button type="button" class="pf-bk" data-step="-1" aria-label="Previous page">&lsaquo;</button><div class="pf-strip" role="listbox" aria-label="Pages"></div><button type="button" class="pf-bk" data-step="1" aria-label="Next page">&rsaquo;</button></div><div class="pf-book-meta"><span class="pf-count">Page <b class="pf-cur">1</b> of <span class="pf-total"></span></span></div></div>';
        window.BABook(b.firstChild);
      }).catch(plain);
    } else if (t === "pdf" && u) b.innerHTML = '<iframe title="' + esc(x.title) + '" src="' + esc(u) + '#view=FitH"></iframe>';
    else if (t === "video" && y) b.innerHTML = '<iframe class="wide" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="' + esc(x.title) + '" src="https://www.youtube-nocookie.com/embed/' + y + '?rel=0"></iframe>';
    else if (t === "video" && u) b.innerHTML = '<video controls playsinline src="' + esc(u) + '"></video>';
    else if (t === "images") b.innerHTML = (x.images || []).map(function (s) { return '<img loading="lazy" alt="" src="' + esc(file(s)) + '">'; }).join("");
    else b.innerHTML = '<div class="fo-soon">' + esc(x.title) + "<br>is on its way.</div>";
    document.body.appendChild(v); document.body.style.overflow = "hidden"; void v.offsetWidth; v.classList.add("on"); v.querySelector(".fo-vx").focus();
    var close = function () { v.classList.remove("on"); document.body.style.overflow = ""; removeEventListener("keydown", key); setTimeout(function () { v.remove(); }, 300); card.classList.remove("open"); card.focus({ preventScroll: true }); }, key = function (e) { if (e.key === "Escape") close(); };
    v.querySelector(".fo-vx").addEventListener("click", close); addEventListener("keydown", key);
  }
})();
