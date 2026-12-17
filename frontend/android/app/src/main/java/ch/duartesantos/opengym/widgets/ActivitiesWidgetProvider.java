package ch.duartesantos.opengym.widgets;

import android.content.Context;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.RemoteViews;
import ch.duartesantos.opengym.R;
import org.json.JSONObject;

/**
 * openGym · Aktivitäten & Streak: the current week streak, the training count
 * and the compact heatmap (7 days in week mode, 30 in month mode). A tap anywhere
 * on the widget opens the app at the training statistics (#/statistik?tab=gym).
 */
public class ActivitiesWidgetProvider extends PhoneWidgetBase {

    @Override
    protected RemoteViews buildViews(Context context, int id) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_phone_activities);
        JSONObject summary = snapshot(context);
        JSONObject stayFit = null;
        if (summary != null) {
            views.setTextViewText(R.id.pw_streak, "🔥 " + PhoneWidgetText.streakLine(summary.optInt("streakWeeks", 0)));
            views.setTextViewText(R.id.pw_trainings, PhoneWidgetText.trainingsLine(summary.optInt("trainings", 0)));
            views.setTextViewText(R.id.pw_sub, "month".equals(summary.optString("range", "")) ? "Monat (30 Tage)" : "Woche (7 Tage)");
            Bitmap heat = heatmapBitmap(context, summary.optJSONArray("heatmap"));
            if (heat != null) {
                views.setImageViewBitmap(R.id.pw_heat, heat);
                views.setViewVisibility(R.id.pw_heat, View.VISIBLE);
            } else {
                views.setViewVisibility(R.id.pw_heat, View.GONE);
            }
        } else {
            views.setTextViewText(R.id.pw_streak, "🔥 –");
            views.setTextViewText(R.id.pw_trainings, PhoneWidgetConfig.configured(context) ? "Noch keine Daten" : "Token in den Einstellungen hinterlegen");
            views.setViewVisibility(R.id.pw_heat, View.GONE);
        }
        views.setOnClickPendingIntent(R.id.pw_root_activities, open(context, "opengym://widget-stats", id * 16 + 1));
        views.setOnClickPendingIntent(R.id.pw_refresh_activities, refresh(context, id * 16 + 2));
        return views;
    }
}
