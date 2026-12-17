package ch.duartesantos.opengym.widgets;

import android.content.Context;
import android.widget.RemoteViews;
import ch.duartesantos.opengym.R;
import org.json.JSONObject;

/**
 * openGym · Health 4er-Box: heart rate, sleep, SpO2 and skin temperature side by
 * side (the freshest readings the server has). A tap opens the Health Hub.
 */
public class HealthWidgetProvider extends PhoneWidgetBase {

    @Override
    protected RemoteViews buildViews(Context context, int id) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_phone_health);
        JSONObject summary = snapshot(context);
        JSONObject health = child(summary, "health");
        if (health != null) {
            views.setTextViewText(R.id.pw_hr, PhoneWidgetText.heartRateText(num(health, "heartRateBpm")));
            views.setTextViewText(R.id.pw_sleep, PhoneWidgetText.sleepText(num(health, "sleepMinutes")));
            views.setTextViewText(R.id.pw_spo2, PhoneWidgetText.spo2Text(num(health, "spo2Pct")));
            views.setTextViewText(R.id.pw_temp, PhoneWidgetText.tempText(num(health, "skinTempC")));
        } else {
            String empty = PhoneWidgetConfig.configured(context) ? "–" : "Token fehlt";
            views.setTextViewText(R.id.pw_hr, empty);
            views.setTextViewText(R.id.pw_sleep, "–");
            views.setTextViewText(R.id.pw_spo2, "–");
            views.setTextViewText(R.id.pw_temp, "–");
        }
        views.setOnClickPendingIntent(R.id.pw_root_health, open(context, "opengym://widget-health", id * 16 + 7));
        views.setOnClickPendingIntent(R.id.pw_refresh_health, refresh(context, id * 16 + 8));
        return views;
    }
}
