package ch.duartesantos.opengym.widgets;

import java.util.Locale;

/**
 * The words the three phone widgets show, formatted from the plain numbers of
 * GET /health-hub/api/widgets/summary (the same numbers widget-page.js draws in
 * the browser). Pure string work with no Android calls, so a unit test can pin
 * every format down (module widgets/PhoneWidgetText.java, test beside it).
 */
public final class PhoneWidgetText {
    private PhoneWidgetText() {}

    /** The heatmap range: week (7 days) or month (30 days); anything else is the week. */
    public static String rangeOf(String raw) {
        return "month".equals(raw) ? "month" : "week";
    }

    /** Heatmap cell colours by training level 0..3, dark to limettengruen. */
    public static final int[] LEVEL_COLORS = {0xFF23262D, 0xFF3F6212, 0xFF65A30D, 0xFFA3E635};

    /** Where a deficit sits on the semicircle: -1200 kcal (over eating) at 0,
     * +1200 (a deep deficit) at 1, clamped. The same scale the in-app Stay Fit
     * gauge uses (deficitGauge in nutrition/calc.js), so widget and app agree. */
    public static double gaugePct(double deficitKcal) {
        double clamped = Math.max(-1200, Math.min(1200, deficitKcal));
        return (clamped + 1200) / 2400;
    }

    /** The five arc segments of the gauge, red to green left to right. */
    public static final int[] GAUGE_SEGMENT_COLORS = {0xFFEF4444, 0xFFF97316, 0xFFFACC15, 0xFFA3E635, 0xFF10B981};

    public static int gaugeSegmentColor(double pct) {
        double p = Math.max(0, Math.min(1, pct));
        int index = Math.min(GAUGE_SEGMENT_COLORS.length - 1, (int) (p * GAUGE_SEGMENT_COLORS.length));
        return GAUGE_SEGMENT_COLORS[index];
    }

    public static int levelColor(int level) {
        int l = Math.max(0, Math.min(3, level));
        return LEVEL_COLORS[l];
    }

    /** A kcal count as the widget shows it (German grouping, no decimals). */
    public static String kcal(int value) {
        return String.format(Locale.GERMANY, "%,d", value);
    }

    /** The streak line: the flame is drawn by the layout's icon, the words follow. */
    public static String streakLine(int streakWeeks) {
        return streakWeeks + (streakWeeks == 1 ? " Woche Serie" : " Wochen Serie");
    }

    public static String trainingsLine(int trainings) {
        return trainings + (trainings == 1 ? " Training" : " Trainings");
    }

    /** Deficit big: "600 kcal" (the label sits beside it in the layout). */
    public static String deficitText(double deficitKcal) {
        return kcal(Math.round((float) deficitKcal)) + " kcal";
    }

    /** Intake, burn and target on one line. */
    public static String stayFitLine(double intakeKcal, double burnKcal, double targetKcal) {
        String line = "Aufnahme " + kcal(Math.round((float) intakeKcal)) + " · Verbrauch " + kcal(Math.round((float) burnKcal));
        if (targetKcal > 0) line += " · Ziel " + kcal(Math.round((float) targetKcal));
        return line;
    }

    /** Sleep minutes as "6h 45m". */
    public static String sleepText(double minutes) {
        if (!(minutes > 0)) return "–";
        long m = Math.round(minutes);
        return (m / 60) + "h " + String.format(Locale.ROOT, "%02d", m % 60) + "m";
    }

    public static String heartRateText(double bpm) {
        if (!(bpm > 0)) return "–";
        return Math.round((float) bpm) + " bpm";
    }

    public static String spo2Text(double pct) {
        if (!(pct > 0)) return "–";
        return Math.round((float) pct) + " %";
    }

    /** Skin temperature with the German decimal comma: "31,2 °C". */
    public static String tempText(double celsius) {
        if (!(celsius > 0)) return "–";
        return String.format(Locale.GERMANY, "%.1f", celsius).replace('.', ',') + " °C";
    }
}
