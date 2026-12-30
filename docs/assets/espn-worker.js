/* A game's summary from ESPN's public feed is about two million characters: reading it on the page itself froze scrolling
   for a moment at every play. It's fetched and read here, off the page, and only the parts the live windows and Bradley
   Radio use are handed over. */
self.onmessage = function (e) {
  var m = e.data, KEEP = ["header", "boxscore", "plays", "injuries", "situation", "winprobability"];
  fetch(m.url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (s) {
    var o = {};
    KEEP.forEach(function (k) { if (s[k] !== undefined) o[k] = s[k]; });
    (o.plays || []).forEach(function (p) {
      (p.participants || []).forEach(function (q) { if (q.athlete) q.athlete = { id: q.athlete.id }; });
      if (p.team) p.team = { id: p.team.id };
      delete p.wallclock; delete p.sequenceNumber;
    });
    self.postMessage({ id: m.id, s: o });
  }).catch(function (err) { self.postMessage({ id: m.id, e: String(err && err.message || err) }); });
};
