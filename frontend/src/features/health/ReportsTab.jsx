/* ReportsTab – Berichte Tab für HealthView
 * Rendert KalenderExport, ZielAnalysis und Statistik
 * Nutzt relative Imports ../../
 */

import { KalenderExport } from '../../components/KalenderExport.jsx'
import { ZielAnalysis } from '../../components/ZielAnalysis.jsx'
import { StatistikPanel } from '../../components/StatistikPanel.jsx'
import { useStore } from '../../store/useStore.js'
import { energy, metrics } from '../../store/useStore.js' /* Verwendung des Store-Zustands */

// --- Render: Berichte ---

<>
  <KalenderExport />
  <ZielAnalysis />
  <StatistikPanel energy={energy} metrics={metrics} />
</>
</ReportsTab>