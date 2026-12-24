/* BreathingTab – Atmen Tab für HealthView
 * Rendert VitalDetail und Breathing-Exercise-Manager
 * Nutzt relative Imports ../../
 */

import { VitalDetail } from '../../components/VitalDetail.jsx'
import { useStore } from '../../store/useStore.js'
import { onOpenBreathing, breathDesign, onBreathDesign } from '../../lib/breathing.js'

// --- Render: Atmen ---

<VitalDetail
  today={new Date()}
  onOpenBreathing={onOpenBreathing}
  design={breathDesign}
  onDesign={onBreathDesign}
/>
</BreathingTab>