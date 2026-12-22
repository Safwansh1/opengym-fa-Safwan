package ch.duartesantos.opengym;

import androidx.health.connect.client.records.ExerciseSessionRecord;
import androidx.health.connect.client.records.HeartRateRecord;
import androidx.health.connect.client.records.OxygenSaturationRecord;
import androidx.health.connect.client.records.SkinTemperatureRecord;
import androidx.health.connect.client.records.SleepSessionRecord;
import androidx.health.connect.client.records.StepsRecord;
import androidx.health.connect.client.records.WeightRecord;
import androidx.health.connect.client.records.metadata.Metadata;
import java.util.ArrayList;
import java.util.List;

/**
 * What HealthConnectPlugin hands to JS when it reads (v1.4.3): plain values, no Android classes,
 * so it is tested on the JVM (HealthReadTest). Heart rate as [ms, bpm] pairs inside the window
 * asked for; weigh-ins as { t, kg, id, origin, clientId }. Which of them openGym takes, and how,
 * is decided in JS (lib/health-read.js), which also skips openGym's own records.
 */
final class HealthRead {
    private HealthRead() {}

    // Beyond this no reading is plausible; lib/heart-rate.js applies the same bounds again.
    static final long BPM_MIN = 25;
    static final long BPM_MAX = 250;
    // A workout of a few hours at one sample a second is well under this.
    static final int MAX_SAMPLES = 50000;

    /** The samples of these records that lie in [from, to], oldest first. */
    static List<long[]> samples(List<HeartRateRecord> records, long from, long to) {
        List<long[]> out = new ArrayList<>();
        for (HeartRateRecord r : records) {
            for (HeartRateRecord.Sample s : r.getSamples()) {
                long t = s.getTime().toEpochMilli();
                long bpm = s.getBeatsPerMinute();
                if (t < from || t > to || bpm < BPM_MIN || bpm > BPM_MAX) continue;
                out.add(new long[] { t, bpm });
                if (out.size() >= MAX_SAMPLES) break;
            }
            if (out.size() >= MAX_SAMPLES) break;
        }
        out.sort((a, b) -> Long.compare(a[0], b[0]));
        return out;
    }

    // The ingest read (readIngest): the same records with their Health Connect id and origin,
    // so JS can build one stable idempotency key per record and the server can dedupe a retry.

    /** One step interval as JS gets it. */
    static final class Step {
        final long start, end, count;
        final String id, origin, clientId;

