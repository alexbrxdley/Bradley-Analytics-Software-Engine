/* The dashboard's Python side, in the visitor's browser: Pyodide (Python compiled for the web) runs the dashboard's
   own code (streamlit/app.py and its modules, unchanged) with a small Streamlit stand-in (dashboard/py/streamlit),
   in this Web Worker so the page never freezes while it works. Each interaction arrives as {type:"run"}; the
   elements it draws go back as {type:"batch"} messages, then {type:"done"}. */
// Python itself and its packages are served by the site (dashboard/build.py puts them in /dashboard/pyodide/)
import { loadPyodide } from "./pyodide/pyodide.mjs";

const HERE = new URL("./", self.location.href).href;               // .../dashboard/
const VERSION = new URL(self.location.href).searchParams.get("v") || "1";
const progress = (stage) => self.postMessage({ type: "progress", stage });

let py = null, runJson = null, session = null, extras = null;

const PACKAGES = ["numpy", "pandas", "matplotlib", "pillow", "requests", "pyodide-http", "networkx", "python-dateutil", "pytz", "tzdata"];

// every file the start needs is requested at once, while Python itself is still loading (the browser keeps them, so
// Pyodide's own requests for them a moment later are answered at once instead of one after another)
const lock = fetch(HERE + "pyodide/pyodide-lock.json").then((r) => r.json()).catch(() => null);
const app = fetch(HERE + "app.zip?v=" + VERSION).then((r) => { if (!r.ok) throw new Error("app.zip: HTTP " + r.status); return r.arrayBuffer(); });
const wheels = fetch(HERE + "pyodide/extra/wheels.json?v=" + VERSION).then((r) => r.json())
  .then((list) => Promise.all(list.map((w) => fetch(HERE + "pyodide/extra/" + w).then((r) => { if (!r.ok) throw new Error(w + ": HTTP " + r.status); return r.arrayBuffer(); }))));
app.catch(() => {}); wheels.catch(() => {});
lock.then((l) => {
  if (!l || !l.packages) return;
  const need = new Set(), todo = PACKAGES.slice();
  while (todo.length) { const n = todo.pop(); if (need.has(n) || !l.packages[n]) continue; need.add(n); todo.push(...(l.packages[n].depends || [])); }
  need.forEach((n) => fetch(HERE + "pyodide/" + l.packages[n].file_name).catch(() => {}));
});

async function boot() {
  progress("python");
  py = await loadPyodide({ indexURL: HERE + "pyodide/", lockFileURL: HERE + "pyodide/pyodide-lock.json" });
  progress("packages");
  await py.loadPackage(PACKAGES, { messageCallback: () => {} });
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
  if (!new URL(self.location.href).searchParams.get("nowarm")) {
    progress("warm");
    try { py.runPython("ba_session.warm()"); } catch (e) { console.warn("warm-up:", e); }
  }
  // the less common packages load while the first page is on screen
  extras = py.loadPackage(["scipy"]).catch(() => {});
}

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
      if (runs++ > 0 && extras) await extras;
      const run = m.run;
      try {
        runJson(session, m.json, (json) => self.postMessage({ type: "batch", run, json }));
        self.postMessage({ type: "done", run });
      } catch (err) {
        self.postMessage({ type: "done", run, error: String(err && err.message || err).slice(0, 2000) });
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
