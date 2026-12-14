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
      worker = new Worker("worker.js?v=" + (window.BA_DASH_VERSION || "1"), { type: "module" });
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
    if (op === "post") { try { if (window.parent !== window) window.parent.postMessage(d.data, location.origin); } catch (e) {} return; }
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

  BA.startDashboard = function (mount) {
    var app = BA.createApp({
      mount: mount,
      script: function (st) {
        if (fromSnapshot) {
          fromSnapshot = false;
          var params = Object.keys(app.query_params).filter(function (k) { return ["page", "embed", "v", "dev", "bg"].indexOf(k) < 0; });
          if (!params.length && !Object.keys(pending).length && !app._nav) {
            return snapshot.then(function (batches) {
              if (!batches) return realRun(st);
              var ctx = runContext(app);
              batches.forEach(function (b) { b.forEach(function (d) { try { apply(app, ctx, d); } catch (e) { if (e && e.name === "RerunNow") throw e; console.error(e); } }); });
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
        if (!started) { request.query = app.query_params; request.first = true; started = true; }
        pending = {};
        var ctx = runContext(app), gen = app._gen, err = null;
        return backend.run(request, function (batch) {
          if (gen !== app._gen || err) return;               // a newer interaction already started another run
          for (var i = 0; i < batch.length; i++) {
            try { apply(app, ctx, batch[i]); }
            catch (e) { if (e && e.name === "RerunNow") { err = e; return; } console.error(e, batch[i]); }
          }
        }).then(function () { if (err) throw err; if (gen !== app._gen) throw { name: "RerunNow" }; });
    }
    BA._app = app;
    // the Database: a Stats page's links (data-db="players/jayson-tatum") open in place, and the website's Database
    // page's Back / Forward come here too
    BA.dbNav = function (db, page) { app._nav = { db: String(db || ""), page: page || "" }; app.rerun(); };
    mount.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[data-db]");
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      BA.dbNav(a.getAttribute("data-db"));
      try { window.parent.postMessage({ type: "ba-scroll-to", y: 0 }, location.origin); } catch (err) {}
    }, true);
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
