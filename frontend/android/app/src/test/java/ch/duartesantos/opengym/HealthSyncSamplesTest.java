package ch.duartesantos.opengym;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

// The background worker's sample shaping (HealthRead.ingestSamples): the same keys the JS
// builder (lib/health-ingest.js) produces, so a record read by the worker and again by the
// app is one server sample, never two.
public class HealthSyncSamplesTest {

    @Test
    public void keysMatchTheJsBuilder() {
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Collections.singletonList(new HealthRead.Step(1_000, 61_000, 250, "steps-1", "com.example.steps", null)),
                Collections.singletonList(new HealthRead.Hr(15_000, 88, "hr-1", "com.example.watch", null)),
                Collections.singletonList(new HealthRead.Sleep(0, 7_200_000, "sleep-1", "com.example.watch", null,
                        Collections.singletonList(new long[] { 60_000, 120_000 }))),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
        assertEquals(3, out.size());
        assertEquals("steps", out.get(0).metric);
        assertEquals("hc-steps:steps-1", out.get(0).key);
        assertEquals(250.0, out.get(0).value, 0.0);
        assertEquals("hc-heart-rate:hr-1:15000", out.get(1).key);
        assertEquals("sleep", out.get(2).metric);
        // 2 h in bed minus 1 min awake = 119 min asleep.
        assertEquals(119.0, out.get(2).value, 0.0);
        assertEquals("hc-sleep:sleep-1", out.get(2).key);
    }

    @Test
    public void sleepStagesBecomeSegmentsAndTotals() {
        long min = 60_000L;
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Collections.emptyList(), Collections.emptyList(),
                Collections.singletonList(new HealthRead.Sleep(0, 296 * min, "sleep-22", "com.huawei.health", null,
                        Collections.singletonList(new long[] { 102 * min, 104 * min }),
                        Arrays.asList(
                                new long[] { 0, 12 * min, 1 }, new long[] { 12 * min, 95 * min, 3 },
                                new long[] { 95 * min, 102 * min, 1 }, new long[] { 102 * min, 104 * min, 0 },
                                new long[] { 104 * min, 177 * min, 2 }, new long[] { 177 * min, 296 * min, 1 }))),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
        // Session total, one segment per stage, then the four stage totals (awake/light/rem/deep).
        assertEquals(11, out.size());
        assertEquals("sleep", out.get(0).metric);
        assertEquals(294.0, out.get(0).value, 0.0);
        assertEquals("sleep_segment", out.get(2).metric);
        assertEquals(3.0, out.get(2).value, 0.0);
        assertEquals(83, out.get(2).value2);
        assertEquals("hc-sleep-segment:sleep-22:" + 12 * min + "-" + 95 * min + "-3", out.get(2).key);
        assertEquals("sleep_awake", out.get(7).metric);
        assertEquals(2.0, out.get(7).value, 0.0);
        assertEquals("sleep_light", out.get(8).metric);
        assertEquals(138.0, out.get(8).value, 0.0);
        assertEquals("hc-sleep_light:sleep-22", out.get(8).key);
        assertEquals("sleep_rem", out.get(9).metric);
        assertEquals(73.0, out.get(9).value, 0.0);
        assertEquals("sleep_deep", out.get(10).metric);
        assertEquals(83.0, out.get(10).value, 0.0);
    }

    @Test
    public void fallbackKeysAndFilters() {
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Arrays.asList(
                        new HealthRead.Step(1_000, 61_000, 250, null, "com.example.steps", null),
                        new HealthRead.Step(61_000, 61_000, 10, "bad-span", "com.example.steps", null)),
                Arrays.asList(
                        new HealthRead.Hr(15_000, 9, "hr-bad", "com.example.watch", null),
                        new HealthRead.Hr(16_000, 80, null, "com.example.watch", null)),
                Collections.singletonList(new HealthRead.Sleep(0, 3_600_000, null, "com.example.watch", null,
                        Collections.singletonList(new long[] { 0, 3_600_000 }))),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
        // Bad span, implausible bpm and a fully-awake session are left out.
        assertEquals(2, out.size());
        assertEquals("hc-steps:com.example.steps:1000-61000-250", out.get(0).key);
        assertEquals("hc-heart-rate:com.example.watch:16000-80", out.get(1).key);
        assertTrue(out.stream().noneMatch(s -> s.metric.equals("sleep")));
    }

