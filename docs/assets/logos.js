/* One logo for each team, everywhere: the same ones as Search by Team in the dashboard (streamlit/teams.py,
   TEAM_LOGO_SOURCE): ESPN's, and for the Celtics 2kratings' current logo (the copy kept on this site).
   BALogos.tri("GSW"), BALogos.id(1610612744): the picture's address, "" for a team that isn't one of today's thirty. */
(function () {
  "use strict";
  if (window.BALogos) return;
  var T = "ATL37atl BOS38bos BKN51bkn CHA66cha CHI41chi CLE39cle DAL42dal DEN43den DET65det GSW44gs HOU45hou IND54ind LAC46lac LAL47lal MEM63mem MIA48mia MIL49mil MIN50min NOP40no NYK52ny OKC60okc ORL53orl PHI55phi PHX56phx POR57por SAC58sac SAS59sa TOR61tor UTA62utah WAS64wsh".split(" ");
  var A = { GS: "GSW", NY: "NYK", SA: "SAS", NO: "NOP", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BRK: "BKN", CHO: "CHA" }, byTri = {}, byId = {};
  T.forEach(function (x) { var t = x.slice(0, 3), u = t === "BOS" ? "/assets/logos/Boston-Celtics-Current-Logo.svg" : "https://a.espncdn.com/i/teamlogos/nba/500/" + x.slice(5) + ".png"; byTri[t] = u; byId["16106127" + x.slice(3, 5)] = u; });
  window.BALogos = { tri: function (t) { t = String(t || "").toUpperCase(); return byTri[A[t] || t] || ""; }, id: function (i) { return byId[String(i)] || ""; } };
})();
