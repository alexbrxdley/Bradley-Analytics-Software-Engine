package com.bradleyanalytics.app;

import android.graphics.Paint;
import android.graphics.RectF;
import org.json.JSONArray;
import org.json.JSONObject;

/** Shot Map: where your team is shooting from tonight. Gold went in; hollow missed. */
public class ShotsWidget extends BAWidget {
    @Override
    void draw(Pen p, JSONObject d) {
        JSONArray s = d.optJSONArray("shots");
        JSONObject g = game(d);
        float top = 30, k = Math.min((p.w - 28) / 50f, (p.h - top - 12) / 34f), x0 = (p.w - 50 * k) / 2, y0 = top;
        int made = 0, n = s == null ? 0 : s.length();
        for (int i = 0; i < n; i++) made += s.optJSONArray(i).optInt(2);
        p.text(d.optString("tri") + " shots", 16, 22, 12, INK, true, 0);
        p.text(n > 0 ? made + " of " + n : g == null ? "" : when(g.optString("start")), p.w - 16, 22, 12, GOLD, true, 2);
        int l = 0x55FFFFFF;
        p.line(x0, y0, x0 + 50 * k, y0, l, 1.2f);
        p.q.setStyle(Paint.Style.STROKE);
        p.q.setStrokeWidth(1.2f);
        p.q.setColor(l);
        p.c.drawRect(new RectF(x0 + 17 * k, y0, x0 + 33 * k, y0 + 19 * k), p.q);
        p.c.drawCircle(x0 + 25 * k, y0 + 5.25f * k, .9f * k, p.q);
        float r = 23.75f * k;
        p.c.drawArc(new RectF(x0 + 25 * k - r, y0 + 5.25f * k - r, x0 + 25 * k + r, y0 + 5.25f * k + r), 22, 136, false, p.q);
        p.line(x0 + 3 * k, y0, x0 + 3 * k, y0 + 14 * k, l, 1.2f);
        p.line(x0 + 47 * k, y0, x0 + 47 * k, y0 + 14 * k, l, 1.2f);
        for (int i = 0; i < n; i++) {
            JSONArray q = s.optJSONArray(i);
            float y = (float) q.optDouble(1) + 5.25f;
            if (y > 34) continue;
            boolean in = q.optInt(2) == 1;
            p.dot(x0 + (float) q.optDouble(0) * k, y0 + Math.max(1, y) * k, Math.max(2.2f, .75f * k), in ? GOLD : 0x99FFFFFF, in);
        }
    }
}
