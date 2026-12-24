/* HeartRateStats – Herzfrequenz-Statistik für Stats-View
 * Zeigt durchschnittliche Herzfrequenz und Trend im Vergleich.
 */

import { useStore } from '../../store/useStore.js'
import { fmtAgo } from '../../lib/format.js'

const S = useStore(s => s.S)

// Ableitete Werte
const avgHeartRate = S?.heartRate?.average ?? 65
const trendDirection = S?.heartRate?.trend ?? 'stable' // 'up', 'down', 'stable'

// --- Render ---

<div className="stat-card">
  <h4>Herzfrequenz</h4>
  <div className="stat-value">{avgHeartRate} bpm</div>
  <div className="stat-trend">{trendDirection === 'up' ? '↑' : trendDirection === 'down' ? '↓' : '•'} im Vergleich zur Vorwoche</div>
</div>
</HeartRateStats>