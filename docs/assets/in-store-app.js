/* Only inside the App Store / Google Play app (app-native/ adds "BradleyAnalyticsApp" to the browser's name); on the
   website this file does nothing.

   Team logos and player photos belong to the NBA and its teams, and Apple and Google turn down apps that show them without
   permission. So in the app each team is its colour and letters, and each player a plain portrait with their initials.
   On since Dec 31, 2026: the real team logos. To show the real player photos too (or to put the plain ones back): true or
   false on the SHOW_ line below. No new build. */
(function () {
  "use strict";
  var SHOW_LOGOS = true, SHOW_PHOTOS = false;
  if (!/BradleyAnalyticsApp/.test(navigator.userAgent) && !/[?&]storelook=1/.test(location.search)) return;
  window.BA_STORE_APP = true;
  document.documentElement.classList.add("ba-store");
  // sign-in with Google can't run inside an app's own window (Google refuses it): email or @username and a password there
  var css = document.createElement("style"); css.textContent = "html.ba-store .acct-gbox,html.ba-store .acct-or,html.ba-store .acct-google{display:none!important}";
  (document.head || document.documentElement).appendChild(css);
  if (SHOW_LOGOS && SHOW_PHOTOS) return;
  var T = "atl37ATLC8102E bos38BOS007A33 bkn51BKN2B2B2B cha66CHA1D1160 chi41CHICE1141 cle39CLE860038 dal42DAL00538C den43DEN0E2240 det65DETC8102E gs44GSW1D428A hou45HOUCE1141 ind54IND002D62 lac46LAC1D428A lal47LAL552583 mem63MEM5D76A9 mia48MIA98002E mil49MIL00471B min50MIN0C2340 no40NOP0C2340 ny52NYK006BB6 okc60OKC007AC1 orl53ORL0077C0 phi55PHI006BB6 phx56PHX1D1160 por57PORE03A3E sac58SAC5A2D81 sa59SAS3A3F45 tor61TORCE1141 utah62UTA002B5C wsh64WAS002B5C".split(" ");
  var by = {}, C = {}, FACE = "";
  T.forEach(function (x) { var m = /^([a-z]+)(\d\d)([A-Z]{3})(.{6})$/.exec(x), t = { a: m[3], c: "#" + m[4] }; by[m[1]] = t; by[m[3].toLowerCase()] = t; by["16106127" + m[2]] = t; });
  function uri(s) { return "data:image/svg+xml," + encodeURIComponent(s); }
  function badge(t) {
    var k = t ? t.a : "NBA"; if (C[k]) return C[k];
    return (C[k] = uri('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="' + (t ? t.c : "#2A2724") + '" stroke="#fff" stroke-opacity=".85" stroke-width="3.5"/><text x="50" y="61" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-weight="800" font-size="31" fill="#fff">' + (t ? k : "") + "</text></svg>"));
  }
  function face(name) {
    var ini = String(name || "").replace(/[^\p{L} .'-]/gu, "").trim().split(/\s+/).filter(Boolean); ini = ini.length > 1 ? ini[0][0] + ini[ini.length - 1][0] : "";
    if (!ini && FACE) return FACE;
    var s = uri('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="190" viewBox="0 0 260 190">' + (ini ? '<circle cx="130" cy="98" r="78" fill="#2F2B27"/><text x="130" y="122" text-anchor="middle" font-family="Helvetica Neue,Arial,sans-serif" font-weight="800" font-size="66" fill="#F1E7CF">' + ini.toUpperCase() + "</text>"
      : '<circle cx="130" cy="78" r="38" fill="#8D877D"/><path d="M48 190c4-46 38-66 82-66s78 20 82 66z" fill="#8D877D"/>') + "</svg>");
    if (!ini) FACE = s; return s;
  }
  // a picture's address -> what the app shows instead (the same address when it's nobody's logo or photo)
  function swap(u, name) {
    u = String(u == null ? "" : u); if (!u || u.slice(0, 5) === "data:" || u.slice(0, 5) === "blob:") return u;
    var d = u; try { d = decodeURIComponent(u); } catch (e) {}
    if (/headshots?\//i.test(d)) return SHOW_PHOTOS ? u : face(name);
    if (SHOW_LOGOS) return u;
    if (/Boston-Celtics/i.test(d)) return badge(by.bos);
    if (/new-jersey-nets/i.test(d)) return badge({ a: "NJN", c: "#002A60" });
    var m = /teamlogos\/nba\/\d+(?:-dark)?\/(?:scoreboard\/)?([a-z]+)\./i.exec(d); if (m) return badge(by[m[1].toLowerCase()]);
    m = /cdn\.nba\.com\/logos\/(?:nba\/)?(\d{10})?/i.exec(d); if (m) return badge(by[m[1]]);
    if (/teamlogos\/|2kratings\.com|\/logos\/nba/i.test(d)) return badge(null);
    return u;
  }
  window.BAStoreSwap = swap;
  var L = window.BALogos;
  if (L) { var tri = L.tri, id = L.id; L.tri = function (t) { return swap(tri(t)); }; L.id = function (i) { return swap(id(i)); }; }
  var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src"), set = Element.prototype.setAttribute, setNS = Element.prototype.setAttributeNS;
  Object.defineProperty(HTMLImageElement.prototype, "src", { configurable: true, enumerable: true, get: d.get, set: function (v) { d.set.call(this, swap(v, this.alt)); } });
  function val(el, n, v) { return n === "src" && el.tagName === "IMG" ? swap(v, el.getAttribute("alt")) : /^(xlink:)?href$/.test(n) && el.tagName === "image" ? swap(v) : v; }
  Element.prototype.setAttribute = function (n, v) { return set.call(this, n, val(this, n, v)); };
  Element.prototype.setAttributeNS = function (ns, n, v) { return setNS.call(this, ns, n, val(this, n, v)); };
  function fix(el) {
    if (el.tagName === "IMG") { var s = el.getAttribute("src"), t = swap(s, el.getAttribute("alt") || el.title); if (s && t !== s) set.call(el, "src", t); if (el.hasAttribute("srcset") && swap(el.getAttribute("srcset")) !== el.getAttribute("srcset")) el.removeAttribute("srcset"); }
    else if (el.tagName === "image") ["href", "xlink:href"].forEach(function (n) { var v = el.getAttribute(n), w = v && swap(v); if (v && w !== v) set.call(el, n, w); });
    var st = el.getAttribute && el.getAttribute("style");
    if (st && /url\(/.test(st)) { var o = st.replace(/url\((["']?)(.*?)\1\)/g, function (a, q, u) { var w = swap(u); return w === u ? a : 'url("' + w + '")'; }); if (o !== st) set.call(el, "style", o); }
  }
  function all(n) { if (n.nodeType !== 1) return; fix(n); n.querySelectorAll("img,image,[style*='url(']").forEach(fix); }
  new MutationObserver(function (l) { l.forEach(function (m) { if (m.type === "attributes") fix(m.target); else m.addedNodes.forEach(all); }); })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "href", "style"] });
  if (document.body) all(document.body);
})();
