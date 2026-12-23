/* A small Streamlit runtime in the browser: the dashboard's sections are written as scripts that call st.title(),
   st.radio(), st.selectbox()... exactly like the Streamlit app did, and this draws Streamlit's own markup (st-tpl.js,
   captured from Streamlit 1.61.1) so everything looks and behaves the same.

   How a run works (like Streamlit): the script runs top to bottom; every element it draws takes the next slot in its
   container. A slot whose markup didn't change keeps its DOM node (so nothing flickers); a changed one is replaced.
   Slots left over at the end of a run are removed. Changing a widget stores its value in session_state and runs the
   script again. st.button() is true only in the run its click started.

     const app = BADash.createApp({ mount, script });    // script: async (st) => { ... }
     app.rerun();

   Containers (st itself, st.sidebar, columns, expanders, tabs, containers, popovers, empty) all have every element
   method, so `with col1: st.selectbox(...)` becomes `col1.selectbox(...)`. */
(function () {
  "use strict";
  var BA = window.BADash = window.BADash || {};
  var TPL = BA.TPL;

  // ------------------------------------------------------------------ helpers
  function esc(s) { return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fill(t, vars) { return t.replace(/\{\{(\w+)\}\}/g, function (m, k) { return k in vars ? vars[k] : m; }); }
  function html(s) { var t = document.createElement("template"); t.innerHTML = s.trim(); return t.content.firstChild; }
  function slug(s) { return String(s).toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function StopRun() { this.name = "StopRun"; }
  function RerunNow() { this.name = "RerunNow"; }
  BA.esc = esc;
  // Streamlit's class for a keyed element: st-key-<key> with anything but letters, digits, _ and - turned into -
  function keyCls(k) { return String(k).trim().replace(/[^a-zA-Z0-9_-]/g, "-"); }

  // ------------------------------------------------------------------ markdown (what Streamlit's markdown renders)
  function inline(s, allowHtml) {
    var codes = [];
    s = s.replace(/`([^`]+)`/g, function (m, c) { codes.push("<code>" + esc(c) + "</code>"); return "\u0000" + (codes.length - 1) + "\u0000"; });
    if (!allowHtml) s = esc(s);
    s = s.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>").replace(/__([\s\S]+?)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, "$1<em>$2</em>").replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?!\w)/g, "$1<em>$2</em>")
      .replace(/~~([\s\S]+?)~~/g, "<del>$1</del>")
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, t, u) { return '<a href="' + u.replace(/"/g, "&quot;") + '" target="_blank" rel="noopener noreferrer">' + t + "</a>"; });
    return s.replace(/\u0000(\d+)\u0000/g, function (m, i) { return codes[+i]; });
  }
  function markdown(text, allowHtml) {
    text = String(text === null || text === undefined ? "" : text).replace(/\r\n/g, "\n");
    if (allowHtml && /^\s*</.test(text) && !/^\s*<(em|strong|b|i|span|a|code)\b/i.test(text)) return text;    // an HTML block
    var lines = text.split("\n"), out = [], para = [], list = null;
    function flushPara() { if (para.length) { out.push("<p>" + inline(para.join("\n").replace(/ {2,}\n/g, "<br>\n"), allowHtml) + "</p>"); para = []; } }
    function flushList() { if (list) { out.push("<" + list.tag + ">" + list.items.map(function (i) { return "<li>" + inline(i, allowHtml) + "</li>"; }).join("") + "</" + list.tag + ">"); list = null; } }
    lines.forEach(function (ln) {
      var m;
      if (/^\s*$/.test(ln)) { flushPara(); flushList(); return; }
      if ((m = ln.match(/^(#{1,6})\s+(.*)$/))) { flushPara(); flushList(); var n = m[1].length; out.push("<h" + n + ">" + inline(m[2], allowHtml) + "</h" + n + ">"); return; }
      if ((m = ln.match(/^\s*[-*+]\s+(.*)$/))) { flushPara(); if (!list || list.tag !== "ul") { flushList(); list = { tag: "ul", items: [] }; } list.items.push(m[1]); return; }
      if ((m = ln.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (!list || list.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; } list.items.push(m[1]); return; }
      if (/^\s*(---|\*\*\*|___)\s*$/.test(ln)) { flushPara(); flushList(); out.push("<hr>"); return; }
      if (list && /^\s{2,}\S/.test(ln)) { list.items[list.items.length - 1] += " " + ln.trim(); return; }
      flushList(); para.push(ln);
    });
    flushPara(); flushList();
    return out.join("");
  }
  BA.markdown = markdown;

  // ------------------------------------------------------------------ the element wrapper Streamlit puts around every element
  function ec(kind, inner, key, extra) {
    var cls = { text: TPL.ec_text, full: TPL.ec_full, fit: TPL.ec_fit, textarea: TPL.ec_textarea, img: TPL.ec_img, alert: TPL.ec_alert }[kind] || TPL.ec_full;
    var w = kind === "fit" ? "fit-content" : kind === "img" ? "auto" : "100%";
    return '<div class="stElementContainer element-container' + (key ? " st-key-" + keyCls(key) : "") + " " + cls + ' elzidro1" data-testid="stElementContainer" data-stale="false" width="' + w +
      '" height="auto" overflow="' + (kind === "textarea" ? "auto" : "visible") + '"' + (extra || "") + ">" + inner + "</div>";
  }
  function labelHtml(label, vis, help) {
    var t = help ? TPL.label_help : TPL.label;
    var h = fill(t, { LABEL: markdownInline(label) });
    if (vis === "hidden" || vis === "collapsed") h = h.replace('data-testid="stWidgetLabel"', 'data-testid="stWidgetLabel" style="' + (vis === "collapsed" ? "display: none;" : "visibility: hidden;") + '"');
    if (help) h = h.replace("<button", '<button data-bd-help="' + esc(help) + '"');
    return h;
  }
  function markdownInline(s) { return inline(String(s), false); }

  // ------------------------------------------------------------------ containers
  function Container(app, el, kind) { this.app = app; this.el = el; this.kind = kind || "block"; this.slots = []; this.cursor = 0; }
  Container.prototype._reset = function () { this.cursor = 0; this.app._touched.push(this); };
  // put one element in the next slot: reuse its node when the markup is unchanged
  function inRow(h) {
    if (/^<div class="stElementContainer[^"]*st-emotion-cache-3pwa5w/.test(h)) {
      if (h.indexOf('data-testid="stHeading"') >= 0) return h.replace("st-emotion-cache-3pwa5w", "st-emotion-cache-mqgy1w").replace('class="st-emotion-cache-4cktc5 etxdrby0" data-testid="stMarkdownContainer"', 'class="st-emotion-cache-1ww58md etxdrby0" data-testid="stMarkdownContainer"');
      return h.replace("st-emotion-cache-3pwa5w", "st-emotion-cache-17bqylz").replace('width="100%"', 'width="fit-content"');
    }
    return h.replace(/^(<div class="stElementContainer[^"]*)st-emotion-cache-zh2fnc/, "$1st-emotion-cache-vaeavp");
  }
  Container.prototype._place = function (sig, make, after) {
    if (this.horizontal) {
      var mk = make;
      make = typeof mk === "string" ? inRow(mk) : function () { var n = mk(); if (n && n.outerHTML && /^<div class="stElementContainer/.test(n.outerHTML)) { var t = document.createElement("div"); t.innerHTML = inRow(n.outerHTML); var m = t.firstChild; while (n.firstChild) n.removeChild(n.firstChild); n.className = m.className; if (m.getAttribute("width")) n.setAttribute("width", m.getAttribute("width")); } return n; };
    }
    var app = this.app;
    if (app._gen !== app._runGen) throw new RerunNow();
    var i = this.cursor++, slot = this.slots[i];
    if (slot && slot.sig === sig) { slot.node.removeAttribute("data-stale"); if (after) after(slot.node, slot, true); return slot; }
    var node = typeof make === "string" ? html(make) : make();
    // a box someone is typing in is redrawn: keep what they typed (not sent yet), the cursor and the focus
    var act = document.activeElement, keep = null;
    if (slot && act && (act.tagName === "INPUT" || act.tagName === "TEXTAREA") && slot.node.contains(act)) {
      var holder = act.closest("[data-bdk]");
      var shown = act.tagName === "TEXTAREA" ? act.defaultValue : act.getAttribute("value");
      if (holder && act.value !== (shown || "")) keep = { k: holder.getAttribute("data-bdk"), v: act.value, s: act.selectionStart, e: act.selectionEnd };
    }
    if (slot) { this.el.replaceChild(node, slot.node); }
    else this.el.appendChild(node);
    if (keep) {
      var ni = node.querySelector('[data-bdk="' + keep.k + '"] input, [data-bdk="' + keep.k + '"] textarea');
      if (ni) { ni.value = keep.v; ni.focus(); try { ni.setSelectionRange(keep.s, keep.e); } catch (err) {} }
    }
    slot = this.slots[i] = { sig: sig, node: node };
    if (after) after(node, slot, false);
    return slot;
  };
  Container.prototype._prune = function () {
    for (var i = this.cursor; i < this.slots.length; i++) if (this.slots[i].node.parentNode) this.slots[i].node.parentNode.removeChild(this.slots[i].node);
    this.slots.length = Math.min(this.slots.length, this.cursor);
  };

  // ---- text elements
  Container.prototype.markdown = function (body, opts) {
    opts = opts || {};
    var h = markdown(body, !!(opts.unsafe_allow_html || opts.unsafe));
    var inner = fill(TPL.markdown, { HTML: h });
    if (opts.help) inner = inner.replace('class="stMarkdown"', 'class="stMarkdown" data-bd-help="' + esc(opts.help) + '"');
    var isStyle = /^\s*(<style[\s\S]*?<\/style>\s*)+$/i.test(body);      // (style blocks only, one or several: no room taken)
    this._place("md|" + h, ec("text", inner, opts.key, isStyle ? ' style="display:none"' : ""));
    return this;
  };
  Container.prototype.write = function (x, opts) {
    if (x && typeof x === "object" && Array.isArray(x)) return this.dataframe(x, opts);
    return this.markdown(String(x), opts);
  };
  Container.prototype.html = function (body) {
    var isStyle = /^\s*(<style[\s\S]*?<\/style>\s*)+$/i.test(body);
    this._place("html|" + body, ec("full", '<div class="stHtml st-emotion-cache-718ru0 e1o5kn6k0" data-testid="stHtml">' + body + "</div>", null, isStyle ? ' style="display:none"' : ""));
    return this;
  };
  Container.prototype.text = function (body) {
    this._place("text|" + body, '<div class="stElementContainer element-container st-emotion-cache-17bqylz elzidro1" data-testid="stElementContainer" data-stale="false" width="fit-content" height="auto" overflow="visible"><div class="stText st-emotion-cache-6c7yup eqmt79k2" data-testid="stText"><span class="st-emotion-cache-d8lm1x e1fbzn630">' + esc(body) + "</span></div></div>");
    return this;
  };
  Container.prototype.caption = function (body, opts) {
    opts = opts || {};
    var h = markdown(body, !!opts.unsafe_allow_html);
    this._place("cap|" + h, ec("text", fill(TPL.caption, { HTML: h }), opts.key));
    return this;
  };
  Container.prototype._heading = function (tag, text, opts) {
    opts = opts || {};
    var anchor = opts.anchor === false || !opts.anchor ? slug(text) : opts.anchor;
    var h = fill(TPL.heading, { TAG: tag, TEXT: inline(String(text), false), ANCHOR: esc(anchor) });
    if (opts.anchor === false) h = h.replace(/<(h\d) id="([^"]*)"><span>([\s\S]*?)<\/span><span class="[^"]*" data-testid="stHeaderActionElements">[\s\S]*?<\/span><\/h\d>/, '<$1 id="$2">$3</$1>');
    if (opts.divider) {
      var col = { blue: "#1c83e1", green: "#21c354", orange: "#ff8700", red: "#ff2b2b", violet: "#803df5", gray: "#808495", grey: "#808495", yellow: "#ffe312" }[opts.divider] || "#ff8700";
      h = h.replace(/<\/div><\/div>$/, '</div><hr data-testid="stHeadingDivider" color="' + col + '" class="st-emotion-cache-1s9uv22 etxdrby4"></div>');
    }
    this._place(tag + "|" + h, ec("text", h, opts.key));
    return this;
  };
  Container.prototype.title = function (t, o) { return this._heading("h1", t, o); };
  Container.prototype.header = function (t, o) { return this._heading("h2", t, o); };
  Container.prototype.subheader = function (t, o) { return this._heading("h3", t, o); };
  Container.prototype.divider = function () { this._place("hr", ec("full", TPL.divider)); return this; };
  Container.prototype.code = function (code, opts) {
    var h = TPL.code.replace(/<code[\s\S]*<\/code>/, "<code>" + esc(code) + "</code>");
    this._place("code|" + code, ec("full", h));
    return this;
  };
  ["info", "warning", "error", "success"].forEach(function (k) {
    Container.prototype[k] = function (body, opts) {
      opts = opts || {};
      var h = fill(TPL["alert_" + k], { HTML: markdown(String(body), false) });
      if (opts.icon) h = h.replace('<div class="st-emotion-cache-fs0hfs ee8gipb0">', '<div class="st-emotion-cache-fs0hfs ee8gipb0"><div class="st-emotion-cache-1ojtp7u ee8gipb2"><span class="st-emotion-cache-leahp2 ewh6kot2"><span data-testid="stAlertDynamicIcon" aria-hidden="true" class="st-emotion-cache-1c08pxj ewh6kot4">' + esc(opts.icon) + "</span></span></div>")
        .replace('class="st-emotion-cache-4cktc5 etxdrby0" data-testid="stMarkdownContainer">', 'class="st-emotion-cache-4cktc5 etxdrby0" data-testid="stMarkdownContainer" style="width: calc(100% - 1.75rem);">');
      this._place(k + "|" + h, ec("alert", h));
      return this;
    };
  });
  Container.prototype.exception = function (e) {
    var msg = String(e && e.message || e), m = msg.match(/^(\w+): ([\s\S]*)$/) || [null, "Error", msg];
    var trace = e && e.trace ? '<div class="stExceptionTraceback st-emotion-cache-1q3gykt e1rydmml3" data-testid="stExceptionTraceback"><pre><code>' + esc(e.trace) + "</code></pre></div>" : "";
    var h = '<div class="stException" data-testid="stException"><div data-testid="stAlertContainer" class="stAlertContainer st-emotion-cache-1mvpnul e7hqogy0" role="alert"><div data-testid="stAlertContentError" class="st-emotion-cache-17z2rne e7hqogy1"><div class="st-emotion-cache-19s3t1h e1rydmml7"><div data-testid="stExceptionMessage" class="st-emotion-cache-kwpt08 e1rydmml4"><span class="st-emotion-cache-35ezg3 e1rydmml1">' + esc(m[1]) + "</span>: " + esc(m[2]) + "</div>" + trace + "</div></div></div></div>";
    this._place("exc|" + h, ec("full", h));
    return this;
  };
  Container.prototype.metric = function (label, value, delta, opts) {
    var d = "";
    if (delta !== undefined && delta !== null && delta !== "") {
      var ds = String(delta), down = /^-/.test(ds.trim());
      d = fill(down ? TPL.metric_delta_down : TPL.metric_delta_up, { DELTA: esc(ds) });
    }
    var h = fill(TPL.metric, { LABEL: esc(label), VALUE: esc(value), DELTA_BLOCK: d });
    this._place("metric|" + h, ec("full", h));
    return this;
  };
  // a chart or picture: svg markup, or an image URL / data URI
  Container.prototype.image = function (src, opts) {
    opts = opts || {};
    var w = opts.width === undefined ? "stretch" : opts.width, stretch = w === "stretch";
    var imgStyle = typeof w === "number" ? "width: " + w + "px; max-width: 100%;" : "width: 100%; max-width: 100%;";
    var img = /^\s*<svg/i.test(src) ? src : '<img src="' + esc(src) + '" alt="0" style="' + imgStyle + '">';
    if (opts.caption) img += '<div data-testid="stImageCaption" class="st-emotion-cache-r8fbmg ehg91i92" style="width: 100%; max-width: 100%;"><div data-testid="stCaptionContainer" class="st-emotion-cache-15kytl3 etxdrby0">' + markdown(String(opts.caption), false) + "</div></div>";
    var h = fill(TPL.image, { IMG: img });
    if (!stretch) {
      h = h.replace("st-emotion-cache-qyyadu", "st-emotion-cache-1dvmtd8").replace("st-emotion-cache-pa57uv", "st-emotion-cache-7czcpc").replace('width="640"', typeof w === "number" ? 'width="' + w + '"' : "");
      this._place("img|" + h, '<div class="stElementContainer element-container' + (opts.key ? " st-key-" + keyCls(opts.key) : "") + ' st-emotion-cache-13gev4o elzidro1" data-testid="stElementContainer" data-stale="false" width="auto" height="auto" overflow="visible">' + h + "</div>");
    } else this._place("img|" + h, ec("full", h, opts.key));
    return this;
  };
  Container.prototype.pyplot = function (svg, opts) { return this.image(svg, opts); };
  // an HTML block with its own scripts (st.components.v1.html): a sandboxed iframe, sized like Streamlit's
  var IFRAME_ALLOW = "accelerometer; ambient-light-sensor; autoplay; battery; camera; clipboard-write; display-capture; document-domain; encrypted-media; fullscreen; geolocation; gyroscope; layout-animations; legacy-image-formats; magnetometer; microphone; midi; oversized-images; payment; picture-in-picture; publickey-credentials-get; sync-xhr; usb; vr ; wake-lock; xr-spatial-tracking";
  var IFRAME_SANDBOX = "allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts allow-downloads";
  function iframeContainer(hgt, key) {
    var cls = hgt === 0 ? "st-emotion-cache-6zw7lf" : "st-emotion-cache-1vo6xi6";
    var st = hgt === null ? "" : (hgt === 0 ? "" : ' style="height: ' + hgt + "px; flex: 0 0 " + hgt + 'px;"');
    return html('<div class="stElementContainer element-container' + (key ? " st-key-" + keyCls(key) : "") + " " + cls + ' elzidro1" data-testid="stElementContainer" data-stale="false" width="100%" height="' + (hgt === null ? "auto" : hgt + "px") + '" overflow="visible"' + st + "></div>");
  }
  function makeIframe(cls, scrolling) {
    var f = document.createElement("iframe");
    f.className = "stIFrame " + cls + " ei36xw10"; f.setAttribute("data-testid", "stIFrame");
    f.setAttribute("allow", IFRAME_ALLOW); f.setAttribute("scrolling", scrolling);
    f.setAttribute("sandbox", IFRAME_SANDBOX); f.setAttribute("title", "st.iframe");
    return f;
  }
  Container.prototype.components_html = function (body, opts) {
    opts = opts || {};
    var hgt = opts.height === undefined || opts.height === null ? 150 : opts.height, sig = "comp|" + hgt + "|" + body;
    this._place(sig, function () {
      var wrap = iframeContainer(hgt);
      var f = makeIframe("st-emotion-cache-fsrfgf", opts.scrolling ? "yes" : "no");
      f.srcdoc = body;
      wrap.appendChild(f);
      return wrap;
    });
    return this;
  };
  // st.iframe: a page (src) or an HTML document (srcdoc); height "content" follows the document's own height
  Container.prototype.iframe = function (src, srcdoc, opts) {
    opts = opts || {};
    var auto = opts.height === "content" || opts.height === undefined || opts.height === null;
    var hgt = auto ? 0 : (opts.height === "stretch" ? 400 : opts.height);
    var sig = "ifr|" + hgt + "|" + (src || "") + "|" + (srcdoc || "");
    this._place(sig, function () {
      var wrap = iframeContainer(auto ? null : hgt);
      var f = makeIframe(auto ? "st-emotion-cache-n5jydy" : "st-emotion-cache-fsrfgf", auto ? "auto" : (opts.scrolling ? "yes" : "no"));
      if (src) f.src = src; else f.srcdoc = srcdoc || "";
      if (auto) {
        var fit = function () {
          try {
            var d = f.contentDocument; if (!d || !d.documentElement) return;
            // the document's own height -- its body, not the page's scroll height (which never drops below the frame's
            // current height, so a frame that once grew tall stayed tall: the empty gap under the Film Room)
            var h = d.documentElement.scrollHeight, b = d.body;
            if (b) {
              var cs = d.defaultView.getComputedStyle(b), bh = Math.ceil(b.getBoundingClientRect().bottom + (parseFloat(cs.marginBottom) || 0) + (d.defaultView.pageYOffset || 0));
              if (bh > 0 && !/vh|%/.test(cs.minHeight) && parseFloat(cs.minHeight || 0) < bh) h = bh;
            }
            if (h && String(h) + "px" !== f.getAttribute("height")) { f.setAttribute("height", h + "px"); f.style.height = h + "px"; }
          } catch (e) {}
        };
        f.addEventListener("load", function () {
          fit();
          try { var ro = new ResizeObserver(fit); ro.observe(f.contentDocument.documentElement); if (f.contentDocument.body) ro.observe(f.contentDocument.body); } catch (e) {}
        });
      }
      wrap.appendChild(f);
      return wrap;
    });
    return this;
  };
  // a two-way custom component (Streamlit's component messages: componentReady / render / setComponentValue / setFrameHeight)
  Container.prototype.custom_component = function (d, opts) {
    var app = this.app, wid = d.wid;
    app._w[wid] = { type: "component" };
    var argsJson = JSON.stringify(d.args || {});
    var slot = this._place("cc|" + wid + "|" + d.url, function () {
      var wrap = html(ec("full", "", d.key));
      var f = document.createElement("iframe");
      f.className = "stCustomComponentV1"; f.setAttribute("data-testid", "stCustomComponentV1");
      f.setAttribute("title", "streamlit_app." + wid); f.setAttribute("scrolling", "no");
      f.setAttribute("allow", "accelerometer; ambient-light-sensor; autoplay; battery; camera; document-domain; encrypted-media; fullscreen; geolocation; gyroscope; layout-animations; legacy-image-formats; magnetometer; microphone; midi; oversized-images; payment; picture-in-picture; publickey-credentials-get; sync-xhr; usb; vr ; wake-lock; xr-spatial-tracking");
      f.setAttribute("sandbox", "allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-scripts allow-downloads");
      f.style.cssText = "color-scheme: normal; width: 100%; height: 0px; border: none; display: block;";
      f.src = d.url + "?streamlitUrl=" + encodeURIComponent(location.origin + "/");
      wrap.appendChild(f);
      return wrap;
    });
    var f = slot.node.querySelector("iframe");
    f._bdArgs = argsJson;
    if (!f._bdBound) {
      f._bdBound = true;
      var send = function () { try { f.contentWindow.postMessage({ isStreamlitMessage: true, type: "streamlit:render", args: JSON.parse(f._bdArgs), dfs: [], disabled: false, theme: { base: "dark", primaryColor: "#ff4b4b", backgroundColor: "#0e1117", secondaryBackgroundColor: "#262730", textColor: "#fafafa", font: "\"Source Sans\", sans-serif" } }, "*"); } catch (e) {} };
      f._bdSend = send;
      window.addEventListener("message", function (e) {
        if (e.source !== f.contentWindow) return;
        var m = e.data || {};
        if (!m.isStreamlitMessage) return;
        if (m.type === "streamlit:componentReady") { f._bdReady = true; send(); }
        else if (m.type === "streamlit:setFrameHeight") f.style.height = m.height + "px";
        else if (m.type === "streamlit:setComponentValue") app.changed(wid, m.value);
      });
    } else if (f._bdReady) f._bdSend();
    return this;
  };
  // the spinner Streamlit shows while a `with st.spinner(...)` block runs
  Container.prototype.spinner_el = function (text) {
    var h = '<div class="stElementContainer element-container st-emotion-cache-zh2fnc elzidro1" data-testid="stElementContainer" data-stale="false" width="fit-content" height="auto" overflow="visible"><div class="stSpinner st-emotion-cache-0 e1dfnxdh0" data-testid="stSpinner"><div class="st-emotion-cache-1ivtczw e1dfnxdh1"><span class="st-emotion-cache-leahp2 ewh6kot2"><span aria-hidden="true" data-testid="stSpinnerIcon" class="st-emotion-cache-1vycjxg ewh6kot0"></span></span><div class="st-emotion-cache-qfn918 e1dfnxdh2"><div data-testid="stMarkdownContainer" class="st-emotion-cache-4cktc5 etxdrby0">' + markdown(String(text), false) + "</div></div></div></div></div>";
    this._place("spin|" + text, h);
    return this;
  };

  // a table (st.dataframe / st.table): Streamlit draws a canvas grid; this is the same look as plain HTML
  Container.prototype.dataframe = function (rows, opts) {
    opts = opts || {};
    rows = rows || [];
    var cols = opts.columns || (rows.length ? Object.keys(rows[0]) : []);
    var fmt = opts.format || {};
    var showIndex = opts.hide_index ? false : opts.index !== undefined ? opts.index : true;
    var cell = function (c, v) {
      if (fmt[c]) return esc(fmt[c](v));
      if (v === null || v === undefined || (typeof v === "number" && isNaN(v))) return '<span class="bd-df-none">None</span>';
      if (typeof v === "number") return esc(Number.isInteger(v) ? v.toLocaleString("en-US").replace(/,/g, ",") : v.toFixed(Math.min(4, Math.max(1, (String(v).split(".")[1] || "").length))));
      return esc(v);
    };
    var h = '<div class="stDataFrame bd-df" data-testid="stDataFrame"' + (opts.height ? ' style="max-height:' + opts.height + 'px"' : "") + '><table><thead><tr>' + (showIndex ? '<th class="bd-df-ix"></th>' : "") +
      cols.map(function (c) { return '<th class="' + (rows.some(function (r) { return typeof r[c] === "number"; }) ? "num" : "") + '">' + esc(opts.labels && opts.labels[c] || c) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      rows.map(function (r, i) { return "<tr>" + (showIndex ? '<td class="bd-df-ix">' + esc(opts.index_values ? opts.index_values[i] : i) + "</td>" : "") + cols.map(function (c) { return '<td class="' + (typeof r[c] === "number" ? "num" : "") + '">' + cell(c, r[c]) + "</td>"; }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>";
    this._place("df|" + h, ec("full", h, opts.key));
    return this;
  };
  Container.prototype.table = function (rows, opts) { return this.dataframe(rows, Object.assign({}, opts, { table: true })); };

  // ---- layout
  Container.prototype._block = function (sig, outer, findInner, kind) {
    var self = this, app = this.app;
    var slot = this._place(sig, outer, function (node, slot) {
      if (!slot.children) slot.children = findInner(node).map(function (el) { return new Container(app, el, kind); });
      slot.children.forEach(function (c) { c._reset(); });
    });
    return slot;
  };
  Container.prototype.container = function (opts) {
    opts = opts || {};
    var cls = opts.border ? TPL.vb_border : TPL.vb_keyed;
    var vb = opts.horizontal
      ? '<div direction="row" overflow="visible" height="auto" class="stHorizontalBlock' + (opts.key ? " st-key-" + keyCls(opts.key) : "") + " " + (opts.vertical_alignment === "center" ? "st-emotion-cache-10eu8kb" : "st-emotion-cache-w7tqzm") + ' elzidro3" data-testid="stHorizontalBlock" data-test-scroll-behavior="normal"></div>'
      : '<div direction="column" overflow="visible" height="auto" class="stVerticalBlock' + (opts.key ? " st-key-" + keyCls(opts.key) : "") + " " + cls + ' elzidro3" data-testid="stVerticalBlock" data-test-scroll-behavior="normal"' +
        (opts.height ? ' style="height:' + opts.height + 'px;overflow:auto"' : "") + "></div>";
    var fit = opts.width === "content";
    var h = '<div data-testid="stLayoutWrapper" class="' + (fit ? "st-emotion-cache-6ka4iz" : TPL.layout_wrap) + ' elzidro4" width="' + (fit ? "fit-content" : "100%") + '" height="auto" overflow="visible">' + vb + "</div>";
    var slot = this._block("cont|" + h, h, function (n) { return [n.firstChild]; });
    slot.children[0]._isContainer = !opts.border && !opts.height;
    slot.children[0].horizontal = !!opts.horizontal;
    return slot.children[0];
  };
  var EMPTY_HTML = '<div class="stElementContainer element-container st-emotion-cache-ow95j9 elzidro1" data-testid="stElementContainer" data-stale="false" width="auto" height="auto" overflow="visible"><div class="stEmpty" data-testid="stEmpty"></div></div>';
  // st.empty(): a single slot; whatever is drawn into it replaces what it showed
  function EmptySlot(parent, slot) { Container.call(this, parent.app, null, "empty"); this.parent = parent; this.slot = slot; }
  EmptySlot.prototype = Object.create(Container.prototype);
  EmptySlot.prototype._reset = function () {};
  EmptySlot.prototype._prune = function () {};
  EmptySlot.prototype._place = function (sig, make, after) {
    var app = this.app;
    if (app._gen !== app._runGen) throw new RerunNow();
    var slot = this.slot;
    slot.filled = true;
    if (slot.sig === sig) { slot.node.removeAttribute("data-stale"); if (after) after(slot.node, slot, true); return slot; }
    var node = typeof make === "string" ? html(make) : make();
    if (slot.node.parentNode) slot.node.parentNode.replaceChild(node, slot.node);
    slot.node = node; slot.sig = sig; slot.children = null;
    if (after) after(node, slot, false);
    return slot;
  };
  EmptySlot.prototype._clear = function () {
    var slot = this.slot;
    if (slot.sig === "empty") return;
    var node = html(EMPTY_HTML);
    if (slot.node.parentNode) slot.node.parentNode.replaceChild(node, slot.node);
    slot.node = node; slot.sig = "empty"; slot.children = null;
  };
  Container.prototype.empty = function () {
    var app = this.app;
    if (app._gen !== app._runGen) throw new RerunNow();
    var i = this.cursor, slot = this.slots[i];
    if (slot && slot.emptyHost) {
      // keep what it shows until the run ends: the code usually fills it again right away (no flicker)
      this.cursor++; slot.filled = false; slot.node.removeAttribute("data-stale");
      var e = new EmptySlot(this, slot);
      (app._empties = app._empties || []).push(e);
      return e;
    }
    slot = this._place("empty", EMPTY_HTML);
    slot.emptyHost = true; slot.filled = false;
    var e2 = new EmptySlot(this, slot);
    (app._empties = app._empties || []).push(e2);
    return e2;
  };
  Container.prototype.columns = function (spec, opts) {
    opts = opts || {};
    var w = typeof spec === "number" ? Array(spec).fill(1) : spec.slice(), tot = w.reduce(function (a, b) { return a + b; }, 0);
    var gap = { small: "1rem", medium: "2rem", large: "4rem" }[opts.gap || "small"] || "1rem";
    var va = { top: "start", center: "center", bottom: "end" }[opts.vertical_alignment || "top"] || "start";
    var cols = w.map(function (x) {
      var p = (x / tot * 100).toFixed(4).replace(/\.?0+$/, "");
      return '<div class="stColumn bd-col elzidro2" data-testid="stColumn" style="width: calc(' + p + "% - " + gap + "); flex: 1 1 calc(" + p + "% - " + gap + ');"><div direction="column" height="100%" class="stVerticalBlock ' + TPL.vb_inner + ' elzidro3" data-testid="stVerticalBlock" style="justify-content:' + va + '"></div></div>';
    }).join("");
    var h = '<div data-testid="stLayoutWrapper" class="' + TPL.layout_wrap + ' elzidro4" width="100%" height="auto" overflow="visible"><div direction="row" overflow="visible" height="auto" class="stHorizontalBlock ' + TPL.hblock +
      ' elzidro3" data-testid="stHorizontalBlock" data-test-scroll-behavior="normal" style="gap:' + gap + '">' + cols + "</div></div>";
    var slot = this._block("cols|" + h, h, function (n) { return Array.prototype.slice.call(n.querySelectorAll(':scope > [data-testid="stHorizontalBlock"] > [data-testid="stColumn"] > [data-testid="stVerticalBlock"]')); });
    return slot.children;
  };
  Container.prototype.expander = function (label, opts) {
    opts = opts || {};
    var app = this.app, key = "exp|" + (opts.key || label);
    if (!(key in app._open)) app._open[key] = !!opts.expanded;
    var t = app._open[key] ? TPL.expander_open : TPL.expander_closed;
    var h = fill(t, { LABEL: inline(String(label), false), BODY: "" });
    var slot = this._block("exp|" + label + "|" + (opts.key || ""), h, function (n) { return [n.querySelector('[data-testid="stExpanderDetails"] > [data-testid="stVerticalBlock"]')]; });
    slot.node.setAttribute("data-bd-exp", key);
    return slot.children[0];
  };
  Container.prototype.tabs = function (labels) {
    var app = this.app, key = "tabs|" + labels.join("|");
    var sel = app._open[key] || 0;
    var tabs = labels.map(function (l, i) { return fill(i === sel ? TPL.tab_on : TPL.tab_off, { LABEL: inline(String(l), false), I: i }); }).join("");
    var panels = labels.map(function (l, i) {
      return '<div data-testid="stTabPanel" role="tabpanel" class="' + (i === sel ? TPL.tab_panel_on_class : TPL.tab_panel_off_class) + '"' + (i === sel ? ' tabindex="0"' : ' inert="true" data-inert="true"') +
        '><div direction="column" height="auto" class="' + TPL.tab_panel_vb_class + '" data-testid="stVerticalBlock"></div></div>';
    }).join("");
    var h = fill(TPL.tabs, { TABS: tabs, PANELS: panels });
    var slot = this._block("tabs|" + labels.join("|"), h, function (n) { return Array.prototype.slice.call(n.querySelectorAll('[data-testid="stTabPanel"] > [data-testid="stVerticalBlock"]')); });
    slot.node.setAttribute("data-bd-tabs", key);
    return slot.children;
  };
  Container.prototype.popover = function (label, opts) {
    opts = opts || {};
    var h = fill(TPL.popover, { LABEL: inline(String(label), false) });
    var app = this.app;
    var slot = this._block("pop|" + label, h, function (n) {
      var body = html(fill(TPL.popover_body, { BODY: "" }));
      body.style.display = "none"; body.setAttribute("data-bd-popbody", "1");
      n.appendChild(body);
      return [body.querySelector('[data-testid="stVerticalBlock"]')];
    });
    slot.node.setAttribute("data-bd-pop", "1");
    return slot.children[0];
  };
  Container.prototype.chat_message = function (who) {
    var t = who === "user" ? TPL.chat_user : TPL.chat_assistant;
    var h = fill(t, { BODY: "" });
    var slot = this._block("chat|" + who + "|" + this.cursor, '<div data-testid="stLayoutWrapper" class="' + TPL.layout_wrap + ' elzidro4" width="100%" height="auto" overflow="visible">' + h + "</div>", function (n) { return [n.querySelector('[data-testid="stChatMessageContent"] [data-testid="stVerticalBlock"]') || n]; });
    return slot.children[0];
  };
  Container.prototype.spinner = function (text, fn) {
    var ph = this.empty();
    ph.caption(text || "Running...");
    return Promise.resolve().then(fn).then(function (v) { ph._clear(); return v; }, function (e) { ph._clear(); throw e; });
  };
  Container.prototype._clear = function () { for (var i = 0; i < this.slots.length; i++) if (this.slots[i].node.parentNode) this.slots[i].node.parentNode.removeChild(this.slots[i].node); this.slots = []; this.cursor = 0; };

  // ---- widgets ------------------------------------------------------------------
  // every widget: its key, value kept in session_state, options remembered so a click can be turned into a value
  Container.prototype._widget = function (type, label, opts) {
    var app = this.app;
    var key = opts._wid !== undefined ? String(opts._wid) : opts.key !== undefined && opts.key !== null ? String(opts.key) : type + "|" + label;
    if (app._seen[key]) { var n = 2; while (app._seen[key + "#" + n]) n++; key = key + "#" + n; }
    app._seen[key] = true;
    return { key: key, userKey: opts.key !== undefined && opts.key !== null ? String(opts.key) : null };
  };
  function fmtOpt(opts) { return opts.format_func || function (x) { return String(x); }; }
  Container.prototype.radio = function (label, options, opts) {
    opts = opts || {};
    var w = this._widget("radio", label, opts), app = this.app, S = app.state, f = fmtOpt(opts);
    var idx;
    if (w.key in S && options.some(function (o) { return o === S[w.key]; })) idx = options.indexOf(S[w.key]);
    else { idx = opts.index === null ? -1 : (opts.index || 0); S[w.key] = idx >= 0 ? options[idx] : null; }
    var items = options.map(function (o, i) { return fill(i === idx ? TPL.radio_opt_on : TPL.radio_opt_off, { TEXT: inline(String(f(o)), false), I: i }); }).join("");
    var h = fill(TPL.radio_h, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), OPTIONS: items });
    if (!opts.horizontal) h = h.replace(TPL.radio_h_group_class, TPL.radio_v_group_class).replace(/aria-orientation="horizontal"/g, 'aria-orientation="vertical"').replace(/data-orientation="horizontal"/g, 'data-orientation="vertical"');
    if (opts.captions) h = h.replace(/(<p>[^<]*<\/p>)(<\/div><\/div><\/label>)/g, function (m, p, rest) { return p + rest; });
    app._w[w.key] = { type: "radio", options: options, on_change: opts.on_change, args: opts.args };
    this._place("radio|" + w.key + "|" + h, ec(opts.width === "stretch" ? "full" : "fit", h.replace('data-testid="stRadio"', 'data-testid="stRadio" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  Container.prototype.selectbox = function (label, options, opts) {
    opts = opts || {};
    var w = this._widget("selectbox", label, opts), app = this.app, S = app.state, f = fmtOpt(opts);
    if (!(w.key in S) || (S[w.key] !== null && options.indexOf(S[w.key]) < 0 && !opts.accept_new_options)) {
      var i0 = opts.index === null ? -1 : (opts.index === undefined ? 0 : opts.index);
      S[w.key] = i0 >= 0 && i0 < options.length ? options[i0] : null;
    }
    var v = S[w.key];
    var h = fill(TPL.selectbox, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), VALUE: v === null || v === undefined ? "" : esc(f(v)),
      PLACEHOLDER: esc(opts.placeholder !== undefined ? opts.placeholder : (options.length ? "Choose an option" : "No options to select")) });
    if (opts.disabled) h = h.replace("<input", "<input disabled");
    app._w[w.key] = { type: "selectbox", options: options, labels: options.map(function (o) { return String(f(o)); }), on_change: opts.on_change, args: opts.args, filter: opts.filter_mode || "fuzzy", accept_new: !!opts.accept_new_options, clearable: opts.index === null };
    this._place("sel|" + w.key + "|" + h, ec("full", h.replace('data-testid="stSelectbox"', 'data-testid="stSelectbox" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return v;
  };
  Container.prototype.multiselect = function (label, options, opts) {
    opts = opts || {};
    var w = this._widget("multiselect", label, opts), app = this.app, S = app.state, f = fmtOpt(opts);
    if (!(w.key in S) || !Array.isArray(S[w.key])) S[w.key] = (opts.default || []).filter(function (d) { return options.indexOf(d) >= 0; });
    else S[w.key] = S[w.key].filter(function (d) { return options.indexOf(d) >= 0; });
    var v = S[w.key];
    var chips = v.map(function (o, i) { return fill(TPL.ms_chip, { TEXT: esc(f(o)), I: i }); }).join("");
    var ph = opts.placeholder !== undefined ? opts.placeholder : (options.length ? "Choose options" : "No options to select");
    var h = fill(TPL.multiselect, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), CHIPS: chips, PLACEHOLDER: v.length ? "" : esc(ph), CLEAR: v.length ? TPL.ms_clear : "" });
    app._w[w.key] = { type: "multiselect", options: options, labels: options.map(function (o) { return String(f(o)); }), on_change: opts.on_change, args: opts.args, max: opts.max_selections };
    this._place("ms|" + w.key + "|" + h, ec("full", h.replace('data-testid="stMultiSelect"', 'data-testid="stMultiSelect" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return v.slice();
  };
  Container.prototype.number_input = function (label, opts) {
    opts = opts || {};
    var w = this._widget("number_input", label, opts), app = this.app, S = app.state;
    var isInt = [opts.value, opts.min_value, opts.max_value, opts.step].every(function (x) { return x === undefined || x === null || Number.isInteger(x); }) && !(opts.format && /f/.test(opts.format));
    if (!(w.key in S)) S[w.key] = opts.value !== undefined ? opts.value : (opts.min_value !== undefined && opts.min_value !== null ? opts.min_value : (isInt ? 0 : 0.0));
    var v = S[w.key];
    var dec = opts.format ? (opts.format.match(/\.(\d+)f/) || [0, isInt ? 0 : 2])[1] : (isInt ? 0 : 2);
    var shown = v === null || v === undefined ? "" : (isInt ? String(v) : Number(v).toFixed(+dec));
    var h = fill(TPL.number, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), VALUE: esc(shown), STEP: opts.step || (isInt ? 1 : 0.01),
      MIN: opts.min_value !== undefined && opts.min_value !== null ? opts.min_value : (isInt ? -9007199254740991 : -1.7976931348623157e308), MAX: opts.max_value !== undefined && opts.max_value !== null ? opts.max_value : (isInt ? 9007199254740991 : 1.7976931348623157e308) });
    if (opts.placeholder) h = h.replace('placeholder=""', 'placeholder="' + esc(opts.placeholder) + '"');
    app._w[w.key] = { type: "number", isInt: isInt, min: opts.min_value, max: opts.max_value, on_change: opts.on_change, args: opts.args };
    this._place("num|" + w.key + "|" + h, ec("full", h.replace('data-testid="stNumberInput"', 'data-testid="stNumberInput" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return v;
  };
  Container.prototype.text_input = function (label, opts) {
    opts = opts || {};
    var w = this._widget("text_input", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = opts.value !== undefined ? opts.value : "";
    var h = fill(TPL.text_input, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), VALUE: esc(S[w.key] || ""), PLACEHOLDER: esc(opts.placeholder || "") });
    if (opts.max_chars) h = h.replace("<input", '<input maxlength="' + opts.max_chars + '"');
    if (opts.type === "password") h = h.replace('type="text"', 'type="password"');
    if (opts.type === "date") h = h.replace('type="text"', 'type="date" style="color-scheme:dark"');
    app._w[w.key] = { type: "text", on_change: opts.on_change, args: opts.args };
    this._place("ti|" + w.key + "|" + h, ec("full", h.replace('data-testid="stTextInput"', 'data-testid="stTextInput" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  Container.prototype.text_area = function (label, opts) {
    opts = opts || {};
    var w = this._widget("text_area", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = opts.value !== undefined ? opts.value : "";
    var h = fill(TPL.text_area, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), VALUE: esc(S[w.key] || ""), PLACEHOLDER: esc(opts.placeholder || ""), ROWS: 3 });
    if (opts.height) h = h.replace("<textarea", '<textarea style="height:' + opts.height + 'px"');
    if (opts.max_chars) h = h.replace("<textarea", '<textarea maxlength="' + opts.max_chars + '"');
    app._w[w.key] = { type: "text", on_change: opts.on_change, args: opts.args };
    this._place("ta|" + w.key + "|" + h, ec("textarea", h.replace('data-testid="stTextArea"', 'data-testid="stTextArea" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  function sliderHtml(label, opts, vals, lo, hi, text, key) {
    var pct = function (v) { return hi === lo ? 0 : ((v - lo) / (hi - lo) * 100); };
    var p = vals.map(pct);
    var a = p.length > 1 ? p[0] : 0, b = p.length > 1 ? p[1] : p[0];
    var track = '<div class="' + TPL.slider_track_class + '" style="background: linear-gradient(to right, rgba(151, 166, 195, 0.25) ' + a + '%, rgb(255, 75, 75) ' + a + '%, rgb(255, 75, 75) ' + b + '%, rgba(151, 166, 195, 0.25) ' + b + '%);"></div>';
    var thumbs = vals.map(function (v, i) { return fill(TPL.slider_thumb, { LEFT: p[i], TEXT: esc(text(v)), VALUE: esc(v), ARIA: esc(label) }).replace("<input", '<input data-bd-thumb="' + i + '"'); }).join("");
    var ticks = fill(TPL.slider_ticks, { MIN: esc(text(lo)), MAX: esc(text(hi)) });
    return fill(TPL.slider, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), TRACK: track, THUMBS: thumbs, TICKS: ticks })
      .replace('data-testid="stSlider"', 'data-testid="stSlider" data-bdk="' + esc(key) + '"');
  }
  Container.prototype.slider = function (label, a, b, c, opts) {
    // st.slider(label, min_value, max_value, value, step) or with an options object
    if (typeof a === "object" && a !== null && !Array.isArray(a)) { opts = a; } else { opts = Object.assign({ min_value: a, max_value: b, value: c }, opts || {}); }
    var w = this._widget("slider", label, opts), app = this.app, S = app.state;
    var lo = opts.min_value, hi = opts.max_value;
    var isInt = [lo, hi, opts.step].every(function (x) { return x === undefined || Number.isInteger(x); });
    if (lo === undefined) lo = 0; if (hi === undefined) hi = isInt ? 100 : 1;
    if (!(w.key in S)) S[w.key] = opts.value !== undefined ? opts.value : lo;
    var v = S[w.key], range = Array.isArray(v), vals = range ? v.slice() : [v];
    var dec = isInt ? 0 : Math.max(2, ((String(opts.step || 0.01).split(".")[1] || "").length));
    var text = opts.text_func || function (x) { return opts.format ? fmtNum(opts.format, x) : isInt ? String(Math.round(x)) : Number(x).toFixed(dec); };
    app._w[w.key] = { type: "slider", lo: lo, hi: hi, step: opts.step || (isInt ? 1 : 0.01), range: range, text: text, on_change: opts.on_change, args: opts.args };
    var h = sliderHtml(label, opts, vals, lo, hi, text, w.key);
    this._place("sl|" + w.key + "|" + h, ec("full", h, w.userKey));
    return range ? v.slice() : v;
  };
  Container.prototype.select_slider = function (label, options, opts) {
    opts = opts || {};
    var w = this._widget("select_slider", label, opts), app = this.app, S = app.state, f = fmtOpt(opts);
    if (!(w.key in S)) S[w.key] = opts.value !== undefined ? opts.value : options[0];
    var v = S[w.key], range = Array.isArray(v);
    var idx = (range ? v : [v]).map(function (x) { var i = options.indexOf(x); return i < 0 ? 0 : i; });
    var text = function (i) { return String(f(options[Math.round(i)])); };
    app._w[w.key] = { type: "slider", lo: 0, hi: options.length - 1, step: 1, range: range, text: text, options: options, on_change: opts.on_change, args: opts.args };
    var h = sliderHtml(label, opts, idx, 0, options.length - 1, text, w.key);
    this._place("ss|" + w.key + "|" + h, ec("full", h, w.userKey));
    return range ? v.slice() : v;
  };
  function fmtNum(f, x) {
    var m = f.match(/%(\.(\d+))?([dfi%])/);
    if (!m) return String(x);
    var s = m[3] === "f" ? Number(x).toFixed(m[2] ? +m[2] : 6) : m[3] === "%" ? "%" : String(Math.round(x));
    return f.replace(m[0], s);
  }
  Container.prototype.checkbox = function (label, opts) {
    opts = opts || {};
    var w = this._widget("checkbox", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = !!opts.value;
    var h = fill(S[w.key] ? TPL.checkbox_on : TPL.checkbox_off, { LABEL: inline(String(label), false), ARIA: esc(label) });
    app._w[w.key] = { type: "checkbox", on_change: opts.on_change, args: opts.args };
    this._place("cb|" + w.key + "|" + h, ec("fit", h.replace('data-testid="stCheckbox"', 'data-testid="stCheckbox" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  Container.prototype.toggle = function (label, opts) {
    opts = opts || {};
    var w = this._widget("toggle", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = !!opts.value;
    var h = fill(S[w.key] ? TPL.toggle_on : TPL.toggle_off, { LABEL: inline(String(label), false), ARIA: esc(label) });
    app._w[w.key] = { type: "checkbox", on_change: opts.on_change, args: opts.args };
    this._place("tg|" + w.key + "|" + h, ec("fit", h.replace('data-testid="stCheckbox"', 'data-testid="stCheckbox" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  Container.prototype.button = function (label, opts) {
    opts = opts || {};
    var w = this._widget("button", label, opts), app = this.app;
    var h = fill(opts.type === "primary" ? TPL.button_primary : TPL.button, { LABEL: String(label).trim() ? inline(String(label), false) : "" }).replace('data-testid="stButton"', 'data-testid="stButton" data-bdk="' + esc(w.key) + '"');
    if (!String(label).trim()) h = h.replace(/<p>\s*<\/p>/, "");
    if (opts.disabled) h = h.replace("<button", "<button disabled");
    if (opts.help) h = h.replace("<button", '<button title="' + esc(opts.help) + '"');
    app._w[w.key] = { type: "button", on_click: opts.on_click, args: opts.args };
    var full = opts.use_container_width || opts.width === "stretch";
    this._place("btn|" + w.key + "|" + full + "|" + h, ec(full ? "full" : "fit", h, w.userKey));
    var hit = app._clicked === w.key;
    return hit;
  };
  Container.prototype.download_button = function (label, data, opts) {
    opts = opts || {};
    var w = this._widget("download_button", label, opts), app = this.app;
    var h = fill(TPL.download, { LABEL: inline(String(label), false) }).replace('data-testid="stDownloadButton"', 'data-testid="stDownloadButton" data-bdk="' + esc(w.key) + '"');
    if (opts.disabled) h = h.replace("<button", "<button disabled");
    app._w[w.key] = { type: "download", data: data, file_name: opts.file_name || "download", mime: opts.mime || "text/plain", on_click: opts.on_click, rerun: !!opts.rerun };
    var full = opts.use_container_width || opts.width === "stretch";
    this._place("dl|" + w.key + "|" + full + "|" + h, ec(full ? "full" : "fit", h, w.userKey));
    return app._clicked === w.key;
  };
  Container.prototype.file_uploader = function (label, opts) {
    opts = opts || {};
    var w = this._widget("file_uploader", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = null;
    var types = (opts.type || []).map(function (t) { return t.charAt(0) === "." ? t : "." + t; });
    var accept = types.length ? "application/streamlit," + types.join(",") : "";
    var instr = "200MB per file" + (types.length ? " \u2022 " + types.map(function (t) { return t.slice(1).toUpperCase(); }).join(", ") : "");
    var f = S[w.key];
    if (Array.isArray(f)) f = f.length ? { name: f[0].name + (f.length > 1 ? "  (+" + (f.length - 1) + " more)" : ""), size: f.reduce(function (a, x) { return a + (x.size || 0); }, 0) } : null;
    var h = f ? fill(TPL.file_uploader_with, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), ACCEPT: esc(accept), NAME: esc(f.name), SIZE: esc(sizeText(f.size)) })
      : fill(TPL.file_uploader, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), ACCEPT: esc(accept), INSTR: esc(instr) });
    app._w[w.key] = { type: "file", on_change: opts.on_change, args: opts.args, multiple: !!opts.multiple };
    if (opts.multiple) h = h.replace('type="file"/>', 'type="file" multiple=""/>');
    this._place("fu|" + w.key + "|" + h, ec("full", h.replace('data-testid="stFileUploader"', 'data-testid="stFileUploader" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return f;
  };

  // the color picker: a shade square, the rainbow bar and the color code under it (no R/G/B boxes)
  function hexToHsv(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return [0, 0, 1];
    var n = parseInt(m[1], 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
  }
  function hsvToHex(h, sat, v) {
    var c = v * sat, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return "#" + [r, g, b].map(function (q) { return ("0" + Math.round((q + m) * 255).toString(16)).slice(-2); }).join("").toUpperCase();
  }
  function openColorPicker(app, key, host) {
    var doc = host.ownerDocument, old = doc.querySelector(".bd-cp"); if (old) old.remove();
    var swatch = host.querySelector('[data-testid="stColorPickerBlock"]') || host;
    var hsv = hexToHsv(app.state[key]), cur = String(app.state[key] || "#FFFFFF").toUpperCase();
    var pop = doc.createElement("div"); pop.className = "bd-cp";
    pop.innerHTML = '<div class="bd-cp-sv"><div class="bd-cp-w"></div><div class="bd-cp-b"></div><i class="bd-cp-dot"></i></div><div class="bd-cp-hue"><i class="bd-cp-knob"></i></div><input class="bd-cp-hex" maxlength="7" spellcheck="false" aria-label="Color code">';
    doc.body.appendChild(pop);
    var r = swatch.getBoundingClientRect(), win = doc.defaultView;
    pop.style.left = Math.max(8, Math.min(r.left, win.innerWidth - 236)) + "px";
    pop.style.top = (r.bottom + 6 + 230 > win.innerHeight ? Math.max(8, r.top - 236) : r.bottom + 6) + "px";
    var sv = pop.querySelector(".bd-cp-sv"), hue = pop.querySelector(".bd-cp-hue"), inp = pop.querySelector(".bd-cp-hex");
    function paint(fromInput) {
      cur = hsvToHex(hsv[0], hsv[1], hsv[2]);
      sv.style.background = "hsl(" + hsv[0] + ",100%,50%)";
      pop.querySelector(".bd-cp-dot").style.cssText = "left:" + (hsv[1] * 100) + "%;top:" + ((1 - hsv[2]) * 100) + "%";
      pop.querySelector(".bd-cp-knob").style.left = (hsv[0] / 360 * 100) + "%";
      if (!fromInput) inp.value = cur;
      swatch.style.backgroundColor = cur;
    }
    function drag(el, fn) {
      var move = function (ev) { var b = el.getBoundingClientRect(), p = ev.touches ? ev.touches[0] : ev; fn(Math.min(1, Math.max(0, (p.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (p.clientY - b.top) / b.height))); paint(); ev.preventDefault(); };
      var up = function () { doc.removeEventListener("mousemove", move); doc.removeEventListener("mouseup", up); doc.removeEventListener("touchmove", move); doc.removeEventListener("touchend", up); };
      var down = function (ev) { move(ev); doc.addEventListener("mousemove", move); doc.addEventListener("mouseup", up); doc.addEventListener("touchmove", move, { passive: false }); doc.addEventListener("touchend", up); };
      el.addEventListener("mousedown", down); el.addEventListener("touchstart", down, { passive: false });
    }
    drag(sv, function (x, y) { hsv[1] = x; hsv[2] = 1 - y; });
    drag(hue, function (x) { hsv[0] = Math.min(359.9, x * 360); });
    inp.addEventListener("input", function () { var v = inp.value.trim(); if (!/^#/.test(v)) v = "#" + v; if (/^#[0-9a-f]{6}$/i.test(v)) { hsv = hexToHsv(v); paint(true); } });
    function close() {
      pop.remove(); doc.removeEventListener("mousedown", outside, true);
      if (cur !== String(app.state[key] || "").toUpperCase()) app.changed(key, cur);
    }
    function outside(ev) { if (!pop.contains(ev.target)) close(); }
    inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === "Escape") close(); });
    setTimeout(function () { doc.addEventListener("mousedown", outside, true); }, 0);
    paint();
  }
  function sizeText(n) { if (n < 1024) return n.toFixed(1) + "B"; if (n < 1048576) return (n / 1024).toFixed(1) + "KB"; return (n / 1048576).toFixed(1) + "MB"; }
  Container.prototype.color_picker = function (label, opts) {
    opts = opts || {};
    var w = this._widget("color_picker", label, opts), app = this.app, S = app.state;
    if (!(w.key in S)) S[w.key] = opts.value || "#000000";
    var h = fill(TPL.color_picker, { LABEL: labelHtml(label, opts.label_visibility, opts.help) }).replace(/(data-testid="stColorPickerBlock"[^>]*)>/, '$1 style="background-color: ' + esc(S[w.key]) + ';">');
    app._w[w.key] = { type: "color", on_change: opts.on_change, args: opts.args };
    this._place("cp|" + w.key + "|" + h, ec("fit", h.replace('data-testid="stColorPicker"', 'data-testid="stColorPicker" data-bdk="' + esc(w.key) + '"'), w.userKey));
    return S[w.key];
  };
  Container.prototype.pills = function (label, options, opts) {
    opts = opts || {};
    var w = this._widget("pills", label, opts), app = this.app, S = app.state, f = fmtOpt(opts), multi = opts.selection_mode === "multi";
    if (!(w.key in S)) S[w.key] = opts.default !== undefined ? opts.default : (multi ? [] : null);
    var v = S[w.key], on = function (o) { return multi ? (v || []).indexOf(o) >= 0 : v === o; };
    var items = options.map(function (o, i) { return fill(on(o) ? TPL.pill_on : TPL.pill_off, { TEXT: inline(String(f(o)), false) }).replace("<button", '<button data-bd-i="' + i + '"'); }).join("");
    var h = fill(TPL.pills, { LABEL: labelHtml(label, opts.label_visibility, opts.help), ARIA: esc(label), OPTIONS: items }).replace('data-testid="stButtonGroup"', 'data-testid="stButtonGroup" data-bdk="' + esc(w.key) + '"');
    app._w[w.key] = { type: "pills", options: options, multi: multi, on_change: opts.on_change, args: opts.args };
    this._place("pills|" + w.key + "|" + h, ec(opts.width === "stretch" ? "full" : "fit", h, w.userKey));
    return multi ? (v || []).slice() : v;
  };
  Container.prototype.chat_input = function (placeholder, opts) {
    opts = opts || {};
    var w = this._widget("chat_input", placeholder || "", opts), app = this.app;
    // the chat box itself (Streamlit's element), without the bottom bar around it in the template
    var inner = TPL.chat_input.slice(TPL.chat_input.indexOf('<div class="stChatInput'));
    inner = inner.slice(0, inner.length - "</div>".length * 5);       // (the element, block and bar closing tags)
    var h = inner.replace(/placeholder="[^"]*"/, 'placeholder="' + esc(placeholder || "Your message") + '"').replace(/aria-label="[^"]*" rows/, 'aria-label="' + esc(placeholder || "Your message") + '" rows').replace(/data-testid="stChatInput"/, 'data-testid="stChatInput" data-bdk="' + esc(w.key) + '"');
    app._w[w.key] = { type: "chat" };
    // at the top level of the page it goes in the bar stuck to the bottom of the window (Streamlit's stBottom)
    var where = this.kind === "main" && app.bottom ? app.bottom : this;
    where._place("chat_in|" + w.key + "|" + h, ec("full", h, w.userKey));
    var sub = app._chatSubmit && app._chatSubmit.key === w.key ? app._chatSubmit.text : null;
    return sub;
  };

  // ------------------------------------------------------------------ the app
  function createApp(o) {
    var mount = o.mount;
    mount.innerHTML = TPL.shell;
    var stApp = mount.querySelector('[data-testid="stApp"]');
    var sideSec = mount.querySelector('section[data-testid="stSidebar"]');
    // the sidebar: Streamlit's own structure, its content block emptied
    var sbTpl = html(TPL.sidebar);
    var sbVB = sbTpl.querySelector('[data-testid="stSidebarUserContent"] [data-testid="stVerticalBlock"]');
    while (sbVB.firstChild) sbVB.removeChild(sbVB.firstChild);
    sideSec.parentNode.replaceChild(sbTpl, sideSec);
    var mainVB = mount.querySelector('[data-testid="stMainBlockContainer"] > [data-testid="stVerticalBlock"]');
    var app = {
      state: {}, query_params: {}, _gen: 0, _runGen: 0, _open: {}, _w: {}, _seen: {}, _touched: [], _clicked: null, _running: false,
      script: o.script, mount: mount, stApp: stApp
    };
    try { var qp = new URLSearchParams(location.search); qp.forEach(function (v, k) { app.query_params[k] = v; }); } catch (e) {}
    var main = new Container(app, mainVB, "main"), side = new Container(app, sbVB, "sidebar");
    // the main section: a plain page (stMain), or with a chat box stuck to the bottom (stAppScrollToBottomContainer)
    var section = mount.querySelector("section.stMain"), bottomBar = section.querySelector('[data-testid="stBottom"]');
    var spacer = bottomBar.previousElementSibling;
    var anchor = document.createElement("div");
    anchor.setAttribute("data-testid", "stAppIframeResizerAnchor"); anchor.setAttribute("data-iframe-height", "true"); anchor.className = "st-emotion-cache-1dumvfu e15ve43o9";
    var bottom = new Container(app, bottomBar.querySelector('[data-testid="stBottomBlockContainer"] > [data-testid="stVerticalBlock"]'), "bottom");
    app.bottom = bottom;
    app.setChatLayout = function (on) {
      if (!!on === !!app._chatLayout && app._chatLayoutSet) return;
      app._chatLayout = !!on; app._chatLayoutSet = true;
      section.setAttribute("data-testid", on ? "stAppScrollToBottomContainer" : "stMain");
      if (on) { if (anchor.parentNode) anchor.remove(); section.appendChild(spacer); section.appendChild(bottomBar); }
      else { if (spacer.parentNode) spacer.remove(); if (bottomBar.parentNode) bottomBar.remove(); section.appendChild(anchor); }
    };
    app.setChatLayout(false);
    // `st`: the main area, plus the app-level API
    var st = main;
    st.sidebar = side; st.session_state = app.state; st.query_params = app.query_params; st.app = app;
    st.stop = function () { throw new StopRun(); };
    st.rerun = function () { throw new RerunNow(); };
    st.esc = esc; st.markdownToHtml = markdown;
    st.set_query_param = function (k, v) {
      app.query_params[k] = v;
      try { var u = new URL(location.href); u.searchParams.set(k, v); history.replaceState(null, "", u.pathname + u.search); } catch (e) {}
    };
    app.st = st;
    app.main = main; app.side = side;

    app.rerun = function (why) {
      app._gen++;
      if (app._running) return;           // the running script stops at its next element (RerunNow) and starts again
      run();
    };
    function run() {
      app._running = true;
      var gen = app._runGen = app._gen;
      var runClicked = app._clicked, runChat = app._chatSubmit;
      // (what each widget is, from the last run, stays readable until this run draws it again: a click that lands
      //  while a run is going still counts)
      var lastW = {}; for (var wk in app._w) lastW[wk] = app._w[wk];
      app._seen = {}; app._w = Object.create(lastW); app._touched = [];
      main._reset(); side._reset(); bottom._reset();
      var staleTimer = setTimeout(function () {
        if (gen !== app._runGen || !app._running) return;
        app._touched.forEach(function (c) { for (var i = c.cursor; i < c.slots.length; i++) c.slots[i].node.setAttribute("data-stale", "true"); });
      }, 500);
      var done = function (finished) {
        clearTimeout(staleTimer);
        app._running = false;
        // (a click made while this run was going is kept for the next run)
        if (app._clicked === runClicked) app._clicked = null;
        if (app._chatSubmit === runChat) app._chatSubmit = null;
        if (gen !== app._gen) { run(); return; }      // something changed while it ran: run again
        if (finished) {
          app._touched.forEach(function (c) { c._prune(); });
          app.setChatLayout(bottom.slots.length > 0);
          app._touched.forEach(function (c) { if (c._isContainer) { var wrap = c.el.parentNode; if (wrap) wrap.style.display = c.slots.length ? "" : "none"; } });
          (app._empties || []).forEach(function (e) { if (!e.slot.filled) e._clear(); });
        }
        app._empties = [];
        if (o.onRun) o.onRun(app);
      };
      Promise.resolve().then(function () { return app.script(st); }).then(function () { done(true); }, function (e) {
        if (e && e.name === "RerunNow") { done(false); if (gen === app._gen) { app._gen++; run(); } return; }
        if (e && e.name === "StopRun") { done(true); return; }
        console.error(e);
        try { main.error(String(e && e.message || e)); } catch (e2) {}
        done(true);
      });
    }
    // a widget changed: store, callbacks, run again
    function changed(key, value) {
      var w = app._w[key] || {};
      app.state[key] = value;
      if (w.on_change) { try { w.on_change.apply(null, w.args || []); } catch (e) { console.error(e); } }
      app.rerun();
    }
    app.changed = changed;
    bindEvents(app, mount);
    setupSidebar(app, mount);
    run();
    return app;
  }
  BA.createApp = createApp;
  BA.Container = Container;

  // ------------------------------------------------------------------ the sidebar's collapse / expand buttons (Streamlit's own states)
  var SB_CLOSED = "st-emotion-cache-d2myc6", HDR_CLOSED = "st-emotion-cache-wyoiad";
  var EXPAND_BTN = '<div class="stAppToolbar st-emotion-cache-14vh5up e1yxiy6j2" data-testid="stToolbar"><div class="st-emotion-cache-1j22a0y e1yxiy6j4"><div class="st-emotion-cache-jma0kd e1yxiy6j5"><div class="st-emotion-cache-8ezv7j e1yxiy6j3"><button kind="headerNoPadding" data-testid="stExpandSidebarButton" aria-label="" class="st-emotion-cache-1lweda ewrlt5x15"><span color="rgba(250, 250, 250, 0.6)" class="st-emotion-cache-2x5h05 ewh6kot2"><span color="rgba(250, 250, 250, 0.6)" data-testid="stIconMaterial" translate="no" class="st-emotion-cache-12bp31y ed4y4ls0">keyboard_double_arrow_right</span></span></button></div></div></div></div>';
  function setupSidebar(app, root) {
    var sec = root.querySelector('section[data-testid="stSidebar"]'), hdr = root.querySelector('header[data-testid="stHeader"]');
    var openCls = sec.className, hdrOpen = hdr.className;
    app.setSidebar = function (open) {
      sec.setAttribute("aria-expanded", open ? "true" : "false");
      sec.className = open ? openCls : openCls.replace(/st-emotion-cache-\w+/, SB_CLOSED);
      hdr.className = open ? hdrOpen : hdrOpen.replace(/st-emotion-cache-\w+/, HDR_CLOSED);
      hdr.innerHTML = open ? "" : EXPAND_BTN;
    };
    root.addEventListener("click", function (e) {
      if (e.target.closest('[data-testid="stSidebarCollapseButton"] button')) { e.preventDefault(); app.setSidebar(false); }
      else if (e.target.closest('[data-testid="stExpandSidebarButton"]')) { e.preventDefault(); app.setSidebar(true); }
    });
    if (window.matchMedia && window.matchMedia("(max-width: 640px)").matches) app.setSidebar(false);   // Streamlit's "auto": closed on phones
    // a phone: a tap anywhere outside the open sidebar closes it (Streamlit does the same), and so does picking a section
    var phone = function () { return window.matchMedia && window.matchMedia("(max-width: 800px)").matches; };
    var openNow = function () { return sec.getAttribute("aria-expanded") === "true"; };
    root.addEventListener("click", function (e) {
      if (!phone() || !openNow()) return;
      if (e.target.closest('[data-testid="stExpandSidebarButton"]')) return;
      if (!sec.contains(e.target)) { app.setSidebar(false); return; }
      if (e.target.closest('label[data-testid="stRadioOption"]') && e.target.closest(".st-key-category_radio")) setTimeout(function () { app.setSidebar(false); }, 150);
    }, true);
    // ...and so does a tap inside one of the page's own frames (the search bar, charts): those taps never reach this
    // page, so each frame is watched itself, and focus moving into a frame (typing in the search bar) counts too
    var watchFrame = function (f) {
      if (f._baSbWatch || sec.contains(f)) return; f._baSbWatch = 1;
      var hook = function () { try { f.contentDocument.addEventListener("pointerdown", function () { if (phone() && openNow()) app.setSidebar(false); }, true); } catch (e) {} };
      hook(); f.addEventListener("load", hook);
    };
    root.querySelectorAll("iframe").forEach(watchFrame);
    var frameQ = 0;
    new MutationObserver(function () { if (frameQ) return; frameQ = setTimeout(function () { frameQ = 0; root.querySelectorAll("iframe").forEach(watchFrame); }, 400); })
      .observe(root, { childList: true, subtree: true });
    window.addEventListener("blur", function () {
      setTimeout(function () { var a = document.activeElement; if (a && a.tagName === "IFRAME" && !sec.contains(a) && phone() && openNow()) app.setSidebar(false); }, 0);
    });
  }

  // ------------------------------------------------------------------ events (one listener for the whole app)
  function keyOf(el) { var w = el.closest("[data-bdk]"); return w ? w.getAttribute("data-bdk") : null; }
  function bindEvents(app, root) {
    var doc = root.ownerDocument;
    root.addEventListener("click", function (e) {
      var t = e.target;
      // expander: Streamlit opens and closes it in the browser, no rerun
      var sum = t.closest("summary");
      if (sum) {
        var exp = sum.closest("[data-bd-exp]");
        if (exp) { e.preventDefault(); var k = exp.getAttribute("data-bd-exp"); app._open[k] = !app._open[k]; toggleExpander(exp, app._open[k]); return; }
      }
      var tab = t.closest('[data-testid="stTab"]');
      if (tab) { var tabs = tab.closest("[data-bd-tabs]"); if (tabs) { var i = +tab.getAttribute("data-key"); app._open[tabs.getAttribute("data-bd-tabs")] = i; switchTab(tabs, i); } return; }
      var popBtn = t.closest('[data-testid="stPopoverButton"]');
      if (popBtn) { var pop = popBtn.closest("[data-bd-pop]"); var body = pop && pop.querySelector("[data-bd-popbody]"); if (body) { var open = body.style.display === "none"; closePopovers(root); if (open) { body.style.display = ""; body.style.position = "absolute"; body.style.zIndex = 1000; } } return; }
      var key = keyOf(t);
      if (!key) return;
      var w = app._w[key];
      if (!w) return;
      if (w.type === "radio") {
        var opt = t.closest('[data-testid="stRadioOption"]'); if (!opt) return;
        e.preventDefault();
        var idx = +opt.querySelector("input").value;
        if (w.options[idx] !== app.state[key]) app.changed(key, w.options[idx]);
      } else if (w.type === "checkbox") {
        if (t.closest("label")) { e.preventDefault(); app.changed(key, !app.state[key]); }
      } else if (w.type === "button") {
        var b = t.closest("button"); if (!b || b.disabled) return;
        app._clicked = key;
        if (w.on_click) { try { w.on_click.apply(null, w.args || []); } catch (er) { console.error(er); } }
        app.rerun();
      } else if (w.type === "download") {
        var db = t.closest("button"); if (!db || db.disabled) return;
        var data = typeof w.data === "function" ? w.data() : w.data;
        var blob = data instanceof Blob ? data : new Blob([data], { type: w.mime });
        var a = doc.createElement("a"); a.href = URL.createObjectURL(blob); a.download = w.file_name; doc.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
        if (w.on_click) { try { w.on_click(); } catch (er) {} }
        if (w.rerun) { app._clicked = key; app.rerun(); }
      } else if (w.type === "selectbox" || w.type === "multiselect") {
        if (t.closest('button[aria-label^="Remove "]')) {
          var chip = t.closest("[data-tag]"); var i2 = +chip.getAttribute("data-tag-index");
          var v = app.state[key].slice(); v.splice(i2, 1); app.changed(key, v); return;
        }
        if (t.closest('button[aria-label="Clear all"]')) { app.changed(key, []); return; }
        openDropdown(app, key, root.querySelector('[data-bdk="' + cssEsc(key) + '"]'));
      } else if (w.type === "pills") {
        var pb = t.closest("button[data-bd-i]"); if (!pb) return;
        var o = w.options[+pb.getAttribute("data-bd-i")];
        if (w.multi) { var cur = (app.state[key] || []).slice(), j = cur.indexOf(o); if (j >= 0) cur.splice(j, 1); else cur.push(o); app.changed(key, cur); }
        else app.changed(key, app.state[key] === o ? null : o);
      } else if (w.type === "file") {
        if (t.closest('[data-testid="stFileChipDeleteBtn"]')) { app.changed(key, null); return; }
        var inp = root.querySelector('[data-bdk="' + cssEsc(key) + '"] input[type=file]');
        if (inp && (t.closest("button") || t.closest('[data-testid="stFileUploaderDropzone"]'))) inp.click();
      } else if (w.type === "color") {
        if (t.closest(".bd-cp")) return;
        openColorPicker(app, key, t.closest("[data-bdk]"));
      }
    });
    doc.addEventListener("click", function (e) { if (!e.target.closest("[data-bd-pop]")) closePopovers(root); if (!e.target.closest(".bd-dd") && !e.target.closest('[data-testid="stSelectbox"],[data-testid="stMultiSelect"]')) closeDropdown(app); });
    // typed values: committed on Enter or when the box loses focus (like Streamlit)
    root.addEventListener("keydown", function (e) {
      var key = keyOf(e.target); if (!key) return;
      var w = app._w[key]; if (!w) return;
      if ((w.type === "text" || w.type === "number") && e.key === "Enter" && e.target.tagName === "INPUT") { commitText(app, key, e.target); }
      if ((w.type === "selectbox" || w.type === "multiselect") && e.target.getAttribute("role") === "combobox") {
        if (!app._dd || app._dd.key !== key) openDropdown(app, key, e.target.closest("[data-bdk]"));
        ddKey(app, e);
      }
      if (w.type === "chat" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); var tx = e.target.value.trim(); if (tx) { app._chatSubmit = { key: key, text: tx }; e.target.value = ""; app.rerun(); } }
    });
    root.addEventListener("input", function (e) {
      var key = keyOf(e.target); if (!key) return; var w = app._w[key];
      if (w && (w.type === "selectbox" || w.type === "multiselect") && app._dd && app._dd.key === key) { app._dd.filter = e.target.value; drawDropdown(app); }
    });
    function readFiles(app, key, list) {
      var files = [].slice.call(list || []); if (!files.length) return;
      var w = app._w[key] || {};
      if (!w.multiple) files = files.slice(0, 1);
      Promise.all(files.map(function (f) { return f.arrayBuffer().then(function (buf) { return { name: f.name, size: f.size, type: f.type, bytes: buf, getvalue: function () { return buf; } }; }); }))
        .then(function (got) { app.changed(key, w.multiple ? got : got[0]); });
    }
    root.addEventListener("focusout", function (e) {
      var key = keyOf(e.target); if (!key) return; var w = app._w[key];
      if (w && (w.type === "text" || w.type === "number") && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) commitText(app, key, e.target);
    });
    root.addEventListener("change", function (e) {
      var key = keyOf(e.target); if (!key) return; var w = app._w[key];
      if (w && w.type === "text" && e.target.type === "date") { commitText(app, key, e.target); return; }
      if (w && w.type === "file" && e.target.type === "file") {
        readFiles(app, key, e.target.files);
      }
    });
    root.addEventListener("dragover", function (e) { if (e.target.closest('[data-testid="stFileUploaderDropzone"]')) e.preventDefault(); });
    root.addEventListener("drop", function (e) {
      var z = e.target.closest('[data-testid="stFileUploaderDropzone"]'); if (!z) return; e.preventDefault();
      var key = keyOf(z); if (!key) return;
      readFiles(app, key, e.dataTransfer.files);
    });
    // sliders: drag a thumb (or click the bar); the number above it follows, the value is committed on release
    root.addEventListener("pointerdown", function (e) {
      var sl = e.target.closest('[data-testid="stSlider"]'); if (!sl) return;
      var key = sl.getAttribute("data-bdk"), w = app._w[key]; if (!w) return;
      var bar = sl.querySelector('[data-orientation="horizontal"][style*="position: relative"]') || sl.querySelector('[class*="e23vpic2"]');
      var r = bar.getBoundingClientRect();
      var cur = Array.isArray(app.state[key]) ? (w.options ? app.state[key].map(function (x) { return w.options.indexOf(x); }) : app.state[key].slice()) : [w.options ? w.options.indexOf(app.state[key]) : app.state[key]];
      var valAt = function (x) { var p = Math.min(1, Math.max(0, (x - r.left) / r.width)), v = w.lo + p * (w.hi - w.lo); v = Math.round((v - w.lo) / w.step) * w.step + w.lo; return +v.toFixed(10); };
      var which = 0;
      if (cur.length > 1) { var v0 = valAt(e.clientX); which = Math.abs(v0 - cur[0]) <= Math.abs(v0 - cur[1]) ? 0 : 1; }
      var move = function (ev) {
        var v = valAt(ev.clientX); cur[which] = v;
        if (cur.length > 1) { if (which === 0 && cur[0] > cur[1]) cur[0] = cur[1]; if (which === 1 && cur[1] < cur[0]) cur[1] = cur[0]; }
        var thumbs = sl.querySelectorAll('[class*="e23vpic3"]');
        cur.forEach(function (cv, i) { var p = w.hi === w.lo ? 0 : (cv - w.lo) / (w.hi - w.lo) * 100; if (thumbs[i]) { thumbs[i].style.left = p + "%"; var pp = thumbs[i].querySelector('[data-testid="stSliderThumbValue"] p'); if (pp) pp.textContent = w.text(cv); } });
        var track = sl.querySelector("." + TPL.slider_track_class.split(" ")[0]);
        if (track) { var a = cur.length > 1 ? (cur[0] - w.lo) / (w.hi - w.lo) * 100 : 0, b = (cur[cur.length - 1] - w.lo) / (w.hi - w.lo) * 100; track.style.background = "linear-gradient(to right, rgba(151, 166, 195, 0.25) " + a + "%, rgb(255, 75, 75) " + a + "%, rgb(255, 75, 75) " + b + "%, rgba(151, 166, 195, 0.25) " + b + "%)"; }
        if (app.onSliderMove) app.onSliderMove(sl);
      };
      var up = function () {
        doc.removeEventListener("pointermove", move); doc.removeEventListener("pointerup", up);
        var val = cur.map(function (x) { return w.options ? w.options[Math.round(x)] : x; });
        app.changed(key, val.length > 1 ? val : val[0]);
      };
      move(e);
      doc.addEventListener("pointermove", move); doc.addEventListener("pointerup", up);
      e.preventDefault();
    });
    // help icons: Streamlit's tooltip
    var tip = null;
    root.addEventListener("mouseover", function (e) {
      var b = e.target.closest("[data-bd-help]"); if (!b || !TPL.tooltip) return;
      if (tip) tip.remove();
      tip = html(fill(TPL.tooltip, { HTML: markdown(b.getAttribute("data-bd-help"), false) }));
      var r = b.getBoundingClientRect();
      tip.style.cssText = "position: fixed; z-index: 100000; left: " + Math.max(8, r.left - 140) + "px; top: " + (r.bottom + 6) + "px;";
      doc.body.appendChild(tip);
    });
    root.addEventListener("mouseout", function (e) { if (tip && e.target.closest("[data-bd-help]")) { tip.remove(); tip = null; } });
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, "\\$&"); }
  function commitText(app, key, el) {
    var w = app._w[key], v = el.value;
    if (w.type === "number") {
      if (v === "") v = null; else { v = Number(v); if (isNaN(v)) return; if (w.isInt) v = Math.round(v); if (w.min !== undefined && w.min !== null && v < w.min) v = w.min; if (w.max !== undefined && w.max !== null && v > w.max) v = w.max; }
    }
    if (v !== app.state[key]) app.changed(key, v);
  }
  function toggleExpander(exp, open) {
    var det = exp.querySelector("details"), sum = exp.querySelector("summary"), icon = exp.querySelector('summary [data-testid="stIconMaterial"]');
    var tOpen = html(TPL.expander_open), tClosed = html(TPL.expander_closed);
    var src = open ? tOpen : tClosed;
    if (open) det.setAttribute("open", ""); else det.removeAttribute("open");
    sum.className = src.querySelector("summary").className;
    if (icon) icon.textContent = open ? "keyboard_arrow_down" : "keyboard_arrow_right";
    var d = exp.querySelector('[data-testid="stExpanderDetails"]');
    if (open) d.removeAttribute("inert"); else d.setAttribute("inert", "");
  }
  function switchTab(tabs, i) {
    var list = tabs.querySelectorAll('[data-testid="stTab"]'), panels = tabs.querySelectorAll('[data-testid="stTabPanel"]');
    var on = html(TPL.tab_on.replace(/\{\{\w+\}\}/g, "")), off = html(TPL.tab_off.replace(/\{\{\w+\}\}/g, ""));
    list.forEach(function (t, k) {
      var sel = k === i;
      t.className = (sel ? on : off).className; t.setAttribute("aria-selected", sel); if (sel) t.setAttribute("data-selected", "true"); else t.removeAttribute("data-selected");
      var ind = t.querySelector(".react-aria-SelectionIndicator"); if (sel && !ind) t.insertAdjacentHTML("beforeend", '<div class="react-aria-SelectionIndicator"></div>'); if (!sel && ind) ind.remove();
    });
    panels.forEach(function (p, k) {
      var sel = k === i;
      p.className = sel ? TPL.tab_panel_on_class : TPL.tab_panel_off_class;
      if (sel) { p.removeAttribute("inert"); p.removeAttribute("data-inert"); p.setAttribute("tabindex", "0"); } else { p.setAttribute("inert", "true"); p.setAttribute("data-inert", "true"); p.removeAttribute("tabindex"); }
    });
  }
  function closePopovers(root) { root.querySelectorAll("[data-bd-popbody]").forEach(function (b) { b.style.display = "none"; }); }

  // ------------------------------------------------------------------ the select / multiselect dropdown
  function openDropdown(app, key, widget) {
    if (app._dd && app._dd.key === key) return;
    closeDropdown(app);
    var w = app._w[key]; if (!w || !widget) return;
    var input = widget.querySelector('input[role="combobox"]');
    app._dd = { key: key, widget: widget, input: input, filter: "", active: -1 };
    if (w.type === "selectbox" && input) { input.select(); }
    drawDropdown(app);
    if (input) input.focus();
  }
  function closeDropdown(app) { var sp_ = document.getElementById("bd-dd-space"); if (sp_) { sp_.remove(); if (window.__bqReportHeight) try { window.__bqReportHeight(); } catch (e) {} }
    if (app._dd) { if (app._dd.el) app._dd.el.remove(); var w = app._w[app._dd.key], inp = app._dd.input; if (inp && w && w.type === "selectbox") { var v = app.state[app._dd.key]; inp.value = v === null || v === undefined ? "" : w.labels[w.options.indexOf(v)] || ""; } app._dd = null; } }
  function matchList(w, q, multi, chosen) {
    q = (q || "").toLowerCase();
    var items = w.options.map(function (o, i) { return { o: o, i: i, l: w.labels[i] }; });
    if (multi) items = items.filter(function (x) { return chosen.indexOf(x.o) < 0; });
    if (!q) return items;
    if (w.filter === "prefix") return items.filter(function (x) { return x.l.toLowerCase().startsWith(q); });   // (page.js widens startsWith for player names)
    // Streamlit's fuzzy filter: the typed letters, in order
    return items.filter(function (x) { var l = x.l.toLowerCase(), j = 0; for (var k = 0; k < l.length && j < q.length; k++) if (l[k] === q[j]) j++; return j === q.length; });
  }
  function drawDropdown(app) {
    var dd = app._dd; if (!dd) return;
    var w = app._w[dd.key], multi = w.type === "multiselect", cur = app.state[dd.key];
    var items = matchList(w, dd.filter, multi, multi ? cur : []);
    dd.items = items;
    var grp = dd.widget.querySelector('[role="group"]'), host = grp.parentElement || dd.widget;
    var r = grp.getBoundingClientRect();
    var rowH = 40, height = Math.min(items.length, 7) * rowH || rowH;
    // Drops down right under its box (inside it, so it can never land anywhere else), styled like the home search's
    // list. Near the bottom of the page the page is made taller for as long as the list is open.
    var need = Math.min(Math.max(height, rowH), 300) + 12, below = window.innerHeight - r.bottom - 8;
    var sp = document.getElementById("bd-dd-space");
    if (below < need) {
      if (!sp) { sp = document.createElement("div"); sp.id = "bd-dd-space"; (document.querySelector('[data-testid="stMainBlockContainer"]') || document.body).appendChild(sp); }
      sp.style.height = (Math.ceil(need - below) + 16 + (parseFloat(sp.style.height) || 0)) + "px";
      if (window.__bqReportHeight) try { window.__bqReportHeight(); } catch (e) {}
    }
    var maxH = Math.min(Math.max(height, rowH), 300);
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    var html_ = '<div class="bd-dd" style="position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:1000"><div data-testid="' + (multi ? "stMultiSelectDropdown" : "stSelectboxVirtualDropdown") + '" dir="ltr" class="bd-ddl" ' +
      'style="position:static!important;max-height:' + maxH + 'px;border-radius:14px!important;overflow:hidden;border:1px solid #2a2823!important;background:#0f0f0d!important;' +
      'box-shadow:0 14px 34px rgba(0,0,0,.55)" data-placement="bottom"><div role="listbox" style="max-height:' + maxH + 'px;overflow:auto;padding:4px 0">' +
      (items.length ? items.map(function (x, k) {
        var sel = !multi && x.o === cur;
        return '<div class="bd-ddo' + (k === dd.active ? " on" : "") + '" role="option" data-bd-o="' + x.i + '" aria-selected="' + sel + '"' + (sel ? ' data-selected="true"' : "") + (k === dd.active ? ' data-focused="true"' : "") + '>' + esc(x.l) + "</div>";
      }).join("") : '<div class="bd-ddo" style="opacity:.6;cursor:default">No results</div>') +
      "</div></div></div>";
    if (dd.el) dd.el.remove();
    dd.el = html(html_);
    dd.el.addEventListener("mousedown", function (e) { e.preventDefault(); e.stopPropagation(); });
    dd.el.addEventListener("click", function (e) {
      e.stopPropagation();
      var o = e.target.closest("[data-bd-o]"); if (!o) return;
      choose(app, +o.getAttribute("data-bd-o"));
    });
    host.appendChild(dd.el);
    if (!document.getElementById("bd-dd-css")) {
      var cs = document.createElement("style"); cs.id = "bd-dd-css";
      cs.textContent = '.bd-ddo{display:flex;align-items:center;min-height:38px;padding:8px 14px;cursor:pointer;color:#ececea!important;font-size:15px;line-height:1.25;' +
        'background:transparent!important}.bd-ddo:hover,.bd-ddo.on{background:#1a1913!important;color:#ececea!important}' +
        '.bd-ddo[data-selected="true"]{color:#F5D370!important;font-weight:600}.bd-ddl [role=listbox]::-webkit-scrollbar{width:6px}' +
        '.bd-ddl [role=listbox]::-webkit-scrollbar-thumb{background:#3A362E;border-radius:3px}';
      document.head.appendChild(cs);
    }
    var on_ = dd.el.querySelector(".bd-ddo.on"); if (on_) on_.scrollIntoView({ block: "nearest" });
  }
  function choose(app, i) {
    var dd = app._dd, w = app._w[dd.key], key = dd.key, o = w.options[i];
    if (w.type === "multiselect") {
      var cur = (app.state[key] || []).slice(); if (w.max && cur.length >= w.max) return;
      cur.push(o); closeDropdown(app); app.changed(key, cur);
    } else { closeDropdown(app); if (o !== app.state[key]) app.changed(key, o); }
  }
  function ddKey(app, e) {
    var dd = app._dd; if (!dd) return;
    if (e.key === "ArrowDown") { e.preventDefault(); dd.active = Math.min((dd.items || []).length - 1, dd.active + 1); drawDropdown(app); }
    else if (e.key === "ArrowUp") { e.preventDefault(); dd.active = Math.max(0, dd.active - 1); drawDropdown(app); }
    else if (e.key === "Enter") { e.preventDefault(); var it = (dd.items || [])[dd.active < 0 ? 0 : dd.active]; if (it) choose(app, it.i); }
    else if (e.key === "Escape") { closeDropdown(app); }
  }
})();
