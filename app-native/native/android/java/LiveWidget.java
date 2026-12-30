package com.bradleyanalytics.app;

import org.json.JSONArray;
import org.json.JSONObject;

/** Live Game: the score, the clock and the chance to win; before the game, when it starts. */
public class LiveWidget extends BAWidget {
    @Override
    void draw(Pen p, JSONObject d) {
        JSONObject g = game(d);
        if (g == null) { p.mid(d.optString("tri"), "No games coming up", p.h / 2); return; }
        boolean live = "in".equals(g.optString("state"));
        JSONArray wp = d.optJSONArray("wp");
        boolean chance = live && wp != null && wp.length() > 0;
        p.score(g, chance || p.h < 90 ? p.h * .42f : p.h * .45f);
        if (chance) {
            int n = wp.optInt(wp.length() - 1);
            float y = p.h - 20, x = 16, full = p.w - 32;
            p.line(x, y, x + full, y, 0x33FFFFFF, 6);
            p.line(x, y, x + full * n / 100f, y, GOLD, 6);
            if (p.h > 84) p.text(d.optString("tri") + " " + n + "% to win", p.w / 2, y - 8, 11, GOLD, true, 1);
        } else if (p.h > 84) p.text(g.optJSONObject("away").optString("r") + "   " + g.optJSONObject("home").optString("r"), p.w / 2, p.h - 14, 11, MUTE, false, 1);
    }
}
