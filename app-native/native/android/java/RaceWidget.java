package com.bradleyanalytics.app;

import org.json.JSONArray;
import org.json.JSONObject;

/** Playoff Race: your team and the teams right around it. */
public class RaceWidget extends BAWidget {
    @Override
    void draw(Pen p, JSONObject d) {
        JSONArray r = d.optJSONArray("race");
        if (r == null || r.length() == 0) { p.mid(d.optString("tri"), "Standings aren't in yet", p.h / 2); return; }
        int n = Math.min(r.length(), (int) ((p.h - 20) / 20));
        float step = (p.h - 16) / n, y = 8 + step / 2;
        int from = 0;
        for (int i = 0; i < r.length(); i++) if (r.optJSONObject(i).optBoolean("me")) from = Math.max(0, Math.min(i - n / 2, r.length() - n));
        for (int i = from; i < from + n; i++, y += step) {
            JSONObject t = r.optJSONObject(i);
            boolean me = t.optBoolean("me");
            p.text(String.valueOf(t.optInt("seed")), 28, y + 5, 13, MUTE, false, 2);
            p.text(t.optString("t"), 42, y + 5, 14, me ? GOLD : INK, me, 0);
            p.text(t.optInt("w") + "-" + t.optInt("l"), p.w - 18, y + 5, 14, me ? GOLD : INK, me, 2);
        }
    }

    @Override
    String link(JSONObject d) { return "index.html"; }
}
