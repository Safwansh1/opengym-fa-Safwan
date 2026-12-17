package ch.duartesantos.opengym;

import static org.junit.Assert.assertEquals;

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
    public void levelColorsClamp() {
        assertEquals(0xFF23262D, PhoneWidgetText.levelColor(0));
        assertEquals(0xFFA3E635, PhoneWidgetText.levelColor(3));
        assertEquals(0xFFA3E635, PhoneWidgetText.levelColor(9));
        assertEquals(0xFF23262D, PhoneWidgetText.levelColor(-1));
    }
}
