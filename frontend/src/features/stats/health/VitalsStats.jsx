/* VitalsStats – Übersicht wichtiger Vitalwerte
 * Zeigt Herzfrequenz, Temperatur, Schlaf- und Wasser-Statistiken in kompakter Form.
 */

import { useStore } from '../../store/useStore.js'
import { glyphOf, DEFAULT_GLYPH } from '../../lib/glyphs.js'
import { fmtAgo } from '../../lib/format.js'

const S = useStore(s => s.S)

// Ableitete Werte
const avgHeartRate = S?.heartRate?.average ?? 65
const avgTemp = S?.temperature?.average ?? 36.8
const totalWater = S?.water?.totalVolumeL ?? 0
const sleepHours = S?.sleep?.hours ?? 0

// --- Render ---

<div className="vitals-overview">
  <div className="vital-item">
    <glyph name={glyphOf('heart')} size="sm" /> {avgHeartRate} bpm
  </div>
  <div className="vital-item">
    <glyph name={glyphOf('water')} size="sm" /> {totalWater.toFixed(1)} l
  </div>
  <div className="vital-item">
    <glyph name={glyphOf('sleep')} size="sm" /> {sleepHours.toFixed(1)} h
  </div>
</div>
</VitalsStats>