package ch.duartesantos.opengym.widgets;

import android.content.Context;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Fetches the widget summary from the server (GET /health-hub/api/widgets/summary
 * with the feed token, the same endpoint the HTML widget page and KWGT use) and
 * keeps the last answer in the phone-widget preferences, so every provider
 * redraws the same numbers. Call from the worker or a background thread only,
 * never from onUpdate (the main thread).
 */
public final class PhoneWidgetFetcher {
    private PhoneWidgetFetcher() {}

    /** The summary URL for the stored server, range and token. */
    static String summaryUrl(Context context) {
        return PhoneWidgetConfig.serverUrl(context)
                + "/health-hub/api/widgets/summary?range=" + PhoneWidgetConfig.range(context)
                + "&token=" + PhoneWidgetConfig.token(context);
    }

    /** Fetch and store the summary. Returns it, or null when not configured or unreachable. */
    public static JSONObject fetchAndStore(Context context) {
        if (!PhoneWidgetConfig.configured(context)) return null;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(summaryUrl(context)).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(15_000);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            StringBuilder body = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
            }
            JSONObject json = new JSONObject(body.toString());
            PhoneWidgetConfig.saveSnapshot(context, json.toString());
            return json;
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** The last fetched summary, or null when nothing was ever fetched. */
    static JSONObject snapshot(Context context) {
        String json = PhoneWidgetConfig.snapshotJson(context);
        if (json == null) return null;
        try { return new JSONObject(json); } catch (Exception e) { return null; }
    }
}
