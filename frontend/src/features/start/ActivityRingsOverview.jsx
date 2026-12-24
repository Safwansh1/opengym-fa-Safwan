/* ActivityRingsOverview – Übersicht über Schritte, Bewegung, Training und Aufstehen
 * Zeigt drei Ringe (Steps, Active kcal, Standing Hours) und Schlüssel-Werte.
 * Nutzt fertige Werte aus dem Store und Formatierungs-Hilfen.
 */

import { useStore } from '../../store/useStore.js'
import { fmtAgo, isoOf } from '../../lib/format.js'

// Store-Werte lesen
const S = useStore(s => s.S)

// Ring-Daten ableiten
const goalSteps = S?.dailyTargets?.steps ?? 10000
const totalSteps = S?.summary?.steps ?? 0
const activeKcal = S?.energy?.activeKcal ?? 0
const standingHours = S?.standingHours ?? 0

// --- Render: Ringe-Übersicht ---

<div className="activity-rings-overview">
  <!-- Schritte-Ring -->
  <div className="ring-container">
    <div className="ring-label">Schritte</div>
    <div
      className="ring-progress"
      aria-valuenow={totalSteps}
      aria-valuemax={goalSteps}
    >
      <span className="ring-value">{totalSteps}</span> / {goalSteps}
    </div>
  </div>

  <!-- Aktive Kalorien -->
  <div className="ring-container">
    <div className="ring-label">Kcal</div>
    <div
      className="ring-progress"
      aria-valuenow={activeKcal}
      aria-valuemax={S?.dailyTargets?.activeKcal ?? 500}
    >
      <span className="ring-value">{activeKcal}</span> kcal
    </div>
  </div>

  <!-- Aufsteh-Stunden -->
  <div className="ring-container">
    <div className="ring-label">Aufstehen</div>
    <div
      className="ring-progress"
      aria-valuenow={standingHours}
      aria-valuemax={12}
    >
      <span className="ring-value">{standingHours}h</span>
    </div>
  </div>
</div>
</ActivityRingsOverview>