    @Test
    public void windowNeverStartsAfterTodayMidnight() {
        long now = 100_000_000_000L;
        long todayStart = now - 5 * 3600_000L;
        // Cursor ahead of today (jumped past the morning): still read from 00:00.
        assertEquals(todayStart, HealthRead.ingestWindowFrom(now + 3600_000L, now, todayStart));
        // First run (no cursor): 24 h back, but not before today's start either way.
        assertEquals(now - 24 * 3600_000L, HealthRead.ingestWindowFrom(0, now, todayStart));
        // Old cursor: the max(7-day cap) bound applies, todayStart is the later bound.
        assertEquals(now - 7 * 24 * 3600_000L, HealthRead.ingestWindowFrom(now - 30 * 24 * 3600_000L, now, todayStart));
    }

    @Test
    public void stepsCountOnceFromThePrimaryOriginOnly() {
        // Two writers on this phone (Huawei Health direct + the phone sensor) wrote
        // the same walks: only Huawei's stream may count (12,104 summed vs ~6,740 real).
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Arrays.asList(
                        new HealthRead.Step(1_000, 61_000, 2000, "hw-1", "com.huawei.health", null),
                        new HealthRead.Step(1_000, 61_000, 1900, "ph-1", "com.google.android.apps.healthdata", null),
                        new HealthRead.Step(121_000, 181_000, 2000, "hw-2", "com.huawei.health", null),
                        new HealthRead.Step(121_000, 181_000, 1500, "hs-1", "nl.appyhapps.healthsync", null)),
                Collections.emptyList(), Collections.emptyList(),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
        assertEquals(2, out.size());
        assertEquals("com.huawei.health", out.get(0).origin);
        assertEquals("hc-steps:hw-1", out.get(0).key);
    }

    @Test
    public void healthSyncBridgeBeatsThePhoneSensor() {
        // Live case: the watch's steps arrive via Health Sync (6,768), the phone's own
        // sensor counted the same day lower (5,381) — the bridge must win, the phone
        // sensor is only the last fallback.
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Arrays.asList(
                        new HealthRead.Step(1_000, 61_000, 5381, "ph-1", "com.android.healthconnect.phone.j574691b3f548301bb9d28", null),
                        new HealthRead.Step(1_000, 61_000, 6768, "hs-1", "nl.appyhapps.healthsync", null)),
                Collections.emptyList(), Collections.emptyList(),
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList());
        assertEquals(1, out.size());
        assertEquals("nl.appyhapps.healthsync", out.get(0).origin);
        assertEquals(6768.0, out.get(0).value, 0.0);
    }

    @Test
    public void spo2SkinTempAndWeight() {
        List<HealthRead.IngestSample> out = HealthRead.ingestSamples(
                Collections.emptyList(), Collections.emptyList(), Collections.emptyList(),
                Arrays.asList(
                        new HealthRead.Spo2(1_000, 98.0, "spo2-1", "com.example.watch", null),
                        new HealthRead.Spo2(2_000, 120.0, "spo2-bad", "com.example.watch", null)),
                Arrays.asList(
                        new HealthRead.SkinTemp(0, 3_600_000, 33.456, "skin-1", "com.example.watch", null),
                        new HealthRead.SkinTemp(0, 3_600_000, 60.0, "skin-bad", "com.example.watch", null)),
                Arrays.asList(
                        new HealthRead.Weight(5_000, 79.83, "w-1", "com.example.scale", null),
                        new HealthRead.Weight(6_000, 5.0, "w-bad", "com.example.scale", null)));
        assertEquals(3, out.size());
        assertEquals("spo2", out.get(0).metric);
        assertEquals("hc-spo2:spo2-1:1000", out.get(0).key);
        assertEquals(98.0, out.get(0).value, 0.0);
        assertEquals("skin_temp", out.get(1).metric);
        assertEquals(33.46, out.get(1).value, 0.001);
        assertEquals("weight", out.get(2).metric);
        assertEquals("hc-weight:w-1", out.get(2).key);
        assertEquals(79.83, out.get(2).value, 0.001);
    }
}
