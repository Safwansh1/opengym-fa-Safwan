/* QuickReportsCard – Übersicht über Kurzberichte (Schritte, kcal, Wasser etc.)
 * Nutzt buildPeriodReport aus shared/lib/reports.js und ReportChart.
 * Verwendet reines JSX – kein TypeScript-as-Syntax.
 */

import { useState } from 'react'
import { buildPeriodReport } from '../../shared/lib/reports.js'
import { ReportChart } from '../../shared/ui/ReportChart.jsx'

// Zustand aus dem Store für Bericht-Daten
const S = useStore(s => s.S)

// Perioden-Auswahl-State
const [selectedPeriod, setSelectedPeriod] = useState<'day' | 'week' | 'month' | 'year'>('week')

// Report-Daten berechnet bei Änderung des Perioden-Auswahls
const [reportData, setReportData] = useState(() =>
  buildPeriodReport(S?.daily ?? [], selectedPeriod)
)

// --- Render: QuickReportsCard ---

<div className="quick-reports-card">
  <select
    value={selectedPeriod}
    onChange={e =>
      setSelectedPeriod(
        e.target.value as 'day' | 'week' | 'month' | 'year'
      )
    }
  >
    <option value="day">Heute</option>
    <option value="week">Diese Woche</option>
    <option value="month">Dieser Monat</option>
    <option value="year">Dieses Jahr</option>
  </select>

  {reportData && (
    <ReportChart
      data={reportData.values}
      period={selectedPeriod}
      chartType="bar"
    />
  )

  <div className="report-stats">
    <div>Gesamt: {reportData?.total ?? 0} {reportData?.unit ?? ' Schritte'}</div>
    <div>Durchschnittlich: {reportData?.average?.toFixed(1) ?? 0} {reportData?.unit ?? ' Schritte'}</div>
  </div>
</div>
</QuickReportsCard>