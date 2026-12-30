package com.bradleyanalytics.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONObject;

/** The Home Screen widgets: each is one picture, drawn here from bradley-analytics.com/widget?team=... for the team picked in the app. */
public abstract class BAWidget extends AppWidgetProvider {
    static final int GOLD = 0xFFF5D370, INK = 0xFFF4F1EA, MUTE = 0xFF9A948A;
    static final Class<?>[] ALL = { LiveWidget.class, ChanceWidget.class, ShotsWidget.class, RaceWidget.class, HighlightWidget.class };

    abstract void draw(Pen p, JSONObject d) throws Exception;

    static void refreshAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> k : ALL) {
            int[] ids = m.getAppWidgetIds(new ComponentName(c, k));
            if (ids.length == 0) continue;
            Intent i = new Intent(c, k);
            i.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            c.sendBroadcast(i);
        }
    }

    @Override
    public void onUpdate(final Context c, final AppWidgetManager m, final int[] ids) {
        final BroadcastReceiver.PendingResult wait = goAsync();
        new Thread(() -> {
            JSONObject d = null;
            String team = c.getSharedPreferences("CapacitorStorage", Context.MODE_PRIVATE).getString("widgetTeam", "");
            try { if (team != null && !team.isEmpty()) d = fetch(team); } catch (Exception e) { d = null; }
            try {
                for (int id : ids) paint(c, m, id, d, team);
                boolean live = d != null && d.optJSONObject("game") != null && "in".equals(d.optJSONObject("game").optString("state"));
                if (live) later(c);
            } catch (Exception e) { /* the last picture stays */ } finally { if (wait != null) wait.finish(); }
        }).start();
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { onUpdate(c, m, new int[] { id }); }

    // during your team's game: again in five minutes (Android may wait a little longer to save battery)
    private void later(Context c) {
        Intent i = new Intent(c, getClass());
        i.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        i.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, getClass())));
        AlarmManager a = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        a.set(AlarmManager.RTC, System.currentTimeMillis() + 5 * 60000L, PendingIntent.getBroadcast(c, getClass().getName().hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    private static JSONObject fetch(String team) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL("https://www.bradley-analytics.com/widget?team=" + Uri.encode(team)).openConnection();
        h.setConnectTimeout(5000);
        h.setReadTimeout(5000);
        try (InputStream in = h.getInputStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[8192];
            for (int n; (n = in.read(b)) > 0; ) o.write(b, 0, n);
            return new JSONObject(o.toString("UTF-8"));
        } finally { h.disconnect(); }
    }

    private void paint(Context c, AppWidgetManager m, int id, JSONObject d, String team) {
        if (d == null && team != null && !team.isEmpty()) return;               // (no internet: what it showed stays)
        Bundle o = m.getAppWidgetOptions(id);
        float k = Math.min(2.5f, c.getResources().getDisplayMetrics().density);
        int w = Math.max(110, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)), h = Math.max(60, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 120));
        w = Math.min(w, 420);
        h = Math.min(h, 420);
        Bitmap b = Bitmap.createBitmap((int) (w * k), (int) (h * k), Bitmap.Config.ARGB_8888);
        Pen p = new Pen(new Canvas(b), k, w, h);
        p.back();
        String open = "index.html";
        if (d == null) p.mid("Open Bradley Analytics", "and pick your team", h / 2f);
        else {
            try { draw(p, d); } catch (Exception e) { p.mid(d.optString("tri"), "Nothing yet", h / 2f); }
            open = link(d);
        }
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_ba);
        v.setImageViewBitmap(R.id.ba_pic, b);
        v.setContentDescription(R.id.ba_pic, p.said.toString().trim());
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("bradleyanalytics://open?u=" + Uri.encode(open)));
        i.setPackage(c.getPackageName());
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.ba_pic, PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(id, v);
    }

    String link(JSONObject d) {
        JSONObject g = game(d);
        return g == null ? "index.html" : g.optString("url", "index.html");
    }

    static JSONObject game(JSONObject d) {
        JSONObject g = d.optJSONObject("game");
        return g != null ? g : d.optJSONObject("next");
    }

    static String when(String iso) {
        try {
            SimpleDateFormat f = new SimpleDateFormat(iso.length() > 17 ? "yyyy-MM-dd'T'HH:mm:ss'Z'" : "yyyy-MM-dd'T'HH:mm'Z'", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date t = f.parse(iso);
            return new SimpleDateFormat("EEE h:mm a", Locale.getDefault()).format(t);
        } catch (Exception e) { return ""; }
    }

    static int color(String hex) { try { return Color.parseColor("#" + hex); } catch (Exception e) { return 0xFF444444; } }

    /** Drawing in dp. */
    static class Pen {
        final Canvas c; final Paint q = new Paint(Paint.ANTI_ALIAS_FLAG); final float w, h; final StringBuilder said = new StringBuilder();

        Pen(Canvas c, float k, float w, float h) { this.c = c; this.w = w; this.h = h; c.scale(k, k); }

        void back() {
            q.setStyle(Paint.Style.FILL);
            q.setColor(0xFF0D0C0B);
            c.drawRoundRect(new RectF(0, 0, w, h), 24, 24, q);
            q.setStyle(Paint.Style.STROKE);
            q.setStrokeWidth(1);
            q.setColor(0x33F5D370);
            c.drawRoundRect(new RectF(.5f, .5f, w - .5f, h - .5f), 24, 24, q);
        }

        float text(String s, float x, float y, float size, int color, boolean bold, int align) {
            q.setStyle(Paint.Style.FILL);
            q.setColor(color);
            q.setTextSize(size);
            q.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
            float n = q.measureText(s);
            c.drawText(s, align == 0 ? x : align == 1 ? x - n / 2 : x - n, y, q);
            said.append(s).append(' ');
            return n;
        }

        String fit(String s, float size, float room) {
            q.setTextSize(size);
            if (q.measureText(s) <= room) return s;
            while (s.length() > 1 && q.measureText(s + "\u2026") > room) s = s.substring(0, s.length() - 1);
            return s.trim() + "\u2026";
        }

        void mid(String a, String b, float y) { text(a, w / 2, y - 3, 15, INK, true, 1); text(b, w / 2, y + 16, 12, MUTE, false, 1); }

        void dot(float x, float y, float r, int color, boolean full) {
            q.setColor(color);
            q.setStyle(full ? Paint.Style.FILL : Paint.Style.STROKE);
            q.setStrokeWidth(1.4f);
            c.drawCircle(x, y, r, q);
        }

        void badge(JSONObject t, float x, float y, float r) {
            dot(x, y, r, color(t.optString("c")), true);
            text(t.optString("t"), x, y + r * .27f, r * .74f, 0xFFFFFFFF, true, 1);
        }

        void line(float x1, float y1, float x2, float y2, int color, float wide) {
            q.setStyle(Paint.Style.STROKE);
            q.setStrokeWidth(wide);
            q.setColor(color);
            c.drawLine(x1, y1, x2, y2, q);
        }

        // away, the score and the clock, home: along the top
        void score(JSONObject g, float y) {
            JSONObject a = g.optJSONObject("away"), b = g.optJSONObject("home");
            boolean pre = "pre".equals(g.optString("state")), live = "in".equals(g.optString("state"));
            float r = Math.min(19, w / 13);
            badge(a, 16 + r, y, r);
            badge(b, w - 16 - r, y, r);
            if (pre) { text(when(g.optString("start")), w / 2, y + 5, Math.min(16, w / 13), INK, true, 1); return; }
            float z = Math.min(26, w / 9);
            text(String.valueOf(a.optInt("s")), 24 + 2 * r, y + z * .36f, z, INK, true, 0);
            text(String.valueOf(b.optInt("s")), w - 24 - 2 * r, y + z * .36f, z, INK, true, 2);
            text(g.optString("status"), w / 2, y + 4, Math.min(12, w / 18), live ? GOLD : MUTE, true, 1);
        }
    }
}
