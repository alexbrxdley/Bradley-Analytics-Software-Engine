/* Every drop-down in the dashboard that lists players or teams shows each one's picture beside the name (the player's
   photo, the team's logo). The names are matched to /db/index.json, the list of every player and team; a row that isn't
   a player or a team stays as it is. The long lists reuse their rows while you scroll, so a row is looked at again
   whenever its words change. */
(function () {
  "use strict";
  var map = null, asked = null;
  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function load() {
    return asked || (asked = fetch("/db/index.json").then(function (r) { return r.json(); }).then(function (d) {
      map = {}; (d.p || []).slice().sort(function (a, b) { return a[4] - b[4]; }).forEach(function (x) { map[norm(x[1])] = "https://cdn.nba.com/headshots/nba/latest/260x190/" + x[0] + ".png"; });
      (d.t || []).forEach(function (x) { map[norm(x[1])] = (window.BALogos && BALogos.id(x[0])) || "https://cdn.nba.com/logos/nba/" + x[0] + "/global/L/logo.svg"; });
    }).catch(function () { asked = null; }));
  }
  function dress(o) {
    var img = o.querySelector("img.rowpic"), t = norm(o.textContent), u = map[t];
    if (o.__rp === t && !!img === !!u) return; o.__rp = t;
    if (!u) { if (img) img.remove(); return; }
    if (!img) { img = new Image(); img.className = "rowpic"; img.alt = ""; img.decoding = "async"; img.onerror = function () { img.style.visibility = "hidden"; }; o.insertBefore(img, o.firstChild); }
    img.style.visibility = ""; img.classList.toggle("logo", /logos/i.test(u)); if (img.src !== u) img.src = u;
  }
  var due = 0;
  function look() { due = 0; var L = document.querySelectorAll('[role="listbox"] [role="option"], [data-testid="stSelectboxVirtualDropdown"] [role="option"]'); if (!L.length) return;
    if (!map) { load().then(function () { if (map) look(); }); return; } L.forEach(dress); }
  new MutationObserver(function () { if (!due) due = requestAnimationFrame(look); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
})();
