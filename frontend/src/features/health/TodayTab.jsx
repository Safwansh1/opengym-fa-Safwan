/* TodayTab – Heute Tab für HealthView
 * Rendert TodayDash mit energy und metrics State
 * Nutzt relative Imports ../../ und existierende Components
 */

import { useStore } from '../../store/useStore.js'
import { TodayDash } from '../../components/TodayDash.jsx'
import { fmtAgo, isoOf } from '../../lib/format.js'

// -- Energy & Metrics State
const [energy, setEnergy] = useState(() => ({
  bmr: 0,
  activeKcal: 0,
  tdee: 0,
}))

const [metrics, setMetrics] = useState(() => ({
  weightKg: 0,
  heightCm: 180,
}))

// --- Render: Heute ---

<TodayDash
  today={new Date()}
  overview={overview}
  energy={energy}
  metrics={metrics}
  onOpenManual={onOpenManual}
/>
</TodayTab>