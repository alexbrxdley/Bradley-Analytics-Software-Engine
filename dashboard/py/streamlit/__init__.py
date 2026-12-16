"""
The `streamlit` the dashboard's Python code imports when it runs in the browser (website dashboard).

Streamlit itself is a server: it runs app.py top to bottom on every interaction and sends each element it draws to
the browser, which draws it. This module does the same job in a few hundred lines: each st.* call becomes a small
"delta" (what to draw, where, with which value) handed to _rt.sink, and the page (docs/dashboard/bridge.js) draws
it with Streamlit's own markup (docs/assets/dash/st.js). Widget values come back with the next run, exactly like
Streamlit: callbacks first, then the script, reading each widget's value from session_state.

The public names and arguments follow Streamlit 1.61, so app.py and every module run unchanged.
"""
from __future__ import annotations

import base64
import copy
import datetime as _dt
import functools
import hashlib
import inspect
import io
import json
import math
import mimetypes
import os
import pickle
import re
import sys
import time
import traceback
import types
from collections.abc import MutableMapping
from contextlib import contextmanager

__version__ = "1.61.1"


# ======================================================================================== the run
class StopException(Exception):
    """st.stop(): the run ends here."""


class RerunException(Exception):
    """st.rerun(): the run ends here and starts again."""


class StreamlitAPIException(Exception):
    pass


class _Runtime:
    def __init__(self):
        self.sink = lambda d: None        # set by ba_runtime: receives every delta of the run, in order
        self.state = SessionState()
        self.query = QueryParams()
        self.wmeta = {}                   # widget id -> how to read its browser value, its key and callbacks
        self.wvals = {}                   # values of widgets without a key
        self.rendered = set()             # widget ids drawn in this run
        self.prev_rendered = set()
        self.triggers = {}                # buttons / chat input: value for this run only
        self.ctx = []                     # the `with` stack of container ids
        self.cid = 0
        self.caches = {}
        self.context = {}                 # the page's details (e.g. signed-in account), set by ba_runtime
        self.sent = set()                 # pictures the page already has (by checksum)

    def reset(self):
        """A brand-new session (testing): everything forgotten, the same state objects kept."""
        self.state._d.clear()
        self.query._d.clear()
        for d in (self.wmeta, self.wvals, self.triggers, self.caches):
            d.clear()
        self.rendered, self.prev_rendered, self.sent = set(), set(), set()
        self.ctx, self.cid, self.context = [], 0, {}

    def new_cid(self):
        self.cid += 1
        return "c%d" % self.cid

    def begin(self, changes=None, clicked=None):
        """Start a run: apply what the person changed since the last one, then run their callbacks (like Streamlit)."""
        self.ctx = []
        self.cid = 0
        self.triggers = {}
        self.rendered = set()
        calls = []
        for wid, jsval in (changes or {}).items():
            meta = self.wmeta.get(wid)
            if not meta:
                continue
            try:
                val = meta["from_js"](jsval)
            except Exception:  # noqa: BLE001
                continue
            if meta["trigger"]:
                self.triggers[wid] = val
            elif meta["key"] is not None:
                self.state._d[meta["key"]] = val
            else:
                self.wvals[wid] = val
            calls.append(meta)
        if clicked and clicked in self.wmeta:
            meta = self.wmeta[clicked]
            if clicked not in self.triggers:
                self.triggers[clicked] = True
            calls.append(meta)
        for meta in calls:
            cb = meta.get("cb")
            if cb:
                try:
                    cb(*(meta.get("args") or ()), **(meta.get("kwargs") or {}))
                except (RerunException, StopException):
                    pass

    def end(self, completed):
        """After a run that reached its end (or st.stop): forget the widgets it didn't draw, as Streamlit does."""
        if completed:
            gone = self.prev_rendered - self.rendered
            for wid in gone:
                meta = self.wmeta.pop(wid, None)
                if meta and meta["key"] is not None and not meta["trigger"]:
                    self.state._d.pop(meta["key"], None)
                self.wvals.pop(wid, None)
            self.prev_rendered = set(self.rendered)
        else:
            self.prev_rendered |= self.rendered




_BIG = 6000


def _emit(op, parent, **fields):
    d = {"op": op, "parent": parent}
    d.update(fields)
    # long text the page already has (the app's style sheet, its page script...) is sent once per page, then by name
    for f in ("body", "srcdoc"):
        v = d.get(f)
        if isinstance(v, str) and len(v) > _BIG:
            h = hashlib.md5(v.encode("utf-8", "replace")).hexdigest()
            d[f + "_ref"] = h
            if h in _rt.sent:
                d[f] = None
            else:
                _rt.sent.add(h)
    _rt.sink(d)


# ======================================================================================== session state, query params
class SessionState(MutableMapping):
    def __init__(self):
        object.__setattr__(self, "_d", {})

    def __getitem__(self, k):
        try:
            return self._d[k]
        except KeyError:
            raise KeyError(f'st.session_state has no key "{k}". Did you forget to initialize it?') from None

    def __setitem__(self, k, v):
        self._d[k] = v

    def __delitem__(self, k):
        del self._d[k]

    def __iter__(self):
        return iter(list(self._d))

    def __len__(self):
        return len(self._d)

    def __contains__(self, k):
        return k in self._d

    def __getattr__(self, k):
        try:
            return self._d[k]
        except KeyError:
            raise AttributeError(f'st.session_state has no attribute "{k}". Did you forget to initialize it?') from None

    def __setattr__(self, k, v):
        self._d[k] = v

    def __delattr__(self, k):
        try:
            del self._d[k]
        except KeyError:
            raise AttributeError(k) from None

    def to_dict(self):
        return dict(self._d)

    def __repr__(self):
        return repr(self._d)


class QueryParams(MutableMapping):
    def __init__(self):
        object.__setattr__(self, "_d", {})

    def _push(self):
        _emit("query_params", None, params={k: (v if isinstance(v, list) else str(v)) for k, v in self._d.items()})

    def __getitem__(self, k):
        v = self._d[k]
        return v[-1] if isinstance(v, list) else v

    def __setitem__(self, k, v):
        self._d[k] = [str(x) for x in v] if isinstance(v, (list, tuple)) else str(v)
        self._push()

    def __delitem__(self, k):
        del self._d[k]
        self._push()

    def __iter__(self):
        return iter(list(self._d))

    def __len__(self):
        return len(self._d)

    def __contains__(self, k):
        return k in self._d

    def __getattr__(self, k):
        try:
            return self[k]
        except KeyError:
            raise AttributeError(k) from None

    def __setattr__(self, k, v):
        self[k] = v

    def get_all(self, k):
        v = self._d.get(k, [])
        return list(v) if isinstance(v, list) else [v]

    def clear(self):
        self._d.clear()
        self._push()

    def to_dict(self):
        return {k: self[k] for k in self._d}

    def from_dict(self, d):
        self._d.clear()
        for k, v in d.items():
            self._d[k] = [str(x) for x in v] if isinstance(v, (list, tuple)) else str(v)
        self._push()

    def update(self, other=(), **kw):
        for k, v in dict(other, **kw).items():
            self._d[k] = [str(x) for x in v] if isinstance(v, (list, tuple)) else str(v)
        self._push()


