package ch.duartesantos.opengym.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.net.Uri;
import android.widget.RemoteViews;
import ch.duartesantos.opengym.MainActivity;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared drawing for the three phone widgets (activities, Stay Fit, health):
 * they all show the last fetched summary (PhoneWidgetFetcher), open the app
 * through the opengym:// links (lib/widget-links.js runs them), and refresh
 * through PhoneWidgetRefreshReceiver. Dark card #0F141C, limettengruen accents,
 * matching the HTML widget page (widget-page.js).
 */
public abstract class PhoneWidgetBase extends AppWidgetProvider {

    static final int LIME = 0xFFA3E635;
    static final int CELL_EMPTY = 0xFF23262D;

    protected abstract RemoteViews buildViews(Context context, int id);

    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) draw(context, mgr, this, id);
    }

    @Override
    public void onEnabled(Context context) {
        // First placement: start the half-hourly background refresh and fetch once.
        PhoneWidgetScheduler.schedule(context);
        PhoneWidgetScheduler.refreshNow(context);
    }

    /** Redraw every phone widget of every kind with the stored snapshot. */
    public static boolean updateAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        Class<?>[] kinds = {ActivitiesWidgetProvider.class, StayfitWidgetProvider.class, HealthWidgetProvider.class};
        boolean any = false;
        for (Class<?> kind : kinds) {
            try {
                PhoneWidgetBase provider = (PhoneWidgetBase) kind.getDeclaredConstructor().newInstance();
                int[] ids = mgr.getAppWidgetIds(new ComponentName(context, kind));
                for (int id : ids) {
                    draw(context, mgr, provider, id);
                    any = true;
                }
            } catch (Exception e) {
                // a kind the launcher no longer has: skip it
            }
        }
        return any;
    }

    private static void draw(Context context, AppWidgetManager mgr, PhoneWidgetBase provider, int id) {
        try {
            mgr.updateAppWidget(id, provider.buildViews(context, id));
        } catch (Exception e) {
            // a widget the launcher no longer has: nothing to draw
        }
    }

    static JSONObject snapshot(Context context) {
        return PhoneWidgetFetcher.snapshot(context);
    }

    /** A tap: the app, at the screen the opengym:// link names (lib/widget-links.js). */
    static PendingIntent open(Context context, String link, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .setData(Uri.parse(link))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** The small refresh arrow: one background fetch, then every widget redraws. */
    static PendingIntent refresh(Context context, int requestCode) {
        Intent intent = new Intent(context, PhoneWidgetRefreshReceiver.class)
                .setAction(PhoneWidgetRefreshReceiver.ACTION)
                .setData(Uri.parse("opengym-phone-widget://refresh/" + requestCode));
        return PendingIntent.getBroadcast(context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static double num(JSONObject object, String key) {
        if (object == null || !object.has(key)) return Double.NaN;
        double value = object.optDouble(key, Double.NaN);
        return Double.isNaN(value) ? Double.NaN : value;
    }

    static JSONObject child(JSONObject object, String key) {
        return object == null ? null : object.optJSONObject(key);
    }

    /** The trainings heatmap as one bitmap: 7 cells in a row, or 30 in two rows of 15. */
    static Bitmap heatmapBitmap(Context context, JSONArray heat) {
        if (heat == null || heat.length() == 0) return null;
        int count = heat.length();
        int cols = Math.min(count, 15);
        int rows = (count + cols - 1) / cols;
        float density = context.getResources().getDisplayMetrics().density;
        int cell = Math.round((count <= 7 ? 17 : 12) * density);
        int gap = Math.round(3 * density);
        int width = cols * cell + (cols - 1) * gap;
        int height = rows * cell + (rows - 1) * gap;
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.FILL);
        for (int i = 0; i < count; i++) {
            JSONObject day = heat.optJSONObject(i);
            int level = day == null ? 0 : day.optInt("level", 0);
            paint.setColor(PhoneWidgetText.levelColor(level));
            float x = (i % cols) * (cell + gap);
            float y = (i / cols) * (cell + gap);
            canvas.drawRoundRect(new RectF(x, y, x + cell, y + cell), cell * 0.3f, cell * 0.3f, paint);
        }
        return bitmap;
    }

    /** The Stay Fit semicircle: the share of today's burn already eaten, in lime on the dark track. */
    static Bitmap gaugeBitmap(Context context, double intakeKcal, double burnKcal) {
        float density = context.getResources().getDisplayMetrics().density;
        int width = Math.round(150 * density);
        int height = Math.round(84 * density);
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        float stroke = 10 * density;
        RectF box = new RectF(stroke, stroke, width - stroke, (width - stroke) * 2 - stroke);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(stroke);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setColor(CELL_EMPTY);
        canvas.drawArc(box, 180, 180, false, paint);
        double share = burnKcal > 0 ? Math.max(0, Math.min(1, intakeKcal / burnKcal)) : 0;
        if (share > 0) {
            paint.setColor(LIME);
            canvas.drawArc(box, 180, (float) (180 * share), false, paint);
        }
        return bitmap;
    }
}
