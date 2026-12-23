/* The dashboard's Python side, in the visitor's browser: Pyodide (Python compiled for the web) runs the dashboard's
   own code (streamlit/app.py and its modules, unchanged) with a small Streamlit stand-in (dashboard/py/streamlit),
   in this Web Worker so the page never freezes while it works. Each interaction arrives as {type:"run"}; the
   elements it draws go back as {type:"batch"} messages, then {type:"done"}. */
// Python itself and its packages are served by the site, in a folder named after their contents (dashboard/build.py
// writes its name to pyodide.json): browsers keep those files, and a new version always comes from a new folder

const HERE = new URL("./", self.location.href).href;               // .../dashboard/
const VERSION = new URL(self.location.href).searchParams.get("v") || "1";
const progress = (stage) => self.postMessage({ type: "progress", stage });

let py = null, runJson = null, session = null, extras = null;

const PACKAGES = ["numpy", "pandas", "matplotlib", "pillow", "requests", "pyodide-http", "networkx", "python-dateutil", "pytz", "tzdata"];
const NEEDED = ["numpy", "pandas", "requests", "pyodide_http", "dateutil", "pytz"];

const where = fetch(HERE + "pyodide.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
  .then((j) => HERE + (j && j.dir ? j.dir : "pyodide/"));
// every file the start needs is requested at once, while Python itself is still loading (the browser keeps them, so
// Pyodide's own requests for them a moment later are answered at once instead of one after another)
const lock = where.then((base) => fetch(base + "pyodide-lock.json")).then((r) => r.json()).catch(() => null);
const app = fetch(HERE + "app.zip?v=" + VERSION).then((r) => { if (!r.ok) throw new Error("app.zip: HTTP " + r.status); return r.arrayBuffer(); });
const wheels = where.then((base) => fetch(base + "extra/wheels.json?v=" + VERSION).then((r) => r.json())
  .then((list) => Promise.all(list.map((w) => fetch(base + "extra/" + w).then((r) => { if (!r.ok) throw new Error(w + ": HTTP " + r.status); return r.arrayBuffer(); })))));
app.catch(() => {}); wheels.catch(() => {});
Promise.all([where, lock]).then(([base, l]) => {
  if (!l || !l.packages) return;
  const need = new Set(), todo = PACKAGES.slice();
  while (todo.length) { const n = todo.pop(); if (need.has(n) || !l.packages[n]) continue; need.add(n); todo.push(...(l.packages[n].depends || [])); }
  need.forEach((n) => fetch(base + l.packages[n].file_name).catch(() => {}));
});

async function boot() {
  progress("python");
  const base = await where;
  const { loadPyodide } = await import(base + "pyodide.mjs");
  py = await loadPyodide({ indexURL: base, lockFileURL: base + "pyodide-lock.json" });
  progress("packages");
  const failed = [];
  await py.loadPackage(PACKAGES, { messageCallback: () => {}, errorCallback: (m) => failed.push(m) });
  // a package that didn't load (a network hiccup, or a file the browser kept from before): tried once more
  const missing = () => py.runPython("import importlib.util as u; [m for m in " + JSON.stringify(NEEDED) + " if u.find_spec(m) is None]").toJs();
  let gone = missing();
  if (gone.length) {
    await py.loadPackage(PACKAGES, { messageCallback: () => {}, errorCallback: () => {}, checkIntegrity: false });
    gone = missing();
  }
  if (gone.length) {
    // still missing: the browser is holding a broken or half-downloaded copy (a deploy, a dropped connection). Fetch each
    // of those packages' files fresh from the site (that replaces the browser's copy), wait a moment, and try once more
    const l = await lock, need = new Set(), todo = PACKAGES.slice();
    while (l && l.packages && todo.length) { const n = todo.pop(); if (need.has(n) || !l.packages[n]) continue; need.add(n); todo.push(...(l.packages[n].depends || [])); }
    await Promise.all([...need].map((n) => fetch(base + l.packages[n].file_name, { cache: "reload" }).then((r) => r.arrayBuffer()).catch(() => {})));
    await new Promise((r) => setTimeout(r, 800));
    await py.loadPackage(PACKAGES, { messageCallback: () => {}, errorCallback: () => {}, checkIntegrity: false });
    gone = missing();
    if (gone.length) throw new Error("Python packages didn't load (" + gone.join(", ") + "). " + (failed[0] || ""));
  }
  progress("app");
  py.unpackArchive(await app, "zip", { extractDir: "/app" });
  // the pure-Python packages that aren't part of Pyodide (nba_api, openpyxl, ...): unpacked straight into place
  const site = py.runPython("import sysconfig; sysconfig.get_paths()['purelib']");
  for (const buf of await wheels) py.unpackArchive(buf, "wheel", { extractDir: site });
  py.runPython(`
import os, sys
os.environ["MPLBACKEND"] = "Agg"
sys.path.insert(0, "/app/dashboard/py")
import importlib; importlib.invalidate_caches()
`);
  progress("start");
  py.globals.set("BA_ORIGIN", self.location.origin);
  py.runPython(`
import ba_runtime
ba_session = ba_runtime.Session("/app", BA_ORIGIN)
`);
  runJson = py.globals.get("ba_runtime").run_json;
  session = py.globals.get("ba_session");
  // draw Home once, unseen: every module gets imported now, while the person looks at the page, not on their first click
  // (not when the page opens straight on a Database page: its own first run does the importing)
  // (skipped when a click is already waiting: that click's own page does the importing, and opens sooner)
  if (!new URL(self.location.href).searchParams.get("nowarm") && !queue.length) {
    progress("warm");
    try { py.runPython("ba_session.warm()"); } catch (e) { console.warn("warm-up:", e); }
  }
  // the less common packages (SciPy: a few charts only) load in the background; a page that needs one before it's
  // there stops, waits for it, and is drawn again (BA_NeedPackage below)
  extras = py.loadPackage(["scipy"], { messageCallback: () => {} }).catch(() => {}).then(() => { extrasDone = true; try { py.runPython("import sys; sys._ba_extras = True"); } catch (e) {} });
  py.runPython(`
import sys, importlib.abc
class BA_NeedPackage(BaseException):
    pass
class _BAWait(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path=None, target=None):
        if name.split(".")[0] == "scipy" and not getattr(sys, "_ba_extras", False):
            raise BA_NeedPackage(name)
        return None
sys.meta_path.insert(0, _BAWait())
`);
}
let extrasDone = false;

const booting = boot().then(
  () => self.postMessage({ type: "ready" }),
  (err) => { self.postMessage({ type: "boot-error", error: String(err && err.message || err) }); throw err; }
);

const queue = [];
let busy = false, runs = 0;
async function pump() {
  if (busy) return;
  busy = true;
  try {
    await booting;
    while (queue.length) {
      // several interactions waiting: one run with all of their changes (the page only shows the last anyway)
      let m = queue.shift();
      while (queue.length) {
        const next = queue.shift(), a = JSON.parse(m.json), b = JSON.parse(next.json);
        b.changes = Object.assign({}, a.changes || {}, b.changes || {});
        if (!b.clicked && a.clicked) b.clicked = a.clicked;
        if (a.query && !b.query) b.query = a.query;
        self.postMessage({ type: "done", run: m.run, superseded: true });
        m = { run: next.run, json: JSON.stringify(b) };
      }
      runs++;
      const run = m.run;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          runJson(session, m.json, (json) => self.postMessage({ type: "batch", run, json }));
          self.postMessage({ type: "done", run });
        } catch (err) {
          const msg = String(err && err.message || err);
          if (attempt === 0 && /BA_NeedPackage/.test(msg) && extras) {
            await extras; py.runPython("import sys; sys._ba_extras = True"); continue;
          }
          self.postMessage({ type: "done", run, error: msg.slice(0, 2000) });
        }
        break;
      }
      await new Promise((r) => setTimeout(r, 0));     // let interactions made meanwhile arrive
    }
  } catch (err) {
    while (queue.length) self.postMessage({ type: "done", run: queue.shift().run, error: "The dashboard couldn't start: " + String(err && err.message || err) });
  } finally {
    busy = false;
    idleWarm();
  }
}

// matplotlib is imported the first time a chart needs it (streamlit/lazy_mpl.py), so pages without charts open
// seconds sooner; once the first page is on screen and nothing is waiting, it's imported here, unseen
let mplWarm = false;
function idleWarm() {
  if (mplWarm || !py) return;
  setTimeout(() => {
    if (mplWarm || busy || queue.length) return;
    mplWarm = true;
    try { py.runPython("import matplotlib.pyplot"); } catch (e) { console.warn("matplotlib warm-up:", e); }
  }, 1200);
}

self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === "run") { queue.push(m); pump(); }
};
