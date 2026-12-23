"""
Builds the website dashboard's files into the published site (run by .github/workflows/publish-site.yml after Jekyll):

  python dashboard/build.py _site/dashboard

  app.zip    the dashboard's own Python code and data, which the visitor's browser runs (docs/dashboard/worker.js):
             streamlit/ (app.py and its modules, components, assets), data/, the Streamlit stand-in (dashboard/py),
             the two pictures app.py shows, and the few website files the AI Search reads to know the site
  home.json  the Home page, drawn ahead of time, so the dashboard shows at once while Python starts in the browser
  pyodide/   Python for the browser and its packages (downloaded here, served by the site)
"""
import glob
import json
import os
import sys
import zipfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _files():
    keep = []
    for pattern in ("streamlit/*.py", "streamlit/components/**/*", "streamlit/assets/**/*", "streamlit/community_data/**/*",
                    "data/*", "dashboard/py/**/*.py", "assets/banner.png", "assets/toggle_icon.png", "assets/logo.png",
                    "docs/*.html", "docs/*.md", "docs/CNAME", "docs/data/positions.json", "docs/_includes/nav.html", "docs/assets/live-strip.js",
                    "ai_assistant/*.md"):
        for path in glob.glob(os.path.join(REPO, pattern), recursive=True):
            if os.path.isfile(path) and "__pycache__" not in path:
                keep.append(os.path.relpath(path, REPO))
    return sorted(set(keep))


PYODIDE_VERSION = "314.0.8"
PYODIDE_CDN = f"https://cdn.jsdelivr.net/pyodide/v{PYODIDE_VERSION}/full/"
PYODIDE_CORE = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]
# what the dashboard loads (docs/dashboard/worker.js), with everything they need
PYODIDE_PACKAGES = ["numpy", "pandas", "matplotlib", "pillow", "requests", "pyodide-http", "micropip", "networkx",
                    "python-dateutil", "pytz", "tzdata", "scipy"]
# pure-Python packages that aren't part of Pyodide (installed from these wheels, without their dependencies)
EXTRA_WHEELS = ["nba_api==1.11.4", "openpyxl", "et_xmlfile", "pypdf"]


def seal_pyodide(out):
    """Moves Python and its packages into a folder named after their contents (pyodide/<code>/) and writes that name
    to pyodide.json. Browsers keep these files for a long time (docs/_headers); a new set always gets a new address,
    so a browser can never mix files from two different versions (which made packages fail to load)."""
    import hashlib
    import shutil
    src = os.path.join(out, "pyodide")
    if not os.path.isfile(os.path.join(src, "pyodide-lock.json")):
        return None
    h = hashlib.sha256()
    for root, _, files in sorted(os.walk(src)):
        for fn in sorted(files):
            with open(os.path.join(root, fn), "rb") as f:
                h.update(fn.encode()); h.update(hashlib.sha256(f.read()).digest())
    code = h.hexdigest()[:12]
    tmp = os.path.join(out, "_pyodide_" + code)
    os.rename(src, tmp)
    os.makedirs(src)
    os.rename(tmp, os.path.join(src, code))
    with open(os.path.join(out, "pyodide.json"), "w") as f:
        json.dump({"dir": "pyodide/" + code + "/"}, f)
    print(f"pyodide files sealed in pyodide/{code}/")
    return code


def build_pyodide(out_dir):
    """Python for the browser (Pyodide) and its packages, served by the site itself: fast and dependable, instead of
    every visitor downloading ~40 MB from a public CDN that can be slow on some networks."""
    import subprocess
    import urllib.request
    dest = os.path.join(out_dir, "pyodide")
    os.makedirs(os.path.join(dest, "extra"), exist_ok=True)

    def get(name):
        path = os.path.join(dest, name)
        if not os.path.exists(path):
            with urllib.request.urlopen(PYODIDE_CDN + name, timeout=120) as r, open(path, "wb") as f:
                f.write(r.read())
        return path
    for name in PYODIDE_CORE:
        get(name)
    with open(os.path.join(dest, "pyodide-lock.json")) as f:
        lock = json.load(f)["packages"]
    need, todo = set(), list(PYODIDE_PACKAGES)
    while todo:
        name = todo.pop()
        if name in need:
            continue
        need.add(name)
        todo.extend(lock[name].get("depends", []))
    for name in sorted(need):
        get(lock[name]["file_name"])
    subprocess.run([sys.executable, "-m", "pip", "download", "--quiet", "--no-deps", "--only-binary=:all:",
                    "-d", os.path.join(dest, "extra"), *EXTRA_WHEELS], check=True)
    wheels = sorted(f for f in os.listdir(os.path.join(dest, "extra")) if f.endswith(".whl"))
    with open(os.path.join(dest, "extra", "wheels.json"), "w") as f:
        json.dump(wheels, f)
    total = sum(os.path.getsize(os.path.join(dp, fn)) for dp, _, fns in os.walk(dest) for fn in fns)
    return dest, len(need), total


