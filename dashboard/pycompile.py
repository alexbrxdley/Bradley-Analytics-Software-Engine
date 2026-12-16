"""
Compiles the dashboard's Python ahead of time, so visitors' browsers don't (dashboard/build.py runs this).

Pyodide ships its packages and its standard library as plain .py source, so every visit compiled all of pandas,
numpy, matplotlib and the rest of Python before the dashboard could draw anything -- most of its start-up time.
This turns them into bytecode (.pyc) once, here, the way Python itself would in the browser.

Must run with the same Python version as the site's Pyodide (3.14): bytecode only loads in the version that made it.

  python3.14 dashboard/pycompile.py <dashboard dir>
"""
import base64
import hashlib
import importlib.util
import io
import json
import os
import sys
import zipfile

from importlib._bootstrap_external import _code_to_hash_pyc

SKIP_DIRS = ("/tests/", "/test/", "/testing/_", "/idlelib/", "/tkinter/", "/turtledemo/", "/lib2to3/tests/")


def _pyc(source, name):
    code = compile(source, name, "exec", dont_inherit=True, optimize=0)
    return _code_to_hash_pyc(code, importlib.util.source_hash(source), checked=False)


def compile_zip(path, keep_source=False, pycache=False, record=False):
    """Every .py in the archive becomes bytecode. Without keep_source the .pyc takes the .py's place (Python loads it
    as is); with pycache it goes in __pycache__ next to the kept source, the way Python caches it."""
    src = zipfile.ZipFile(path)
    out = io.BytesIO()
    done = failed = 0
    rec_name = None
    rows = []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for info in src.infolist():
            data = src.read(info.filename)
            name = info.filename
            if name.endswith(".dist-info/RECORD"):
                rec_name = name
                continue
            if name.endswith(".py") and not any(s in "/" + name for s in SKIP_DIRS):
                try:
                    pyc = _pyc(data, name)
                except (SyntaxError, ValueError):
                    failed += 1
                    pyc = None
                if pyc is not None:
                    done += 1
                    if pycache:
                        d, f = os.path.split(name)
                        cname = (d + "/" if d else "") + "__pycache__/" + f[:-3] + "." + sys.implementation.cache_tag + ".pyc"
                        z.writestr(cname, pyc)
                        rows.append((cname, pyc))
                    else:
                        z.writestr(name + "c", pyc)
                        rows.append((name + "c", pyc))
                        if not keep_source:
                            continue
            z.writestr(info, data)
            rows.append((name, data))
        if rec_name and record:
            lines = []
            for n, d in rows:
                h = base64.urlsafe_b64encode(hashlib.sha256(d).digest()).rstrip(b"=").decode()
                lines.append(f"{n},sha256={h},{len(d)}")
            lines.append(f"{rec_name},,")
            z.writestr(rec_name, "\n".join(lines) + "\n")
        elif rec_name:
            z.writestr(rec_name, src.read(rec_name))
    src.close()
    with open(path, "wb") as f:
        f.write(out.getvalue())
    return done, failed


def main(dash):
    pyo = os.path.join(dash, "pyodide")
    n = 0
    if os.path.isdir(pyo):
        lock_path = os.path.join(pyo, "pyodide-lock.json")
        with open(lock_path) as f:
            lock = json.load(f)
        by_file = {p["file_name"]: p for p in lock["packages"].values()}
        for fn in sorted(os.listdir(pyo)):
            if fn.endswith(".whl") and fn in by_file:
                d, _ = compile_zip(os.path.join(pyo, fn))
                with open(os.path.join(pyo, fn), "rb") as f:
                    by_file[fn]["sha256"] = hashlib.sha256(f.read()).hexdigest()
                n += d
        with open(lock_path, "w") as f:
            json.dump(lock, f)
        stdlib = os.path.join(pyo, "python_stdlib.zip")
        if os.path.exists(stdlib):
            n += compile_zip(stdlib)[0]
        extra = os.path.join(pyo, "extra")
        for fn in sorted(os.listdir(extra)) if os.path.isdir(extra) else []:
            if fn.endswith(".whl"):
                n += compile_zip(os.path.join(extra, fn), record=True)[0]
    app = os.path.join(dash, "app.zip")
    if os.path.exists(app):
        # the dashboard's own code keeps its source (it reads some of it), with the bytecode cached beside it
        n += compile_zip(app, keep_source=True, pycache=True)[0]
    print(f"compiled {n} Python files ahead of time ({sys.version.split()[0]})")


if __name__ == "__main__":
    main(os.path.abspath(sys.argv[1]))
