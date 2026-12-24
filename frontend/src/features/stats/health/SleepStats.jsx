/* SleepStats – Schlaf-Statistik für Stats-View
 * Nutzt buildPeriodReport aus shared/lib/reports.js für Tages-Werte.
 */

import { useStore } from '../../store/useStore.js'
import { buildPeriodReport } from '../../shared/lib/reports.js'

const S = useStore(s => s.S)

// Tages-Daten ableiten
const dailySleep = S?.daily?.filter(d => d.sleepHours != null) ?? []

// Bericht für den letzten Tag ableiten
const lastSleepReport = dailySleep[dailySleep.length - 1]
const sleepHours = lastSleepReport?.sleepHours ?? 0
const deepMinutes = lastSleepReport?.deepMinutes ?? 0
const remMinutes = lastSleepReport?.remMinutes ?? 0
const awakeMinutes = lastSleepReport?.awakeMinutes ?? 0

// --- Render ---

<div className="stat-card">
  <h4>Schlaf</h4>
  <div className="stat-value">{sleepHours.toFixed(1)} h</div>
  <div className="stat-details">
    <div>Tiefe Phasen: {deepMinutes} min</div>
    <div>Traum-Phasen: {remMinutes} min</div>
    <div>Wach-Phasen: {awakeMinutes} min</div>
  </div>
</div>
</SleepStats>