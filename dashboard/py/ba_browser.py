"""
What the dashboard's Python needs to run inside a browser (Pyodide), installed once before app.py first runs:

* Web requests go through the browser (pyodide_http: requests -> XMLHttpRequest, allowed in a Web Worker). The NBA's
  sites, pbpstats and picture hosts don't let a browser read them directly, so those addresses are sent to the
  website's own server instead (worker/src/nba.js): stats.nba.com -> /nba/stats/..., cdn.nba.com -> /nba/cdn/...,
  api.pbpstats.com -> /nba/pbp/..., pictures -> /img?u=....
* Private keys never reach the browser: the AI (Groq) and the Community Uploads store (GitHub) are reached through
  the website's server too (/ai, /gh), which adds the keys there.
* A browser tab has no threads: background refreshes run after the page is drawn, and thread pools run their jobs
  one after another.
"""
import concurrent.futures
import os
import re
import sys
import threading
import time
import urllib.parse

import streamlit as st

ORIGIN = ""
_LATER = []

_IMG_HOSTS = re.compile(r"^https?://(www\.2kratings\.com|cdn\.nba\.com/(headshots|logos)|a\.espncdn\.com)/", re.I)
_DROP_HEADERS = {"user-agent", "referer", "origin", "host", "connection", "accept-encoding", "cookie",
                 "x-nba-stats-origin", "x-nba-stats-token", "sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform",
                 "sec-fetch-dest", "sec-fetch-mode", "sec-fetch-site", "pragma", "cache-control", "dnt",
                 "upgrade-insecure-requests"}


def rewrite(url):
    """An outside address -> the website's own route for it (unchanged when the browser can read it directly)."""
    u = str(url)
    if _IMG_HOSTS.match(u):
        return f"{ORIGIN}/img?u={urllib.parse.quote(u, safe='')}"
    m = re.match(r"^https?://stats\.nba\.com/stats/(.*)$", u, re.I)
    if m:
        return f"{ORIGIN}/nba/stats/{m.group(1)}"
    m = re.match(r"^https?://cdn\.nba\.com/(.*)$", u, re.I)
    if m:
        return f"{ORIGIN}/nba/cdn/{m.group(1)}"
    m = re.match(r"^https?://api\.pbpstats\.com/(.*)$", u, re.I)
    if m:
        return f"{ORIGIN}/nba/pbp/{m.group(1)}"
    return u


def _install_requests():
    import pyodide_http
    pyodide_http.patch_all()
    import requests

    original = requests.Session.request

    def request(self, method, url, *args, **kwargs):
        new = rewrite(url)
        if new != url:
            hdrs = kwargs.get("headers") or {}
            kwargs["headers"] = {k: v for k, v in hdrs.items() if str(k).lower() not in _DROP_HEADERS}
            self.headers = requests.structures.CaseInsensitiveDict(
                {k: v for k, v in self.headers.items() if str(k).lower() not in _DROP_HEADERS})
        kwargs.pop("proxies", None)
        flush = getattr(st._rt, "flush", None)
        if flush:
            flush()                      # what's drawn so far goes to the page before waiting on the network
        return original(self, method, new, *args, **kwargs)

    requests.Session.request = request

    import urllib.request as ur
    _urlopen = ur.urlopen

    def urlopen(url, *a, **k):
        if isinstance(url, str):
            url = rewrite(url)
        elif hasattr(url, "full_url"):
            url.full_url = rewrite(url.full_url)
            for h in list(url.headers):
                if h.lower() in _DROP_HEADERS:
                    del url.headers[h]
        return _urlopen(url, *a, **k)
    ur.urlopen = urlopen


class _SyncExecutor(concurrent.futures.Executor):
    """ThreadPoolExecutor without threads: each job runs as it's submitted."""

    def __init__(self, max_workers=None, thread_name_prefix="", initializer=None, initargs=()):
        if initializer:
            initializer(*initargs)

    def submit(self, fn, /, *args, **kwargs):
        f = concurrent.futures.Future()
        try:
            f.set_result(fn(*args, **kwargs))
        except BaseException as e:  # noqa: BLE001
            f.set_exception(e)
        return f

    def shutdown(self, wait=True, *, cancel_futures=False):
        return None


def _install_threads():
    concurrent.futures.ThreadPoolExecutor = _SyncExecutor
    try:
        import concurrent.futures.thread as cft
        cft.ThreadPoolExecutor = _SyncExecutor
    except Exception:  # noqa: BLE001
        pass

    def start(self):
        _LATER.append(self)          # background work: after the page is drawn
    threading.Thread.start = start
    threading.Thread.join = lambda self, timeout=None: None
    threading.Thread.is_alive = lambda self: self in _LATER


def _install_sleep():
    # time.sleep in a browser tab: a short pause (waits between retries) without freezing for long
    real = time.sleep

    def sleep(s):
        end = time.time() + min(float(s or 0), 3.0)
        while time.time() < end:
            pass
    time.sleep = sleep
    time._ba_real_sleep = real


def _install_keys():
    # the app checks these to switch features on; the real keys are added by the website's server
    st.secrets._d.update({"GROQ_API_KEY": "website", "GITHUB_TOKEN": "website", "GITHUB_REPO": "site",
                          "GITHUB_BRANCH": "community-data"})
    os.environ["BA_GITHUB_API"] = f"{ORIGIN}/gh"
    os.environ["BA_AI_URL"] = f"{ORIGIN}/ai/chat"


def _install_lazy_files(app_root):
    """Big files left out of app.zip (listed in dashboard/lazy.json) are fetched from the site the first time the
    code opens them."""
    import builtins
    import json
    try:
        with open(os.path.join(app_root, "dashboard", "lazy.json")) as f:
            lazy = {os.path.normpath(os.path.join(app_root, k)): v for k, v in json.load(f).items()}
    except Exception:  # noqa: BLE001
        return
    if not lazy:
        return
    real_open, real_exists, real_isfile = builtins.open, os.path.exists, os.path.isfile

    def fetch(path):
        import requests
        r = requests.get(f"{ORIGIN}/dashboard/{lazy[path]}", timeout=60)
        r.raise_for_status()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with real_open(path, "wb") as f:
            f.write(r.content)
        lazy.pop(path, None)

    def lazy_open(file, *a, **k):
        if isinstance(file, (str, os.PathLike)):
            p = os.path.normpath(os.path.abspath(os.fspath(file)))
            if p in lazy and not real_exists(p):
                fetch(p)
        return real_open(file, *a, **k)

    def exists(p):
        try:
            if os.path.normpath(os.path.abspath(os.fspath(p))) in lazy:
                return True
        except TypeError:
            pass
        return real_exists(p)

    def isfile(p):
        try:
            if os.path.normpath(os.path.abspath(os.fspath(p))) in lazy:
                return True
        except TypeError:
            pass
        return real_isfile(p)
    builtins.open = lazy_open
    os.path.exists = exists
    os.path.isfile = isfile


def install(origin, app_root="/app"):
    global ORIGIN
    ORIGIN = origin.rstrip("/")
    os.environ.setdefault("MPLBACKEND", "Agg")
    _install_lazy_files(app_root)
    _install_requests()
    _install_threads()
    _install_sleep()
    _install_keys()


def after_run():
    """Background jobs the run started (data refreshes) -- now that the page is drawn."""
    jobs, _LATER[:] = list(_LATER), []
    for t in jobs:
        try:
            t.run()
        except Exception:  # noqa: BLE001
            pass
