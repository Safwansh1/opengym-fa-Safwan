package ch.duartesantos.opengym.widgets;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Where the phone widgets get their numbers: the server URL and the feed token,
 * entered once in Konto -> Handy-Widgets (WidgetBridgePlugin.setWidgetFeed),
 * plus the chosen heatmap range and the last fetched summary. Local to this
 * phone (SharedPreferences, never backed up or synced), like the other widget
 * snapshot (OpenGymWidgetProvider.prefs).
 */
public final class PhoneWidgetConfig {
    static final String PREFS = "opengym_phone_widgets";
    private static final String KEY_SERVER = "server_url";
    private static final String KEY_TOKEN = "token";
    private static final String KEY_RANGE = "range";
    private static final String KEY_SNAPSHOT = "summary_json";
    private static final String KEY_SNAPSHOT_AT = "summary_at";

    /** The self-hosted server this build was pointed at; the settings may replace it. */
    static final String DEFAULT_SERVER = "https://pop-os.tail94eb9d.ts.net";

    private PhoneWidgetConfig() {}

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String serverUrl(Context context) {
        String url = prefs(context).getString(KEY_SERVER, DEFAULT_SERVER);
        if (url == null || url.trim().isEmpty()) return DEFAULT_SERVER;
        return url.trim().replaceAll("/+$", "");
    }

    public static String token(Context context) {
        String t = prefs(context).getString(KEY_TOKEN, "");
        return t == null ? "" : t.trim();
    }

    public static String range(Context context) {
        return PhoneWidgetText.rangeOf(prefs(context).getString(KEY_RANGE, "week"));
    }

    public static boolean configured(Context context) {
        return !token(context).isEmpty();
    }

    /** Store the settings the app hands over; empty values keep what is there. */
    public static void save(Context context, String serverUrl, String token, String range) {
        SharedPreferences.Editor e = prefs(context).edit();
        if (serverUrl != null && !serverUrl.trim().isEmpty()) {
            e.putString(KEY_SERVER, serverUrl.trim().replaceAll("/+$", ""));
        }
        if (token != null && !token.trim().isEmpty()) e.putString(KEY_TOKEN, token.trim());
        if (range != null) e.putString(KEY_RANGE, PhoneWidgetText.rangeOf(range));
        e.apply();
    }

    static void saveSnapshot(Context context, String json) {
        prefs(context).edit()
                .putString(KEY_SNAPSHOT, json)
                .putLong(KEY_SNAPSHOT_AT, System.currentTimeMillis())
                .apply();
    }

    static String snapshotJson(Context context) {
        return prefs(context).getString(KEY_SNAPSHOT, null);
    }
}