        Step(long start, long end, long count, String id, String origin, String clientId) {
            this.start = start; this.end = end; this.count = count;
            this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    static List<Step> steps(List<StepsRecord> records) {
        List<Step> out = new ArrayList<>();
        for (StepsRecord r : records) {
            long count = r.getCount();
            long start = r.getStartTime().toEpochMilli(), end = r.getEndTime().toEpochMilli();
            if (count <= 0 || end <= start) continue;
            Metadata m = r.getMetadata();
            out.add(new Step(start, end, count, m.getId(),
                    m.getDataOrigin().getPackageName(), m.getClientRecordId()));
        }
        out.sort((a, b) -> Long.compare(a.start, b.start));
        return out;
    }

    /** One heart-rate sample as JS gets it, with the record it came from. */
    static final class Hr {
        final long t, bpm;
        final String id, origin, clientId;

        Hr(long t, long bpm, String id, String origin, String clientId) {
            this.t = t; this.bpm = bpm; this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    static List<Hr> heartRate(List<HeartRateRecord> records, long from, long to) {
        List<Hr> out = new ArrayList<>();
        for (HeartRateRecord r : records) {
            Metadata m = r.getMetadata();
            for (HeartRateRecord.Sample s : r.getSamples()) {
                long t = s.getTime().toEpochMilli();
                long bpm = s.getBeatsPerMinute();
                if (t < from || t > to || bpm < BPM_MIN || bpm > BPM_MAX) continue;
                out.add(new Hr(t, bpm, m.getId(), m.getDataOrigin().getPackageName(), m.getClientRecordId()));
                if (out.size() >= MAX_SAMPLES) break;
            }
            if (out.size() >= MAX_SAMPLES) break;
        }
        out.sort((a, b) -> Long.compare(a.t, b.t));
        return out;
    }

    /** One sleep session as JS gets it: the span, its awake stretches ([start, end] each) and
     * every stage ([start, end, code] each; code 0 awake, 1 light, 2 REM, 3 deep — the server's
     * sleep_segment codes). A session whose stages are all unknown (some writers record none)
     * is one light stage over its span, exactly the old single-block reading. */
    static final class Sleep {
        final long start, end;
        final String id, origin, clientId;
        final List<long[]> awake;
        final List<long[]> stages;

        Sleep(long start, long end, String id, String origin, String clientId, List<long[]> awake) {
            this(start, end, id, origin, clientId, awake, new ArrayList<>());
        }

        Sleep(long start, long end, String id, String origin, String clientId, List<long[]> awake,
                List<long[]> stages) {
            this.start = start; this.end = end; this.id = id;
            this.origin = origin; this.clientId = clientId; this.awake = awake; this.stages = stages;
        }
    }

    /** Health Connect stage type → the server's sleep_segment code, or -1 to leave it out. */
    static int sleepStageCode(int type) {
        if (type == SleepSessionRecord.STAGE_TYPE_DEEP) return 3;
        if (type == SleepSessionRecord.STAGE_TYPE_REM) return 2;
        if (type == SleepSessionRecord.STAGE_TYPE_LIGHT || type == SleepSessionRecord.STAGE_TYPE_SLEEPING) return 1;
        if (type == SleepSessionRecord.STAGE_TYPE_AWAKE || type == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED
                || type == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED) return 0;
        return -1;
    }

    static List<Sleep> sleep(List<SleepSessionRecord> records) {
        List<Sleep> out = new ArrayList<>();
        for (SleepSessionRecord r : records) {
            long start = r.getStartTime().toEpochMilli(), end = r.getEndTime().toEpochMilli();
            if (end <= start) continue;
            List<long[]> awake = new ArrayList<>();
            List<long[]> stages = new ArrayList<>();
            for (SleepSessionRecord.Stage st : r.getStages()) {
                long s0 = st.getStartTime().toEpochMilli(), e0 = st.getEndTime().toEpochMilli();
                int code = sleepStageCode(st.getStage());
                if (code < 0 || e0 <= s0) continue;
                stages.add(new long[] { s0, e0, code });
                if (code == 0) awake.add(new long[] { s0, e0 });
            }
            if (stages.isEmpty()) stages.add(new long[] { start, end, 1 });
            stages.sort((a, b) -> Long.compare(a[0], b[0]));
            Metadata m = r.getMetadata();
            out.add(new Sleep(start, end, m.getId(), m.getDataOrigin().getPackageName(),
                    m.getClientRecordId(), awake, stages));
        }
        out.sort((a, b) -> Long.compare(a.start, b.start));
        return out;
    }

    // The background worker's samples (HealthConnectSyncWorker): the same plain shape and the
    // same idempotency keys the JS builder (lib/health-ingest.js) produces, so a record read
    // by the worker and again by the app is one server sample, never two.

    /** One ingest sample as the server receives it. */
    static final class IngestSample {
        final String metric, unit, kind, key, origin;
        final long start, end;
        final double value;
        /** Segment minutes for sleep_segment samples (the stage code rides in value); -1 none. */
        final long value2;

        IngestSample(String metric, long start, long end, double value, String unit, String kind, String key) {
            this(metric, start, end, value, unit, kind, key, null, -1);
        }

        IngestSample(String metric, long start, long end, double value, String unit, String kind, String key, String origin) {
            this(metric, start, end, value, unit, kind, key, origin, -1);
        }

        IngestSample(String metric, long start, long end, double value, long value2, String unit, String kind, String key) {
            this(metric, start, end, value, unit, kind, key, null, value2);
        }

        private IngestSample(String metric, long start, long end, double value, String unit, String kind, String key, String origin, long value2) {
            this.metric = metric; this.start = start; this.end = end; this.value = value;
            this.unit = unit; this.kind = kind; this.key = key; this.origin = origin; this.value2 = value2;
        }
    }

    /** Data-origin priority for steps, mirroring lib/health-local.js originRank:
     * Huawei Health direct first, then the Health Sync bridge (this watch's steps
     * land through it), other apps, and the phone sensor last. */
    static int originRank(String origin) {
        String s = origin == null ? "" : origin.toLowerCase(java.util.Locale.ROOT);
        if (s.contains("huawei")) return 0;
        if (s.contains("healthsync") || s.contains("appyhapps")) return 1;
        if (s.contains("healthconnect.phone")) return 3;
        return 2;
    }

    private static String ingestKey(String kind, String id, String origin, String tail) {
        return id != null ? "hc-" + kind + ":" + id : "hc-" + kind + ":" + (origin == null ? "unknown" : origin) + ":" + tail;
    }

    /** Asleep minutes of one session: its span minus the merged awake stretches. */
    static long asleepMinutes(Sleep s) {
        List<long[]> awake = new ArrayList<>(s.awake);
        awake.sort((a, b) -> Long.compare(a[0], b[0]));
        long total = 0, curS = s.start, curE = s.end;
        for (long[] span : awake) {
            long a = Math.max(span[0], s.start), b = Math.min(span[1], s.end);
            if (b <= a || b <= curS) continue;
            a = Math.max(a, curS);
            if (a > curS) total += a - curS;
            curS = Math.max(curS, b);
        }
        if (curE > curS) total += curE - curS;
        return Math.round(total / 60000.0);
    }

    /** All shaped records as ingest samples (the worker's input; JS builds the same). */
    static List<IngestSample> ingestSamples(List<Step> steps, List<Hr> hrs, List<Sleep> sleeps,
            List<Spo2> spo2s, List<SkinTemp> skinTemps, List<Weight> weights) {
        List<IngestSample> out = new ArrayList<>();
        // Steps: several apps write them to Health Connect at once (Huawei Health
        // direct, the Health Sync bridge, the phone sensor) — per day only the
        // primary origin's stream counts, never the sum across origins (the JS
        // builder and health-local aggregation apply the same rule).
        {
            java.util.Map<String, java.util.Map<String, Long>> totals = new java.util.LinkedHashMap<>();
            for (Step s : steps) {
                if (s.end <= s.start || s.count <= 0 || s.count > 200_000) continue;
                String day = java.time.LocalDate.ofInstant(java.time.Instant.ofEpochMilli(s.start),
                        java.time.ZoneId.systemDefault()).toString();
                totals.computeIfAbsent(day, d -> new java.util.LinkedHashMap<>())
                        .merge(s.origin == null ? "" : s.origin, s.count, Long::sum);
            }
            java.util.Map<String, String> primaryByDay = new java.util.HashMap<>();
            for (java.util.Map.Entry<String, java.util.Map<String, Long>> day : totals.entrySet()) {
                String best = null;
                long bestSum = -1;
                for (java.util.Map.Entry<String, Long> e : day.getValue().entrySet()) {
                    if (best == null || originRank(e.getKey()) < originRank(best)
                            || (originRank(e.getKey()) == originRank(best) && e.getValue() > bestSum)
                            || (originRank(e.getKey()) == originRank(best) && e.getValue() == bestSum
                                && e.getKey().compareTo(best) < 0)) {
                        best = e.getKey();
                        bestSum = e.getValue();
                    }
                }
                primaryByDay.put(day.getKey(), best);
            }
            for (Step s : steps) {
                if (s.end <= s.start || s.count <= 0 || s.count > 200_000) continue;
                String day = java.time.LocalDate.ofInstant(java.time.Instant.ofEpochMilli(s.start),
                        java.time.ZoneId.systemDefault()).toString();
                if (!java.util.Objects.equals(s.origin == null ? "" : s.origin, primaryByDay.get(day))) continue;
                out.add(new IngestSample("steps", s.start, s.end, s.count, "count", "delta",
                        ingestKey("steps", s.id, s.origin, s.start + "-" + s.end + "-" + s.count), s.origin));
            }
        }
        for (Hr s : hrs) {
            if (s.t <= 0 || s.bpm < 20 || s.bpm > 250) continue;
            String key = s.id != null ? "hc-heart-rate:" + s.id + ":" + s.t
                    : ingestKey("heart-rate", null, s.origin, s.t + "-" + s.bpm);
            out.add(new IngestSample("heart_rate", s.t, s.t, s.bpm, "bpm", "delta", key));
        }
        for (Sleep s : sleeps) {
            long minutes = asleepMinutes(s);
            if (minutes <= 0 || minutes > 16 * 60) continue;
            String base = s.id != null ? "hc-sleep:" + s.id : "hc-sleep:" + (s.origin == null ? "unknown" : s.origin) + ":" + s.start + "-" + s.end;
            out.add(new IngestSample("sleep", s.start, s.end, minutes, "min", "total",
                    ingestKey("sleep", s.id, s.origin, s.start + "-" + s.end)));
            // The stages themselves, mirroring lib/health-ingest.js: one sleep_segment per
            // stage (code in value, minutes in value2) plus the session's stage totals the
            // server's day rebuild sums (sleep_deep/_light/_rem/_awake).
            long[] totals = new long[4];
            for (long[] st : s.stages) {
                long mins = Math.round((st[1] - st[0]) / 60000.0);
                int code = (int) st[2];
                if (mins <= 0 || code < 0 || code > 3) continue;
                totals[code] += mins;
                out.add(new IngestSample("sleep_segment", st[0], st[1], code, mins, "stage", "delta",
                        base.replace("hc-sleep:", "hc-sleep-segment:") + ":" + st[0] + "-" + st[1] + "-" + code));
            }
            String[] names = { "sleep_awake", "sleep_light", "sleep_rem", "sleep_deep" };
            for (int code = 0; code < 4; code++) {
                if (totals[code] <= 0) continue;
                out.add(new IngestSample(names[code], s.start, s.end, totals[code], "min", "total",
                        base.replace("hc-sleep:", "hc-" + names[code] + ":") ));
            }
        }
        for (Spo2 s : spo2s) {
            if (s.t <= 0 || !(s.pct >= 50) || s.pct > 100) continue;
            String key = s.id != null ? "hc-spo2:" + s.id + ":" + s.t
                    : ingestKey("spo2", null, s.origin, s.t + "-" + s.pct);
            out.add(new IngestSample("spo2", s.t, s.t, s.pct, "%", "delta", key));
        }
        for (SkinTemp s : skinTemps) {
            if (s.end <= s.start) continue;
            double rounded = Math.round(s.avgC * 100.0) / 100.0;
            if (!(rounded >= 25) || rounded > 45) continue;
            out.add(new IngestSample("skin_temp", s.start, s.end, rounded, "C", "delta",
                    ingestKey("skin-temp", s.id, s.origin, s.start + "-" + s.end)));
        }
        for (Weight w : weights) {
            if (w.t <= 0 || !(w.kg >= 20) || w.kg > 400) continue;
            out.add(new IngestSample("weight", w.t, w.t, w.kg, "kg", "delta",
                    ingestKey("weight", w.id, w.origin, w.t + "-" + w.kg)));
        }
        return out;
    }

    /** The ingest read window's start: cursor minus margin (first run 24 h, at most
     * 7 days back), but never after today's local midnight — a cursor that jumped
     * ahead must not lose the rest of today (the JS pass does the same). */
    static long ingestWindowFrom(long cursor, long now, long todayStart) {
        long from = cursor > 0
                ? Math.max(cursor - 5 * 60_000L, now - 7 * 24 * 3600_000L)
                : now - 24 * 3600_000L;
        return Math.min(from, todayStart);
    }

    /** One weigh-in as JS gets it. */
    static final class Weight {
        final long t;
        final double kg;
        final String id, origin, clientId;

        Weight(long t, double kg, String id, String origin, String clientId) {
            this.t = t; this.kg = kg; this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    static List<Weight> weights(List<WeightRecord> records) {
        List<Weight> out = new ArrayList<>();
        for (WeightRecord r : records) {
            Metadata m = r.getMetadata();
            double kg = r.getWeight().getKilograms();
            if (!(kg > 0)) continue;
            out.add(new Weight(r.getTime().toEpochMilli(), kg, m.getId(),
                    m.getDataOrigin().getPackageName(), m.getClientRecordId()));
        }
        return out;
    }

    /** One SpO2 sample as JS gets it. */
    static final class Spo2 {
        final long t;
        final double pct;
        final String id, origin, clientId;

        Spo2(long t, double pct, String id, String origin, String clientId) {
            this.t = t; this.pct = pct; this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    static List<Spo2> oxygenSaturation(List<OxygenSaturationRecord> records, long from, long to) {
        List<Spo2> out = new ArrayList<>();
        for (OxygenSaturationRecord r : records) {
            long t = r.getTime().toEpochMilli();
            double pct = r.getPercentage().getValue();
            if (t < from || t > to || !(pct > 0) || pct > 100 || Double.isInfinite(pct)) continue;
            Metadata m = r.getMetadata();
            out.add(new Spo2(t, pct, m.getId(), m.getDataOrigin().getPackageName(), m.getClientRecordId()));
        }
        out.sort((a, b) -> Long.compare(a.t, b.t));
        return out;
    }

    /** One skin-temperature interval as JS gets it: the absolute mean (baseline + mean delta). */
    static final class SkinTemp {
        final long start, end;
        final double avgC;
        final String id, origin, clientId;

        SkinTemp(long start, long end, double avgC, String id, String origin, String clientId) {
            this.start = start; this.end = end; this.avgC = avgC;
            this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    static List<SkinTemp> skinTemps(List<SkinTemperatureRecord> records) {
        List<SkinTemp> out = new ArrayList<>();
        for (SkinTemperatureRecord r : records) {
            long start = r.getStartTime().toEpochMilli(), end = r.getEndTime().toEpochMilli();
            if (end <= start) continue;
            double baseline = r.getBaseline().getCelsius();
            double sum = 0;
            int n = 0;
            for (SkinTemperatureRecord.Delta d : r.getDeltas()) {
                double delta = d.getDelta().getCelsius();
                if (Double.isFinite(delta)) { sum += delta; n++; }
            }
            double avgC = baseline + (n > 0 ? sum / n : 0);
            if (!Double.isFinite(avgC)) continue;
            Metadata m = r.getMetadata();
            out.add(new SkinTemp(start, end, avgC, m.getId(),
                    m.getDataOrigin().getPackageName(), m.getClientRecordId()));
        }
        out.sort((a, b) -> Long.compare(a.start, b.start));
        return out;
    }

    /** One body-composition reading as JS gets it: kind fat (%), lean or bone (kg), bmr (kcal a day). */
    static final class Body {
        final String kind, id, origin, clientId;
        final long t;
        final double v;

        Body(String kind, long t, double v, String id, String origin, String clientId) {
            this.kind = kind; this.t = t; this.v = v; this.id = id; this.origin = origin; this.clientId = clientId;
        }
    }

    /** A reading worth handing over: a time and a positive, finite value. */
    static Body body(String kind, long t, double v, Metadata m) {
        if (t <= 0 || !(v > 0) || Double.isInfinite(v)) return null;
        return new Body(kind, t, v, m.getId(), m.getDataOrigin().getPackageName(), m.getClientRecordId());
    }

    /** The JS names of the read permissions, as the manifest declares them. */
    static String readPermission(String name) {
        switch (name) {
            case "heartRate": return "android.permission.health.READ_HEART_RATE";
            case "weight": return "android.permission.health.READ_WEIGHT";
            // Body composition (v1.4.5): what a smart scale saves besides the weight.
            case "bodyFat": return "android.permission.health.READ_BODY_FAT";
            case "leanMass": return "android.permission.health.READ_LEAN_BODY_MASS";
            case "boneMass": return "android.permission.health.READ_BONE_MASS";
            case "bodyWater": return "android.permission.health.READ_BODY_WATER_MASS";
            case "bmr": return "android.permission.health.READ_BASAL_METABOLIC_RATE";
            // Vitals (v1.4.5): the Daily form card and the check-in's sleep.
            case "sleep": return "android.permission.health.READ_SLEEP";
            case "restingHeartRate": return "android.permission.health.READ_RESTING_HEART_RATE";
            case "hrv": return "android.permission.health.READ_HEART_RATE_VARIABILITY";
            case "steps": return "android.permission.health.READ_STEPS";
            // Ingest extras (Step 4): asked with the vitals switch, read by readIngest only.
            case "oxygenSaturation": return "android.permission.health.READ_OXYGEN_SATURATION";
            case "skinTemperature": return "android.permission.health.READ_SKIN_TEMPERATURE";
            // Sport (v1.4.5, gm-hooks): other apps' exercise sessions, as activities.
            case "exercise": return "android.permission.health.READ_EXERCISE";
            // Not a data type: data older than 30 days before the first grant (#801).
            case "history": return "android.permission.health.READ_HEALTH_DATA_HISTORY";
            default: return null;
        }
    }

    // Health Connect's exercise types to the sports lib/activities.js knows (SPORTS), plus
    // 'strength', 'gym' (machines, HIIT, classes) and 'walk', which JS keeps out of the activities.
    private static final java.util.Map<Integer, String> SPORT = new java.util.HashMap<>();
    private static void sport(String name, int... types) { for (int t : types) SPORT.put(t, name); }
    static {
        sport("run", ExerciseSessionRecord.EXERCISE_TYPE_RUNNING);
        sport("ride", ExerciseSessionRecord.EXERCISE_TYPE_BIKING);
        sport("swim", ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER);
        sport("hike", ExerciseSessionRecord.EXERCISE_TYPE_HIKING, ExerciseSessionRecord.EXERCISE_TYPE_SNOWSHOEING);
        sport("row", ExerciseSessionRecord.EXERCISE_TYPE_ROWING, ExerciseSessionRecord.EXERCISE_TYPE_PADDLING);
        sport("ski", ExerciseSessionRecord.EXERCISE_TYPE_SKIING, ExerciseSessionRecord.EXERCISE_TYPE_SNOWBOARDING,
                ExerciseSessionRecord.EXERCISE_TYPE_ICE_SKATING, ExerciseSessionRecord.EXERCISE_TYPE_SKATING);
        sport("football", ExerciseSessionRecord.EXERCISE_TYPE_SOCCER);
        sport("racket", ExerciseSessionRecord.EXERCISE_TYPE_TENNIS, ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON,
                ExerciseSessionRecord.EXERCISE_TYPE_SQUASH, ExerciseSessionRecord.EXERCISE_TYPE_TABLE_TENNIS,
                ExerciseSessionRecord.EXERCISE_TYPE_RACQUETBALL);
        sport("ball", ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL, ExerciseSessionRecord.EXERCISE_TYPE_VOLLEYBALL,
                ExerciseSessionRecord.EXERCISE_TYPE_HANDBALL, ExerciseSessionRecord.EXERCISE_TYPE_RUGBY,
                ExerciseSessionRecord.EXERCISE_TYPE_ICE_HOCKEY, ExerciseSessionRecord.EXERCISE_TYPE_ROLLER_HOCKEY,
                ExerciseSessionRecord.EXERCISE_TYPE_BASEBALL, ExerciseSessionRecord.EXERCISE_TYPE_SOFTBALL,
                ExerciseSessionRecord.EXERCISE_TYPE_CRICKET, ExerciseSessionRecord.EXERCISE_TYPE_FOOTBALL_AMERICAN,
                ExerciseSessionRecord.EXERCISE_TYPE_FOOTBALL_AUSTRALIAN, ExerciseSessionRecord.EXERCISE_TYPE_WATER_POLO,
                ExerciseSessionRecord.EXERCISE_TYPE_FRISBEE_DISC);
        sport("climb", ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING);
        sport("fight", ExerciseSessionRecord.EXERCISE_TYPE_BOXING, ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS,
                ExerciseSessionRecord.EXERCISE_TYPE_FENCING);
        sport("yoga", ExerciseSessionRecord.EXERCISE_TYPE_YOGA, ExerciseSessionRecord.EXERCISE_TYPE_PILATES);
        sport("dance", ExerciseSessionRecord.EXERCISE_TYPE_DANCING);
        sport("walk", ExerciseSessionRecord.EXERCISE_TYPE_WALKING, ExerciseSessionRecord.EXERCISE_TYPE_WHEELCHAIR);
        sport("strength", ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING,
                ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS);
        sport("gym", ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL, ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY,
                ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL, ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE,
                ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE, ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING,
                ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_BOOT_CAMP,
                ExerciseSessionRecord.EXERCISE_TYPE_EXERCISE_CLASS, ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING,
                ExerciseSessionRecord.EXERCISE_TYPE_GUIDED_BREATHING);
    }

    /** The sport name JS reads (lib/activities.js), 'other' for anything not listed. */
    static String sportName(int type) {
        String s = SPORT.get(type);
        return s == null ? "other" : s;
    }

    static String writePermission(String name) {
        switch (name) {
            case "exercise": return "android.permission.health.WRITE_EXERCISE";
            case "weight": return "android.permission.health.WRITE_WEIGHT";
            case "calories": return "android.permission.health.WRITE_ACTIVE_CALORIES_BURNED";
            default: return null;
        }
    }
}