LAZY_BYTES = 1_000_000      # bigger files (the CBA's PDF) are fetched only if the page asks for them


def build_logos():
    """The 30 team logos as the logo grids use them (data URIs), fetched once here, so a visitor's browser doesn't fetch
    and convert 30 pictures the first time it opens a page with a team grid."""
    sys.path.insert(0, os.path.join(REPO, "dashboard", "py"))
    sys.path.insert(0, os.path.join(REPO, "streamlit"))
    here = os.getcwd()
    try:
        os.chdir(os.path.join(REPO, "streamlit"))
        import team_grid
        import teams
        names = sorted(teams.team_records_by_name())
        uris = team_grid._all_logo_uris(names)
        return {n: u for n, u in uris.items() if team_grid._SOURCES.get(n, {}).get("kind") not in (None, "placeholder")}
    except Exception as e:  # noqa: BLE001
        print(f"::warning::Team logos couldn't be prepared ({type(e).__name__}: {e}); browsers will fetch them.")
        return {}
    finally:
        os.chdir(here)


def build_zip(out_dir, logos=None):
    import shutil
    path = os.path.join(out_dir, "app.zip")
    lazy = {}
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in _files():
            src = os.path.join(REPO, rel)
            name = rel.replace(os.sep, "/")
            if os.path.getsize(src) > LAZY_BYTES:
                dest = os.path.join(out_dir, "files", name)
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                shutil.copyfile(src, dest)
                lazy[name] = "files/" + name
                continue
            z.write(src, name)
        z.writestr("dashboard/lazy.json", json.dumps(lazy))
        z.writestr("dashboard/logo_uris.json", json.dumps(logos or {}))
    return path


def build_home(out_dir):
    sys.path.insert(0, os.path.join(REPO, "dashboard", "py"))
    here = os.getcwd()
    try:
        import ba_runtime
        session = ba_runtime.Session(REPO)
        batch = []
        session.run({"query": {}}, batch.append)
    finally:
        os.chdir(here)
    if any(d.get("op") == "exception" for d in batch):
        raise SystemExit("Home didn't draw cleanly: " + next(d["body"] for d in batch if d.get("op") == "exception"))
    # pictures as files next to it (fetched in parallel and kept by the browser), not inside the JSON
    import base64
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/svg+xml": "svg", "image/webp": "webp"}
    for d in batch:
        for i, p in enumerate(d.get("images") or []):
            if p and p.get("b64"):
                name = f"home-{p['sig'][:16]}.{ext.get(p.get('mime'), 'bin')}"
                with open(os.path.join(out_dir, name), "wb") as f:
                    f.write(base64.b64decode(p["b64"]))
                d["images"][i] = {"url": name, "sig": p["sig"], "mime": p.get("mime")}
    path = os.path.join(out_dir, "home.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump([batch], f, separators=(",", ":"))
    return path


if __name__ == "__main__":
    out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, "_site", "dashboard"))
    os.makedirs(out, exist_ok=True)
    logos = build_logos() if "--no-logos" not in sys.argv else {}
    print(f"team logos: {len(logos)}")
    z = build_zip(out, logos)
    print(f"{z}: {os.path.getsize(z) / 1e6:.1f} MB")
    if "--no-pyodide" not in sys.argv:
        d, n, total = build_pyodide(out)
        print(f"{d}: {n} packages, {total / 1e6:.0f} MB")
    # bytecode made here, once, instead of in every visitor's browser (needs the site's Python version: 3.14)
    import shutil
    import subprocess
    py314 = os.environ.get("BA_PY314") or shutil.which("python3.14")
    if py314:
        subprocess.run([py314, os.path.join(REPO, "dashboard", "pycompile.py"), out], check=True)
    else:
        print("::warning::Python 3.14 isn't installed, so the dashboard's Python wasn't compiled ahead of time (it still works, it just starts slower).")
    seal_pyodide(out)
    if "--no-home" not in sys.argv:
        try:
            h = build_home(out)
            print(f"{h}: {os.path.getsize(h) / 1e3:.0f} kB")
        except BaseException as e:  # noqa: BLE001 -- without it the dashboard still works, it just starts a little later
            print(f"::warning::The Home page couldn't be drawn ahead of time ({type(e).__name__}: {e}); the dashboard draws it in the browser instead.")
