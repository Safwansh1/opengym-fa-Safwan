package ch.duartesantos.opengym.widgets;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * The refresh button in each phone widget (WidgetBridgePlugin's widgets, the
 * small arrow at their corner): queues one background fetch. Explicit
 * component only, exported=false, so nothing but our own PendingIntents reach it.
 */
public class PhoneWidgetRefreshReceiver extends BroadcastReceiver {
    public static final String ACTION = "ch.duartesantos.opengym.PHONE_WIDGET_REFRESH";

    @Override
    public void onReceive(Context context, Intent intent) {
        PhoneWidgetScheduler.refreshNow(context);
    }
}
