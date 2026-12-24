/* TemperatureStats – Hauttemperatur-Statistik für Stats-View
 * Zeigt durchschnittliche Hauttemperatur und Normalbereich.
 */

import { useStore } from '../../store/useStore.js'
import { fmtTemperature } from '../../lib/format.js'

const S = useStore(s => s.S)

// Ableitete Werte
const avgTemp = S?.temperature?.average ?? 36.8
const normalMin = 36.1
const normalMax = 37.2

// --- Render ---

<div className="stat-card">
  <h4>Hauttemperatur</h4>
  <div className="stat-value">{avgTemp.toFixed(1)}°C</div>
  <div className="stat-range">
    Normalbereich: {normalMin}–{normalMax}°C
  </div>
</div>
</TemperatureStats>