/* MovementStats – Bewegung-Statistik für Stats-View
 * Zeigt zurückgelegte Distanz und aktives Kalorien-Verbrauch.
 */

import { useStore } from '../../store/useStore.js'
import { fmtDistance } from '../../lib/format.js'

const S = useStore(s => s.S)

// Ableitete Werte
const distance = S?.movement?.distanceKm ?? 0
const activeKcal = S?.energy?.activeKcal ?? 0
const goalDistance = S?.dailyTargets?.distanceKm ?? 5.0

// --- Render ---

<div className="stat-card">
  <h4>Bewegung</h4>
  <div className="stat-value">{fmtDistance(distance)} km</div>
  <div className="stat-goal">{fmtDistance(goalDistance)} km Ziel</div>
  <div className="stat-kcal">Verbrauch: {activeKcal} kcal</div>
</div>
</MovementStats>