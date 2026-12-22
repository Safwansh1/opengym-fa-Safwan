package ch.duartesantos.opengym;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.CookieManager;
import androidx.annotation.NonNull;
import androidx.health.connect.client.HealthConnectClient;
import androidx.health.connect.client.PermissionController;
import androidx.health.connect.client.records.HeartRateRecord;
import androidx.health.connect.client.records.OxygenSaturationRecord;
import androidx.health.connect.client.records.Record;
import androidx.health.connect.client.records.SkinTemperatureRecord;
import androidx.health.connect.client.records.SleepSessionRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.request.ReadRecordsRequest;
import androidx.health.connect.client.response.ReadRecordsResponse;
import androidx.health.connect.client.time.TimeRangeFilter;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Set;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.jvm.JvmClassMappingKt;
import kotlinx.coroutines.BuildersKt;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The background ingest: every 15 minutes (HealthConnectSyncScheduler, the shortest period
 * Android allows) read what Health Connect gained since the last successful run and push it
 * to the server's Health Hub, so widgets and a desktop browser stay current without the app
 * being opened. The foreground JS sync (lib/health-sync.js) keeps its own cursor and buffer;
 * the two overlap freely because the server dedupes by the idempotency keys both sides build
 * the same way (HealthRead.ingestSamples mirrors lib/health-ingest.js).
 *
 * Configuration (server base and the paired phone's headers) is handed over by JS through
 * HealthConnectPlugin.configureBackgroundSync and kept in SharedPreferences, the same pattern
 * as NudgeCheck. In the sideload server.url mode there is no bearer: the session cookie is
 * then read from the WebView's CookieManager. No configuration, no permission, no Health
 * Connect: a quiet success, and the foreground sync stays the primary path. A 401/403 is a
 * failure (no retry loop until JS reconfigures); 429, 5xx and network errors retry with the
 * WorkManager backoff the scheduler sets.
 */
public class HealthConnectSyncWorker extends Worker {
    static final String PREFS = "opengym_health_sync";
    private static final String KEY_BASE = "base";
    private static final String KEY_HEADERS = "headers";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_CURSOR = "cursor";
    private static final String PROVIDER = "com.google.android.apps.healthdata";
    private static final String READ_STEPS = "android.permission.health.READ_STEPS";
    private static final String READ_HEART_RATE = "android.permission.health.READ_HEART_RATE";
    private static final String READ_SLEEP = "android.permission.health.READ_SLEEP";
    private static final String READ_OXYGEN = "android.permission.health.READ_OXYGEN_SATURATION";
    private static final String READ_SKIN_TEMP = "android.permission.health.READ_SKIN_TEMPERATURE";
    private static final String READ_WEIGHT = "android.permission.health.READ_WEIGHT";
    private static final int PAGE = 1000;
    private static final int MAX_PAGES = 50;
    private static final int BATCH = 500;
    private static final long FIRST_MS = 24 * 3600_000L;
    private static final long BACK_MS = 7 * 24 * 3600_000L;
    private static final long MARGIN_MS = 5 * 60_000L;

    public HealthConnectSyncWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context ctx = getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String base = prefs.getString(KEY_BASE, "");
        if (!prefs.getBoolean(KEY_ENABLED, false) || base == null || base.isEmpty()) return Result.success();
        if (!available(ctx)) return Result.success();
        long now = System.currentTimeMillis();
        long cursor = prefs.getLong(KEY_CURSOR, 0);
        long todayStart = java.time.LocalDate.now().atStartOfDay(java.time.ZoneId.systemDefault())
                .toInstant().toEpochMilli();
        long from = HealthRead.ingestWindowFrom(cursor, now, todayStart);
        HealthConnectClient client = HealthConnectClient.Companion.getOrCreate(ctx, PROVIDER);
        List<HealthRead.IngestSample> samples;
        try {
            samples = readSamples(ctx, client, from, now);
        } catch (SecurityException e) {
            // The background-read permission was taken back (or never granted): the
            // foreground sync still works, and retrying here would never change that.
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
        if (samples.isEmpty()) {
            prefs.edit().putLong(KEY_CURSOR, now).apply();
            return Result.success();
        }
        // Local first: the same samples land in the bridge file the foreground pass
        // imports into the phone health file, so the Health tab shows today's numbers
        // even while the server post below cannot get through yet.
        try { writeLocalSamplesFile(ctx, samples); } catch (Exception ignored) { /* best-effort */ }
        JSONObject headers = parseHeaders(prefs.getString(KEY_HEADERS, ""));
        String url = base.replaceAll("/+$", "") + "/health-hub/api/ingest";
        for (int i = 0; i < samples.size(); i += BATCH) {
            List<HealthRead.IngestSample> batch = samples.subList(i, Math.min(samples.size(), i + BATCH));
            int code;
            try {
                code = post(ctx, url, batch, headers);
            } catch (Exception e) {
                return Result.retry();
            }
            if (code == 401 || code == 403) return Result.failure();
            if (code == 429 || code >= 500 || code < 200 || code >= 300) return Result.retry();
        }
        prefs.edit().putLong(KEY_CURSOR, now).apply();
        return Result.success();
    }

    private static boolean available(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false;
        try {
            return HealthConnectClient.Companion.getSdkStatus(ctx, PROVIDER)
                    == HealthConnectClient.SDK_AVAILABLE;
        } catch (Throwable e) {
            return false;
        }
    }

    @SuppressWarnings("unchecked")
    private static Set<String> granted(HealthConnectClient client) throws InterruptedException {
        PermissionController pc = client.getPermissionController();
        Set<String> got = (Set<String>) BuildersKt.runBlocking(EmptyCoroutineContext.INSTANCE,
                (scope, cont) -> pc.getGrantedPermissions(cont));
        return got == null ? Collections.emptySet() : got;
    }

    // The same window read and paging the plugin uses (HealthConnectPlugin.read): read-only
    // here, shaped by HealthRead so JS and worker build identical samples.
    @SuppressWarnings("unchecked")
    private static <T extends Record> List<T> readAll(HealthConnectClient client, Class<T> type,
            TimeRangeFilter range) throws InterruptedException {
        List<T> out = new ArrayList<>();
        String token = null;
        for (int page = 0; page < MAX_PAGES; page++) {
            ReadRecordsRequest<T> req = new ReadRecordsRequest<>(JvmClassMappingKt.getKotlinClass(type),
                    range, Collections.emptySet(), true, PAGE, token);
            ReadRecordsResponse<T> res = (ReadRecordsResponse<T>) BuildersKt.runBlocking(
                    EmptyCoroutineContext.INSTANCE, (scope, cont) -> client.readRecords(req, cont));
            out.addAll(res.getRecords());
            token = res.getPageToken();
            if (token == null || token.isEmpty()) break;
        }
        return out;
    }

    private static Set<String> grantedOrEmpty(HealthConnectClient client) {
        try { return granted(client); }
        catch (Throwable e) {
            android.util.Log.w("openGym", "Health Connect granted() failed: " + e);
            return Collections.emptySet();
        }
    }

    private static List<HealthRead.IngestSample> readSamples(Context ctx, HealthConnectClient client,
            long from, long to) throws InterruptedException {
        // A failing permission probe must not block the read itself: Health Connect
        // enforces the grants per record type and answers SecurityException instead.
        Set<String> got = grantedOrEmpty(client);
        TimeRangeFilter range = TimeRangeFilter.between(Instant.ofEpochMilli(from), Instant.ofEpochMilli(to));
        List<HealthRead.Step> steps = got.contains(READ_STEPS)
                ? HealthRead.steps(readAll(client, StepsRecord.class, range)) : Collections.emptyList();
        List<HealthRead.Hr> hrs = got.contains(READ_HEART_RATE)
                ? HealthRead.heartRate(readAll(client, HeartRateRecord.class, range), from, to)
                : Collections.emptyList();
        List<HealthRead.Sleep> sleeps = Collections.emptyList();
        if (got.contains(READ_SLEEP)) {
            // From twelve hours before the window, so the first night in it is whole.
            TimeRangeFilter sleepRange = TimeRangeFilter.between(
                    Instant.ofEpochMilli(from - 12 * 3600_000L), Instant.ofEpochMilli(to));
            sleeps = HealthRead.sleep(readAll(client, SleepSessionRecord.class, sleepRange));
        }
        List<HealthRead.Spo2> spo2s = got.contains(READ_OXYGEN)
                ? HealthRead.oxygenSaturation(readAll(client, OxygenSaturationRecord.class, range), from, to)
                : Collections.emptyList();
        List<HealthRead.SkinTemp> skinTemps = got.contains(READ_SKIN_TEMP)
                ? HealthRead.skinTemps(readAll(client, SkinTemperatureRecord.class, range))
                : Collections.emptyList();
        List<HealthRead.Weight> weights = Collections.emptyList();
        if (got.contains(READ_WEIGHT)) {
            weights = new ArrayList<>();
            for (HealthRead.Weight w : HealthRead.weights(readAll(client, WeightRecord.class, range))) {
                if (w.t >= from && w.t <= to) weights.add(w);
            }
        }
        return HealthRead.ingestSamples(steps, hrs, sleeps, spo2s, skinTemps, weights);
    }

    private static JSONObject parseHeaders(String text) {
        try { return text != null && !text.isEmpty() ? new JSONObject(text) : new JSONObject(); }
        catch (Exception e) { return new JSONObject(); }
    }

    private static JSONObject sampleObject(HealthRead.IngestSample s) throws Exception {
        JSONObject o = new JSONObject();
        o.put("metric", s.metric);
        o.put("start_at", Instant.ofEpochMilli(s.start).toString());
        o.put("end_at", Instant.ofEpochMilli(s.end).toString());
        o.put("value", s.value);
        o.put("unit", s.unit);
        o.put("source", "health_connect");
        o.put("value_kind", s.kind);
        o.put("idempotency_key", s.key);
        if (s.value2 >= 0) o.put("value2", s.value2);
        if (s.origin != null && !s.origin.isEmpty()) o.put("origin", s.origin);
        return o;
    }

    // The bridge file (opengym-health-ingest-local.json in the app files dir): samples
    // merged by idempotency key, capped at the last 20,000, written temp-then-rename.
    // HealthConnectPlugin.readWorkerSamples reads and clears it on the next foreground pass.
    static final String LOCAL_FILE = "opengym-health-ingest-local.json";
    private static final int LOCAL_MAX = 20000;

    private static void writeLocalSamplesFile(Context ctx, List<HealthRead.IngestSample> samples) throws Exception {
        java.util.LinkedHashMap<String, JSONObject> byKey = new java.util.LinkedHashMap<>();
        java.io.File file = new java.io.File(ctx.getFilesDir(), LOCAL_FILE);
        if (file.exists()) {
            try (java.io.InputStream in = new java.io.FileInputStream(file)) {
                JSONArray prev = new JSONArray(new String(in.readAllBytes(), StandardCharsets.UTF_8));
                for (int i = 0; i < prev.length(); i++) {
                    JSONObject o = prev.optJSONObject(i);
                    if (o != null) byKey.put(o.optString("idempotency_key", ""), o);
                }
            } catch (Exception ignored) { /* a corrupt bridge restarts empty */ }
        }
        for (HealthRead.IngestSample s : samples) byKey.put(s.key, sampleObject(s));
        java.util.List<JSONObject> all = new ArrayList<>(byKey.values());
        if (all.size() > LOCAL_MAX) all = all.subList(all.size() - LOCAL_MAX, all.size());
        JSONArray arr = new JSONArray();
        for (JSONObject o : all) arr.put(o);
        java.io.File tmp = new java.io.File(ctx.getFilesDir(), LOCAL_FILE + ".tmp");
        try (java.io.OutputStream out = new java.io.FileOutputStream(tmp)) {
            out.write(arr.toString().getBytes(StandardCharsets.UTF_8));
        }
        if (!tmp.renameTo(file)) throw new java.io.IOException("bridge rename failed");
    }

    private static int post(Context ctx, String url, List<HealthRead.IngestSample> batch,
            JSONObject headers) throws Exception {
        JSONObject body = new JSONObject();
        JSONArray arr = new JSONArray();
        for (HealthRead.IngestSample s : batch) arr.put(sampleObject(s));
        body.put("samples", arr);
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setRequestMethod("POST");
            c.setConnectTimeout(30_000);
            c.setReadTimeout(60_000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            Iterator<String> keys = headers.keys();
            boolean authed = false;
            while (keys.hasNext()) {
                String k = keys.next();
                c.setRequestProperty(k, headers.optString(k, ""));
                if (k.equalsIgnoreCase("Authorization") || k.equalsIgnoreCase("Cookie")) authed = true;
            }
            if (!authed) {
                // Sideload server.url mode: the session cookie lives in the WebView store.
                try {
                    String cookie = CookieManager.getInstance().getCookie(url);
                    if (cookie != null && !cookie.isEmpty()) c.setRequestProperty("Cookie", cookie);
                } catch (Exception ignored) { /* the foreground sync covers this mode */ }
            }
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) in.readAllBytes();
            return code;
        } finally {
            c.disconnect();
        }
    }

    /** Stored by the plugin when JS hands the native side its server and headers. */
    static void configure(Context ctx, String base, JSONObject headers, boolean enabled) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(KEY_BASE, base == null ? "" : base)
                .putString(KEY_HEADERS, headers == null ? "" : headers.toString())
                .putBoolean(KEY_ENABLED, enabled)
                .apply();
        if (enabled) HealthConnectSyncScheduler.schedule(ctx);
    }
}
