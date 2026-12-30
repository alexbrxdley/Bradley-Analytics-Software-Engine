package com.bradleyanalytics.app;

import android.graphics.Paint;
import android.graphics.Path;
import org.json.JSONObject;

/** Latest Highlight: your team's newest one; a tap plays it in the app. */
public class HighlightWidget extends BAWidget {
    @Override
    void draw(Pen p, JSONObject d) {
        JSONObject x = d.optJSONObject("highlight");
        if (x == null) { p.mid(d.optString("tri") + " highlights", "The next one shows here", p.h / 2); return; }
        float m = p.h / 2;
        p.dot(40, m, 22, GOLD, true);
        Path t = new Path();
        t.moveTo(34, m - 10); t.lineTo(51, m); t.lineTo(34, m + 10); t.close();
        p.q.setStyle(Paint.Style.FILL);
        p.q.setColor(0xFF0D0C0B);
        p.c.drawPath(t, p.q);
        p.text(d.optString("tri") + " \u00b7 " + x.optString("kind"), 76, m - 6, 12, GOLD, true, 0);
        p.text(p.fit(x.optString("title"), 15, p.w - 92), 76, m + 14, 15, INK, true, 0);
    }

    @Override
    String link(JSONObject d) {
        JSONObject x = d.optJSONObject("highlight");
        return x == null || x.optString("url").isEmpty() ? "index.html" : x.optString("url");
    }
}
