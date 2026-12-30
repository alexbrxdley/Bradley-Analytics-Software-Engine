/* The dashboard page's half of the Python dashboard: sends each interaction to the Python side (app.py running in a
   Web Worker, worker.js) and draws the elements that come back with st.js -- Streamlit's own markup. */
(function () {
  "use strict";
  var BA = window.BADash;
  var DEV = /[?&]dev=1\b/.test(location.search);

  // ------------------------------------------------------------------ the Python side: a Web Worker (or the test server)
  var backend = (function () {
    var handlers = {}, worker = null, ready = null;
    if (!DEV) {
      worker = new Worker("worker.js?v=" + (window.BA_DASH_VERSION || "1") + (/[?&]db=/.test(location.search) ? "&nowarm=1" : ""), { type: "module" });
      ready = new Promise(function (res, rej) { handlers.__ready = res; handlers.__fail = rej; });
      worker.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "ready") { handlers.__ready(); return; }
        if (m.type === "boot-error") { handlers.__fail(new Error(m.error)); return; }
        if (m.type === "progress") { if (BA.onBootProgress) BA.onBootProgress(m); return; }
        var h = handlers[m.run]; if (!h) return;
        if (m.type === "batch") h.batch(JSON.parse(m.json));
        else if (m.type === "done") { delete handlers[m.run]; h.done(m.superseded ? null : m.error); }
      };
    } else ready = Promise.resolve();
    var seq = 0;
    return {
      ready: ready,
      run: function (request, onBatch) {
        var id = ++seq;
        request.run = id;
        if (DEV) {
          return fetch("/__dev/run", { method: "POST", body: JSON.stringify(request) }).then(function (r) { return r.json(); }).then(function (r) {
            (r.batches || []).forEach(function (b) { onBatch(b); });
            if (r.error) throw new Error(r.error);
          });
        }
        return ready.then(function () {
          return new Promise(function (res, rej) {
            handlers[id] = { batch: onBatch, done: function (err) { if (err) rej(new Error(err)); else res(); } };
            worker.postMessage({ type: "run", run: id, json: JSON.stringify(request) });
          });
        });
      }
    };
  })();
  BA.backend = backend;

  // ------------------------------------------------------------------ binary payloads -> blob URLs (kept while unchanged)
  var blobs = {};
  function b64bytes(b64) { var s = atob(b64), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  function blobUrl(p) {
    if (!p) return "";
    if (p.url) { if (p.sig) blobs[p.sig] = p.url; return p.url; }
    var sig = p.sig || (p.b64.length + ":" + p.b64.slice(0, 64) + p.b64.slice(-64));
    if (!blobs[sig] && p.b64) blobs[sig] = URL.createObjectURL(new Blob([b64bytes(p.b64)], { type: p.mime || "application/octet-stream" }));
    return blobs[sig] || "";
  }
  BA.blobUrl = blobUrl;

  // ------------------------------------------------------------------ dates on sliders
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function ordinalToDate(n) { return new Date(Date.UTC(1, 0, 1) + (Math.round(n) - 1) * 86400000); }   // Python date.toordinal()
  function fmtMoment(fmt, d) {
    var map = { YYYY: d.getUTCFullYear(), MMM: MON[d.getUTCMonth()], MM: ("0" + (d.getUTCMonth() + 1)).slice(-2), DD: ("0" + d.getUTCDate()).slice(-2), D: d.getUTCDate(), M: d.getUTCMonth() + 1 };
    return fmt.replace(/YYYY|MMM|MM|DD|D|M/g, function (t) { return map[t]; });
  }
  function sliderText(o) {
    if (o.date_kind === "date") { var f = o.format || "YYYY-MM-DD"; return function (n) { return fmtMoment(f, ordinalToDate(n)); }; }
    if (o.date_kind === "datetime") { var f2 = o.format || "YYYY-MM-DD"; return function (n) { return fmtMoment(f2, new Date(n * 1000)); }; }
    return null;
  }

  // ------------------------------------------------------------------ one run: request -> elements on the page
  var pending = {};        // widget id -> its new value (JS form), since the last run
  var started = false;
  function indexOpts(labels) { var o = []; for (var i = 0; i < labels.length; i++) o.push(i); return o; }

  var texts = {};                                   // long texts by name (sent once, then by name only)
  function apply(app, ctx, d) {
    var op = d.op;
    ["body", "srcdoc"].forEach(function (f) { var r = d[f + "_ref"]; if (!r) return; if (d[f] === null || d[f] === undefined) d[f] = texts[r] || ""; else texts[r] = d[f]; });
    if (op === "rerun") { app._seen = {}; app._w = {}; app._empties = []; ctx.reset(); return; }
    if (op === "query_params") {
      try { var u = new URL(location.href), keep = u.searchParams.get("dev"); u.search = ""; if (keep) u.searchParams.set("dev", keep);
        Object.keys(d.params).forEach(function (k) { [].concat(d.params[k]).forEach(function (v) { u.searchParams.append(k, v); }); });
        history.replaceState(history.state, "", u.pathname + u.search + u.hash); } catch (e) {}
      return;
    }
    if (op === "toast") return;
    if (op === "post") {
      // the Sourced Data bar's pick: kept for every dashboard window on the site (the home page's and the Database page's)
      if (d.data && d.data.type === "ba-src") { if (BA.setSource) BA.setSource(d.data.id); return; }
      // your profiles, kept in this browser (for the account they belong to): the Sourced Data bar has them at once
      // on the next page
      if (d.data && d.data.type === "ba-profiles") {
        try { var pc0 = BA.pageContext ? BA.pageContext() : {}; localStorage.setItem("ba:profiles", JSON.stringify({ user: pc0.auth && pc0.auth.user_id || null, list: d.data.list || [] })); } catch (e) {}
        return;
      }
      // signed in, but your profiles couldn't be read this run (the sign-in was still being refreshed): run again shortly,
      // so the Sourced Data bar fills in without a click
      if (d.data && d.data.type === "ba-retry") {
        BA._retries = (BA._retries || 0) + 1;
        if (BA._retries <= 6) setTimeout(function () { if (BA._app) BA._app.rerun(); }, 900 * BA._retries);
        return;
      }
      try { if (window.parent !== window) window.parent.postMessage(d.data, location.origin); } catch (e) {} return;
    }
    if (op === "clear") { var cc = ctx.get(d.parent); if (cc) cc._clear(); return; }
    var c = ctx.get(d.parent);
    if (!c) return;
    var o = Object.assign({}, d.opts || {});
    if (d.wid !== undefined) { o._wid = d.wid; if (d.key !== null && d.key !== undefined) o.key = d.key; else delete o.key; if ("value" in d) app.state[d.wid] = d.value; }
    switch (op) {
      case "markdown": c.markdown(d.body, o); break;
      case "text": c.text(d.body); break;
      case "caption": c.caption(d.body, o); break;
      case "title": c.title(d.body, o); break;
      case "header": c.header(d.body, o); break;
      case "subheader": c.subheader(d.body, o); break;
      case "divider": c.divider(); break;
      case "code": c.code(d.body, o); break;
      case "html": c.html(d.body); break;
      case "info": case "warning": case "error": case "success": c[op](d.body, o); break;
      case "exception": c.exception({ message: d.body, trace: d.trace }); break;
      case "metric": c.metric(d.label, d.value, d.delta, o); break;
      case "image":
        d.images.forEach(function (p, i) { c.image(blobUrl(p), Object.assign({}, o, { caption: d.captions[i] })); });
        break;
      case "dataframe": c.dataframe(frameRows(d.frame), Object.assign(o, frameOpts(d.frame))); break;
      case "components_html": c.components_html(d.body, o); break;
      case "iframe": c.iframe(d.src, d.srcdoc, o); break;
      case "component": c.custom_component(d, o); break;
      case "container": ctx.set(d.id, c.container(o)); break;
      case "empty": ctx.set(d.id, c.empty()); break;
      case "spinner": var sp = c.empty(); ctx.set(d.id, sp); sp.spinner_el(d.text); break;
      case "columns": var cols = c.columns(d.weights, o); d.ids.forEach(function (id, i) { ctx.set(id, cols[i]); }); break;
      case "tabs": var tb = c.tabs(d.labels); d.ids.forEach(function (id, i) { ctx.set(id, tb[i]); }); break;
      case "expander": ctx.set(d.id, c.expander(d.label, o)); break;
      case "popover": ctx.set(d.id, c.popover(d.label, o)); break;
      case "chat_message": ctx.set(d.id, c.chat_message(d.who)); break;
      // widgets: options are sent as labels; the value is an option's position
      case "selectbox": case "radio":
        c[op](d.label, indexOpts(d.labels), Object.assign(o, { format_func: function (i) { return typeof i === "number" ? d.labels[i] : i; } })); break;
      case "multiselect": case "pills":
        c[op](d.label, indexOpts(d.labels), Object.assign(o, { format_func: function (i) { return typeof i === "number" ? d.labels[i] : i; } })); break;
      case "select_slider": c.select_slider(d.label, indexOpts(d.labels), Object.assign(o, { format_func: function (i) { return d.labels[i]; } })); break;
      case "slider": var tf = sliderText(o); if (tf) o.text_func = tf; c.slider(d.label, o); break;
      case "number_input": c.number_input(d.label, o); break;
      case "text_input": c.text_input(d.label, o); break;
      case "text_area": c.text_area(d.label, o); break;
      case "checkbox": c.checkbox(d.label, o); break;
      case "toggle": c.toggle(d.label, o); break;
      case "color_picker": c.color_picker(d.label, o); break;
      case "button": c.button(d.label, o); break;
      case "download_button": c.download_button(d.label, function () { return new Blob([b64bytes(d.data)], { type: o.mime }); }, o); break;
      case "file_uploader": app.state[d.wid] = d.value ? d.value[0] : null; c.file_uploader(d.label, o); break;
      case "chat_input": c.chat_input(d.label, o); break;
      default: break;
    }
  }
  function frameRows(f) {
    return f.rows.map(function (r) { var o = {}; f.columns.forEach(function (c, i) { o[c] = r[i]; }); return o; });
  }
  function frameOpts(f) {
    return { columns: f.columns, labels: f.labels, numeric: f.numeric, hide_index: !f.index, index_values: f.index, index_name: f.index_name };
  }

  // the containers of one run: "main", "sidebar" and the ids Python gave each new block
  function runContext(app) {
    var map = {};
    var self = {
      reset: function () { map = { main: app.main, sidebar: app.side }; app.main._reset(); app.side._reset(); },
      get: function (id) { return map[id]; },
      set: function (id, c) { map[id] = c; }
    };
    self.reset();
    return self;
  }

  // the Home page drawn ahead of time (home.json, made when the site is published): on screen at once while Python
  // starts in the browser; Python takes over with the first click
  var snapshot = DEV ? null : fetch("home.json?v=" + (window.BA_DASH_VERSION || "1")).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  var fromSnapshot = !DEV;

  var preview = null, gotBatch = false;
  function quickPreview(mount, path) {
    fetch("/" + path).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = t.match(/<script type="application\/json" id="ba-db-data">([\s\S]*?)<\/script>/);
      if (!m || gotBatch || !mount.querySelector('[data-testid="stMainBlockContainer"]')) return;
      var d = JSON.parse(m[1].replace(/<\\\//g, "</")), e = function (x) { return String(x == null ? "" : x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
      var rows = {}; (d.rs || []).forEach(function (r) { if (r[2] === "TOT" || !rows[r[0]]) rows[r[0]] = r; });
      var ss = Object.keys(rows).sort(), g = 0, p = 0, rb = 0, as = 0;
      var f1 = function (a, b) { return b ? (a / b).toFixed(1) : "–"; }, pc = function (a, b) { return b ? (100 * a / b).toFixed(1) : "–"; };
      var body = ss.map(function (s) {
        var r = rows[s]; g += r[4] || 0; p += r[21] || 0; rb += r[15] || 0; as += r[16] || 0;
        return "<tr><td>" + e(s) + "</td><td>" + e(r[2]) + "</td><td>" + (r[4] || 0) + "</td><td>" + f1(r[6] || 0, r[4]) + "</td><td>" + f1(r[21] || 0, r[4]) +
          "</td><td>" + f1(r[15] || 0, r[4]) + "</td><td>" + f1(r[16] || 0, r[4]) + "</td><td>" + pc(r[7] || 0, r[8]) + "</td><td>" + pc(r[9] || 0, r[10]) + "</td><td>" + pc(r[11] || 0, r[12]) + "</td></tr>";
      }).join("");
      preview = document.createElement("div");
      preview.className = "ba-preview";
      preview.innerHTML = '<style>.ba-preview{padding:40px 0 30px;font-family:Helvetica Neue,Helvetica,Arial,sans-serif;color:#ECECEA;animation:baPv .4s ease}' +
        "@keyframes baPv{from{opacity:0}}.ba-preview h1{font:500 3rem/1.05 'Playfair Display',serif;margin:6px 0 16px;color:#fff}" +
        ".ba-preview .ey{font:700 11px/1 Helvetica Neue,Helvetica,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#D4AF37}" +
        ".ba-preview .hd{display:flex;gap:24px;align-items:flex-end}.ba-preview img{width:250px;aspect-ratio:1040/760;object-fit:cover;object-position:top;-webkit-mask-image:linear-gradient(#000 78%,transparent);mask-image:linear-gradient(#000 78%,transparent)}" +
        ".ba-preview .tl{display:flex;gap:10px;margin:8px 0 20px}.ba-preview .tl div{border:1px solid #2a2823;border-radius:10px;padding:10px 14px}" +
        ".ba-preview .tl b{display:block;font:500 1.6rem/1 'Playfair Display',serif;color:#fff;margin-top:6px}.ba-preview .tl span{font:700 10px/1 sans-serif;letter-spacing:.12em;color:#8D877D;text-transform:uppercase}" +
        ".ba-preview table{border-collapse:collapse;font-size:.84rem;font-variant-numeric:tabular-nums;border:1px solid #24221e}.ba-preview th{background:#14130f;color:#8D877D;font:700 10.5px/1 sans-serif;letter-spacing:.1em;text-transform:uppercase;padding:10px 9px;text-align:right}" +
        ".ba-preview td{padding:8px 9px;text-align:right;border-bottom:1px solid #1d1c18}.ba-preview td:first-child,.ba-preview th:first-child,.ba-preview td:nth-child(2),.ba-preview th:nth-child(2){text-align:left}" +
        ".ba-preview .ld{margin-top:14px;color:#8D877D;font-size:.8rem}</style>" +
        '<div class="hd"><img alt="" src="https://cdn.nba.com/headshots/nba/latest/1040x760/' + (+d.id) + '.png" onerror="this.style.visibility=\'hidden\'"><div><div class="ey">' +
        e(d.from) + "&ndash;" + e(d.to) + "</div><h1>" + e(d.name) + "</h1></div></div>" +
        '<div class="tl"><div><span>Points</span><b>' + f1(p, g) + '</b></div><div><span>Rebounds</span><b>' + f1(rb, g) + '</b></div><div><span>Assists</span><b>' + f1(as, g) + '</b></div><div><span>Games</span><b>' + g + "</b></div></div>" +
        '<div style="overflow-x:auto"><table><thead><tr><th>Season</th><th>Team</th><th>GP</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>FG%</th><th>3P%</th><th>FT%</th></tr></thead><tbody>' + body + "</tbody></table></div>" +
        '<div class="ld">Loading the charts and the rest of the page&hellip;</div>';
      var c = mount.querySelector('[data-testid="stMainBlockContainer"]');
      if (c && !gotBatch) c.insertBefore(preview, c.firstChild); else preview = null;
    }).catch(function () {});
  }

  // the Sourced Data bar, drawn here until Python draws the real one (same look as app.py's _SRC_CSS)
  function srcPlaceholder(mount, src) {
    var sb = mount.querySelector('section[data-testid="stSidebar"]');
    if (!sb || sb.querySelector(".ba-src-ph")) return;
    var d = document.createElement("div");
    d.className = "ba-src-ph";
    d.setAttribute("style", "position:absolute;top:0;left:0;right:0;z-index:6;height:27px;box-sizing:border-box;background:#2b2925;border-bottom:1px solid #3A362E;" +
      "display:flex;align-items:center;gap:9px;padding:0 14px;white-space:nowrap;overflow:hidden;font:500 11px/1 'Helvetica Neue',Helvetica,Arial,sans-serif;color:#C9C3B8");
    var kept = [];
    try { kept = (JSON.parse(localStorage.getItem("ba:profiles") || "null") || {}).list || []; } catch (e) {}
    var item = function (id, nm) {
      return '<b data-src="' + String(id).replace(/[<>&"]/g, "") + '" role="button" tabindex="0" style="font-weight:600;cursor:pointer;padding:5px 2px;color:' +
        ((src || "NBA") === id ? "#F5D370" : "#8a847a") + '">' + String(nm).replace(/[<>&"]/g, "") + "</b>";
    };
    d.innerHTML = "Sourced Data: " + item("NBA", "NBA") +
      kept.map(function (p) { return item(p.id, p.label || p.short_name || p.name || ""); }).join("");
    // clickable straight away: the choice is kept and the dashboard opens on it as soon as Python is ready
    var pick = function (e) {
      var b = e.target.closest && e.target.closest("[data-src]");
      if (!b || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      var id = b.getAttribute("data-src");
      if (BA.setSource) BA.setSource(id);
      [].forEach.call(d.querySelectorAll("[data-src]"), function (x) { x.style.color = x === b ? "#F5D370" : "#8a847a"; });
      if (BA._app) BA._app.rerun();
    };
    d.addEventListener("click", pick); d.addEventListener("keydown", pick);
    sb.appendChild(d);
    var hd = sb.querySelector('[data-testid="stSidebarHeader"]'); if (hd) hd.style.setProperty("padding-top", "34px", "important");
  }

  BA.startDashboard = function (mount) {
    var app = BA.createApp({
      mount: mount,
      script: function (st) {
        if (fromSnapshot) {
          fromSnapshot = false;
          var params = Object.keys(app.query_params).filter(function (k) { return ["page", "embed", "v", "dev", "bg"].indexOf(k) < 0; });
          // (a player's or a team's page asked for -- by the search on the home page, or its own address: the same drawn-ahead
          // page gives the dashboard its whole look at once, the side bar, the colours and the type, and the page itself
          // comes into the middle of it)
          var wants = !!app._nav || (params.length === 1 && params[0] === "db");
          if ((!params.length || wants) && !Object.keys(pending).length) {
            return snapshot.then(function (batches) {
              if (!batches) return realRun(st);
              var ctx = runContext(app);
              batches.forEach(function (b) { b.forEach(function (d) { try { apply(app, ctx, d); } catch (e) { if (e && e.name === "RerunNow") throw e; console.error(e); } }); });
              if (wants) { mount.classList.add("ba-wants"); bootCard(); setTimeout(function () { app.rerun(); }, 0); return; }
              // signed in: the Sourced Data bar shows at once, and Python draws the real page (with your profiles) as soon
              // as it's ready, without waiting for a click
              var pc = BA.pageContext ? BA.pageContext() : {};
              if (pc.auth && pc.supabase) { srcPlaceholder(mount, pc.source); setTimeout(function () { app.rerun(); }, 0); }
            });
          }
        }
        return realRun(st);
      }
    });
    function realRun(st) {
        var request = { changes: pending, clicked: app._clicked || null, context: BA.pageContext ? BA.pageContext() : {} };
        if (app._chatSubmit) { request.changes[app._chatSubmit.key] = app._chatSubmit.text; }
        if (app._nav) { request.nav = app._nav; app._nav = null; }
        if (!started) {
          request.query = app.query_params; request.first = true; started = true;
          // signed in: the Sourced Data bar (with your profiles, clickable) shows while Python starts, on every page
          if (request.context.auth && request.context.supabase) srcPlaceholder(mount, request.context.source);
        }
        if (!request.first || Object.keys(request.changes || {}).length || request.clicked || request.nav) bootCard();
        pending = {};
        var ctx = runContext(app), gen = app._gen, err = null;
        return backend.run(request, function (batch) {
          gotBatch = true; if (preview) { preview.remove(); preview = null; }
          mount.classList.remove("ba-wants");
          var ph = mount.querySelector(".ba-src-ph"); if (ph) ph.remove();
          var bc = mount.querySelector(".ba-boot"); if (bc) bc.remove();
          if (gen !== app._gen || err) {                     // a newer interaction already started another run: what this one
            // tells the page (the Sourced Data pick, your profiles) still counts
            batch.forEach(function (d) { if (d.op === "post") try { apply(app, ctx, d); } catch (e) {} });
            return;
          }
          for (var i = 0; i < batch.length; i++) {
            try { apply(app, ctx, batch[i]); }
            catch (e) { if (e && e.name === "RerunNow") { err = e; return; } console.error(e, batch[i]); }
          }
        }).then(function () { if (err) throw err; if (gen !== app._gen) throw { name: "RerunNow" }; });
    }
    BA._app = app;
    // Clicks made while Python is still starting: what was clicked opens at once as a "getting it ready" card (with
    // how far the start has got), and the real page replaces it the moment Python draws it -- a click never looks
    // like it did nothing
    var booted = false, stagePct = { python: 18, packages: 45, app: 62, start: 78, warm: 90 }, bootPct = 8, lastText = "";
    backend.ready.then(function () { booted = true; bootPct = 100; paintBoot(); }, function () {});
    BA.onBootProgress = function (m) { bootPct = Math.max(bootPct, stagePct[m.stage] || bootPct); paintBoot(); };
    mount.addEventListener("pointerdown", function (e) {
      var l = e.target.closest && e.target.closest("label, button, [role=tab], a, [data-src]");
      if (l) lastText = (l.innerText || l.textContent || "").replace(/\s+/g, " ").trim().slice(0, 48);
    }, true);
    function bootCard() {
      if (booted) return;
      var main = mount.querySelector('[data-testid="stMain"]') || mount.querySelector("section.main") || mount;
      var c = main.querySelector(".ba-boot");
      if (!c) {
        c = document.createElement("div"); c.className = "ba-boot";
        c.innerHTML = '<div class="ba-boot-in"><div class="ba-boot-t"></div><div class="ba-boot-s">Starting the dashboard\u2019s engine on this device \u2014 it opens by itself in a moment.</div><div class="ba-boot-bar"><i></i></div></div>';
        main.appendChild(c);
      }
      c.querySelector(".ba-boot-t").textContent = lastText ? "Opening " + lastText + "\u2026" : "Opening\u2026";
      paintBoot();
    }
    function paintBoot() {
      var bar = mount.querySelector(".ba-boot-bar i"); if (bar) bar.style.width = bootPct + "%";
    }
    BA._bootCard = bootCard;
    // A Database page opened straight from its address (/players/jayson-tatum): its stats are on screen at once, read
    // from the website's page, while Python starts; the full page replaces them as soon as it's drawn
    var dbq = app.query_params && app.query_params.db;
    if (dbq && /^players\/[a-z0-9-]+$/.test(dbq)) quickPreview(mount, dbq);
    // the Database: a Stats page's links (data-db="players/jayson-tatum") open in place, and the website's Database
    // page's Back / Forward come here too
    BA.dbNav = function (db, page, title) { if (title) lastText = title; if (!booted) mount.classList.add("ba-wants"); app._nav = { db: String(db || ""), page: page || "" }; app.rerun(); };
    // links inside a page: data-ba-nav="Upload Data" opens that sidebar page; data-ba-scroll="mt-members" scrolls to
    // that spot (the page around the dashboard scrolls with it)
    mount.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("[data-ba-nav], [data-ba-scroll]");
      if (!a) return;
      e.preventDefault();
      var film = a.getAttribute("data-ba-film");                 // (a film card on My Team: Film Room opens that film)
      if (film) { try { sessionStorage.setItem("ba-film-open", film); } catch (err) {} }
      var to = a.getAttribute("data-ba-scroll");
      if (to) { var el = document.getElementById(to); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      BA.dbNav("", a.getAttribute("data-ba-nav"));
    });
    mount.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[data-db]");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      BA.dbNav(a.getAttribute("data-db"));
      try { window.parent.postMessage({ type: "ba-scroll-to", y: 0 }, location.origin); } catch (err) {}
    }, true);
    // any chart marked data-ba-zoom (the Database's charts): a click shows it big, over the whole website page
    mount.addEventListener("click", function (e) {
      var z = e.target.closest && e.target.closest("[data-ba-zoom]");
      if (!z || e.target.closest("a")) return;
      var doc = document; try { if (window.parent !== window && window.parent.document) doc = window.parent.document; } catch (err) {}
      var ov = doc.createElement("div");
      ov.setAttribute("style", "position:fixed;inset:0;z-index:2147483600;background:rgba(5,5,5,.86);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);" +
        "display:flex;align-items:center;justify-content:center;padding:4vh 4vw;cursor:zoom-out;opacity:0;transition:opacity .18s");
      var box = doc.createElement("div");
      box.setAttribute("style", "width:min(92vw,1400px);max-height:92vh;display:flex;align-items:center;justify-content:center");
      var c = z.cloneNode(true);
      c.removeAttribute("data-ba-zoom");
      c.setAttribute("style", "width:100%;max-height:92vh;" + (c.tagName === "IMG" ? "object-fit:contain;" : ""));
      var sv = c.tagName === "svg" ? c : c.querySelector("svg"); if (sv) sv.setAttribute("style", "width:100%;height:auto;max-height:92vh;display:block;overflow:visible");
      var stl = doc.createElement("style");
      stl.textContent = ".ba-zoom .hv .tip{opacity:0;transition:opacity .12s;pointer-events:none}.ba-zoom .hv:hover .tip{opacity:1}.ba-zoom text{font-family:Helvetica Neue,Helvetica,Arial,sans-serif}";
      box.className = "ba-zoom"; box.appendChild(stl); box.appendChild(c); ov.appendChild(box);
      var close = function () { ov.style.opacity = "0"; setTimeout(function () { ov.remove(); }, 180); doc.removeEventListener("keydown", key); };
      var key = function (ev) { if (ev.key === "Escape") close(); };
      ov.addEventListener("click", close); doc.addEventListener("keydown", key);
      doc.body.appendChild(ov); requestAnimationFrame(function () { ov.style.opacity = "1"; });
    });
    window.addEventListener("message", function (e) {
      if (e.source !== window.parent || e.source === window || !e.data || e.data.type !== "ba-nav") return;
      BA.dbNav(e.data.db, e.data.page);
    });
    // what the person changed: remembered for the next run (st.js already stored it in app.state)
    var changed = app.changed;
    app.changed = function (key, value) {
      var w = app._w[key] || {};
      var v = value;
      if (w.type === "file" && value) v = fileValue(value);
      pending[key] = v;
      changed(key, value);
    };
    return app;
  };
  function fileValue(f) {
    var list = Array.isArray(f) ? f : [f];
    return list.map(function (x) {
      var bytes = new Uint8Array(x.bytes), s = "";
      for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return { name: x.name, type: x.type, size: x.size, b64: btoa(s) };
    });
  }
})();
