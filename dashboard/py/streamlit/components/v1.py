"""st.components.v1 in the browser: html() and declare_component() (the custom court-drawing tool)."""
import os

import streamlit as _st


def html(html, width=None, height=None, scrolling=False, *, tab_index=None):
    return _st._main._components_html(html, width=width, height=height, scrolling=scrolling)


def iframe(src, width=None, height=None, scrolling=False, *, tab_index=None):
    return _st._main.iframe(src, height=height or 150, scrolling=scrolling)


def declare_component(name, url=None, path=None):
    """A two-way component: its page (index.html in `path`) is shown in an iframe and talks to the dashboard with
    Streamlit's component messages; the value it sends back is what the function returns."""
    where = None
    if path:
        rel = os.path.relpath(os.path.abspath(path), _st._APP_ROOT) if getattr(_st, "_APP_ROOT", None) else path
        where = "app/" + rel.replace(os.sep, "/").strip("/") + "/index.html"
    else:
        where = url

    def component(*, key=None, default=None, on_change=None, **kwargs):
        wid, val = _st._widget("component:" + name, name, key, tuple(sorted((k, repr(v)) for k, v in kwargs.items()))
                               if key is None else (), default, lambda v: v, on_change)
        target = _st._main._target()
        _st._emit("component", target, wid=wid, key=None if key is None else str(key), url=where,
                  args=_st._plain(kwargs))
        return val
    return component
