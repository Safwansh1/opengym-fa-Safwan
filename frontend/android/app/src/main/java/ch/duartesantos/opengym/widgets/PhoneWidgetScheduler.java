package ch.duartesantos.opengym.widgets;

import android.content.Context;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.concurrent.TimeUnit;

/**
 * When the widgets refresh: a periodic job every 30 minutes (the shortest sane
 * cadence for a home-screen number, and the one the server's own sync keeps)
 * plus a one-time job for the refresh button in each widget. Scheduling is
 * idempotent (KEEP/REPLACE on fixed unique names), so calling it on every app
 * start and widget placement is free.
 */
public final class PhoneWidgetScheduler {
    private static final String PERIODIC = "opengym-phone-widgets";
    private static final String ONCE = "opengym-phone-widget-refresh";

    private PhoneWidgetScheduler() {}

    public static void schedule(Context context) {
        try {
            PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                    PhoneWidgetWorker.class, 30, TimeUnit.MINUTES)
                    .setConstraints(new Constraints.Builder()
                            .setRequiredNetworkType(NetworkType.CONNECTED)
                            .build())
                    .build();
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                    PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request);
        } catch (Exception e) {
            // No WorkManager on this build: the widgets still refresh with the
            // system update period and their own buttons.
        }
    }

    /** One refresh now (the widgets' refresh buttons, and after the token is stored). */
    public static void refreshNow(Context context) {
        try {
            WorkManager.getInstance(context).enqueueUniqueWork(
                    ONCE, ExistingWorkPolicy.REPLACE,
                    new OneTimeWorkRequest.Builder(PhoneWidgetWorker.class).build());
        } catch (Exception e) {
            // as above
        }
    }
}
