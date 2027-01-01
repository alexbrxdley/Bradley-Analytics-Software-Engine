/* A game's summary from ESPN's public feed is about two million characters: reading it on the page itself froze scrolling
   for a moment at every play. It's fetched and read here, off the page, and only the parts the live windows and Bradley
   Radio use are handed over. A game that's over never changes, so its parts are kept in this browser and come up at once
   the next time (the windows open on last night's games most of the day). */
var KEEP = ["header", "boxscore", "plays", "injuries", "situation", "winprobability"], SHELF = "ba-games-3", MOST = 40;
function key(url) { return self.location.origin + "/__game/" + encodeURIComponent((/event=(\d+)/.exec(url) || ["", url])[1]); }
function shelf() { return self.caches ? caches.open(SHELF) : Promise.reject(new Error("no shelf")); }
function keep(url, o) {
  try {
    var c = ((o.header || {}).competitions || [])[0] || {}, st = ((c.status || {}).type || {}).state;
    if (st !== "post" || !(Date.now() - Date.parse(c.date) > 6 * 3600000) || !(o.plays || []).length) return;     // (the last corrections come within a few hours)
    shelf().then(function (s) {
      return s.put(key(url), new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } })).then(function () { return s.keys(); })
        .then(function (k) { return Promise.all(k.slice(0, Math.max(0, k.length - MOST)).map(function (x) { return s.delete(x); })); });
    }).catch(function () {});
  } catch (e) {}
}
function read(url) {
  return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (s) {
    var o = {};
    KEEP.forEach(function (k) { if (s[k] !== undefined) o[k] = s[k]; });
    (o.plays || []).forEach(function (p) {
      (p.participants || []).forEach(function (q) { if (q.athlete) q.athlete = { id: q.athlete.id }; });
      if (p.team) p.team = { id: p.team.id };
      if (!p.scoringPlay) delete p.wallclock; delete p.sequenceNumber;       // (a basket keeps its time of day: that's how a posted highlight finds its play)
    });
    keep(url, o);
    return o;
  });
}
self.onmessage = function (e) {
  var m = e.data;
  shelf().then(function (s) { return s.match(key(m.url)); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; })
    .then(function (o) { return o || read(m.url); })
    .then(function (o) { self.postMessage({ id: m.id, s: o }); }, function (err) { self.postMessage({ id: m.id, e: String(err && err.message || err) }); });
};
