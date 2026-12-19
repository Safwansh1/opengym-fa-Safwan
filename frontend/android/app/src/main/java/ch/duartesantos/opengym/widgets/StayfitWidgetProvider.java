package ch.duartesantos.opengym.widgets;

import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import ch.duartesantos.opengym.R;
import org.json.JSONObject;

/**
 * openGym · Stay Fit Ernährung: today's calorie deficit big, intake · burn ·
 * target under the gauge, and two real buttons: + Essen opens the ingredient
 * calculator, Foto-Scan the photo scanner (both through the app's widget links).
 */
public class StayfitWidgetProvider extends PhoneWidgetBase {

    @Override
    protected RemoteViews buildViews(Context context, int id) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_phone_stayfit);
        JSONObject summary = snapshot(context);
        JSONObject stayFit = child(summary, "stayFit");
        if (stayFit != null) {
            double intake = num(stayFit, "intakeKcal");
            double burn = num(stayFit, "burnKcal");
            views.setTextViewText(R.id.pw_deficit, PhoneWidgetText.deficitText(num(stayFit, "deficitKcal")));
            views.setTextViewText(R.id.pw_sub_stayfit, PhoneWidgetText.stayFitLine(
                    Double.isNaN(intake) ? 0 : intake,
                    Double.isNaN(burn) ? 0 : burn,
                    num(stayFit, "targetKcal")));
            double deficit = num(stayFit, "deficitKcal");
            views.setImageViewBitmap(R.id.pw_gauge, gaugeBitmap(context, Double.isNaN(deficit) ? 0 : deficit));
            views.setViewVisibility(R.id.pw_gauge, View.VISIBLE);
        } else {
            views.setTextViewText(R.id.pw_deficit, "– kcal");
            views.setTextViewText(R.id.pw_sub_stayfit, PhoneWidgetConfig.configured(context)
                    ? "Noch keine Daten" : "Token in den Einstellungen hinterlegen");
            views.setViewVisibility(R.id.pw_gauge, View.GONE);
        }
        views.setOnClickPendingIntent(R.id.pw_root_stayfit, open(context, "opengym://widget-health", id * 16 + 3));
        views.setOnClickPendingIntent(R.id.pw_add, open(context, "opengym://widget-add", id * 16 + 4));
        views.setOnClickPendingIntent(R.id.pw_scan, open(context, "opengym://widget-scan", id * 16 + 5));
        views.setOnClickPendingIntent(R.id.pw_refresh_stayfit, refresh(context, id * 16 + 6));
        return views;
    }
}