class _Secrets(MutableMapping):
    """No secrets live in the browser: the dashboard's private keys stay in the website's server (Cloudflare)."""

    def __init__(self):
        self._d = {}

    def __getitem__(self, k):
        return self._d[k]

    def __setitem__(self, k, v):
        self._d[k] = v

    def __delitem__(self, k):
        del self._d[k]

    def __iter__(self):
        return iter(self._d)

    def __len__(self):
        return len(self._d)

    def __getattr__(self, k):
        if k.startswith("_"):
            raise AttributeError(k)
        try:
            return self._d[k]
        except KeyError:
            raise AttributeError(k) from None


_rt = _Runtime()
session_state = _rt.state
query_params = _rt.query
secrets = _Secrets()


class _Context:
    @property
    def headers(self):
        return dict(_rt.context.get("headers") or {})

    @property
    def cookies(self):
        return {}

    @property
    def theme(self):
        return types.SimpleNamespace(type="dark")

    def __getattr__(self, k):
        return _rt.context.get(k)


context = _Context()


# ======================================================================================== helpers
def _plain(x):
    """Something the page can be sent (JSON): numpy / pandas values become plain numbers and strings."""
    if x is None or isinstance(x, (bool, str)):
        return x
    if isinstance(x, int):
        return int(x)
    if isinstance(x, float):
        return None if (x != x or x in (float("inf"), float("-inf"))) else float(x)
    try:
        import numpy as np
        if isinstance(x, np.generic):
            return _plain(x.item())
    except Exception:  # noqa: BLE001
        pass
    if isinstance(x, (list, tuple)):
        return [_plain(v) for v in x]
    if isinstance(x, dict):
        return {str(k): _plain(v) for k, v in x.items()}
    if isinstance(x, (_dt.datetime, _dt.date, _dt.time)):
        return x.isoformat()
    return str(x)


def _opt_list(options):
    if options is None:
        return []
    try:
        import pandas as pd
        if isinstance(options, pd.DataFrame):
            return list(options.iloc[:, 0])
        if isinstance(options, (pd.Series, pd.Index)):
            return list(options)
    except Exception:  # noqa: BLE001
        pass
    if isinstance(options, dict):
        return list(options.keys())
    return list(options)


def _index_of(options, value):
    for i, o in enumerate(options):
        try:
            if o is value or bool(o == value):
                return i
        except Exception:  # noqa: BLE001
            continue
    return -1


def _label_str(x):
    return "" if x is None else str(x)


def _b64(data):
    return base64.b64encode(bytes(data)).decode("ascii")


def _ident(*parts):
    try:
        raw = repr(parts)
    except Exception:  # noqa: BLE001
        raw = str(parts)
    return hashlib.md5(raw.encode("utf-8", "replace")).hexdigest()[:12]


def _width_opts(kwargs):
    out = {}
    w = kwargs.get("width")
    if kwargs.get("use_container_width"):
        out["width"] = "stretch"
    elif w is not None:
        out["width"] = w
    return out


# ======================================================================================== widgets (shared)
def _widget(wtype, label, key, ident, default, from_js, cb=None, args=None, kwargs=None, trigger=False):
    """Register a widget for this run; returns (widget id, its current Python value)."""
    if key is not None:
        wid = str(key)
        if wid in _rt.rendered:
            raise StreamlitAPIException(f"There are multiple elements with the same `key='{key}'`. To fix this, "
                                        f"please make sure that the `key` argument is unique for each element you create.")
    else:
        base = f"auto-{wtype}-{_ident(label, ident)}"
        wid, n = base, 2
        while wid in _rt.rendered:
            wid, n = f"{base}-{n}", n + 1
    _rt.rendered.add(wid)
    _rt.wmeta[wid] = {"type": wtype, "key": None if key is None else str(key), "from_js": from_js, "cb": cb,
                          "args": args, "kwargs": kwargs, "trigger": trigger}
    if trigger:
        return wid, _rt.triggers.get(wid, default)
    if key is not None:
        k = str(key)
        if k in _rt.state._d:
            return wid, _rt.state._d[k]
        _rt.state._d[k] = default
        return wid, default
    if wid in _rt.wvals:
        return wid, _rt.wvals[wid]
    _rt.wvals[wid] = default
    return wid, default


def _store(wid, value):
    meta = _rt.wmeta.get(wid)
    if meta and meta["key"] is not None:
        _rt.state._d[meta["key"]] = value
    else:
        _rt.wvals[wid] = value


def _common(label_visibility="visible", help=None, disabled=False):
    o = {}
    if label_visibility and label_visibility != "visible":
        o["label_visibility"] = label_visibility
    if help:
        o["help"] = str(help)
    if disabled:
        o["disabled"] = True
    return o


def _to_num(v):
    return None if v is None else v


def _date_num(v):
    if isinstance(v, _dt.datetime):
        return ("datetime", v.timestamp())
    if isinstance(v, _dt.date):
        return ("date", v.toordinal())
    if isinstance(v, _dt.time):
        return ("time", v.hour * 3600 + v.minute * 60 + v.second)
    return (None, v)


