/* TrainingStats – Training-Statistik für Stats-View
 * Zeigt Trainings-Tage, Durchschnittsdauer und Chart.
 */

import { useStore } from '../../store/useStore.js'
import { buildPeriodReport } from '../../shared/lib/reports.js'

const S = useStore(s => s.S)

// Trainings-Daten ableiten aus der täglichen Übersicht
const dailyTrainings = S?.daily?.filter(d => d.activityType === 'training') ?? []
const trainingDaysThisWeek = dailyTrainings.length
const averageDuration = dailyTrainings.reduce((sum, d) => sum + (d.durationMin ?? 0), 0) / (trainingDaysThisWeek || 1)

// Bericht für diese Woche ableiten
const weekReport = buildPeriodReport(dailyTrainings.map(d => ({ value: d.durationMin ?? 0 })), 'week')

// --- Render ---

<div className="stat-card">
  <h4>Training</h4>
  <div className="stat-value">{trainingDaysThisWeek} Tage</div>
  <div className="stat-average">Durchschnittlich {averageDuration.toFixed(0)} min</div>
  <div className="stat-weekly">
    Woche: {weekReport.total} min Gesamt, {weekReport.values.length} Aufzeichnungen
  </div>
</div>
</TrainingStats>