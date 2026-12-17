"""
Runs the dashboard (streamlit/app.py) the way Streamlit's server did, inside the visitor's browser (Pyodide in a Web
Worker) -- or, for testing, in ordinary Python behind a local test server.

    session = Session(app_root)                 # once
    session.run(request, sink)                  # every interaction: request = {"changes", "clicked", "query", ...}

Each run applies what the person changed, runs the callbacks, runs app.py top to bottom and hands every element to
`sink` (a dict per element; the page draws them). st.rerun() starts the run again at once; st.stop() ends it.
"""
import json
import os
import sys
import time
import traceback

import streamlit as st

_IN_BROWSER = sys.platform == "emscripten"


def _seed_logos(app_root):
    """The team logos prepared when the site was published (dashboard/build.py): the logo grids use them at once."""
    path = os.path.join(app_root, "dashboard", "logo_uris.json")
    if not os.path.exists(path):
        return
    try:
        with open(path) as f:
            uris = json.load(f)
        if not uris:
            return
        import team_grid
        until = time.time() + 7 * 86400
        for name, uri in uris.items():
            team_grid._logo_cache[name] = (until, uri)
            team_grid._SOURCES[name] = {"source": "site build", "kind": "png", "bytes": 0, "fallback": False}
    except Exception:  # noqa: BLE001
        pass


def _app_code(script):
    """app.py's compiled code: from the bytecode made ahead of time (dashboard/pycompile.py) when it's there and for
    this Python, otherwise compiled from the source now."""
    try:
        import importlib.util
        import marshal
        with open(importlib.util.cache_from_source(script), "rb") as f:
            data = f.read()
        if data[:4] == importlib.util.MAGIC_NUMBER:
            return marshal.loads(data[16:])
    except Exception:  # noqa: BLE001
        pass
    with open(script, encoding="utf-8") as f:
        return compile(f.read(), script, "exec")


class Session:
    def __init__(self, app_root, origin=""):
        self.app_root = os.path.abspath(app_root)
        self.script = os.path.join(self.app_root, "streamlit", "app.py")
        st._APP_ROOT = self.app_root
        app_dir = os.path.dirname(self.script)
        if app_dir not in sys.path:
            sys.path.insert(0, app_dir)
        os.chdir(app_dir)
        if _IN_BROWSER:
            import ba_browser
            ba_browser.install(origin, self.app_root)
        _seed_logos(self.app_root)
        self.code = _app_code(self.script)
        self.first = True
        self.first_run = True

    def warm(self):
        """Runs Home once with nothing shown (imports every module) -- done while Python starts in the browser."""
        if self.first_run:
            self._once({}, None, lambda d: None)
            self.first_run = False
            st._rt.sent = set()

    def run(self, request, sink):
        """One interaction. Returns once the page is fully drawn (after any st.rerun() runs too)."""
        rt = st._rt
        rt.sink = sink
        if self.first or request.get("query") is not None:
            if self.first:
                object.__setattr__(rt.query, "_d", {k: v for k, v in (request.get("query") or {}).items()})
                # a link to a section (the website's "?dash=Your+Team" -> the dashboard's ?open=...): app.py's own
                # navigation, applied before its sidebar is drawn
                if rt.query._d.get("open"):
                    rt.state._d["pending_nav_target"] = str(rt.query._d.pop("open"))
                # a Database address (the website's /players/jayson-tatum opens ?db=players/jayson-tatum): the warm-up
                # run already started the session, so it goes the way the Database page's own links do
                if rt.query._d.get("db"):
                    rt.state._d["_db_nav"] = {"db": str(rt.query._d["db"])}
            self.first = False
        rt.context = request.get("context") or rt.context
        if isinstance(request.get("nav"), dict):
            # the website's Database page (Back / Forward) or a Database link on the page: app.py goes there
            rt.state._d["_db_nav"] = request["nav"]
        if request.get("first"):
            rt.sent = set()                     # a freshly opened page has none of the pictures yet
        changes, clicked = request.get("changes") or {}, request.get("clicked")
        if self.first_run and (changes or clicked):
            # the page was first drawn from a saved copy of Home (while Python was starting): run Home once,
            # unseen, so the widgets the person used are known here, then apply what they did
            self._once({}, None, lambda d: None)
        self.first_run = False
        for _ in range(25):                      # st.rerun() loops are cut off, as Streamlit eventually would be
            rerun = self._once(changes, clicked, sink)
            changes, clicked = {}, None
            if not rerun:
                break
            sink({"op": "rerun"})
        if _IN_BROWSER:
            import ba_browser
            ba_browser.after_run()

    def _once(self, changes, clicked, sink):
        rt = st._rt
        rt.sink = sink
        rt.begin(changes, clicked)
        g = {"__name__": "__main__", "__file__": self.script, "__builtins__": __builtins__}
        completed, rerun = True, False
        try:
            exec(self.code, g)
        except st.StopException:
            pass
        except st.RerunException:
            completed, rerun = False, True
        except Exception as e:  # noqa: BLE001 -- shown on the page, the way Streamlit shows an app's error
            self._show_error(e)
        except BaseException as e:
            if type(e).__name__ == "BA_NeedPackage":     # (a package still loading: the Worker waits for it, then redraws)
                rt.end(False)
                sink({"op": "rerun"})
            raise
        rt.end(completed)
        return rerun

    def _show_error(self, e):
        where = st._rt.ctx[-1] if st._rt.ctx else "main"
        if type(e).__name__ == "NBAStatsUnavailable":
            st._emit("warning", where, body="The NBA's stats site isn't answering right now, so this can't be loaded. "
                     "It usually comes back within a minute or two - press RUN again or reopen the page then.",
                     opts={"icon": "⏳"})
            return
        tb = traceback.format_exception(type(e), e, e.__traceback__)
        st._emit("exception", where, body=f"{type(e).__name__}: {e}", trace="".join(tb))


def run_json(session, request_json, post):
    """The Worker's entry point: request as JSON text; every element posted as JSON text."""
    request = json.loads(request_json)
    batch = []
    last = [time.time()]

    def sink(d):
        batch.append(d)
        now = time.time()
        # elements go out in small batches as they are made, so a page shows its top while the rest still loads
        if len(batch) >= 40 or now - last[0] > 0.05 or d.get("op") in ("spinner", "rerun"):
            post(json.dumps(batch, separators=(",", ":")))
            batch.clear()
            last[0] = now
    def flush():
        if batch:
            post(json.dumps(batch, separators=(",", ":")))
            batch.clear()
            last[0] = time.time()
    st._rt.flush = flush
    try:
        session.run(request, sink)
    finally:
        if batch:
            post(json.dumps(batch, separators=(",", ":")))
