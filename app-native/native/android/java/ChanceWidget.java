package com.bradleyanalytics.app;

import android.graphics.Paint;
import android.graphics.Path;
import org.json.JSONArray;
import org.json.JSONObject;

/** Win Chance: your team's chance to win, all through the game, as a line. */
public class ChanceWidget extends BAWidget {
    @Override
    void draw(Pen p, JSONObject d) {
        JSONObject g = game(d);
        if (g == null) { p.mid(d.optString("tri"), "No games coming up", p.h / 2); return; }
        p.score(g, 32);
        JSONArray v = d.optJSONArray("wp");
        float x = 16, y = 60, w = p.w - 32, h = p.h - y - 16;
        if (v == null || v.length() < 2 || h < 20) { if (h >= 20) p.text("The win-chance line starts at tip-off", p.w / 2, y + h / 2, 11, MUTE, false, 1); return; }
        p.line(x, y + h / 2, x + w, y + h / 2, 0x33FFFFFF, 1);
        Path line = new Path();
        for (int i = 0; i < v.length(); i++) {
            float a = x + w * i / (v.length() - 1), b = y + h * (100 - v.optInt(i)) / 100f;
            if (i == 0) line.moveTo(a, b); else line.lineTo(a, b);
        }
        p.q.setStyle(Paint.Style.STROKE);
        p.q.setStrokeWidth(2.6f);
        p.q.setStrokeJoin(Paint.Join.ROUND);
        p.q.setColor(GOLD);
        p.c.drawPath(line, p.q);
        int n = v.optInt(v.length() - 1);
        p.dot(x + w, y + h * (100 - n) / 100f, 4, GOLD, true);
        p.text(d.optString("tri") + " " + n + "%", x + 2, y + 12, 12, GOLD, true, 0);
    }
}
