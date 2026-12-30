package com.bradleyanalytics.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** What docs/ba-app/native.js asks of Android: a playing video that shrinks to a small window, and the widgets. */
@CapacitorPlugin(name = "BAExtras")
public class BAExtras extends Plugin {
    static volatile boolean playing = false, tall = false;
    static BAExtras self;

    @Override
    public void load() { self = this; }

    @PluginMethod
    public void setPlaying(PluginCall call) {
        playing = Boolean.TRUE.equals(call.getBoolean("on", false));
        tall = Boolean.TRUE.equals(call.getBoolean("tall", false));
        call.resolve();
    }

    @PluginMethod
    public void refreshWidgets(PluginCall call) {
        BAWidget.refreshAll(getContext());
        call.resolve();
    }

    static void pip(boolean on) {
        if (self == null) return;
        JSObject o = new JSObject();
        o.put("on", on);
        self.notifyListeners("pip", o);
    }
}
