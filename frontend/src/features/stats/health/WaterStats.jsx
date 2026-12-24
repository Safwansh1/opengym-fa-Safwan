/* WaterStats – Wasser/Trinkmenge-Statistik für Stats-View
 * Zeigt insgesamt getrunkenes Wasser und Tagesziel.
 */

import { useStore } from '../../store/useStore.js'

const S = useStore(s => s.S)

// Ableitete Werte
const totalVolume = S?.water?.totalVolumeL ?? 0
const goalVolume = S?.water?.goalVolumeL ?? 2.0

// --- Render ---

<div className="stat-card">
  <h4>Wasser</h4>
  <div className="stat-value">{totalVolume.toFixed(1)} l</div>
  <div className="stat-goal">{goalVolume.toFixed(1)} l Ziel</div>
</div>
</WaterStats>