def _date_back(kind, n):
    if kind == "datetime":
        return _dt.datetime.fromtimestamp(n)
    if kind == "date":
        return _dt.date.fromordinal(int(round(n)))
    if kind == "time":
        n = int(round(n))
        return _dt.time(n // 3600, (n // 60) % 60, n % 60)
    return n


def _moment_to_js(fmt):
    return fmt


class UploadedFile(io.BytesIO):
    def __init__(self, name, type_, data, file_id=None):
        super().__init__(data)
        self.name = name
        self.type = type_
        self.size = len(data)
        self.file_id = file_id or hashlib.md5(data).hexdigest()

    def __repr__(self):
        return f"UploadedFile(name={self.name!r}, type={self.type!r}, size={self.size})"


def _image_payload(image, output_format="auto"):
    """Any st.image input -> {"url": ...} or {"b64": ..., "mime": ...}."""
    if image is None:
        return None
    if isinstance(image, str):
        if re.match(r"^(https?:|data:)", image):
            return {"url": image}
        if image.lstrip().startswith("<svg"):
            return {"b64": _b64(image.encode()), "mime": "image/svg+xml"}
        with open(image, "rb") as f:
            data = f.read()
        mime = mimetypes.guess_type(image)[0] or _sniff(data)
        return _bin(data, mime)
    if isinstance(image, os.PathLike):
        return _image_payload(os.fspath(image))
    if isinstance(image, io.IOBase) or hasattr(image, "getvalue"):
        data = image.getvalue() if hasattr(image, "getvalue") else image.read()
        return _image_payload(bytes(data))
    if isinstance(image, (bytes, bytearray, memoryview)):
        data = bytes(image)
        return _bin(data, _sniff(data))
    try:
        from PIL import Image as _PILImage
        if isinstance(image, _PILImage.Image):
            buf = io.BytesIO()
            fmt = "JPEG" if str(output_format).upper() in ("JPEG", "JPG") else "PNG"
            img = image if fmt == "PNG" or image.mode == "RGB" else image.convert("RGB")
            img.save(buf, format=fmt)
            return _image_payload(buf.getvalue())
    except Exception:  # noqa: BLE001
        pass
    try:
        import numpy as np
        if isinstance(image, np.ndarray):
            from PIL import Image as _PILImage
            arr = image
            if arr.dtype != np.uint8:
                arr = (np.clip(arr, 0, 1) * 255).astype(np.uint8) if arr.max() <= 1.0 else arr.astype(np.uint8)
            return _image_payload(_PILImage.fromarray(arr))
    except Exception:  # noqa: BLE001
        pass
    if hasattr(image, "savefig"):
        buf = io.BytesIO()
        image.savefig(buf, format="png", bbox_inches="tight", dpi=200)
        return _image_payload(buf.getvalue())
    raise StreamlitAPIException(f"st.image can't show a {type(image).__name__}.")


def _bin(data, mime):
    """Picture bytes for the page; ones it already has this session are sent by name only."""
    sig = hashlib.md5(data).hexdigest()
    if sig in _rt.sent:
        return {"sig": sig, "mime": mime}
    _rt.sent.add(sig)
    return {"b64": _b64(data), "mime": mime, "sig": sig}


def _sniff(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"GIF":
        return "image/gif"
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    head = data[:256].lstrip()
    if head.startswith(b"<svg") or head.startswith(b"<?xml"):
        return "image/svg+xml"
    return "application/octet-stream"


def _frame_payload(data, hide_index=None, column_order=None, column_config=None):
    """A table for st.dataframe / st.table: column names, rows of display text and which columns are numbers."""
    import pandas as pd
    styler = None
    if hasattr(data, "data") and hasattr(data, "to_html") and hasattr(data, "format"):
        styler, data = data, data.data
    if not isinstance(data, pd.DataFrame):
        try:
            data = pd.DataFrame(data)
        except Exception:  # noqa: BLE001
            data = pd.DataFrame({"value": [data]})
    df = data
    if column_order:
        df = df[[c for c in column_order if c in df.columns]]
    labels = {}
    for c, cfg in (column_config or {}).items():
        if cfg is None:
            if c in df.columns:
                df = df.drop(columns=[c])
            continue
        lab = cfg.get("label") if isinstance(cfg, dict) else (cfg if isinstance(cfg, str) else None)
        if lab:
            labels[str(c)] = lab
    cols = [str(c) for c in df.columns]
    numeric = [bool(pd.api.types.is_numeric_dtype(df[c])) and not pd.api.types.is_bool_dtype(df[c]) for c in df.columns]
    disp = None
    if styler is not None:
        try:
            ctx = styler._translate(False, False)
            disp = [[cell.get("display_value") for cell in row[len(row) - len(df.columns):]] for row in ctx["body"]]
        except Exception:  # noqa: BLE001
            disp = None
    rows = []
    for i, (_, r) in enumerate(df.iterrows()):
        row = []
        for j, c in enumerate(df.columns):
            v = r[c]
            if disp is not None:
                row.append(_plain(disp[i][j]))
                continue
            row.append(_cell(v, numeric[j], df[c]))
        rows.append(row)
    index = [_plain(x) for x in df.index]
    show_index = not hide_index if hide_index is not None else not isinstance(df.index, pd.RangeIndex)
    return {"columns": cols, "labels": labels, "numeric": numeric, "rows": rows, "index": index if show_index else None,
            "index_name": _plain(df.index.name) if show_index else None}


def _cell(v, numeric, series):
    try:
        import pandas as pd
        if v is None or (not isinstance(v, (list, dict, tuple)) and pd.isna(v)):
            return None
    except Exception:  # noqa: BLE001
        pass
    if isinstance(v, bool):
        return v
    if numeric:
        try:
            f = float(v)
        except Exception:  # noqa: BLE001
            return str(v)
        if f.is_integer() and "int" in str(series.dtype):
            return int(f)
        return f
    return _plain(v)


# ======================================================================================== the DeltaGenerator
class DeltaGenerator:
    """A place to draw: the main area, the sidebar, a container, a column... Every st.* element is a method here."""

    def __init__(self, cid=None, kind="block"):
        self._cid = cid          # None: "wherever the current `with` block is" (st.* itself)
        self._kind = kind

    # ---------------------------------------------------------------- where
    def _target(self):
        if self._cid is None:
            return _rt.ctx[-1] if _rt.ctx else "main"
        return self._cid

    def __enter__(self):
        _rt.ctx.append(self._target())
        return self

    def __exit__(self, *exc):
        if _rt.ctx:
            _rt.ctx.pop()
        return False

    def _el(self, op, **fields):
        _emit(op, self._target(), **fields)
        return self if self._kind == "empty" else DeltaGenerator(None if self._cid is None else self._cid, "element")

    def _block(self, op, n=None, **fields):
        if n is None:
            cid = _rt.new_cid()
            _emit(op, self._target(), id=cid, **fields)
            return DeltaGenerator(cid, fields.get("_kind", "block"))
        ids = [_rt.new_cid() for _ in range(n)]
        _emit(op, self._target(), ids=ids, **fields)
        return [DeltaGenerator(i) for i in ids]

    # ---------------------------------------------------------------- text
    def markdown(self, body, unsafe_allow_html=False, *, help=None, width="stretch", text_alignment=None):
        return self._el("markdown", body=_label_str(body), opts={"unsafe_allow_html": bool(unsafe_allow_html),
                                                                 **({"help": str(help)} if help else {})})

    def caption(self, body, unsafe_allow_html=False, *, help=None, width="stretch", text_alignment=None):
        return self._el("caption", body=_label_str(body), opts={"unsafe_allow_html": bool(unsafe_allow_html)})

    def text(self, body, *, help=None, width="content", text_alignment=None):
        return self._el("text", body=_label_str(body))

    def _heading(self, op, body, anchor=None, help=None, divider=False):
        opts = {}
        if anchor is False:
            opts["anchor"] = False
        elif anchor:
            opts["anchor"] = str(anchor)
        if divider:
            opts["divider"] = divider if isinstance(divider, str) else True
        return self._el(op, body=_label_str(body), opts=opts)

    def title(self, body, anchor=None, *, help=None, width="stretch", text_alignment=None):
        return self._heading("title", body, anchor, help)

    def header(self, body, anchor=None, *, help=None, divider=False, width="stretch", text_alignment=None):
        return self._heading("header", body, anchor, help, divider)

    def subheader(self, body, anchor=None, *, help=None, divider=False, width="stretch", text_alignment=None):
        return self._heading("subheader", body, anchor, help, divider)

    def divider(self, *, width="stretch"):
        return self._el("divider")

    def code(self, body, language="python", *, line_numbers=False, wrap_lines=False, height=None, width="stretch"):
        return self._el("code", body=_label_str(body), opts={"language": language})

    def latex(self, body, *, help=None, width="stretch"):
        return self._el("markdown", body=f"$$\n{body}\n$$", opts={})

    def html(self, body, *, width="stretch", unsafe_allow_javascript=False):
        if hasattr(body, "read") or (isinstance(body, str) and os.path.isfile(body) and len(body) < 400):
            try:
                body = open(body).read() if isinstance(body, str) else body.read()
            except Exception:  # noqa: BLE001
                pass
        return self._el("html", body=_label_str(body))

    def _alert(self, op, body, icon=None):
        return self._el(op, body=_label_str(body), opts={"icon": icon} if icon else {})

    def info(self, body, *, icon=None, width="stretch"):
        return self._alert("info", body, icon)

    def warning(self, body, *, icon=None, width="stretch"):
        return self._alert("warning", body, icon)

    def error(self, body, *, icon=None, width="stretch"):
        return self._alert("error", body, icon)

    def success(self, body, *, icon=None, width="stretch"):
        return self._alert("success", body, icon)

    def exception(self, exception, *, width="stretch"):
        tb = "".join(traceback.format_exception(type(exception), exception, exception.__traceback__))
        return self._el("exception", body=f"{type(exception).__name__}: {exception}", trace=tb)

    def metric(self, label, value, delta=None, delta_color="normal", *, help=None, label_visibility="visible",
               border=False, width="stretch", height="content", chart_data=None, chart_type="line", delta_arrow="auto",
               format=None):
        return self._el("metric", label=_label_str(label), value="—" if value is None else _label_str(value),
                        delta=None if delta is None else _label_str(delta),
                        opts={"delta_color": delta_color, **_common(label_visibility, help)})

    def write(self, *args, unsafe_allow_html=False, **kwargs):
        for a in args:
            mod = type(a).__module__
            if isinstance(a, str):
                self.markdown(a, unsafe_allow_html=unsafe_allow_html)
            elif mod.startswith("pandas") and hasattr(a, "columns"):
                self.dataframe(a)
            elif mod.startswith("pandas") and hasattr(a, "to_frame"):
                self.dataframe(a.to_frame())
            elif hasattr(a, "savefig"):
                self.pyplot(a)
            elif isinstance(a, BaseException):
                self.exception(a)
            elif isinstance(a, (dict, list)):
                self.json(a)
            else:
                self.markdown(f"`{a!r}`" if not isinstance(a, (int, float)) else str(a))
        return self

    def json(self, body, *, expanded=True, width="stretch"):
        try:
            text = json.dumps(body if not isinstance(body, str) else json.loads(body), indent=2, default=str)
        except Exception:  # noqa: BLE001
            text = str(body)
        return self.code(text, language="json")

    # ---------------------------------------------------------------- media
    def image(self, image, caption=None, width="content", use_column_width=None, clamp=False, channels="RGB",
              output_format="auto", *, use_container_width=None, link=None):
        imgs = image if isinstance(image, (list, tuple)) else [image]
        caps = caption if isinstance(caption, (list, tuple)) else [caption] * len(imgs)
        wide = bool(use_container_width or use_column_width in (True, "always", "auto")) or width == "stretch"
        payloads = [_image_payload(i, output_format) for i in imgs]
        return self._el("image", images=payloads, captions=[None if c is None else str(c) for c in caps],
                        opts={"width": "stretch" if wide else (width if isinstance(width, int) else "content")})

    def pyplot(self, fig=None, clear_figure=None, *, width="stretch", use_container_width=None, **kwargs):
        import matplotlib.pyplot as plt
        if fig is None:
            fig = plt.gcf()
        opts = {"bbox_inches": "tight", "dpi": 200, "format": "png"}
        opts.update(kwargs)
        buf = io.BytesIO()
        fig.savefig(buf, **opts)
        if clear_figure:
            fig.clf()
        data = buf.getvalue()
        wide = use_container_width is not False and width != "content"
        return self._el("image", images=[_bin(data, "image/png")],
                        captions=[None], opts={"width": "stretch" if wide else "content", "pyplot": True})

    def audio(self, *a, **k):
        return self._el("markdown", body="", opts={})

    video = audio

    # ---------------------------------------------------------------- tables
    def dataframe(self, data=None, width="stretch", height="auto", *, use_container_width=None, hide_index=None,
                  column_order=None, column_config=None, key=None, on_select="ignore", selection_mode="multi-row",
                  row_height=None, placeholder=None):
        if data is None:
            import pandas as pd
            data = pd.DataFrame()
        payload = _frame_payload(data, hide_index, column_order, column_config)
        return self._el("dataframe", frame=payload, opts={"height": height if isinstance(height, int) else None,
                                                          **({"key": str(key)} if key else {})})

    def table(self, data=None, *, border=True):
        return self._el("dataframe", frame=_frame_payload(data), opts={"table": True})

    def data_editor(self, data, *a, **k):
        self.dataframe(data, hide_index=k.get("hide_index"))
        return data

    # ---------------------------------------------------------------- embedded pages
    def iframe(self, src, width="stretch", height="content", *, scrolling=False, tab_index=None):
        is_url = isinstance(src, str) and re.match(r"^(https?:)?//|^/", src.strip()) and "\n" not in src[:200]
        return self._el("iframe", src=src if is_url else None, srcdoc=None if is_url else _label_str(src),
                        opts={"height": height, "scrolling": bool(scrolling)})

    # ---------------------------------------------------------------- layout
    def container(self, *, border=None, key=None, width="stretch", height="content", horizontal=False,
                  horizontal_alignment="left", vertical_alignment="top", gap="small"):
        opts = {}
        if border:
            opts["border"] = True
        if key is not None:
            opts["key"] = str(key)
        if isinstance(height, int):
            opts["height"] = height
        if horizontal:
            opts["horizontal"] = True
            if vertical_alignment and vertical_alignment != "top":
                opts["vertical_alignment"] = vertical_alignment
        if width == "content":
            opts["width"] = "content"
        return self._block("container", opts=opts)

    def empty(self):
        if self._kind == "empty":
            _emit("clear", self._cid)
            return self
        return self._block("empty", _kind="empty")

    def columns(self, spec, *, gap="small", vertical_alignment="top", border=False, width="stretch"):
        n = spec if isinstance(spec, int) else len(spec)
        weights = [1] * n if isinstance(spec, int) else [float(x) for x in spec]
        return self._block("columns", n=n, weights=weights, opts={"gap": gap or "small",
                                                                  "vertical_alignment": vertical_alignment})

    def tabs(self, tabs, *, width="stretch", default=None, key=None, on_change="ignore"):
        return self._block("tabs", n=len(tabs), labels=[str(t) for t in tabs])

    def expander(self, label, expanded=False, *, icon=None, width="stretch", key=None, on_change="ignore"):
        return self._block("expander", label=str(label), opts={"expanded": bool(expanded),
                                                              **({"key": str(key)} if key else {})})

    def popover(self, label, *, type="secondary", help=None, icon=None, disabled=False, use_container_width=None,
                width="content", key=None, on_change="ignore"):
        return self._block("popover", label=str(label), opts={"width": "stretch" if use_container_width or width == "stretch" else "content"})

    def chat_message(self, name, *, avatar=None, width="stretch"):
        return self._block("chat_message", who=str(name))

    def sidebar_placeholder(self):
        return self

    # ---------------------------------------------------------------- widgets
    def button(self, label, key=None, help=None, on_click=None, args=None, kwargs=None, *, type="secondary",
               icon=None, icon_position="left", disabled=False, use_container_width=None, width="content", shortcut=None):
        wid, val = _widget("button", label, key, (type, help), False, bool, on_click, args, kwargs, trigger=True)
        opts = {"type": type, **_common(help=help, disabled=disabled), **_width_opts({"use_container_width": use_container_width, "width": width})}
        if icon:
            opts["icon"] = icon
        self._el("button", wid=wid, key=None if key is None else str(key), label=_label_str(label), opts=opts)
        return bool(val)

    def download_button(self, label, data, file_name=None, mime=None, key=None, help=None, on_click="rerun",
                        args=None, kwargs=None, *, type="secondary", icon=None, icon_position="left", disabled=False,
                        use_container_width=None, width="content", shortcut=None):
        cb = on_click if callable(on_click) else None
        wid, val = _widget("download_button", label, key, (file_name, mime), False, bool, cb, args, kwargs, trigger=True)
        if callable(data):
            data = data()
        if isinstance(data, str):
            raw, mime = data.encode("utf-8"), mime or "text/plain"
        elif hasattr(data, "getvalue"):
            raw = data.getvalue()
        elif hasattr(data, "read"):
            raw = data.read()
        else:
            raw = bytes(data)
        opts = {"type": type, "file_name": file_name or "download", "mime": mime or "application/octet-stream",
                "rerun": on_click != "ignore", **_common(help=help, disabled=disabled),
                **_width_opts({"use_container_width": use_container_width, "width": width})}
        self._el("download_button", wid=wid, key=None if key is None else str(key), label=_label_str(label),
                 data=_b64(raw), sig=hashlib.md5(raw).hexdigest(), opts=opts)
        return bool(val)

    def link_button(self, label, url, *, help=None, type="secondary", icon=None, disabled=False,
                    use_container_width=None, width="content"):
        return self._el("markdown", body=f'<a href="{url}" target="_blank">{label}</a>', opts={"unsafe_allow_html": True})

    def _choice(self, wtype, label, options, index, format_func, key, help, on_change, args, kwargs, extra, ident=()):
        opts_list = _opt_list(options)
        labels = [_label_str(format_func(o)) for o in opts_list]
        default = opts_list[index] if (index is not None and 0 <= index < len(opts_list)) else None

        def from_js(v):
            if isinstance(v, int) and 0 <= v < len(opts_list):
                return opts_list[v]
            if v is None:
                return None
            return v                       # a typed new option (accept_new_options)
        wid, val = _widget(wtype, label, key, (tuple(labels), index) + tuple(ident), default, from_js, on_change, args, kwargs)
        i = _index_of(opts_list, val) if val is not None else -1
        if val is not None and i < 0 and not extra.get("accept_new_options"):
            val = default
            i = _index_of(opts_list, val) if val is not None else -1
            _store(wid, val)
        jsval = i if i >= 0 else (val if isinstance(val, str) else None)
        self._el(wtype, wid=wid, key=None if key is None else str(key), label=_label_str(label), labels=labels,
                 value=jsval, opts={"index": None if index is None else index, **extra})
        return val

    def selectbox(self, label, options, index=0, format_func=str, key=None, help=None, on_change=None, args=None,
                  kwargs=None, *, placeholder=None, disabled=False, label_visibility="visible",
                  accept_new_options=False, width="stretch", filter_mode=None):
        extra = _common(label_visibility, help, disabled)
        if placeholder is not None:
            extra["placeholder"] = placeholder
        if accept_new_options:
            extra["accept_new_options"] = True
        return self._choice("selectbox", label, options, index, format_func, key, help, on_change, args, kwargs, extra)

    def radio(self, label, options, index=0, format_func=str, key=None, help=None, on_change=None, args=None,
              kwargs=None, *, disabled=False, horizontal=False, captions=None, label_visibility="visible",
              width="content"):
        extra = _common(label_visibility, help, disabled)
        if horizontal:
            extra["horizontal"] = True
        if captions:
            extra["captions"] = [str(c) for c in captions]
        if width == "stretch":
            extra["width"] = "stretch"
        return self._choice("radio", label, options, index, format_func, key, help, on_change, args, kwargs, extra)

    def multiselect(self, label, options, default=None, format_func=str, key=None, help=None, on_change=None,
                    args=None, kwargs=None, *, max_selections=None, placeholder=None, disabled=False,
                    label_visibility="visible", accept_new_options=False, width="stretch", filter_mode=None):
        opts_list = _opt_list(options)
        labels = [_label_str(format_func(o)) for o in opts_list]
        if default is None:
            dflt = []
        elif isinstance(default, (list, tuple, set)) or type(default).__module__.startswith(("pandas", "numpy")):
            dflt = list(default)
        else:
            dflt = [default]
        dflt = [d for d in dflt if _index_of(opts_list, d) >= 0]

        def from_js(v):
            return [opts_list[i] if isinstance(i, int) and 0 <= i < len(opts_list) else i for i in (v or [])]
        wid, val = _widget("multiselect", label, key, (tuple(labels),), dflt, from_js, on_change, args, kwargs)
        val = list(val or [])
        keep = [v for v in val if _index_of(opts_list, v) >= 0 or accept_new_options]
        if len(keep) != len(val):
            val = keep
            _store(wid, val)
        extra = _common(label_visibility, help, disabled)
        if placeholder is not None:
            extra["placeholder"] = placeholder
        if max_selections:
            extra["max_selections"] = max_selections
        jsval = [(_index_of(opts_list, v) if _index_of(opts_list, v) >= 0 else v) for v in val]
        self._el("multiselect", wid=wid, key=None if key is None else str(key), label=_label_str(label), labels=labels,
                 value=jsval, opts=extra)
        return list(val)

    def pills(self, label, options, *, selection_mode="single", default=None, format_func=None, key=None, help=None,
              on_change=None, args=None, kwargs=None, disabled=False, label_visibility="visible", width="content",
              required=False):
        opts_list = _opt_list(options)
        format_func = format_func or str
        labels = [_label_str(format_func(o)) for o in opts_list]
        multi = selection_mode == "multi"
        if multi:
            dflt = [d for d in (list(default) if isinstance(default, (list, tuple)) else ([] if default is None else [default]))
                    if _index_of(opts_list, d) >= 0]
        else:
            dflt = default if (default is not None and _index_of(opts_list, default) >= 0) else None

        def from_js(v):
            if multi:
                return [opts_list[i] for i in (v or []) if isinstance(i, int) and 0 <= i < len(opts_list)]
            return opts_list[v] if isinstance(v, int) and 0 <= v < len(opts_list) else None
        wid, val = _widget("pills", label, key, (tuple(labels), selection_mode), dflt, from_js, on_change, args, kwargs)
        if multi:
            val = [v for v in (val or []) if _index_of(opts_list, v) >= 0]
            jsval = [_index_of(opts_list, v) for v in val]
        else:
            if val is not None and _index_of(opts_list, val) < 0:
                val = dflt
                _store(wid, val)
            jsval = _index_of(opts_list, val) if val is not None else None
        extra = {"selection_mode": selection_mode, **_common(label_visibility, help, disabled)}
        if width == "stretch":
            extra["width"] = "stretch"
        self._el("pills", wid=wid, key=None if key is None else str(key), label=_label_str(label), labels=labels,
                 value=jsval, opts=extra)
        return list(val) if multi else val

    def segmented_control(self, label, options, **kw):
        return self.pills(label, options, **kw)

    def select_slider(self, label, options=(), value=None, format_func=str, key=None, help=None, on_change=None,
                      args=None, kwargs=None, *, disabled=False, label_visibility="visible", width="stretch"):
        opts_list = _opt_list(options)
        labels = [_label_str(format_func(o)) for o in opts_list]
        rng = isinstance(value, (list, tuple))
        dflt = tuple(value) if rng else (value if value is not None else (opts_list[0] if opts_list else None))

        def from_js(v):
            if isinstance(v, list):
                return tuple(opts_list[int(i)] for i in v)
            return opts_list[int(v)]
        wid, val = _widget("select_slider", label, key, (tuple(labels), rng), dflt, from_js, on_change, args, kwargs)
        if rng:
            idx = [_index_of(opts_list, v) for v in val]
            if any(i < 0 for i in idx):
                val, idx = dflt, [_index_of(opts_list, v) for v in dflt]
                _store(wid, val)
            jsval = idx
        else:
            jsval = _index_of(opts_list, val)
            if jsval < 0:
                val, jsval = dflt, _index_of(opts_list, dflt)
                _store(wid, val)
        self._el("select_slider", wid=wid, key=None if key is None else str(key), label=_label_str(label),
                 labels=labels, value=jsval, opts=_common(label_visibility, help, disabled))
        return tuple(val) if rng else val

    def slider(self, label, min_value=None, max_value=None, value=None, step=None, format=None, key=None, help=None,
               on_change=None, args=None, kwargs=None, *, disabled=False, label_visibility="visible", width="stretch"):
        probe = value[0] if isinstance(value, (list, tuple)) and value else value
        if probe is None:
            probe = min_value
        kind = _date_num(probe)[0]
        if min_value is None:
            min_value = 0 if kind is None else probe
        if max_value is None:
            max_value = 100 if kind is None else probe
        if value is None:
            value = min_value
        rng = isinstance(value, (list, tuple))
        is_float = kind is None and any(isinstance(x, float) for x in
                                       ([min_value, max_value, step] + (list(value) if rng else [value])) if x is not None)

        def num(x):
            return _date_num(x)[1] if kind else x

        def back(n):
            if kind:
                return _date_back(kind, n)
            return float(n) if is_float else int(round(n))

        def from_js(v):
            return tuple(back(x) for x in v) if isinstance(v, list) else back(v)
        dflt = tuple(value) if rng else value
        wid, val = _widget("slider", label, key, (num(min_value), num(max_value), rng), dflt, from_js, on_change, args, kwargs)
        if step is None:
            step = {"date": 1, "datetime": 900, "time": 900}.get(kind, 0.01 if is_float else 1)
        elif kind == "date" and isinstance(step, _dt.timedelta):
            step = step.days or 1
        elif kind and isinstance(step, _dt.timedelta):
            step = step.total_seconds()
        jsval = [num(x) for x in val] if rng else num(val)
        opts = {"min_value": num(min_value), "max_value": num(max_value), "step": step, **_common(label_visibility, help, disabled)}
        if format:
            opts["format"] = format
        if kind:
            opts["date_kind"] = kind
        elif is_float:
            opts["is_float"] = True
        self._el("slider", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=jsval, opts=opts)
        return tuple(val) if rng else val

    def number_input(self, label, min_value=None, max_value=None, value="min", step=None, format=None, key=None,
                     help=None, on_change=None, args=None, kwargs=None, *, placeholder=None, disabled=False,
                     label_visibility="visible", icon=None, width="stretch"):
        is_float = any(isinstance(x, float) for x in (min_value, max_value, step, value if value != "min" else None)) or \
            bool(format and re.search(r"[eEfFgG]", format))
        if value == "min":
            value = min_value if min_value is not None else (0.0 if is_float else 0)

        def from_js(v):
            if v is None:
                return None
            return float(v) if is_float else int(round(v))
        wid, val = _widget("number_input", label, key, (min_value, max_value, is_float), value, from_js, on_change, args, kwargs)
        opts = {"value": val, "min_value": min_value, "max_value": max_value, "step": step if step is not None else (0.01 if is_float else 1),
                **_common(label_visibility, help, disabled)}
        if format:
            opts["format"] = format
        if placeholder:
            opts["placeholder"] = placeholder
        if is_float:
            opts["is_float"] = True
        self._el("number_input", wid=wid, key=None if key is None else str(key), label=_label_str(label),
                 value=_plain(val), opts=_plain(opts))
        return val

    def text_input(self, label, value="", max_chars=None, key=None, type="default", help=None, autocomplete=None,
                   on_change=None, args=None, kwargs=None, *, placeholder=None, disabled=False,
                   label_visibility="visible", icon=None, width="stretch"):
        wid, val = _widget("text_input", label, key, (max_chars, type), "" if value is None else str(value),
                           lambda v: "" if v is None else str(v), on_change, args, kwargs)
        opts = {**_common(label_visibility, help, disabled)}
        if max_chars:
            opts["max_chars"] = max_chars
        if type == "password":
            opts["type"] = "password"
        if placeholder:
            opts["placeholder"] = placeholder
        self._el("text_input", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=val, opts=opts)
        return val

    def date_input(self, label, value="today", min_value=None, max_value=None, key=None, help=None, on_change=None, args=None,
                   kwargs=None, *, format="YYYY/MM/DD", disabled=False, label_visibility="visible", width="stretch"):
        """A date picker (the browser's own): returns a datetime.date, or None when it's empty."""
        import datetime as _d
        if isinstance(value, str) and value == "today":
            v = _d.date.today().isoformat()
        elif value is None:
            v = ""
        else:
            v = (value.date() if isinstance(value, _d.datetime) else value).isoformat()
        wid, val = _widget("text_input", label, key, ("date",), v, lambda x: "" if x is None else str(x), on_change, args, kwargs)
        opts = {**_common(label_visibility, help, disabled), "type": "date"}
        self._el("text_input", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=val, opts=opts)
        try:
            return _d.date.fromisoformat(str(val)[:10]) if val else None
        except ValueError:
            return None

    def text_area(self, label, value="", height=None, max_chars=None, key=None, help=None, on_change=None, args=None,
                  kwargs=None, *, placeholder=None, disabled=False, label_visibility="visible", width="stretch"):
        wid, val = _widget("text_area", label, key, (max_chars,), "" if value is None else str(value),
                           lambda v: "" if v is None else str(v), on_change, args, kwargs)
        opts = {**_common(label_visibility, help, disabled)}
        if isinstance(height, int):
            opts["height"] = height
        if max_chars:
            opts["max_chars"] = max_chars
        if placeholder:
            opts["placeholder"] = placeholder
        self._el("text_area", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=val, opts=opts)
        return val

    def checkbox(self, label, value=False, key=None, help=None, on_change=None, args=None, kwargs=None, *,
                 disabled=False, label_visibility="visible", width="content"):
        wid, val = _widget("checkbox", label, key, (), bool(value), bool, on_change, args, kwargs)
        self._el("checkbox", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=bool(val),
                 opts=_common(label_visibility, help, disabled))
        return bool(val)

    def toggle(self, label, value=False, key=None, help=None, on_change=None, args=None, kwargs=None, *,
               disabled=False, label_visibility="visible", width="content"):
        wid, val = _widget("toggle", label, key, (), bool(value), bool, on_change, args, kwargs)
        self._el("toggle", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=bool(val),
                 opts=_common(label_visibility, help, disabled))
        return bool(val)

    def color_picker(self, label, value=None, key=None, help=None, on_change=None, args=None, kwargs=None, *,
                     disabled=False, label_visibility="visible", width="content"):
        wid, val = _widget("color_picker", label, key, (), value or "#000000", str, on_change, args, kwargs)
        self._el("color_picker", wid=wid, key=None if key is None else str(key), label=_label_str(label), value=val,
                 opts=_common(label_visibility, help, disabled))
        return val

    def file_uploader(self, label, type=None, accept_multiple_files=False, key=None, help=None, on_change=None,
                      args=None, kwargs=None, *, max_upload_size=None, disabled=False, label_visibility="visible", width="stretch"):
        def from_js(v):
            if not v:
                return [] if accept_multiple_files else None
            files = v if isinstance(v, list) else [v]
            out = [UploadedFile(f.get("name", "file"), f.get("type", ""), base64.b64decode(f.get("b64", "")), f.get("id"))
                   for f in files]
            return out if accept_multiple_files else out[0]
        types_ = [type] if isinstance(type, str) else list(type or [])
        wid, val = _widget("file_uploader", label, key, (tuple(types_),), [] if accept_multiple_files else None,
                           from_js, on_change, args, kwargs)
        files = val if isinstance(val, list) else ([val] if val else [])
        if files:
            for f in files:
                try:
                    f.seek(0)
                except Exception:  # noqa: BLE001
                    pass
        jsval = [{"name": f.name, "size": f.size} for f in files] or None
        self._el("file_uploader", wid=wid, key=None if key is None else str(key), label=_label_str(label),
                 value=jsval, opts={"type": types_, "multiple": bool(accept_multiple_files), **_common(label_visibility, help, disabled)})
        return val

    def chat_input(self, placeholder="Your message", *, key=None, max_chars=None, max_upload_size=None,
                   accept_file=False, file_type=None, accept_audio=False, audio_sample_rate=16000, disabled=False,
                   on_submit=None, args=None, kwargs=None, width="stretch"):
        wid, val = _widget("chat_input", placeholder, key, (), None, lambda v: v, on_submit, args, kwargs, trigger=True)
        self._el("chat_input", wid=wid, key=None if key is None else str(key), label=_label_str(placeholder),
                 opts={"disabled": bool(disabled)})
        return val if isinstance(val, str) else None

    # ---------------------------------------------------------------- st.components.v1
    def _components_html(self, html, width=None, height=None, scrolling=False, *, tab_index=None):
        return self._el("components_html", body=_label_str(html), opts={"height": height, "scrolling": bool(scrolling)})


# the main area and the sidebar
_main = DeltaGenerator(None)
sidebar = DeltaGenerator("sidebar")


def _bind(name):
    fn = getattr(DeltaGenerator, name)

    @functools.wraps(fn)
    def call(*args, **kwargs):
        return fn(_main, *args, **kwargs)
    return call


for _name in ("markdown", "caption", "text", "title", "header", "subheader", "divider", "code", "latex", "html",
              "info", "warning", "error", "success", "exception", "metric", "write", "json", "image", "pyplot",
              "audio", "video", "dataframe", "table", "data_editor", "iframe", "container", "empty", "columns", "tabs",
              "expander", "popover", "chat_message", "button", "download_button", "link_button", "selectbox", "radio",
              "multiselect", "pills", "segmented_control", "select_slider", "slider", "number_input", "text_input", "date_input",
              "text_area", "checkbox", "toggle", "color_picker", "file_uploader", "chat_input"):
    globals()[_name] = _bind(_name)


@contextmanager
def spinner(text="In progress...", *, show_time=False, width="content"):
    cid = _rt.new_cid()
    parent = _rt.ctx[-1] if _rt.ctx else "main"
    _emit("spinner", parent, id=cid, text=str(text))
    try:
        yield
    finally:
        _emit("clear", cid)


def stop():
    raise StopException()


def rerun(*, scope="app", type=None):
    raise RerunException()


def set_page_config(*a, **k):
    return None


def toast(body, *, icon=None, duration="short"):
    _emit("toast", None, body=str(body))


def balloons():
    return None


snow = balloons


def fragment(func=None, *, run_every=None):
    if func is None:
        return lambda f: f
    return func


def dialog(title, *, width="small", dismissible=True, on_dismiss="ignore"):
    def deco(f):
        @functools.wraps(f)
        def run(*a, **k):
            with expander(title, expanded=True):
                return f(*a, **k)
        return run
    return deco


experimental_dialog = dialog


def progress(value=0, text=None, *, width="stretch"):
    ph = empty()

    class _P:
        def progress(self, v, text=None):
            ph.caption(text or f"{int(v if isinstance(v, int) else v * 100)}%")
            return self

        def empty(self):
            ph.empty()
    return _P().progress(value, text)


def echo(*a, **k):
    @contextmanager
    def _e():
        yield
    return _e()


# ======================================================================================== caching
_SIGS = {}
_SIMPLE = (str, int, float, bool, type(None), bytes)


def _simple(v):
    if isinstance(v, _SIMPLE):
        return True
    if isinstance(v, tuple):
        return all(_simple(x) for x in v)
    return False


def _cache_key(func, args, kwargs, skip_underscore=True):
    # the quick way (most calls): plain values only and no "_" parameters -- the values themselves are the key
    code = getattr(func, "__code__", None)
    names = _SIGS.get(code)
    if names is None and code is not None:
        names = _SIGS[code] = code.co_varnames[:code.co_argcount + code.co_kwonlyargcount]
    if names is not None and not any(n.startswith("_") for n in names) and all(_simple(a) for a in args) \
            and all(_simple(v) for v in kwargs.values()):
        return (args, tuple(sorted(kwargs.items())))
    try:
        sig = inspect.signature(func)
        bound = sig.bind_partial(*args, **kwargs)
        items = [(k, v) for k, v in bound.arguments.items() if not (skip_underscore and k.startswith("_"))]
    except Exception:  # noqa: BLE001
        items = [("args", args), ("kwargs", sorted(kwargs.items()))]
    h = hashlib.md5()
    for k, v in items:
        h.update(k.encode())
        h.update(_hash_value(v))
    return h.hexdigest()


def _hash_value(v):
    try:
        import pandas as pd
        if isinstance(v, (pd.DataFrame, pd.Series)):
            return pd.util.hash_pandas_object(v, index=True).values.tobytes() + repr(list(getattr(v, "columns", []))).encode()
    except Exception:  # noqa: BLE001
        pass
    try:
        return pickle.dumps(v, protocol=4)
    except Exception:  # noqa: BLE001
        return repr(v).encode("utf-8", "replace")


def _make_cache(kind):
    def decorator(func=None, *, ttl=None, max_entries=None, show_spinner=True, show_time=False, persist=None,
                  experimental_allow_widgets=False, hash_funcs=None, validate=None, scope="global"):
        if func is None:
            return lambda f: decorator(f, ttl=ttl, max_entries=max_entries, show_spinner=show_spinner)
        ident = f"{getattr(func, '__module__', '')}.{getattr(func, '__qualname__', '')}"
        try:
            ident += ":" + hashlib.md5(func.__code__.co_code).hexdigest()
        except Exception:  # noqa: BLE001
            pass
        seconds = None
        if isinstance(ttl, (int, float)):
            seconds = float(ttl)
        elif isinstance(ttl, _dt.timedelta):
            seconds = ttl.total_seconds()
        elif isinstance(ttl, str):
            m = re.match(r"\s*(\d+(?:\.\d+)?)\s*([smhd]?)", ttl)
            if m:
                seconds = float(m.group(1)) * {"": 1, "s": 1, "m": 60, "h": 3600, "d": 86400}[m.group(2)]

        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            store = _rt.caches.setdefault(ident, {})
            k = _cache_key(func, args, kwargs)
            hit = store.get(k)
            now = time.time()
            if hit is not None and (seconds is None or now - hit[1] < seconds):
                value = hit[0]
            else:
                value = func(*args, **kwargs)
                store[k] = (value, now)
                if max_entries and len(store) > max_entries:
                    for old in list(store)[: len(store) - max_entries]:
                        store.pop(old, None)
            if kind == "data":
                if isinstance(value, _SIMPLE) or (isinstance(value, tuple) and _simple(value)):
                    return value
                try:
                    import pandas as pd
                    if isinstance(value, (pd.DataFrame, pd.Series)):
                        return value.copy()
                except Exception:  # noqa: BLE001
                    pass
                try:
                    return copy.deepcopy(value)
                except Exception:  # noqa: BLE001
                    return value
            return value

        wrapper.clear = lambda *a, **k: _rt.caches.pop(ident, None)
        return wrapper

    decorator.clear = lambda: _rt.caches.clear()
    return decorator


cache_data = _make_cache("data")
cache_resource = _make_cache("resource")
cache = cache_data
experimental_memo = cache_data
experimental_singleton = cache_resource


# ======================================================================================== column_config (labels only)
class _ColumnConfig:
    def __getattr__(self, name):
        def make(label=None, *a, **k):
            return {"label": label, **{kk: vv for kk, vv in k.items() if isinstance(vv, (str, int, float, bool))}}
        return make


column_config = _ColumnConfig()


# ======================================================================================== submodules
from . import components  # noqa: E402,F401
from . import delta_generator  # noqa: E402,F401
from . import runtime  # noqa: E402,F401
