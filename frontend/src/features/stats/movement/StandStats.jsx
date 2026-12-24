/* StandStats – Aufsteh-Stunden-Statistik für Stats-View
 * Zeigt aufgestandene Stunden und Ziel.
 */

import { useStore } from '../../store/useStore.js'

const S = useStore(s => s.S)

// Ableitete Werte
const standingHours = S?.standingHours ?? 0
const goalStandingHours = S?.dailyTargets?.standingHours ?? 12

// --- Render ---

<div className="stat-card">
  <h4>Aufsteh-Stunden</h4>
  <div className="stat-value">{standingHours} Stunden</div>
  <div className="stat-goal">{goalStandingHours} Stunden Ziel</div>
</div>
</StandStats>