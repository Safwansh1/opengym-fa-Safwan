package ch.duartesantos.opengym;

import android.content.Context;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.concurrent.TimeUnit;

/**
 * When the background ingest runs: every 15 minutes, the shortest period Android allows,
 * on any connection. Scheduling is idempotent (KEEP on a fixed unique name, like the phone
 * widgets), so asking on every app start is free. A retry backs off exponentially from one
 * minute, which also covers a server 429's Retry-After in practice.
 */
public final class HealthConnectSyncScheduler {
    private static final String PERIODIC = "opengym-health-connect-sync";

    private HealthConnectSyncScheduler() {}

    public static void schedule(Context context) {
        try {
            PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                    HealthConnectSyncWorker.class, 15, TimeUnit.MINUTES)
                    .setConstraints(new Constraints.Builder()
                            .setRequiredNetworkType(NetworkType.CONNECTED)
                            .build())
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                    .build();
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                    PERIODIC, ExistingPeriodicWorkPolicy.KEEP, request);
        } catch (Exception e) {
            // No WorkManager on this build: the foreground sync on app open still covers it.
        }
    }
}
