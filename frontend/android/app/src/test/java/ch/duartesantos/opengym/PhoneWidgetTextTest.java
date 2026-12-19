package ch.duartesantos.opengym;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import ch.duartesantos.opengym.widgets.PhoneWidgetText;
import org.junit.Test;

/** What the three phone widgets say for the summary's numbers (PhoneWidgetText). */
public class PhoneWidgetTextTest {

    @Test
    public void rangeClampsToWeekOrMonth() {
        assertEquals("week", PhoneWidgetText.rangeOf("week"));
        assertEquals("month", PhoneWidgetText.rangeOf("month"));
        assertEquals("week", PhoneWidgetText.rangeOf("year"));
        assertEquals("week", PhoneWidgetText.rangeOf(null));
    }

    @Test
    public void streakAndTrainingsLines() {
        assertEquals("4 Wochen Serie", PhoneWidgetText.streakLine(4));
        assertEquals("1 Woche Serie", PhoneWidgetText.streakLine(1));
        assertEquals("3 Trainings", PhoneWidgetText.trainingsLine(3));
        assertEquals("1 Training", PhoneWidgetText.trainingsLine(1));
    }

    @Test
    public void stayFitLines() {
        assertEquals("600 kcal", PhoneWidgetText.deficitText(600));
        assertEquals("Aufnahme 1.800 · Verbrauch 2.400 · Ziel 2.200",
                PhoneWidgetText.stayFitLine(1800, 2400, 2200));
        assertEquals("Aufnahme 1.800 · Verbrauch 2.400",
                PhoneWidgetText.stayFitLine(1800, 2400, 0));
    }

    @Test
    public void healthValuesInPhoneFormat() {
        assertEquals("74 bpm", PhoneWidgetText.heartRateText(74));
        assertEquals("6h 45m", PhoneWidgetText.sleepText(405));
        assertEquals("98 %", PhoneWidgetText.spo2Text(98));
        // German decimal comma, as on the widget page.
        assertEquals("31,2 °C", PhoneWidgetText.tempText(31.2));
        assertEquals("–", PhoneWidgetText.sleepText(0));
        assertEquals("–", PhoneWidgetText.tempText(Double.NaN));
    }

    @Test
    public void gaugePctMapsTheDeficitScale() {
        // The Huawei semicircle scale: -1200 (over eating) left, +1200 right.
        assertEquals(0.0, PhoneWidgetText.gaugePct(-1200), 0.001);
        assertEquals(0.5, PhoneWidgetText.gaugePct(0), 0.001);
        assertEquals(1.0, PhoneWidgetText.gaugePct(1200), 0.001);
        // Beyond the ends it clamps, like the in-app gauge.
        assertEquals(0.0, PhoneWidgetText.gaugePct(-9999), 0.001);
        assertEquals(1.0, PhoneWidgetText.gaugePct(9999), 0.001);
        // A healthy 2713-scale day: 913 deficit sits in the green right half.
        assertTrue(PhoneWidgetText.gaugePct(913) > 0.85);
    }

    @Test
    public void gaugeSegmentColorsMatchTheSystemGauge() {
        assertEquals(0xFFEF4444, PhoneWidgetText.gaugeSegmentColor(0.1));
        assertEquals(0xFFF97316, PhoneWidgetText.gaugeSegmentColor(0.3));
        assertEquals(0xFFFACC15, PhoneWidgetText.gaugeSegmentColor(0.5));
        assertEquals(0xFFA3E635, PhoneWidgetText.gaugeSegmentColor(0.7));
        assertEquals(0xFF10B981, PhoneWidgetText.gaugeSegmentColor(0.95));
        // Edges clamp into the nearest segment.
        assertEquals(0xFFEF4444, PhoneWidgetText.gaugeSegmentColor(-1));
        assertEquals(0xFF10B981, PhoneWidgetText.gaugeSegmentColor(2));
    }

    @Test
    public void levelColorsClamp() {
        assertEquals(0xFF23262D, PhoneWidgetText.levelColor(0));
        assertEquals(0xFFA3E635, PhoneWidgetText.levelColor(3));
        assertEquals(0xFFA3E635, PhoneWidgetText.levelColor(9));
        assertEquals(0xFF23262D, PhoneWidgetText.levelColor(-1));
    }
}
