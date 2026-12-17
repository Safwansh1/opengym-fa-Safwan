package ch.duartesantos.opengym.widgets;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONObject;

/**
 * The background refresh: fetch the summary once, then redraw all three phone
 * widgets with it. Runs every 30 minutes (PhoneWidgetScheduler) and on demand
 * from each widget's refresh button. A failed fetch keeps the last numbers on
 * the widgets and asks for a retry later.
 */
public class PhoneWidgetWorker extends Worker {
    public PhoneWidgetWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        JSONObject fetched = PhoneWidgetFetcher.fetchAndStore(context);
        PhoneWidgetBase.updateAll(context);
        // Not configured yet is not a failure: the widgets show their hint until
        // the token is stored. An unreachable server retries with backoff.
        if (fetched != null || !PhoneWidgetConfig.configured(context)) return Result.success();
        return Result.retry();
    }
}
