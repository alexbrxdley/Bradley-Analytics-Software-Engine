"""Matplotlib, imported the first time something is drawn with it -- not when the dashboard starts.

In the browser (Pyodide) importing matplotlib.pyplot takes several seconds, and most pages (Home, the Database pages,
My Team) never draw with it. The modules that use it say `plt = lazy("matplotlib.pyplot")` instead of
`import matplotlib.pyplot as plt`; nothing else changes."""
import importlib


class _Lazy:
    __slots__ = ("_name", "_mod")

    def __init__(self, name):
        object.__setattr__(self, "_name", name)
        object.__setattr__(self, "_mod", None)

    def _load(self):
        m = object.__getattribute__(self, "_mod")
        if m is None:
            m = importlib.import_module(object.__getattribute__(self, "_name"))
            object.__setattr__(self, "_mod", m)
        return m

    def __getattr__(self, attr):
        m = self._load()
        try:
            return getattr(m, attr)
        except AttributeError:
            # a submodule not imported yet (matplotlib.text, matplotlib.patches ...)
            return importlib.import_module(object.__getattribute__(self, "_name") + "." + attr)

    def __setattr__(self, attr, value):
        setattr(self._load(), attr, value)

    def __repr__(self):
        return "<lazy module " + object.__getattribute__(self, "_name") + ">"


def lazy(name):
    return _Lazy(name)


def lazy_class(module, name):
    """A class from a matplotlib module, imported when first called (court.py's Rectangle, visuals.py's OffsetImage)."""
    def make(*a, **k):
        return getattr(importlib.import_module(module), name)(*a, **k)
    make.__name__ = name
    return make
