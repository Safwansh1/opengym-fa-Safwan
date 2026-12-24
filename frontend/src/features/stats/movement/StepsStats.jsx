/* StepsStats – Schritte-Statistik für Stats-View
 * Zeigt Tages-Schritte, Ziel und Fortschrittsbalken.
 */

import { useStore } from '../../store/useStore.js'
import { fmtStepCount } from '../../lib/format.js'

const S = useStore(s => s.S)

// Ableitete Werte
const totalSteps = S?.summary?.steps ?? 0
const goalSteps = S?.dailyTargets?.steps ?? 10000
const percent = Math.round((totalSteps / goalSteps) * 100)

// --- Render ---

<div className="stat-card">
  <h4>Schritte</h4>
  <div className="stat-value">{totalSteps} Schritte</div>
  <div className="stat-progress-bar">
    <div
      className="progress-fill"
      style={{ width: `${percent}%` }}
      aria-valuenow={totalSteps}
      aria-valuemax={goalSteps}
    >
      {percent}% Ziel erreicht
    </div>
  </div>
</div>
</StepsStats>